import { NextResponse } from "next/server";
import { storeConfigured, allAlerts, tryLock } from "@/lib/store.ts";
import { checkAlerts } from "@/lib/run-alerts.ts";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

// GET /api/alerts/check: check every gap alert against live prices once.
// The GitHub Actions schedule (.github/workflows/find-trades.yml) calls this every 10 minutes,
// so alerts keep being watched after their owners close the page. A lock allows one run a minute.
export async function GET() {
  if (!storeConfigured()) return NextResponse.json({ ran: false, reason: "storage not configured" });
  try {
    if (!(await tryLock("alerts", 55))) return NextResponse.json({ ran: false, reason: "already ran recently" });
    const all = await allAlerts();
    const { fired, expired } = await checkAlerts(all);
    return NextResponse.json({ ran: true, alerts: all.length, fired, expired }, { headers: { "cache-control": "no-store" } });
  } catch (e) {
    console.error("[alerts] check failed", e);
    return NextResponse.json({ ran: false, reason: "check failed" }, { status: 502 });
  }
}
