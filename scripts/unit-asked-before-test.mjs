// node scripts/unit-asked-before-test.mjs : a part named earlier in the chat, then the model number on its own, on made-up data.
// Answer key c1015, c1016: "wiring harness for ...", then "model number 58SC0A070E171112" showed the unit's whole list,
// because the lookup only read the last message. Also: a live stock check in the chat is never taken back.
import assert from "node:assert/strict";
import { unitEngine, norm } from "../unit-parts.mjs";
import { liveUnitAnswer } from "../unit-shop.mjs";
import { liveCheckNote, LIVE_CHECK_NOTE } from "../stock-check.mjs";

const titles = ["Acme 100 Main Wire Harness", "Acme 101 Door Latch", "Acme 102 Furnace Control Module", "Acme 103 Inducer Motor Kit", "Acme 104 High Pressure Switch", "Acme 105 Low Pressure Switch", "Acme 109 Flame Sensor", "Acme 110 Ignitor"];
const data = { made: "test", brands: { acme: { name: "Acme", makers: ["ACME"] } },
  products: titles.map((t, i) => [`acme-${100 + i}`, t, `${100 + i}-AX`, 10 + i, 1, `${i}`, "", "ACME"]),
  lists: [titles.map((_, i) => i), [0, 1, 2]], models: [["acme", "FX200 1011", "Furnace", 0], ["acme", "GZ900", "Boiler", 1]], also: {}, notes: {} };
const withList = new Set(["acme/" + norm("FX200 1011"), "acme/" + norm("GZ900")]);
const shop = { engine: unitEngine(data), withList: { has: (k) => withList.has(k) } };
const ask = (text, earlier = [], unit = null) => liveUnitAnswer(shop, { text, unit, earlier });
const shown = (a) => (a?.list?.parts || []).map((p) => p.title.replace(/^Acme \d+ /, ""));
const U = "FX200 1011";

assert.equal(shown(ask(U)).length, 8, "a model alone, nothing said before: the whole list");
let a = ask(`model number ${U}`, ["I need a wiring harness"]);
assert.deepEqual(shown(a), ["Main Wire Harness"], "a part named before the model number is picked out of the list");
assert.ok(/^You asked about \*\*wire harness\*\* earlier\./.test(a.reply) && /\n\nOptions: Show all parts$/.test(a.reply), "it says why, and offers the whole list");
assert.deepEqual(a.unit, { brand: "acme", model: U });
assert.deepEqual(shown(ask(U, [`wiring harness for acme ${U}`, `model number ${U}`])), ["Main Wire Harness"], "c1016: the ask is two messages back");
assert.deepEqual(shown(ask(U, ["pressure switch"])), ["High Pressure Switch", "Low Pressure Switch"]);
assert.deepEqual(shown(ask(U, ["I need a flame sensor", "hello?"])), ["Flame Sensor"], "a message that names no part in between is skipped");
assert.equal(shown(ask(U, ["flame sensor", "a", "b"])).length, 8, "only the last two messages count");
assert.equal(shown(ask(U, ["do you ship to Canada?"])).length, 8, "an earlier message that names no part: the whole list");
assert.equal(shown(ask(U, ["dishwasher wash arm"])).length, 8, "an earlier part that is not on the list: the whole list, never 'none'");
assert.equal(shown(ask(U, ["wiring harness for Acme GZ900"])).length, 8, "a part asked for another unit is not carried over");
assert.equal(shown(ask("Show all parts", ["wiring harness"], { brand: "acme", model: U })).length, 8, "asking for all parts gets all parts");
assert.equal(shown(ask(`${U} parts list`, ["wiring harness"])).length, 8);
assert.deepEqual(shown(ask(`ignitor for ${U}`, ["wiring harness"])), ["Ignitor"], "a part named in this message wins over an earlier one");
assert.equal(shown(ask(U, ["Please check real-time stock for: Acme 100 Main Wire Harness"])).length, 8, "a button press is not a part ask");

// a live stock check in the chat
const check = "I checked our warehouse inventory control system just now (3:13 PM ET):\n- [Acme 100](https://newenglandsupplyhouse.com/products/acme-100): ✅ **In stock — 1 available right now**";
assert.equal(liveCheckNote([{ role: "user", content: "acme 100" }, { role: "assistant", content: "We carry it." }]), "", "no live check: no note");
assert.equal(liveCheckNote([{ role: "user", content: "x" }, { role: "assistant", content: check }, { role: "user", content: "100-AX" }]), LIVE_CHECK_NOTE);
assert.equal(liveCheckNote([{ role: "user", content: "did you check the warehouse inventory control system?" }]), "", "the customer's own words do not count");
assert.ok(/real/.test(LIVE_CHECK_NOTE) && /Never correct it, take it back/.test(LIVE_CHECK_NOTE));
console.log("unit-asked-before-test: 19 checks passed");
