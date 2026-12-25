// Lamp reminder sign-up on /pages/lamp-reminder (theme section nesh-lamp-reminder). Jason, 2026-12-21:
// "build the lamp reminder signup". The customer names the projector (or comes from a lamp's own page),
// says when the lamp went in and how much they use it, and leaves an email. This file finds OUR lamp for
// that projector (the Lamp Finder's own list lookup, lamp-list.mjs: no AI, no guessing) and the air filter
// titled for that exact projector, then hands the sign-up to the CRM (lamp-reminders.mjs), which keeps the
// address, works out the date from the lamp's rated hours and sends the emails.
//
// POST /api/lamp-reminder         { model | handle, label, installedOn, lampHours, hoursPerWeek, mode, email, sessionId, test }
// POST /api/lamp-reminder-cancel  { t } from the page's ?cancel= link, or ?t= with the mail client's one-click unsubscribe
// GET  /api/lamp-reminder-cancel?t=  the same, for a mail client that opens the address instead
// Data only; the wording is the theme's. Off switch: LAMP_REMINDER=off (sign-ups refused, cancels still work).
import { LAMP_CODE, answerList, ask, nameWords, splitMaker, titleModel } from "./lamp-list.mjs";

const EMAIL_RE = /^[A-Za-z0-9._%+-]{1,64}@(?:[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?\.)+[A-Za-z]{2,24}$/;
const HANDLE_RE = /^[a-z0-9][a-z0-9-]{0,254}$/;
const TOKEN_RE = /^[A-Za-z0-9_-]{20,40}$/;
const FILTER_TAIL = /\s+(?:compatible\s+|original\s+)*replacement\s+projector\s+air\s+filter\b/i;
const PRODUCT = `id title handle productType availableForSale variants(first:1){ nodes{ availableForSale price{ amount } } }`;

export const reminderOn = () => String(process.env.LAMP_REMINDER || "").toLowerCase() !== "off";
const priceOf = (p) => Number(p?.variants?.nodes?.[0]?.price?.amount) || 0;
const canBuy = (p) => Boolean(p?.availableForSale && p.variants?.nodes?.[0]?.availableForSale && priceOf(p) > 0);
const squash = (toks) => toks.join("");
// The projector a lamp's own title names. A title that names only the lamp's part number ("Epson V13H010L94
// Genuine OEM ...") names no projector: the emails then say "your projector".
const projectorIn = (title) => { const t = titleModel(title); return t && !t.rest.some((w) => LAMP_CODE.test(w)) ? t.label : ""; };

/** The lamp for a projector. { status: ok | soldout | choose | model | none | many, ... } */
export async function matchLamp({ model = "", handle = "" }, { fetchImpl = fetch } = {}) {
  if (handle) {
    if (!HANDLE_RE.test(handle)) return { status: "none" };
    const d = await ask(`query($h:String!){ product(handle:$h){ ${PRODUCT} } }`, { h: handle }, fetchImpl);
    const p = d.product;
    // Only a lamp or bulb listing: the link on a product page passes its own handle.
    if (!p || !/\b(lamp|bulb)\b/i.test(`${p.productType} ${p.title}`) || /air filter/i.test(p.title)) return { status: "none" };
    return { status: canBuy(p) ? "ok" : "soldout", handle: p.handle, title: p.title, price: priceOf(p), fits: projectorIn(p.title) };
  }
  const text = String(model || "").replace(/\s+/g, " ").trim().slice(0, 160);
  if (text.length < 2) return { status: "model" };
  const rows = await answerList(text, { fetchImpl });
  if (rows.length > 1) return { status: "many" };
  const r = rows[0];
  if (!r) return { status: "model" };
  if (r.status === "choose") return { status: "choose", options: r.options };
  if (r.status === "model" || r.status === "none") return { status: r.status };
  // Found by the lamp's part number: the customer's projector is not known, so no projector name and no filter.
  return { status: r.status, handle: r.handle, title: r.title, price: r.price, fits: r.fits || "" };
}

/** The air filter titled for this very projector, maker and model word for word, that can be bought. Else null. */
export async function findFilter(fits, { fetchImpl = fetch } = {}) {
  const want = splitMaker(nameWords(fits));
  if (!want.maker || !want.rest.length || !want.rest.some((t) => /\d/.test(t))) return null;
  const d = await ask(`query($q:String!){ products(first:20, query:$q){ nodes{ ${PRODUCT} } } }`, { q: `${want.maker} ${want.rest.join(" ")} air filter` }, fetchImpl);
  for (const p of d.products?.nodes || []) {
    const cut = String(p.title).match(FILTER_TAIL);
    if (!cut || !canBuy(p)) continue;
    const got = splitMaker(nameWords(p.title.slice(0, cut.index)));
    if (got.maker === want.maker && squash(got.rest) === squash(want.rest)) return { handle: p.handle, title: p.title, price: priceOf(p) };
  }
  return null;
}

// No AI here, so the limit only stops a script: 20 sign-ups an hour from one address.
const hits = new Map();
export function signupRejected(ip, now = Date.now()) {
  const recent = (hits.get(ip) || []).filter((t) => now - t < 3600000);
  if (recent.length >= 20) return true;
  recent.push(now);
  if (hits.size > 5000) hits.clear();
  hits.set(ip, recent);
  return false;
}

const crmHook = (name) => {
  const secret = process.env.CRM_CHATLOG_SECRET;
  if (!secret) return "";
  const base = (process.env.CRM_CHATLOG_URL || "https://nesh-crm.onrender.com/api/hooks/finder-chat").replace("/finder-chat", `/${name}`);
  return `${base}?secret=${encodeURIComponent(secret)}`;
};
async function postCrm(name, body, fetchImpl) {
  const url = crmHook(name);
  if (!url) return { ok: false, reason: "error" };
  const r = await fetchImpl(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(20_000) });
  return r.ok ? r.json().catch(() => ({ ok: false, reason: "error" })) : { ok: false, reason: "error" };
}

