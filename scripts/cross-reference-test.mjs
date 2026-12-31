// Offline checks for the finder's checked cross-reference list (cross-reference.mjs) and its
// wiring into the server. Run from scripts/:
//   node cross-reference-test.mjs ../server.mjs
// Every number and listing here is made up. Calls no outside service and no AI.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "xref-test-"));
process.env.FINDER_DATA_DIR = dir;
const {
  MAX_MATCHES, crossReferenceNote, crossReferenceOn, findCrossReferences, handleOf, openCrossReferences, validateEntry
} = await import("../cross-reference.mjs");

let n = 0;
const ok = (name) => { n += 1; console.log(`ok ${n} - ${name}`); };
const PROOF = "Acme parts list 2026, page 4: 'replaces 555123-08'";
const entry = (fields) => validateEntry({ handle: "acme-99z71-pressure-switch", proof: PROOF, ...fields });

// 1. An entry is tidied, and a product page address gives the handle.
{
  const e = entry({ number: "  555123-08 ", handle: "https://newenglandsupplyhouse.com/products/Acme-99Z71-Pressure-Switch?variant=1", ours: "99Z71", what: "Acme furnace pressure switch" });
  assert.equal(e.number, "555123-08");
  assert.equal(e.handle, "acme-99z71-pressure-switch");
  assert.equal(e.relation, "replaced");
  assert.match(e.id, /^x[0-9a-f]{12}$/);
  assert.equal(entry({ number: "555123 08" }).id, e.id, "the same number and listing get the same id");
  assert.equal(handleOf("not a handle!"), "");
  ok("an entry is tidied and keyed by number and listing");
}

// 2. What can't go on the list.
{
  assert.throws(() => entry({ number: "ab" }), /at least 4/);
  assert.throws(() => entry({ number: "switch" }), /at least 4/);
  assert.throws(() => validateEntry({ number: "555123-08", handle: "", proof: PROOF }), /our listing/i);
  assert.throws(() => validateEntry({ number: "555123-08", handle: "acme-99z71" }), /how this match was checked/i);
  assert.throws(() => entry({ number: "555123-08", relation: "maybe" }), /relation/);
  assert.throws(() => entry({ number: "5780" }), /short number/);
  assert.ok(entry({ number: "5780", needs: "acme, burner" }).needs.includes("acme"));
  assert.ok(entry({ number: "120-13" }), "a short number in two pieces needs no extra words");
  ok("a match with no proof, no listing or a bare short number is refused");
}

// 3. The customer's number is read however they typed it, and only when it is exactly that number.
{
  const list = [entry({ number: "555123-08", ours: "99Z71" }), entry({ number: "Q2VA-7116", handle: "acme-q2va7116b-fuel-pump", relation: "same" })];
  const hit = (text) => findCrossReferences(text, list).map((m) => m.entry.number);
  for (const text of ["555123-08", "55512308", "555123 08", "do you have part # 555123-08?", "(555123-08).", "Acme/555123-08", "p/n:555123-08", "looking for Acme dual port switch part number 555123-08"]) {
    assert.deepEqual(hit(text), ["555123-08"], text);
  }
  for (const text of ["q2va 7116", "Q2VA7116", "acme q2va-7116 pump"]) assert.deepEqual(hit(text), ["Q2VA-7116"], text);
  for (const text of ["555123-0801", "A555123-08", "555123", "q2va7116b", "Q2VA-7116B", "S1-555123-08-000", "the 555 123 switch", ""]) {
    assert.deepEqual(hit(text), [], text);
  }
  assert.equal(findCrossReferences("need (555123 08) today", list)[0].asked, "555123 08");
  ok("a number matches with or without dashes and spaces, and never a longer number");
}

