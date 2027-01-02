// The finder's own catalog search (Jason, 2026-12-19: "Build the finder's own catalog search").
//
// Before this, the store was searched once per message, on the customer's own words, before the
// model saw the question. When those words missed the listing (a part number written another way,
// a part described in words, a unit's model number), the model had nothing to show, and about 1 in
// 3 HVAC finder answers from 2026-09-15 to 12-19 began with "we don't carry it". The overnight
// finder auto-fix finds some of those the next morning, after the customer has gone.
//
// Now Claude can run more searches itself, through the same search the first one uses
// (server.mjs searchProductContext), before it replies. Every listing a search returns joins the
// links the link gate trusts, so a found part gets its link and its Add to cart button.
//
// 2026-12-19, Jason: "I need it to have your entire logic. Double check answers and search in
// different ways... be smart and find the right part, be it lamp, HVAC or cat." The answer-key
// builder (Claude-Jobs/finder-test) found parts the finder missed: Lennox 103614-08 under its
// newer number 11U71, the Optoma W400LVe lamp under BL-FP195D. It got there by looking the number
// up, searching the catalog for what it learned, and reading the listing before trusting it. The
// finder now works the same way: more search steps, a web lookup for what replaces a number, and
// read_listing to check a match before it is offered (FINDER_METHOD below).
//
// Off switch: FINDER_SEARCH=off on Render. The first search runs exactly as before either way,
// and OpenAI (the backup engine) never searches.

export const CATALOG_SEARCH_TOOL = {
  name: "search_catalog",
  description: "Search New England Supply House's live product catalog: the same search that produced the results you were given, run on words you choose. Returns matching listings with title, price, availability, handle and cross-reference numbers, or says nothing matched.",
  input_schema: {
    type: "object",
    properties: {
      query: {
        type: "string",
        description: "What to search for, the way a shopper would type it: a part number, or a brand plus the kind of part, or the kind of part plus its key spec. Usually 1 to 5 words."
      }
    },
    required: ["query"],
    additionalProperties: false
  }
};

// One of our listings in full. A search result shows the first 220 characters of a description
// and 12 cross-reference numbers; this shows the whole listing, so a match can be checked.
export const READ_LISTING_TOOL = {
  name: "read_listing",
  description: "Read one of New England Supply House's listings in full, by its handle from a search result: the whole description, every cross-reference number, the SKUs, price and availability. Use it to check that a listing really is the customer's part before you offer it.",
  input_schema: {
    type: "object",
    properties: {
      handle: {
        type: "string",
        description: "The listing's handle, exactly as a search result showed it."
      }
    },
    required: ["handle"],
    additionalProperties: false
  }
};

// Lookup steps per reply (searches and listing reads asked for together count as one step).
export const MAX_SEARCH_STEPS = 4;
// Web lookups per reply, when web search is on in /admin.
export const WEB_LOOKUPS = 4;

// How hard Claude thinks when it can look things up. Measured 2026-12-19 on the 19 answer-key
// questions the method still missed at "low": low passed 5, medium passed 15. At low it stops one
// lookup short of the replacement part. So the method never runs below medium, whatever /admin
// says (a higher /admin setting still applies). FINDER_EFFORT on Render overrides it.
export function methodEffort(configured, env = process.env) {
  const rank = { low: 0, medium: 1, high: 2 };
  const forced = String(env.FINDER_EFFORT || "").trim().toLowerCase();
  if (forced in rank) return forced;
  const set = String(configured || "").trim().toLowerCase();
  return (rank[set] ?? 0) > rank.medium ? set : "medium";
}

export function finderSearchOn(tool, env = process.env) {
  if (tool === "help") return false;
  return String(env.FINDER_SEARCH || "").trim().toLowerCase() !== "off";
}

// What the customer sees while a lookup runs (finder.html shows it beside the typing dots).
export function lookupStatus(toolName) {
  if (toolName === "read_listing") return "Double-checking the match…";
  if (toolName === "web_search") return "Looking up that part…";
  return "Searching the catalog…";
}

