"use client";
import { useEffect, useMemo, useState } from "react";
import type { Budget } from "./api";

export type SpendPoint = { t: number; v: number };
const KEY = "atlas-spend-log";

/** Cumulative API spend over time.
 *  Uses the backend's per-call log when /api/usage returns `history`; otherwise this browser
 *  records the ledger total each time it changes (kept in localStorage, so it builds up over visits). */
export function useSpendSeries(budget?: Budget | null): SpendPoint[] {
  const [log, setLog] = useState<SpendPoint[]>([]);
  const spent = budget?.spent_usd;
  const backend = budget?.history;

  useEffect(() => {
    try {
      setLog(JSON.parse(localStorage.getItem(KEY) ?? "[]"));
    } catch {}
  }, []);

  useEffect(() => {
    if (spent == null || backend?.length) return;
    setLog((prev) => {
      const last = prev.at(-1)?.v;
      if (last != null && Math.abs(last - spent) < 1e-9) return prev;
      // The ledger was reset (total went down): start a new series.
      const base = last != null && spent < last ? [] : prev;
      const next = [...base, { t: Date.now(), v: spent }].slice(-300);
      try {
        localStorage.setItem(KEY, JSON.stringify(next));
      } catch {}
      return next;
    });
  }, [spent, backend?.length]);

  return useMemo(() => {
    if (backend?.length && spent != null) {
      // The log may be capped, so start from whatever was spent before its first entry.
      let acc = Math.max(0, spent - backend.reduce((s, x) => s + (x.usd || 0), 0));
      return backend.map((x) => {
        acc += x.usd || 0;
        const t = typeof x.ts === "number" ? (x.ts < 1e12 ? x.ts * 1000 : x.ts) : Date.parse(String(x.ts).replace(" ", "T"));
        return { t: Number.isFinite(t) ? t : 0, v: acc };
      });
    }
    return log;
  }, [backend, spent, log]);
}
