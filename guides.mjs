// "Guides that match your question" (2026-12-18). Jason: "when a user posts a question the tool
// recognizes an appropriate FAQ and gives all FAQs related to the question for the user to
// select. They also need the ability to continue to talk to the bot if the FAQs don't help."
//
// The parts finders answer from the catalog. When the customer describes a PROBLEM rather than
// naming a part, the published troubleshooting entries that match are listed in a card under the
// reply. The customer opens one in the chat, or ignores the card and keeps talking. A part
// lookup never gets a card. The entries come from help-finder.mjs, which reads the live FAQ pages.
import { loadFaqs, search } from "./help-finder.mjs";

// Which FAQ pages each finder may offer. The Help Finder (tool "help") answers from the entries
// directly and needs no card.
const PAGES = {
  hvac: ["hvac-troubleshooting-faq"],
  lamp: ["projector-lamp-troubleshooting-faq"],
};
const MAX_GUIDES = 4;
const MAX_ANSWER_CHARS = 2600;
// An entry must cover at least this many of the customer's words (BM25 alone ranks an entry that
// repeats one common word), and stand within this share of the best match.
const MIN_MATCHED = 2;
const MIN_SCORE = 6;
const KEEP_WITHIN = 0.7;

// Words that mean something is going wrong. A message with none of these is a lookup
// ("White-Rodgers 36H gas valve", "lamp for Epson 8350") and gets no card.
const PROBLEM = new RegExp("\\b(?:" + [
  "won'?t", "wont", "will not", "doesn'?t", "doesnt", "does not", "isn'?t", "isnt", "is not", "never", "no longer",
  "not (?:work|heat|cool|light|turn|start|ignit|fir|blow|spin|run|com|clos|open|stay|show|display|power)\\w*",
  "no (?:heat|hot water|cool|cooling|power|picture|image|display|spark|flame|ignition|light|sound|air ?flow)",
  "stopp?ed", "stops", "quit", "dead", "broken?", "bad", "blank", "stuck", "burn(?:t|ed|s|ing)(?: out)?", "fail(?:s|ed|ing|ure)",
  "(?:error|fault|trouble|flash|blink)\\w* ?codes?", "codes? \\d+", "error",
  "problem", "issue", "trouble(?:shoot\\w*)?", "diagnos\\w*", "symptom", "why", "what(?:'s| is) wrong", "how (?:do|can|to|long|often)", "should i", "is it normal",
  "keeps?", "kept", "shut(?:s|ting)? (?:off|down)", "turns? (?:off|on)", "short[- ]?cycl\\w*", "cycl(?:es|ing)", "lock(?:s|ed) out", "in lockout", "into lockout", "trip(?:s|ped|ping)", "resetting", "(?:have|need|needs) to reset",
  "click(?:s|ing)?", "buzz(?:es|ing)?", "hum(?:s|ming)?", "nois[ey]\\w*", "loud", "rattl\\w*", "squeal\\w*", "bang(?:s|ing)?", "smell\\w*", "leak(?:s|ing|ed|y)?", "drip\\w*", "overheat\\w*", "too hot", "too cold", "freez(?:es|ing)", "froze", "frozen", "ic(?:ed|es|ing) up",
  "blink\\w*", "flash(?:es|ing)", "flicker\\w*", "dim(?:mer|ming)?", "dark", "warning", "light is", "red light", "glows", "glowing", "replace lamp", "lamp (?:hours?|timer|life)",
  "bare bulb", "bulb only", "with housing", "explod\\w*", "burst", "popped", "shatter\\w*", "smok(?:e|es|ing)", "spark(?:s|ing)",
  "cold air", "not enough", "weak", "intermittently", "sometimes", "randomly", "constantly"
].join("|") + ")(?![\\w-])", "i");

// The clickable starters and anything that is only a part number are lookups, whatever words they use.
const LOOKUP_ONLY = /^(?:do you (?:have|carry|sell|stock)|looking for|i need (?:a|an|the)?|need (?:a|an|the)?|price (?:of|for)|how much (?:is|are|for))\b[^?]*\??$/i;

// Questions about buying from us are not equipment problems, whatever else they say.
const STORE_TOPIC = /\b(?:ship\w*|deliver\w*|orders?|ordered|return\w*|refund\w*|price\w*|cost\w*|warrant\w*|pick ?up|track\w*|in stock|discount\w*|coupon|tax|invoice|payment|checkout)\b/i;

