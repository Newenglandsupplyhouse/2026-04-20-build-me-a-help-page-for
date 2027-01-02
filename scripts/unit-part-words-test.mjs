// node scripts/unit-part-words-test.mjs : a part asked for in the shopper's own words, with a model number, on made-up data.
// Found 2027-01-02 by a test of 945 questions: one ask in three named a part in words the list of kinds did not have
// ("wiring harness", "door latch"), and the whole unit list came back as if no part had been named.
import assert from "node:assert/strict";
import { unitEngine } from "../unit-parts.mjs";

const titles = ["Acme 100 Main Wire Harness", "Acme 101 Door Latch", "Acme 102 Furnace Control Module", "Acme 103 Inducer Motor Kit", "Acme 104 High Pressure Switch", "Acme 105 Low Pressure Switch",
  "Acme 106 Thermistor, Suction", "Acme 107 Pressure Sensor", "Acme 108 Terminal Board", "Acme 109 Flame Sensor", "Acme 110 Ignitor", "Acme 111 Pump Bearing Gasket", "Acme 112 Volute Gasket", "Acme 113 Limit Switch"];
const data = { made: "test", brands: { acme: { name: "Acme", makers: ["ACME"] }, "bell-star": { name: "Bell & Star", makers: ["BS"] } },
  products: titles.map((t, i) => [`acme-${100 + i}`, t, `${100 + i}-AX`, 10 + i, 1, `${i}`, "", "ACME"]),
  lists: [titles.map((_, i) => i)], models: [["acme", "FX200 1011", "Furnace", 0], ["bell-star", "PB500", "Boiler", 0], ["acme", "LSN363", "", 0], ["acme", "LSN363 LX", "", 0], ["acme", "NOLIST9", "", -2]], also: {}, notes: {} };
const E = unitEngine(data), ask = (text, unit) => E.answer({ text, unit: unit || null }), shown = (a) => (a.list?.parts || []).map((p) => p.title.replace(/^Acme \d+ /, ""));
const U = "Acme FX200 1011", unit = { brand: "acme", model: "FX200 1011" };

assert.equal(shown(ask(U)).length, 14, "a model alone is its whole list");
assert.deepEqual(shown(ask(`wiring harness for ${U}`)), ["Main Wire Harness"], "words the kinds do not have are matched to the part names");
assert.deepEqual(shown(ask(`do you have the door latch for a ${U}?`)), ["Door Latch"]);
assert.deepEqual(shown(ask(`${U} gas furnace DOOR LATCHES`)), ["Door Latch"], "capitals, plurals and the kind of unit do not matter");
let a = ask(`${U} dishwasher wash arm`);
assert.ok(!a.list && /None of the parts we carry for the \*\*Acme FX200 1011\*\* is listed as a wash arm/.test(a.reply) && /Options: Show all parts/.test(a.reply), "a part that is not on the list: say so, never the whole list");
assert.deepEqual(shown(ask(`high pressure switch for ${U}`)), ["High Pressure Switch"], "a word in front of a kind picks within it");
assert.deepEqual(shown(ask(`pressure switch for ${U}`)), ["High Pressure Switch", "Low Pressure Switch"]);
a = ask(`door switch for ${U}`);
assert.ok(/I don't see one listed as \*\*door switch\*\*/.test(a.reply) && shown(a).every((t) => /Switch/.test(t)) && shown(a).length === 3, "no such part: say so, and show the closest kind");
assert.deepEqual(shown(ask(`${U} thermistor`)), ["Thermistor, Suction"], "a thermistor is not every sensor");
assert.deepEqual(shown(ask(`${U} control board`)), ["Furnace Control Module", "Terminal Board"], "a control module is a board");
assert.deepEqual(shown(ask(`${U} board`)), ["Furnace Control Module", "Terminal Board"]);
a = ask(`Hi, I have a ${U} furnace, the inducer is loud and I think the board is bad too, what do you have for both?`);
assert.deepEqual(shown(a), ["Furnace Control Module", "Inducer Motor Kit", "Terminal Board"], "two parts asked for at once");
assert.ok(/\*\*inducer motor\*\* and \*\*control board\*\*/.test(a.reply));
a = ask(`${U} igniter and compressor`);
assert.ok(/None is listed as a compressor/.test(a.reply) && shown(a).length === 1);
assert.deepEqual(shown(ask("pump bearing gasket for Bell & Star PB500")), ["Pump Bearing Gasket"], "two kinds with no joining word are one part, and the & in a brand name is not a joining word");
for (const t of [`parts for my ${U} gas furnace`, `${U} parts list`, `do you have a manual for ${U}`, `${U} wiring diagram`, `how much is shipping on ${U} parts`, `${U} 2 ton`, `I need a replacement for my ${U} please`])
  assert.equal(shown(ask(t)).length, 14, `not a part ask, so the whole list: ${t}`);
a = ask(`${U} Z9`);
assert.ok(/I read your model as \*\*FX200 1011\*\* and did not use the ending \*\*Z9\*\*/.test(a.reply) && shown(a).length === 14, "an ending we could not use is said out loud");
assert.ok(/^Here are the 14 parts/.test(ask("LSN363 Acme").reply), "a brand after the number is not an ending");
assert.ok(/Which one is on your plate/.test(ask("Acme LSN363 LQ").reply), "an unknown ending on a model with versions still asks");
// later in the chat, with the unit already picked
assert.deepEqual(shown(ask("wiring harness", unit)), ["Main Wire Harness"]);
assert.deepEqual(shown(ask("the flame sensor", unit)), ["Flame Sensor"]);
assert.equal(ask("is that in stock?", unit), null, "a later message that names no part on the list is left for the assistant");
assert.equal(ask("wash arm", unit), null);
assert.ok(/We don't have a confirmed parts list/.test(ask("Acme NOLIST9").reply));
console.log("unit-part-words-test: 30 checks passed");
assert.equal(ask(`I need the most affordable replacement blower motor for a rooftop unit. RTU Model: ${U}. Fan assembly: LSN363. Known part numbers: Acme 103-AX, Acme 104-AX, Other 99887766. Please cross-reference all alternatives and verify mounting, rotation, control signal and connectors. Ideally under $1,500 shipped.`), null, "a long message with a unit and a part number we carry goes to the assistant");
assert.deepEqual(shown(ask(`103-AX for my ${U}`)).length > 0, true);
