// Offline checks for link-gate.mjs, built from real finder replies whose links were 404s
// (chat log 2026-10-07 .. 11-25). Run from scripts/: node link-gate-test.mjs
import assert from "node:assert/strict";
import { gateProductLinks, storeLinksIn, closestHandle, REMOVED_LINK_NOTE, linkNamedProducts, linkOptionParts, linkStorePages, partNumbersInTitle, ONE_TAP_NOTE } from "../link-gate.mjs";
import { withoutAttachmentWords, photoSearchText, photoContextNote, photoLogNote, PHOTO_ONLY_TEXT } from "../photo-reader.mjs";

const SITE = "https://newenglandsupplyhouse.com/products/";
const lookupFrom = (live) => async (handles) => new Set(handles.filter((h) => live.includes(h)));
let n = 0;
const ok = (name) => { n += 1; console.log(`ok ${n} - ${name}`); };

// 1. Armstrong R36447B006, 2026-11-25: read off a screenshot, never listed. Taken out, note added.
{
  const reply = `Yes — that screenshot shows the Armstrong Air Pilot Assembly, model R36447B006 (SKU R36447B006). The page in your photo lists the price as $121.66 each.\n\nProduct page: ${SITE}pilot-assembly-r36447b006`;
  const r = await gateProductLinks(reply, { trusted: ["honeywell-idp-photo-w-plug-in-detector"], lookup: lookupFrom([]) });
  assert.deepEqual(r.removed, ["pilot-assembly-r36447b006"]);
  assert.ok(!r.reply.includes("/products/"));
  assert.ok(!r.reply.includes("Product page:"));
  assert.ok(r.reply.endsWith(REMOVED_LINK_NOTE));
  ok("invented R36447B006 link removed with its label line");
}

// 2. Q3400A1024, 2026-10-08: "-rod" dropped. Pointed at the real listing.
{
  const real = "resideo-honeywell-home-q3400a1024-pilot-burner-igniter-flame-rod-assembly";
  const reply = `Honeywell Q3400A1024 — $103.43\nProduct page: ${SITE}resideo-honeywell-home-q3400a1024-pilot-burner-igniter-flame-assembly`;
  const r = await gateProductLinks(reply, { trusted: [real], lookup: lookupFrom([real]) });
  assert.deepEqual(r.repaired, [{ from: "resideo-honeywell-home-q3400a1024-pilot-burner-igniter-flame-assembly", to: real }]);
  assert.ok(r.reply.includes(`${SITE}${real}`));
  assert.ok(!r.reply.includes(REMOVED_LINK_NOTE));
  ok("Q3400A1024 missing -rod repaired");
}

// 3. Epson 8350 lamp: "epson-" dropped; two real listings share the words, the closer one wins.
{
  const a = "epson-home-cinema-8350-replacement-projector-lamp-with-original-osram-bulb-and-housing";
  const b = "epson-powerlite-home-cinema-8350-replacement-projector-lamp-with-original-osram-bulb-and-housing";
  assert.equal(closestHandle("home-cinema-8350-replacement-projector-lamp-with-original-osram-bulb-and-housing", [b, a, "home-cinema-8350-lamp"]), a);
  ok("Epson 8350 missing prefix repaired to the closest listing");
}

// 4. Q313A1188: "-home" dropped; the number must match exactly (not Q313A1055).
{
  const real = ["resideo-honeywell-home-q313a1188-thermopile-generator", "resideo-honeywell-home-q313a1055-thermopile-generator"];
  assert.equal(closestHandle("resideo-honeywell-q313a1188-thermopile-generator", real), real[0]);
  assert.equal(closestHandle("resideo-honeywell-q313a1055-thermopile-generator", real), real[1]);
  ok("Q313A thermopiles repaired by exact number");
}

// 5. Toshiba TLP-X200: no listing has the word "x200" (wx200 / x2000 are other projectors). Removed.
{
  const pool = ["tlp-wx200-lamp-a", "tlp-x2000u-lamp-a", "tlp-x2000-lamp"];
  assert.equal(closestHandle("tlp-x200-lamp", pool), null);
  const r = await gateProductLinks(`Lamp for TLP-X200 — In stock: Yes\n- Product page: ${SITE}tlp-x200-lamp\nPlease confirm the part number.`, { trusted: pool, lookup: lookupFrom([]) });
  assert.deepEqual(r.removed, ["tlp-x200-lamp"]);
  assert.ok(r.reply.includes("Please confirm the part number."));
  ok("TLP-X200 not repaired to a different projector's lamp");
}

