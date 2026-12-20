// manuals.mjs: the finder's own manual library.
//
// Every manual's name, the link a customer opens, and its text live in one database file on
// the finder's own disk, searched with SQLite's built-in full-text search. Finding a manual
// calls no outside service, so it works whichever AI engine answers and whether or not any
// AI account is open. (Until 2026-12-20 the library was an OpenAI vector store.)
//
// A manual is found by the words the customer typed: the brand, the model number, the kind of
// part. A document is shown only if it carries one of those words (documentMatchesQuery), and
// when the customer gave a model number, documents that carry that number come before
// documents that only share the brand.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createHash, randomBytes } from "node:crypto";
import { inflateRawSync } from "node:zlib";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = process.env.FINDER_DATA_DIR || (fs.existsSync("/var/data") ? "/var/data" : __dirname);

// Words that describe the ASK ("send me the spec sheet") rather than the product.
// A doc must match on a product/brand/model token, never on these — otherwise a
// thermostat "spec sheet" answers a request for a Reznor "spec sheet".
const DOC_REQUEST_WORDS = new Set([
  "manual", "manuals", "document", "documents", "documentation", "pdf", "pdfs",
  "datasheet", "datasheets", "data", "sheet", "sheets", "spec", "specs",
  "specification", "specifications", "submittal", "submittals", "instruction",
  "instructions", "install", "installation", "wiring", "diagram", "diagrams",
  "troubleshooting", "guide", "guides", "brochure", "catalog", "cut", "cutsheet",
  "schematic", "schematics", "drawing", "drawings", "literature"
]);
const DOC_STOPWORDS = new Set([
  "the", "for", "and", "you", "your", "have", "has", "had", "get", "got", "can",
  "could", "would", "will", "with", "from", "that", "this", "does", "did", "need",
  "want", "send", "give", "show", "find", "looking", "look", "about", "any",
  "some", "please", "hello", "there", "what", "which", "where", "when", "how",
  "are", "was", "were", "been", "being", "into", "onto", "its", "our", "their",
  "them", "they", "his", "her", "one", "unit", "part", "parts", "number", "model"
]);

// Pull the meaningful product/brand/model tokens out of a customer message —
// long words plus model codes like "UDX-200" (normalized to "udx200"). Used to
// require that a returned document actually references what the customer named.
export function significantQueryTokens(query) {
  const text = String(query || "").toLowerCase();
  const tokens = new Set();
  for (const raw of text.split(/[^a-z0-9]+/)) {
    if (!raw || DOC_STOPWORDS.has(raw) || DOC_REQUEST_WORDS.has(raw)) continue;
    // Keep real words (4+ chars) or anything mixing letters and digits.
    if (raw.length >= 4 || /[a-z]/.test(raw) && /\d/.test(raw)) tokens.add(raw);
  }
  // Also capture separated model numbers ("udx 200" / "udx-200" -> "udx200").
  for (const m of text.matchAll(/[a-z]{2,}[-\s]?\d{2,}[a-z0-9]*|\d{2,}[-\s]?[a-z]{2,}/g)) {
    tokens.add(m[0].replace(/[-\s]+/g, ""));
  }
  return [...tokens];
}

// Generic HVAC/plumbing category words. These describe WHAT a part is, not WHICH
// product — so on their own they must not qualify a different brand's document
// ("air handler" shouldn't pull a Honeywell doc for a Nordyne request). A brand
// or model token, when present, always wins over these.
export const GENERIC_TERMS = new Set([
  "motor", "blower", "fan", "pump", "valve", "handler", "furnace", "boiler",
  "heater", "water", "air", "coil", "filter", "thermostat", "aquastat", "relay",
  "transformer", "capacitor", "igniter", "ignitor", "sensor", "control",
  "controls", "board", "kit", "gas", "oil", "heat", "cool", "cooling", "heating",
  "burner", "nozzle", "gasket", "bearing", "belt", "pulley", "damper", "actuator",
  "zone", "switch", "limit", "pressure", "flame", "spark", "electrode", "element",
  "anode", "thermocouple", "thermopile", "condenser", "evaporator", "compressor",
  "refrigerant", "duct", "ductwork", "vent", "flue", "draft", "inducer", "exhaust",
  "intake", "wheel", "housing", "mount", "bracket", "panel", "cover", "door",
  "plumbing", "radiator", "baseboard", "register", "grille", "diffuser", "handling"
]);

