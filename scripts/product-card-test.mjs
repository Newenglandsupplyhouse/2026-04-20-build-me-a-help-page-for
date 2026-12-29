// Offline checks for the in-chat product card (product-card.mjs). Run from scripts/:
// node product-card-test.mjs
import assert from "node:assert/strict";
import { isExactAsk, replyIsPlainYes, safeDescription, cardFrom, crossRefsOf, productCardOffer, productCardOn, earlyCardOffer } from "../product-card.mjs";

let n = 0;
const ok = (name) => { n += 1; console.log(`ok ${n} - ${name}`); };
const url = (h) => `https://newenglandsupplyhouse.com/products/${h}`;
const vent = (over = {}) => ({
  handle: "vent-rite-31-convector-and-riser-vent", title: "Vent-Rite 31 Convector and Riser Vent",
  productType: "Convector and Riser Vent", tags: ["VR31-A", "supplier-x", "2026-01"], availableForSale: true,
  onlineStoreUrl: url("vent-rite-31-convector-and-riser-vent"),
  descriptionHtml: `<div><p><b>Vent-Rite 31</b> vents air.</p><ul><li>Inlet Size: 1/8 Inch</li></ul></div>`,
  collections: { nodes: [] },
  images: { nodes: [{ url: "https://cdn.shopify.com/s/files/1/a.jpg", altText: "" }, { url: "https://evil.example/x.jpg" }] },
  variants: { nodes: [{ id: "gid://shopify/ProductVariant/47605733556446", sku: "4941", barcode: "784473500044", availableForSale: true, price: { amount: "52.56" }, compareAtPrice: null }] },
  ...over
});
const said = (...turns) => turns.map((content) => ({ role: "user", content }));
const yes = `We carry the **Vent-Rite 31 Convector and Riser Vent**. It's in stock at **$52.56**.\n\n${url("vent-rite-31-convector-and-riser-vent")}`;

// 1. The customer's words are the listing.
{
  const p = { ...vent(), crossRefs: crossRefsOf(vent(), 60) };
  assert.equal(isExactAsk(said("vent rite 31"), p), true);
  assert.equal(isExactAsk(said("Do you have a Ventrite 31 riser vent?"), p), true);
  assert.equal(isExactAsk(said("do you carry vent rite", "the 31"), p), true);
  assert.equal(isExactAsk(said("784473500044"), p), true, "barcode");
  assert.equal(isExactAsk(said("need a VR31-A"), p), true, "cross-reference");
  assert.equal(isExactAsk(said("vr31 a"), p), true, "number typed in pieces");
  assert.equal(isExactAsk(said("vent rite 33"), p), false, "another number");
  assert.equal(isExactAsk(said("vent rite 31 angle vent"), p), false, "a word the title lacks");
  assert.equal(isExactAsk(said("31"), p), false, "one short number is not enough");
  assert.equal(isExactAsk(said("riser vent"), p), false, "no number at all");
  assert.equal(isExactAsk([{ role: "assistant", content: "vent rite 31" }], p), false);
  ok("exact ask: SKU, barcode, cross-reference, or every word in the title");
}

// 2. The reply must be a plain yes.
{
  assert.equal(replyIsPlainYes(yes), true);
  assert.equal(replyIsPlainYes(`${yes}\n\nIs this for steam or hot water?`), false);
  assert.equal(replyIsPlainYes(`The closest we list is ${url("x")}`), false);
  assert.equal(replyIsPlainYes(`We don't carry that one. Similar: ${url("x")}`), false);
  assert.equal(replyIsPlainYes(`Pick one.\nOptions: A | B`), false);
  assert.equal(replyIsPlainYes(`Here it is: ${url("x")}?variant=1`), true, "a ? inside a link is not a question");
  ok("no card when the reply asks, offers choices or hedges");
}

// 3. The description is made safe, and loses what the finders never say.
{
  const html = `<div class="x" onclick="evil()"><p style="color:red">Fits <b>most</b> units. Call us at 508-555-1234 for help. Ships from Missouri.</p>`
    + `<script>alert(1)</script><img src=x onerror=alert(1)><a href="javascript:alert(1)">spec sheet</a>`
    + `<ul><li>Size: 1/8" & up</li><li>Email parts@example.com</li></ul><table><tr><td>A</td></tr></table></div>`;
  const out = safeDescription(html);
  assert.ok(!/script|onclick|onerror|javascript|<img|<a|style=|class=/i.test(out), out);
  assert.ok(!/555-1234|Missouri|example\.com/.test(out), out);
  assert.ok(out.includes("<p>Fits <b>most</b> units.</p>"), out);
  assert.ok(out.includes("<li>Size: 1/8\" &amp; up</li>"), out);
  assert.ok(out.includes("<table><tr><td>A</td></tr></table>"), out);
  assert.ok(safeDescription(html, { keepContact: true, keepShipsFrom: true }).includes("508-555-1234"));
  assert.equal(safeDescription("<p>Call <b>us</b> at 508-555-1234 today</p><p>Good part.</p>"), "<p>Good part.</p>");
  assert.equal(safeDescription("<p>unclosed <b>bold"), "<p>unclosed <b>bold</b></p>");
  assert.ok(!safeDescription("1 < 2 <b>ok</b> <notatag> x").includes("<notatag"));
  ok("description: whitelisted tags only, no attributes, no phone, email or ships-from");
}