// 6. Links to products the search returned are never looked up; real ones not in the list are kept.
{
  let asked = null;
  const r = await gateProductLinks(`See ${SITE}goodman-0131m00002psp-furnace-inducer-motor and ${SITE}beckett-af35.`, {
    trusted: ["goodman-0131m00002psp-furnace-inducer-motor"],
    lookup: async (h) => { asked = h; return new Set(h); }
  });
  assert.deepEqual(asked, ["beckett-af35"]);
  assert.equal(r.reply, `See ${SITE}goodman-0131m00002psp-furnace-inducer-motor and ${SITE}beckett-af35.`);
  ok("trusted links skip the lookup, live links kept untouched");
}

// 7. Markdown link keeps its label; other sites' /products/ paths are not ours.
{
  const reply = `Try the [Pilot Assembly](${SITE}pilot-assembly-r36447b006) — or see ([nwfsupply.com](https://nwfsupply.com/collections/johnson-controls/products/36j24-206-york-luxaire-coleman-gas-valve)).`;
  assert.deepEqual(storeLinksIn(reply).map((l) => l.handle), ["pilot-assembly-r36447b006"]);
  const r = await gateProductLinks(reply, { lookup: lookupFrom([]) });
  assert.ok(r.reply.startsWith("Try the Pilot Assembly — or see"));
  assert.ok(r.reply.includes("nwfsupply.com/collections/johnson-controls/products/36j24-206"));
  ok("markdown label kept, other sites ignored");
}

// 8. A lookup outage leaves the reply alone.
{
  const reply = `Product page: ${SITE}something-q3400a1024`;
  const r = await gateProductLinks(reply, { lookup: async () => { throw new Error("down"); } });
  assert.equal(r.reply, reply);
  assert.equal(r.lookupFailed, true);
  ok("lookup failure fails open");
}

// 9. Relative links, query strings and a sentence-final full stop.
{
  const r = await gateProductLinks(`Order it here: /products/fake-abc123?variant=1. Thanks!`, { lookup: lookupFrom([]) });
  assert.ok(!r.reply.includes("/products/"));
  assert.ok(r.reply.includes("Thanks!"));
  assert.deepEqual(storeLinksIn(`${SITE}beckett-af35.`).map((l) => l.url), [`${SITE}beckett-af35`]);
  ok("relative link with query removed; trailing full stop not part of the URL");
}

// 10. Photo turns: the default photo text searches nothing; the photo's words are searched instead.
{
  assert.equal(withoutAttachmentWords(PHOTO_ONLY_TEXT), "");
  assert.equal(withoutAttachmentWords("It is this one"), "");
  assert.equal(withoutAttachmentWords("here's a picture of the blower motor"), "a of the blower motor");
  const read = { ok: true, brand: "Goodman", partType: "inducer motor", numbers: ["0131M00002P", "119276-00"], webPage: false, site: "" };
  assert.equal(photoSearchText(PHOTO_ONLY_TEXT, read), "Goodman inducer motor 0131M00002P 119276-00");
  assert.equal(photoSearchText(PHOTO_ONLY_TEXT, { ok: false, brand: "", partType: "", numbers: [], webPage: false, site: "" }), "");
  assert.equal(photoLogNote(read), "[photo reads: Goodman inducer motor 0131M00002P 119276-00] ");
  const shot = { ok: true, brand: "Armstrong Air", partType: "pilot assembly", numbers: ["R36447B006"], webPage: true, site: "" };
  assert.match(photoContextNote(shot), /NOT one of our listings/);
  assert.match(photoLogNote(shot), /screenshot of a web page/);
  ok("photo search text, model note and log note");
}

// ---- everything the reply names is one tap away (2026-12-14) ----

