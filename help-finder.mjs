// AI Help Finder (tool "help", /help-finder), 2026-12-11.
//
// Answers troubleshooting questions from our own published FAQ pages, the way the parts
// finders answer from the catalog. The FAQ pages are read from the storefront (they grow
// every night), split into their question-and-answer entries, and the entries that best
// match the customer's words are handed to the model as the ONLY material it may answer
// from. The model never sees the web or the catalog here, so it cannot make up a fix.

const STORE = "https://newenglandsupplyhouse.com";

// The FAQ pages the Help Finder reads. Every entry on them is a
// <div class="nesh-faq-item" id="..."> holding one <h3> question and its answer.
export const FAQ_PAGES = [
  { handle: "hvac-troubleshooting-faq", name: "HVAC Troubleshooting FAQ" },
  { handle: "equipment-troubleshooting-faq", name: "Chipper, Stump Grinder & Equipment Troubleshooting FAQ" },
  { handle: "diesel-fault-codes-spn-fmi", name: "Diesel Fault Codes (SPN & FMI)" },
  { handle: "catalytic-converter-troubleshooting-faq", name: "Catalytic Converter Troubleshooting FAQ" },
  { handle: "projector-lamp-troubleshooting-faq", name: "Projector Lamp Troubleshooting FAQ" },
];

const REFRESH_MS = 3 * 60 * 60 * 1000;   // the pages change once a night at most
const RETRY_MS = 5 * 60 * 1000;          // after a failed read, try again sooner
const TOP_ENTRIES = 5;
const MAX_ANSWER_CHARS = 2600;

let cache = { entries: [], loadedAt: 0, failedAt: 0, pages: 0 };
let loading = null;

// ---------- reading the pages ----------
const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", rsquo: "'", lsquo: "'", rdquo: '"', ldquo: '"', mdash: "-", ndash: "-", hellip: "...", middot: "·", deg: "°", times: "x", rarr: "->", uarr: "^" };
function decode(s) {
  return String(s || "")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&([a-z]+);/gi, (m, n) => (ENTITIES[n.toLowerCase()] ?? m));
}
function absolute(href) {
  const h = decode(href).trim();
  if (/^https?:\/\//i.test(h)) return h;
  if (h.startsWith("/")) return STORE + h;
  return "";
}
// HTML of one answer -> plain text the model can read, links kept as "text (url)".
// md = true keeps links as [text](url), for an answer shown to the customer (guides.mjs).
export function htmlToText(html, md = false) {
  return decode(String(html || "").replace(/\r/g, "")
    .replace(/<a\b[^>]*href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/gi, (_, href, text) => {
      const url = absolute(href);
      const label = text.replace(/<[^>]+>/g, "").trim();
      return url ? (md ? `[${label}](${url})` : `${label} (${url})`) : label;
    })
    .replace(/<li\b[^>]*>/gi, "\n- ")
    .replace(/<\/(p|div|ol|ul|h[1-6])>/gi, "\n")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, ""))
    .replace(/[ \t]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{2,}/g, "\n")
    .trim();
}

// Split one FAQ page into its entries. Depth-counted so an entry that ever holds a nested
// <div> still ends at its own closing tag.
export function parseFaqPage(html, page) {
  const out = [];
  const body = String(html || "").replace(/\r/g, "");
  const headings = [...body.matchAll(/<h2\b[^>]*>([\s\S]*?)<\/h2>/gi)].map((m) => ({ at: m.index, text: decode(m[1].replace(/<[^>]+>/g, "")).trim() }));
  const open = /<div class="nesh-faq-item" id="([^"]+)"[^>]*>/g;
  let m;
  while ((m = open.exec(body))) {
    const start = m.index + m[0].length;
    const tag = /<(\/?)div\b[^>]*>/gi;
    tag.lastIndex = start;
    let depth = 1, end = -1, t;
    while ((t = tag.exec(body))) {
      depth += t[1] ? -1 : 1;
      if (!depth) { end = t.index; break; }
    }
    if (end < 0) break;
    const inner = body.slice(start, end);
    const q = /<h3\b[^>]*>([\s\S]*?)<\/h3>/i.exec(inner);
    if (q) {
      const section = headings.filter((h) => h.at < m.index).pop();
      out.push({
        id: m[1],
        page: page.handle,
        pageName: page.name,
        section: section ? section.text : "",
        q: decode(q[1].replace(/<[^>]+>/g, "")).trim(),
        a: htmlToText(inner.slice(q.index + q[0].length)),
        md: htmlToText(inner.slice(q.index + q[0].length), true),
        url: `${STORE}/pages/${page.handle}#${m[1]}`,
      });
    }
    open.lastIndex = end;
  }
  return out;
}

async function fetchPage(page, fetchImpl) {
  const res = await fetchImpl(`${STORE}/pages/${page.handle}`, { headers: { "User-Agent": "nesh-help-finder/1.0" } });
  if (!res.ok) throw new Error(`${page.handle} ${res.status}`);
  return parseFaqPage(await res.text(), page);
}