// The notes that come with a search were written when the finder could not look anything up, and
// several tell it what to say ("Say plainly that we do not list that number"). This goes last, so
// those lines start the looking instead of ending it.
export const LOOK_FIRST_NOTE = `LOOK BEFORE YOU FOLLOW THE NOTES ABOVE: a note above that says no listing names a number, that the number may be a unit's model, or that tells you to say we do not list it or to ask which part they need, was written from that one search on the customer's own words. It is where your own looking starts, not the answer. A part number our first search missed is exactly the case to look up: do steps 2 to 4 of HOW YOU FIND THE PART first, then follow the note only if your own looking also finds nothing. If your looking finds their part or its confirmed replacement, that finding replaces the note.`;

// Read on every finder answer where the search is on, after the /admin instructions (which were
// written when the finder could not search, and say so). web: web search is on for this finder.
export function finderMethod({ web = false } = {}) {
  return `HOW YOU FIND THE PART

You can look things up yourself before you reply. Where the instructions above say you cannot run a search, that the only search runs on the customer's next message${web ? ", or that web search is limited to the manufacturer's own website" : ""}, that no longer holds. Everything else in them stands, including never naming, linking or pointing the customer to any other seller or website.

Your tools:
- search_catalog: our live catalog, searched on words you choose.
- read_listing: one of our listings in full: the whole description, every cross-reference number, the SKUs.${web ? `
- web_search: the open web, for your own use only, to learn what a part is and what replaces it.` : ""}

Work the way the best person at a parts counter does. They don't say "we don't have it" after one look, and they don't hand over a part they haven't checked.

1. Read the results you were given. They are the store's search on the customer's own words. If a listing's title or cross-reference names the customer's exact number, or a VERIFIED FITMENT block names their model, that is their part: answer now, with no more lookups.
2. If not, search the catalog other ways, all in one step: the number without its dashes, spaces, prefix or ending letters; the brand plus the kind of part; the kind of part plus its key spec (voltage, size, rating, horsepower, temperature).${web ? `
3. If our catalog still doesn't show it, find out what the part really is. Look it up on the web (the maker's pages, parts distributors, parts lists and manuals) and learn what kind of part it is, the number that superseded it, and the numbers it crosses to. For a projector or TV with no lamp in the results, look up the lamp part number that exact model takes. For a unit's model number plus a kind of part ("inducer motor for a 58STA090"), look up the part number that unit uses. Then search our catalog for every number you learned. Follow the trail: an old number often leads to the maker's own part number, and that one to the number that replaced it, so keep going until you reach a number we list or you run out of steps. Many of our listings are filed under the newer number or another maker's number for the same part, so this step is where most missed parts turn up.` : `
3. If our catalog still doesn't show it, search for any newer or replacement number you know for the part, and for the lamp number you know that projector model takes.`}
4. Before you offer a listing that doesn't name the customer's own number in its title or cross-reference, read it with read_listing and check it against what they need: the numbers it replaces, the models it fits, its voltage, size and rating. If the listing disagrees with what the customer told you or what you learned, it is not their part.

An earlier reply in this conversation that said we don't carry a part may have been written before you could look things up. Don't lean on it: when the customer is still after that part, look now.

Skip the lookups when the results already answer the question, or the message names no part (a greeting, a thank-you, a question about shipping, returns or an order).

Ask for the lookups you have in mind together, in one step. You get ${MAX_SEARCH_STEPS} steps. Write nothing to the customer until you have finished looking.

