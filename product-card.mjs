// The product page, in the chat, when the finder has the exact part (Jason, 2026-12-20:
// "When we nail an exact product ... and we are 100% matching what the customer is asking
// for, provide all of the product page details right here in the chat with the add to cart
// button. Let's save them a step and a click").
//
// The server decides, never the page and never the model. A reply gets the card only when
// ALL of these hold:
//   - it links exactly one of our listings, asks nothing back and offers no choices,
//   - it doesn't hedge ("closest", "likely", "similar" ...),
//   - the customer's own words are that listing: a number they typed is the listing's SKU,
//     barcode or one of its cross-reference numbers, or every word they typed is in its
//     title (at least two words, one of them with a digit),
//   - the listing can go in the cart in one tap (buy-button.mjs: on sale, one option, a
//     price, not read out of stock earlier in this chat).
// Anything less keeps the plain link and the small "Add to cart" pill, as before.
// Off switch: PRODUCT_CARD=off on the service (BUY_BUTTON=off also turns it off).

import { productHandlesIn, outOfStockReadIn } from "./stock-check.mjs";
import { buyButtonOn, buyTools, cartLink } from "./buy-button.mjs";

const STORE = "https://newenglandsupplyhouse.com";
const HANDLE = /^[a-z0-9][a-z0-9-]{0,254}$/;
const MAX_IMAGES = 6;
const MAX_DESCRIPTION = 6000;

export const productCardOn = (env = process.env) =>
  buyButtonOn(env) && String(env.PRODUCT_CARD || "").trim().toLowerCase() !== "off";

// ---- is it the exact part? ---------------------------------------------------------

// Words that say nothing about which part: the asking, not the part.
const FILLER = new Set(("a an the and or of for to in on at with by from is are was it its this that these those i im me my we our you your " +
  "do does did have has had carry carries sell sells stock stocked get got need needs want wants looking look find finding search " +
  "can could would will please thanks thank hi hello hey any some one new replacement replace part parts number no model item " +
  "price prices cost much how what whats which where there available availability buy order ordering purchase").split(" "));

