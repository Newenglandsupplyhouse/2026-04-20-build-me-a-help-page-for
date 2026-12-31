// Reads the Shop by Model data file (unit-data.json.gz) a piece at a time (2026-12-31).
// The file is one JSON object, gzipped. Opened whole, a file with two million units needs far more memory than the
// server has, so it is never opened whole: the gzip is unpacked a few MB at a time, each unit, list and product is
// read on its own, and the units go straight into the packed columns (unitPacker in unit-parts.mjs).
// The gzip can be written in pieces (one gzip member after another, see scripts/unit-data-pieces.mjs). Any gzip
// tool still opens such a file as the same JSON. A file written as one piece still loads; it just needs room for
// its whole text while it is read.
import fs from "node:fs";
import zlib from "node:zlib";
import { unitPacker } from "./unit-parts.mjs";

const NOT_UNITS = "That is not a unit data file.";
const ROWS = new Set(["models", "lists", "products"]);

// One gzip member that starts at `at`: its unpacked bytes and where the next member starts. Throws when it is not whole or not right.
function member(gz, at) {
  if (at + 10 > gz.length) throw new Error("unexpected end of file");
  if (gz[at] !== 0x1f || gz[at + 1] !== 0x8b || gz[at + 2] !== 8) throw new Error("incorrect header check");
  const flags = gz[at + 3]; let p = at + 10;
  if (flags & 4) { if (p + 2 > gz.length) throw new Error("unexpected end of file"); p += 2 + gz.readUInt16LE(p); }
  if (flags & 8) p = gz.indexOf(0, p) + 1 || gz.length + 1;
  if (flags & 16) p = gz.indexOf(0, p) + 1 || gz.length + 1;
  if (flags & 2) p += 2;
  if (p > gz.length) throw new Error("unexpected end of file");
  const { buffer, engine } = zlib.inflateRawSync(gz.subarray(p), { info: true });
  p += engine.bytesWritten;
  if (!(p + 8 <= gz.length)) throw new Error("unexpected end of file");
  if (zlib.crc32(buffer) !== gz.readUInt32LE(p) || buffer.length % 4294967296 !== gz.readUInt32LE(p + 4)) throw new Error("incorrect data check");
  return { piece: buffer, next: p + 8 };
}

// The unpacked bytes of a gzip file, one gzip member at a time. gz: the file's bytes, or the path of a file on disk.
// From a path only a window of the file is in memory at a time, so a file written in pieces is never held whole.
const WINDOW = 8 * 1048576;
export function* gzipPieces(gz) {
  const fd = typeof gz === "string" ? fs.openSync(gz, "r") : null;
  try {
    const size = fd === null ? gz.length : fs.fstatSync(fd).size;
    // the file's bytes from `from`: a window of them, or all the rest
    const read = (from, len) => { const b = Buffer.allocUnsafe(Math.min(len, size - from)); let got = 0; while (got < b.length) { const n = fs.readSync(fd, b, got, b.length - got, from + got); if (!n) break; got += n; } return b.subarray(0, got); };
    const whole = () => zlib.gunzipSync(fd === null ? gz : read(0, size));
    let buf = fd === null ? gz : read(0, WINDOW), start = 0, at = 0, pieces = 0;   // buf holds the file from `start`; `at` is a place in the file
    for (;;) {
      // slide the window so it starts at the next member
      if (fd !== null && at > start && start + buf.length < size) { const tail = buf.subarray(at - start); buf = Buffer.concat([tail, read(start + buf.length, WINDOW - tail.length)]); start = at; }
      // zeros after the last member are padding
      if (at >= size || (pieces && buf[at - start] === 0)) break;
      let got = null;
      try { got = member(buf, at - start); } catch (error) {
        // The member may just run past the window: take the rest of the file and try once more.
        if (fd !== null && start + buf.length < size) { buf = read(at, size); start = at; try { got = member(buf, 0); } catch { got = null; } }
        // First piece: let zlib open the file its own way, so a bad file gets zlib's own error. Later: the file is damaged.
        if (!got) { if (pieces) throw error; buf = null; yield whole(); return; }
      }
      at = start + got.next; pieces++;
      yield got.piece;
    }
    if (!pieces) yield whole();
  } finally { if (fd !== null) fs.closeSync(fd); }
}