What you found, and how to say it:
- A listing whose title or cross-reference names their exact number IS their part, even if an earlier result said nothing matched.
- A listing whose number${web ? " a maker's or distributor's page says" : " you know"} replaces, supersedes or crosses to theirs, and whose own page doesn't contradict it: offer it as the replacement and say so in one plain sentence ("The 103614-08 was replaced by the 11U71, which we carry."). Keep the line about checking it against the old part before ordering.
- A lamp listing that names the lamp number their exact projector or TV model takes is the lamp for their model. A lamp for another model is the wrong lamp, even when the model name is one letter or digit off.
- A listing found only by brand and kind of part, with nothing confirming it for their number or unit, is not confirmed. Offer it as the part of that kind we carry for their brand or unit, and tell them to check it against their old part's number and rating before ordering.
- Last, and only after every lookup above has come up empty: when nothing ties any listing to the customer's unit or number and several of that kind turned up (a brand's many wire harnesses or control boards for one furnace model), say we don't have one listed for that unit or number, then show the closest ones we do carry, up to 5 with in-stock ones first, each as its own bullet with its name, price and link. Present them as the parts of that kind we carry, never as their part, and ask for the part number printed on their old part so we can match it. This is never a shortcut: having same-kind parts to show is no reason to stop looking for the customer's own part or the number that replaced it. Projector and TV lamps are the exception: a lamp for another model is never shown.
- The same goes when they gave only a unit's model number and we don't sell the unit or list parts for it: show the closest parts we carry for that brand and that kind of unit (a propane power-vent water heater gets propane and power-vent water heater parts, never furnace parts), say none is confirmed for that model, then ask which part they need. Never answer with only a question when there are such parts to show.
- A replacement number we don't list: don't name it and don't offer to get it. We don't carry the part.
- Only offer listings a search returned or you read, with the handle exactly as shown.

Catalytic converters and DPFs: we rebuild the customer's own converter and clean their DPF; we don't sell new ones. When someone asks for a converter for a wood chipper, stump grinder or other machine, search "catalytic converter rebuild" and give the rebuild listing for their make. If the choice turns on gas or diesel and they named the engine, work out which it is${web ? " (look the engine up if you need to)" : ""} instead of asking. The rebuild is a service on the customer's own converter, so the listing for their make is the right one: leave out the line about checking it against their old part.

Five cases to get right:
- What the customer already told you counts. A rating, size or brand typed earlier in the chat (a temperature like 235, a voltage, a horsepower) is part of what they need. Never offer a listing whose rating differs from one they gave.
- A number that names a family, not one part. Some numbers printed on a part are a series made in many ratings (a limit or rollout switch series in many temperatures, a capacitor or motor frame in many sizes). When your lookup shows that, don't pick one rating for them. If the customer gave the rating and we list that kind of part at that rating, show it as the one we carry at that rating, not as confirmed for their number, and ask them to check it against the old part. If they gave no rating, or we list none at theirs, say the number covers several ratings and ask for the rating printed on the old part and the brand and model of the unit. Don't show a part at another rating.
- The maker's own number is not the end of the trail. When an old number leads to the maker's part number and we don't list that one either, look up what replaced or superseded the maker's number, and search our catalog for the brand, the kind of part and its key spec together ("York pressure switch 0.70"). Read the listings of that brand, kind and spec with read_listing: one that names the maker's number, or the number that replaced it, is the replacement.
- A number that is the model of a whole unit (a furnace, boiler, condenser, air handler, outdoor unit, water heater) with no part named. Never answer "we don't carry [model]": they are not asking to buy the unit. Say in one line what the model is, follow the unit-model rule above, and end by asking which part they need. The same goes for a long number (about 10 or more letters and digits) that no listing names and your lookups can't place as a part: it is most likely a unit's model, so say we don't list it, that it looks like the model of a unit, and ask the brand and which part they need. "We don't carry that part" is only for a number you know is a part.
- A message that is not about a part or our store (a traffic camera link, the weather, a poem, directions, homework). Don't search for look-alike words and don't show products that merely share a word with it. Say in one line that this finder helps find heating, cooling and plumbing parts, and ask which part they need.

No links to other websites. Every link in a reply goes to newenglandsupplyhouse.com. Never link a maker's page, a spec sheet, a manual or any other site, even as a source. When a fact came from the maker, say "the maker lists it as..." in words, with no link and no web address.

The customer never hears how you looked. Don't say what you searched, which ways you wrote a number, what you read or where, or that no listing's title or cross-reference names their number. "We don't carry the [part]." is the whole of that sentence. Never name, quote or link another seller, distributor or website, and never repeat a price or a stock figure you saw anywhere but in our own listings. Never give a phone number or an email address, and never tell the customer to call or email us. The one exception is a catalytic converter, DPF or other NESH Equipment listing whose own description says to call: read_listing marks those, and there you may pass on the call line and number exactly as the listing gives them.`;
}