export function isProblemAsk(text) {
  const t = String(text || "").trim();
  if (t.length < 8) return false;
  if (STORE_TOPIC.test(t)) return false;
  if (!PROBLEM.test(t)) return false;
  // "do you have a Honeywell S8610U ignition control" names a part; "code" and similar words in a
  // plain do-you-have line are not a symptom.
  if (LOOKUP_ONLY.test(t) && !/\b(won'?t|wont|doesn'?t|not work\w*|no heat|keeps?|stopp?ed|why|problem|issue|leak\w*|click\w*|blink\w*|shut\w*)\b/i.test(t)) return false;
  return true;
}

const latestUser = (conversation) => {
  const users = (Array.isArray(conversation) ? conversation : []).filter((m) => m && m.role === "user" && m.content);
  return String(users.at(-1)?.content || "");
};

// Returns { items: [{ key, q, section, url, a }], problem: true } when there are guides to offer,
// { items: [], problem: true } when it was a problem question nothing matched (logged as a gap),
// or null when the message was not a problem question at all.
export async function guideOffer(tool, conversation, opened = [], opts = {}) {
  const pages = PAGES[tool];
  if (!pages) return null;
  const text = latestUser(conversation);
  if (!isProblemAsk(text)) return null;
  try { await loadFaqs(opts); } catch { return null; }
  const seen = new Set((Array.isArray(opened) ? opened : []).map(String));
  const hits = search(text, 30).filter((h) => pages.includes(h.entry.page));
  const best = hits[0]?.score || 0;
  // A guide whose own question shares the customer's words is about their problem; one that only
  // mentions a word somewhere in its answer usually is not. When the best match shares two words
  // with the customer in its question, the others must too.
  const titleWords = Math.min(2, Math.max(1, hits[0]?.inQuestion || 0));
  const items = hits
    .filter((h) => h.matched >= MIN_MATCHED && h.score >= (opts.minScore ?? MIN_SCORE) && h.score >= best * KEEP_WITHIN && (h.inQuestion || 0) >= titleWords)
    .filter((h) => !seen.has(`${h.entry.page}#${h.entry.id}`))
    .slice(0, MAX_GUIDES)
    .map((h) => ({
      key: `${h.entry.page}#${h.entry.id}`,
      q: h.entry.q,
      section: h.entry.section,
      url: h.entry.url,
      a: answerFor(h.entry),
    }));
  return { items, problem: true };
}

function answerFor(entry) {
  const text = entry.md || entry.a || "";
  return text.length > MAX_ANSWER_CHARS ? `${text.slice(0, MAX_ANSWER_CHARS)}...` : text;
}

// One published entry by its key ("page-handle#entry-id"), or null. Used when a tap is logged,
// so only a real guide is ever recorded.
export async function findGuide(key, opts = {}) {
  let entries = [];
  try { entries = await loadFaqs(opts); } catch { return null; }
  const e = entries.find((x) => `${x.page}#${x.id}` === String(key || ""));
  return e ? { key: `${e.page}#${e.id}`, q: e.q, url: e.url } : null;
}

// What the model is told on a turn where the card is shown, so it does not write its own version
// of the troubleshooting the guides already carry.
export function guidesNote(offer) {
  if (!offer?.items?.length) return "";
  return `GUIDES CARD: under your reply the customer is shown a card titled "Guides that match your question" listing these published troubleshooting guides, which they can open right in the chat:\n${offer.items.map((g) => `- ${g.q}`).join("\n")}\nBecause the guides carry the troubleshooting, do NOT write diagnostic steps, checks or a list of causes yourself. Keep your reply short: name the parts we carry that most often fix this (from the catalog results, with their links), and ask the ONE question needed to pick the right part (usually the brand and model number). Do not list or link the guides yourself and do not describe their contents; you may add one short line that the guides below walk through the checks.`;
}

// What the model is told once the customer has opened guides. opened = [{ q, helped }] where
// helped is true ("That answered it"), false ("Didn't help") or undefined (opened, no verdict).
export function openedNote(opened) {
  const list = (Array.isArray(opened) ? opened : []).filter((g) => g && g.q).slice(0, 8);
  if (!list.length) return "";
  const line = (g) => `- ${String(g.q).slice(0, 160)}${g.helped === false ? " (they said it did NOT help)" : g.helped === true ? " (they said it answered their question)" : ""}`;
  const missed = list.some((g) => g.helped === false);
  return `GUIDES ALREADY READ: the customer has opened these troubleshooting guides in this chat:\n${list.map(line).join("\n")}\nDo not repeat what those guides cover and do not send the customer back to them.${missed ? " Where a guide did not help, carry on yourself and never leave the customer at a dead end. If the catalog results do not include their unit's model, do NOT stop at saying we don't list that model: name the type of part that most often fixes what they described (for example the igniter, flame sensor or pressure switch), and ask them to read the part number printed on that old part so you can look it up. If the catalog results include a part that fits, give it with its link." : ""}`;
}
