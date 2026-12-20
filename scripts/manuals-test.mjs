// Offline checks for the finder's own manual library (manuals.mjs). Run from scripts/:
// node manuals-test.mjs
// Builds a small library in a temporary folder. Calls no outside service.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  MANUAL_FILE_PATH, documentMatchesQuery, openManuals, readUploadText, searchPlan,
  significantQueryTokens, splitPassages
} from "../manuals.mjs";

let n = 0;
const ok = (name) => { n += 1; console.log(`ok ${n} - ${name}`); };
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "manuals-test-"));
const library = await openManuals(dir);
assert.ok(library, "this Node has built-in SQLite");

const filler = "General safety notes. Read all instructions before servicing. Disconnect power first. ".repeat(40);
const drive = (id) => `https://drive.google.com/file/d/${id}`;
library.addMany([
  { id: "file-udap", filename: "REZNORINST00071.pdf", url: drive("udap"), bytes: 900000,
    text: `Reznor unit heater installation instructions. ${filler} Model UDAP-75 and UDAP-100 gas-fired unit heaters. Wiring diagram on page 12.` },
  { id: "file-udas", filename: "REZNORINST00066.pdf", url: drive("udas"), bytes: 800000,
    text: `Reznor separated combustion unit heater. ${filler} Model UDAS 150 installation and venting.` },
  { id: "file-s8610", filename: "HNYWLLE10332_45.pdf", url: drive("s8610"), bytes: 150000,
    text: `Honeywell universal intermittent pilot module S8610U3009. ${filler} Replaces S8600 and S8610 series controls.` },
  { id: "file-l4064", filename: "HNYWLLE20441.pdf", url: drive("l4064"), bytes: 120000,
    text: `Honeywell L4064B combination fan and limit control. ${filler} Setting the fan on and fan off temperatures.` },
  { id: "file-stat", filename: "wifi-9000-color-touchscreen-thermostat.md", url: "https://www.honeywellhome.com/products/wifi-9000", bytes: 1900,
    text: "# WiFi 9000 Smart Color Touchscreen Thermostat\n\nThermostat wiring terminals R, C, W, Y and G. Remote access and schedules." },
  { id: "file-taco", filename: "TACOINST00007.pdf", url: drive("taco"), bytes: 300000,
    text: `Taco 007-F5 cartridge circulator instruction sheet. ${filler} Flange mounting and wiring.` }
]);
const names = (query) => library.search(query).map((doc) => doc.filename);
const shown = (query) => library.search(query)
  .filter((doc) => documentMatchesQuery(doc, significantQueryTokens(query)))
  .map((doc) => doc.filename);

// 1. A model number finds its manual however the customer types it.
{
  assert.deepEqual(names("Do you have the installation manual for Reznor UDAP-75?"), ["REZNORINST00071.pdf"]);
  assert.deepEqual(names("reznor udap75 manual"), ["REZNORINST00071.pdf"]);
  assert.deepEqual(names("manual for udap 75"), ["REZNORINST00071.pdf"]);
  ok("a model number finds its manual, with a dash, a space or neither");
}

// 2. The start of a model number is enough: S8610U finds S8610U3009.
{
  assert.deepEqual(names("wiring diagram for Honeywell S8610U"), ["HNYWLLE10332_45.pdf"]);
  ok("the start of a model number finds the longer number");
}

// 3. When the customer gives a model number, a manual that only shares the brand is left out.
{
  const found = names("Honeywell S8610U3009 installation instructions");
  assert.deepEqual(found, ["HNYWLLE10332_45.pdf"]);
  assert.ok(!found.includes("HNYWLLE20441.pdf"));
  ok("another manual of the same brand does not ride along with the model's own manual");
}

// 4. A brand alone finds that brand's manuals, by name too (REZNORINST... holds "reznor").
{
  const found = names("Do you have a Reznor installation manual?");
  assert.deepEqual([...found].sort(), ["REZNORINST00066.pdf", "REZNORINST00071.pdf"]);
  assert.deepEqual(names("taco circulator instructions"), ["TACOINST00007.pdf"]);
  // Two product words are looked for together first: a Taco circulator sheet, not any
  // maker's page that says "circulator".
  library.add({ id: "file-grundfos", filename: "GRUNDFE00012.pdf", url: drive("grundfos"), bytes: 1000, text: `Grundfos UPS circulator curves. ${filler}` });
  assert.deepEqual(names("taco circulator instructions"), ["TACOINST00007.pdf"]);
  library.remove("file-grundfos");
  ok("a brand alone finds that brand's manuals");
}

