// Offline checks for the finders' "Add to cart" button (buy-button.mjs). Run from scripts/:
// node buy-button-test.mjs
import assert from "node:assert/strict";
import { cartLink, buyItemsFrom, buyOffer, buyTapTitle, buyButtonOn } from "../buy-button.mjs";

let n = 0;
const ok = (name) => { n += 1; console.log(`ok ${n} - ${name}`); };
const product = (handle, over = {}) => ({
  handle, title: `Part ${handle}`, availableForSale: true,
  variants: { nodes: [{ id: `gid://shopify/ProductVariant/${handle.length}00123`, availableForSale: true, price: { amount: "52.08" } }] },
  ...over
});
const url = (h) => `https://newenglandsupplyhouse.com/products/${h}`;
const fakeLookup = (catalog) => async (handles) => handles.map((h) => catalog[h]).filter(Boolean);

// 1. The cart link: the store's own /cart/add, one of the part, back to the cart page with
//    the finder's tags plus utm_content=add-to-cart.
{
  const link = cartLink("gid://shopify/ProductVariant/47601973985502", "hvac");
  assert.equal(link, "https://newenglandsupplyhouse.com/cart/add?id=47601973985502&quantity=1&return_to="
    + encodeURIComponent("/cart?utm_source=parts-finder&utm_medium=chat&utm_campaign=hvac-parts-finder&utm_content=add-to-cart"));
  assert.ok(cartLink("123", "lamp").includes(encodeURIComponent("utm_campaign=lamp-finder")));
  assert.equal(cartLink("gid://shopify/Product/1", "hvac"), "");
  assert.equal(cartLink("12&quantity=99", "hvac"), "");
  assert.equal(cartLink("", "hvac"), "");
  ok("cart link format, and anything that is not a variant number gives no link");
}

// 2. Which parts get a button.
{
  const items = buyItemsFrom([
    product("in-stock-valve"),
    product("sold-out", { availableForSale: false }),
    product("variant-sold-out", { variants: { nodes: [{ id: "gid://shopify/ProductVariant/9", availableForSale: false, price: { amount: "10" } }] } }),
    product("two-options", { variants: { nodes: [
      { id: "gid://shopify/ProductVariant/1", availableForSale: true, price: { amount: "10" } },
      { id: "gid://shopify/ProductVariant/2", availableForSale: true, price: { amount: "12" } }] } }),
    product("no-price", { variants: { nodes: [{ id: "gid://shopify/ProductVariant/3", availableForSale: true, price: { amount: "0.00" } }] } }),
    product("read-out-live"),
    product("in-stock-valve"),
    null
  ], "hvac", new Map([["read-out-live", "Read Out"]]));
  assert.deepEqual(items.map((i) => i.handle), ["in-stock-valve"]);
  assert.ok(items[0].href.startsWith("https://newenglandsupplyhouse.com/cart/add?id="));
  ok("only on sale, one option, a price, not read out of stock in this chat, once each");
}

// 3. buyOffer reads the reply's own links, in order; the help finder and the off switch get none.
{
  const catalog = { "a-part": product("a-part"), "b-part": product("b-part") };
  const reply = `Here are two:\n- [B Part](${url("b-part")})\n- A part: ${url("a-part")}?variant=1`;
  const offer = await buyOffer([], reply, "lamp", {}, fakeLookup(catalog));
  assert.deepEqual(offer.items.map((i) => i.handle), ["b-part", "a-part"]);
  assert.ok(offer.items.every((i) => i.href.includes(encodeURIComponent("utm_campaign=lamp-finder"))));
  assert.equal(await buyOffer([], reply, "help", {}, fakeLookup(catalog)), null);
  assert.equal(await buyOffer([], reply, "hvac", { BUY_BUTTON: "off" }, fakeLookup(catalog)), null);
  assert.equal(await buyOffer([], "No links here.", "hvac", {}, fakeLookup(catalog)), null);
  assert.equal(await buyOffer([], `See ${url("gone")}`, "hvac", {}, fakeLookup(catalog)), null);
  assert.equal(buyButtonOn({}), true);
  assert.equal(buyButtonOn({ BUY_BUTTON: " OFF " }), false);
  ok("reply links in order, help finder none, BUY_BUTTON=off none");
}

// 4. A part a live stock check already read as not in stock gets no button.
{
  const conversation = [{ role: "assistant", content: `- [A Part](${url("a-part")}): ⚠️ **Not in stock right now**` }];
  const offer = await buyOffer(conversation, `Try ${url("a-part")} or ${url("b-part")}`, "hvac", {},
    fakeLookup({ "a-part": product("a-part"), "b-part": product("b-part") }));
  assert.deepEqual(offer.items.map((i) => i.handle), ["b-part"]);
  ok("out-of-stock read earlier in the chat is skipped");
}

// 5. A tap is logged with the store's own title, never one the page sends.
{
  const lookup = fakeLookup({ "a-part": product("a-part", { title: "Honeywell Valve" }) });
  assert.equal(await buyTapTitle("A-Part", {}, lookup), "Honeywell Valve");
  assert.equal(await buyTapTitle("nope", {}, lookup), null);
  assert.equal(await buyTapTitle("../admin", {}, lookup), null);
  assert.equal(await buyTapTitle("", {}, lookup), null);
  ok("tap title comes from the store");
}

console.log(`\nbuy-button: ${n} checks passed`);
