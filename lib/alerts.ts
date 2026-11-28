// Gap alerts: "tell me when the price on Base is close to the official price, and have a buy ready".
// Stock Buddy checks every alert on a schedule (every 10 minutes) and whenever its owner opens the app,
// so it keeps watching after the page is closed. An alert only PREPARES a buy. The user still approves it.
// Pure functions only, so the server, the browser and the tests share one set of rules.
import type { LivePrice } from "./pricing.ts";
import type { Stock } from "./types.ts";
import { findStock } from "./intent.ts";

export interface GapAlert {
  id: string;
  /** Random id this browser made for itself. There are no accounts. */
  device: string;
  token: `0x${string}`;
  ticker: string;
  /** Fire when the gap is at or below this many percent (0.5 means "at most 0.5% above official"). */
  maxGap: number;
  /** Size of the buy to prepare, in USDC. */
  usdc: number;
  createdAt: number;
  fired?: { at: number; gap: number; price: number };
}

export const MAX_GAP_CHOICES = [0, 0.5, 1, 2] as const;
export const USDC_CHOICES = [5, 10, 25] as const;
export const MAX_ALERTS_PER_DEVICE = 5;
/** An alert that never fires is dropped after a week, and so is a fired one nobody looked at. */
export const ALERT_TTL_MS = 7 * 86_400_000;

export const isDeviceId = (v: unknown): v is string => typeof v === "string" && /^[0-9a-f]{32}$/.test(v);
export const isAlertId = (v: unknown): v is string => typeof v === "string" && /^[0-9a-f]{12}$/.test(v);

export type NewAlert = Pick<GapAlert, "device" | "token" | "ticker" | "maxGap" | "usdc">;

/** Check a create request from the browser. Only stocks with an official price can have an alert. */
export function parseNewAlert(body: unknown, stocks: Stock[]): { ok: true; value: NewAlert } | { ok: false; error: string } {
  const b = (body ?? {}) as Record<string, unknown>;
  if (!isDeviceId(b.device)) return { ok: false, error: "This browser's id is missing. Reload the page and try again." };
  const stock = typeof b.token === "string" ? stocks.find((s) => s.address.toLowerCase() === (b.token as string).toLowerCase()) : undefined;
  if (!stock) return { ok: false, error: "That isn't a Coinbase tokenized stock on Base." };
  if (stock.navPrice === undefined) return { ok: false, error: `${stock.ticker} has no official price, so there's no gap to watch.` };
  if (!MAX_GAP_CHOICES.includes(b.maxGap as (typeof MAX_GAP_CHOICES)[number])) return { ok: false, error: "Choose a gap limit of 0%, 0.5%, 1% or 2%." };
  if (!USDC_CHOICES.includes(b.usdc as (typeof USDC_CHOICES)[number])) return { ok: false, error: "Choose a buy of $5, $10 or $25." };
  return { ok: true, value: { device: b.device, token: stock.address, ticker: stock.ticker, maxGap: b.maxGap as number, usdc: b.usdc as number } };
}

export const isWatching = (a: GapAlert) => !a.fired;
export const isExpired = (a: GapAlert, now: number) => now - (a.fired?.at ?? a.createdAt) > ALERT_TTL_MS;
export const firesAt = (gap: number | undefined, maxGap: number) => gap !== undefined && Number.isFinite(gap) && gap <= maxGap;

/** Decide what changes: alerts whose gap is now within the limit fire, and old alerts expire. */
export function evaluate(alerts: GapAlert[], prices: Map<string, LivePrice>, now: number): { fired: GapAlert[]; expired: string[] } {
  const fired: GapAlert[] = [];
  const expired: string[] = [];
  for (const a of alerts) {
    if (isExpired(a, now)) { expired.push(a.id); continue; }
    if (!isWatching(a)) continue;
    const p = prices.get(a.token.toLowerCase());
    if (p && firesAt(p.gapPct, a.maxGap)) fired.push({ ...a, fired: { at: now, gap: p.gapPct!, price: p.tradingPrice } });
  }
  return { fired, expired };
}

/** "at most 1% above the official price", in plain words. */
export function limitLabel(maxGap: number): string {
  return maxGap === 0 ? "at or below the official price" : `at most ${maxGap}% above the official price`;
}

export function signedPct(gap: number): string {
  return `${gap > 0 ? "+" : gap < 0 ? "−" : ""}${Math.abs(gap).toFixed(1)}%`;
}

// ---- Chat: "alert me when NVDA is within 1%", "watch tesla", "tell me when the apple gap is under 0.5%" ----
const ALERT_WORDS = /\b(alert|alerts|notify|ping|watch|tell me when|let me know when|remind me when)\b/i;

/** The limit the user typed, rounded to the nearest choice we offer (0.5% if they named none). */
export function alertLimitFromText(text: string): number {
  const m = text.match(/(\d+(?:\.\d+)?)\s*(%|percent\b|per cent\b)/i);
  if (!m) return /\b(in line|matches|same as|equal|below official|under official)\b/i.test(text) ? 0 : 0.5;
  const want = Number(m[1]);
  return MAX_GAP_CHOICES.reduce((best, c) => (Math.abs(c - want) < Math.abs(best - want) ? c : best), 0.5 as number);
}

export function alertUsdcFromText(text: string): number {
  const m = text.match(/\$\s*(\d+)/);
  const want = m ? Number(m[1]) : 5;
  return USDC_CHOICES.reduce((best, c) => (Math.abs(c - want) < Math.abs(best - want) ? c : best), 5 as number);
}

const STRONG = /\b(alert|alerts|notify|ping|watch)\b/i;
const ABOUT_GAP = /\b(gap|official|price|within|under|below|cheaper|close to)\b|%|\bper ?cent\b/i;

export type AlertRequest = { kind: "alert"; stock: Stock; maxGap: number; usdc: number } | { kind: "alert-no-stock" };

/** Read an alert request from the chat. "Tell me when the market opens" is not one: it names no stock and no gap. */
export function parseAlertRequest(text: string, stocks: Stock[], contextStock?: Stock): AlertRequest | null {
  if (!ALERT_WORDS.test(text) || !(STRONG.test(text) || ABOUT_GAP.test(text))) return null;
  const stock = findStock(text, stocks) ?? (ABOUT_GAP.test(text) || /\b(it|this)\b/i.test(text) ? contextStock : undefined);
  if (stock) return { kind: "alert", stock, maxGap: alertLimitFromText(text), usdc: alertUsdcFromText(text) };
  return ABOUT_GAP.test(text) ? { kind: "alert-no-stock" } : null;
}