// 4. What the page is sent.
{
  const card = cardFrom(vent(), "hvac");
  assert.equal(card.title, "Vent-Rite 31 Convector and Riser Vent");
  assert.equal(card.price, "$52.56");
  assert.equal(card.sku, "4941");
  assert.deepEqual(card.crossRefs, ["VR31-A"]);
  assert.deepEqual(card.images.map((i) => i.url), ["https://cdn.shopify.com/s/files/1/a.jpg"]);
  assert.ok(card.cart.startsWith("https://newenglandsupplyhouse.com/cart/add?id=47605733556446&quantity=1"));
  assert.ok(!("vendor" in card) && !JSON.stringify(card).includes("supplier-x"));
  assert.equal(cardFrom(vent({ availableForSale: false }), "hvac"), null);
  assert.equal(cardFrom(vent(), "hvac", new Map([[vent().handle, "x"]])), null, "read out of stock in this chat");
  const two = vent(); two.variants = { nodes: [two.variants.nodes[0], two.variants.nodes[0]] };
  assert.equal(cardFrom(two, "hvac"), null, "a listing with options");
  const sale = vent(); sale.variants.nodes[0].compareAtPrice = { amount: "60.00" };
  assert.equal(cardFrom(sale, "hvac").was, "$60.00");
  ok("card: title, price, SKU, photos from Shopify only, cart link; never the supplier");
}

// 5. End to end.
{
  const lookup = async (h) => (h === vent().handle ? vent() : null);
  const card = await productCardOffer(said("vent rite 31"), yes, "hvac", {}, lookup);
  assert.equal(card.handle, vent().handle);
  assert.equal(await productCardOffer(said("vent rite 31"), `${yes}\nAlso: ${url("other-part")}`, "hvac", {}, lookup), null, "two listings");
  assert.equal(await productCardOffer(said("steam vent for a radiator"), yes, "hvac", {}, lookup), null, "not the customer's words");
  assert.equal(await productCardOffer(said("vent rite 31"), yes, "help", {}, lookup), null);
  assert.equal(await productCardOffer(said("vent rite 31"), yes, "hvac", { PRODUCT_CARD: "off" }, lookup), null);
  assert.equal(await productCardOffer(said("vent rite 31"), yes, "hvac", { BUY_BUTTON: "off" }, lookup), null);
  assert.equal(await productCardOffer(said("vent rite 31"), "No link.", "hvac", {}, lookup), null);
  assert.equal(productCardOn({}), true);
  ok("offer: one listing, exact, plain yes; off switches work");
}

// 6. The early look: shown before the answer, so the rule is stricter.
{
  const other = vent({ handle: "vent-rite-33", title: "Vent-Rite 33 Convector Vent", onlineStoreUrl: url("vent-rite-33"), tags: [], variants: { nodes: [{ id: "gid://shopify/ProductVariant/1", sku: "4942", barcode: "", availableForSale: true, price: { amount: "40.00" }, compareAtPrice: null }] } });
  const lookup = async (h) => (h === vent().handle ? vent() : h === other.handle ? other : null);
  const found = [other.handle, vent().handle, "gone"];
  assert.equal((await earlyCardOffer(said("vent rite 31"), found, "hvac", {}, lookup)).handle, vent().handle);
  assert.equal((await earlyCardOffer(said("4941"), found, "hvac", {}, lookup)).handle, vent().handle, "SKU");
  assert.equal(await earlyCardOffer(said("vent rite 31", "is the wiring similar"), found, "hvac", {}, lookup), null, "latest message only");
  assert.equal(await earlyCardOffer(said("steam vent for a radiator"), found, "hvac", {}, lookup), null, "not the customer's words");
  assert.equal(await earlyCardOffer(said("4941 or 4942"), found, "hvac", {}, lookup), null, "two listings match");
  assert.equal(await earlyCardOffer([{ role: "user", content: "vent rite 31", images: ["data:image/png;base64,x"] }], found, "hvac", {}, lookup), null, "a photo message");
  assert.equal(await earlyCardOffer(said("vent rite 31"), found, "hvac", {}, async (h) => (h === vent().handle ? vent({ availableForSale: false }) : null)), null, "sold out");
  assert.equal(await earlyCardOffer(said("vent rite 31"), found, "help", {}, lookup), null);
  assert.equal(await earlyCardOffer(said("vent rite 31"), found, "hvac", { EARLY_CARD: "off" }, lookup), null);
  assert.equal(await earlyCardOffer(said("vent rite 31"), found, "hvac", { PRODUCT_CARD: "off" }, lookup), null);
  assert.equal(await earlyCardOffer(said("vent rite 31"), [], "hvac", {}, lookup), null);
  ok("early look: latest message only, exactly one match, in stock; off switches work");
}
console.log(`\n${n} checks passed`);
