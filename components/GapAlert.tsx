"use client";

import { useEffect, useRef, useState } from "react";
import type { Stock } from "@/lib/types.ts";
import type { LivePrice } from "@/lib/pricing.ts";
import { MAX_GAP_CHOICES, USDC_CHOICES, firesAt, limitLabel, signedPct, type GapAlert } from "@/lib/alerts.ts";
import { formatUsd } from "@/lib/explain.ts";
import { useAlerts, askToNotify } from "./useAlerts.ts";
import { useOrders } from "./OrderContext.tsx";

const when = (ms: number) => new Date(ms).toLocaleString(undefined, { weekday: "short", hour: "numeric", minute: "2-digit" });
const gapChoiceLabel = (g: number) => (g === 0 ? "At or below" : `${g}% above`);

/** Set, view or remove the gap alert for one stock. Used on the stock page and as a chat reply. */
export function GapAlertSetter({ stock, livePrice, preset, inChat }: {
  stock: Stock; livePrice?: LivePrice; preset?: { maxGap: number; usdc: number }; inChat?: boolean;
}) {
  const { configured, available, alerts, create, remove, error } = useAlerts();
  const { prepare } = useOrders();
  const [maxGap, setMaxGap] = useState(preset?.maxGap ?? 0.5);
  const [usdc, setUsdc] = useState(preset?.usdc ?? 5);
  const mine = alerts.find((a) => a.token.toLowerCase() === stock.address.toLowerCase());
  const gap = livePrice?.gapPct;
  const alreadyThere = firesAt(gap, maxGap);

  if (!configured) {
    return inChat ? <div className="bubble assistant">Gap alerts aren&apos;t switched on here yet.</div> : null;
  }
  if (stock.navPrice === undefined) {
    return inChat ? <div className="bubble assistant">{stock.ticker} has no official price, so there&apos;s no gap for me to watch.</div> : null;
  }
  const Wrap = inChat ? "div" : "section";
  return (
    <Wrap className={inChat ? "bubble assistant trade-card alert-card" : "card alert-card"} aria-label={`Gap alert for ${stock.ticker}`}>
      {inChat ? <p><strong>Watch {stock.ticker} for you</strong></p> : <h2>Gap alert</h2>}
      {!available ? (
        <p className="muted small">Alerts need this browser to keep a small id, and it can&apos;t here. Private browsing can cause this.</p>
      ) : mine ? (
        <MyAlert alert={mine} stock={stock} onRemove={() => remove.mutate(mine.id)} removing={remove.isPending}
          onReview={() => prepare({ side: "buy", stock, usdc: mine.usdc })} />
      ) : (
        <>
          <p className="small">
            Stock Buddy watches {stock.ticker} and gets a buy ready when the price on Base is close to the official price.
            It checks every 10 minutes, even with this page closed. You still review and approve the buy.
          </p>
          {gap !== undefined && <p className="muted small">Right now the gap is {signedPct(gap)}.</p>}
          <fieldset className="choice">
            <legend className="small">Alert me when the price on Base is</legend>
            <div className="chips">
              {MAX_GAP_CHOICES.map((g) => (
                <button key={g} type="button" className={`chip ${maxGap === g ? "chip-on" : ""}`} aria-pressed={maxGap === g} onClick={() => setMaxGap(g)}>{gapChoiceLabel(g)}</button>
              ))}
            </div>
          </fieldset>
          <fieldset className="choice">
            <legend className="small">Then get this buy ready</legend>
            <div className="chips">
              {USDC_CHOICES.map((u) => (
                <button key={u} type="button" className={`chip ${usdc === u ? "chip-on" : ""}`} aria-pressed={usdc === u} onClick={() => setUsdc(u)}>${u}</button>
              ))}
            </div>
          </fieldset>
          {alreadyThere ? (
            <div className="row">
              <p className="small">The gap is already within that limit.</p>
              <button className="btn btn-primary" onClick={() => prepare({ side: "buy", stock, usdc })}>Review ${usdc} buy now</button>
            </div>
          ) : (
            <button className="btn btn-primary" disabled={create.isPending}
              onClick={() => { askToNotify(); create.mutate({ token: stock.address, maxGap, usdc }); }}>
              {create.isPending ? "Setting alert…" : "Set alert"}
            </button>
          )}
        </>
      )}
      {(create.error || remove.error || (error && !alerts.length)) && (
        <p className="error small" role="alert">{(create.error || remove.error || error)!.message}</p>
      )}
    </Wrap>
  );
}

