// cross-reference.mjs: the finder's checked cross-reference list (Jason, 2026-12-21: "Yes, build
// the cross-reference list").
//
// Customers often ask for a number we don't file the part under: the maker's old number, the
// number the company that built the part printed on it, a catalog number. The finder can work
// out what replaces it (catalog-search.mjs), but it has to find that out again on every ask, by
// web lookups, and it doesn't land on the same answer every time. On the answer-key test the same
// question passed on one run and missed on the next with nothing changed (ten runs compared,
// 2026-12-20), and more thinking effort didn't change that.
//
// This list is the memory. An entry says: this number, this listing of ours, how the two relate,
// and how that was proven. The customer's message is checked against the list before the model is
// asked. A number on the list arrives with its listing already read and marked as a verified
// match, so it gets the same right answer every time and needs no lookups.
//
// Entries are added in /admin (Knowledge base, Cross-reference list) or in bulk through
// /admin/api/xref/import. An entry is accepted only for a listing that is live on the store, and
// the listing is read live again at answer time: one that has gone is skipped, and the finder
// looks the number up the way it did before.
//
// Off switch: FINDER_XREF=off on Render.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = process.env.FINDER_DATA_DIR || (fs.existsSync("/var/data") ? "/var/data" : __dirname);
const FILE_NAME = "cross-references.json";

export const crossReferenceOn = (env = process.env) =>
  String(env.FINDER_XREF || "").trim().toLowerCase() !== "off";

// How the customer's number relates to our listing, and the sentence that says so.
export const RELATIONS = {
  replaced: { label: "was replaced by", say: (number, ours) => `The ${number} was replaced by the ${ours}, which we carry.` },
  same: { label: "is the same part as", say: (number, ours) => `The ${number} is the same part as the ${ours}, which we carry.` },
  fits: { label: "takes", say: (number, ours) => `The ${number} takes the ${ours}, which we carry.` },
  // A number from another maker (or an old one) that the maker of our part names in its own
  // published cross-reference as one its part can take the place of. Not "was replaced by":
  // the old part's maker did not say so.
  suggested: { label: "has this maker-suggested replacement:", say: (number, ours) => `The ${ours} is listed by its maker as a suggested replacement for the ${number}, and we carry it.` }
};

// Numbers per message, and listings read for them, so one long pasted list can't slow a reply.
export const MAX_MATCHES = 3;
// A number typed in pieces ("a2va 7116", "S1 024 36052 016") is read across this many words.
const MAX_PIECES = 4;

