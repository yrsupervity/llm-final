"use client";
import type { ReactNode } from "react";
import { cn } from "./ui";

type Row = Record<string, unknown>;

export type DataColumn = {
  key: string;
  label?: ReactNode;
  /** Defaults to "right" for columns whose values are all numbers. */
  align?: "left" | "right";
  className?: string;
};

/** Plain-text rendering of any cell value: floats trimmed to 3 decimals, lists joined, objects as JSON. */
export function cellText(v: unknown): string {
  if (v == null || v === "") return "—";
  if (typeof v === "boolean") return v ? "yes" : "no";
  if (typeof v === "number") return !Number.isFinite(v) ? "—" : Number.isInteger(v) ? String(v) : String(Number(v.toFixed(3)));
  if (Array.isArray(v)) return v.length ? v.map((x) => (typeof x === "object" && x !== null ? JSON.stringify(x) : String(x))).join(", ") : "—";
  if (typeof v === "object") return JSON.stringify(v);
  return String(v);
}

const numericColumn = (rows: Row[], key: string) => {
  let seen = false;
  for (const r of rows) {
    const v = r[key];
    if (v == null || v === "") continue;
    if (typeof v !== "number") return false;
    seen = true;
  }
  return seen;
};

/**
 * Scrollable table with a sticky header. Numeric columns are right-aligned with tabular figures.
 * Only `rows` is required; the other props are optional extras (column subset/labels, custom cells, clickable rows).
 */
export function DataTable({
  rows,
  maxHeight = 420,
  columns,
  format,
  onRowClick,
  selected,
  rowKey,
  className,
  empty = "No rows.",
}: {
  rows: Row[];
  maxHeight?: number;
  /** Columns to show, in order. Defaults to every key of the first row. */
  columns?: (string | DataColumn)[];
  /** Custom cell renderer; return undefined to fall back to the default text. */
  format?: (key: string, value: unknown, row: Row, index: number) => ReactNode | undefined;
  onRowClick?: (row: Row, index: number) => void;
  /** Index of the highlighted row. */
  selected?: number | null;
  rowKey?: (row: Row, index: number) => string | number;
  className?: string;
  empty?: ReactNode;
}) {
  if (!rows?.length) return <p className="py-6 text-center text-sm text-muted">{empty}</p>;
  const cols: DataColumn[] = (columns ?? Object.keys(rows[0])).map((c) => (typeof c === "string" ? { key: c } : c));
  const right = new Set(cols.filter((c) => (c.align ? c.align === "right" : numericColumn(rows, c.key))).map((c) => c.key));

  return (
    <div className={cn("overflow-auto rounded-2xl bg-panel ring-1 ring-inset ring-black/[0.06]", className)} style={{ maxHeight }}>
      <table className="w-full border-separate border-spacing-0 text-left text-[12px]">
        <thead className="sticky top-0 z-10">
          <tr>
            {cols.map((c) => (
              <th
                key={c.key}
                scope="col"
                className={cn(
                  "whitespace-nowrap border-b border-line bg-white/95 px-4 py-2.5 text-[11px] font-medium text-muted backdrop-blur",
                  right.has(c.key) && "text-right",
                  c.className,
                )}
              >
                {c.label ?? c.key}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr
              key={rowKey ? rowKey(r, i) : i}
              onClick={onRowClick ? () => onRowClick(r, i) : undefined}
              onKeyDown={
                onRowClick
                  ? (e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        onRowClick(r, i);
                      }
                    }
                  : undefined
              }
              tabIndex={onRowClick ? 0 : undefined}
              aria-selected={selected != null ? selected === i : undefined}
              className={cn(
                "transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent/40",
                onRowClick && "cursor-pointer",
                selected === i ? "bg-accent/[0.06]" : "hover:bg-subtle",
              )}
            >
              {cols.map((c) => {
                const v = r[c.key];
                const custom = format?.(c.key, v, r, i);
                const text = cellText(v);
                return (
                  <td
                    key={c.key}
                    title={custom === undefined && text !== "—" ? text : undefined}
                    className={cn(
                      "max-w-[380px] truncate border-b border-line/70 px-4 py-2.5 text-fg/90",
                      i === rows.length - 1 && "border-b-0",
                      right.has(c.key) && "text-right tabular-nums",
                      custom === undefined && text === "—" && "text-faint",
                      c.className,
                    )}
                  >
                    {custom === undefined ? text : custom}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
