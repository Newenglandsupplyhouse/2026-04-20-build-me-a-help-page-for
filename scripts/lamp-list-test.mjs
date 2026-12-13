// Offline test for lamp-list.mjs: the real index, a fake store. Run: node scripts/lamp-list-test.mjs
import assert from "node:assert/strict";
import { answerList, bestOf, lampTier, listRejection, listReply, loadIndex, matchLine, readList, readQty, titleModel } from "../lamp-list.mjs";

process.env.SHOPIFY_STORE_DOMAIN = "fake.example"; process.env.SHOPIFY_STOREFRONT_ACCESS_TOKEN = "x";
// Before anything else has loaded the index: the first list after a restart (2026-12-13, "Sanyo projector" was dropped).
assert.deepEqual(readList("Epson 1980WU\nSanyo projector").map((l) => l.asked), ["Epson 1980WU", "Sanyo projector"]);
const I = loadIndex();

// ---- quantities
for (const [line, text, qty] of [
  ["4 x Epson 1980WU", "Epson 1980WU", 4], ["4x Epson 1980WU", "Epson 1980WU", 4], ["4 Epson 1980WU", "Epson 1980WU", 4], ["4 - Epson 1980WU", "Epson 1980WU", 4],
  ["Epson 1980WU x 4", "Epson 1980WU", 4], ["Epson 1980WU x4", "Epson 1980WU", 4], ["Epson 1980WU (4)", "Epson 1980WU", 4], ["Epson 1980WU - 4", "Epson 1980WU", 4],
  ["Epson 1980WU, 4", "Epson 1980WU", 4], ["Epson 1980WU\t4", "Epson 1980WU", 4], ["Epson 1980WU qty 4", "Epson 1980WU", 4], ["Epson 1980WU - Qty: 4", "Epson 1980WU", 4],
  ["Epson 1980WU 4 lamps", "Epson 1980WU", 4], ["4 lamps for Epson 1980WU", "Epson 1980WU", 4], ["• Epson 1980WU", "Epson 1980WU", 1],
  ["Epson Home Cinema 8350", "Epson Home Cinema 8350", 1], ["3M H80", "3M H80", 1], ["Epson PowerLite 420", "Epson PowerLite 420", 1], ["Sony VPL-EX7", "Sony VPL-EX7", 1], ["Optoma HD27", "Optoma HD27", 1],
]) assert.deepEqual(readQty(line), { text, qty }, line);

// ---- a list as people paste it
const asked = (t) => readList(t).map((l) => `${l.asked}=${l.qty}`);
assert.deepEqual(asked("Hi, we need lamps for our schools:\n\n1. Epson 1980WU\n2. BenQ MS524 x 3\n3. NEC M311X\n\nThanks,\nPat"), ["Epson 1980WU=1", "BenQ MS524=3", "NEC M311X=1"]);
assert.deepEqual(asked("Epson 1980WU, BenQ MS524 and Optoma HD27"), ["Epson 1980WU=1", "BenQ MS524=1", "Optoma HD27=1"]);
assert.deepEqual(asked("Epson 1980WU, 1985WU, EX9240"), ["Epson 1980WU=1", "Epson 1985WU=1", "Epson EX9240=1"], "the maker carries along the line");
assert.deepEqual(asked("Epson 1980WU, 4"), ["Epson 1980WU=4"]);
assert.deepEqual(asked("Sanyo projector"), ["Sanyo projector=1"]);
assert.equal(readList(Array(200).fill("Epson 1980WU").join("\n")).length, 60);
assert.deepEqual(readList("hello\nthanks"), []);

// ---- one line -> the right projector
const fits = (t) => { const m = matchLine(t); return m.kind === "lamps" ? m.fits : m.kind === "choose" ? `? ${m.options.length}` : m.kind; };
for (const [t, want] of [["Epson PowerLite 1980WU", "Epson Powerlite 1980WU"], ["epson powerlite-1980wu projector", "Epson Powerlite 1980WU"], ["Optoma HD 27", "Optoma HD27"], ["NEC M311X", "NEC M311X"],
  ["Sony VPLEX7", "Sony VPL-EX7"], ["Room 12 Sony VPL-EX7", "Sony VPL-EX7"], ["Casio XJ-A141", "none"], ["Epson projector", "model"], ["BenQ MS999999", "none"]]) assert.equal(fits(t), want, t);