// Walks JSON text that arrives in pieces. on.row(key, value) for each entry of the three big arrays,
// on.value(key, value) for everything else at the top. Nothing bigger than one entry (or one small value) is held as text.
function readJson(pieces, on) {
  let buf = Buffer.alloc(0), pos = 0, mark = -1;
  const bad = (what) => new SyntaxError(what || "Unexpected token in JSON");
  // More text. What is being read right now (from mark) is kept; everything before it is let go.
  const more = () => {
    const step = pieces.next(); if (step.done) return false;
    if (mark >= 0) { buf = Buffer.concat([buf.subarray(mark), step.value]); pos -= mark; mark = 0; } else { buf = step.value; pos = 0; }
    return true;
  };
  // The next character that is not white space, or -1 at the end.
  const peek = () => { for (;;) { while (pos < buf.length) { const c = buf[pos]; if (c !== 32 && c !== 10 && c !== 13 && c !== 9) return c; pos++; } if (!more()) return -1; } };
  // One whole value, starting at pos: returns its text.
  const take = () => {
    mark = pos; let depth = 0, inString = false, escaped = false, i = pos, started = false;
    for (;;) {
      for (; i < buf.length; i++) {
        const c = buf[i];
        if (inString) { if (escaped) escaped = false; else if (c === 92) escaped = true; else if (c === 34) { inString = false; if (!depth) { i++; return finish(i); } } continue; }
        if (c === 34) { inString = true; started = true; }
        else if (c === 123 || c === 91) { depth++; started = true; }
        else if (c === 125 || c === 93) { if (!depth) return finish(i); if (!--depth) { i++; return finish(i); } }
        else if (!depth && (c === 44 || c === 32 || c === 10 || c === 13 || c === 9)) return finish(i);
        else started = true;
      }
      pos = i; if (!more()) { if (depth || inString || !started) throw bad("Unexpected end of JSON input"); return finish(buf.length); } i = pos;
    }
  };
  const finish = (end) => { const text = buf.toString("utf8", mark, end); pos = end; mark = -1; return text; };
  const value = () => JSON.parse(take());

  if (peek() !== 123) { on.top(value()); if (peek() !== -1) throw bad(); return; }
  pos++;
  if (peek() === 125) pos++;
  else for (;;) {
    if (peek() !== 34) throw bad();
    const key = value();
    if (peek() !== 58) throw bad(); pos++;
    if (ROWS.has(key) && peek() === 91) {
      pos++; on.rows(key);
      if (peek() === 93) pos++;
      else for (;;) { peek(); on.row(key, value()); const c = peek(); pos++; if (c === 93) break; if (c !== 44) throw bad(); }
    } else { peek(); on.value(key, value()); }
    const c = peek(); pos++; if (c === 125) break; if (c !== 44) throw bad();
  }
  if (peek() !== -1) throw bad();
}

// The gzipped file (its bytes, or its path on disk) -> the packed unit lists (see unitPacker).
// Throws when it is not a unit data file or is nearly empty.
export function readUnitFile(gz) {
  const pack = unitPacker(), top = {};
  const seen = { models: 0, lists: 0, products: 0 }, isRows = { models: false, lists: false, products: false };
  const pieces = gzipPieces(gz);
  try { readJson(pieces, {
    top: () => { throw new Error(NOT_UNITS); },
    rows: (key) => { if (isRows[key]) throw new Error(NOT_UNITS); isRows[key] = true; },
    row: (key, v) => { seen[key]++; if (key === "models") pack.model(v); else if (key === "lists") pack.list(v); else pack.product(v); },
    value: (key, v) => { if (ROWS.has(key)) throw new Error(NOT_UNITS); top[key] = v; }
  }); } finally { pieces.return(); }
  if (!isRows.models || !isRows.lists || !isRows.products || !top.brands) throw new Error(NOT_UNITS);
  if (seen.models < 100 || seen.products < 100) throw new Error("That unit data file is nearly empty, so it was not loaded.");
  for (const k of ["brands", "also", "notes", "made", "brandList"]) pack.set(k, top[k]);
  return pack.done();
}