// Reads every FAQ page; keeps the last good copy of a page that fails to load.
export async function loadFaqs({ force = false, fetchImpl = fetch } = {}) {
  const now = Date.now();
  const fresh = cache.entries.length && now - cache.loadedAt < REFRESH_MS;
  const backoff = !cache.entries.length && cache.failedAt && now - cache.failedAt < 15000;
  if (!force && (fresh || backoff)) return cache.entries;
  if (loading) return loading;
  loading = (async () => {
    const results = await Promise.allSettled(FAQ_PAGES.map((p) => fetchPage(p, fetchImpl)));
    const byPage = new Map(cache.entries.map((e) => [e.page, []]));
    for (const e of cache.entries) byPage.get(e.page).push(e);
    let ok = 0;
    results.forEach((r, i) => {
      if (r.status === "fulfilled" && r.value.length) { byPage.set(FAQ_PAGES[i].handle, r.value); ok++; }
    });
    const entries = FAQ_PAGES.flatMap((p) => byPage.get(p.handle) || []);
    if (entries.length) {
      buildIndex(entries);
      cache = { entries, loadedAt: ok === FAQ_PAGES.length ? Date.now() : Date.now() - REFRESH_MS + RETRY_MS, failedAt: 0, pages: ok };
    } else {
      cache = { ...cache, failedAt: Date.now() };
    }
    return cache.entries;
  })().finally(() => { loading = null; });
  return loading;
}

export function faqStatus() {
  return { entries: cache.entries.length, pages: cache.pages, loadedAt: cache.loadedAt ? new Date(cache.loadedAt).toISOString() : null };
}

// ---------- matching ----------
const STOP = new Set(("a an and are as at be been but by can could did do does doing for from had has have having how i i'm im if in into is it its it's just me my of on or our so some than that the their them then there these they this to too up us was we were what when where which while who why will with would you your yours "
  + "get gets got keep keeps kept still really very also any anything something thing things one ones out off over now again after before about all just need needs want help please hi hello thanks thank tell know dont don't doesnt doesn't wont won't cant can't isnt isn't").split(/\s+/));
