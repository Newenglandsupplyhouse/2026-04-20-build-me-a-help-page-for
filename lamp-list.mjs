// "Paste your list of projectors" on /pages/projector-lamp-finder, and lists pasted into the lamp chat.
//
// Jason approved it 2026-12-13 ("Let schools paste their whole projector list"). Before this, a list of six
// projectors got "I'm not seeing lamps for any of those" from the chat, and all six were in the catalog: the chat's
// search words are one query, and no single listing names six projectors.
//
// How a line becomes a lamp:
//   1. lamp-list-index.json.gz says which listings NAME that projector, in the title or in the fitment data, or carry
//      that lamp part number. Built by scripts/build-lamp-list-index.mjs from our own catalog. No AI, no guessing.
//   2. Price and stock are read live from the store for every answer, so the index can be months old and still be
//      right: a listing that is gone drops out, and a model it does not know is looked up by title in the live store.
//   3. One lamp per projector, picked the way the Lamp Finder picks (finder-config.mjs "RECOMMEND ONE LAMP"): in
//      stock first, then maker's own, then original bulb, then compatible, then bare bulb; a tie goes to the dearer.
//   4. Two projectors share the name, or the name is only part of one: the customer picks. Never a guess.
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";

const DIR = path.dirname(fileURLToPath(import.meta.url));
export const MAX_LINES = 60;

// ------------------------------------------------------------------ words
export const words = (s) => String(s || "").toLowerCase().replace(/\+/g, " plus ").replace(/&amp;/g, " ").replace(/[^a-z0-9]+/g, " ").trim().split(" ").filter(Boolean);

// One maker, several spellings. Anything else is matched as written in our titles.
const MAKER_ALIASES = { "hewlett packard": "hp", smartboard: "smart", "smart board": "smart", "christie digital": "christie", projectiondesign: "projection design",
  "ask proxima": "proxima", ask: "proxima", "wolf cinema": "wolf", "dream vision": "dream", "anders kern": "anders", "view sonic": "viewsonic", "in focus": "infocus", "ben q": "benq" };
const SERIES_MAKER = { powerlite: "epson", brightlink: "epson", imagepro: "dukane", pixie: "epson" };
let MAKERS = new Set();
export const setMakers = (list) => { MAKERS = new Set(list); };

/** ["hewlett","packard","vp6110"] -> { maker: "hp", rest: ["vp6110"] } */
export function splitMaker(toks) {
  const two = toks.slice(0, 2).join(" ");
  if (MAKER_ALIASES[two] || MAKERS.has(two)) return { maker: MAKER_ALIASES[two] || two, rest: toks.slice(2) };
  const one = toks[0] || "";
  if (MAKER_ALIASES[one] || MAKERS.has(one)) return { maker: MAKER_ALIASES[one] || one, rest: toks.slice(1) };
  if (SERIES_MAKER[one]) return { maker: SERIES_MAKER[one], rest: toks };
  return { maker: "", rest: toks };
}

/** A projector's name as words. "(Dual Lamp)", "(4-Pack)" and "(Lamp #2)" stay in it: they are different listings. */
export const nameWords = (s) => words(String(s || "").replace(/\(?\blamp\s*#\s*(\d)\)?/gi, " lampno$1 ").replace(/\((dual|single|twin)[\s-]*(?:lamps?|pack)\)/gi, " $1lamp ")
  .replace(/\((\d)[\s-]*pack\)/gi, " pack$1 ").replace(/\([^)]*\)/g, (m) => (/\d{3}\s*w\)/i.test(m) ? " " : m)));

const FILLER = new Set(["the", "a", "an", "and", "for", "of", "our", "my", "we", "need", "needs", "have", "has", "with", "lamp", "lamps", "bulb", "bulbs", "projector",
  "projectors", "replacement", "replacements", "original", "genuine", "oem", "compatible", "housing", "model", "models", "number", "no", "part", "please", "quote", "price",
  "each", "ea", "pcs", "qty", "quantity", "units", "fits", "also", "multimedia", "series", "spare", "lcd", "dlp"]);
