"use client";
import { useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { chart } from "@/lib/chart";
import { cn } from "../ui";
import { ease } from "../motion";

export type HBar = { key: string; label: string; value: number; detail?: React.ReactNode };

/** Room kept at the right of every track for the value label, so the longest bar's label still fits. */
const LABEL_ROOM = 40;

/**
 * Single-series horizontal bars (the caller sorts them). Thin 12px bars with a 4px rounded data end and a
 * square baseline end, a direct value label at each bar end, and a hover / focus tooltip with the detail.
 * One series, so no legend: the title next to the chart names it.
 * `stacked` puts each label above its bar, which suits narrow columns (the bars get the full width).
 */
export function HBars({
  items,
  format = (v) => v.toLocaleString(),
  labelWidth = 150,
  stacked = false,
  ariaLabel,
  onHover,
}: {
  items: HBar[];
  format?: (v: number) => string;
  labelWidth?: number;
  stacked?: boolean;
  ariaLabel: string;
  /** Called with the hovered / focused bar's key (null when none), e.g. to highlight linked items elsewhere. */
  onHover?: (key: string | null) => void;
}) {
  const [hover, setHoverState] = useState<string | null>(null);
  const setHover = (k: string | null) => {
    setHoverState(k);
    onHover?.(k);
  };
  const top = Math.max(1e-9, ...items.map((i) => i.value));

  return (
    <ul className="space-y-0.5" aria-label={ariaLabel} onMouseLeave={() => setHover(null)}>
      {items.map((it, i) => {
        const on = hover === it.key;
        const f = Math.max(0, it.value) / top;
        const width = `calc((100% - ${LABEL_ROOM}px) * ${f})`;
        const label = (
          <span className={cn("truncate text-[12px] transition-colors", on ? "text-fg" : "text-fg/75")} title={it.label}>
            {it.label}
          </span>
        );
        const bar = (
          <span className="relative block h-3" style={{ borderLeft: `1px solid ${chart.baseline}` }}>
            <motion.span
              className="absolute inset-y-0 left-0 block origin-left rounded-r-[4px] transition-colors duration-150"
              style={{ width, background: on ? "#1d4ed8" : chart.accent }}
              initial={{ scaleX: 0 }}
              animate={{ scaleX: 1 }}
              transition={{ duration: 0.7, delay: 0.1 + i * 0.05, ease }}
            />
            <motion.span
              className="absolute top-1/2 -translate-y-1/2 whitespace-nowrap text-[12px] font-semibold leading-none text-fg"
              style={{ left: `calc(${width} + 6px)` }}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ duration: 0.3, delay: 0.45 + i * 0.05 }}
            >
              {format(it.value)}
            </motion.span>
          </span>
        );
        return (
          <li key={it.key} className="relative">
            <button
              type="button"
              onMouseEnter={() => setHover(it.key)}
              onFocus={() => setHover(it.key)}
              onBlur={() => setHover(null)}
              aria-label={`${it.label}: ${format(it.value)}`}
              className={cn(
                "w-full rounded-xl px-2 text-left outline-none transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-accent/30",
                stacked ? "flex flex-col gap-1.5 py-2" : "grid items-center gap-3 py-[7px]",
                on && "bg-subtle",
              )}
              style={stacked ? undefined : { gridTemplateColumns: `minmax(0, ${labelWidth}px) minmax(0, 1fr)` }}
            >
              {label}
              {bar}
            </button>
            <AnimatePresence>
              {on && it.detail && (
                <motion.div
                  initial={{ opacity: 0, y: -4 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, transition: { duration: 0.1 } }}
                  transition={{ duration: 0.15 }}
                  className="pointer-events-none absolute top-full z-20 mt-1 max-w-[280px] rounded-xl border border-black/[0.06] bg-white/95 px-3 py-2 text-xs shadow-lift backdrop-blur"
                  style={{ left: stacked ? 8 : Math.min(labelWidth + 20, 180) }}
                  role="tooltip"
                >
                  {it.detail}
                </motion.div>
              )}
            </AnimatePresence>
          </li>
        );
      })}
    </ul>
  );
}