// 5. A model number no manual carries falls back to the brand, never to another brand.
{
  const found = names("Reznor XYZ-999 manual");
  assert.ok(found.length && found.every((name) => name.startsWith("REZNOR")));
  // A manual with no link is never shown: there would be nothing for the customer to open.
  library.add({ id: "file-nolink", filename: "REZNORINST00999.pdf", url: "", bytes: 1000, text: `Reznor XYZ-999 unit heater installation manual. ${filler}` });
  assert.ok(!names("Reznor XYZ-999 manual").includes("REZNORINST00999.pdf"));
  assert.ok(library.list().files.some((file) => file.filename === "REZNORINST00999.pdf" && !file.url));
  library.remove("file-nolink");
  // ...and those are marked as the closest we have, not as that model's manual.
  assert.ok(library.search("Reznor XYZ-999 manual").every((doc) => doc.exact === false));
  assert.ok(library.search("Reznor UDAP-75 manual").every((doc) => doc.exact === true));
  assert.ok(library.search("Do you have a Reznor installation manual?").every((doc) => doc.exact === null));
  assert.deepEqual(names("Bryant 987MA manual"), []);
  ok("an unknown model falls back to its brand; an unknown brand finds nothing");
}

// 5b. A piece of a model number, or a longer number that starts the same, is not a match.
{
  library.addMany([
    { id: "file-fasco", filename: "FASMOTE00008_6.pdf", url: drive("fasco"), bytes: 1000,
      text: `Fasco motor catalog page. ${filler} Part 99170 shaded pole motor, part 9917 bracket, 1/20 HP.` },
    { id: "file-qt", filename: "ZYXINST00001.pdf", url: drive("qt"), bytes: 1000,
      text: `Zyxo QT-9917 heater installation. ${filler} Clearances and venting.` }
  ]);
  assert.deepEqual(names("Zyxo QT-9917 manual"), ["ZYXINST00001.pdf"]);
  library.remove("file-qt");
  assert.deepEqual(names("Zyxo QT-9917 manual"), []);
  // A bare number is matched whole, and with the brand when one was named.
  assert.deepEqual(names("fasco 9917 instructions"), ["FASMOTE00008_6.pdf"]);
  assert.deepEqual(names("991 instructions"), []);
  assert.deepEqual(names("reznor 9917 manual").filter((name) => !name.startsWith("REZNOR")), []);
  library.remove("file-fasco");
  ok("a piece of a model number, or a longer number, does not count as the model");
}

// 6. Words about the ask alone ("send me the manual") name no product: nothing is attached.
{
  assert.deepEqual(searchPlan("send me the manual"), []);
  assert.deepEqual(names("send me the manual"), []);
  assert.deepEqual(names("can you send the pdf please"), []);
  ok("a request that names no product attaches nothing");
}

// 7. A kind of part with no brand still finds a manual for that kind of part.
{
  assert.deepEqual(shown("Thermostat wiring"), ["wifi-9000-color-touchscreen-thermostat.md"]);
  ok("a kind of part with no brand finds a matching manual");
}

// 8. Every document found carries the link the customer opens, and the passage that matched.
{
  const [doc] = library.search("Reznor UDAP-75 manual");
  assert.equal(doc.fileId, "file-udap");
  assert.equal(doc.url, drive("udap"));
  assert.ok(/UDAP-75/.test(doc.text));
  assert.ok(doc.snippet.length <= 280 && doc.score > 0);
  ok("a found manual carries its link and the passage that matched");
}

// 9. Adding the same id again replaces it; removing takes it out of the search.
{
  const before = library.count();
  library.add({ id: "file-taco", filename: "TACOINST00007.pdf", url: drive("taco2"), bytes: 1, text: "Taco 0015 three-speed circulator." });
  assert.equal(library.count(), before);
  assert.deepEqual(names("taco 007-F5 manual").filter((name) => name !== "TACOINST00007.pdf"), []);
  assert.equal(library.search("taco 0015 manual")[0].url, drive("taco2"));
  assert.equal(library.remove("file-taco"), true);
  assert.equal(library.count(), before - 1);
  assert.deepEqual(names("taco circulator instructions"), []);
  assert.equal(library.remove("file-taco"), false);
  ok("re-adding replaces, removing removes");
}

// 10. The admin list: every manual with its name, size and link.
{
  const { files, totalBytes, hasMore } = library.list();
  assert.equal(files.length, library.count());
  assert.equal(hasMore, false);
  assert.ok(totalBytes > 0);
  assert.deepEqual(Object.keys(files[0]).sort(), ["bytes", "filename", "id", "status", "url"]);
  ok("the list has every manual");
}

