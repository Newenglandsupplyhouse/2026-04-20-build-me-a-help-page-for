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
  ["control board", /\b(?:control |circuit |pc |main )?boards?\b|\bpcb\b|\bcontrol modules?\b/i, /\bboard\b|control module/i],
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
// Every kind named in a message, in the order they are written ("blower motor capacitor" = blower motor, then capacitor).
// Each match is blanked out, so "pressure switch" is not read again as "switch".
function kindSpots(text) {
  let t = String(text); const out = [];
  for (const k of KINDS) { const m = t.match(k[1]); if (m) { out.push([m.index, m[0].length, k]); t = t.slice(0, m.index) + " ".repeat(m[0].length) + t.slice(m.index + m[0].length); } }
  return out.sort((a, b) => a[0] - b[0]);
}
const kindsIn = (text) => kindSpots(text).map((x) => x[2]);
// A part asked for in words the kinds above do not have ("wiring harness", "door latch", "wash arm") is matched to the
// part names on the unit's own list (2027-01-02). These words say nothing about which part it is.
const FILLER = new Set("a an the i we im ive id need needs needed want wants wanted looking look find get got buy order ordering do does did you your have has had carry sell stock is are was be been there here any some this that these those it its for my our of on in to at by with from and or plus also both too as so if but what whats which where when who how much many price prices priced cost costs part parts piece pieces replacement replacements replace replaced replacing new oem genuine original factory unit units model models number numbers serial hi hello hey thanks thank please can could would will should may me us show tell give send bad broken broke dead old loud noisy think thinks went out not working work works fit fits fitting goes go going one ones all list right correct same exact kit kits assembly assy set complete whole entire just only still now today asap help ton tons volt volts amp amps stage stages speed phase btu".split(" "));
// Words that mean the shopper wants something other than a part picked from the list: the whole list is shown, as before.
const NOT_A_PART = /\b(?:manuals?|diagrams?|schematics?|warrant(?:y|ies)|instructions?|install(?:ation|ing)?|specs?|specifications?|info(?:rmation)?|problems?|issues?|errors?|codes?|leaks|leaking|nois(?:e|es|y)|pdf|tonnage|size|sizes|age|year|btu|seer|shipping|ship|delivery|returns|return policy|pickup|discount|breakdown|exploded|everything)\b/i;
// What kind of unit it is. Said next to a model number, it is not the part.
const UNIT_WORDS = /\b(?:(?:natural |lp |propane )?(?:gas|oil|electric)[- ]fired |(?:gas|oil|electric|propane) (?=furnaces?\b|boilers?\b|water heaters?\b|unit heaters?\b|packs?\b))?(?:furnaces?|boilers?|water heaters?|unit heaters?|space heaters?|heat pumps?|air conditioners?|air conditioning|air handlers?|mini[- ]?splits?|ductless|ice (?:machines?|makers?)|dish ?washers?|condensing units?|rooftops?(?: units?)?|package(?:d)? units?|a c|hvac|fryers?|ovens?|freezers?|refrigerators?|walk[- ]?ins?)\b/gi;
const STEM = { wiring: "wire", wires: "wire", wired: "wire", ignitor: "igniter", ignitors: "igniter", xfmr: "transformer", xformer: "transformer", thermister: "thermistor", gasketing: "gasket", tubing: "tube", piping: "pipe" };
const stem = (w) => STEM[w] || (w.length > 4 && /[^s]s$/.test(w) ? w.replace(/(ch|sh|x)es$/, "$1").replace(/s$/, "") : w);
// Kinds so wide that the shopper's own word is the better pick: "thermistor" is not every sensor, "control board" is not every board.
const WIDE = new Set(["motor", "sensor", "switch", "valve", "control board", "filter", "coil", "burner", "pilot"]);
const an = (w) => (/^[aeiou]/i.test(w) ? "an" : "a");
const ASK = ["Igniter", "Motor", "Control board", "Gas valve"];
const plural = (n, w) => `${n.toLocaleString("en-US")} ${w}${n === 1 ? "" : "s"}`;

// data: { brands: {slug: {name, makers: [product brand]}}, models: [[slug, number, type, list]], lists: [[product index]], products: [[handle, title, number, price, stock, cartId, group, maker]] }
// also: { "slug/number": [other ways the plate prints it] }; two models under one of these = the same unit made in more than one version
// notes: { list: { product index: "which units of this model it is for" } }
// list: 0 and up = its list; -1 = we have its list and carry nothing on it; -2 = no confirmed list

