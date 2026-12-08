// Offline checks for the product page "Check live stock" routes (pdp-stock.mjs): the
// response contract, the count rules, CORS, the limits, the CRM rows, and test mode.
// Nothing live is read: the stock read and the limits are stubbed. Run from scripts/:
// node pdp-stock-test.mjs
import assert from "node:assert/strict";
import {
  pdpReading, pdpStockCheck, pdpStockAlert, pdpCorsHeaders, pdpOriginRefused, validEmail, _resetPdpState
} from "../pdp-stock.mjs";
import { stockCheckRejection } from "../stock-check.mjs";

let n = 0;
const ok = (name) => { n += 1; console.log(`ok ${n} - ${name}`); };
const at = "2026-12-07T21:42:00.000Z"; // 4:42 PM ET
const row = (over = {}) => ({
  handle: "amtrol-700-30-air-vent", title: "Amtrol 700-30 Air Vent",
  url: "https://newenglandsupplyhouse.com/products/amtrol-700-30-air-vent",
  sku: "91", state: "in_stock", onHand: 47, perUnit: 1, supplier: "metropac", checkedAt: at, ...over
});
const lamp = (over = {}) => row({ handle: "elplp97-a", title: "Epson ELPLP97 Lamp", url: "https://newenglandsupplyhouse.com/products/elplp97-a", sku: "ELPLP97-A", onHand: null, supplier: "jtx", ...over });
const KEYS = ["state", "count", "checkedAt", "alertOffer"];
const leaks = (obj) => /metropac|jasper|jtx|\bpli\b/i.test(JSON.stringify(obj));
// A stub read that records what it was asked.
const stub = (rows) => { const calls = []; const run = async (handles) => { calls.push(handles); return { rows: rows.map((r) => ({ ...r })) }; }; run.calls = calls; return run; };
const allow = () => null;
const deny = () => "Live stock checks are paused for today.";

// 1. HVAC read: exact contract shape, the count, the time, no supplier.
{
  _resetPdpState();
  const run = stub([row()]);
  const { body, log } = await pdpStockCheck({ handle: "Amtrol-700-30-Air-Vent", ip: "a" }, { run, reject: allow });
  assert.deepEqual(Object.keys(body), KEYS);
  assert.deepEqual(body, { state: "in_stock", count: 47, checkedAt: "4:42 PM ET", alertOffer: false });
  assert.deepEqual(run.calls, [["amtrol-700-30-air-vent"]], "one handle, lowercased");
  assert.ok(!leaks(body), "supplier leaked");
  ok("in-stock HVAC read: count, ET time, no alert, no supplier");
}

// 2. Pack math: 47 supplier units at 10 per pack = 4.
{
  const { body } = await pdpStockCheck({ handle: "amtrol-700-30-air-vent", ip: "a" }, { run: stub([row({ perUnit: 10 })]), reject: allow });
  assert.equal(body.count, 4);
  ok("pack listing counts packs");
}

// 3. Lamp: in stock, count null (the supplier only says in or out).
{
  const { body } = await pdpStockCheck({ handle: "elplp97-a", ip: "a" }, { run: stub([lamp()]), reject: allow });
  assert.deepEqual(body, { state: "in_stock", count: null, checkedAt: "4:42 PM ET", alertOffer: false });
  // Even if a lamp reading ever carried a number, no count is shown for it.
  const odd = await pdpStockCheck({ handle: "elplp97-a", ip: "a" }, { run: stub([lamp({ onHand: 12 })]), reject: allow });
  assert.equal(odd.body.count, null);
  ok("lamp: in stock, count null");
}

// 4. Out of stock: no count, alertOffer true. Unknown: no count, no alert.
{
  const out = await pdpStockCheck({ handle: "amtrol-700-30-air-vent", ip: "a" }, { run: stub([row({ state: "out_of_stock", onHand: 0 })]), reject: allow });
  assert.deepEqual({ ...out.body, checkedAt: "" }, { state: "out_of_stock", count: null, checkedAt: "", alertOffer: true });
  const unk = await pdpStockCheck({ handle: "amtrol-700-30-air-vent", ip: "a" }, { run: stub([row({ state: "unknown", onHand: null, reason: "busy", checkedAt: null })]), reject: allow });
  assert.equal(unk.body.state, "unknown");
  assert.equal(unk.body.count, null);
  assert.equal(unk.body.alertOffer, false);
  assert.match(unk.body.checkedAt, /^\d{1,2}:\d{2} [AP]M ET$/);
  ok("out of stock offers the alert; unknown offers nothing; neither has a count");
}

