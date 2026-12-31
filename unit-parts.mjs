// Shop by Model inside the finder. No AI here: a model number is looked up, never guessed.
// The same file runs on the server and in the private phone copy.
// Rules (Jason, 2026-12-30): parts are called "for your unit" only when that exact model's own list has them.
// A list is shown whenever one exists, even 1 part. No list: ask which part, then same-brand parts marked not confirmed.

export const norm = (s) => String(s || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
const normQ = (s) => String(s || "").toUpperCase().replace(/[^A-Z0-9?]/g, "");

// What a shopper calls a part -> how our titles say it. The most specific comes first.
const KINDS = [
  ["igniter", /\big?nit(?:e|o)rs?\b|\bignitors?\b|\bglow ?(?:bar|plug)s?\b/i, /\bignit(?:e|o)r|ignition electrode|glow bar/i],
  ["flame sensor", /\bflame (?:sensor|rod)s?\b/i, /flame (?:sensor|rod|sensing)/i],
  ["inducer motor", /\b(?:draft )?inducers?\b|\bdraft motor\b/i, /inducer|draft (?:motor|blower)/i],
  ["blower motor", /\bblower motors?\b|\bfurnace motors?\b/i, /blower.*motor|motor.*blower|ecm.*motor/i],
  ["fan motor", /\b(?:condenser |outdoor |evaporator )?fan motors?\b/i, /fan.*motor|motor.*fan/i],
  ["motor", /\bmotors?\b/i, /\bmotor\b/i],
  ["blower wheel", /\b(?:blower wheel|squirrel cage)s?\b/i, /blower wheel/i],
  ["fan blade", /\bfan blades?\b|\bpropeller\b/i, /fan blade|propeller/i],
  ["control board", /\b(?:control |circuit |pc |main )?boards?\b|\bpcb\b/i, /\bboard\b/i],
  ["gas valve", /\bgas valves?\b/i, /gas valve/i],
  ["relief valve", /\b(?:pressure )?relief valves?\b/i, /relief valve/i],
  ["expansion valve", /\b(?:txv|expansion valve)s?\b/i, /txv|expansion valve/i],
  ["reversing valve", /\breversing valves?\b/i, /reversing valve/i],
  ["pressure switch", /\bpressure switch(?:es)?\b/i, /pressure switch/i],
  ["limit switch", /\b(?:high )?limit(?: switch(?:es)?)?\b|\broll ?-?out(?: switch)?\b/i, /limit|roll-?out/i],
  ["thermocouple", /\bthermo(?:couple|pile)s?\b/i, /thermocouple|thermopile/i],
  ["thermostat", /\bthermostats?\b/i, /thermostat/i],
  ["capacitor", /\bcapacitors?\b/i, /capacitor/i],
  ["contactor", /\bcontactors?\b/i, /contactor/i],
  ["transformer", /\btransformers?\b/i, /transformer/i],
  ["relay", /\brelays?\b/i, /relay/i],
  ["sensor", /\b(?:sensor|thermistor)s?\b/i, /sensor|thermistor/i],
  ["compressor", /\bcompressors?\b/i, /compressor/i],
  ["circulator or pump", /\b(?:circulator|pump)s?\b/i, /circulator|pump/i],
  ["filter drier", /\bfilter dr[iy]ers?\b/i, /filter dr[iy]er/i],
  ["filter", /\bfilters?\b/i, /filter/i],
  ["gasket", /\bgaskets?\b/i, /gasket/i],
  ["heat exchanger", /\bheat exchangers?\b/i, /heat exchanger/i],
  ["burner", /\bburners?\b/i, /burner/i],
  ["pilot", /\bpilots?\b/i, /pilot/i],
  ["coil", /\bcoils?\b/i, /coil/i],
  ["switch", /\bswitch(?:es)?\b/i, /switch/i],
  ["valve", /\bvalves?\b/i, /valve/i],
  ["drain part", /\bdrain (?:pan|trap|hose|tube)s?\b/i, /drain/i],
  ["belt", /\bbelts?\b/i, /belt/i],
];
export const kindOf = (text) => KINDS.find(([, ask]) => ask.test(text)) || null;
const ASK = ["Igniter", "Motor", "Control board", "Gas valve"];
const plural = (n, w) => `${n.toLocaleString("en-US")} ${w}${n === 1 ? "" : "s"}`;

// data: { brands: {slug: {name, makers: [product brand]}}, models: [[slug, number, type, list]], lists: [[product index]], products: [[handle, title, number, price, stock, cartId, group, maker]] }
// also: { "slug/number": [other ways the plate prints it] }; two models under one of these = the same unit made in more than one version
// notes: { list: { product index: "which units of this model it is for" } }
// list: 0 and up = its list; -1 = we have its list and carry nothing on it; -2 = no confirmed list
export function unitEngine(data) {
  const { brands, models, lists, products } = data;
  const byLabel = new Map(), byModel = new Map(), byPart = new Map();
  const push = (m, k, v) => { const a = m.get(k); if (a) a.push(v); else m.set(k, [v]); };
  for (const m of models) { const k = norm(m[1]); if (/\d/.test(k)) push(byModel, k, m); for (const x of data.also?.[`${m[0]}/${m[1]}`] || []) if (norm(x) !== k) push(byModel, norm(x), m); byLabel.set(`${brands[m[0]].name} ${m[1]}`.toUpperCase(), m); }
  products.forEach((p, i) => { const k = norm(p[2]); if (k.length > 3 && /\d/.test(k)) push(byPart, k, i); });
  const keys = [...byModel.keys()].sort();

  // Brand names as shoppers write them, longest first, so "Day & Night" is not read as something shorter.
  const names = [];
  for (const [slug, b] of Object.entries(brands)) for (const n of new Set([b.name, ...(b.also || [])])) names.push([n.toUpperCase().replace(/[^A-Z0-9]+/g, " ").trim(), slug]);
  names.sort((a, b) => b[0].length - a[0].length);
  const brandIn = (text) => { const t = ` ${String(text).toUpperCase().replace(/[^A-Z0-9]+/g, " ").trim()} `; return names.find(([n]) => t.includes(` ${n} `))?.[1] || ""; };

  const ARTICLE = /^(?:a|an|the)$/i, SMALL = /^(?:on|in|of|to|for|my|is|it|and|or)$/i;
  // The words of a number as they sit in the message, with whatever commas or brackets were between them.
  const cut = (text, words) => String(text).replace(new RegExp(String(words).split(" ").map((x) => x.replace(/[^A-Za-z0-9]/g, "\\$&")).join("[^A-Za-z0-9]+"), "i"), " ");
  // Numbers in a message: each word, and words next to each other ("59SC5A 040S14").
  function numbersIn(text) {
    const w = String(text).split(/[\s,;()"“”]+/).map((x) => x.replace(/^[^A-Za-z0-9]+|[^A-Za-z0-9]+$/g, "")).filter(Boolean).slice(0, 60), out = [], late = [];
    // A small word in front is the sentence, not the number: "on a WSHC009C" is WSHC009C, never AWSHC009C.
    // "a/an/the" never join. Other small words ("OF 751" is a real model) are tried last, after every number that stands without them.
    for (let n = Math.min(9, w.length); n >= 1; n--) for (let i = 0; i + n <= w.length; i++) { if (n > 1 && ARTICLE.test(w[i])) continue; const s = w.slice(i, i + n).join(" "), k = norm(s); if (k.length > 2 && /\d/.test(k)) (n > 1 && SMALL.test(w[i]) ? late : out).push([s, k, n, i, w[i + n] || ""]); }
    return out.concat(late);
  }
  const alone = (text, k) => norm(String(text).replace(/\b(?:model|unit|number|no|part|parts|for|my|a|an|the|i|have|need)\b[.:#]?/gi, "")) === k;

  const from = (k) => { let lo = 0, hi = keys.length; while (lo < hi) { const mid = (lo + hi) >> 1; if (keys[mid] < k) lo = mid + 1; else hi = mid; } return lo; };
  const longerThan = (k, slug) => { const out = []; for (let i = from(k); i < keys.length && keys[i].startsWith(k); i++) if (keys[i] !== k) out.push(...byModel.get(keys[i]).filter((m) => m[0] === slug)); return out; };
  function findUnits(text, brand) {
    for (const [said, k, , , next] of numbersIn(text)) {
      let hit = byModel.get(k); if (!hit) continue;
      if (brand && hit.some((m) => m[0] === brand)) hit = hit.filter((m) => m[0] === brand);
      // A short number in the middle of a sentence is not enough to call it a model.
      const rest = norm(text).replace(norm(brands[hit[0][0]].name), "");
      if (k.length < 5 && !(brand && hit[0][0] === brand) && !alone(text, k) && rest !== k) continue;
      // "SWA150L 107" is its own model. With an ending we do not know, ask; never fall back to the shorter number.
      if (next && (/\d/.test(next) || /^[A-Z]{1,3}$/.test(next)) && !/^\d{1,2}$/.test(next)) { const longer = longerThan(k, hit[0][0]); if (longer.length) return { words: said, key: k, hit, versions: [...hit, ...longer], ending: next }; }
      // Some names carry words ("10ACW w 6-Way Vlv", "8CW-HW, No Valve"). When the next word starts one of those longer names, ask.
      if (next && norm(next)) { const start = k + norm(next).slice(0, 3), longer = longerThan(k, hit[0][0]).filter((m) => norm(m[1]).startsWith(start)); if (longer.length) return { words: said, key: k, hit, versions: [...hit, ...longer], ending: next }; }
      return { words: said, key: k, hit };
    }
    return null;
  }
  function findPart(text) { for (const [s, k] of numbersIn(text)) { const hit = byPart.get(k); if (hit && (k.length > 4 || alone(text, k))) return { key: k, said: s, hit }; } return null; }

  // Close numbers, only ever offered as a question.
  function near(raw, brand) {
    const k = normQ(raw), out = []; if (k.replace(/\?/g, "").length < 5) return out;
    if (k.includes("?")) { const r = new RegExp(`^${k.replace(/\?/g, "[A-Z0-9]")}$`); for (const x of keys) if (r.test(x)) out.push(...byModel.get(x)); }
    else { const need = Math.max(5, Math.ceil(k.length * 0.7)), sc = []; for (const x of keys) { let i = 0; while (i < k.length && i < x.length && x[i] === k[i]) i++; if (i >= need) sc.push([i, Math.abs(x.length - k.length), x]); } sc.sort((a, b) => b[0] - a[0] || a[1] - b[1]); for (const s of sc.slice(0, 12)) out.push(...byModel.get(s[2])); }
    return (brand ? out.filter((m) => m[0] === brand) : out).slice(0, 4);
  }

  const label = (m) => `${brands[m[0]].name} ${m[1]}`;
  const row = (i) => { const p = products[i]; return { i, handle: p[0], title: p[1], number: p[2], price: p[3], stock: p[4], cart: p[5], group: p[6] }; };
  const pack = (title, sub, ids, note, li) => ({ title, sub, note: note || "", parts: ids.map((i) => { const w = data.notes?.[li]?.[i]; return w ? { ...row(i), only: w } : row(i); }) });
  const which = (said, hit) => (hit.every((m) => m[0] === hit[0][0]) ? `The **${said}** was made in more than one version, and the parts differ. Check the label on your unit. Which is yours?` : `More than one brand uses **${said}**. Which is yours?`);

  function showUnit(m, lead = "") {
    const unit = { brand: m[0], model: m[1] }, name = label(m);
    if (m[3] >= 0) {
      const ids = lists[m[3]], inStock = ids.filter((i) => products[i][4]).length;
      return { reply: `${lead}Here ${ids.length === 1 ? "is the 1 part" : `are the ${ids.length} parts`} we carry for the **${name}**. Tell me which part you need and I'll narrow it down.`, unit,
        list: pack(name, `${m[2] ? `${m[2]} · ` : ""}${plural(ids.length, "part")} · ${inStock} in stock`, ids, "", m[3]) };
    }
    if (m[3] === -1) return { reply: `${lead}We have the parts list for the **${name}**, but we don't carry any of the parts on it right now.`, unit };
    return { reply: `${lead}We don't have a confirmed parts list for the **${name}** yet. Which part do you need?\n\nOptions: ${ASK.join(" | ")}`, unit };
  }

  function sameBrand(unit, kind) {
    const makers = brands[unit.brand]?.makers || []; if (!makers.length) return [];
    const ids = []; products.forEach((p, i) => { if (makers.includes(p[7]) && kind[2].test(p[1])) ids.push(i); });
    return ids.sort((a, b) => products[b][4] - products[a][4]).slice(0, 24);
  }
  const NOT_SURE = "Same brand, not confirmed for your unit. Match the number on your old part before ordering.";

  // photo: null, or { brand, numbers: [], kind: "plate" | "part" | "other" } as read from the picture
  // unit: the unit picked earlier in this chat. Returns null when this is not a model or part lookup.
  function answer({ text = "", photo = null, unit = null }) {
    if (photo) {
      const b = brandIn(photo.brand || "") || brandIn(text), nums = (photo.numbers || []).filter((x) => typeof x === "string" && x.trim()).slice(0, 4), said = nums[0] || "";
      if (!said) return photo.kind === "part" ? null : { reply: "I couldn't read a model number in that photo. Try again closer, straight on and without glare, or type the number." };
      for (const n of nums) { if (n.includes("?")) continue; const hit = byModel.get(norm(n)); if (!hit) continue;
        const mine = b ? hit.filter((m) => m[0] === b) : hit, use = mine.length ? mine : hit;
        if (use.length > 1) return { reply: `I read **${n}**. ${which(n, use)}\n\nOptions: ${use.slice(0, 8).map(label).join(" | ")}` };
        if (b && !mine.length) return { reply: `I read **${photo.brand} ${n}**. I have that number under ${brands[use[0][0]].name}. Is that your unit?\n\nOptions: ${label(use[0])} | No, a different brand` };
        return showUnit(use[0], "Check this against your plate, every letter and number. "); }
      if (photo.kind === "part") { for (const n of nums) { const p = byPart.get(norm(n)); if (p) return partAnswer(n, p, unit); } return null; }
      const close = near(said, b), who = `**${photo.brand ? `${photo.brand} ` : ""}${said}**`;
      if (said.includes("?")) return { reply: `I read ${who}. A ? marks a character I couldn't read.${close.length ? `\n\nPick yours only if it matches your plate exactly.\n\nOptions: ${[...new Set(close.map(label))].join(" | ")}${close.length === 1 ? " | None of these" : ""}` : " Try a closer photo, or type the number."}` };
      const next = { brand: b, model: said };
      if (close.length) return { reply: `I read ${who}. We don't have a parts list for that exact number. These are close, but close models can use different parts. Pick one only if it matches your plate exactly, or tell me which part you need.\n\nOptions: ${[...new Set(close.map(label))].join(" | ")}${close.length === 1 ? " | None of these" : ""}`, unit: next };
      return { reply: `I read ${who}. We don't have a parts list for that unit yet, but we may carry the part. Which part do you need?\n\nOptions: ${ASK.join(" | ")}`, unit: next };
    }

    const t = String(text).trim(); if (!t) return null;
    if (byLabel.has(t.toUpperCase())) return showUnit(byLabel.get(t.toUpperCase()));
    const asPart = /^part number\s+/i.test(t), asUnit = /^unit model\s+/i.test(t), b = brandIn(t);
    // a few units have no number in the name ("CGt", "Ultra Oil"): only when the brand is said too
    const named = (n) => !/\d/.test(n) && new RegExp(`(^|[^a-z0-9])${n.replace(/[^a-z0-9]+/gi, "[ -]?")}($|[^a-z0-9])`, "i").test(t.replace(new RegExp(brands[b].name.replace(/[^a-z0-9]+/gi, ".?"), "i"), " "));
    const plain = b && !asPart ? models.filter((m) => m[0] === b && (named(m[1]) || (data.also?.[`${m[0]}/${m[1]}`] || []).some(named))) : [];
    const found = asPart ? null : findUnits(t.replace(/^unit model\s+/i, ""), b) || (plain.length ? { key: norm(plain[0][1]), words: plain[0][1], hit: plain } : null), part = asUnit ? null : findPart(t.replace(/^part number\s+/i, ""));
    if (found && !(part && part.key.length > found.key.length)) {
      if (part && part.key === found.key && !asUnit && !b) return { reply: `**${found.hit[0][1]}** is a unit model and also a part number we carry. Which do you mean?\n\nOptions: Unit model ${found.hit[0][1]} | Part number ${products[part.hit[0]][2]}` };
      if (found.versions) { const near3 = found.versions.slice(1).sort((x, y) => (norm(y[1]).startsWith(found.key + norm(found.ending).slice(0, 2)) - norm(x[1]).startsWith(found.key + norm(found.ending).slice(0, 2)))).slice(0, 3); return { reply: `I don't have **${found.hit[0][1]} ${found.ending}** exactly. Versions of a model can use different parts. Which one is on your plate?\n\nOptions: ${[...new Set([found.hit[0], ...near3].map(label))].join(" | ")}${near3.length ? "" : " | None of these"}` }; }
      if (found.hit.length > 1) return { reply: `${which(found.words, found.hit)}\n\nOptions: ${found.hit.slice(0, 8).map(label).join(" | ")}` };
      const res = showUnit(found.hit[0]), k = kindOf(cut(t, found.words).replace(/[^\s]*\d[^\s]*/g, " "));
      return k ? narrow(res.unit, found.hit[0], k) : res;
    }
    if (part) return partAnswer(products[part.hit[0]][2], part.hit, unit);

    const k = kindOf(t), short = t.split(/\s+/).length <= 9;
    if (unit) {
      const m = unit.brand && byModel.get(norm(unit.model))?.find((x) => x[0] === unit.brand);
      if (k && short) return narrow(unit, m, k);
      if (/^(?:none of these|no, a different brand)$/i.test(t)) return { reply: `OK. Which part do you need?\n\nOptions: ${ASK.join(" | ")}`, unit: { brand: "", model: unit.model } };
      if (m && m[3] >= 0 && /\b(?:all|every|whole|full|list)\b.*\bparts?\b|\bparts? list\b|^show all$/i.test(t)) return showUnit(m);
    }
    // A number we don't know, and nothing else to go on
    const odd = numbersIn(t).filter(([, x, n]) => n === 1 && x.length >= 5 && /[A-Z]/.test(x) && !/^\d+(?:V|VAC|HP|HZ|A|AMP|AMPS|W|KW|RPM|BTU|MBH|MFD|UF|PSI|TON|IN|FT)+$/.test(x)).sort((x, y) => y[1].length - x[1].length)[0];
    if (odd && (short || asUnit)) {
      const close = near(odd[0], b), next = { brand: b, model: odd[0] };
      if (close.length) return { reply: `I don't have **${odd[0]}** exactly. These are close, but close models can use different parts. Pick one only if it matches your plate exactly.\n\nOptions: ${[...new Set(close.map(label))].join(" | ")}${close.length === 1 ? " | None of these" : ""}`, unit: next };
      if (k) return narrow(next, null, k);
      return { reply: `I don't have a parts list for **${odd[0]}**, and it isn't a part number we carry. If it's your unit, which part do you need?\n\nOptions: ${ASK.join(" | ")}`, unit: next };
    }
    return null;
  }

  const onList = (ids, not) => { const out = []; for (const k of KINDS) if (k !== not && ids.some((i) => k[2].test(products[i][1]))) { out.push(k[0][0].toUpperCase() + k[0].slice(1)); if (out.length === 3) break; } return out; };
  function narrow(unit, m, k) {
    const name = m ? label(m) : `${brands[unit.brand] ? `${brands[unit.brand].name} ` : ""}${unit.model}`;
    if (m && m[3] >= 0) {
      const ids = lists[m[3]].filter((i) => k[2].test(products[i][1]));
      if (!ids.length) return { reply: `None of the parts we carry for the **${name}** is listed as ${/^[aeiou]/i.test(k[0]) ? "an" : "a"} ${k[0]}. If you have the number on the old part, send it and I'll check it.\n\nOptions: ${["Show all parts", ...onList(lists[m[3]], k)].join(" | ")}`, unit };
      return { reply: `${ids.length === 1 ? "This is the one match" : `These ${ids.length} match`} for **${k[0]}** on the parts list for the **${name}**.${ids.length > 1 ? " A unit can list more than one version, so match the number on your old part." : ""}`, unit, list: pack(`${name}: ${k[0]}`, `${plural(ids.length, "part")} on your unit's list`, ids, "", m[3]) };
    }
    if (m && m[3] === -1) return showUnit(m);
    const ids = sameBrand(unit, k);
    if (!ids.length) return { reply: `We don't have a confirmed ${k[0]} for the **${name}**. If you can read the number on the old part, send it or a photo of it and I'll look up that exact number.`, unit };
    return { reply: `We don't have a parts list for the **${name}**, so I can't confirm which ${k[0]} fits. If you have the number on the old part, send it and I'll look up that exact one.`, unit, list: pack(`${brands[unit.brand].name} parts: ${k[0]}`, plural(ids.length, "part"), ids, NOT_SURE) };
  }

  function partAnswer(said, ids, unit) {
    const m = unit?.brand && byModel.get(norm(unit.model))?.find((x) => x[0] === unit.brand); let lead = `We carry **${said}**.`;
    if (m && m[3] >= 0) { const on = ids.filter((i) => lists[m[3]].includes(i)); lead = on.length ? `Yes, **${said}** is on the parts list for your **${label(m)}**.` : `We carry **${said}**, but it is not on the parts list we have for your **${label(m)}**, so I can't confirm it fits.`; if (on.length) ids = on; }
    else if (unit?.model) lead += ` I don't have a parts list for your **${unit.model}**, so I can't confirm the fit. If this is the number on your old part, it's the same part number.`;
    return { reply: lead, unit: unit || undefined, list: pack(said, plural(ids.length, "listing"), ids, "", m && m[3]) };
  }

  // Models that start with what is being typed
  function suggest(q, n = 6) {
    const b = brandIn(q), words = b ? String(q).toUpperCase().replace(new RegExp(names.filter((x) => x[1] === b).map((x) => x[0].replace(/ /g, "[^A-Z0-9]+")).join("|")), " ") : q, k = norm(words), out = [];
    if (k.length < 3 || !/\d/.test(k)) return out;
    let lo = 0, hi = keys.length; while (lo < hi) { const mid = (lo + hi) >> 1; if (keys[mid] < k) lo = mid + 1; else hi = mid; }
    for (; lo < keys.length && keys[lo].startsWith(k) && out.length < n; lo++) for (const m of byModel.get(keys[lo])) if ((!b || m[0] === b) && m[3] >= 0 && !out.some((x) => x.label === label(m))) out.push({ label: label(m), type: m[2], count: lists[m[3]].length });
    return out.slice(0, n);
  }
  function brandModels(slug, q = "", n = 60) {
    const k = norm(q), all = models.filter((m) => m[0] === slug && m[3] >= 0 && (!k || norm(m[1]).includes(k)));
    return { name: brands[slug]?.name || "", total: all.length, models: all.slice(0, n).map((m) => ({ label: label(m), number: m[1], type: m[2], count: lists[m[3]].length })) };
  }
  return { answer, suggest, brandModels, brandIn, size: { models: models.length, products: products.length } };
}
