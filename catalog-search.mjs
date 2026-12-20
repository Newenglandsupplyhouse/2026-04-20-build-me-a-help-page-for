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

export const MAX_SEARCH_STEPS = 2;

export function finderSearchOn(tool, env = process.env) {
  if (tool === "help") return false;
  return String(env.FINDER_SEARCH || "").trim().toLowerCase() !== "off";
}

// Read on every finder answer where the search is on, after the /admin instructions (which were
// written when the finder could not search, and say so).
export const CATALOG_SEARCH_NOTE = `You can now search our catalog yourself with the search_catalog tool. Where the instructions above say you cannot run a search, or that the only search runs on the customer's next message, that no longer holds: you can search before you reply. Everything else in them stands.

The results you were given are the store's search on the customer's own words. Search again only when they don't hold the part the customer needs. Good searches:
- A part number with no listing: the number with or without its dashes, spaces, prefix or ending letters, and any newer or replacement number you know for it.
- A part described in words: the brand plus the kind of part, or the kind of part plus its key spec (voltage, size, rating, horsepower, temperature).
- A unit's model number: the unit's brand plus the kind of part the customer needs.
Don't search when the results already hold what they asked for, or when the message names no part (a greeting or a thank-you). Run the searches you have in mind together, in one step. You get ${MAX_SEARCH_STEPS} steps. Write nothing to the customer until you've finished searching.

What a search found:
- A listing whose title or cross-reference names the customer's exact number IS their part, even if an earlier result said nothing matched.
- A listing you found by a newer number you know, or by brand and kind of part, is not confirmed to replace their number. Offer it as the part of that kind we carry for their brand or unit, and tell them to check it against their old part's number and rating before ordering.
- When nothing ties any listing to the customer's unit or number and more than 3 of that kind turned up (a brand's many wire harnesses or control boards for one furnace model), don't list them: a customer can't tell which one fits, and a number one digit off invites a wrong order. Say we don't have one listed for that unit and ask for the part number printed on their old part.
- Only offer listings a search returned, with the handle exactly as shown.

Never describe your searching. Don't say what you searched, which ways you wrote the number, or that no listing's title or cross-reference names it. "We don't carry the [part]." is the whole of that sentence.`;
