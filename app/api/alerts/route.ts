import { NextRequest, NextResponse } from "next/server";
import { randomBytes } from "node:crypto";
import { limit } from "@/lib/ratelimit.ts";
import { getStocks } from "@/lib/stocks.ts";
import { storeConfigured, listAlerts, putAlert, deleteAlert, countAllAlerts } from "@/lib/store.ts";
import { checkAlerts } from "@/lib/run-alerts.ts";
import { isDeviceId, isAlertId, parseNewAlert, MAX_ALERTS_PER_DEVICE, type GapAlert } from "@/lib/alerts.ts";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

const MAX_ALERTS_TOTAL = 2000;
const noStore = { "cache-control": "no-store" };
const err = (error: string, status: number) => NextResponse.json({ error }, { status, headers: noStore });

// GET /api/alerts?device=…  -> this browser's alerts, checked against live prices first
export async function GET(req: NextRequest) {
  if (!storeConfigured()) return NextResponse.json({ configured: false, alerts: [] }, { headers: noStore });
  const device = req.nextUrl.searchParams.get("device");
  if (!isDeviceId(device)) return err("Missing browser id.", 400);
  const limited = await limit(req, "alerts-read", 30, 60); if (limited) return limited;
  try {
    const mine = await listAlerts(device);
    const { alerts } = mine.length ? await checkAlerts(mine) : { alerts: [] as GapAlert[] };
    return NextResponse.json({ configured: true, alerts }, { headers: noStore });
  } catch (e) {
    console.error("[alerts] read failed", e);
    return err("Couldn't load your alerts right now.", 502);
  }
}

// POST /api/alerts {device, token, maxGap, usdc} -> create an alert
export async function POST(req: NextRequest) {
  if (!storeConfigured()) return err("Alerts aren't set up on this server.", 503);
  const limited = await limit(req, "alerts-write", 10, 600); if (limited) return limited;
  const { stocks, source } = await getStocks();
  if (source !== "live") return err("Live prices are unavailable right now, so alerts can't be set. Try again soon.", 503);
  const parsed = parseNewAlert(await req.json().catch(() => null), stocks);
  if (!parsed.ok) return err(parsed.error, 400);
  try {
    const mine = await listAlerts(parsed.value.device);
    // One alert per stock: setting it again replaces the old one.
    const same = mine.filter((a) => a.token.toLowerCase() === parsed.value.token.toLowerCase());
    if (mine.length - same.length >= MAX_ALERTS_PER_DEVICE) return err(`You can watch up to ${MAX_ALERTS_PER_DEVICE} stocks. Remove an alert first.`, 409);
    if (!same.length && (await countAllAlerts()) >= MAX_ALERTS_TOTAL) return err("Stock Buddy is watching as many alerts as it can. Try again tomorrow.", 503);
    await Promise.all(same.map((a) => deleteAlert(a.device, a.id)));
    const alert: GapAlert = { ...parsed.value, id: randomBytes(6).toString("hex"), createdAt: Date.now() };
    await putAlert(alert);
    return NextResponse.json({ alert }, { status: 201, headers: noStore });
  } catch (e) {
    console.error("[alerts] create failed", e);
    return err("Couldn't save the alert. Try again.", 502);
  }
}

// DELETE /api/alerts?device=…&id=… -> remove one of this browser's alerts
export async function DELETE(req: NextRequest) {
  if (!storeConfigured()) return err("Alerts aren't set up on this server.", 503);
  const device = req.nextUrl.searchParams.get("device");
  const id = req.nextUrl.searchParams.get("id");
  if (!isDeviceId(device) || !isAlertId(id)) return err("Missing browser or alert id.", 400);
  const limited = await limit(req, "alerts-write", 10, 600); if (limited) return limited;
  try {
    await deleteAlert(device, id);
    return NextResponse.json({ ok: true }, { headers: noStore });
  } catch (e) {
    console.error("[alerts] delete failed", e);
    return err("Couldn't remove the alert. Try again.", 502);
  }
}
