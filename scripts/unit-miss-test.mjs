// node scripts/unit-miss-test.mjs : the log note for a model lookup the lists could not answer.
import assert from "node:assert/strict";
process.env.SHOPIFY_STORE_DOMAIN ||= "fake.example"; process.env.SHOPIFY_STOREFRONT_ACCESS_TOKEN ||= "x";
const { unitMissNote } = await import("../unit-miss.mjs");
const shop = (answer) => ({ withList: new Set(["lennox/G20Q34E100"]), engine: { answer, brandIn: (t) => ["rheem", "lennox"].find((b) => String(t).toLowerCase().includes(b)) || "" } });
let calls = 0;
// a plain part number, no brand, no unit picked: never looked at, never noted
assert.equal(unitMissNote(shop(() => { calls++; return { reply: "x", unit: { brand: "", model: "103968-02" } }; }), { text: "103968-02" }), "");
assert.equal(calls, 0);
// a brand named with a model we hold no list for
assert.equal(unitMissNote(shop(() => ({ reply: "I don't have a parts list for **PROG50S-32P**", unit: { brand: "rheem", model: "PROG50S-32P" } })), { text: "rheem PROG50S-32P" }), " [unit miss: rheem PROG50S-32P]");
// a unit we do hold a list for is not a miss
assert.equal(unitMissNote(shop(() => ({ reply: "x", unit: { brand: "lennox", model: "G20Q3/4E-100" } })), { text: "", unit: { brand: "lennox", model: "G20Q3/4E-100" } }), "");
// the lookup found listings: not a miss
assert.equal(unitMissNote(shop(() => ({ reply: "x", unit: { brand: "rheem", model: "ABC123" }, list: { parts: [1] } })), { text: "rheem abc123" }), "");
// nothing found, or the engine throws: no note, no error
assert.equal(unitMissNote(shop(() => null), { text: "rheem abc123" }), "");
assert.equal(unitMissNote(shop(() => { throw new Error("boom"); }), { text: "rheem abc123" }), "");
// only letters, digits and a few marks of the model get into the note
assert.equal(unitMissNote(shop(() => ({ reply: "x", unit: { brand: "rheem", model: "AB<12>\"3@x" } })), { text: "rheem" }), " [unit miss: rheem AB123x]");
console.log("unit-miss-test: 8 checks passed");
