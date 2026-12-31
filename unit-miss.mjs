import { norm } from "./unit-parts.mjs";

// For the finder's own log only (no shopper details): a model lookup the lists could not answer, so we can count
// what shoppers look for that we hold no list for. " [unit miss: <brand> <model>]" when a brand was named (or a unit was
// already picked) and the lookup ends at a unit with no list; "" for everything else, plain part numbers included.
// Called only after liveUnitAnswer said null. Holds nothing in memory.
export function unitMissNote(shop, { text = "", unit = null } = {}) {
  try {
    const said = shop.engine.brandIn(text);
    if (!said && !(unit && unit.brand && unit.model)) return "";
    const found = shop.engine.answer({ text, unit });
    const u = found && found.unit;
    if (!u || !u.model || found.list?.parts?.length) return "";
    const brand = u.brand || said;
    if (!brand || shop.withList.has(`${brand}/${norm(u.model)}`)) return "";
    const clean = (v) => String(v).replace(/[^A-Za-z0-9 ./()+-]/g, "").slice(0, 40);
    return ` [unit miss: ${clean(brand)} ${clean(u.model)}]`;
  } catch { return ""; }
}
