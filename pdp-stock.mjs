// Product page "Check live stock" (2026-12-07). The theme's product page calls these two
// routes; the wording lives in the theme, so the answers here are data only.
//
//   POST /api/pdp-stock-check  {"handle"}          -> {state, count, checkedAt, alertOffer}
//   POST /api/pdp-stock-alert  {"handle","email"}  -> {ok:true} | {ok:false, error}
//
// One item, the same code path as the finder's "Check real-time stock" button
// (stock-check.mjs runStockCheck): the product is looked up again server-side, the same
// vendor gate, the same cart-service read, the same pack math, the same per-minute and
// daily limits. The supplier is never in a response.
//
// The alert is not a separate email system: it writes one CRM chat row in its own PDP-
// session carrying the shopper's email and the out_of_stock SKU reading, and the CRM's
// back-in-stock sweep (nesh-crm back-in-stock.mjs) enrolls it by SKU and sends ONE email
// when the store has it again.
//
// Test mode: "test": true in either body. The check still reads live stock (and counts
// toward the limits) but writes no CRM row; the alert runs every gate (email, rate limit,
// out-of-stock) and answers as it would, but writes no CRM row, so nothing is enrolled.
import { randomUUID } from "node:crypto";
import { runStockCheck, stockCheckRejection, stockCheckSummary, unitsAvailable, etTime } from "./stock-check.mjs";

export const PDP_CHECK_PATH = "/api/pdp-stock-check";
export const PDP_ALERT_PATH = "/api/pdp-stock-alert";
export const PDP_PATHS = new Set([PDP_CHECK_PATH, PDP_ALERT_PATH]);

// The storefront only. Any other origin gets no CORS header (and a POST from one is refused).
export const PDP_ORIGINS = new Set([
  "https://newenglandsupplyhouse.com",
  "https://www.newenglandsupplyhouse.com",
  "https://hgwaiq-dh.myshopify.com"
]);

// Headers for a response to `origin`: the allow headers only for an allowed origin.
export function pdpCorsHeaders(origin, preflight = false) {
  const headers = { Vary: "Origin" };
  if (origin && PDP_ORIGINS.has(origin)) {
    headers["Access-Control-Allow-Origin"] = origin;
    if (preflight) {
      headers["Access-Control-Allow-Methods"] = "POST, OPTIONS";
      headers["Access-Control-Allow-Headers"] = "Content-Type";
      headers["Access-Control-Max-Age"] = "600";
    }
  }
  return headers;
}

// A browser call from some other site (no Origin = curl / server-to-server, allowed).
export const pdpOriginRefused = (origin) => !!origin && !PDP_ORIGINS.has(origin);

