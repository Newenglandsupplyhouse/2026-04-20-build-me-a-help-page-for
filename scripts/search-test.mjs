// Offline test: fake Storefront API that matches the way Shopify does (whole words, ANDed;
// a dashed number is indexed by its pieces and by its squeezed form).
import fs from "node:fs";
const src = process.argv[2];
const tmp = src.replace(/server\.mjs$/, `.search-test-${process.pid}.mjs`);
fs.writeFileSync(tmp, fs.readFileSync(src, "utf8") + "\nexport { getShopifyProductContext as __ctx, codeFormatVariants as __variants };\n");
const P = (title, sku, extra = {}) => ({ id: title, title, handle: title.toLowerCase().replace(/[^a-z0-9]+/g, "-"), tags: extra.tags || [], availableForSale: true,
  description: extra.description || "", onlineStoreUrl: "https://newenglandsupplyhouse.com/products/x", priceRange: { minVariantPrice: { amount: "10.0", currencyCode: "USD" } },
  variants: { nodes: [{ title: "Default", availableForSale: true, sku, price: { amount: "10.0", currencyCode: "USD" } }] } });
const CATALOG = [
  P("Honeywell TB6575A1000 Fan Coil Thermostat", "118060"),
  P("York S1-026-34637-000 Vent Motor Assembly, 230V 3350 RPM", "S1-026-34637-000"),
  P("York S1-031-02985-000 Control Board", "S1-031-02985-000"),
  P("ASCO 8210G095 Solenoid Valve, 3/4\", 24V", "8210G095"),
  P("Honeywell Q3400A1024 Pilot Burner Igniter Flame Rod Assembly", "2405"),
  P("Honeywell Q3400A1016 Ignitor Flame Rod Assembly", "2406"),
  P("Honeywell 395466 Test Lead Kit, SV9500", "395466"),
  P("Rheem 62-102635-81 Integrated Gas Furnace Control Board", "62-102635-81"),
  P("InFocus SP-LAMP-024 Replacement Projector Lamp", "SP-LAMP-024"),
  P("Epson ELPLP43 Replacement Projector Lamp for MovieMate 72", "ELPLP43"),
  P("York S1-5952759 Blower Motor, 1 HP 230V", "S1-5952759", { description: "Programmed blower motor for the XN/ZE048 motor platform." }),
  P("Goodman 0131F00041S Blower Motor, 1/3 HP", "0131F00041S"),
  P("Trane MOT18960 Blower Motor, 1/8 HP", "MOT18960"),
  P("Nordyne 626602 Limit Switch", "626602"),
  P("Weil Mclain 382-200-750 Maintenance Kit, GV90+", "382-200-750"),
  P("Rheem SP20305A Water Heater Gas Valve GG40T06AVG01", "SP20305A"),
  P("York S1-025-32625-000 Hot Surface Igniter", "S1-025-32625-000"),
  P("York S1-325-35802-000 Gas Valve, Single Stage", "S1-325-35802-000"),
  P("York S1-024-27632-000 Pressure Switch", "S1-024-27632-000"),
  P("Vent-Rite 31 Convector and Riser Vent", "4941"),
  P("Vent-Rite 33 Convector and Riser Vent", "4942"),
  P("Vent-Rite 77 Main Vent", "4947"),
  P("Vent-Rite 11 Radiator Vent", "4939"),
  P("Vent-Rite 1 Radiator Vent", "4938"),
  P("Maid-O-Mist 5 Radiator Vent", "5005"),
  P("Schneider Electric TOOL-020-1 Globe Valve Packing Top Wrench", "T0201"),
  P("York S1-02440901000 Blower Motor", "142729"),
  P("York S1-02440902000 Gas Furnace Direct Drive Blower Motor", "142730"),
  // listings made for a unit series, named after "for"
  P("York S1-02530788700 Gas Furnace Flame Sensor, for P3UR", "144066", { description: "Compatible with P3UR Upflow Natural Gas Furnace." }),
  P("Nordyne 660917 Electrode Kit", "660917"),
  P("Beckett NL53XZ Electrode Assembly", "NL53XZ"),
  P("Heil Quaker/ICP 1176902 Gas Furnace Limit Switch, for N8MS", "1176902"),
  P("Carlin 66795S Oil Burner Nozzle Line Heater Kit, for EZ1/EZ2/EZ3", "66795S"),
  P("Goodman 2509503 Bracket For Rollout Switch", "2509503"),
  // one lamp sold under its own number and under the projectors it fits (number in the description only)
  P("Sony LMP-H210 Replacement Projector Lamp with Original Bulb Inside", "NESPFPOEM18044"),
  P("Sony VPL-HW45ES Replacement Projector Lamp with Original Bulb Inside", "NESPFPOEM18045", { description: "Fits These Projector Models Sony VPL-HW45ES Sony VPL-HW65ES. Lamp part number LMP-H210." }),
  P("Sony VPL-HW65ES Replacement Projector Lamp with Original Bulb Inside", "NESPFPOEM18046", { description: "Fits These Projector Models Sony VPL-HW45ES Sony VPL-HW65ES. Lamp part number LMP-H210." }),
  // TV lamps, and the HVAC lamps the HVAC finder offered for a TV instead (2026-12-09)
  P("Toshiba 56HM66 Replacement TV Lamp With Original Phoenix Bulb Inside", "56HM66-LAMP", { tags: ["56HM66", "Toshiba", "TV Lamp"] }),
  P("Toshiba 56HM16 Replacement TV Lamp With Original Phoenix Bulb Inside", "56HM16-LAMP", { tags: ["56HM16", "Toshiba", "TV Lamp"] }),
  P("Carrier UVLCC1LP1020 UV Lamp, 1 Lamp", "UVLCC1LP1020"),
];
const index = (p) => { const toks = new Set(); for (const f of [p.title, p.variants.nodes[0].sku, ...p.tags, p.description]) for (const w of String(f).toLowerCase().split(/\s+/)) { const c = w.replace(/^[^a-z0-9]+|[^a-z0-9+]+$/g, ""); if (!c) continue; toks.add(c.replace(/[^a-z0-9]/g, "")); for (const piece of c.split(/[^a-z0-9]+/)) if (piece) toks.add(piece); } return toks; };
const IDX = CATALOG.map((p) => [p, index(p)]);
const search = (q) => String(q).includes(" OR ") ? [...new Set(String(q).split(" OR ").flatMap((part) => searchAnd(part)))] : searchAnd(q);
const searchAnd = (q) => { const terms = String(q).toLowerCase().split(/\s+/).filter(Boolean); return IDX.filter(([, toks]) => terms.every((t) => { if (t.endsWith("*")) { const pre = t.slice(0, -1).replace(/[^a-z0-9]/g, ""); return [...toks].some((k) => k.startsWith(pre)); } return t.split(/[^a-z0-9]+/).filter(Boolean).every((piece) => toks.has(piece)); })).map(([p]) => p); };
const siteSearch = (q) => { const hits = search(q); const words = String(q).toLowerCase().split(/\s+/).filter(Boolean).map((w) => w.replace(/[^a-z0-9]/g, "")); const fuzzy = IDX.filter(([p]) => !hits.includes(p) && words.some((w) => w.length >= 5 && p.title.toLowerCase().replace(/[^a-z0-9]+/g, "").includes(w))).map(([p]) => p); return [...hits, ...fuzzy]; };
globalThis.fetch = async (url, init) => { const { query, variables } = JSON.parse(init.body); const nodes = query.includes("HelpPageSiteSearch") ? siteSearch(variables.query) : search(variables.query); return { ok: true, json: async () => ({ data: query.includes("HelpPageSiteSearch") ? { search: { nodes } } : { products: { nodes } } }) }; };
process.env.SHOPIFY_STORE_DOMAIN = "fake.example"; process.env.SHOPIFY_STOREFRONT_ACCESS_TOKEN = "x"; process.env.PORT = "0";
const mod = await import(tmp);
const CASES = [
  ["TB6575A 1000", "hvac", "tb6575a1000"],
  ["do you have a honeywell TB6575A 1000 thermostat", "hvac", "tb6575a1000"],
  ["S1-02634637000", "hvac", "s1-026-34637-000"],
  ["02634637000", "hvac", "s1-026-34637-000"],
  ["Part #S1-02634637000", "hvac", "s1-026-34637-000"],
  ["026 34637 000", "hvac", "s1-026-34637-000"],
  ["03102985000", "hvac", "s1-031-02985-000"],
  ["821OG095", "hvac", "8210g095"],
  ["GG40TO6AVG01", "hvac", "gg40t06avg01"],
  ["Q3400A-1024", "hvac", "q3400a1024"],
  ["Q3400A 1024", "hvac", "q3400a1024"],
  ["62-102635-81", "hvac", "62-102635-81"],
  ["626602R", "hvac", "626602"],
  ["gv90+", "hvac", "gv90"],
  ["ze048 ventor motor", "hvac", "s1-5952759"],
  // must NOT show anything
  ["024 36873 207", "hvac", null],
  ["S1-02435806000", "hvac", null],
  ["SV9500M 2682", "hvac", null],
  ["Q3400A 1040", "hvac", null],
  ["JA1M146NS", "hvac", null],
  ["ELPLP 72", "hvac", null],
  // unit model + kind of part: keep parts of that kind, with the warning note
  ["blower motor for YP9C060B12MP12CA", "hvac", "blower motor", "no listing names"],
  ["Goodman 0131F00041S 240 volt", "hvac", "0131f00041s"],
  ["I need 2 Nordyne 626602", "hvac", "626602"],
  ["HONQ3400A1024", "hvac", "q3400a1024"],
  ["Q3400A1024/U", "hvac", "q3400a1024"],
  ["blower motor", "hvac", "blower motor"],
  ["Model: TB6575A1000", "hvac", "tb6575a1000"],
  ["0131F00041S and MOT18960", "hvac", "0131f00041s"],
  // "No. 1" / "#1" is the model number 1; a name typed as one word matches the split title
  ["ventrite no1", "hvac", "vent-rite 1 radiator"],
  ["vent rite no. 1", "hvac", "vent-rite 1 radiator"],
  ["Vent-Rite #1", "hvac", "vent-rite 1 radiator"],
  ["do you have a ventrite number 1 radiator vent", "hvac", "vent-rite 1 radiator"],
  ["vent rite 1", "hvac", "vent-rite 1 radiator"],
  ["ventrite 11", "hvac", "vent-rite 11 radiator"],
  ["maidomist no5", "hvac", "maid-o-mist 5"],
  ["ventrite main vent", "hvac", "vent-rite 77"],
  // a pasted link is searched as the words and part number in its path, not the site or page id
  ["https://www.repairclinic.com/PartDetail/Blower-Motor/S1-02440901000/4962053", "hvac", "s1-02440901000"],
  ["https://newenglandsupplyhouse.com/products/honeywell-commercial-tb6575a1000-fan-coil-thermostat?utm_source=chatgpt.com&variant=476", "hvac", "tb6575a1000"],
  ["do you have this one www.repairclinic.com/PartDetail/Blower-Motor/S1-02440901000/4962053 ?", "hvac", "s1-02440901000"],
  // a full unit model off the data plate finds the parts listed for its series
  ["ignition electrode NO. P3URB12H07501C", "hvac", "for p3ur", "listed for the p3ur"],
  ["P3URB12H07501C", "hvac", "for p3ur", "listed for the p3ur"],
  ["flame sensor for york P3URB12H07501C", "hvac", "for p3ur", "listed for the p3ur"],
  ["N8MS075B12B1", "hvac", "for n8ms", "listed for the n8ms"],
  // a number that only starts like a part number is not a unit match
  ["660917AB12", "hvac", null],
  // lamp finder unchanged
  ["SP-LAMP-024", "lamp", "sp-lamp-024"],
  // a projector lamp number typed into the HVAC finder shows the lamp we sell (LMP-H210, 2026-12-05)
  ["SP-LAMP-024", "hvac", "sp-lamp-024", "we do sell it"],
  ["ELPLP43", "hvac", "elplp43", "we do sell it"],
  ["do you have the ELPLP43", "hvac", "elplp43", "we do sell it"],
  ["ELPLP 43", "hvac", "elplp43", "we do sell it"],
  // ...and the listings that name it only in their description (Sony VPL-HW65ES for LMP-H210, 2026-12-07)
  ["LMP-H210", "hvac", "lmp-h210", "vpl-hw65es replacement projector lamp"],
  ["do you have LMP-H210?", "hvac", "lmp-h210", "the same lmp-h210 lamp"],
  ["LMP-H210", "lamp", "lmp-h210", "vpl-hw65es replacement projector lamp"],
  // ...and always closes by naming the Projector Lamp Finder with its link (live replies left it out, 2026-12-07)
  ["LMP-H210", "hvac", "lmp-h210", "end the reply by telling them our projector lamp finder is the place to look up other projector lamps and filters, with its link: https://newenglandsupplyhouse.com/pages/projector-lamp-finder"],
  // ...but a lamp's fragment, or a short number with no projector maker, still shows nothing
  ["LAMP 024", "hvac", null],
  ["mitsubishi tw10", "hvac", null],
  // a TV or projector lamp asked for in words in the HVAC finder is answered from the lamp catalog (Toshiba 56HM66, 2026-12-09)
  ["Do you have a replacement lamp and housing for a Toshiba 56HM 66 DLP TV with original Phoenix lamp?", "hvac", "toshiba 56hm66", "not a heating or cooling part"],
  ["lamp for toshiba 56HM66 tv", "hvac", "toshiba 56hm66", "projector lamp finder"],
  ["Do you have a replacement lamp and housing for a Toshiba 56HM 66 DLP TV with original Phoenix lamp?", "lamp", "toshiba 56hm66"],
  // ...while HVAC lamp questions are unchanged
  ["carrier uv lamp", "hvac", "carrier uvlcc1lp1020"],
  ["UVLCC1LP1020 lamp", "hvac", "carrier uvlcc1lp1020"],
];
let fail = 0;
for (const [msg, tool, want, mustSay] of CASES) {
  const ctx = await mod.__ctx([{ role: "user", content: msg }], { tool, readLinks: false });
  const titles = (ctx.text.match(/^- .*?(?= \|)/gm) || []).map((t) => t.slice(2));
  const ok = want === null ? titles.length === 0 : titles.length > 0 && titles[0].toLowerCase().includes(want) && (!mustSay || ctx.text.toLowerCase().includes(mustSay));
  if (!ok) fail += 1;
  console.log(`${ok ? "PASS" : "FAIL"}  [${tool}] ${msg.padEnd(48)} -> ${titles.length ? titles.slice(0, 2).join(" ; ") + (titles.length > 2 ? ` (+${titles.length - 2})` : "") : "(nothing shown)"}`);
}
// Earlier turns count (HVAC only): [turns, tool, first title must include | null, text must include, text must NOT include]
const U = (content) => ({ role: "user", content }), A = (content) => ({ role: "assistant", content });
const CONVS = [
  [[U("I have a York furnace"), A("Which part do you need?"), U("I need the igniter")], "hvac", "york s1-025-32625-000", "equipment is york"],
  // a TV lamp question carries to a follow-up that names no heating part, and stops when one does
  [[U("I need a lamp for my Toshiba TV"), A("What is the model?"), U("56HM66")], "hvac", "toshiba 56hm66", "not a heating or cooling part"],
  [[U("I need a lamp for my Toshiba TV"), A("ok"), U("I also need a furnace igniter")], "hvac", "furnace", null, "not a heating or cooling part"],
  [[U(""), A("That is a York gas furnace - model YP9C060B12MP12CA."), U("igniter")], "hvac", "york s1-025-32625-000", "equipment is york"],
  [[U("York YP9C060B12MP12CA")], "hvac", null, "options: york blower motor | york inducer motor | york igniter"],
  [[U("my furnace is a York"), A("What do you need?"), U("YP9C060B12MP12CA")], "hvac", null, "options: york blower motor"],
  [[U("YP9C060B12MP12CA")], "hvac", null, "do not offer any other product", "options:"],
  [[U("I have a York furnace"), A("ok"), U("honeywell igniter")], "hvac", "honeywell q3400a10", null, "equipment is york"],
  [[U("I have a York furnace"), A("ok"), U("Q3400A1024")], "hvac", "q3400a1024", null, "options:"],
  [[A("We carry the Rheem 62-102635-81 control board."), U("igniter")], "hvac", "igni", null, "equipment is"],
  [[U("I have a Lennox furnace"), A("ok"), U("igniter")], "hvac", "igni", null, "equipment is"],
  [[U("I have a York projector"), A("ok"), U("SP-LAMP-024")], "lamp", "sp-lamp-024", null, "options:"],
];
for (const [turns, tool, want, mustSay, mustNot] of CONVS) {
  const ctx = await mod.__ctx(turns, { tool });
  const titles = (ctx.text.match(/^- .*?(?= \|)/gm) || []).map((t) => t.slice(2));
  const low = ctx.text.toLowerCase();
  const ok = (want === null ? titles.length === 0 : titles.length > 0 && titles[0].toLowerCase().includes(want)) && (!mustSay || low.includes(mustSay)) && (!mustNot || !low.includes(mustNot));
  if (!ok) fail += 1;
  console.log(`${ok ? "PASS" : "FAIL"}  [${tool}] ${turns.map((t) => t.content || "(photo)").join(" > ").slice(0, 70).padEnd(70)} -> ${titles.length ? titles.slice(0, 2).join(" ; ") : (low.match(/options: .*/) || ["(nothing shown)"])[0]}`);
}
console.log(fail ? `${fail} FAILED` : "ALL PASS");
fs.unlinkSync(tmp); process.exit(fail ? 1 : 0);