const hasDigit = (t) => /\d/.test(t);

// ------------------------------------------------------------------ the index
const TAIL = /\s+(?:genuine\s+oem\s+|oem\s+|compatible\s+|original\s+)*replacement\s+projector\s+(?:lamp|bulb)\b/i;
// The same part codes the finder treats as lamps, not projectors.
export const LAMP_CODE = /^(elplp\d+|elp-?lp\d+|et-?la[a-z]*\d*[a-z]*|poa-?lmp\d+|bl-?f[a-z]?\d+[a-z]*|lmp-?[a-z]?\d+[a-z]*|vlt-?[a-z0-9]*lp|np\d+lp|sp-?lamp-?\d+|dt\d{5}|rlc-?\d+|an-?[a-z0-9]+lp|tlp-?l[a-z]?\d+|lv-?lp\d+|rs-?lp\d+|5j[a-z0-9]{6,}|v13h\w+)$/i;
const squash = (toks) => toks.join("");

/** Which projector (or lamp code) a title is named for: { maker, rest, label } or null. */
export function titleModel(title) {
  const cut = String(title || "").match(TAIL);
  if (!cut) return null;
  const head = title.slice(0, cut.index).replace(/\boem\b/gi, " ").replace(/\s+/g, " ").trim();
  const { maker, rest } = splitMaker(nameWords(head));
  return rest.length && rest.some(hasDigit) ? { maker, rest, label: head } : null;
}

/** 4 = maker's own, 3 = original bulb, 2 = compatible, 1 = bare bulb. Mirrors lampType() in server.mjs. */
export function lampTier(p) {
  const h = String(p.handle || "").toLowerCase(), t = String(p.title || "");
  if (/(^|-)om(-lamp)?(-\d+)?$|-oem(-\d+)?$/.test(h)) return 4;
  if (/-bulb(-only)?(-a)?(-\d+)?$/.test(h) || /\b(bulb only|bare bulb)\b/i.test(t)) return 1;
  if (/-a(-\d+)?$/.test(h) || /\bcompatible\b/i.test(t)) return 2;
  return 3;
}

/**
 * products: [{ id, handle, title, mpn, fits: [{brand, model}] }]
 * -> { makers, products: [[id, tier, mpnGroup]], models: [[maker, "rest toks", label, [titled idx], [fit idx]]], codes: { squashed: [idx] } }
 */