// Plain-word stems so "leaking" finds "leaks", "clicks" finds "clicking".
function stem(w) {
  if (w.length > 5 && w.endsWith("ing")) return w.slice(0, -3);
  if (w.length > 4 && w.endsWith("ies")) return w.slice(0, -3) + "y";
  if (w.length > 4 && w.endsWith("ed")) return w.slice(0, -2);
  if (w.length > 4 && w.endsWith("es") && /(ch|sh|x|ss)es$/.test(w)) return w.slice(0, -2);
  if (w.length > 3 && w.endsWith("s") && !w.endsWith("ss")) return w.slice(0, -1);
  return w;
}
// A few words people type that the pages spell another way.
const SYNONYMS = {
  ac: ["air", "condition"], "a/c": ["air", "condition"], aircon: ["air", "condition"],
  tstat: ["thermostat"], stat: ["thermostat"],
  bulb: ["lamp"], minisplit: ["mini", "split"], ductless: ["mini", "split"],
  cat: ["catalytic", "converter"], regen: ["regeneration"],
};
export function tokens(text) {
  const words = String(text || "").toLowerCase()
    .replace(/[’‘]/g, "'").replace(/'/g, "")
    .replace(/[^a-z0-9/]+/g, " ")
    .split(/\s+/).filter(Boolean);
  const out = [];
  for (const w of words) {
    if (STOP.has(w)) continue;
    const syn = SYNONYMS[w];
    if (syn) { out.push(...syn.map(stem)); continue; }
    for (const part of w.split("/")) if (part && !STOP.has(part)) out.push(stem(part));
  }
  return out;
}

let index = { docs: [], df: new Map(), avgLen: 1 };
function buildIndex(entries) {
  const docs = entries.map((e) => {
    const q = tokens(e.q), s = tokens(e.section), a = tokens(e.a);
    const tf = new Map();
    // The question counts three times, the section name twice: a match there is a much
    // better sign the entry is about this problem than a passing mention in an answer.
    for (const t of q) tf.set(t, (tf.get(t) || 0) + 3);
    for (const t of s) tf.set(t, (tf.get(t) || 0) + 2);
    for (const t of a) tf.set(t, (tf.get(t) || 0) + 1);
    return { entry: e, tf, len: q.length * 3 + s.length * 2 + a.length, qset: new Set(q) };
  });
  const df = new Map();
  for (const d of docs) for (const t of d.tf.keys()) df.set(t, (df.get(t) || 0) + 1);
  const avgLen = docs.reduce((n, d) => n + d.len, 0) / Math.max(1, docs.length);
  index = { docs, df, avgLen };
}

// BM25 over the entries. Returns [{ entry, score, matched }] best first.
export function search(query, limit = TOP_ENTRIES) {
  const qt = [...new Set(tokens(query))];
  if (!qt.length || !index.docs.length) return [];
  const N = index.docs.length, k1 = 1.2, b = 0.75;
  const scored = [];
  for (const d of index.docs) {
    let score = 0, matched = 0, inQuestion = 0;
    for (const t of qt) {
      const f = d.tf.get(t);
      if (!f) continue;
      matched++;
      if (d.qset.has(t)) inQuestion++;
      const n = index.df.get(t) || 0;
      const idf = Math.log(1 + (N - n + 0.5) / (n + 0.5));
      score += idf * (f * (k1 + 1)) / (f + k1 * (1 - b + b * d.len / index.avgLen));
    }
    if (!matched) continue;
    // Entries that cover more of the customer's words rank ahead of ones that repeat one word.
    score *= 0.5 + 0.5 * (matched / qt.length) + 0.15 * (inQuestion / qt.length);
    scored.push({ entry: d.entry, score, matched, inQuestion });
  }
  scored.sort((x, y) => y.score - x.score);
  if (!scored.length) return [];
  // Drop the long tail: anything far below the best match is noise, not a second answer.
  const floor = scored[0].score * 0.35;
  return scored.filter((s) => s.score >= floor).slice(0, limit);
}

// ---------- what the model is given ----------
const FAQ_LIST = () => FAQ_PAGES.map((p) => `- ${p.name}: ${STORE}/pages/${p.handle}`).join("\n");

function recentUserText(conversation) {
  const users = (Array.isArray(conversation) ? conversation : []).filter((m) => m && m.role === "user");
  const last = String(users.at(-1)?.content || "");
  // A short follow-up ("it's a gas one", "yes, the oil burner") carries the earlier question with it.
  if (tokens(last).length < 6 && users.length > 1) return `${users.at(-2).content || ""} ${last}`;
  return last;
}

export async function getFaqContext(conversation, opts = {}) {
  let entries = [];
  try { entries = await loadFaqs(opts); } catch { entries = []; }
  if (!entries.length) {
    return {
      text: `FAQ ENTRIES: our help articles could not be loaded right now. Do not answer the troubleshooting question from your own knowledge. Say the help articles are not loading at the moment and give the FAQ page for the topic from this list:\n${FAQ_LIST()}`,
      searchQuery: "", handles: [], urls: [],
    };
  }
  const query = recentUserText(conversation);
  const hits = search(query);
  const urls = hits.map((h) => h.entry.url);
  const blocks = hits.map((h, i) => {
    const e = h.entry;
    const a = e.a.length > MAX_ANSWER_CHARS ? `${e.a.slice(0, MAX_ANSWER_CHARS)}...` : e.a;
    return `[${i + 1}] ${e.pageName} > ${e.section}\nQ: ${e.q}\nLINK: ${e.url}\nA: ${a}`;
  });
  const text = hits.length
    ? `FAQ ENTRIES: the published answers that best match the customer's words, best match first. Some may not be about this customer's problem: use only the ones that are. Answer ONLY from these and from the PROGRAM FACTS in your instructions.\n\n${blocks.join("\n\n")}\n\nALL FAQ PAGES:\n${FAQ_LIST()}`
    : `FAQ ENTRIES: no published answer matches the customer's words. Do not answer from your own knowledge. If the message is too vague to look up, ask ONE short question about what the equipment is doing. Otherwise say our help articles don't cover that yet and give the closest FAQ page from this list:\n${FAQ_LIST()}`;
  return { text, searchQuery: query.slice(0, 300), handles: [], urls };
}

// Every link to one of our FAQ pages in a reply must name an entry that exists. A made-up
// anchor still opens the page, but at the top, which reads as "the bot sent me nowhere".
// Unknown anchors are cut back to the page itself; links to other pages are left alone.
export function gateFaqLinks(reply) {
  // The entries reach the model as "LINK: <url>"; it sometimes copies the label into its answer.
  const text = String(reply || "").replace(/^([ \t]*(?:[-*][ \t]*)?)LINK:[ \t]*(?=\[|https?:)/gm, "$1");
  const known = new Set(cache.entries.map((e) => `${e.page}#${e.id}`));
  if (!known.size) return { reply: text, fixed: [] };
  const fixed = [];
  const out = text.replace(/(https:\/\/newenglandsupplyhouse\.com\/pages\/)([a-z0-9-]+)#([A-Za-z0-9_-]+)/g, (all, base, handle, id) => {
    if (!FAQ_PAGES.some((p) => p.handle === handle)) return all;
    if (known.has(`${handle}#${id}`)) return all;
    fixed.push(`${handle}#${id}`);
    return `${base}${handle}`;
  });
  return { reply: out, fixed };
}

export function _setEntriesForTest(entries) {
  buildIndex(entries);
  cache = { entries, loadedAt: Date.now(), failedAt: 0, pages: FAQ_PAGES.length };
}