const HANDLE = /^[a-z0-9][a-z0-9-]{0,254}$/;
// Deliberately plain: something@domain.tld, no spaces, at most 254 characters.
const EMAIL = /^[A-Za-z0-9._%+-]{1,64}@(?:[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?\.)+[A-Za-z]{2,24}$/;
export const validEmail = (email) => typeof email === "string" && email.length <= 254 && EMAIL.test(email);
export const validHandle = (handle) => typeof handle === "string" && HANDLE.test(handle);

// The customer-facing reading of one row. A count only for an HVAC warehouse read that
// carried one (unitsAvailable: the pack math); lamps say only in or out, so null. Never a
// number for out_of_stock or unknown.
export function pdpReading(row) {
  const state = row && (row.state === "in_stock" || row.state === "out_of_stock") ? row.state : "unknown";
  const count = state === "in_stock" && row.supplier === "metropac" ? unitsAvailable(row) : null;
  return { state, count, checkedAt: etTime(row?.checkedAt || null), alertOffer: state === "out_of_stock" };
}

// Out-of-stock reads from the product page, so the alert that follows a few seconds later
// needs no second supplier read. handle -> { row, at }.
const OUT_TTL_MS = 2 * 60 * 60 * 1000;
const recentOut = new Map();
function rememberOut(row, now) {
  if (recentOut.size > 2000) recentOut.clear();
  recentOut.set(row.handle, { row, at: now });
}
function recentOutRow(handle, now) {
  const hit = recentOut.get(handle);
  if (!hit) return null;
  if (now - hit.at > OUT_TTL_MS) { recentOut.delete(handle); return null; }
  return hit.row;
}

// Alert sign-ups per IP: separate from the stock-read limits.
const alertTaps = new Map(); // ip -> [timestamps]
export function alertRejected(ip, now = Date.now(), env = process.env) {
  const limit = Number(env.PDP_ALERT_PER_10MIN) || 5;
  const taps = (alertTaps.get(ip) || []).filter((t) => now - t < 10 * 60_000);
  if (taps.length >= limit) return true;
  taps.push(now);
  alertTaps.set(ip, taps);
  if (alertTaps.size > 5000) alertTaps.clear();
  return false;
}

const link = (row) => `[${String(row.title || row.handle).replace(/[[\]]/g, "")}](${row.url})`;
const newSession = () => `PDP-${randomUUID()}`;

// Internal CRM wording only (never shown to the shopper). Always links the product, so the
// CRM's gap report and finder auto-fix never read a product-page row as "found nothing".
function checkLogAnswer(row, reading) {
  const what = reading.state === "in_stock"
    ? `In stock — ${reading.count != null ? `${reading.count} available` : "confirmed"}`
    : reading.state === "out_of_stock" ? "Not in stock right now (alert offered)" : "Couldn't get a live reading";
  return `${what}: ${link(row)} (checked ${reading.checkedAt} on the product page)`;
}

// deps: { run, reject, now, env } — swapped by the offline test.
// Returns { body, log } — log is the CRM row to write, or null.
export async function pdpStockCheck({ handle, ip, test = false }, deps = {}) {
  const { run = runStockCheck, reject = stockCheckRejection, now = Date.now(), env = process.env } = deps;
  const h = String(handle || "").trim().toLowerCase();
  if (!validHandle(h)) return { body: pdpReading(null), log: null };
  // Same limits as the finder's button: per-minute per IP, and one read toward the day's cap.
  if (reject(ip, 1, env)) return { body: pdpReading(null), log: null };

  let rows = [];
  try {
    ({ rows } = await run([h], env));
  } catch {
    rows = [];
  }
  const row = rows.find((r) => r.handle === h) || rows[0] || null;
  const body = pdpReading(row);
  if (row && body.state === "out_of_stock") rememberOut(row, now);
  // No product found: nothing to log against (and no link to show the CRM).
  const log = row && !test ? {
    sessionId: newSession(),
    question: `[Product page stock check] ${row.title || h}`,
    answer: checkLogAnswer(row, body),
    usedTools: stockCheckSummary([row])
  } : null;
  return { body, log };
}

export async function pdpStockAlert({ handle, email, ip, test = false }, deps = {}) {
  const { run = runStockCheck, reject = stockCheckRejection, now = Date.now(), env = process.env } = deps;
  const h = String(handle || "").trim().toLowerCase();
  const address = String(email || "").trim().toLowerCase();
  if (!validEmail(address)) return { body: { ok: false, error: "Please enter a valid email address." }, log: null };
  if (!validHandle(h)) return { body: { ok: false, error: "We couldn't find that item." }, log: null };
  if (alertRejected(ip, now, env)) return { body: { ok: false, error: "Too many requests. Please try again in a few minutes." }, log: null };

  // Only an item that just read out of stock, or is out of stock now (a fresh read, under
  // the same limits as a check). An in-stock or unreadable item gets no alert.
  let row = recentOutRow(h, now);
  if (!row) {
    if (reject(ip, 1, env)) return { body: { ok: false, error: "Please try again in a few minutes." }, log: null };
    let rows = [];
    try {
      ({ rows } = await run([h], env));
    } catch {
      rows = [];
    }
    const fresh = rows.find((r) => r.handle === h) || null;
    if (!fresh) return { body: { ok: false, error: "We couldn't find that item." }, log: null };
    if (fresh.state === "in_stock") return { body: { ok: false, error: "This item is in stock right now." }, log: null };
    if (fresh.state !== "out_of_stock") return { body: { ok: false, error: "We couldn't confirm stock just now. Please try again in a minute." }, log: null };
    rememberOut(fresh, now);
    row = fresh;
  }
  // The CRM pins the product by SKU; without one there is nothing it could watch.
  if (!row.sku) return { body: { ok: false, error: "We couldn't set an alert for this item." }, log: null };

  const log = test ? null : {
    sessionId: newSession(),
    question: `[Product page stock check] Back-in-stock alert: ${row.title || h} — ${address}`,
    answer: `Back-in-stock alert set for ${link(row)}: one email when it's back in stock.`,
    usedTools: stockCheckSummary([{ ...row, state: "out_of_stock" }])
  };
  return { body: { ok: true }, log };
}

// Offline test hook: forget remembered reads and alert taps.
export function _resetPdpState() {
  recentOut.clear();
  alertTaps.clear();
}