export function buildIndex(products, makers) {
  setMakers(makers);
  const out = { products: [], models: new Map(), codes: new Map() };
  // One lamp, several part numbers: the codes on one listing's part number line name the same lamp, and Epson writes
  // every lamp two ways (ELPLP49 = V13H010L49). Joined here so "Home Cinema 8350" and "HC 8350" are one projector.
  const up = new Map();
  const root = (c) => { while (up.get(c) !== c) c = up.get(c); return c; };
  const mpnCodes = (p) => String(p.mpn || "").split(/[,;/]/).map((c) => squash(words(c)).replace(/^(?:elplp|v13h010l)(\d+)$/, "elplp$1")).filter((c) => c.length >= 4 && hasDigit(c));
  for (const p of products) { const c = mpnCodes(p); for (const x of c) if (!up.has(x)) up.set(x, x); for (const x of c.slice(1)) up.set(root(x), root(c[0])); }
  const groups = new Map();
  const put = (maker, rest, label, idx, titled) => {
    if (!rest.length || !rest.some(hasDigit)) return;
    const key = `${maker}|${rest.join(" ")}`;
    let m = out.models.get(key);
    if (!m) out.models.set(key, (m = [maker, rest.join(" "), label, [], []]));
    const list = m[titled ? 3 : 4];
    if (titled) m[2] = label;
    if (!list.includes(idx)) list.push(idx);
  };
  const code = (c, idx) => {
    if (c.length < 5 || !hasDigit(c)) return;
    if (!out.codes.has(c)) out.codes.set(c, []);
    const l = out.codes.get(c);
    if (!l.includes(idx)) l.push(idx);
  };
  for (const p of products) {
    const idx = out.products.length;
    const mpn = mpnCodes(p).length ? root(mpnCodes(p)[0]) : "";
    if (!groups.has(mpn)) groups.set(mpn, groups.size);
    out.products.push([p.id, lampTier(p), mpn ? groups.get(mpn) : -1]);
    const t = titleModel(p.title);
    if (t) {
      // "Epson ELPLP14 (ELP-LP14)" is named for a lamp, not a projector.
      const codes = [squash(t.rest), ...t.rest, ...t.rest.slice(1).map((x, i) => t.rest[i] + x)].filter((c) => LAMP_CODE.test(c));
      if (codes.length) codes.forEach((c) => code(c, idx));
      else put(t.maker, t.rest, t.label, idx, true);
    }
    for (const c of String(p.mpn || "").split(/[,;/]/)) code(squash(words(c)), idx);
    for (const f of p.fits || []) {
      const { maker, rest } = splitMaker(nameWords(`${f.brand || ""} ${f.model || ""}`));
      put(maker, rest, `${f.brand || ""} ${f.model || ""}`.replace(/\s+/g, " ").trim(), idx, false);
    }
  }
  // A title that is another maker's part number ("Dukane 456-8762"): found under the number too.
  for (const [, rest, , titled] of out.models.values()) { const c = squash(rest.split(" ")); if (titled.length && out.codes.has(c)) titled.forEach((i) => code(c, i)); }
  return { built: new Date().toISOString().slice(0, 10), makers, products: out.products, models: trimFits([...out.models.values()], out.products), codes: Object.fromEntries(out.codes) };
}

// A common lamp is named by 90 listings. Keep the ones that could be picked: the part number the titled listings
// carry (or, with none, the part number most listings agree on), best tier first, a few per tier.
function trimFits(models, products) {
  const grp = (i) => products[i][2];
  for (const m of models) {
    const [, , , titled, fits] = m;
    const count = new Map();
    for (const i of titled.length ? titled : fits) if (grp(i) >= 0) count.set(grp(i), (count.get(grp(i)) || 0) + 1);
    const top = Math.max(0, ...count.values());
    const keep = new Set([...count].filter(([, n]) => titled.length || n === top).map(([g]) => g));
    const perTier = {};
    m[4] = (keep.size ? fits.filter((i) => keep.has(grp(i))) : titled.length ? [] : fits)
      .filter((i) => !titled.includes(i)).sort((a, b) => products[b][1] - products[a][1])
      .filter((i) => (perTier[products[i][1]] = (perTier[products[i][1]] || 0) + 1) <= 4);
  }
  return models;
}

let IDX = null;
export function loadIndex(data = null) {
  if (IDX && !data) return IDX;
  const raw = data || JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(DIR, "lamp-list-index.json.gz"))).toString("utf8"));
  setMakers(raw.makers);
  // Every ending of a model name that starts at a word: "powerlite home cinema 8350" answers to "8350" too.
  const ends = new Map(), starts = new Map();
  const add = (map, k, n) => { const a = map.get(k); if (a) a.push(n); else map.set(k, [n]); };
  raw.models.forEach(([, rest], n) => {
    const toks = rest.split(" ");
    for (let i = 0; i < toks.length; i++) { const tail = toks.slice(i); if (tail.some(hasDigit)) add(ends, squash(tail), i === 0 ? n : -n - 1); }
    const whole = squash(toks);
    for (let len = 4; len < whole.length && len <= 12; len++) add(starts, whole.slice(0, len), n);
  });
  IDX = { ...raw, codes: new Map(Object.entries(raw.codes)), ends, starts };
  return IDX;
}