assert.match(fits("X200"), /^\? [2-9]/, "a number two makers share is asked");
assert.match(fits("BenQ MS52"), /^\? [2-9]/, "part of a model is asked");
assert.equal(matchLine("Hitachi ED-X10").kind === "lamps" && !/ED-?X10/i.test(matchLine("Hitachi ED-X10").fits), false, "a different series is never swapped in");
assert.ok(matchLine("ELPLP78").code && matchLine("V13H010L78").code, "lamp part numbers work too");
// Whatever the "which one?" buttons offer must resolve when it is sent back.
let stuck = 0, offered = 0;
for (const q of ["X200", "BenQ MS52", "Epson 8350", "Epson EB-19", "Hitachi CP-X3", "Dell 12", "Sanyo PLC-XU", "NEC NP4", "Barco iQ R500"]) for (const o of matchLine(q).options || []) { offered++; if (matchLine(o).kind !== "lamps") stuck++; }
assert.ok(offered > 15); assert.equal(stuck, 0);
// The whole catalog, asked back by name.
let direct = 0; for (const m of I.models) if (matchLine(m[2]).kind === "lamps") direct++;
assert.ok(direct / I.models.length > 0.99, `${direct} of ${I.models.length}`);

// ---- which lamp
const p = (id, handle, title, price, ok = true) => ({ id, handle, title, availableForSale: ok, variants: { nodes: [{ id: `gid://shopify/ProductVariant/${id}`, availableForSale: ok, price: { amount: String(price) } }] } });
const oem = p(1, "ex9240-lamp-om", "Epson EX9240 Genuine OEM Replacement Projector Lamp & Housing", 111), orig = p(2, "ex9240-lamp", "Epson EX9240 Replacement Projector Lamp With Original Bulb Inside", 140), comp = p(3, "ex9240-lamp-a", "Epson EX9240 Compatible Replacement Projector Lamp", 60);
assert.deepEqual([oem, orig, comp].map(lampTier), [4, 3, 2]);
assert.equal(bestOf([comp, orig, oem]).id, 1); assert.equal(bestOf([comp, orig, { ...oem, availableForSale: false }]).id, 2, "in stock first"); assert.equal(bestOf([]), null);
assert.equal(titleModel("Barco CLM HD8 (4-Pack) Replacement Projector Lamp with Original Osram Bulb and Housing").rest.join(" "), "clm hd8 pack4");

// ---- the answer
let calls = 0;
const store = (known) => async (_u, init) => {
  calls++;
  const { query, variables } = JSON.parse(init.body);
  if (query.includes("nodes(ids")) return { json: async () => ({ data: { nodes: variables.ids.map((id) => known(id)) } }) };
  return { json: async () => ({ data: { products: { nodes: [p(9, "newco-z9-lamp", "Epson ZZ9100 Replacement Projector Lamp With Original Bulb Inside", 99), p(8, "other", "Epson ZZ91 Replacement Projector Lamp With Original Bulb Inside", 99)] } } }) };
};
const all = store((id) => ({ ...p(id.split("/").pop(), "h" + id.split("/").pop(), "T", 100), id }));
let rows = await answerList("Epson 1980WU x 3\nX200\nEpson ZZ9100\nCasio XJ-A141\nSanyo projector", { fetchImpl: all });
assert.deepEqual(rows.map((r) => r.status), ["ok", "choose", "ok", "none", "model"]);
assert.equal(rows[0].qty, 3); assert.ok(rows[0].variantId > 0);
assert.equal(rows[2].handle, "newco-z9-lamp", "a listing newer than the index is found in the live store");
rows = await answerList("Epson 1980WU", { fetchImpl: store((id) => ({ ...p(id.split("/").pop(), "h", "T", 100, false), id })) });
assert.equal(rows[0].status, "soldout");
rows = await answerList("Epson 1980WU", { fetchImpl: store(() => null) });
assert.equal(rows[0].status, "none", "a listing that is gone is not offered");

// ---- in the chat
assert.equal(await listReply("What lamp fits my Epson 1980WU?", { fetchImpl: all }), null);
assert.equal(await listReply("My Epson 1980WU overheats after 20 minutes, 2 filters?", { fetchImpl: all }), null);
const chat = await listReply("Epson 1980WU x 2\nOptoma HD27\nX200", { fetchImpl: all });
assert.equal(chat.handles.length, 2); assert.match(chat.text, /\(2\): \[.*\$100\.00 each, in stock/); assert.match(chat.text, /which one is it\? /); assert.match(chat.text, /#list=Epson%201980WU%2C%202%0A/);
assert.doesNotMatch(chat.text, /JTX|PLI|jasper/i);

for (let i = 0; i < 15; i++) assert.equal(listRejection("1.1.1.1", 1e12), null);
assert.match(listRejection("1.1.1.1", 1e12), /wait a minute/); assert.equal(listRejection("1.1.1.1", 1e12 + 61_000), null);
console.log(`lamp-list test OK (${direct} of ${I.models.length} projector names resolve, ${calls} fake store calls)`);