// Does this document actually reference the product the customer named? Checked
// against the filename (brand-coded, e.g. REZNORINST / HNYWLLINST) and the passage
// that matched. When the customer named a brand/model (a non-generic token), require a
// match on THAT — a generic category word alone won't pass a cross-brand doc. If
// only generic terms were given (no brand), fall back to matching any of them.
export function documentMatchesQuery(doc, tokens) {
  if (!tokens.length) return true;
  const hay = `${doc.filename || ""} ${doc.text || doc.snippet || ""}`.toLowerCase();
  const squished = hay.replace(/[^a-z0-9]+/g, "");
  const has = (t) => hay.includes(t) || squished.includes(t);
  const strong = tokens.filter((t) => !GENERIC_TERMS.has(t));
  return (strong.length ? strong : tokens).some(has);
}

// ---------- what the search looks for ----------

const quoted = (word) => `"${word}"`;

// The ways one of the customer's words can be written in a manual. A model code is matched
// from its start ("s8610u" finds S8610U3009), and one typed as a single run ("udap75") is
// also looked for the way manuals print it, with a dash or a space ("UDAP-75"). A bare number
// is matched whole: "9917" must not find 99170.
function termForms(token) {
  const hasDigit = /\d/.test(token);
  const hasLetter = /[a-z]/.test(token);
  const fromItsStart = hasDigit ? hasLetter : token.length >= 5;
  const forms = [fromItsStart ? `${quoted(token)}*` : quoted(token)];
  const parts = token.match(/[a-z]+|\d+/g) || [];
  if (hasDigit && hasLetter && parts.length === 2) forms.push(quoted(parts.join(" ")));
  return forms;
}

const anyOf = (tokens) => [...new Set(tokens.flatMap(termForms))].join(" OR ");

// The search, as SQLite full-text queries, most exact first. Each is tried in turn and the
// first that finds anything is the answer:
//   1. the model code the customer gave ("UDAP-75", "S8610U")
//   2. a bare number they gave, in a passage that also names their brand ("Honeywell 8610");
//      the number alone when they named no brand ("70-102011-10")
//   3. their brand and product words together ("Taco" and "circulator" in one passage)
//   4. any of their brand or product words
// The rest of their words ("installation", "wiring") never decide WHETHER a document
// matches, only which matching passage ranks first.
//
// Each step says what its matches prove: exact true = the manual carries the model or number
// the customer gave; exact false = they gave one and this manual does not carry it (it only
// shares the brand); exact null = they gave no model, so there is nothing to carry.
export function searchPlan(query) {
  const tokens = significantQueryTokens(query);
  const strong = tokens.filter((t) => !GENERIC_TERMS.has(t));
  const required = strong.length ? strong : tokens;
  if (!required.length) return [];

  const codes = required.filter((t) => /\d/.test(t) && /[a-z]/.test(t));
  // "QT-9917" arrives as "qt9917" and also as its piece "9917". The piece is not a number
  // the customer gave by itself, so it is not searched for by itself.
  const numbers = required.filter((t) => /^\d+$/.test(t) && !codes.some((code) => code.includes(t)));
  const names = required.filter((t) => !/\d/.test(t));

  const words = String(query || "").toLowerCase().split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 3 && !DOC_STOPWORDS.has(w));
  const ranked = (must, used) => {
    const also = [...new Set(words.filter((w) => !used.includes(w)).map(quoted))];
    return also.length ? `(${must}) AND (${must} OR ${also.join(" OR ")})` : `(${must})`;
  };

  const plan = [];
  if (codes.length) plan.push({ expression: ranked(anyOf(codes), codes), exact: true });
  if (numbers.length) {
    plan.push({
      expression: names.length
        ? ranked(`(${anyOf(numbers)}) AND (${anyOf(names)})`, [...numbers, ...names])
        : ranked(anyOf(numbers), numbers),
      exact: true
    });
  }
  const exact = codes.length || numbers.length ? false : null;
  if (names.length > 1) {
    plan.push({ expression: ranked(names.map((name) => `(${termForms(name).join(" OR ")})`).join(" AND "), names), exact });
  }
  if (names.length) plan.push({ expression: ranked(anyOf(names), names), exact });
  return plan;
}

// ---------- the text of a manual, cut into passages ----------

const PASSAGE_CHARS = 1600;