// 4. A short number made of digits is not read out of a ZIP code or a price.
{
  const list = [entry({ number: "120-13", handle: "acme-120-pump", relation: "same" }), entry({ number: "5780", needs: ["acme", "burner"] })];
  const hit = (text) => findCrossReferences(text, list).map((m) => m.entry.number);
  assert.deepEqual(hit("120-13"), ["120-13"]);
  assert.deepEqual(hit("acme 120 13 circulator"), ["120-13"]);
  assert.deepEqual(hit("ship to 12013 please"), []);
  assert.deepEqual(hit("5780"), []);
  assert.deepEqual(hit("is it $5780?"), []);
  assert.deepEqual(hit("Acme 5780 electrode kit"), ["5780"]);
  ok("short digit numbers need their own shape or their words");
}

// 5. One number can have two listings; a long pasted list is capped.
{
  const two = [entry({ number: "555123-08" }), entry({ number: "555123-08", handle: "acme-99z72-pressure-switch" })];
  assert.equal(findCrossReferences("555123-08", two).length, 2);
  const many = Array.from({ length: 6 }, (_, i) => entry({ number: `77700${i}-A`, handle: `acme-part-${i}` }));
  assert.equal(findCrossReferences(many.map((e) => e.number).join(", "), many).length, MAX_MATCHES);
  ok("two listings for one number both come back, capped per message");
}

// 6. What the model is told: the verified heading, the listing, the sentence. Never the proof.
{
  const e = entry({ number: "555123-08", ours: "99Z71", what: "Acme furnace pressure switch" });
  const listing = { handle: e.handle, title: "Acme 99Z71 Pressure Switch", text: "- Acme 99Z71 Pressure Switch | availability: available | price: 33.50 USD | handle: acme-99z71-pressure-switch | url: https://newenglandsupplyhouse.com/products/acme-99z71-pressure-switch" };
  const note = crossReferenceNote([{ entry: e, asked: "555123-08", listing }]);
  assert.match(note, /^VERIFIED FITMENT MATCHES/);
  assert.ok(note.includes("555123-08 (Acme furnace pressure switch) was replaced by 99Z71"));
  assert.ok(note.includes(listing.text));
  assert.ok(note.includes('"The 555123-08 was replaced by the 99Z71, which we carry."'));
  assert.ok(!note.includes("parts list 2026"), "the proof names where it came from and is never passed on");
  assert.match(note, /Never mention this list/);
  assert.match(note, /checking it against the old part/);
  const same = crossReferenceNote([{ entry: entry({ number: "Q2VA-7116", relation: "same" }), asked: "q2va 7116", listing }]);
  assert.ok(same.includes("Q2VA-7116 is the same part as the part in the listing below"));
  const suggested = crossReferenceNote([{ entry: entry({ number: "0130Q00006", relation: "suggested", ours: "Acme 99Z71", what: "Other-brand furnace control" }), asked: "0130Q00006", listing }]);
  assert.ok(suggested.includes("0130Q00006 (Other-brand furnace control) has this maker-suggested replacement: Acme 99Z71."));
  assert.ok(suggested.includes('"The Acme 99Z71 is listed by its maker as a suggested replacement for the 0130Q00006, and we carry it."'));
  assert.ok(!suggested.includes("was replaced by Acme"), "another maker's number is never said to have been replaced");
  assert.equal(crossReferenceNote([]), "", "no match, no note: the prompt is what it was");
  ok("the note carries the listing and the sentence, and nothing about where the match came from");
}

// 7. The list on disk: add, replace, find, delete, and read back by a fresh start.
{
  const store = openCrossReferences(dir);
  assert.equal(store.count(), 0);
  store.put([entry({ number: "555123-08", ours: "99Z71" }), entry({ number: "Q2VA-7116", handle: "acme-q2va7116b-fuel-pump" })]);
  store.put([entry({ number: "555123 08", ours: "99Z71-B" })]);
  assert.equal(store.count(), 2, "the same number and listing replace the old entry");
  assert.equal(store.find("555123-08")[0].entry.ours, "99Z71-B");
  const saved = JSON.parse(fs.readFileSync(store.path, "utf8"));
  assert.equal(saved.entries.length, 2);
  const copy = fs.mkdtempSync(path.join(os.tmpdir(), "xref-test-copy-"));
  saved.entries.push({ number: "bad" });
  fs.writeFileSync(path.join(copy, "cross-references.json"), JSON.stringify(saved));
  const reopened = openCrossReferences(copy);
  assert.equal(reopened.count(), 2, "a broken line in the file is skipped, the rest load");
  assert.equal(reopened.find("q2va 7116").length, 1);
  assert.equal(reopened.remove(reopened.list()[0].id), true);
  assert.equal(reopened.remove("x000000000000"), false);
  assert.equal(reopened.count(), 1);
  ok("the list is kept on disk and survives a restart");
}

