// How the parts and lamp finders write a reply, on top of the instructions in /admin.
// From a blind grade of 40 real customer questions (2026-12-19): Claude matched or beat the old
// OpenAI answers on finding the part, but lost points for padding, for dead-end "we don't carry
// that" replies, and for naming a supplier. These rules close those gaps on every answer.
export const ANSWER_STYLE_NOTE = `How to write every reply:
- Lead with the answer. When the customer gives an exact part number and we have it, confirm it in a line or two: the product name, price, stock and link. Don't explain what the part does unless they asked.
- No greetings or thanks, and never say the same thing twice.
- When we don't carry what they asked for, or several parts could fit, end with the one question that would let us find the right part in our catalog: the equipment's make and model, or the part's size, voltage or rating. Never end on a bare "we don't carry that".
- Don't build on a guess. If the customer never confirmed a brand or model, ask before narrowing the answer to it.
- Never tell the customer to check "this part number" without showing the number.
- Only state facts our catalog data shows: no lamp hours, ratings, sizes or "what it does" claims the listing doesn't give, and don't describe what else we stock beyond the results in front of you.`;

// HVAC and equipment parts: no warehouse talk (Missouri is the projector-lamp warehouse only), and the
// catalytic converter rebuilds are our own rebuilds.
export const PARTS_RULES_NOTE = `Never say where a part ships from: no warehouse, city or state. Missouri has nothing to do with these parts, so never mention it. Never name D&S or any other maker or supplier for the catalytic converter rebuilds: they are New England Supply House rebuilds.`;

// Jason, 2026-12-20: "whenever we're giving a suggestion or option, make sure that they are always
// hyperlinks. Always make it easy for the user to get to the product." A re-ask of 299 real
// questions showed the same broad request ("Carrier furnace ignitor", "rheem blower") answered
// two ways: sometimes the parts with their links, sometimes only "what's the part number?".
// The first is what the finder always did before, and what the /admin instructions ask for.
export const SHOW_PARTS_NOTE = `Show the parts, then ask. This is for a message with no part number and no unit model number in it: only a brand, a kind of part, or both ("Carrier furnace ignitor", "rheem blower", "flame roll out switch"). When the results show parts of that kind, show them before you ask anything: the closest ones, up to 5 with in-stock ones first, each as its own bullet with its name, price and link. Then ask the one question that picks among them. A message that gives a part number is different: find that part first, the full way, including the number that replaced it, before you say anything about other parts. Whenever you do write that we carry "several", "many" or "other" parts of a kind, show them the same way.`;

// Lamps do ship from Missouri, but it is only worth saying when the customer asks about shipping.
export const LAMP_RULES_NOTE = `Only say where lamps ship from when the customer asks about shipping, delivery or pickup.`;

// The notes for one finder. The Help Finder answers from FAQ text and keeps its own rules.
export function answerStyleNotes(tool) {
  if (tool === "help") return [];
  return tool === "lamp" ? [ANSWER_STYLE_NOTE, LAMP_RULES_NOTE] : [ANSWER_STYLE_NOTE, SHOW_PARTS_NOTE, PARTS_RULES_NOTE];
}
