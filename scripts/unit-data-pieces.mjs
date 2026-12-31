// Rewrites a Shop by Model data file (unit-data.json.gz) as the same JSON gzipped in small pieces, so the server
// can read it a few MB at a time instead of unpacking the whole file at once (unit-file.mjs).
// Nothing in the data changes: any gzip tool opens the new file as the very same JSON text.
//   node scripts/unit-data-pieces.mjs <in.json.gz> <out.json.gz> [MB per piece, default 4]
import fs from "node:fs";
import zlib from "node:zlib";
import { gzipPieces } from "../unit-file.mjs";

// Raw JSON bytes -> gzip members of at most `size` bytes each, one after another.
export function* gzipInPieces(chunks, size = 4 * 1048576) {
  for (const chunk of chunks) for (let at = 0; at < chunk.length; at += size) yield zlib.gzipSync(chunk.subarray(at, at + size), { level: 9 });
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g, "/").split("/").pop())) {
  const [from, to, mb] = process.argv.slice(2);
  if (!from || !to || from === to) { console.error("Use: node scripts/unit-data-pieces.mjs <in.json.gz> <out.json.gz> [MB per piece]"); process.exit(1); }
  const out = fs.openSync(to, "w"); let pieces = 0, bytes = 0, raw = 0;
  for (const piece of gzipInPieces((function* () { for (const p of gzipPieces(fs.readFileSync(from))) { raw += p.length; yield p; } })(), Math.max(1, Number(mb) || 4) * 1048576)) { fs.writeSync(out, piece); pieces++; bytes += piece.length; }
  fs.closeSync(out);
  console.log({ pieces, jsonMB: +(raw / 1048576).toFixed(1), gzMB: +(bytes / 1048576).toFixed(2) });
}