// Ignition modules, 2026-12-07 (chat 1040): four parts with prices, "Product page:" and no address.
{
  const products = [
    { handle: "nordyne-626421r-ignition-control-module", title: "Nordyne 626421R Ignition Control Module" },
    { handle: "york-s1-025-26363-700-ignition-control-module", title: "York S1-025-26363-700 Ignition Control Module" },
    { handle: "goodman-b1370724-furnace-ignition-module", title: "Goodman B1370724 Furnace Ignition Module" },
    { handle: "lennox-60m27-ignition-module", title: "Lennox 60M27 Ignition Module" },
    { handle: "resideo-honeywell-home-s8610u3009-ignition-control-module", title: "Honeywell S8610U3009 Ignition Control Module" }
  ];
  const reply = `- If you can open the compartment, read the label (examples: 626421R, S1-025-26363-700, B1370724, S8610U3009).

Examples of matching parts we currently stock
- Nordyne 626421R Ignition Control Module — $254.09. Product page: Nordyne 626421R Ignition Control Module.
- York S1-025-26363-700 Ignition Control Module — $389.48. Product page: York S1-025-26363-700 Ignition Control Module.
- Goodman B1370724 Furnace Ignition Module — $216.73. Product page: Goodman B1370724 Furnace Ignition Module.
- Honeywell (Resideo) S8610U3009 Ignition Control Module — $151.80. Product page: Resideo Honeywell S8610U3009 Ignition Control Module.`;
  const r = linkNamedProducts(reply, products);
  assert.equal(r.added.length, 4, "the Lennox part was never named, so it gets no link");
  assert.ok(r.reply.includes(`$254.09. Product page: [Nordyne 626421R Ignition Control Module](${SITE}nordyne-626421r-ignition-control-module).`));
  assert.ok(r.reply.includes(`[Honeywell S8610U3009 Ignition Control Module](${SITE}resideo-honeywell-home-s8610u3009-ignition-control-module).`));
  assert.ok(r.reply.includes("(examples: 626421R, S1-025-26363-700, B1370724, S8610U3009)"), "the examples of where to look stay plain");
  assert.equal(linkNamedProducts(r.reply, products).added.length, 0, "a second pass adds nothing");
  ok("ignition modules named without links each get their own link");
}

// A longer number is a different part, and a part already linked is left alone.
{
  const products = [
    { handle: "honeywell-vr8304p4504-b-gas-valve", title: "Honeywell VR8304P4504/B Gas Valve, 3/4 in. x 3/4 in." },
    { handle: "resideo-vr8304p4504-solenoid-gas-valve", title: "Resideo VR8304P4504 Solenoid Gas Valve" }
  ];
  const r = linkNamedProducts("We carry the Honeywell VR8304P4504/B Gas Valve for $197.11.", products);
  assert.deepEqual(r.added, ["honeywell-vr8304p4504-b-gas-valve"]);
  const linkedAlready = `- **Resideo VR8304P4504** — $329.56\n  Product page: ${SITE}resideo-vr8304p4504-solenoid-gas-valve`;
  assert.equal(linkNamedProducts(linkedAlready, products).reply, linkedAlready);
  ok("VR8304P4504/B and VR8304P4504 are never swapped; linked parts are untouched");
}

// A number that only describes another part ("fits KS2004") or sits in the Options line stays plain.
{
  const products = [{ handle: "quiet-one-ks2004-kickspace-heater", title: "Quiet-One KS2004 Kickspace Heater" }, { handle: "quiet-one-ks2006-kickspace-heater", title: "Quiet-One KS2006 Kickspace Heater" }];
  const reply = "- Quiet-One OLG1-W Overlay Grille — white; fits KS2004. Price: $95.44.\n\nWhich heater do you have?\nOptions: KS2004 | KS2006";
  assert.equal(linkNamedProducts(reply, products).reply, reply);
  ok("a heater a grille fits, and the tap-to-answer line, are not linked");
}

// Bold names, and "3/4 in." inside a name (chat 1114, 2026-12-12).
{
  const r = linkNamedProducts("- **White-Rodgers 36H65-401 Gas Valve, 3/4 in. 2-Stage** — $401.81", [{ handle: "white-rodgers-36h65-401-gas-valve-3-4-in-2-stage", title: "White-Rodgers 36H65-401 Gas Valve, 3/4 in. 2-Stage" }]);
  assert.equal(r.reply, `- **[White-Rodgers 36H65-401 Gas Valve, 3/4 in. 2-Stage](${SITE}white-rodgers-36h65-401-gas-valve-3-4-in-2-stage)** — $401.81`);
  ok("the whole bold name becomes the link");
}

