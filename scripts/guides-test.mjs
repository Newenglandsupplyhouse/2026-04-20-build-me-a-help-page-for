// Offline checks for guides.mjs. Run from scripts/: node guides-test.mjs
import assert from "node:assert/strict";
import { _setEntriesForTest, htmlToText } from "../help-finder.mjs";
import { isProblemAsk, guideOffer, guidesNote, openedNote, findGuide } from "../guides.mjs";

const entry = (page, id, q, a) => ({ id, page, pageName: page, section: "s", q, a, md: a, url: `https://newenglandsupplyhouse.com/pages/${page}#${id}` });
const HVAC = "hvac-troubleshooting-faq";
const LAMP = "projector-lamp-troubleshooting-faq";
_setEntriesForTest([
  entry(HVAC, "igniter-no-glow", "The inducer motor runs but the igniter never glows. What should I check?", "Check the igniter for cracks. Check the pressure switch hose. The control board sends power to the igniter."),
  entry(HVAC, "glows-no-flame", "The inducer runs and the igniter glows, but the burners never light. Why?", "The gas valve may not be opening. Check the flame sensor and the gas supply."),
  entry(HVAC, "leak-winter", "Why is my high-efficiency furnace leaking water in winter?", "Check the condensate pump, the trap and the drain hoses for a clog."),
  entry(HVAC, "humidifier", "My furnace humidifier stopped working and the pad stays dry. What should I check?", "Check the water valve and the pad. A furnace click is the humidifier solenoid."),
  entry(LAMP, "reset-epson", "How do I reset the lamp hours on an Epson projector?", "Open the menu, choose Reset, then Reset Lamp Hours."),
  entry(LAMP, "shuts-off", "Why does my projector shut off after a few minutes?", "A clogged air filter makes the projector overheat and shut off. Clean the filter."),
  entry("equipment-troubleshooting-faq", "chipper", "Why did my chipper feed rollers quit and the furnace of the engine leaking?", "Check the feed control bar. leaking water furnace."),
]);
const ask = (text) => [{ role: "user", content: text }];
// Seven entries score far lower than the live few hundred do, so the score floor is off here.
const T = { minScore: 0 };
let n = 0;
const ok = (name) => { n += 1; console.log(`ok ${n} - ${name}`); };

{
  for (const q of ["White-Rodgers 36H gas valve", "Do you have Goodman 0130F00506 Furnace Pressure Switch?", "vent rite 1", "taco 007 circulator pump",
    "manual reset limit switch", "intermittent pilot ignition control", "slow blow fuse 3 amp", "humidifier pad for aprilaire 600", "glow plug igniter norton 271",
    "What replacement lamp fits my Epson Home Cinema 8350?", "ELPLP49", "it's a carrier 58MCA080"]) {
    assert.equal(isProblemAsk(q), false, q);
  }
  ok("a part lookup is not a problem question, even when the part's name sounds like a symptom");
}
{
  for (const q of ["furnace clicks but won't light", "thermostat screen is blank", "water leaking from my furnace", "why does my pilot light keep going out",
    "how do I know if my capacitor is bad", "projector shuts off after 10 minutes", "red lamp light blinking on my benq", "zone valve stuck open", "projector lamp exploded"]) {
    assert.equal(isProblemAsk(q), true, q);
  }
  ok("a described problem is a problem question");
}
{
  for (const q of ["how long does shipping take", "why was my order not delivered", "how do I return a part that doesn't fit"]) assert.equal(isProblemAsk(q), false, q);
  ok("a question about an order, shipping or a return gets no guides");
}
{
  assert.equal(await guideOffer("hvac", ask("White-Rodgers 36H gas valve")), null);
  assert.equal(await guideOffer("help", ask("water leaking from my furnace")), null);
  ok("no card for a lookup, and none in the Help Finder (it answers from the entries itself)");
}
{
  const offer = await guideOffer("hvac", ask("water leaking from my furnace"), [], T);
  assert.deepEqual(offer.items.map((g) => g.key), [`${HVAC}#leak-winter`]);
  assert.equal(offer.items[0].url, `https://newenglandsupplyhouse.com/pages/${HVAC}#leak-winter`);
  assert.ok(offer.items[0].a.includes("condensate pump"));
  ok("a problem question gets the matching guide with its answer and link, from that finder's own FAQ page only");
}
{
  const offer = await guideOffer("lamp", ask("my projector shuts off after 10 minutes"), [], T);
  assert.deepEqual(offer.items.map((g) => g.key), [`${LAMP}#shuts-off`]);
  assert.deepEqual((await guideOffer("hvac", ask("my projector shuts off after 10 minutes"), [], T)).items, []);
  ok("the lamp finder offers lamp guides; a problem with no matching guide is an empty offer (logged as a gap)");
}
{
  const first = await guideOffer("hvac", ask("furnace igniter never glows and no heat"), [], T);
  assert.equal(first.items[0].key, `${HVAC}#igniter-no-glow`);
  const again = await guideOffer("hvac", ask("furnace igniter never glows and no heat"), [first.items[0].key], T);
  assert.ok(!again.items.some((g) => g.key === first.items[0].key));
  ok("a guide the customer already opened is not offered again");
}
{
  assert.equal(guidesNote(null), "");
  assert.equal(guidesNote({ items: [] }), "");
  const note = guidesNote({ items: [{ q: "Why is my furnace leaking?" }] });
  assert.ok(note.includes("Why is my furnace leaking?") && /do NOT write diagnostic steps/.test(note));
  assert.equal(openedNote([]), "");
  const read = openedNote([{ q: "Why is my furnace leaking?", helped: false }]);
  assert.ok(read.includes("did NOT help") && /never leave the customer at a dead end/.test(read));
  assert.ok(!/dead end/.test(openedNote([{ q: "Why is my furnace leaking?" }])));
  ok("the model is told about the card, and about guides already read and whether they helped");
}
{
  assert.deepEqual(await findGuide(`${HVAC}#leak-winter`), { key: `${HVAC}#leak-winter`, q: "Why is my high-efficiency furnace leaking water in winter?", url: `https://newenglandsupplyhouse.com/pages/${HVAC}#leak-winter` });
  assert.equal(await findGuide(`${HVAC}#made-up`), null);
  ok("a tap is only logged for a guide that exists");
}
{
  const html = '<p>See <a href="/collections/pressure-switches">pressure switches</a>.</p><ul><li>One</li></ul>';
  assert.equal(htmlToText(html), "See pressure switches (https://newenglandsupplyhouse.com/collections/pressure-switches).\n- One");
  assert.equal(htmlToText(html, true), "See [pressure switches](https://newenglandsupplyhouse.com/collections/pressure-switches).\n- One");
  ok("the answer shown in the chat keeps its links as links");
}
console.log(`\n${n} checks passed`);
