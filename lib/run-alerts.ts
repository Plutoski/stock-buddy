// Checks gap alerts against live prices and saves what changed. Used by the 10-minute schedule
// (all alerts) and when a browser opens the app (only that browser's alerts).
import { evaluate, type GapAlert } from "./alerts.ts";
import { getStocks } from "./stocks.ts";
import { getLivePrices } from "./quote.ts";
import { putAlert, deleteAlert } from "./store.ts";

export async function checkAlerts(alerts: GapAlert[], now = Date.now()): Promise<{ alerts: GapAlert[]; fired: number; expired: number }> {
  const watching = new Set(alerts.filter((a) => !a.fired).map((a) => a.token.toLowerCase()));
  const { stocks, source } = await getStocks();
  // With sample data there are no live prices, so nothing can fire. Expiry still runs.
  const prices = source === "live" && watching.size
    ? await getLivePrices(stocks.filter((s) => watching.has(s.address.toLowerCase())))
    : [];
  const { fired, expired } = evaluate(alerts, new Map(prices.map((p) => [p.address.toLowerCase(), p])), now);
  await Promise.all([
    ...fired.map(putAlert),
    ...alerts.filter((a) => expired.includes(a.id)).map((a) => deleteAlert(a.device, a.id)),
  ]);
  const byId = new Map(fired.map((a) => [a.id, a]));
  return {
    alerts: alerts.filter((a) => !expired.includes(a.id)).map((a) => byId.get(a.id) ?? a),
    fired: fired.length,
    expired: expired.length,
  };
}
