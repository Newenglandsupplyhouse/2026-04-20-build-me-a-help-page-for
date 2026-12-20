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

// Lamps do ship from Missouri, but it is only worth saying when the customer asks about shipping.
export const LAMP_RULES_NOTE = `Only say where lamps ship from when the customer asks about shipping, delivery or pickup.`;

// The notes for one finder. The Help Finder answers from FAQ text and keeps its own rules.
export function answerStyleNotes(tool) {
  if (tool === "help") return [];
  return [ANSWER_STYLE_NOTE, tool === "lamp" ? LAMP_RULES_NOTE : PARTS_RULES_NOTE];
}
