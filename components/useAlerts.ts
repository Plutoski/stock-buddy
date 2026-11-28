"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { GapAlert } from "@/lib/alerts.ts";

const DEVICE_KEY = "stockbuddy.device.v1";

/** A random id for this browser, made once. It stands in for an account, so alerts need no sign-up. */
export function deviceId(): string | null {
  try {
    let id = localStorage.getItem(DEVICE_KEY);
    if (!id || !/^[0-9a-f]{32}$/.test(id)) {
      const b = crypto.getRandomValues(new Uint8Array(16));
      id = Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
      localStorage.setItem(DEVICE_KEY, id);
    }
    return id;
  } catch {
    return null; // private mode or storage blocked: alerts are unavailable
  }
}

async function call<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, { ...init, signal: AbortSignal.timeout(25_000) });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error || "Stock Buddy couldn't reach the alert service. Try again.");
  return body as T;
}

/** This browser's gap alerts. Checked against live prices on every load and every minute while open. */
export function useAlerts(enabled = true) {
  const qc = useQueryClient();
  const device = typeof window === "undefined" ? null : deviceId();
  const key = ["alerts", device];
  const q = useQuery<{ configured: boolean; alerts: GapAlert[] }>({
    queryKey: key,
    queryFn: () => call(`/api/alerts?device=${device}`),
    enabled: enabled && !!device,
    refetchInterval: 60_000,
    retry: 1,
  });
  const refresh = () => qc.invalidateQueries({ queryKey: key });
  const create = useMutation({
    mutationFn: (a: { token: string; maxGap: number; usdc: number }) =>
      call<{ alert: GapAlert }>("/api/alerts", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ device, ...a }) }),
    onSuccess: refresh,
  });
  const remove = useMutation({
    mutationFn: (id: string) => call(`/api/alerts?device=${device}&id=${id}`, { method: "DELETE" }),
    onSuccess: refresh,
  });
  return {
    /** False when the server has no storage, so alerts can't work at all. */
    configured: q.data?.configured !== false,
    available: !!device,
    alerts: q.data?.alerts ?? [],
    loading: q.isLoading,
    error: q.error as Error | null,
    create,
    remove,
  };
}

/** Ask once, when the user sets an alert, so a fired alert can show a notification while the tab is in the background. */
export function askToNotify() {
  try { if ("Notification" in window && Notification.permission === "default") void Notification.requestPermission(); } catch { /* unsupported */ }
}