// ------------------------------------------------------------------ reading the list
/** "4 x Epson 1980WU", "Epson 1980WU (4)", "Epson 1980WU, 4", a pasted table row -> { text, qty } */
export function readQty(line) {
  let t = String(line).replace(/[•*]/g, " ").replace(/^\s*[-–]\s+/, "").replace(/[ \u00a0]+/g, " ").trim();
  const take = (re) => { const m = t.match(re); if (!m) return 0; const n = Number(m[1]); if (n < 1) return 0; t = (t.slice(0, m.index) + " " + t.slice(m.index + m[0].length)).trim(); return n; };
  const qty = take(/\b(?:qty|quantity|need|needs)\b\.?\s*[:=]?\s*(\d{1,3})\b(?![\w-])/i)
    || take(/^\(?(\d{1,3})\)?\s*(?:x|×|pcs?\.?|pieces?|ea\.?|each|units?|lamps?|bulbs?)\s+(?:of\s+|for\s+)?(?=\S)/i)
    || take(/^(\d{1,3})\s*[-–:]\s+(?=\S)/)
    || take(/\s(?:x|×)\s?(\d{1,3})$/i)
    || take(/\s\(\s*x?\s*(\d{1,3})\s*(?:x|ea|each|pcs?|units?|lamps?|bulbs?|needed)?\s*\)$/i)
    || take(/[\s,;\t(-](\d{1,3})\s*(?:x|pcs?\.?|pieces?|ea\.?|each|units?|lamps?|bulbs?|needed)\)?$/i)
    || take(/\s*[,;\t]\s*(\d{1,3})$/)
    || take(/\s[-–:=]\s*(\d{1,3})$/)
    || take(/^(\d{1,2})\s+(?=[A-Za-z]{2})/);
  return { text: t.replace(/[\s,;:–-]+$/, "").trim(), qty: qty || 1 };
}

const modelish = (s) => words(s).some((t) => hasDigit(t) && t.length >= 3);
const makersIn = (s) => { const w = words(s); return w.filter((t, i) => MAKERS.has(t) || MAKER_ALIASES[t] || MAKERS.has(w.slice(i, i + 2).join(" "))).length; };

/** The pasted text as one entry per projector. Headings and greetings (no number in them, no maker) are left out. */
export function readList(text) {
  loadIndex(); // the maker names come with it, and this is the first thing a fresh server is asked
  let lines = String(text || "").replace(/\r/g, "").split("\n").map((l) => l.trim()).filter(Boolean);
  const at = lines.map((l) => l.match(/^(\d{1,2})\s*[.)]\s+(?=\S)/));
  const nums = at.filter(Boolean).map((m) => Number(m[1]));
  if (nums.length > 1 && nums.every((n, i) => n === i + 1)) lines = lines.map((l, i) => (at[i] ? l.slice(at[i][0].length) : l));
  const out = [];
  for (const line of lines) {
    const bits = line.split(/\s*[,;]\s*|\s+(?:and|&)\s+(?=[A-Za-z])/i).filter(Boolean);
    const many = bits.filter(modelish).length > 1;
    let maker = "";
    for (const bit of many ? bits : [line]) {
      const { text: t, qty } = readQty(bit);
      const w = words(t);
      if (!w.some(hasDigit)) {
        // "BenQ" alone before its models, or a quantity standing on its own after one.
        if (many && makersIn(t)) maker = t;
        else if (many && out.length && /^\d{1,3}$/.test(bit.trim())) out.at(-1).qty = Number(bit);
        else if (makersIn(t) && w.length <= 6) out.push({ asked: t.slice(0, 90), qty }); // "Sanyo projector": say what is missing
        continue;
      }
      if (/^\d{1,3}$/.test(t) && many && out.length) { out.at(-1).qty = Number(t); continue; }
      if (!w.some((x) => hasDigit(x) && x.length >= 2)) continue;
      if (/@|https?:/i.test(t)) continue;
      const own = makersIn(t) > 0;
      const asked = many && maker && !own ? `${maker} ${t}` : t;
      if (own && many) maker = t.split(/\s+/)[0];
      out.push({ asked: asked.slice(0, 90), qty: Math.min(qty, 999) });
      if (out.length >= MAX_LINES) return out;
    }
  }
  return out;
}

