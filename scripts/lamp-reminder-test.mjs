// Offline test for lamp-reminder.mjs: the real lamp index, a fake store, a fake CRM. Run: node scripts/lamp-reminder-test.mjs
import assert from "node:assert/strict";
process.env.SHOPIFY_STORE_DOMAIN = "fake.example"; process.env.SHOPIFY_STOREFRONT_ACCESS_TOKEN = "x"; process.env.CRM_CHATLOG_SECRET = "s3cret";
const { loadIndex } = await import("../lamp-list.mjs");
const R = await import("../lamp-reminder.mjs");
const I = loadIndex();

const prod = (id, title, { type = "Replacement Projector Lamp", price = "120.00", ok = true, handle = title.toLowerCase().replace(/[^a-z0-9]+/g, "-") } = {}) =>
  ({ id: `gid://shopify/Product/${id}`, title, handle, productType: type, availableForSale: ok, variants: { nodes: [{ id: `gid://shopify/ProductVariant/${id}`, availableForSale: ok, price: { amount: price } }] } });
// The store: lamp and filter listings by handle, filter search by words. Every product the index knows is a live lamp.
const byHandle = {
  "home-cinema-5030ub-lamp": prod(1, "Epson Home Cinema 5030UB Replacement Projector Lamp With Original Bulb Inside", { handle: "home-cinema-5030ub-lamp" }),
  "v13h010l94": prod(2, "Epson V13H010L94 Genuine OEM Replacement Projector Lamp & Housing", { handle: "v13h010l94" }),
  "v13h134a39": prod(3, "Epson V13H134A39 (ELPAF39) Replacement Projector Air Filter", { type: "Projector Air Filter", handle: "v13h134a39" }),
};
const filters = [
  prod(10, "Epson Home-Cinema-5030UB Replacement Projector Air Filter", { type: "Projector Air Filter", price: "24.95" }),
  prod(11, "Epson Home Cinema 5030UBe Replacement Projector Air Filter", { type: "Projector Air Filter", price: "24.95" }),
  prod(12, "Epson Pro Cinema 6030UB Replacement Projector Air Filter", { type: "Projector Air Filter", price: "24.95" }),
  prod(13, "Epson Powerlite 1795F Replacement Projector Air Filter", { type: "Projector Air Filter", ok: false }),
];
const crmCalls = [];
const fakeFetch = async (url, init) => {
  const body = JSON.parse(init.body);
  if (String(url).includes("nesh-crm")) {
    crmCalls.push({ url: String(url), body });
    if (String(url).includes("/lamp-reminder-cancel?")) return { ok: true, json: async () => ({ ok: body.token === "a".repeat(24) }) };
    if (body.email === "limit@example.com") return { ok: true, json: async () => ({ ok: false, reason: "limit" }) };
    return { ok: true, json: async () => ({ ok: true, remindOn: "2030-08-22", endOn: "2030-10-21", ratedHours: 4000, ratedKnown: true, pastDue: false, life: 4000 }) };
  }
  const v = body.variables || {};
  if (v.h !== undefined) return { json: async () => ({ data: { product: byHandle[v.h] || null } }) };
  if (v.ids) return { json: async () => ({ data: { nodes: v.ids.map((gid) => { const n = gid.split("/").pop(); const row = I.products.find((p) => String(p[0]) === n); return row ? prod(n, `Lamp ${n} Replacement Projector Lamp`) : null; }) } }) };
  if (v.q !== undefined) return { json: async () => ({ data: { products: { nodes: /filter/.test(v.q) ? filters : [] } } }) };
  throw new Error("unexpected call");
};
globalThis.fetch = fakeFetch;

// ---- the filter: the same projector, word for word, that can be bought. Nothing else.
assert.equal((await R.findFilter("Epson Home Cinema 5030UB")).handle, filters[0].handle);
assert.equal(await R.findFilter("Epson Home Cinema 5030"), null);           // a different projector
assert.equal(await R.findFilter("Epson Powerlite 1795F"), null);            // sold out
assert.equal(await R.findFilter("JVC DLA-X590R"), null);
assert.equal(await R.findFilter("5030UB"), null);                           // no maker: never guessed

