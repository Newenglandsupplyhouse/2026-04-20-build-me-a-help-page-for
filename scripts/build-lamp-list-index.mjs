// Builds lamp-list-index.json.gz for lamp-list.mjs from an export of our own lamp listings.
//   node scripts/build-lamp-list-index.mjs <export.jsonl>
// The export is one product per line: id, handle, title, productType, mpn{value}, fitment{value}
// (analytics-connector/lampindex-export.mjs makes it; it only reads the store).
import fs from "node:fs";
import zlib from "node:zlib";
import { buildIndex, words } from "../lamp-list.mjs";

const src = process.argv[2];
const rows = fs.readFileSync(src, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l))
  .filter((p) => /Projector Lamp|Original Bulb Only|Compatible Bulb Only/i.test(p.productType) && !/\bTV\b/.test(p.productType));
const fits = (p) => { try { return JSON.parse(p.fitment?.value || "[]").filter((f) => f?.model); } catch { return []; } };
// Makers: the first word of titles and the brand on fitment lines, when it is a name and not a part number.
const seen = new Map();
const note = (b) => { const w = words(b).join(" "); if (w && !/\d{2}/.test(w) && w.length > 1 && w.split(" ").length <= 2) seen.set(w, (seen.get(w) || 0) + 1); };
for (const p of rows) { note(p.title.split(/\s+/)[0]); for (const f of fits(p)) note(f.brand); }
const NOT_MAKERS = new Set(["high", "generic", "av", "ta", "medium", "matrix", "clm", "digital", "projection", "view", "dream", "plus"]);
const makers = [...seen].filter(([w, n]) => n >= 2 && !NOT_MAKERS.has(w)).map(([w]) => w).concat(["digital projection", "dream vision", "projection design", "hewlett packard", "plus"]);
const index = buildIndex(rows.map((p) => ({ id: Number(p.id.split("/").pop()), handle: p.handle, title: p.title, mpn: p.mpn?.value, fits: fits(p) })), [...new Set(makers)]);
const gz = zlib.gzipSync(JSON.stringify(index), { level: 9 });
fs.writeFileSync(new URL("../lamp-list-index.json.gz", import.meta.url), gz);
console.log(`${index.products.length} lamps, ${index.models.length} projector names, ${Object.keys(index.codes).length} lamp codes, ${index.makers.length} makers, ${(gz.length / 1e6).toFixed(2)} MB`);