const squish = (value) => String(value || "").toLowerCase().replace(/[^a-z0-9]/g, "");
const pieces = (value) => String(value || "").toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
const oneLine = (value, max) => String(value || "").replace(/\s+/g, " ").trim().slice(0, max);
// What separates one typed thing from the next. Dashes, dots and underscores stay inside a number.
const BETWEEN = /[\s,;:()[\]{}"'“”‘’|=+/\\]+/;

// A short number made only of digits ("120-13", "5780") is also a ZIP code, a price or a BTU
// figure. It matches only when the customer wrote it in the same pieces ("120-13" or "120 13",
// never "12013"), and a single run of digits that short needs words beside it (needs).
const isShortDigits = (key) => /^\d+$/.test(key) && key.length < 6;

// A handle, or a product page address that ends in one.
export function handleOf(value) {
  const handle = String(value || "").trim().toLowerCase().replace(/[?#].*$/, "").replace(/\/+$/, "").split("/").pop() || "";
  return /^[a-z0-9][a-z0-9_-]{0,254}$/.test(handle) ? handle : "";
}

// One entry, checked and tidied. Throws with a plain reason when it can't go on the list.
export function validateEntry(raw = {}) {
  const number = oneLine(raw.number, 60);
  const key = squish(number);
  if (key.length < 4 || !/\d/.test(key)) throw new Error("The number needs at least 4 letters or digits, one of them a digit.");
  const handle = handleOf(raw.handle || raw.url);
  if (!handle) throw new Error("Give our listing: its handle, or the address of its product page.");
  const relation = String(raw.relation || "replaced").trim().toLowerCase();
  if (!RELATIONS[relation]) throw new Error(`The relation must be one of: ${Object.keys(RELATIONS).join(", ")}.`);
  const needs = [...new Set((Array.isArray(raw.needs) ? raw.needs : String(raw.needs || "").split(","))
    .map((word) => oneLine(word, 30).toLowerCase()).filter((word) => word.length >= 2))].slice(0, 8);
  const segs = pieces(number);
  if (isShortDigits(key) && segs.length < 2 && !needs.length) {
    throw new Error("A short number made only of digits needs words that must be in the message too (for example the brand), so it isn't read from a ZIP code or a price.");
  }
  const proof = oneLine(raw.proof, 600);
  if (proof.length < 10) throw new Error("Say how this match was checked (the page or parts list that says so).");
  return {
    // The same number and listing always get the same id, so adding a pair again replaces it.
    id: `x${createHash("sha1").update(`${key}|${handle}`).digest("hex").slice(0, 12)}`,
    number,
    what: oneLine(raw.what, 120),
    handle,
    relation,
    ours: oneLine(raw.ours, 60),
    needs,
    proof,
    addedAt: Number(raw.addedAt) || Date.now()
  };
}

// key -> entries, with what the matcher needs worked out once.
function indexOf(entries) {
  const index = new Map();
  for (const entry of entries) {
    const key = squish(entry.number);
    const row = { entry, segs: pieces(entry.number), strict: isShortDigits(key) };
    if (index.has(key)) index.get(key).push(row);
    else index.set(key, [row]);
  }
  return index;
}

const sameList = (a, b) => a.length === b.length && a.every((value, i) => value === b[i]);

// The entries whose number the text names. A number counts when the customer typed exactly
// it: "103614-08", "10361408" and "103614 08" are one number; "103614-0801" is another.
// Returns [{ entry, asked }], asked being the number as the customer wrote it.
export function findCrossReferences(text, entries, limit = MAX_MATCHES) {
  const source = String(text || "");
  const index = entries instanceof Map ? entries : indexOf(entries || []);
  if (!source.trim() || !index.size) return [];
  const lower = source.toLowerCase();
  const typed = source.split(BETWEEN).map((raw) => ({ raw, segs: pieces(raw) })).filter((chunk) => chunk.segs.length);
  const found = [];
  const seen = new Set();
  for (let start = 0; start < typed.length; start += 1) {
    let segs = [];
    for (let end = start; end < Math.min(typed.length, start + MAX_PIECES); end += 1) {
      segs = segs.concat(typed[end].segs);
      for (const row of index.get(segs.join("")) || []) {
        if (seen.has(row.entry.id)) continue;
        if (row.strict && !sameList(segs, row.segs)) continue;
        if (row.entry.needs.length && !row.entry.needs.some((word) => lower.includes(word))) continue;
        seen.add(row.entry.id);
        const asked = typed.slice(start, end + 1).map((chunk) => chunk.raw).join(" ").replace(/^[^a-z0-9]+|[^a-z0-9]+$/gi, "");
        found.push({ entry: row.entry, asked });
      }
    }
  }
  return found.slice(0, limit);
}

// What the model is told. matches: [{ entry, asked, listing }], listing.text being the listing
// as read_listing gives it. The heading is the one the rule books and the finder's method
// already treat as the answer ("VERIFIED FITMENT").
export function crossReferenceNote(matches) {
  if (!matches?.length) return "";
  const lines = [
    "VERIFIED FITMENT MATCHES (our own checked cross-reference list)",
    "Each entry is a number the customer gave and the listing of ours that is the part for it. Every entry was checked before it went on the list.",
    ""
  ];
  let example = "";
  matches.forEach(({ entry, listing }, i) => {
    const relation = RELATIONS[entry.relation] || RELATIONS.replaced;
    const ours = entry.ours || "the part in the listing below";
    lines.push(`${i + 1}. ${entry.number}${entry.what ? ` (${entry.what})` : ""} ${relation.label} ${ours}. Our listing:`);
    lines.push(listing.text);
    if (entry.ours) {
      const say = relation.say(entry.number, entry.ours);
      lines.push(`Say it like this: "${say}"`);
      example ||= say;
    }
    lines.push("");
  });
  lines.push(
    "How to use these:",
    "- An entry is the answer for its number. Trust it over the search results and over what you know. A note that says no listing names that number, that it may be a unit's model number, or to say we do not list it, was written before this list was read: for that number it no longer holds, and you need no lookups for it.",
    `- Offer the listing as the customer's part. Say in one plain sentence how the two numbers relate${example ? "" : " (\"The 103614-08 was replaced by the 11U71, which we carry.\")"}, then give the listing's name, price, availability and link the way you give any listing, and keep the line about checking it against the old part before ordering.`,
    "- Never mention this list, our records, or that the match was checked.",
    "- The one exception: when the customer's message is plainly about a different brand or kind of part than the entry describes (another maker uses the same digits for something else), the entry does not apply, and you look the number up as usual."
  );
  return lines.join("\n");
}

let opened = null;

// The list on disk: one small JSON file beside the manual library. Loaded once and kept in
// memory; every change is written to a new file and swapped in, so a crash can't leave half a list.
export function openCrossReferences(directory = DATA_DIR) {
  if (opened && opened.directory === directory) return opened.store;
  const file = path.join(directory, FILE_NAME);
  let entries = [];
  try {
    const saved = JSON.parse(fs.readFileSync(file, "utf8"));
    for (const raw of Array.isArray(saved) ? saved : saved.entries || []) {
      try {
        entries.push(validateEntry(raw));
      } catch (error) {
        console.error(`cross-reference list: skipped "${oneLine(raw?.number, 60)}" (${error.message})`);
      }
    }
  } catch (error) {
    if (error.code !== "ENOENT") console.error(`cross-reference list could not be read: ${error.message}`);
  }
  let index = indexOf(entries);

  function save() {
    fs.mkdirSync(directory, { recursive: true });
    const draft = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(draft, JSON.stringify({ version: 1, entries }, null, 1));
    fs.renameSync(draft, file);
    index = indexOf(entries);
  }

  const store = {
    path: file,

    list() {
      return [...entries].sort((a, b) => a.number.localeCompare(b.number, "en", { numeric: true }));
    },

    count() {
      return entries.length;
    },

    // The entries a message names (see findCrossReferences).
    find(text, limit = MAX_MATCHES) {
      return findCrossReferences(text, index, limit);
    },

    // Already-validated entries; a number and listing already on the list are replaced.
    put(checked) {
      const ids = new Set(checked.map((entry) => entry.id));
      entries = [...entries.filter((entry) => !ids.has(entry.id)), ...checked];
      save();
      return checked.length;
    },

    remove(id) {
      const before = entries.length;
      entries = entries.filter((entry) => entry.id !== id);
      if (entries.length === before) return false;
      save();
      return true;
    }
  };
  opened = { directory, store };
  return store;
}