// ------------------------------------------------------------------ one line -> listings that name it
const label = (n) => IDX.models[n][2];
function pickFrom(entries) {
  // entries: model numbers that answer to the same words. Same lamp (a listing or a part number in common) = one projector.
  const grp = (i) => IDX.products[i][2];
  const sets = entries.map((n) => { const [, , , t, f] = IDX.models[n]; const all = [...t, ...f]; return { n, all, name: IDX.models[n][0] + squash(IDX.models[n][1].split(" ")), ids: new Set(all), grps: new Set(all.map(grp).filter((g) => g >= 0)) }; });
  const piles = [];
  for (const s of sets) {
    const hit = piles.find((p) => p.names.has(s.name) || [...s.ids].some((i) => p.ids.has(i)) || [...s.grps].some((g) => p.grps.has(g)));
    if (!hit) piles.push({ ns: [s.n], names: new Set([s.name]), all: [...s.all], ids: s.ids, grps: s.grps });
    else { hit.ns.push(s.n); hit.names.add(s.name); hit.all.push(...s.all); s.ids.forEach((i) => hit.ids.add(i)); s.grps.forEach((g) => hit.grps.add(g)); }
  }
  return piles;
}
const asLamps = (pile) => ({ kind: "lamps", fits: label(pile.ns[0]), idx: [...new Set(pile.all)], named: new Set(pile.ns.flatMap((n) => IDX.models[n][3])) });
const asOptions = (ns) => ({ kind: "choose", options: [...new Map(ns.map((n) => [label(n).toLowerCase(), label(n)])).values()].slice(0, 6) });

export function matchLine(asked) {
  loadIndex();
  const toks = nameWords(asked);
  // The maker can sit anywhere: "Room 12 Epson 1980WU".
  let maker = "", rest = [];
  for (let i = 0; i < toks.length; i++) {
    const s = splitMaker(toks.slice(i));
    if (s.maker) { maker = s.maker; rest = s.rest; break; }
  }
  if (!maker) rest = toks;
  // Our own name for it, word for word (what the "which one?" buttons send back).
  const exact = (IDX.ends.get(squash(rest)) || []).filter((v) => v >= 0 && (!maker || IDX.models[v][0] === maker) && IDX.models[v][1] === rest.join(" "));
  if (maker && exact.length) return asLamps(pickFrom(exact)[0]);
  rest = rest.filter((t) => !FILLER.has(t));
  if (!rest.some(hasDigit)) return { kind: "model" };

  // A lamp part number, whole.
  for (const c of new Set([squash(rest), ...rest, ...rest.slice(1).map((t, i) => rest[i] + t), squash(toks)])) {
    const hit = IDX.codes.get(c);
    if (hit && (c.length >= 6 || LAMP_CODE.test(c))) return { kind: "lamps", fits: "", code: true, idx: hit };
  }

  const ok = (n) => !maker || IDX.models[n][0] === maker;
  const find = (q, whole) => (IDX.ends.get(q) || []).filter((v) => !whole || v >= 0).map((v) => (v >= 0 ? v : -v - 1)).filter(ok);
  const strong = (q) => hasDigit(q) && (maker ? q.length >= 2 : q.length >= 4 && (/[a-z]/.test(q) || q.length >= 5));
  // Widest reading first; words are dropped from the front (a series name ours leaves out), then from the back
  // (a room, a serial number), never a short ending like "ST" or "plus" that makes it a different projector.
  for (let end = rest.length; end > 0; end--) {
    const dropped = rest.slice(end);
    if (dropped.some((t) => !(/^\d+$/.test(t) || t.length >= 4) || t === "plus")) break;
    // No maker named: every projector with that number, so a number two makers share is asked, not assumed.
    for (const whole of maker ? [true, false] : [false]) {
      for (let start = 0; start < end; start++) {
        if (rest.slice(0, start).some((t) => hasDigit(t) && start < end - 1 && rest.slice(start, end).every((x) => /^\d{1,2}$/.test(x)))) break;
        const q = squash(rest.slice(start, end));
        if (!strong(q)) continue;
        const hits = [...new Set(find(q, whole))];
        if (!hits.length) continue;
        const piles = pickFrom(hits);
        // "ED-X10" and "CP-X10" end alike and are different projectors: a series name we dropped, against one of its own, is asked.
        const swapped = start > 0 && !hits.some((n) => squash(IDX.models[n][1].split(" ")) === q);
        if (piles.length === 1 && !swapped) return asLamps(piles[0]);
        return asOptions(piles.map((p) => p.ns[0]));
      }
    }
  }
  // Part of a name: "BenQ MS52" -> MS521, MS522, MS524. The customer picks.
  const q = squash(rest);
  const near = q.length >= 4 ? (IDX.starts.get(q) || []).filter(ok) : [];
  if (near.length) return asOptions(near);
  return { kind: "none", maker, rest };
}

