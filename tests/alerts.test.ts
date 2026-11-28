import { test } from "node:test";
import assert from "node:assert/strict";
import { evaluate, parseNewAlert, parseAlertRequest, isExpired, ALERT_TTL_MS, type GapAlert } from "../lib/alerts.ts";
import type { LivePrice } from "../lib/pricing.ts";
import type { Stock } from "../lib/types.ts";

const mk = (ticker: string, name: string, navPrice?: number) =>
  ({ address: "0x" + ticker.padEnd(40, "0").slice(0, 40), symbol: ticker + "c", ticker, name, decimals: 8, multiplier: 1, navPrice, pausedFeatures: [] }) as unknown as Stock;
const NVDA = mk("NVDA", "NVIDIA Corporation", 180);
const TSLA = mk("TSLA", "Tesla, Inc.", 400);
const NEW = mk("XYZ", "New Listing Inc.");
const stocks = [NVDA, TSLA, NEW];
const device = "a".repeat(32);
const now = 1_800_000_000_000;

const alert = (over: Partial<GapAlert> = {}): GapAlert =>
  ({ id: "000000000001", device, token: NVDA.address, ticker: "NVDA", maxGap: 1, usdc: 5, createdAt: now - 60_000, ...over });
const price = (gapPct: number | undefined, s = NVDA): Map<string, LivePrice> =>
  new Map([[s.address.toLowerCase(), { address: s.address, tradingPrice: 181, officialPrice: 180, gapPct, checkedAt: "" }]]);

test("an alert fires when the gap falls to its limit or below", () => {
  for (const gap of [1, 0.4, 0, -2]) {
    const { fired } = evaluate([alert()], price(gap), now);
    assert.equal(fired.length, 1, `gap ${gap}`);
    assert.deepEqual(fired[0].fired, { at: now, gap, price: 181 });
  }
});

test("an alert keeps watching while the gap is above its limit, or with no live price", () => {
  assert.equal(evaluate([alert()], price(1.01), now).fired.length, 0);
  assert.equal(evaluate([alert()], price(undefined), now).fired.length, 0);
  assert.equal(evaluate([alert()], new Map(), now).fired.length, 0);
});

test("a fired alert doesn't fire again", () => {
  const done = alert({ fired: { at: now - 1000, gap: 0.2, price: 180.4 } });
  assert.equal(evaluate([done], price(0), now).fired.length, 0);
});

test("alerts expire a week after they were set, or a week after they fired", () => {
  const old = alert({ createdAt: now - ALERT_TTL_MS - 1 });
  assert.deepEqual(evaluate([old], price(0), now), { fired: [], expired: [old.id] });
  assert.equal(isExpired(alert({ createdAt: now - ALERT_TTL_MS - 1, fired: { at: now - 5000, gap: 0, price: 1 } }), now), false);
});

test("creating an alert checks every field", () => {
  const ok = parseNewAlert({ device, token: NVDA.address.toUpperCase().replace("0X", "0x"), maxGap: 0.5, usdc: 10 }, stocks);
  assert.deepEqual(ok, { ok: true, value: { device, token: NVDA.address, ticker: "NVDA", maxGap: 0.5, usdc: 10 } });
  const bad = (b: object) => { const r = parseNewAlert({ device, token: NVDA.address, maxGap: 1, usdc: 5, ...b }, stocks); return r.ok ? "ok" : r.error; };
  assert.match(bad({ device: "nope" }), /id is missing/);
  assert.match(bad({ token: "0x" + "9".repeat(40) }), /isn't a Coinbase tokenized stock/);
  assert.match(bad({ token: NEW.address }), /no official price/);
  assert.match(bad({ maxGap: 3 }), /gap limit/);
  assert.match(bad({ maxGap: "1" }), /gap limit/);
  assert.match(bad({ usdc: 100 }), /\$5, \$10 or \$25/);
  assert.equal(parseNewAlert(null, stocks).ok, false);
});

const ask = (t: string, ctx?: Stock) => {
  const r = parseAlertRequest(t, stocks, ctx);
  return r === null ? null : r.kind === "alert" ? `${r.stock.ticker}:${r.maxGap}:${r.usdc}` : r.kind;
};

test("chat alert requests", () => {
  assert.equal(ask("Alert me when NVDA is within 1%"), "NVDA:1:5");
  assert.equal(ask("watch tesla"), "TSLA:0.5:5");
  assert.equal(ask("tell me when the nvidia gap is under 0.5% and get $10 ready"), "NVDA:0.5:10");
  assert.equal(ask("notify me when TSLA matches the official price"), "TSLA:0:5");
  assert.equal(ask("let me know when NVDA is 0.7% above official"), "NVDA:0.5:5");
  assert.equal(ask("alert me when it is within 2%", TSLA), "TSLA:2:5");
  assert.equal(ask("alert me when the gap is under 1%"), "alert-no-stock");
});

test("questions that only sound like alerts are left to the other answers", () => {
  assert.equal(ask("tell me when the market opens"), null);
  assert.equal(ask("tell me when the market opens", TSLA), null);
  assert.equal(ask("buy $5 of NVDA"), null);
  assert.equal(ask("what is the price of NVDA?"), null);
});