// ---- the lamp, from a lamp's own page
assert.equal((await R.matchLamp({ handle: "home-cinema-5030ub-lamp" })).fits, "Epson Home Cinema 5030UB");
assert.deepEqual(await R.matchLamp({ handle: "v13h134a39" }), { status: "none" });               // a filter page: not a lamp
assert.equal((await R.matchLamp({ handle: "v13h010l94" })).fits, "");                            // titled by part number: no projector name
assert.deepEqual(await R.matchLamp({ handle: "Not A Handle" }), { status: "none" });
assert.deepEqual(await R.matchLamp({ handle: "gone" }), { status: "none" });
// ---- the lamp, from the customer's words (the Lamp Finder's own list lookup)
assert.equal((await R.matchLamp({ model: "my projector" })).status, "model");
assert.equal((await R.matchLamp({ model: "Epson 1980WU, BenQ MS524" })).status, "many");
assert.equal((await R.matchLamp({ model: "BenQ MS52" })).status, "choose");
const ok = await R.matchLamp({ model: "Optoma HD27" });
assert.equal(ok.status, "ok"); assert.equal(ok.fits, "Optoma HD27"); assert.ok(ok.handle);

// ---- the sign-up
const base = { model: "Epson Home Cinema 5030UB", email: "Pat@Example.com", installedOn: "2026-12-01", hoursPerWeek: 20, mode: "eco", sessionId: "abc" };
assert.equal((await R.lampReminderSignup({ ...base, email: "nope" })).reason, "email");
assert.equal((await R.lampReminderSignup({ ...base, hoursPerWeek: 500 })).reason, "usage");
assert.deepEqual((await R.lampReminderSignup({ ...base, model: "BenQ MS52" })).reason, "choose");
assert.ok((await R.lampReminderSignup({ ...base, model: "BenQ MS52" })).options.length > 1);
assert.equal(crmCalls.length, 0);                                                                // nothing reaches the CRM until the lamp is known
const done = await R.lampReminderSignup({ ...base, handle: "home-cinema-5030ub-lamp", label: "Den" });
assert.equal(done.ok, true); assert.equal(done.remindOn, "2030-08-22"); assert.equal(done.filter.handle, filters[0].handle);
const sent = crmCalls.at(-1);
assert.ok(sent.url.endsWith("/api/hooks/lamp-reminder?secret=s3cret"));
assert.equal(sent.body.email, "pat@example.com"); assert.equal(sent.body.handle, "home-cinema-5030ub-lamp"); assert.equal(sent.body.label, "Den");
assert.equal(sent.body.filterHandle, filters[0].handle); assert.equal(sent.body.sessionId, "abc"); assert.equal(sent.body.test, false);
assert.equal(sent.body.care, false);                                                             // not ticked: no filter reminders
await R.lampReminderSignup({ ...base, handle: "home-cinema-5030ub-lamp", care: true });
assert.equal(crmCalls.at(-1).body.care, true);
await R.lampReminderSignup({ ...base, handle: "home-cinema-5030ub-lamp", care: "yes" });
assert.equal(crmCalls.at(-1).body.care, false);                                                  // only a real true counts
await R.lampReminderSignup({ ...base, test: true });
assert.ok(crmCalls.at(-1).body.sessionId.startsWith("TEST-")); assert.equal(crmCalls.at(-1).body.test, true);
assert.equal((await R.lampReminderSignup({ ...base, email: "limit@example.com" })).reason, "limit");
process.env.LAMP_REMINDER = "off";
assert.equal((await R.lampReminderSignup(base)).reason, "off");
delete process.env.LAMP_REMINDER;

// ---- cancel
assert.deepEqual(await R.lampReminderCancel("short"), { ok: false });
assert.deepEqual(await R.lampReminderCancel("a".repeat(24)), { ok: true });
assert.deepEqual(await R.lampReminderCancel("b".repeat(24)), { ok: false });
assert.deepEqual(await R.lampReminderCancel("a".repeat(24), { what: "care" }), { ok: true, what: "care" });
assert.deepEqual(crmCalls.at(-1).body, { token: "a".repeat(24), what: "care" });                // filter reminders only
await R.lampReminderCancel("a".repeat(24), { what: "everything" });
assert.deepEqual(crmCalls.at(-1).body, { token: "a".repeat(24) });
assert.deepEqual(await R.lampReminderCancel("a".repeat(24), { what: "buyer" }), { ok: true, what: "buyer" });
assert.deepEqual(crmCalls.at(-1).body, { token: "a".repeat(24), what: "buyer" });               // every buyer reminder to that address

// ---- the limit
for (let i = 0; i < 20; i++) assert.equal(R.signupRejected("1.2.3.4", 1000 + i), false);
assert.equal(R.signupRejected("1.2.3.4", 2000), true);
assert.equal(R.signupRejected("1.2.3.4", 1000 + 3600001 + 20), false);

console.log("lamp-reminder test: all passed");
