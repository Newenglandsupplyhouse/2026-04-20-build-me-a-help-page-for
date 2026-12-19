// "Add to cart" beside each part a finder reply links (SVP of Marketing idea; Jason,
// 2026-12-19: "Build it").
//
// Finder shoppers decide fast: 15 of 18 finder orders (Nov 15 - Dec 18) came within an
// hour, the middle one in 5 minutes. Yet 35 of the 56 people who opened a part never
// added it to the cart. The button puts the part in the shopper's own store cart in one
// tap and opens the cart page in a new tab, through the store's own cart link: no app,
// no separate checkout, and whatever is already in the cart stays there.
//
// The server decides which parts get one, never the page: a listing the reply links that
// is on sale now, has a single option (a listing with options needs the customer to pick
// on its page) and a price, and that a live stock check in this chat has not already read
// as out of stock. Off switch: BUY_BUTTON=off on the service.

import { productHandlesIn, outOfStockReadIn } from "./stock-check.mjs";

const STORE = "https://newenglandsupplyhouse.com";
const HANDLE = /^[a-z0-9][a-z0-9-]{0,254}$/;
const MAX_ITEMS = 10;
// The finder's tags (finder.html tagStoreLink), plus utm_content=add-to-cart so a tap can
// be told from the plain product link in Google Analytics and in Shopify's order journey.
const CAMPAIGN = { hvac: "hvac-parts-finder", lamp: "lamp-finder" };

export const buyButtonOn = (env = process.env) => String(env.BUY_BUTTON || "").trim().toLowerCase() !== "off";
export const buyTools = new Set(Object.keys(CAMPAIGN));

// /cart/add adds one to the shopper's cart and sends them to return_to (proven 2026-12-19:
// 302 to /cart with the tags kept; a second tap adds a second one to the same cart).
export function cartLink(variantId, tool) {
  const id = String(variantId || "").replace(/^gid:\/\/shopify\/ProductVariant\//, "");
  if (!/^\d{1,20}$/.test(id)) return "";
  const back = `/cart?utm_source=parts-finder&utm_medium=chat&utm_campaign=${CAMPAIGN[tool] || CAMPAIGN.hvac}&utm_content=add-to-cart`;
  return `${STORE}/cart/add?id=${id}&quantity=1&return_to=${encodeURIComponent(back)}`;
}

// One Storefront round-trip for up to MAX_ITEMS handles.
export async function lookupBuyable(handles, env = process.env) {
  const storeDomain = env.SHOPIFY_STORE_DOMAIN;
  const token = env.SHOPIFY_STOREFRONT_ACCESS_TOKEN;
  const apiVersion = env.SHOPIFY_API_VERSION || "2026-01";
  const wanted = handles.filter((h) => HANDLE.test(h)).slice(0, MAX_ITEMS);
  if (!storeDomain || !token || !wanted.length) return [];

  const fields = `handle title availableForSale
    variants(first: 2) { nodes { id availableForSale price { amount } } }`;
  const query = `query BuyButtonProducts(${wanted.map((_, i) => `$h${i}: String!`).join(", ")}) {
    ${wanted.map((_, i) => `p${i}: product(handle: $h${i}) { ${fields} }`).join("\n    ")}
  }`;
  const variables = Object.fromEntries(wanted.map((h, i) => [`h${i}`, h]));
  const res = await fetch(`https://${storeDomain}/api/${apiVersion}/graphql.json`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Shopify-Storefront-Access-Token": token },
    body: JSON.stringify({ query, variables }),
    signal: AbortSignal.timeout(8000)
  });
  const payload = await res.json().catch(() => ({}));
  if (!res.ok || payload.errors?.length) {
    throw new Error(payload?.errors?.[0]?.message || `Storefront lookup failed (${res.status})`);
  }
  return wanted.map((_, i) => payload.data?.[`p${i}`]).filter(Boolean);
}

// The parts that get a button, in the order the reply links them.
export function buyItemsFrom(products, tool, skip = new Map()) {
  const items = [];
  for (const p of products || []) {
    if (!p || !p.handle || !p.availableForSale || skip.has(p.handle)) continue;
    const variants = p.variants?.nodes || [];
    if (variants.length !== 1) continue;
    const [v] = variants;
    if (!v.availableForSale || !(Number(v.price?.amount) > 0)) continue;
    const href = cartLink(v.id, tool);
    if (href && !items.some((i) => i.handle === p.handle)) items.push({ handle: p.handle, title: String(p.title || "").slice(0, 200), href });
  }
  return items;
}

export async function buyOffer(conversation, reply, tool, env = process.env, lookup = lookupBuyable) {
  if (!buyButtonOn(env) || !buyTools.has(tool)) return null;
  const handles = productHandlesIn(reply, MAX_ITEMS);
  if (!handles.length) return null;
  const items = buyItemsFrom(await lookup(handles, env), tool, outOfStockReadIn(conversation));
  return items.length ? { items } : null;
}

// A tap, for the chat log: the listing's own title, looked up again rather than taken from
// the page. null = not a listing we sell.
export async function buyTapTitle(handle, env = process.env, lookup = lookupBuyable) {
  const h = String(handle || "").toLowerCase();
  if (!HANDLE.test(h)) return null;
  const [p] = await lookup([h], env);
  return p && p.handle === h ? String(p.title || h).slice(0, 200) : null;
}