/** The whole sign-up. Returns what the page draws. */
export async function lampReminderSignup(body, { fetchImpl = fetch, crmFetch = fetchImpl } = {}) {
  if (!reminderOn()) return { ok: false, reason: "off" };
  const email = String(body?.email || "").trim().toLowerCase();
  if (!EMAIL_RE.test(email) || email.length > 254) return { ok: false, reason: "email" };
  const hoursPerWeek = Number(body?.hoursPerWeek);
  if (!(hoursPerWeek >= 1 && hoursPerWeek <= 168)) return { ok: false, reason: "usage" };
  const mode = ["eco", "normal", "unsure"].includes(body?.mode) ? body.mode : "unsure";
  const lamp = await matchLamp({ model: body?.model, handle: String(body?.handle || "").trim() }, { fetchImpl });
  if (lamp.status !== "ok" && lamp.status !== "soldout") return { ok: false, reason: lamp.status, options: lamp.options };
  const filter = lamp.fits ? await findFilter(lamp.fits, { fetchImpl }).catch(() => null) : null;
  const test = body?.test === true;
  const sessionId = `${test ? "TEST-" : ""}${String(body?.sessionId || "").replace(/^TEST-/, "").slice(0, 100) || `LR-${Date.now().toString(36)}`}`;
  const crm = await postCrm("lamp-reminder", {
    email, sessionId, test, asked: String(body?.model || "").slice(0, 200), fits: lamp.fits, label: String(body?.label || "").slice(0, 60),
    handle: lamp.handle, title: lamp.title, filterHandle: filter?.handle || "", filterTitle: filter?.title || "",
    installedOn: String(body?.installedOn || ""), lampHours: body?.lampHours === "" || body?.lampHours == null ? null : Number(body.lampHours), hoursPerWeek, mode,
    care: body?.care === true,
  }, crmFetch).catch(() => ({ ok: false, reason: "error" }));
  if (!crm.ok) return { ok: false, reason: crm.reason || "error" };
  return {
    ok: true, remindOn: crm.remindOn, endOn: crm.endOn, ratedHours: crm.ratedHours, ratedKnown: crm.ratedKnown, pastDue: crm.pastDue, life: crm.life,
    careOn: crm.careOn || null, careWords: crm.careWords || "",
    lamp: { title: lamp.title, handle: lamp.handle, price: lamp.price, inStock: lamp.status === "ok" }, fits: lamp.fits,
    filter: filter ? { title: filter.title, handle: filter.handle, price: filter.price } : null,
  };
}

/** what = "care": stop only the filter reminders; the lamp reminder stays. "buyer": no more reminders about lamps or
 * filters bought from us (the CRM stops them all for that address). */
export async function lampReminderCancel(token, { fetchImpl = fetch, what = "" } = {}) {
  const t = String(token || "").trim();
  if (!TOKEN_RE.test(t)) return { ok: false };
  const kind = what === "care" || what === "buyer" ? what : "";
  const r = await postCrm("lamp-reminder-cancel", kind ? { token: t, what: kind } : { token: t }, fetchImpl).catch(() => ({ ok: false }));
  return kind ? { ok: Boolean(r.ok), what: kind } : { ok: Boolean(r.ok) };
}