// Lamps: the number in the title is the projector's (chat 1123, 2026-12-13: the 5030UB air filter must not be linked).
{
  const products = [
    { handle: "home-cinema-5030ub-filter", title: "Epson Home-Cinema-5030UB Replacement Projector Air Filter" },
    { handle: "hc-5030ub-lamp", title: "Epson Home Cinema 5030UB Replacement Projector Lamp" },
    { handle: "hc-5030ub-lamp-original", title: "Epson Home Cinema 5030UB Replacement Projector Lamp With Original Bulb Inside" }
  ];
  assert.equal(linkNamedProducts("Which lamp does your Epson Home Cinema 5030UB use now?", products).added.length, 0);
  assert.deepEqual(linkNamedProducts("We carry the Epson Home Cinema 5030UB Replacement Projector Lamp With Original Bulb Inside for $114.39.", products).added, ["hc-5030ub-lamp-original"]);
  ok("a projector's own number is not a link; a lamp named in full is");
}

// Sizes, ratings and refrigerants are not part numbers.
{
  assert.deepEqual(partNumbersInTitle("Goodman B1370724 Motor, 1/2 HP 115V 1130RPM 208/230V"), ["B1370724"]);
  assert.deepEqual(partNumbersInTitle("Air Filter 16x25x4 MERV 11, R-410A"), []);
  assert.deepEqual(partNumbersInTitle("Robertshaw 1830-705 Pilot for R36447B001"), ["1830-705"]);
  ok("only the listing's own numbers count");
}

// Policies and store pages (chats 327-332, 759, 760 sent people to "our contact page" with no link).
{
  const HOME = "https://newenglandsupplyhouse.com";
  assert.equal(linkStorePages("Please use our contact page.").reply, `Please use our [contact page](${HOME}/pages/contact).`);
  assert.equal(linkStorePages("You may contact our store using the contact page.").reply, `You may contact our store using the [contact page](${HOME}/pages/contact).`);
  assert.equal(linkStorePages("See our return policy and shipping policy.").reply, `See our [return policy](${HOME}/pages/return-policy) and [shipping policy](${HOME}/policies/shipping-policy).`);
  const has = `Our return policy: ${HOME}/policies/refund-policy`;
  assert.equal(linkStorePages(has).reply, has);
  assert.equal(linkStorePages("Check the manufacturer's return policy.").added.length, 0);
  assert.ok(ONE_TAP_NOTE.includes(`${HOME}/pages/return-policy`));
  ok("policies and pages are linked where they are mentioned, once");
}