const squash = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]/g, "");
const words = (s) => String(s || "").toLowerCase().replace(/['’]/g, "").split(/[^a-z0-9]+/).filter(Boolean);

// The customer's typed turns, newest first: the last message alone, then the last three
// together (a part named over two turns: "vent rite" ... "the 31").
function customerTexts(conversation) {
  const typed = (conversation || []).filter((m) => m && m.role === "user")
    .map((m) => (typeof m.content === "string" ? m.content : "")).filter(Boolean);
  if (!typed.length) return [];
  const last = typed[typed.length - 1];
  const lastThree = typed.slice(-3).join(" ");
  return lastThree === last ? [last] : [last, lastThree];
}

// A number the customer typed that is this listing's own: SKU, barcode or cross-reference.
// Short numbers are left out ("31" is not a part number); the title rule below covers those.
function namesListingNumber(text, numbers) {
  const own = new Set(numbers.map(squash).filter((n) => n.length >= 4 && /\d/.test(n)));
  if (!own.size) return false;
  const toks = words(text);
  for (let i = 0; i < toks.length; i++) {
    // "0130F00506", and also "0130 F00506" or "S1-025-32625-000" typed in pieces.
    let joined = "";
    for (let j = i; j < Math.min(toks.length, i + 5); j++) {
      joined += toks[j];
      if (own.has(joined)) return true;
    }
  }
  return false;
}

// Every word the customer typed (the asking words aside) is in the listing's title.
function wordsAreTitle(text, title) {
  const asked = words(text).filter((w) => !FILLER.has(w));
  if (asked.length < 2 || !asked.some((w) => /\d/.test(w))) return false;
  const t = words(title);
  const inTitle = new Set(t);
  for (let i = 0; i + 1 < t.length; i++) inTitle.add(t[i] + t[i + 1]); // "ventrite" for "Vent-Rite"
  return asked.every((w) => inTitle.has(w));
}

export function isExactAsk(conversation, product) {
  const numbers = [
    ...(product.variants?.nodes || []).flatMap((v) => [v.sku, v.barcode]),
    ...(product.crossRefs || [])
  ].filter(Boolean);
  return customerTexts(conversation).some((text) =>
    namesListingNumber(text, numbers) || wordsAreTitle(text, product.title));
}

const HEDGE = /\b(closest|likely|probably|possibl[ey]|similar|alternative|substitute|equivalent|comparable|instead|may (?:fit|work)|might|should (?:fit|work)|not (?:an? )?exact|not sure|can(?:'|’)?t confirm|cannot confirm|don(?:'|’)?t (?:carry|list|have)|do not (?:carry|list|have))\b/i;

// The reply itself is a plain "we have it": no question back, no choices, no hedging.
export function replyIsPlainYes(reply) {
  const text = String(reply || "").replace(/https?:\/\/\S+/g, " ");
  if (/\?/.test(text)) return false;
  if (/^\s*(?:\*\*)?options(?:\*\*)?\s*:/im.test(text)) return false;
  return !HEDGE.test(text);
}

// ---- the listing, made safe to show ------------------------------------------------

const escapeHtml = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
// The page's own text escapes are kept as they are; a bare "&" or stray "<" is escaped.
const safeText = (s) => String(s).replace(/&(?!(?:[a-z][a-z0-9]{1,30}|#\d{1,7}|#x[0-9a-f]{1,6});)/gi, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

// A sentence that gives a phone number or an email address (the finders give none), and,
// outside the equipment listings, one that says where a part ships from (Jason, 2026-12-19:
// an HVAC answer never says where it ships from; a lamp answer only when asked). Same test as the model's reading copy.
const CONTACT = (s) => /[\w.+-]+@[\w-]+\.[a-z]{2,}/i.test(s)
  || (/\b(call|phone|tel|text|reach|contact)\b/i.test(s) && /\(?\b\d{3}\)?[-.\s]\d{3}[-.\s]\d{4}\b/.test(s));
const SHIPS_FROM = (s) => /\bships?\s+(?:out\s+)?from\b|\bshipped\s+from\b|\bmissouri\b|\bwarehouse\b/i.test(s);

const BLOCK = new Set(["p", "ul", "ol", "li", "h2", "h3", "h4", "h5", "h6", "table", "thead", "tbody", "tr", "td", "th", "br"]);
const INLINE = new Set(["b", "strong", "i", "em", "u", "sub", "sup"]);
const DROP_WITH_CONTENT = /<(script|style|iframe|object|embed|form|svg|video|audio|noscript|template)\b[\s\S]*?<\/\1\s*>/gi;

// The listing's description as plain, safe HTML: a short list of tags, no attributes, no
// links, no images, nothing that runs. Sentences the finders never say are left out.
export function safeDescription(html, { keepContact = false, keepShipsFrom = false } = {}) {
  const src = String(html || "").slice(0, 40000).replace(/<!--[\s\S]*?-->/g, "").replace(DROP_WITH_CONTENT, "");
  const banned = (s) => (!keepContact && CONTACT(s)) || (!keepShipsFrom && SHIPS_FROM(s));
  const out = [];
  const open = [];
  for (const part of src.split(/(<[^>]*>)/)) {
    if (!part) continue;
    if (part.startsWith("<")) {
      const m = part.match(/^<\s*(\/?)\s*([a-z][a-z0-9]*)/i);
      if (!m) continue;
      let tag = m[2].toLowerCase();
      if (tag === "h1") tag = "h3";
      if (tag === "div" || tag === "section" || tag === "article") { if (m[1]) out.push("<br>"); continue; }
      if (!BLOCK.has(tag) && !INLINE.has(tag)) continue;
      if (tag === "br") { out.push("<br>"); continue; }
      if (m[1]) {
        const at = open.lastIndexOf(tag);
        if (at === -1) continue;
        while (open.length > at) out.push(`</${open.pop()}>`);
      } else {
        open.push(tag);
        out.push(`<${tag}>`);
      }
      continue;
    }
    const kept = part.split(/(?<=[.!?])\s+/).filter((s) => !banned(s)).join(" ");
    if (kept.trim()) out.push(safeText(kept));
    else if (/^\s+$/.test(part)) out.push(" ");
  }
  while (open.length) out.push(`</${open.pop()}>`);
  let result = out.join("");
  // A sentence split across bold or italic tags slips past the per-piece test: drop its whole
  // paragraph or bullet.
  result = result.replace(/<(p|li|td|th|h[2-6])>((?:(?!<\/?\1>)[\s\S])*)<\/\1>/g, (whole, _tag, inner) =>
    banned(inner.replace(/<[^>]+>/g, " ")) ? "" : whole);
  result = result
    .replace(/<(p|li|ul|ol|h[2-6]|b|strong|i|em|u)>\s*<\/\1>/g, "")
    .replace(/(?:\s*<br>\s*){2,}/g, "<br>")
    .replace(/^(?:\s*<br>\s*)+|(?:\s*<br>\s*)+$/g, "")
    .trim();
  return result.length > MAX_DESCRIPTION ? "" : result;
}

// Photos come only from Shopify's own file servers.
const shopifyImage = (url) => /^https:\/\/cdn\.shopify\.com\/[^\s"'<>]+$/.test(String(url || ""));
const money = (amount) => {
  const n = Number(amount);
  return Number.isFinite(n) && n > 0 ? `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : "";
};

// Cross-reference numbers from the listing's tags (same rule as the search's own, server.mjs
// crossReferenceTags): a part number, not a housekeeping tag, and not already in the title.
export function crossRefsOf(product, limit = 24) {
  const titleUp = String(product.title || "").toUpperCase();
  return (product.tags || []).filter((t) =>
    t.length >= 4 && /[0-9]/.test(t) && /[A-Za-z-]/.test(t) && !t.includes(" ")
    && !/^[0-9.]+ ?(w|v|va|hp|a|amp|k|kw)$/i.test(t)
    && !/^import-/i.test(t) && !/^[0-9]{4}-[0-9]{2}(-[0-9]{2})?$/.test(t)
    && !/^(oos-|supplier-|core-|nesh-|gyt-|mm-|internal-|alt-)/i.test(t)
    && !titleUp.includes(t.toUpperCase())
  ).slice(0, limit);
}

const EQUIPMENT_COLLECTIONS = /^(replacement-catalytic-converters-bandit-morbark-vermeer|metavic-log-loader-parts-accessories|industrial-equipment-parts|equipment-for-sale|chipper-knives|tree-care.*)$/;
function isEquipment(product) {
  const tags = (product.tags || []).map((t) => String(t).toLowerCase());
  return (product.collections?.nodes || []).some((c) => EQUIPMENT_COLLECTIONS.test(String(c?.handle || "")))
    || tags.some((t) => /^(catalytic[- ]converter|industrial-equipment|wood[- ]chipper|dpf|dpf-cleaning)$/.test(t))
    || /wood chipper|industrial equipment|equipment (parts|service)|cab glass/i.test(String(product.productType || ""));
}

// One listing in full. The supplier (vendor) is confidential and is never asked for.
export async function lookupListing(handle, env = process.env) {
  const storeDomain = env.SHOPIFY_STORE_DOMAIN;
  const token = env.SHOPIFY_STOREFRONT_ACCESS_TOKEN;
  const apiVersion = env.SHOPIFY_API_VERSION || "2026-01";
  if (!storeDomain || !token || !HANDLE.test(handle)) return null;
  const res = await fetch(`https://${storeDomain}/api/${apiVersion}/graphql.json`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Shopify-Storefront-Access-Token": token },
    body: JSON.stringify({
      query: `query CardListing($handle: String!) { product(handle: $handle) {
        handle title productType tags availableForSale descriptionHtml onlineStoreUrl
        collections(first: 12) { nodes { handle } }
        images(first: ${MAX_IMAGES}) { nodes { url(transform: { maxWidth: 900 }) altText } }
        variants(first: 2) { nodes { id sku barcode availableForSale price { amount } compareAtPrice { amount } } }
      } }`,
      variables: { handle }
    }),
    signal: AbortSignal.timeout(8000)
  });
  const payload = await res.json().catch(() => ({}));
  if (!res.ok || payload.errors?.length) throw new Error(payload?.errors?.[0]?.message || `Storefront lookup failed (${res.status})`);
  return payload.data?.product || null;
}

// What the page draws. null = not a listing that gets a card.
export function cardFrom(product, tool, skip = new Map()) {
  if (!product || !product.handle || !product.onlineStoreUrl || !product.availableForSale || skip.has(product.handle)) return null;
  const variants = product.variants?.nodes || [];
  if (variants.length !== 1) return null;
  const [v] = variants;
  const price = money(v.price?.amount);
  const href = cartLink(v.id, tool);
  if (!v.availableForSale || !price || !href) return null;
  const was = Number(v.compareAtPrice?.amount) > Number(v.price.amount) ? money(v.compareAtPrice.amount) : "";
  const equipment = isEquipment(product);
  return {
    handle: product.handle,
    title: String(product.title || "").slice(0, 200),
    url: `${STORE}/products/${product.handle}`,
    price,
    ...(was ? { was } : {}),
    ...(v.sku ? { sku: String(v.sku).slice(0, 60) } : {}),
    ...(product.productType ? { type: String(product.productType).slice(0, 80) } : {}),
    crossRefs: crossRefsOf(product).map((t) => escapeHtml(t)),
    images: (product.images?.nodes || []).filter((i) => shopifyImage(i?.url)).slice(0, MAX_IMAGES)
      .map((i) => ({ url: i.url, alt: String(i.altText || product.title || "").replace(/\s*\[[^\]]*\]\s*/g, " ").trim().slice(0, 200) })),
    descriptionHtml: safeDescription(product.descriptionHtml, { keepContact: equipment, keepShipsFrom: equipment }),
    cart: href
  };
}

export async function productCardOffer(conversation, reply, tool, env = process.env, lookup = lookupListing) {
  if (!productCardOn(env) || !buyTools.has(tool)) return null;
  const handles = productHandlesIn(reply, 3);
  if (handles.length !== 1 || !replyIsPlainYes(reply)) return null;
  const product = await lookup(handles[0], env);
  if (!product || product.handle !== handles[0]) return null;
  const withRefs = { ...product, crossRefs: crossRefsOf(product, 60) };
  if (!isExactAsk(conversation, withRefs)) return null;
  return cardFrom(product, tool, outOfStockReadIn(conversation));
}

// ---- the early look ----------------------------------------------------------------
// Jason, 2026-12-29: show the matched listing as soon as the catalog search finds it, while
// the answer is still being checked. Stricter than the card itself, since no reply exists yet:
// the customer's LATEST message alone must be the listing (its SKU, barcode, a cross-reference
// number, or its title), exactly one of the first listings the search returned may match, and
// it must pass the card's own rule (in stock, one option, a price). The page shows it without
// "Add to cart" and takes it away unless the finished answer gives the card for the same part.
// Off switch: EARLY_CARD=off (PRODUCT_CARD=off and BUY_BUTTON=off turn it off too).
const EARLY_LOOKUPS = 5;
export const earlyCardOn = (env = process.env) =>
  productCardOn(env) && String(env.EARLY_CARD || "").trim().toLowerCase() !== "off";

export async function earlyCardOffer(conversation, handles, tool, env = process.env, lookup = lookupListing) {
  if (!earlyCardOn(env) || !buyTools.has(tool)) return null;
  const latest = [...(conversation || [])].reverse().find((m) => m && m.role === "user");
  const text = latest && typeof latest.content === "string" && !(Array.isArray(latest.images) && latest.images.length) ? latest.content : "";
  if (!text) return null;
  const tryHandles = [...new Set((handles || []).filter((h) => HANDLE.test(String(h || ""))))].slice(0, EARLY_LOOKUPS);
  const listings = await Promise.all(tryHandles.map((h) => lookup(h, env).catch(() => null)));
  const exact = listings.filter((p) => p && p.handle && isExactAsk([{ role: "user", content: text }], { ...p, crossRefs: crossRefsOf(p, 60) }));
  if (exact.length !== 1) return null;
  return cardFrom(exact[0], tool, outOfStockReadIn(conversation));
}