// ------------------------------------------------------------------ the store, live
const store = () => ({ domain: process.env.SHOPIFY_STORE_DOMAIN, token: process.env.SHOPIFY_STOREFRONT_ACCESS_TOKEN, version: process.env.SHOPIFY_API_VERSION || "2026-01" });
const FIELDS = `id title handle productType availableForSale featuredImage{ url(transform:{maxWidth:160}) } variants(first:1){ nodes{ id availableForSale price{ amount } } }`;
export async function ask(query, variables, fetchImpl) {
  const { domain, token, version } = store();
  const r = await fetchImpl(`https://${domain}/api/${version}/graphql.json`, {
    method: "POST", headers: { "content-type": "application/json", "X-Shopify-Storefront-Access-Token": token },
    body: JSON.stringify({ query, variables }), signal: AbortSignal.timeout(12_000),
  });
  const j = await r.json();
  if (!j.data) throw new Error(`store: ${JSON.stringify(j.errors || j).slice(0, 200)}`);
  return j.data;
}
async function readProducts(ids, fetchImpl) {
  const out = new Map(), jobs = [];
  for (let i = 0; i < ids.length; i += 100) jobs.push(ids.slice(i, i + 100));
  for (const data of await Promise.all(jobs.map((part) => ask(`query($ids:[ID!]!){ nodes(ids:$ids){ ... on Product { ${FIELDS} } } }`, { ids: part.map((n) => `gid://shopify/Product/${n}`) }, fetchImpl))))
    for (const p of data.nodes) if (p?.id) out.set(p.id.split("/").pop(), p);
  return out;
}

const priceOf = (p) => Number(p.variants?.nodes?.[0]?.price?.amount) || 0;
const canBuy = (p) => !!(p.availableForSale && p.variants?.nodes?.[0]?.availableForSale && priceOf(p) > 0);
/** One lamp, the Lamp Finder's own order. named = listings titled for this very projector, ahead of a twin titled for another. */
export const bestOf = (list, named = new Set()) => list.filter(Boolean).sort((a, b) => canBuy(b) - canBuy(a) || lampTier(b) - lampTier(a)
  || named.has(b.id) - named.has(a.id) || priceOf(b) - priceOf(a))[0] || null;

/** A listing newer than the index: the live store's own title has to name the projector, maker and model both. */
async function findByTitle({ maker, rest }, fetchImpl) {
  if (!maker || !rest?.length) return null;
  const want = squash(rest);
  const data = await ask(`query($q:String!){ products(first:20, query:$q){ nodes{ ${FIELDS} } } }`, { q: `${maker} ${rest.join(" ")} projector lamp` }, fetchImpl);
  const hits = data.products.nodes.filter((p) => { const t = titleModel(p.title); return t && t.maker === maker && (squash(t.rest) === want || t.rest.some((_, i) => squash(t.rest.slice(i)) === want)); });
  return hits.length ? { p: bestOf(hits), fits: titleModel(bestOf(hits).title).label } : null;
}