// 18. Tap choices that are parts get their links (Jason, 2026-12-20). The reply is the real one
// "Carrier furnace ignitor" got in the re-ask of 12/20: a question and four part numbers, no links.
{
  const products = [
    { handle: "carrier-lh33zg001-hot-surface-ignitor", title: "Carrier LH33ZG001 Hot Surface Ignitor", price: "$38.20", available: true },
    { handle: "carrier-lh33wz008-ignitor", title: "Carrier LH33WZ008 Ignitor", price: "$61.05", available: false },
    { handle: "carrier-50hj403021-spark-ignitor", title: "Carrier 50HJ403021 Spark Ignitor", price: "", available: true },
    { handle: "goodman-b1370154-rollout-switch", title: "Goodman B1370154 Rollout Switch 300F", price: "$12.00", available: true },
    { handle: "goodman-10123529-rollout-limit-switch", title: "Goodman 10123529 Rollout Limit Switch", price: "$14.00", available: true },
    { handle: "nordyne-626499r-furnace-flame-roll-out-switch", title: "Nordyne 626499R Furnace Flame Roll-Out Switch", price: "$24.82", available: true }
  ];
  const reply = "We carry several genuine Carrier ignitors. What number is on yours?\n\nOptions: Carrier LH33ZG001 | Carrier LH33WZ008 | Carrier 50HJ403021";
  const r = linkOptionParts(reply, products);
  assert.deepEqual(r.added, ["carrier-lh33zg001-hot-surface-ignitor", "carrier-lh33wz008-ignitor", "carrier-50hj403021-spark-ignitor"]);
  assert.equal(r.reply, [
    "We carry several genuine Carrier ignitors. What number is on yours?",
    "",
    `- **Carrier LH33ZG001 Hot Surface Ignitor** \u2014 $38.20 \u2014 [Product page](${SITE}carrier-lh33zg001-hot-surface-ignitor)`,
    `- **Carrier LH33WZ008 Ignitor** \u2014 $61.05 \u2014 Sold out right now \u2014 [Product page](${SITE}carrier-lh33wz008-ignitor)`,
    `- **Carrier 50HJ403021 Spark Ignitor** \u2014 [Product page](${SITE}carrier-50hj403021-spark-ignitor)`,
    "",
    "Options: Carrier LH33ZG001 | Carrier LH33WZ008 | Carrier 50HJ403021"
  ].join("\n"));
  assert.ok(r.reply.trimEnd().endsWith("Options: Carrier LH33ZG001 | Carrier LH33WZ008 | Carrier 50HJ403021"), "the Options line stays last, as written");
  assert.equal(linkOptionParts(r.reply, products).added.length, 0, "a second pass adds nothing");
  // A choice the reply already links is left alone.
  const linked = `- [Carrier LH33ZG001 Hot Surface Ignitor](${SITE}carrier-lh33zg001-hot-surface-ignitor)\n\nWhich one?\n\nOptions: Carrier LH33ZG001 | Carrier LH33WZ008`;
  assert.deepEqual(linkOptionParts(linked, products).added, ["carrier-lh33wz008-ignitor"]);
  // When the question is its own last paragraph, the list goes above it, where the finder always puts a list.
  assert.equal(linkOptionParts("We carry several genuine Carrier ignitors.\n\nWhat number is on yours?\n\nOptions: Carrier LH33ZG001 | Natural gas", products).reply,
    `We carry several genuine Carrier ignitors.\n\n- **Carrier LH33ZG001 Hot Surface Ignitor** \u2014 $38.20 \u2014 [Product page](${SITE}carrier-lh33zg001-hot-surface-ignitor)\n\nWhat number is on yours?\n\nOptions: Carrier LH33ZG001 | Natural gas`);
  // A choice in words is a kind of part, not one listing: it stays a tap button and nothing is guessed.
  assert.equal(linkOptionParts("What brand is your furnace?\n\nOptions: Goodman rollout switch | Nordyne roll-out switch", products).added.length, 0);
  // Not a part, no listing, no Options line, or no search results: nothing changes.
  for (const text of ["Which is it?\n\nOptions: Natural gas | Propane", "Which one?\n\nOptions: Trane X13651 | Trane X13652", "We carry the Carrier LH33ZG001."]) {
    assert.equal(linkOptionParts(text, products).reply, text);
  }
  assert.equal(linkOptionParts(reply, []).reply, reply);
  // A bold Options label and a 115V rating in a choice are both handled.
  assert.deepEqual(linkOptionParts("Which?\n\n**Options:** 115V Carrier LH33ZG001 | 115V", products).added, ["carrier-lh33zg001-hot-surface-ignitor"]);
  assert.ok(/part you offer as a choice is a link too/.test(ONE_TAP_NOTE));
  ok("tap choices that are parts are listed above the buttons with their links");
}

// 19. "2-Speed" in a listing's title is a rating, not its part number. On 2026-12-20 a reply that
// described another motor as "a 2-speed 208/230V draft inducer motor" had those words linked to
// this Lennox listing.
{
  const products = [{ handle: "lennox-16x30-inducer-motor-208-230v-1-32-hp-2-speed", title: "Lennox 16X30 Inducer Motor 208-230V 1/32 HP 2-Speed" }];
  assert.deepEqual(partNumbersInTitle(products[0].title), []);
  const reply = "We don't carry the Fasco A306, a 2-speed 208/230V draft inducer motor used in ICP furnaces.";
  assert.equal(linkNamedProducts(reply, products).reply, reply);
  assert.deepEqual(partNumbersInTitle("Trane BLW0864 Inducer Motor Assembly, 1-Stage"), ["BLW0864"]);
  ok("a count-and-unit rating in a title is never linked as a part number");
}


console.log(`\nall ${n} passed`);