// The unit lists held small (2026-12-31). A big file has millions of units, so they are not kept as one array per
// unit. They sit in a few long columns of bytes and numbers, and a unit is put back together only when it is needed.
//   number: the model number as printed. key: the same number as norm() gives it. brand and type: small codes.
//   order: every key that can be looked up (a unit's own number, and its other spellings from "also"), sorted, so a
//   number or the start of one is found by halving. Units with the same key stay in file order.
// Use: const p = unitPacker(); p.model(m) p.list(l) p.product(p) for each row, p.set("brands", ...) for the rest, then p.done().
const NOT_UNITS = "That is not a unit data file.";
export function unitPacker() {
  const codes = new Map(), slugs = [], typeCodes = new Map(), otherTypes = new Map(), types = [], odd = new Map(), bare = [], products = [], rest = {};
  let n = 0, withList = 0, numEnd = 0, keyEnd = 0, itemEnd = 0, nLists = 0;
  let num = new Uint8Array(1 << 16), key = new Uint8Array(1 << 16), numOff = new Uint32Array(1 << 12), keyOff = new Uint32Array(1 << 12);
  let brand = new Uint16Array(1 << 12), type = new Uint16Array(1 << 12), list = new Int32Array(1 << 12), items = new Uint32Array(1 << 14), itemOff = new Uint32Array(1 << 12);
  // A column grows (and is cut to size at the end) by moving its memory, so the old copy is given back at once
  // instead of waiting to be cleaned up. Where that is not on offer, it is copied.
  const resize = (a, len) => { if (typeof a.buffer.transfer === "function") return new a.constructor(a.buffer.transfer(len * a.BYTES_PER_ELEMENT)); const b = new a.constructor(len); b.set(a.subarray(0, Math.min(len, a.length))); return b; };
  const room = (a, need) => (need <= a.length ? a : resize(a, Math.max(need, a.length + (a.length >> 1))));
  const trim = (a, len) => (a.length - len > 4096 ? resize(a, len) : a);
  const text = (a, from, to) => { let s = ""; for (; from < to; from += 8192) s += String.fromCharCode.apply(null, a.subarray(from, Math.min(to, from + 8192))); return s; };

  function model(m) {
    if (!Array.isArray(m) || typeof m[0] !== "string" || typeof m[1] !== "string" || !Number.isInteger(m[3]) || m[3] < -2147483648 || m[3] > 2147483647) throw new Error(NOT_UNITS);
    let c = codes.get(m[0]); if (c === undefined) { c = slugs.length; if (c > 65535) throw new Error(NOT_UNITS); codes.set(m[0], c); slugs.push(m[0]); }
    const known = typeof m[2] === "string" ? typeCodes : otherTypes, tk = typeof m[2] === "string" ? m[2] : String(JSON.stringify(m[2])); let t = known.get(tk); if (t === undefined) { t = types.length; if (t > 65535) throw new Error(NOT_UNITS); known.set(tk, t); types.push(m[2]); }
    const s = m[1], len = s.length; let j = 0, ke = keyEnd, digit = false;
    num = room(num, numEnd + len); key = room(key, keyEnd + len); numOff = room(numOff, n + 2); keyOff = room(keyOff, n + 2); brand = room(brand, n + 1); type = room(type, n + 1); list = room(list, n + 1);
    // Plain letters and numbers (nearly every model number): the bytes are kept and the key is made in the same pass.
    for (; j < len; j++) { const ch = s.charCodeAt(j); if (ch > 127) break; num[numEnd + j] = ch; if (ch >= 48 && ch <= 57) { key[ke++] = ch; digit = true; } else if (ch >= 65 && ch <= 90) key[ke++] = ch; else if (ch >= 97 && ch <= 122) key[ke++] = ch - 32; }
    if (j < len) { odd.set(n, s); const k = norm(s); key = room(key, keyEnd + k.length); ke = keyEnd; digit = /\d/.test(k); for (let i = 0; i < k.length; i++) key[ke++] = k.charCodeAt(i); } else numEnd += len;
    if (!digit) bare.push(n);
    numOff[n + 1] = numEnd; keyOff[n + 1] = keyEnd = ke; brand[n] = c; type[n] = t; list[n] = m[3]; if (m[3] >= 0) withList++; n++;
  }
  function addList(l) {
    if (!Array.isArray(l)) throw new Error(NOT_UNITS);
    items = room(items, itemEnd + l.length); itemOff = room(itemOff, nLists + 2);
    for (let i = 0; i < l.length; i++) { const x = l[i]; if (!Number.isInteger(x) || x < 0 || x > 4294967295) throw new Error(NOT_UNITS); items[itemEnd++] = x; }
    itemOff[++nLists] = itemEnd;
  }

  function done() {
    const { brands, also } = rest;
    for (const s of slugs) if (brands == null || brands[s] == null) throw new Error(NOT_UNITS);
    num = trim(num, numEnd); numOff = trim(numOff, n + 1); brand = trim(brand, n); type = trim(type, n); list = trim(list, n); items = trim(items, itemEnd); itemOff = trim(itemOff, nLists + 1);
    const number = (i) => (odd.size && odd.has(i) ? odd.get(i) : text(num, numOff[i], numOff[i + 1]));
    const unit = (i) => [slugs[brand[i]], number(i), types[type[i]], list[i]];

    // Other spellings ("also") are extra keys for the same unit. They go after the units' own keys, in file order.
    // wordy: the few units that can be named without a number ("CGt", "Ultra Oil"), with their other spellings.
    const extra = [], wordy = [], spelled = also != null && !(typeof also === "object" && !Object.keys(also).length);
    const look = (i, digit) => {
      const s = number(i), xs = also?.[`${slugs[brand[i]]}/${s}`] || []; let words = !digit;
      if (!Array.isArray(xs) || xs.some((x) => typeof x !== "string")) throw new Error(NOT_UNITS);
      if (xs.length) { const k = text(key, keyOff[i], keyOff[i + 1]); for (const x of xs) { const kx = norm(x); if (!/\d/.test(x)) words = true; if (kx === k) continue;
        key = room(key, keyEnd + kx.length); keyOff = room(keyOff, n + extra.length + 2); for (let j = 0; j < kx.length; j++) key[keyEnd++] = kx.charCodeAt(j); keyOff[n + extra.length + 1] = keyEnd; extra.push(i); } }
      if (words) wordy.push([i, xs]);
    };
    // Only a unit whose brand and number length fit one of the "also" keys can have other spellings, so only those are looked up.
    const may = new Set(); if (spelled && typeof also === "object") for (const k of Object.keys(also)) for (const [slug, c] of codes) if (k.startsWith(`${slug}/`)) may.add(c * 4294967296 + k.length - slug.length - 1);
    if (spelled) { let b = 0; for (let i = 0; i < n; i++) { const digit = bare[b] !== i; if (!digit) b++; if (!digit || typeof also !== "object" || odd.has(i) || may.has(brand[i] * 4294967296 + numOff[i + 1] - numOff[i])) look(i, digit); } } else for (const i of bare) look(i, false);
    key = trim(key, keyEnd); keyOff = trim(keyOff, n + extra.length + 1);
    const noNumber = new Map(); for (const i of bare) { const k = text(key, keyOff[i], keyOff[i + 1]), a = noNumber.get(k); if (a) a.push(i); else noNumber.set(k, [i]); }

    // order: the ids of every key with a number in it (a unit's own) and every other spelling, sorted by key, then by unit, then as added.
    let total = n - bare.length + extra.length; const order = new Uint32Array(total), unitOf = (e) => (e < n ? e : extra[e - n]);
    { let o = 0, b = 0, x = 0; for (let i = 0; i < n; i++) { if (bare[b] === i) b++; else order[o++] = i; while (x < extra.length && extra[x] === i) order[o++] = n + x++; } }
    sortKeys(order, key, keyOff);
    const size = (e) => keyOff[e + 1] - keyOff[e];
    // how the key at one place in the order compares with a typed key: below 0 = it sorts first
    const against = (e, k) => { const from = keyOff[e], len = keyOff[e + 1] - from, m = Math.min(len, k.length); for (let i = 0; i < m; i++) { const d = key[from + i] - k.charCodeAt(i); if (d) return d; } return len - k.length; };
    const starts = (e, k) => { const from = keyOff[e]; if (keyOff[e + 1] - from < k.length) return false; for (let i = 0; i < k.length; i++) if (key[from + i] !== k.charCodeAt(i)) return false; return true; };
    const same = (a, b) => { let i = keyOff[a], j = keyOff[b]; const end = keyOff[a + 1]; if (end - i !== keyOff[b + 1] - j) return false; while (i < end) if (key[i++] !== key[j++]) return false; return true; };
    const first = (k) => { let lo = 0, hi = total; while (lo < hi) { const mid = (lo + hi) >> 1; if (against(order[mid], k) < 0) lo = mid + 1; else hi = mid; } return lo; };
    // Every key that starts with k, in order: fn(length of the key, where its units start in the order, where they end). fn returns false to stop.
    function each(k, fn) { let p = first(k); while (p < total && starts(order[p], k)) { let q = p + 1; while (q < total && same(order[q], order[p])) q++; if (fn(size(order[p]), p, q) === false) break; p = q; } }
    const span = (p, q) => { const out = []; for (; p < q; p++) out.push(unitOf(order[p])); return out; };
    // The units filed under one key, as unit positions, in file order. Nothing under it: null.
    const at = (k) => { const p = first(k); let q = p; while (q < total && against(order[q], k) === 0) q++; return q > p ? span(p, q) : null; };
    // Does the key at p match k, where ? in k stands for any one character?
    const like = (p, k) => { const from = keyOff[order[p]]; for (let i = 0; i < k.length; i++) { const c = k.charCodeAt(i); if (c !== 63 && key[from + i] !== c) return false; } return true; };
    const keyChar = (p, i) => key[keyOff[order[p]] + i];
    // Every key that starts with k, one at a time (a key held by two units comes twice): fn(length of the key, its place in the order).
    function eachOne(k, fn) { for (let p = first(k); p < total && starts(order[p], k); p++) fn(size(order[p]), p); }
    // A brand's units that have a list, in file order; k = letters and numbers the model number must hold.
    // Returns how many there are and the first `keep` of them.
    // mine: every unit's position, grouped by brand and in file order inside a brand, so a brand's page reads only its own units.
    const mineFrom = new Uint32Array(slugs.length + 1), mine = new Uint32Array(n);
    { for (let i = 0; i < n; i++) mineFrom[brand[i] + 1]++; for (let c = 0; c < slugs.length; c++) mineFrom[c + 1] += mineFrom[c]; const next = mineFrom.slice(); for (let i = 0; i < n; i++) mine[next[brand[i]]++] = i; }
    const inBrand = (slug, k, keep) => { const c = codes.get(slug); return c === undefined || !n ? { total: 0, units: [] } : brandScan(mine, mineFrom[c], mineFrom[c + 1], list, key, keyOff, Uint8Array.from(k, (x) => x.charCodeAt(0)), keep); };
    // Units whose own number has this key (never the other spellings).
    const own = (k) => (/\d/.test(k) ? (at(k) || []) : noNumber.get(k) || []).filter((i, j, a) => a.indexOf(i) === j && against(i, k) === 0);
    // "brand/KEY" -> do we hold a list for that unit?
    const hasList = (s) => { const cutAt = String(s).lastIndexOf("/"); if (cutAt < 0) return false; const c = codes.get(String(s).slice(0, cutAt)), k = String(s).slice(cutAt + 1); return c !== undefined && /^[A-Z0-9]*$/.test(k) && own(k).some((i) => brand[i] === c && list[i] >= 0); };
    const listOf = (li) => (Number.isInteger(li) && li >= 0 && li < nLists ? Array.from(items.subarray(itemOff[li], itemOff[li + 1])) : undefined);
    // Gives the columns' memory back at once (a new file is about to be read and both must never be held together).
    // After this the lists are empty: every lookup finds nothing, so a question still in flight goes on to the usual answer.
    const free = () => { for (const a of [num, numOff, key, keyOff, brand, type, list, items, itemOff, order, mine]) if (typeof a.buffer.transfer === "function" && !a.buffer.detached) a.buffer.transfer(0); n = 0; total = 0; nLists = 0; wordy.length = 0; noNumber.clear(); odd.clear(); };
    return { packed: true, count: n, withList, lists: nLists, brands, products, notes: rest.notes, made: rest.made, brandList: rest.brandList, free,
      slugs, unit, number, slugOf: (i) => slugs[brand[i]], listNo: (i) => list[i], at, each, eachOne, span, like, keyChar, inBrand, own, hasList, listOf, wordy };
  }
  return { model, list: addList, product: (p) => { products.push(p); }, set: (k, v) => { rest[k] = v; }, done };
}
// The same, from a whole data object already in memory (the private phone copy and the tests).
export function packUnits(data) {
  const p = unitPacker();
  for (const m of data.models) p.model(m);
  for (const l of data.lists) p.list(l);
  for (const x of data.products) p.product(x);
  for (const k of ["brands", "also", "notes", "made", "brandList"]) p.set(k, data[k]);
  return p.done();
}
// One brand's units that have a list and whose key holds the wanted letters and numbers: how many, and the first `keep`.
function brandScan(mine, from, to, list, key, keyOff, want, keep) {
  const units = [], kn = want.length, k0 = want[0]; let total = 0;
  for (let x = from; x < to; x++) {
    const i = mine[x]; if (list[i] < 0) continue;
    if (kn) { const last = keyOff[i + 1] - kn; let p = keyOff[i], hit = false; for (; p <= last; p++) { if (key[p] !== k0) continue; let j = 1; while (j < kn && key[p + j] === want[j]) j++; if (j === kn) { hit = true; break; } } if (!hit) continue; }
    if (total < keep) units.push(i);
    total++;
  }
  return { total, units };
}
// Sorts key ids by their key bytes, then by id order as given (the ids come in already in file order).
function sortKeys(order, key, keyOff) {
  const tmp = new Uint32Array(order.length), count = new Uint32Array(38);
  const less = (a, b, d) => { let i = keyOff[a] + d, j = keyOff[b] + d; const ie = keyOff[a + 1], je = keyOff[b + 1]; while (i < ie && j < je) { const x = key[i++] - key[j++]; if (x) return x < 0; } return ie - i < je - j; };
  // bucket of the character at depth d: 0 = the key has ended, then 0-9, then A-Z
  const bucket = (e, d) => { const p = keyOff[e] + d; if (p >= keyOff[e + 1]) return 0; const c = key[p]; return c < 65 ? c - 47 : c - 54; };
  const todo = [[0, order.length, 0]];
  while (todo.length) {
    const [lo, hi, d] = todo.pop();
    if (hi - lo < 32) { for (let i = lo + 1; i < hi; i++) { const e = order[i]; let j = i; while (j > lo && less(e, order[j - 1], d)) { order[j] = order[j - 1]; j--; } order[j] = e; } continue; }
    count.fill(0); for (let i = lo; i < hi; i++) count[bucket(order[i], d) + 1]++;
    for (let b = 1; b < 38; b++) count[b] += count[b - 1];
    const startOf = Array.from(count);
    for (let i = lo; i < hi; i++) { const e = order[i]; tmp[lo + count[bucket(e, d)]++] = e; }
    order.set(tmp.subarray(lo, hi), lo);
    for (let b = 1; b < 37; b++) if (startOf[b + 1] - startOf[b] > 1) todo.push([lo + startOf[b], lo + startOf[b + 1], d + 1]);
  }
}