// ------------------------------------------------------------------ limits: no AI here, so these only stop a script
const taps = new Map();
let day = { key: "", count: 0 };
export function listRejection(ip, now = Date.now()) {
  const key = new Date(now).toISOString().slice(0, 10);
  if (day.key !== key) day = { key, count: 0 };
  if (day.count >= 3000) return "The list tool is busy today. Please try again tomorrow.";
  const recent = (taps.get(ip) || []).filter((t) => now - t < 60_000);
  if (recent.length >= 15) return "That's a lot of lists in a row. Please wait a minute and try again.";
  recent.push(now);
  if (taps.size > 5000) taps.clear();
  taps.set(ip, recent);
  day.count += 1;
  return null;
}

// ------------------------------------------------------------------ the same list typed into the chat
export const LIST_PAGE = "https://newenglandsupplyhouse.com/pages/projector-lamp-finder";
const money = (n) => `$${n.toFixed(2)}`;
/** Plain rows for the chat reply and the daily chat email. */
export const listText = (rows) => rows.map((r) => {
  const name = `**${r.fits || r.asked}**${r.qty > 1 ? ` (${r.qty})` : ""}`;
  if (r.status === "ok") return `- ${name}: [${r.title}](https://newenglandsupplyhouse.com/products/${r.handle}), ${money(r.price)}${r.qty > 1 ? " each" : ""}, in stock`;
  if (r.status === "soldout") return `- ${name}: [${r.title}](https://newenglandsupplyhouse.com/products/${r.handle}), sold out right now`;
  if (r.status === "choose") return `- ${name}: which one is it? ${r.options.join(", ")}`;
  if (r.status === "model") return `- ${name}: I need the model number on this one`;
  return `- ${name}: no lamp listed for this model`;
}).join("\n");

/** A chat message naming several projectors -> the whole answer, or null to let the chat handle it as usual. */
export async function listReply(message, opts = {}) {
  const list = readList(message);
  if (list.length < 2 || (list.length < 3 && !/\n/.test(String(message).trim()) && makersIn(message) < 2)) return null;
  const rows = await answerList(message, opts);
  const lamps = new Set(rows.filter((r) => r.handle).map((r) => r.handle));
  if (lamps.size < 2) return null; // one lamp under two names is an ordinary question
  return {
    rows, handles: [...lamps],
    text: `Here is the lamp for each projector on your list:\n\n${listText(rows)}\n\nTo add them all to your cart at once, or email the list for a quote, [open your list here](${LIST_PAGE}#list=${encodeURIComponent(list.map((l) => `${l.asked}, ${l.qty}`).join("\n")).replace(/\(/g, "%28").replace(/\)/g, "%29")}). Before you order, check the part number on one old lamp from each model.`,
  };
}

/** The answer the page draws: one row per projector, in the customer's order. */
export async function answerList(text, { fetchImpl = fetch } = {}) {
  const list = readList(text);
  const found = list.map((l) => ({ ...l, m: matchLine(l.asked) }));
  const ids = [...new Set(found.flatMap((f) => (f.m.kind === "lamps" ? f.m.idx.map((i) => String(IDX.products[i][0])) : [])))];
  const live = ids.length ? await readProducts(ids, fetchImpl) : new Map();
  return Promise.all(found.map(async ({ asked, qty, m }) => {
    const row = { asked, qty };
    if (m.kind === "choose") return { ...row, status: "choose", options: m.options };
    if (m.kind === "model") return { ...row, status: "model" };
    let p = null, fits = m.fits || "";
    if (m.kind === "lamps") p = bestOf(m.idx.map((i) => live.get(String(IDX.products[i][0]))), new Set([...(m.named || [])].map((i) => `gid://shopify/Product/${IDX.products[i][0]}`)));
    if (!p && m.kind === "none") { const t = await findByTitle(m, fetchImpl).catch(() => null); if (t) { p = t.p; fits = t.fits; } }
    if (!p) return { ...row, status: "none" };
    return { ...row, status: canBuy(p) ? "ok" : "soldout", fits, title: p.title, handle: p.handle, price: priceOf(p), variantId: Number(p.variants.nodes[0].id.split("/").pop()), image: p.featuredImage?.url || "" };
  }));
}