function MyAlert({ alert, stock, onRemove, onReview, removing }: {
  alert: GapAlert; stock: Stock; onRemove: () => void; onReview: () => void; removing: boolean;
}) {
  return alert.fired ? (
    <>
      <p className="alert-fired" role="status">
        Your alert fired {when(alert.fired.at)}. The gap was {signedPct(alert.fired.gap)} and {stock.ticker} traded at {formatUsd(alert.fired.price)} per token. Your ${alert.usdc} buy is ready to review.
      </p>
      <div className="row">
        <button className="btn btn-primary" onClick={onReview}>Review ${alert.usdc} buy</button>
        <button className="btn btn-ghost" onClick={onRemove} disabled={removing}>Dismiss</button>
      </div>
    </>
  ) : (
    <>
      <p className="small">
        Watching {stock.ticker} since {when(alert.createdAt)}. You&apos;ll get a ${alert.usdc} buy ready when the price on Base is {limitLabel(alert.maxGap)}.
      </p>
      <button className="btn btn-ghost" onClick={onRemove} disabled={removing}>{removing ? "Removing…" : "Remove alert"}</button>
    </>
  );
}

/** Fired alerts, shown on every page, plus a notification if the tab is in the background. */
export function FiredAlerts() {
  const { alerts, remove } = useAlerts();
  const { stocks, prepare } = useOrders();
  const fired = alerts.filter((a) => a.fired);
  const seen = useRef<Set<string> | null>(null);
  useEffect(() => {
    if (!seen.current) {
      try { seen.current = new Set(JSON.parse(localStorage.getItem("stockbuddy.alerts.seen") || "[]")); } catch { seen.current = new Set(); }
    }
    let changed = false;
    for (const a of fired) {
      if (seen.current.has(a.id)) continue;
      seen.current.add(a.id); changed = true;
      try {
        if (document.hidden && "Notification" in window && Notification.permission === "granted") {
          new Notification(`${a.ticker}: your gap alert fired`, { body: `The gap is ${signedPct(a.fired!.gap)}. Your $${a.usdc} buy is ready to review in Stock Buddy.`, tag: a.id });
        }
      } catch { /* notifications unsupported */ }
    }
    if (changed) try { localStorage.setItem("stockbuddy.alerts.seen", JSON.stringify([...seen.current].slice(-50))); } catch { /* ignore */ }
  }, [fired]);

  const shown = fired.filter((a) => stocks.some((s) => s.address.toLowerCase() === a.token.toLowerCase()));
  if (!shown.length) return null;
  return (
    <div className="fired-alerts wrap" role="status" aria-live="polite">
      {shown.map((a) => {
        const stock = stocks.find((s) => s.address.toLowerCase() === a.token.toLowerCase())!;
        return (
          <div key={a.id} className="fired-alert">
            <p className="small"><strong>{a.ticker} alert fired.</strong> The gap fell to {signedPct(a.fired!.gap)} {when(a.fired!.at)}. Your ${a.usdc} buy is ready.</p>
            <div className="row">
              <button className="btn btn-primary btn-sm" onClick={() => prepare({ side: "buy", stock, usdc: a.usdc })}>Review buy</button>
              <button className="btn btn-ghost btn-sm" onClick={() => remove.mutate(a.id)} aria-label={`Dismiss the ${a.ticker} alert`}>Dismiss</button>
            </div>
          </div>
        );
      })}
    </div>
  );
}