// 5. Over a cap, a bad handle, a product not found, a failed read: unknown, no supplier read, nothing logged.
{
  const run = stub([row()]);
  const capped = await pdpStockCheck({ handle: "amtrol-700-30-air-vent", ip: "a" }, { run, reject: deny });
  assert.equal(capped.body.state, "unknown");
  assert.equal(capped.log, null);
  const bad = await pdpStockCheck({ handle: "../etc/passwd", ip: "a" }, { run, reject: allow });
  assert.equal(bad.body.state, "unknown");
  assert.equal(run.calls.length, 0, "no read over the cap or for a bad handle");
  const none = await pdpStockCheck({ handle: "no-such-thing", ip: "a" }, { run: stub([]), reject: allow });
  assert.equal(none.body.state, "unknown");
  assert.equal(none.log, null, "no product, no CRM row");
  const boom = await pdpStockCheck({ handle: "amtrol-700-30-air-vent", ip: "a" }, { run: async () => { throw new Error("down"); }, reject: allow });
  assert.equal(boom.body.state, "unknown");
  ok("cap / bad handle / not found / failed read -> unknown");
}

// 6. The real limiter: the per-minute tap limit and the daily cap both apply to a product-page read.
{
  const env = { STOCK_CHECK_PER_MIN: "2", STOCK_CHECK_DAILY_CAP: "1000" };
  const run = stub([row()]);
  const states = [];
  for (let i = 0; i < 3; i += 1) states.push((await pdpStockCheck({ handle: "amtrol-700-30-air-vent", ip: "pdp-limit-ip" }, { run, env })).body.state);
  assert.deepEqual(states, ["in_stock", "in_stock", "unknown"]);
  assert.equal(run.calls.length, 2);
  assert.equal(stockCheckRejection("pdp-limit-ip", 1, env) !== null, true, "the same per-IP budget as the finder button");
  ok("existing per-minute limit applies (shared with the finder button)");
}

// 7. CRM row: PDP- session, product-page marker, the raw reading, a product link; test mode writes none.
{
  const { log } = await pdpStockCheck({ handle: "amtrol-700-30-air-vent", ip: "b" }, { run: stub([row()]), reject: allow });
  assert.match(log.sessionId, /^PDP-[0-9a-f-]{36}$/);
  assert.equal(log.question, "[Product page stock check] Amtrol 700-30 Air Vent");
  assert.equal(log.usedTools, "stock-check 91=in_stock(47) metropac");
  assert.ok(log.answer.includes("(https://newenglandsupplyhouse.com/products/amtrol-700-30-air-vent)"), log.answer);
  assert.ok(log.answer.startsWith("In stock — 47 available"), log.answer);
  const t = await pdpStockCheck({ handle: "amtrol-700-30-air-vent", ip: "b", test: true }, { run: stub([row()]), reject: allow });
  assert.equal(t.log, null);
  assert.equal(t.body.state, "in_stock", "test mode still reads live");
  ok("CRM row is a PDP- session with the product-page marker; test mode writes none");
}

// 8. CORS: the three storefront origins only.
{
  for (const o of ["https://newenglandsupplyhouse.com", "https://www.newenglandsupplyhouse.com", "https://hgwaiq-dh.myshopify.com"]) {
    const h = pdpCorsHeaders(o, true);
    assert.equal(h["Access-Control-Allow-Origin"], o);
    assert.match(h["Access-Control-Allow-Methods"], /POST/);
    assert.match(h["Access-Control-Allow-Headers"], /Content-Type/);
    assert.equal(pdpOriginRefused(o), false);
  }
  for (const o of ["https://evil.example", "http://newenglandsupplyhouse.com", "https://newenglandsupplyhouse.com.evil.example", "https://other.myshopify.com", "null"]) {
    assert.equal(pdpCorsHeaders(o, true)["Access-Control-Allow-Origin"], undefined, o);
    assert.equal(pdpOriginRefused(o), true, o);
  }
  assert.equal(pdpOriginRefused(""), false, "no Origin (curl) is not a browser call from another site");
  assert.equal(pdpCorsHeaders("").Vary, "Origin");
  ok("CORS allows exactly the storefront origins");
}

