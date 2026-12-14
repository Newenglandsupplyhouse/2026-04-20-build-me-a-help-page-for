// Offline checks for photo-request.mjs. Run from scripts/: node photo-request-test.mjs
import assert from "node:assert/strict";
import { photoOffer, startPhotoRequest, withoutPhotoButton, NO_PHOTO_LINE } from "../photo-request.mjs";

const env = { SHOPIFY_STORE_DOMAIN: "example.myshopify.com", SHOPIFY_STOREFRONT_ACCESS_TOKEN: "test" };
const SITE = "https://newenglandsupplyhouse.com/products/";
const store = {
  "goodman-b1370724": { handle: "goodman-b1370724", title: "Goodman B1370724", vendor: "Metropac", images: { nodes: [{ url: "https://cdn.shopify.com/a.jpg", altText: "Goodman B1370724" }] } },
  "card-only": { handle: "card-only", title: "Card Only", vendor: "Metropac", images: { nodes: [{ url: "https://cdn.shopify.com/c.jpg", altText: "NESH-SPEC-CARD-V2" }] } }
};
globalThis.fetch = async (_url, { body }) => {
  const { variables } = JSON.parse(body);
  return { ok: true, json: async () => ({ data: Object.fromEntries(Object.values(variables).map((h, i) => [`p${i}`, store[h] || null])) }) };
};
let n = 0;
const ok = (name) => { n += 1; console.log(`ok ${n} - ${name}`); };

{
  const offer = await photoOffer([], `Here it is: ${SITE}goodman-b1370724`, "can you show me a picture of the Goodman B1370724", env);
  assert.deepEqual(offer, { items: [{ handle: "goodman-b1370724", title: "Goodman B1370724" }] });
  const shown = await startPhotoRequest("goodman-b1370724", {}, env);
  assert.equal(shown.status, "done");
  assert.deepEqual(shown.images, ["https://cdn.shopify.com/a.jpg"]);
  assert.ok(shown.reply.includes(`](${SITE}goodman-b1370724)`), "the photos come with the product's link");
  ok("a part that already has photos gets the button, and a tap shows them with its link");
}
{
  assert.equal(await photoOffer([], `${SITE}card-only`, "show me a picture", env), null);
  assert.equal((await startPhotoRequest("card-only", {}, env)).status, "invalid");
  ok("a drawn spec card is not a photo, and another vendor's part is never fetched");
}
{
  const reply = `The part is $216.73: ${SITE}card-only\n\nYou can tap **\u201cShow product photos\u201d** under this reply to see pictures of that part.`;
  assert.equal(withoutPhotoButton(reply), `The part is $216.73: ${SITE}card-only\n\n${NO_PHOTO_LINE}`);
  assert.equal(withoutPhotoButton("Which part is it? Tap \"Show product photos\" under my reply."), "Which part is it?");
  assert.equal(withoutPhotoButton("No button here."), "No button here.");
  ok("with no button, the reply does not send the customer to one");
}
console.log(`\nall ${n} passed`);