// 8. Off switch.
{
  assert.equal(crossReferenceOn({}), true);
  assert.equal(crossReferenceOn({ FINDER_XREF: "OFF" }), false);
  ok("FINDER_XREF=off turns it off");
}

// 9. In the server: a listed number comes with its listing read live; a listing that is gone
//    drops its entry; switched off, nothing is read.
{
  const src = process.argv[2];
  if (!src) {
    console.log("skipped the server checks (give the path to server.mjs)");
  } else {
    const tmp = src.replace(/server\.mjs$/, `.search-test-xref-${process.pid}.mjs`);
    fs.writeFileSync(tmp, fs.readFileSync(src, "utf8") + "\nexport { crossReferenceMatches as __xref };\n");
    const LIVE = {
      "acme-99z71-pressure-switch": { title: "Acme 99Z71 Pressure Switch", handle: "acme-99z71-pressure-switch", productType: "Pressure Switch", vendor: "Hidden Supplier Co", tags: ["99Z71"], availableForSale: true,
        description: "0.85 in. WC pressure switch. Call us at 555-010-0199 to order.", onlineStoreUrl: "https://newenglandsupplyhouse.com/products/acme-99z71-pressure-switch",
        collections: { nodes: [] }, priceRange: { minVariantPrice: { amount: "33.5", currencyCode: "USD" } },
        variants: { nodes: [{ title: "Default Title", availableForSale: true, sku: "99Z71", price: { amount: "33.5", currencyCode: "USD" } }] } }
    };
    let reads = 0;
    globalThis.fetch = async (url, init) => {
      const { variables } = JSON.parse(init.body);
      reads += 1;
      return { ok: true, json: async () => ({ data: { product: LIVE[variables.handle] || null } }) };
    };
    process.env.SHOPIFY_STORE_DOMAIN = "fake.example";
    process.env.SHOPIFY_STOREFRONT_ACCESS_TOKEN = "x";
    process.env.PORT = "0";
    try {
      const store = openCrossReferences(dir);
      store.put([entry({ number: "888444-02", handle: "acme-gone-listing" })]);
      const mod = await import(new URL(`file://${path.resolve(tmp).replace(/\\/g, "/")}`).href);
      const found = await mod.__xref("Acme switch 555123-08 and also 888444-02", "hvac");
      assert.equal(found.length, 1, "the entry whose listing is gone is dropped");
      assert.equal(found[0].listing.handle, "acme-99z71-pressure-switch");
      assert.equal(found[0].listing.price, "$33.50");
      assert.equal(found[0].listing.available, true);
      assert.ok(!found[0].listing.text.includes("Hidden Supplier"), "the supplier is never in what the model reads");
      assert.ok(!found[0].listing.text.includes("555-010-0199"), "a call line is left out, as in any listing read");
      const again = await mod.__xref("555123-08", "hvac", new Set([found[0].entry.id]));
      assert.equal(again.length, 0, "an entry already given this turn is not given twice");
      assert.deepEqual(await mod.__xref("a greeting with no number", "hvac"), []);
      const before = reads;
      process.env.FINDER_XREF = "off";
      assert.deepEqual(await mod.__xref("555123-08", "hvac"), []);
      assert.equal(reads, before, "switched off, no listing is read");
      delete process.env.FINDER_XREF;
      ok("the server reads a listed number's listing live and drops one that is gone");
    } finally {
      fs.rmSync(tmp, { force: true });
    }
  }
}

console.log(`\nALL ${n} PASS`);
process.exit(0);