// 11. An upload with no link of its own is kept and served by the finder; with a link, it is not kept.
{
  const bytes = Buffer.from("Beckett AFG oil burner manual. Nozzle and electrode settings.", "utf8");
  const id = library.addUpload({ filename: "beckett afg notes.txt", url: "", bytes, text: bytes.toString("utf8") });
  const [doc] = library.search("beckett afg manual");
  assert.equal(doc.url, `${MANUAL_FILE_PATH}/${id}/${encodeURIComponent("beckett afg notes.txt")}`);
  const stored = library.storedFile(id);
  assert.equal(fs.readFileSync(stored.file, "utf8"), bytes.toString("utf8"));
  assert.equal(stored.type, "text/plain; charset=utf-8");
  assert.equal(library.storedFile("file-udap"), null);
  assert.equal(library.storedFile("../../etc/passwd"), null);
  library.remove(id);
  assert.equal(fs.existsSync(stored.file), false);

  const linked = library.addUpload({ filename: "beckett.pdf", url: "https://example.com/beckett.pdf", bytes, text: "Beckett AFG burner." });
  assert.equal(library.search("beckett afg manual")[0].url, "https://example.com/beckett.pdf");
  assert.equal(library.storedFile(linked), null);
  library.remove(linked);
  ok("an upload without a link is served by the finder; one with a link points at it");
}

// 12. Text is cut into passages at spaces, never inside a word or number, and none is lost.
{
  const words = Array.from({ length: 900 }, (_, i) => `word${i}`).join(" ");
  const passages = splitPassages(`${words}\n\nShort last paragraph UDAP-75.`);
  assert.ok(passages.length >= 4);
  assert.ok(passages.every((p) => p.length <= 1700));
  assert.equal(passages.join(" ").split(/\s+/).filter((w) => /^word\d+$/.test(w)).length, 900);
  assert.deepEqual(splitPassages("   \n \n"), []);
  ok("passages are cut at spaces and keep every word");
}

// 13. Reading an uploaded file: text, Word and PDF; anything else is refused in plain words.
{
  assert.match(await readUploadText("note-straps.md", Buffer.from("# Straps\n\nUniversal capacitor strap brackets.")), /capacitor strap/);

  const xml = Buffer.from('<w:document><w:body><w:p><w:r><w:t>Vent kit instructions &amp; parts list</w:t></w:r></w:p></w:body></w:document>');
  const name = Buffer.from("word/document.xml");
  const local = Buffer.alloc(30); local.writeUInt32LE(0x04034b50, 0); local.writeUInt32LE(xml.length, 18); local.writeUInt32LE(xml.length, 22); local.writeUInt16LE(name.length, 26);
  const central = Buffer.alloc(46); central.writeUInt32LE(0x02014b50, 0); central.writeUInt32LE(xml.length, 20); central.writeUInt32LE(xml.length, 24); central.writeUInt16LE(name.length, 28);
  const end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(1, 8); end.writeUInt16LE(1, 10);
  end.writeUInt32LE(46 + name.length, 12); end.writeUInt32LE(30 + name.length + xml.length, 16);
  const docx = Buffer.concat([local, name, xml, central, name, end]);
  assert.match(await readUploadText("vent kit.docx", docx), /Vent kit instructions & parts list/);

  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    "",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"
  ];
  const stream = "BT /F1 12 Tf 72 720 Td (Draft inducer replacement instructions for model HC21ZE126) Tj ET";
  objects[3] = `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`;
  let pdf = "%PDF-1.4\n";
  const offsets = objects.map((body, i) => { const at = pdf.length; pdf += `${i + 1} 0 obj\n${body}\nendobj\n`; return at; });
  const xref = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}`;
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  assert.match(await readUploadText("inducer.pdf", Buffer.from(pdf, "latin1")), /HC21ZE126/);

  await assert.rejects(readUploadText("photo.jpg", Buffer.from("x")), /can't be searched/);
  await assert.rejects(readUploadText("empty.txt", Buffer.from("   ")), /No words could be read/);
  ok("text, Word and PDF uploads are read; other files are refused");
}

// 14. The library is one file on disk and is still there when opened again.
{
  const count = library.count();
  library.close();
  const again = await openManuals(dir);
  assert.equal(again.count(), count);
  assert.deepEqual(again.search("Reznor UDAP-75 manual").map((doc) => doc.fileId), ["file-udap"]);
  assert.ok(again.stats().databaseBytes > 0);
  again.close();
  ok("the library is still there after a restart");
}

fs.rmSync(dir, { recursive: true, force: true });
console.log(`\nmanuals: ${n} checks passed`);