// data: the object above, or the same thing already packed (the server packs the file as it reads it).
export function unitEngine(data) {
  const S = data.packed ? data : packUnits(data), { brands, products } = S, byPart = new Map();
  const push = (m, k, v) => { const a = m.get(k); if (a) a.push(v); else m.set(k, [v]); };
  products.forEach((p, i) => { const k = norm(p[2]); if (k.length > 3 && /\d/.test(k)) push(byPart, k, i); });
  // A unit as [brand slug, number, type, list], made when asked for. byModel.get(key) = the units under that key, in file order.
  const byModel = { get: (k) => S.at(k)?.map(S.unit) };
  // A label typed whole ("Carrier 59SC5A040S14"): the unit with that brand name and that number. The last one in the file wins.
  const heads = S.slugs.map((slug) => [`${brands[slug].name} `.toUpperCase(), slug]);
  const byLabel = (t) => { let best = -1; for (const [head, slug] of heads) { if (!t.startsWith(head)) continue; const rest = t.slice(head.length); for (const i of S.own(norm(rest))) if (i > best && S.slugOf(i) === slug && S.number(i).toUpperCase() === rest) best = i; } return best < 0 ? null : S.unit(best); };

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

  const longerThan = (k, slug) => { const out = []; S.each(k, (len, p, q) => { if (len !== k.length) for (const i of S.span(p, q)) if (!slug || S.slugOf(i) === slug) out.push(S.unit(i)); }); return out; };
  // Every brand the shorter number is filed under, so a sister brand's longer version is seen too.
  const longerAll = (k, hit) => [...new Set(hit.map((m) => m[0]))].flatMap((slug) => longerThan(k, slug));
  function findUnits(text, brand) {
    for (const [said, k, , , after] of numbersIn(text)) {
      // A brand name after the number ("LSN363HLV3 LG") is the brand, never an ending.
      const next = after && brandIn(after) ? "" : after;
      let hit = byModel.get(k); if (!hit) continue;
      if (brand && hit.some((m) => m[0] === brand)) hit = hit.filter((m) => m[0] === brand);
      // A short number in the middle of a sentence is not enough to call it a model.
      const rest = norm(text).replace(norm(brands[hit[0][0]].name), "");
      if (k.length < 5 && !(brand && hit[0][0] === brand) && !alone(text, k) && rest !== k) continue;
      // "SWA150L 107" is its own model. With an ending we do not know, ask; never fall back to the shorter number.
      if (next && (/\d/.test(next) || /^[A-Z]{1,3}$/.test(next)) && !/^\d{1,2}$/.test(next)) { const longer = longerThan(k, ""); if (longer.length) return { words: said, key: k, hit, versions: [...hit, ...longer], ending: next }; }
      // A one or two digit ending ("250FAU 14B 4") can be a count in a sentence, or the end of a model. When this number has versions with a short ending ("250FAU 14B R"), ask.
      if (next && /^\d{1,2}$/.test(next)) { const longer = longerAll(k, hit).filter((m) => norm(m[1]).length - k.length <= 2); if (longer.length) return { words: said, key: k, hit, versions: [...hit, ...longer], ending: next }; }
      // Some names carry words ("10ACW w 6-Way Vlv", "8CW-HW, No Valve"). When the next word starts one of those longer names, ask.
      if (next && norm(next)) { const start = k + norm(next).slice(0, 3), longer = longerAll(k, hit).filter((m) => norm(m[1]).startsWith(start)); if (longer.length) return { words: said, key: k, hit, versions: [...hit, ...longer], ending: next }; }
      return { words: said, key: k, hit };
    }
    return null;
  }
  function findPart(text) { for (const [s, k] of numbersIn(text)) { const hit = byPart.get(k); if (hit && (k.length > 4 || alone(text, k))) return { key: k, said: s, hit }; } return null; }

  // Close numbers, only ever offered as a question.
  function near(raw, brand) {
    const k = normQ(raw), out = []; if (k.replace(/\?/g, "").length < 5) return out;
    // Only keys that start the same way can match, so only that stretch of the sorted keys is read.
    if (k.includes("?")) S.eachOne(k.slice(0, k.indexOf("?")), (len, p) => { if (len === k.length && S.like(p, k)) out.push(...S.span(p, p + 1).map(S.unit)); });
    else { const need = Math.max(5, Math.ceil(k.length * 0.7)), sc = []; S.each(k.slice(0, need), (len, p, q) => { let i = need; while (i < k.length && i < len && S.keyChar(p, i) === k.charCodeAt(i)) i++; sc.push([i, Math.abs(len - k.length), p, q]); }); sc.sort((a, b) => b[0] - a[0] || a[1] - b[1]); for (const s of sc.slice(0, 12)) out.push(...S.span(s[2], s[3]).map(S.unit)); }
    return (brand ? out.filter((m) => m[0] === brand) : out).slice(0, 4);
  }

  const label = (m) => `${brands[m[0]].name} ${m[1]}`;
  const row = (i) => { const p = products[i]; return { i, handle: p[0], title: p[1], number: p[2], price: p[3], stock: p[4], cart: p[5], group: p[6] }; };
  const pack = (title, sub, ids, note, li) => ({ title, sub, note: note || "", parts: ids.map((i) => { const w = S.notes?.[li]?.[i]; return w ? { ...row(i), only: w } : row(i); }) });
  const which = (said, hit) => (hit.every((m) => m[0] === hit[0][0]) ? `The **${said}** was made in more than one version, and the parts differ. Check the label on your unit. Which is yours?` : `More than one brand uses **${said}**. Which is yours?`);

  function showUnit(m, lead = "") {
    const unit = { brand: m[0], model: m[1] }, name = label(m);
    if (m[3] >= 0) {
      const ids = S.listOf(m[3]), inStock = ids.filter((i) => products[i][4]).length;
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
    const whole = byLabel(t.toUpperCase()); if (whole) return showUnit(whole);
    const asPart = /^part number\s+/i.test(t), asUnit = /^unit model\s+/i.test(t), b = brandIn(t);
    // a few units have no number in the name ("CGt", "Ultra Oil"): only when the brand is said too
    const named = (n) => !/\d/.test(n) && new RegExp(`(^|[^a-z0-9])${n.replace(/[^a-z0-9]+/gi, "[ -]?")}($|[^a-z0-9])`, "i").test(t.replace(new RegExp(brands[b].name.replace(/[^a-z0-9]+/gi, ".?"), "i"), " "));
    const plain = b && !asPart ? S.wordy.filter(([i, also]) => S.slugOf(i) === b && (named(S.number(i)) || also.some(named))).map(([i]) => S.unit(i)) : [];
    const found = asPart ? null : findUnits(t.replace(/^unit model\s+/i, ""), b) || (plain.length ? { key: norm(plain[0][1]), words: plain[0][1], hit: plain } : null), part = asUnit ? null : findPart(t.replace(/^part number\s+/i, ""));
    // A long message that gives a unit and also a part number we carry (a buyer listing every number they know) is read by the assistant, not answered from one of the numbers.
    if (found && part && part.key !== found.key && t.split(/\s+/).length > 30) return null;
    if (found && !(part && part.key.length > found.key.length)) {
      if (part && part.key === found.key && !asUnit && !b) return { reply: `**${found.hit[0][1]}** is a unit model and also a part number we carry. Which do you mean?\n\nOptions: Unit model ${found.hit[0][1]} | Part number ${products[part.hit[0]][2]}` };
      if (found.versions) { const near3 = found.versions.slice(1).sort((x, y) => (norm(y[1]).startsWith(found.key + norm(found.ending).slice(0, 2)) - norm(x[1]).startsWith(found.key + norm(found.ending).slice(0, 2)))).slice(0, 3); return { reply: `I don't have **${found.hit[0][1]} ${found.ending}** exactly. Versions of a model can use different parts. Which one is on your plate?\n\nOptions: ${[...new Set([found.hit[0], ...near3].map(label))].join(" | ")}${near3.length ? "" : " | None of these"}` }; }
      if (found.hit.length > 1) return { reply: `${which(found.words, found.hit)}\n\nOptions: ${found.hit.slice(0, 8).map(label).join(" | ")}` };
      const one = found.hit[0], left = cut(t, found.words), rest = left.replace(/[^\s]*\d[^\s]*/g, " "), unitOf = { brand: one[0], model: one[1] };
      if (one[3] >= 0) {
        const picked = pick(unitOf, one, rest, false); if (picked) return picked;
        // A short ending after a whole model number that we could not use ("58HDX080 10116 Z9"): show the list, and say which number it is for.
        const tail = String(t).split(new RegExp(String(found.words).split(" ").map((x) => x.replace(/[^A-Za-z0-9]/g, "\\$&")).join("[^A-Za-z0-9]+"), "i"))[1] || "", [end = "", then = ""] = tail.trim().split(/\s+/);
        const odd = /^[A-Za-z0-9-]{1,4}$/.test(end) && (/\d/.test(end) ? !/^(?:tons?|hp|volts?|v|stage|speed|btu|wire|pack|pcs?|x|of|or|and)$/i.test(then) : /^[A-Z]{1,3}$/.test(end) && !then) && !brandIn(end) && !FILLER.has(end.toLowerCase()) && !wordsIn(rest).length;
        return odd ? showUnit(one, `I read your model as **${one[1]}** and did not use the ending **${end}**. Check the model on your plate. `) : showUnit(one);
      }
      const ks = kindsIn(rest.replace(UNIT_WORDS, " ")), k = ks[ks.length - 1];
      return k ? narrow(unitOf, one, k) : showUnit(one);
    }
    if (part) return partAnswer(products[part.hit[0]][2], part.hit, unit);

    const k = kindOf(t), short = t.split(/\s+/).length <= 9;
    if (unit) {
      const m = unit.brand && byModel.get(norm(unit.model))?.find((x) => x[0] === unit.brand);
      if (short && m && m[3] >= 0) { const picked = pick(unit, m, t, true); if (picked) return picked; }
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

  // The words of a message that can name a part: no brand names, no unit words, no filler, no numbers.
  function wordsIn(text) {
    let T = ` ${String(text).toUpperCase().replace(UNIT_WORDS, " ").replace(/[^A-Z0-9]+/g, " ").trim()} `;
    for (const [n] of names) if (T.includes(` ${n} `)) T = T.split(` ${n} `).join("  ");
    return [...new Set(T.toLowerCase().split(" ").filter((w) => w.length > 2 && !/\d/.test(w) && !FILLER.has(w)).map(stem))];
  }
  const stems = new Map();
  const titleOf = (i) => { let v = stems.get(i); if (!v) { const words = products[i][1].toLowerCase().split(/[^a-z0-9]+/).filter(Boolean); v = [words.map(stem), words.join("")]; stems.set(i, v); } return v; };
  const says = (i, w) => { const [ws, joined] = titleOf(i); return ws.some((x) => x === w || (w.length > 4 && x.startsWith(w)) || (x.length > 4 && w.startsWith(x))) || (w.length > 5 && joined.includes(w)); };
  // The part or parts a message asks for, out of this unit's own list. Returns null when the message names no part.
  // follow: a later message in the chat. There it only ever narrows, and never says "none", because the message may not be about a part at all.
  function pick(unit, m, text, follow) {
    const name = label(m), all = S.listOf(m[3]), hard = String(text).replace(UNIT_WORDS, " ");
    const spots0 = kindSpots(hard); if (!spots0.length && NOT_A_PART.test(hard)) return null;
    const spots = spots0, kinds = spots.map((x) => x[2]), words = wordsIn(hard), phrase = words.join(" "), short = hard.trim().split(/\s+/).length <= 16 && words.length <= 6;
    const of = (k) => all.filter((i) => k[2].test(products[i][1])), withAll = (ids, ws) => ids.filter((i) => ws.every((w) => says(i, w)));
    const show = (ids, what, lead) => ({ reply: lead || `${ids.length === 1 ? "This is the one match" : `These ${ids.length} match`} for **${what}** on the parts list for the **${name}**.${ids.length > 1 ? " A unit can list more than one version, so match the number on your old part." : ""}`, unit, list: pack(`${name}: ${what}`, `${plural(ids.length, "part")} on your unit's list`, ids, "", m[3]) });
    const none = (what, not) => ({ reply: `None of the parts we carry for the **${name}** is listed as ${an(what)} ${what}. If you have the number on the old part, send it and I'll check it.\n\nOptions: ${["Show all parts", ...onList(all, not)].join(" | ")}`, unit });
    const closest = (ids, what) => show(ids, what, `I don't see one listed as **${phrase}**. ${ids.length === 1 ? "This is the one" : `These ${ids.length} are the`} **${what}** ${ids.length === 1 ? "part" : "parts"} on the list for the **${name}**. Match the number on your old part.`);
    // Two or more parts asked for at once ("the inducer and the board")
    // Only when a joining word sits between them: "pump bearing gasket" is one part.
    if (kinds.length > 1 && /\band\b|&|,|\+|\bplus\b|\balso\b|\bor\b/i.test(hard.slice(spots[0][0] + spots[0][1], spots[spots.length - 1][0]))) {
      const got = kinds.map((k) => [k, of(k)]), ids = all.filter((i) => got.some(([, x]) => x.includes(i))), found = got.filter(([, x]) => x.length).map(([k]) => k[0]), missing = got.filter(([, x]) => !x.length).map(([k]) => k[0]);
      if (!ids.length) return follow ? null : none(missing.join(" or "), null);
      const what = found.join(" and ");
      return show(ids, what, `${ids.length === 1 ? "This is the one match" : `These ${ids.length} match`} for **${found.join("** and **")}** on the parts list for the **${name}**.${missing.length ? ` None is listed as ${an(missing[0])} ${missing.join(" or ")}.` : ""} Match the number on your old part.`);
    }
    if (kinds.length) {
      // The last kind written is the part ("blower motor capacitor" is a capacitor); the other words say which one.
      const k = kinds[kinds.length - 1], ids = of(k), extra = wordsIn(hard.replace(k[1], " "));
      if (!extra.length || !short) {
        const own = k[0].split(" "), mine = short && WIDE.has(k[0]) && words.some((w) => !own.includes(w)) ? withAll(ids, words) : [];
        return mine.length && mine.length < ids.length ? show(mine, phrase) : follow && !ids.length ? null : narrow(unit, m, k);
      }
      const exact = withAll(ids, extra); if (exact.length) return exact.length === ids.length ? narrow(unit, m, k) : show(exact, phrase);
      const byName = withAll(all, words); if (byName.length) return show(byName, phrase);
      return ids.length ? closest(ids, k[0]) : follow ? null : none(phrase, k);
    }
    if (!words.length || !short || words.length > 4) return null;
    const exact = withAll(all, words); if (exact.length) return show(exact, phrase);
    const head = words[words.length - 1], some = words.length > 1 ? withAll(all, [head]) : [];
    if (some.length) return closest(some, head);
    return follow ? null : none(phrase, null);
  }

  const onList = (ids, not) => { const out = []; for (const k of KINDS) if (k !== not && ids.some((i) => k[2].test(products[i][1]))) { out.push(k[0][0].toUpperCase() + k[0].slice(1)); if (out.length === 3) break; } return out; };
  function narrow(unit, m, k) {
    const name = m ? label(m) : `${brands[unit.brand] ? `${brands[unit.brand].name} ` : ""}${unit.model}`;
    if (m && m[3] >= 0) {
      const all = S.listOf(m[3]), ids = all.filter((i) => k[2].test(products[i][1]));
      if (!ids.length) return { reply: `None of the parts we carry for the **${name}** is listed as ${/^[aeiou]/i.test(k[0]) ? "an" : "a"} ${k[0]}. If you have the number on the old part, send it and I'll check it.\n\nOptions: ${["Show all parts", ...onList(all, k)].join(" | ")}`, unit };
      return { reply: `${ids.length === 1 ? "This is the one match" : `These ${ids.length} match`} for **${k[0]}** on the parts list for the **${name}**.${ids.length > 1 ? " A unit can list more than one version, so match the number on your old part." : ""}`, unit, list: pack(`${name}: ${k[0]}`, `${plural(ids.length, "part")} on your unit's list`, ids, "", m[3]) };
    }
    if (m && m[3] === -1) return showUnit(m);
    const ids = sameBrand(unit, k);
    if (!ids.length) return { reply: `We don't have a confirmed ${k[0]} for the **${name}**. If you can read the number on the old part, send it or a photo of it and I'll look up that exact number.`, unit };
    return { reply: `We don't have a parts list for the **${name}**, so I can't confirm which ${k[0]} fits. If you have the number on the old part, send it and I'll look up that exact one.`, unit, list: pack(`${brands[unit.brand].name} parts: ${k[0]}`, plural(ids.length, "part"), ids, NOT_SURE) };
  }

  function partAnswer(said, ids, unit) {
    const m = unit?.brand && byModel.get(norm(unit.model))?.find((x) => x[0] === unit.brand); let lead = `We carry **${said}**.`;
    if (m && m[3] >= 0) { const all = S.listOf(m[3]), on = ids.filter((i) => all.includes(i)); lead = on.length ? `Yes, **${said}** is on the parts list for your **${label(m)}**.` : `We carry **${said}**, but it is not on the parts list we have for your **${label(m)}**, so I can't confirm it fits.`; if (on.length) ids = on; }
    else if (unit?.model) lead += ` I don't have a parts list for your **${unit.model}**, so I can't confirm the fit. If this is the number on your old part, it's the same part number.`;
    return { reply: lead, unit: unit || undefined, list: pack(said, plural(ids.length, "listing"), ids, "", m && m[3]) };
  }

  // Models that start with what is being typed
  function suggest(q, n = 6) {
    const b = brandIn(q), words = b ? String(q).toUpperCase().replace(new RegExp(names.filter((x) => x[1] === b).map((x) => x[0].replace(/ /g, "[^A-Z0-9]+")).join("|")), " ") : q, k = norm(words), out = [];
    if (k.length < 3 || !/\d/.test(k)) return out;
    S.each(k, (len, p, q) => { if (!(out.length < n)) return false; for (const i of S.span(p, q)) { if ((b && S.slugOf(i) !== b) || !(S.listNo(i) >= 0)) continue; const m = S.unit(i); if (!out.some((x) => x.label === label(m))) out.push({ label: label(m), type: m[2], count: S.listOf(m[3]).length }); } });
    return out.slice(0, n);
  }
  function brandModels(slug, q = "", n = 60) {
    // Only the first n are put together; any other n (a negative one cuts from the end) gets them all, as slice does.
    const all = S.inBrand(slug, norm(q), Number.isInteger(n) && n >= 0 ? n : Infinity);
    return { name: brands[slug]?.name || "", total: all.total, models: all.units.slice(0, n).map(S.unit).map((m) => ({ label: label(m), number: m[1], type: m[2], count: S.listOf(m[3]).length })) };
  }
  return { answer, suggest, brandModels, brandIn, size: { models: S.count, products: products.length } };
}
