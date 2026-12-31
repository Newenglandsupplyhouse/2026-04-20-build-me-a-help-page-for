// node scripts/unit-lists-test.mjs : the packed unit lists and the piece-by-piece file reader, on made-up data.
// The same made-up file is read three ways (whole in memory, as one gzip piece, as many small pieces from disk)
// and every way must give the same answers.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import { packUnits, unitEngine, norm } from "../unit-parts.mjs";
import { gzipPieces, readUnitFile } from "../unit-file.mjs";
import { gzipInPieces } from "./unit-data-pieces.mjs";

const data = { made: "test", brands: { acme: { name: "Acme", makers: ["ACME"], also: ["Acme Heating"] }, "north-star": { name: "North Star", makers: ["NS"] } }, models: [], lists: [], products: [], also: {}, notes: { 0: { 1: "units made after 2020" } }, brandList: [{ slug: "acme", name: "Acme", count: 1 }] };
const KINDS = ["Igniter", "Flame Sensor", "Blower Motor", "Gas Valve", "Control Board"];
for (let i = 0; i < 150; i++) data.products.push([`part-${i}`, `Acme ${KINDS[i % 5]} ${i}`, `P-${1000 + i}X`, 10 + i, i % 3, `${i}`, "", i % 2 ? "ACME" : "NS"]);
for (let i = 0; i < 40; i++) data.lists.push([i, i + 1, i + 2, (i * 7) % 150]);
for (let i = 0; i < 300; i++) data.models.push([i % 3 ? "acme" : "north-star", `AB${100 + i}-${i % 7}C${i % 2 ? "x" : ""}`, i % 4 ? "Furnace" : "", i % 5 === 0 ? -2 : i % 11 === 0 ? -1 : i % 40]);
data.models.push(["acme", "Ultra Oil", "Boiler", 3], ["acme", "AB101-1Cx", "Furnace", 5], ["north-star", "ZÉ-9000", "Boiler", 6]);
data.also["acme/Ultra Oil"] = ["UO", "UO-2000"]; data.also["acme/AB101-1Cx"] = ["AB 101"];
const json = Buffer.from(JSON.stringify(data));
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "unit-lists-test-")), file = path.join(dir, "pieces.json.gz");
try {
  const pieces = Buffer.concat([...gzipInPieces([json], 700)]);
  fs.writeFileSync(file, pieces);
  assert.ok(zlib.gunzipSync(pieces).equals(json), "a file in pieces is still the same JSON to any gzip tool");
  assert.ok(Buffer.concat([...gzipPieces(file)]).equals(json) && Buffer.concat([...gzipPieces(pieces)]).equals(json));
  const ways = { memory: packUnits(data), onePiece: readUnitFile(zlib.gzipSync(json)), manyPiecesFromDisk: readUnitFile(file), manyPieces: readUnitFile(pieces) };
  const engines = Object.entries(ways).map(([name, S]) => [name, unitEngine(S), S]);
  const asks = [];
  for (const m of data.models) asks.push({ text: m[1] }, { text: `${data.brands[m[0]].name} ${m[1]}` }, { text: `igniter for my ${data.brands[m[0]].name} ${m[1].toLowerCase()}` }, { text: m[1].slice(0, -1) + "Q" }, { photo: { brand: "Acme", numbers: [m[1].replace(/\d/, "?")], kind: "plate" } }, { text: "gas valve", unit: { brand: m[0], model: m[1] } });
  asks.push({ text: "Acme Ultra Oil" }, { text: "acme ultra oil igniter" }, { text: "UO-2000" }, { text: "AB 101" }, { text: "P-1005X" }, { text: "hello" }, { text: "" });
  let checks = 0;
  const [, first, firstS] = engines[0];
  for (const [name, E, S] of engines.slice(1)) {
    for (const a of asks) { assert.deepEqual(E.answer(a), first.answer(a), `${name}: ${JSON.stringify(a)}`); checks++; }
    for (const q of ["AB1", "ab10", "acme ab2", "north star AB", "A", ""]) { assert.deepEqual(E.suggest(q), first.suggest(q)); assert.deepEqual(E.suggest(q, 2), first.suggest(q, 2)); checks += 2; }
    for (const b of ["acme", "north-star", "nobody"]) for (const q of ["", "1", "b10", "zz"]) { assert.deepEqual(E.brandModels(b, q), first.brandModels(b, q)); assert.deepEqual(E.brandModels(b, q, 3), first.brandModels(b, q, 3)); checks += 2; }
    for (const m of data.models) { assert.equal(S.hasList(`${m[0]}/${norm(m[1])}`), firstS.hasList(`${m[0]}/${norm(m[1])}`)); checks++; }
    assert.deepEqual(E.size, { models: 303, products: 150 });
  }
  // a few answers by hand
  const E = first, S = firstS;
  assert.equal(E.answer({ text: "Acme AB101-1Cx" }).unit.model, "AB101-1Cx");
  assert.equal(E.answer({ text: "Acme AB101-1Cx" }).list.parts.length, 4, "the last unit in the file with that label wins");
  assert.equal(E.answer({ text: "acme ultra oil" }).unit.model, "Ultra Oil", "a name with no number is found when the brand is said");
  assert.equal(E.answer({ text: "North Star ZÉ-9000" }).unit.model, "ZÉ-9000", "letters outside A-Z are kept as written");
  assert.equal(S.hasList("acme/AB1011CX"), true); assert.equal(S.hasList("north-star/AB1000C"), false, "a unit with no confirmed list"); assert.equal(S.hasList("acme/AB101"), false, "another spelling is not the unit's own number");
  assert.equal(E.brandModels("acme").models.length, 60); assert.equal(E.brandModels("acme").total, data.models.filter((m) => m[0] === "acme" && m[3] >= 0).length);
  // files that must be refused
  const gz = (o) => zlib.gzipSync(typeof o === "string" ? o : JSON.stringify(o));
  assert.throws(() => readUnitFile(Buffer.from("not gzip")), /incorrect header check/);
  assert.throws(() => readUnitFile(pieces.subarray(0, pieces.length - 30)), /unexpected end of file|incorrect/);
  assert.throws(() => readUnitFile(gz({ hello: [1, 2, 3] })), /not a unit data file/);
  assert.throws(() => readUnitFile(gz([1, 2, 3])), /not a unit data file/);
  assert.throws(() => readUnitFile(gz({ ...data, models: data.models.slice(0, 50) })), /nearly empty/);
  assert.throws(() => readUnitFile(gz({ ...data, models: [...data.models, ["nobody", "X1", "", -2]] })), /not a unit data file/, "a unit of a brand that is not in brands");
  assert.throws(() => readUnitFile(gz(JSON.stringify(data).slice(0, -1))), SyntaxError);
  assert.throws(() => readUnitFile(gz(`${JSON.stringify(data)} x`)), SyntaxError);
  // letting go: the lists are empty afterwards and every lookup finds nothing
  ways.manyPieces.free(); const gone = engines[3][1];
  assert.equal(gone.answer({ text: "Acme AB101-1Cx" })?.list, undefined); assert.deepEqual(gone.suggest("AB1"), []); assert.equal(gone.brandModels("acme").total, 0); assert.equal(ways.manyPieces.hasList("acme/AB1011CX"), false);
  console.log(`unit-lists-test: ${checks + 22} checks passed`);
} finally { fs.rmSync(dir, { recursive: true, force: true }); }