export function splitPassages(text) {
  const clean = String(text || "")
    .replace(/\r/g, "")
    .replace(/[ \t\f\v]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  if (!clean) return [];
  const passages = [];
  let current = "";
  const push = () => { if (current.trim()) passages.push(current.trim()); current = ""; };
  for (const block of clean.split(/\n/)) {
    let rest = block;
    while (rest.length > PASSAGE_CHARS) {
      // A paragraph longer than a passage is cut at a space, never inside a word or number.
      let cut = rest.lastIndexOf(" ", PASSAGE_CHARS);
      if (cut < PASSAGE_CHARS / 2) cut = PASSAGE_CHARS;
      if (current) push();
      passages.push(rest.slice(0, cut).trim());
      rest = rest.slice(cut);
    }
    if (current.length + rest.length + 1 > PASSAGE_CHARS) push();
    current += (current ? "\n" : "") + rest;
  }
  push();
  return passages;
}

// What the search reads as a manual's name: the file name, the same name with letters and
// digits pulled apart (so "REZNORINST00071" is found by "reznor"), and the top of the manual,
// which is where a manual says which models it is for. A match here counts for more.
const HEAD_CHARS = 300;
function searchableName(filename, text) {
  const base = String(filename || "").replace(/\.[a-z0-9]{2,5}$/i, "");
  const apart = base.replace(/([a-z])(\d)/gi, "$1 $2").replace(/(\d)([a-z])/gi, "$1 $2");
  const head = String(text || "").replace(/\s+/g, " ").trim().slice(0, HEAD_CHARS);
  return [base, apart === base ? "" : apart, head].filter(Boolean).join(" ");
}

// Two files with the same words are the same manual (the library holds many twice, as
// NAME.pdf and NAME_2.pdf). Only one of them is shown.
function sameManualKey(filename, text) {
  const words = String(text || "").replace(/\s+/g, " ").trim();
  return createHash("sha1").update(words || `name:${filename}`).digest("hex");
}

// The trade's file names say what kind of document it is: ...INST00071 is an installation
// sheet, anything else is a catalog or specification page. When the customer asks for one
// kind, that kind comes first.
const ASKS_FOR_INSTRUCTIONS = /\b(install\w*|instructions?|manuals?|wiring|diagrams?|schematics?|troubleshoot\w*)\b/i;
const ASKS_FOR_SPECS = /\b(spec\w*|data ?sheets?|submittals?|brochures?|catalogs?|cut ?sheets?|literature)\b/i;
const IS_INSTRUCTIONS = /INST\d/i;
function kindBoost(query, filename) {
  const instructions = IS_INSTRUCTIONS.test(filename);
  if (ASKS_FOR_INSTRUCTIONS.test(query)) return instructions ? 1.3 : 1;
  if (ASKS_FOR_SPECS.test(query)) return instructions ? 1 : 1.15;
  return 1;
}

// ---------- reading an uploaded file ----------

const TEXT_TYPES = new Set([".txt", ".md", ".markdown", ".csv", ".text"]);

function extensionOf(filename) {
  return (String(filename || "").match(/\.[a-z0-9]{1,8}$/i) || [""])[0].toLowerCase();
}

// A .docx is a zip; the words are in word/document.xml. Read just that one entry.
function docxText(bytes) {
  const eocd = bytes.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  if (eocd < 0) throw new Error("That Word file could not be opened.");
  const entries = bytes.readUInt16LE(eocd + 10);
  let at = bytes.readUInt32LE(eocd + 16);
  for (let i = 0; i < entries; i += 1) {
    if (bytes.readUInt32LE(at) !== 0x02014b50) break;
    const method = bytes.readUInt16LE(at + 10);
    const packed = bytes.readUInt32LE(at + 20);
    const nameLength = bytes.readUInt16LE(at + 28);
    const extraLength = bytes.readUInt16LE(at + 30);
    const commentLength = bytes.readUInt16LE(at + 32);
    const local = bytes.readUInt32LE(at + 42);
    const name = bytes.toString("utf8", at + 46, at + 46 + nameLength);
    if (name === "word/document.xml") {
      const dataAt = local + 30 + bytes.readUInt16LE(local + 26) + bytes.readUInt16LE(local + 28);
      const raw = bytes.subarray(dataAt, dataAt + packed);
      const xml = (method === 0 ? raw : inflateRawSync(raw)).toString("utf8");
      return xml
        .replace(/<\/w:p>/g, "\n")
        .replace(/<w:tab\/>/g, " ")
        .replace(/<[^>]+>/g, "")
        .replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'");
    }
    at += 46 + nameLength + extraLength + commentLength;
  }
  throw new Error("That Word file has no text in it.");
}

async function pdfText(bytes) {
  const { extractText, getDocumentProxy } = await import("unpdf");
  const pdf = await getDocumentProxy(new Uint8Array(bytes));
  const { text } = await extractText(pdf, { mergePages: true });
  return Array.isArray(text) ? text.join("\n") : String(text || "");
}

// The words in an uploaded file. Throws, in plain words, when there are none to search.
export async function readUploadText(filename, bytes) {
  const ext = extensionOf(filename);
  let text;
  if (TEXT_TYPES.has(ext)) text = bytes.toString("utf8");
  else if (ext === ".pdf") text = await pdfText(bytes);
  else if (ext === ".docx") text = docxText(bytes);
  else throw new Error("That file type can't be searched. Use a PDF, a Word file (.docx), .txt or .md.");
  if (String(text || "").replace(/\s+/g, "").length < 20) {
    throw new Error("No words could be read from that file. A scanned PDF has pictures of pages, not text.");
  }
  return text;
}

const FILE_TYPES = {
  ".pdf": "application/pdf",
  ".txt": "text/plain; charset=utf-8",
  ".text": "text/plain; charset=utf-8",
  ".md": "text/plain; charset=utf-8",
  ".markdown": "text/plain; charset=utf-8",
  ".csv": "text/plain; charset=utf-8",
  ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
};

// ---------- the library ----------

// Where an uploaded file without a link of its own is opened from: the finder serves it.
export const MANUAL_FILE_PATH = "/manual-file";

let opened = null;

// Opens (and on first use creates) the library. Returns null when this Node has no built-in
// SQLite: the finder still answers, it just has no manuals to attach.
export async function openManuals(directory = DATA_DIR) {
  if (opened && opened.directory === directory) return opened.library;
  let DatabaseSync;
  try {
    ({ DatabaseSync } = await import("node:sqlite"));
  } catch (error) {
    console.error(`manual library unavailable: ${error.message}`);
    opened = { directory, library: null };
    return null;
  }
  fs.mkdirSync(directory, { recursive: true });
  const dbPath = path.join(directory, "manuals.db");
  const filesDir = path.join(directory, "manual-files");
  const db = new DatabaseSync(dbPath);
  db.exec(`
    pragma journal_mode = wal;
    pragma synchronous = normal;
    create table if not exists docs (
      id text primary key,
      filename text not null,
      url text not null default '',
      stored text not null default '',
      bytes integer not null default 0,
      chars integer not null default 0,
      same_as text not null default '',
      first_row integer not null default 0,
      last_row integer not null default 0,
      added_at integer not null default 0
    );
    create virtual table if not exists passages using fts5(
      doc unindexed, name, body,
      tokenize = "unicode61 remove_diacritics 2"
    );
  `);

  const statements = {
    insertDoc: db.prepare("insert into docs (id, filename, url, stored, bytes, chars, same_as, first_row, last_row, added_at) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"),
    insertPassage: db.prepare("insert into passages (doc, name, body) values (?, ?, ?)"),
    getDoc: db.prepare("select * from docs where id = ?"),
    deleteDoc: db.prepare("delete from docs where id = ?"),
    deletePassages: db.prepare("delete from passages where rowid between ? and ?"),
    count: db.prepare("select count(*) as n, coalesce(sum(bytes), 0) as bytes from docs"),
    list: db.prepare("select id, filename, url, stored, bytes from docs order by filename collate nocase"),
    // bm25 weights follow the columns: doc (not searched), name, body. A match in the name
    // counts for more than one in the text.
    find: db.prepare("select doc, rowid as row, bm25(passages, 0.0, 4.0, 1.0) as rank from passages where passages match ? order by rank limit ?"),
    passage: db.prepare("select body from passages where rowid = ?")
  };

  function removeUnlocked(id) {
    const doc = statements.getDoc.get(id);
    if (!doc) return null;
    if (doc.last_row >= doc.first_row && doc.first_row > 0) statements.deletePassages.run(doc.first_row, doc.last_row);
    statements.deleteDoc.run(id);
    return doc;
  }

  function addUnlocked(entry) {
    const id = String(entry.id || `man-${randomBytes(8).toString("hex")}`);
    const filename = String(entry.filename || "").trim() || id;
    const text = String(entry.text || "");
    removeUnlocked(id);
    const name = searchableName(filename, text);
    let first = 0;
    let last = 0;
    // A manual with no readable text is still found by its name.
    const passages = splitPassages(text);
    if (!passages.length) passages.push("");
    passages.forEach((body, index) => {
      const result = statements.insertPassage.run(id, index === 0 ? name : "", body);
      last = Number(result.lastInsertRowid);
      if (!first) first = last;
    });
    statements.insertDoc.run(
      id, filename, String(entry.url || "").trim(), String(entry.stored || ""),
      Number(entry.bytes) || 0, text.length, sameManualKey(filename, text), first, last, Number(entry.addedAt) || Date.now()
    );
    return id;
  }

  function inTransaction(work) {
    db.exec("begin immediate");
    try {
      const result = work();
      db.exec("commit");
      return result;
    } catch (error) {
      db.exec("rollback");
      throw error;
    }
  }

  const linkFor = (doc) => doc.url || (doc.stored ? `${MANUAL_FILE_PATH}/${doc.id}/${encodeURIComponent(doc.filename)}` : "");

  const library = {
    path: dbPath,

    count() {
      return Number(statements.count.get().n);
    },

    // One manual: { id?, filename, url?, bytes?, text }. An id that is already there is replaced.
    add(entry) {
      return inTransaction(() => addUnlocked(entry));
    },

    // Many at once (the copy from the old library, or any later bulk load).
    addMany(entries) {
      const ids = inTransaction(() => entries.map(addUnlocked));
      db.exec("pragma wal_checkpoint(truncate)");
      return ids;
    },

    // An uploaded file with no link of its own: keep the file so the finder can serve it.
    addUpload({ filename, url, bytes, text }) {
      const id = `man-${randomBytes(8).toString("hex")}`;
      let stored = "";
      if (!String(url || "").trim()) {
        fs.mkdirSync(filesDir, { recursive: true });
        stored = `${id}${extensionOf(filename)}`;
        fs.writeFileSync(path.join(filesDir, stored), bytes);
      }
      return library.add({ id, filename, url, stored, bytes: bytes.length, text });
    },

    remove(id) {
      const doc = inTransaction(() => removeUnlocked(String(id)));
      if (doc?.stored) fs.rmSync(path.join(filesDir, doc.stored), { force: true });
      return Boolean(doc);
    },

    list() {
      const files = statements.list.all().map((doc) => ({
        id: doc.id, filename: doc.filename, bytes: Number(doc.bytes), url: linkFor(doc), status: "ready"
      }));
      return { files, totalBytes: Number(statements.count.get().bytes), hasMore: false };
    },

    // The stored file behind a finder-served link, or null.
    storedFile(id) {
      const doc = statements.getDoc.get(String(id));
      if (!doc?.stored) return null;
      const file = path.join(filesDir, doc.stored);
      if (!fs.existsSync(file)) return null;
      return { file, filename: doc.filename, type: FILE_TYPES[extensionOf(doc.stored)] || "application/octet-stream" };
    },

    // The manuals that match what the customer typed, best first. Same shape the finder has
    // always used for a document: { fileId, filename, url, score, snippet, text }, plus exact
    // (see searchPlan): false means "the closest we have", not the customer's own manual.
    search(query, limit = 8) {
      for (const { expression, exact } of searchPlan(query)) {
        let rows;
        try {
          rows = statements.find.all(expression, 400);
        } catch (error) {
          console.error(`manual search failed: ${error.message}`);
          return [];
        }
        // A manual's score is its best passage plus a share of its next two, so a manual
        // that is about the model beats one that mentions it once.
        const byDoc = new Map();
        for (const row of rows) {
          const entry = byDoc.get(row.doc) || { doc: row.doc, row: row.row, scores: [] };
          entry.scores.push(-Number(row.rank));
          byDoc.set(row.doc, entry);
        }
        const ranked = [];
        for (const entry of byDoc.values()) {
          const doc = statements.getDoc.get(entry.doc);
          if (!doc) continue;
          const [first = 0, second = 0, third = 0] = entry.scores;
          ranked.push({ doc, row: entry.row, score: (first + second / 2 + third / 4) * kindBoost(query, doc.filename) });
        }
        ranked.sort((a, b) => b.score - a.score || a.doc.filename.length - b.doc.filename.length || a.doc.filename.localeCompare(b.doc.filename));
        const shownOnce = new Set();
        const found = [];
        for (const { doc, row, score } of ranked) {
          // A manual with no link gives the customer nothing to open, so it is never shown.
          // (It still appears in /admin, marked "(no link)", so a link can be added.)
          if (!linkFor(doc)) continue;
          if (shownOnce.has(doc.same_as)) continue;
          shownOnce.add(doc.same_as);
          const body = String(statements.passage.get(row)?.body || "");
          found.push({
            fileId: doc.id,
            filename: doc.filename,
            url: linkFor(doc),
            score,
            exact,
            snippet: body.slice(0, 280).trim(),
            text: body
          });
          if (found.length >= limit) break;
        }
        if (found.length) return found;
      }
      return [];
    },

    stats() {
      const size = fs.existsSync(dbPath) ? fs.statSync(dbPath).size : 0;
      return { documents: library.count(), databaseBytes: size };
    },

    close() {
      db.close();
      if (opened?.library === library) opened = null;
    }
  };

  opened = { directory, library };
  return library;
}