// 9. Email validation.
{
  for (const e of ["pat@example.com", "a.b+c@sub.example.co"]) assert.ok(validEmail(e), e);
  for (const e of ["", "pat", "pat@", "@example.com", "pat@example", "pat @example.com", "pat@exa mple.com", `${"a".repeat(250)}@x.com`, "a@b.c"]) assert.ok(!validEmail(e), e);
  ok("email validation");
}

// 10. Alert after an out-of-stock read: no second supplier read; the CRM row carries the email and SKU reading.
{
  _resetPdpState();
  await pdpStockCheck({ handle: "amtrol-700-30-air-vent", ip: "c" }, { run: stub([row({ state: "out_of_stock", onHand: 0 })]), reject: allow });
  const run = stub([row()]);
  const { body, log } = await pdpStockAlert({ handle: "amtrol-700-30-air-vent", email: " Pat@Example.com ", ip: "c" }, { run, reject: allow });
  assert.deepEqual(body, { ok: true });
  assert.equal(run.calls.length, 0, "the earlier out read is used");
  assert.match(log.sessionId, /^PDP-/);
  // The CRM sweep (nesh-crm back-in-stock.mjs) needs: the prefix, an email in the question, SKU=out_of_stock in used_tools.
  assert.ok(log.question.startsWith("[Product page stock check] "), log.question);
  assert.ok(log.question.includes("pat@example.com"), log.question);
  assert.match(log.usedTools, /(?:^|[\s,])91=out_of_stock\b/);
  assert.ok(log.answer.includes("/products/amtrol-700-30-air-vent)"), log.answer);
  assert.ok(!leaks(body));
  ok("alert after an out read enrolls through a PDP- CRM row");
}

// 11. Alert with no remembered read: a fresh read decides. In stock -> refused; out -> ok; unknown -> refused.
{
  _resetPdpState();
  const inNow = await pdpStockAlert({ handle: "amtrol-700-30-air-vent", email: "pat@example.com", ip: "d" }, { run: stub([row()]), reject: allow });
  assert.equal(inNow.body.ok, false);
  assert.equal(inNow.log, null);
  const unk = await pdpStockAlert({ handle: "amtrol-700-30-air-vent", email: "pat@example.com", ip: "d" }, { run: stub([row({ state: "unknown", onHand: null })]), reject: allow });
  assert.equal(unk.body.ok, false);
  const soldOut = await pdpStockAlert({ handle: "amtrol-700-30-air-vent", email: "pat@example.com", ip: "d" }, { run: stub([row({ state: "out_of_stock", reason: "not_for_sale_on_store", onHand: null, supplier: null })]), reject: allow });
  assert.equal(soldOut.body.ok, true);
  assert.match(soldOut.log.usedTools, /^stock-check 91=out_of_stock /);
  const capped = await pdpStockAlert({ handle: "elplp97-a", email: "pat@example.com", ip: "d2" }, { run: stub([lamp({ state: "out_of_stock" })]), reject: deny });
  assert.equal(capped.body.ok, false, "a fresh read is under the same limits");
  ok("alert only for an item out of stock now");
}

// 12. Bad email / handle refused before any read; per-IP alert limit; test mode enrolls nothing.
{
  _resetPdpState();
  const run = stub([row({ state: "out_of_stock" })]);
  assert.equal((await pdpStockAlert({ handle: "amtrol-700-30-air-vent", email: "nope", ip: "e" }, { run, reject: allow })).body.ok, false);
  assert.equal((await pdpStockAlert({ handle: "Bad Handle!", email: "pat@example.com", ip: "e" }, { run, reject: allow })).body.ok, false);
  assert.equal(run.calls.length, 0);
  const t = await pdpStockAlert({ handle: "amtrol-700-30-air-vent", email: "pat@example.com", ip: "e", test: true }, { run, reject: allow });
  assert.deepEqual(t.body, { ok: true });
  assert.equal(t.log, null, "test mode writes no CRM row");
  const env = { PDP_ALERT_PER_10MIN: "3" };
  const results = [];
  for (let i = 0; i < 4; i += 1) results.push((await pdpStockAlert({ handle: "amtrol-700-30-air-vent", email: "pat@example.com", ip: "f" }, { run, reject: allow, env })).body.ok);
  assert.deepEqual(results, [true, true, true, false]);
  ok("bad input refused before reading; per-IP alert limit; test mode enrolls nothing");
}

console.log(`\n${n} checks passed`);
