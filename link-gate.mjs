// Every product link in a finder reply must open a real product page.
//
// The model writes each URL itself, retyping the handle from the product results, and it
// sometimes gets one wrong. In the chat log (2026-10-07 to 11-25) it dropped "-rod" from the
// Q3400A1024 listing (3 chats), dropped "epson-" from the Home Cinema 8350 lamp (3 chats),
// dropped "-home" from two Q313A thermopiles, linked a "tlp-x200-lamp" that has never existed,
// and on 2026-11-25 built a link for an Armstrong R36447B006 we have never listed, read off a
// screenshot of another site's page. Each of those was a 404 for the customer.
//
// This runs on the finished reply. A link to a product the search handed the model is kept.
// Any other is looked up; one that does not exist is pointed at the listing it was plainly
// meant to be (same part number, nearly the same words), or taken out.

// Our product pages: the storefront, its myshopify twin, or a relative "/products/..." link.
// A path on another site ("nwfsupply.com/collections/x/products/y") is not ours: the "/" there
// follows a letter, which the relative form refuses.
const STORE_LINK = /(?:https?:\/\/(?:www\.)?(?:newenglandsupplyhouse\.com|[a-z0-9-]+\.myshopify\.com)|(?<![\w/.:%-])(?=\/))(?:\/collections\/[a-z0-9][a-z0-9-]*)?\/products\/([a-z0-9][a-z0-9-]*[a-z0-9]|[a-z0-9])(?:[?#][^\s)\]<>"'`]*)?/gi;
const HANDLE = /^[a-z0-9][a-z0-9-]{0,254}$/;
const MAX_LOOKUPS = 12;
const MAX_SEARCHES = 6;
const MIN_LIKENESS = 0.75;

export const REMOVED_LINK_NOTE =
  "I couldn't confirm a product page on our site for that, so I left the link out. Send me the part number printed on your part and I'll check what we carry.";

export function storeLinksIn(text) {
  return [...String(text || "").matchAll(STORE_LINK)].map((m) => ({ url: m[0], handle: m[1].toLowerCase(), index: m.index }));
}

const words = (handle) => handle.split("-").filter(Boolean);
const isCode = (word) => /\d/.test(word);

// The real handle a broken one was meant to be: every part number in it must be a whole word
// of the candidate, and the two must share at least MIN_LIKENESS of their words. A tie is no
// answer. A handle with no part number in it is never repaired; its words say too little.
export function closestHandle(bad, candidates) {
  const badWords = new Set(words(bad));
  const codes = [...badWords].filter(isCode);
  if (!codes.length) return null;
  const scored = [];
  for (const candidate of new Set(candidates)) {
    if (!candidate || candidate === bad) continue;
    const own = new Set(words(candidate));
    if (!codes.every((code) => own.has(code))) continue;
    const shared = [...badWords].filter((w) => own.has(w)).length;
    const likeness = shared / new Set([...badWords, ...own]).size;
    if (likeness >= MIN_LIKENESS) scored.push({ candidate, likeness });
  }
  scored.sort((a, b) => b.likeness - a.likeness);
  if (!scored.length || (scored[1] && scored[1].likeness === scored[0].likeness)) return null;
  return scored[0].candidate;
}

// Take a link out of the reply: "[label](url)" keeps its label; a line that is only a label
// and the link ("Product page: url") goes; anywhere else the address alone goes.
function removeLink(text, url) {
  const escaped = url.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  let out = text.replace(new RegExp(`\\[([^\\]]*)\\]\\(\\s*${escaped}\\s*\\)`, "g"), "$1");
  out = out.replace(new RegExp(`^[ \\t]*(?:[-*•][ \\t]*)?(?:[A-Za-z][\\w '’-]{0,40}:[ \\t]*)?<?${escaped}>?[ \\t.]*(?:\\r?\\n|$)`, "gm"), "");
  out = out.replace(new RegExp(`[ \\t]*[(<]?${escaped}[)>]?`, "g"), "");
  return out;
}

const tidy = (text) => text
  .replace(/[ \t]+\n/g, "\n")
  .replace(/\n{3,}/g, "\n\n")
  .replace(/[ \t]{2,}/g, " ")
  .replace(/[ \t]+([.,;:!?])/g, "$1")
  .trim();

// lookup(handles) -> Set of the handles that are live products. If it fails, the reply is
// returned unchanged: a lookup outage must not strip good links out of every answer.
// search(term) -> handles of live products for a part number; used only for a dead link
// that none of the known listings repairs (its right listing may not be in this turn's results).
export async function gateProductLinks(reply, { trusted = [], lookup, search } = {}) {
  const text = String(reply || "");
  const links = storeLinksIn(text);
  const result = { reply: text, repaired: [], removed: [] };
  if (!links.length) return result;

  const known = new Set(trusted.map((h) => String(h || "").toLowerCase()).filter(Boolean));
  const unknown = [...new Set(links.map((l) => l.handle))].filter((h) => !known.has(h));
  if (!unknown.length) return result;

  const checkable = unknown.filter((h) => HANDLE.test(h)).slice(0, MAX_LOOKUPS);
  let live;
  try {
    live = await lookup(checkable);
  } catch {
    return { ...result, lookupFailed: true };
  }
  const dead = unknown.filter((h) => checkable.includes(h) && !live.has(h));
  if (!dead.length) return result;

  const real = [...known, ...live];
  let out = text;
  let searches = 0;
  for (const handle of dead) {
    let to = closestHandle(handle, real);
    const codes = words(handle).filter(isCode).sort((a, b) => b.length - a.length);
    if (!to && search && codes.length && searches < MAX_SEARCHES) {
      searches += 1;
      to = closestHandle(handle, await search(codes[0]).catch(() => []));
    }
    for (const link of links.filter((l) => l.handle === handle)) {
      if (to) {
        out = out.split(link.url).join(link.url.replace(new RegExp(`/products/${handle}(?![a-z0-9-])`, "i"), `/products/${to}`));
      } else {
        out = removeLink(out, link.url);
      }
    }
    if (to) result.repaired.push({ from: handle, to });
    else result.removed.push(handle);
  }
  out = tidy(out);
  if (result.removed.length) out = out ? `${out}\n\n${REMOVED_LINK_NOTE}` : REMOVED_LINK_NOTE;
  result.reply = out;
  return result;
}

// ---- everything the reply names is one tap away ------------------------------------------
//
// Jason, 2026-12-14: "always make it easier for the user to get to whatever it is we are showing
// them, whether it be a product, a photo, a policy."
//
// The prompt asks for a link with every part, and the model sometimes gives only the name. On
// 2026-12-07 it listed four ignition modules with prices and wrote "Product page: Nordyne
// 626421R Ignition Control Module" with no address, so the customer had nothing to tap. In the
// log (2026-08-27 to 12-14) 18 of 637 replies named a listing without its link, and all 6 that
// sent the customer to our contact page came without one. So the links are added here, in code.

const DASHES = "-\u2010\u2011\u2012\u2013";
// "2-Speed", "3-Wire", "1-Stage": a count and a unit joined by a dash is a rating too, not a part number.
const RATING = /^\d+(?:[./-]\d+)*-?(?:v|vac|vdc|volt|hz|hp|mfd|uf|btu|btuh|mbh|w|watt|a|amp|f|psi|rpm|k|mm|in|ft|lb|oz|gph|gpm|cfm|ton|stage|speed|spd|pole|wire|way|zone|pack|ph|phase)s?$/i;
const SIZE = /^\d+(?:\.\d+)?(?:x\d+(?:\.\d+)?)+$|^\d{1,3}(?:[-/]\d{1,3}){1,3}[a-z"]*$/i;
const REFRIGERANT = /^r-?\d{2,3}[a-z]?$/i;
const PROJECTOR_TITLE = /\b(?:projector|projection|tv)\b/i;
// "fits KS2004", "cross-reference: SWG-5, SWG-5S", "for example KS2006": the number is there to
// describe something else, not to offer that part.
const ABOUT_ANOTHER = /\b(?:cross[- ]?ref\w*|fits|fitting|replac\w+(?: for)?|compatible with|used (?:in|on|with)|(?:also )?listed as|match(?:es)?(?: for)?|for example|e\.g\.|such as|examples?:)[^.;!?\u2014\n]{0,60}$/i;
const PAGE_LABEL = /product pages?(?: links?)?:[^.;\u2014\n]{0,60}$/i;
const MAX_ADDED_LINKS = 10;
const plainDashes = (text) => String(text || "").replace(/[\u2010\u2011\u2012\u2013]/g, "-");
const squash = (text) => plainDashes(text).toLowerCase().replace(/[^a-z0-9]/g, "");

// The listing's own part numbers, from its title: "S1-025-26363-700", "B1370724",
// "VR8304P4504/B". Sizes and ratings (1/2, 115V, 1130 RPM, 16x25x4) are not part numbers, and
// neither is a number the title only says it fits or replaces.
export function partNumbersInTitle(title) {
  return plainDashes(title).split(/\b(?:for|fits|replaces|replacement for)\b/i)[0].split(/[\s,;()]+/)
    .map((word) => word.replace(/^[^A-Za-z0-9]+|[^A-Za-z0-9]+$/g, ""))
    .filter((word) => /\d/.test(word) && squash(word).length >= 4)
    .filter((word) => !RATING.test(word) && !SIZE.test(word) && !REFRIGERANT.test(word) && !/^\d{1,4}$/.test(word));
}

// Where the reply writes this exact number. A longer number is another part: VR8304P4504 is
// not found inside VR8304P4504/B. "/U" is only a packaging code, so it may follow.
function mentionsOf(text, code) {
  const body = plainDashes(code).split(/[^A-Za-z0-9]+/).filter(Boolean).join(`[${DASHES}./ ]?`);
  const re = new RegExp(`(?<![A-Za-z0-9]|[A-Za-z0-9][${DASHES}/.])${body}(?:/U)?(?![A-Za-z0-9]|[${DASHES}/.][A-Za-z0-9])`, "gi");
  return [...text.matchAll(re)].map((m) => ({ start: m.index, end: m.index + m[0].length }));
}

// Parts of the reply that must stay as written: links, addresses, code marks, and the
// "Options:" line the page turns into buttons.
function untouchable(text) {
  return [...text.matchAll(/\[[^\]]*\]\([^)]*\)|\[[^\]\n]*\]|<?https?:\/\/[^\s<>)]+|(?<![\w/])\/(?:products|pages|policies)\/[^\s)]+|`[^`\n]*`|^[ \t]*(?:\*\*)?options(?:\*\*)?[ \t]*:.*$/gim)]
    .map((m) => [m.index, m.index + m[0].length]);
}
const clashes = (span, ranges) => ranges.some(([a, b]) => span.start < b && span.end > a);

// The bullet or paragraph a mention sits in: up to the next bullet or blank line.
const ITEM_START = /^[ \t]*(?:[-*\u2022]|\d{1,2}[.)])[ \t]+/;
function itemAround(text, at) {
  const lines = [];
  let pos = 0;
  for (const line of text.split("\n")) { lines.push({ start: pos, end: pos + line.length, line }); pos += line.length + 1; }
  let i = lines.findIndex((l) => at >= l.start && at <= l.end);
  let last = i;
  while (i > 0 && !ITEM_START.test(lines[i].line) && lines[i - 1].line.trim()) i -= 1;
  while (last + 1 < lines.length && lines[last + 1].line.trim() && !ITEM_START.test(lines[last + 1].line)) last += 1;
  return text.slice(lines[i].start, lines[last].end);
}
function lineAround(text, at) {
  const start = text.lastIndexOf("\n", at - 1) + 1;
  const end = text.indexOf("\n", at);
  return { start, line: text.slice(start, end < 0 ? text.length : end) };
}

// Grow the link over the rest of the name as the reply wrote it, so the customer taps
// "Nordyne 626421R Ignition Control Module" and not a bare number. Stops at the first word
// that is not in the title.
function nameSpan(text, mention, titleWords) {
  let { start, end } = mention;
  for (;;) {
    const left = text.slice(0, start).match(/([A-Za-z0-9(][A-Za-z0-9()/.&'\u2019\u2010\u2011-]*),?[ ]$/);
    if (!left || !titleWords.has(squash(left[1]))) break;
    start -= left[0].length;
  }
  for (;;) {
    const gap = /\bin$/i.test(text.slice(start, end)) ? "(?:\\.,?|,)?[ ]" : ",?[ ]"; // "3/4 in. 2-Stage"
    const right = text.slice(end).match(new RegExp(`^${gap}([A-Za-z0-9(][A-Za-z0-9()/&'\\u2019\\u2010\\u2011-]*)`));
    if (!right || !titleWords.has(squash(right[1]))) break;
    end += right[0].length;
  }
  const label = text.slice(start, end);
  // Never start or stop inside a bracket: "(Resideo" without its other half.
  return (label.match(/\(/g) || []).length === (label.match(/\)/g) || []).length ? { start, end } : mention;
}

const putLinks = (text, picks) => [...picks].sort((a, b) => b.start - a.start)
  .reduce((out, p) => `${out.slice(0, p.start)}[${out.slice(p.start, p.end)}](${p.url})${out.slice(p.end)}`, text);

// products: [{ handle, title }], the listings the search handed the model this turn, best
// match first. One is linked only where the reply writes that listing's own part number.
// A projector lamp's title carries the PROJECTOR's number, which a reply also writes when it
// only talks about the projector, and one projector has several lamps. So a lamp or projector
// filter is linked only when the reply spells out its whole title and links no product itself.
export function linkNamedProducts(reply, products = []) {
  const text = String(reply || "");
  const result = { reply: text, added: [] };
  if (!text || !products.length) return result;

  const linked = new Set(storeLinksIn(text).map((l) => l.handle));
  const listings = products
    .filter((p) => p && HANDLE.test(String(p.handle || "")) && p.title)
    .map((p) => {
      const words = new Set(plainDashes(p.title).split(/[\s,;]+/).map(squash).filter(Boolean));
      return { handle: p.handle, codes: partNumbersInTitle(p.title), words, plain: [...words].filter((w) => w.length > 2 && !/\d/.test(w)), lamp: PROJECTOR_TITLE.test(p.title) };
    })
    .filter((p) => p.codes.length && !(p.lamp && linked.size));
  // The longest title first among lamps: "... Lamp With Original Ushio Bulb" before "... Lamp".
  const ordered = [...listings.filter((p) => !p.lamp), ...listings.filter((p) => p.lamp).sort((a, b) => b.words.size - a.words.size)];
  // A number already linked to one listing is done, even if a second listing carries it too.
  const done = new Set(listings.filter((p) => linked.has(p.handle)).flatMap((p) => p.codes.map(squash)));
  const blocked = untouchable(text);
  const picks = [];
  const taken = () => [...blocked, ...picks.map((x) => [x.start, x.end])];

  for (const p of ordered) {
    if (picks.length >= MAX_ADDED_LINKS) break;
    if (linked.has(p.handle) || p.codes.some((c) => done.has(squash(c)))) continue;
    let best = null;
    for (const mention of p.codes.flatMap((code) => mentionsOf(text, code))) {
      if (clashes(mention, taken())) continue;
      const { start, line } = lineAround(text, mention.start);
      const before = text.slice(start, mention.start);
      const labelled = PAGE_LABEL.test(before);
      if (!labelled && (ABOUT_ANOTHER.test(before) || storeLinksIn(itemAround(text, mention.start)).length)) continue;
      const said = new Set(plainDashes(line).split(/[\s,;:()*]+/).map(squash));
      const likeness = p.plain.length ? p.plain.filter((w) => said.has(w)).length / p.plain.length : 1;
      if (p.lamp && likeness < 1) continue;
      const score = (labelled ? 2 : 0) + likeness;
      if (!best || score > best.score) best = { mention, score };
    }
    if (!best) continue;
    const span = nameSpan(text, best.mention, p.words);
    picks.push({ ...(clashes(span, taken()) ? best.mention : span), handle: p.handle, url: `${STORE}/products/${p.handle}` });
    p.codes.forEach((c) => done.add(squash(c)));
  }
  return picks.length ? { reply: putLinks(text, picks), added: picks.map((p) => p.handle) } : result;
}

// ---- every choice that is a part is a link too ----------------------------------------------
//
// Jason, 2026-12-20: "whenever we're giving a suggestion or option, make sure that they are
// always hyperlinks. Always make it easy for the user to get to the product. And don't forget
// add to cart."
//
// The page turns a final "Options: A | B" line into tap buttons, and a tap only sends the choice
// as the customer's next message. In a re-ask of 299 real questions (2026-12-20) "Carrier furnace
// ignitor" came back as "What number is on yours?" with Options: Carrier LH33ZG001 | Carrier
// LH33WZ008 | ... and no link to any of them. The prompt (ONE_TAP_NOTE) asks for each choice to
// be listed with its link; where a reply still leaves one out, the listing is added here as a
// bullet above the buttons. Add to cart follows from the link (buy-button.mjs).
const OPTIONS_LINE = /^[ \t]*(?:\*\*)?options(?:\*\*)?[ \t]*:(?:\*\*)?[ \t]*(.*)$/im;
const MAX_OPTION_LINKS = 4;

// products: [{ handle, title, price?, available? }], the listings the searches found, best match first.
export function linkOptionParts(reply, products = []) {
  const text = String(reply || "");
  const result = { reply: text, added: [] };
  const line = text.match(OPTIONS_LINE);
  if (!line || !products.length) return result;

  const linked = new Set(storeLinksIn(text).map((l) => l.handle));
  const listings = products
    .filter((p) => p && HANDLE.test(String(p.handle || "")) && p.title)
    .map((p) => ({ ...p, codes: partNumbersInTitle(p.title).map(squash) }));

  const picks = [];
  for (const raw of line[1].split("|")) {
    const option = raw.replace(/\*\*/g, "").trim();
    if (!option) continue;
    // A choice that names a part number gets the first listing that carries it (best match first).
    // A choice in words ("Goodman rollout switch") is a kind of part, not one part: tapping it
    // brings up those parts with their links, and picking one listing for it here would be a guess.
    const codes = partNumbersInTitle(option).map(squash);
    const match = codes.length ? listings.find((p) => codes.some((c) => p.codes.includes(c))) : null;
    if (match && !linked.has(match.handle) && !picks.some((p) => p.handle === match.handle)) picks.push(match);
    if (picks.length >= MAX_OPTION_LINKS) break;
  }
  if (!picks.length) return result;

  // Written the way the finder has always listed parts (name, price, "Product page"), and put
  // where it always put them: above the question, so the reply looks the same as any other list.
  const bullets = picks.map((p) => `- **${p.title}**${p.price ? ` \u2014 ${p.price}` : ""}${p.available === false ? " \u2014 Sold out right now" : ""} \u2014 [Product page](${STORE}/products/${p.handle})`).join("\n");
  const before = text.slice(0, line.index).replace(/\s+$/, "");
  const paragraphs = before.split(/\n{2,}/);
  const last = paragraphs[paragraphs.length - 1] || "";
  const questionLast = paragraphs.length > 1 && /\?\s*$/.test(last) && !/^[ \t]*[-*\u2022]/m.test(last) && last.length <= 200;
  const body = questionLast ? [...paragraphs.slice(0, -1), bullets, last].join("\n\n") : [before, bullets].filter(Boolean).join("\n\n");
  result.reply = `${body}\n\n${text.slice(line.index)}`;
  result.added = picks.map((p) => p.handle);
  return result;
}

// The store pages a reply may name. "has" is any address that already counts as that link.
const STORE = "https://newenglandsupplyhouse.com";
const STORE_PAGES = [
  { name: "Return policy", url: `${STORE}/pages/return-policy`, has: /\/(?:pages\/return-policy|policies\/refund-policy)/i, says: /\b(?:returns?|refund) policy\b/gi },
  { name: "Shipping policy", url: `${STORE}/policies/shipping-policy`, has: /\/policies\/shipping-policy/i, says: /\bshipping policy\b/gi },
  { name: "Privacy policy", url: `${STORE}/policies/privacy-policy`, has: /\/policies\/privacy-policy/i, says: /\bprivacy policy\b/gi },
  { name: "Terms of service", url: `${STORE}/policies/terms-of-service`, has: /\/policies\/terms-of-service/i, says: /\bterms of service\b/gi },
  { name: "Contact page", url: `${STORE}/pages/contact`, has: /\/pages\/contact\b/i, says: /\bcontact (?:page|form)\b/gi, or: /\bcontact (?:us|our store|the store|our team)\b/gi },
  { name: "Help Center", url: `${STORE}/pages/help-center`, has: /\/pages\/help-center/i, says: /\bhelp center\b/gi },
  { name: "AI Parts Finder", url: `${STORE}/pages/parts-finder`, has: /\/pages\/parts-finder/i, says: /\b(?:AI )?(?:HVAC )?Parts Finder\b/gi },
  { name: "Projector Lamp Finder", url: `${STORE}/pages/projector-lamp-finder`, has: /\/pages\/projector-lamp-finder/i, says: /\b(?:AI )?Projector Lamp Finder\b/gi }
];
const SOMEONE_ELSES = /\b(?:manufacturer|maker|supplier|seller|brand|their|its)(?:['\u2019]s|s['\u2019])?\s+$/i;

export function linkStorePages(reply) {
  const text = String(reply || "");
  const blocked = untouchable(text);
  const picks = [];
  for (const page of STORE_PAGES) {
    if (page.has.test(text)) continue;
    const m = [...text.matchAll(page.says), ...(page.or ? text.matchAll(page.or) : [])].find((x) => !clashes({ start: x.index, end: x.index + x[0].length }, blocked)
      && !SOMEONE_ELSES.test(text.slice(0, x.index)));
    if (m) picks.push({ start: m.index, end: m.index + m[0].length, url: page.url, name: page.name });
  }
  return picks.length ? { reply: putLinks(text, picks), added: picks.map((p) => p.name) } : { reply: text, added: [] };
}

// Goes to the model with every HVAC and lamp question, so its wording fits the links.
export const ONE_TAP_NOTE =
  "LINKS: anything you show or mention must be one tap away, right where you mention it. Give every product you name its own link from the search results, in the same bullet or sentence. " +
  "Never write \"Product page:\" without the address after it, and never offer to send a link or a page later; give it now. " +
  "A part you offer as a choice is a link too: when the Options line names parts (or projector models whose lamp is in the results), list each one above it as its own bullet with its name, price and link, so the customer can open it or buy it without answering. " +
  "When you mention one of our policies or pages, link it there: " + STORE_PAGES.map((p) => `${p.name} ${p.url}`).join("; ") + ". Mention one only when the customer's question calls for it. " +
  "If the customer asks about returns, refunds, shipping or local pickup, give that policy's link (pickup is in the shipping policy) and do not state terms you were not given.";

async function storefront(query, variables, env) {
  const storeDomain = env.SHOPIFY_STORE_DOMAIN;
  const token = env.SHOPIFY_STOREFRONT_ACCESS_TOKEN;
  const apiVersion = env.SHOPIFY_API_VERSION || "2026-01";
  if (!storeDomain || !token) throw new Error("storefront not configured");
  const res = await fetch(`https://${storeDomain}/api/${apiVersion}/graphql.json`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Shopify-Storefront-Access-Token": token },
    body: JSON.stringify({ query, variables }),
    signal: AbortSignal.timeout(6000)
  });
  const payload = await res.json().catch(() => ({}));
  if (!res.ok || payload.errors?.length) throw new Error(payload?.errors?.[0]?.message || `Storefront lookup failed (${res.status})`);
  return payload.data || {};
}

// Handles of live products the store's own search returns for a part number.
export async function storefrontSearchHandles(term, env = process.env) {
  const data = await storefront(`query LinkGateSearch($q: String!) {
    search(query: $q, first: 10, types: [PRODUCT]) { nodes { ... on Product { handle } } }
  }`, { q: String(term || "").slice(0, 60) }, env);
  return (data.search?.nodes || []).map((n) => n?.handle).filter(Boolean);
}

// Which of these handles are live products, read from the Storefront API (the same channel the
// finder's search reads, so a handle it returned is never called dead here).
export async function storefrontLiveHandles(handles, env = process.env) {
  const wanted = handles.filter((h) => HANDLE.test(h));
  if (!wanted.length) return new Set();
  const query = `query LinkGate(${wanted.map((_, i) => `$h${i}: String!`).join(", ")}) {
    ${wanted.map((_, i) => `p${i}: product(handle: $h${i}) { handle }`).join("\n    ")}
  }`;
  const data = await storefront(query, Object.fromEntries(wanted.map((h, i) => [`h${i}`, h])), env);
  const live = new Set();
  wanted.forEach((h, i) => {
    if (data[`p${i}`]?.handle) live.add(h);
  });
  return live;
}
