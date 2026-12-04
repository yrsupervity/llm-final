"use client";
import Link from "next/link";
import { useId, useMemo, useState } from "react";
import { motion } from "framer-motion";
import { Area, AreaChart, CartesianGrid, Cell, Pie, PieChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { ArrowRight, CircleCheck, TrendingUp, TriangleAlert } from "lucide-react";
import type { Budget } from "@/lib/api";
import { axisProps, chart, mix } from "@/lib/chart";
import { money, pct } from "@/lib/format";
import type { SpendPoint } from "@/lib/spend";
import { AnimatedNumber, Badge, cn } from "./ui";
import { ease } from "./motion";

/* ================================================================ shell */
export function Widget({
  title,
  subtitle,
  right,
  children,
  className,
  delay = 0,
  float = 0,
  href,
  hrefLabel = "Show details",
}: {
  title: string;
  subtitle?: React.ReactNode;
  right?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  delay?: number;
  /** Phase offset in seconds for the idle float; 0 = no float. */
  float?: number;
  href?: string;
  hrefLabel?: string;
}) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 18, scale: 0.98 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, scale: 0.96, transition: { duration: 0.18 } }}
      transition={{ duration: 0.6, delay, ease }}
      className={cn("h-full min-w-0", className)}
    >
      <motion.div
        animate={float ? { y: [0, -4, 0] } : undefined}
        transition={float ? { duration: 6 + (float % 3), repeat: Infinity, ease: "easeInOut", delay: float } : undefined}
        className="surface flex h-full flex-col p-5 transition-shadow duration-300 hover:shadow-lift"
      >
        <div data-widget-head className="mb-3 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="truncate text-[15px] font-semibold tracking-tight text-fg">{title}</div>
            {subtitle && <div className="mt-0.5 truncate text-xs text-muted">{subtitle}</div>}
          </div>
          {right}
        </div>
        {/* widget-body: in the wide-screen hub it is a size container, so children can stretch or drop extras */}
        <div className="widget-body flex min-h-0 flex-1 flex-col">{children}</div>
        {href && (
          <Link data-widget-link href={href} className="group mt-3 inline-flex items-center gap-1 self-start text-xs font-medium text-accent">
            {hrefLabel} <ArrowRight size={12} className="transition-transform duration-200 group-hover:translate-x-0.5" />
          </Link>
        )}
      </motion.div>
    </motion.div>
  );
}

export function WidgetEmpty({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <div
      className={cn(
        "flex min-h-0 flex-1 flex-col items-center justify-center gap-1.5 overflow-hidden rounded-2xl border border-dashed border-line bg-subtle/60 px-4 py-4 text-center text-xs leading-relaxed text-muted",
        className,
      )}
    >
      {children}
    </div>
  );
}

function TipCard({ children }: { children: React.ReactNode }) {
  return <div className="max-w-[240px] rounded-xl border border-black/[0.06] bg-white/95 px-3 py-2 text-xs shadow-lift backdrop-blur">{children}</div>;
}

const svgId = (id: string) => id.replace(/[^a-zA-Z0-9_-]/g, "");

/* ================================================================ response time (line) */
type LatencyPoint = { i: number; v: number; type: string; q: string };

export function LatencyWidget({ points, delay, float, href }: { points: LatencyPoint[]; delay?: number; float?: number; href?: string }) {
  const id = svgId(useId());
  const n = points.length;
  const avg = n ? points.reduce((s, d) => s + d.v, 0) / n : 0;
  const ticks = n ? [...new Set([1, Math.round(n / 4), Math.round(n / 2), Math.round((3 * n) / 4), n])].filter((t) => t >= 1) : [];
  return (
    <Widget
      title="Response time"
      subtitle="Seconds per test question"
      delay={delay}
      float={float}
      href={n >= 2 ? href : undefined}
      right={
        n > 0 && (
          <div className="text-right">
            <div className="text-[17px] font-semibold leading-none tracking-tight">{avg.toFixed(1)}s</div>
            <div className="mt-1 flex items-center justify-end gap-1.5 text-[11px] text-muted">
              {/* swatch = the dashed average line in the chart */}
              <span className="w-3 border-t border-dashed border-[#9ca3af]" aria-hidden />
              average
            </div>
          </div>
        )
      }
    >
      {n < 2 ? (
        <WidgetEmpty>Latency per question appears after an evaluation run.</WidgetEmpty>
      ) : (
        <div data-fit className="-mx-1 h-[132px]">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={points} margin={{ top: 8, right: 8, bottom: 0, left: 8 }}>
              <defs>
                <linearGradient id={`${id}-fill`} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={chart.accent} stopOpacity={0.16} />
                  <stop offset="100%" stopColor={chart.accent} stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid vertical={false} stroke={chart.grid} />
              <XAxis dataKey="i" type="number" domain={[1, n]} ticks={ticks} tickFormatter={(v) => `Q${v}`} {...axisProps} height={22} />
              <YAxis hide domain={[0, (max: number) => Math.ceil(max * 1.15)]} />
              <ReferenceLine y={avg} stroke={chart.axis} strokeWidth={1} strokeDasharray="3 3" ifOverflow="extendDomain" />
              <Tooltip
                cursor={{ stroke: chart.baseline, strokeWidth: 1 }}
                content={({ active, payload }) => {
                  const d = active && payload?.[0]?.payload as LatencyPoint | undefined;
                  if (!d) return null;
                  return (
                    <TipCard>
                      <div className="text-[13px] font-semibold text-fg">{d.v.toFixed(2)} s</div>
                      <div className="mt-0.5 text-muted">
                        Q{d.i}
                        {d.type ? ` · ${d.type}` : ""}
                      </div>
                      {d.q && <div className="mt-1 line-clamp-2 text-muted">{d.q}</div>}
                    </TipCard>
                  );
                }}
              />
              <Area
                type="monotone"
                dataKey="v"
                stroke={chart.accent}
                strokeWidth={2}
                fill={`url(#${id}-fill)`}
                dot={false}
                activeDot={{ r: 4.5, fill: chart.accent, stroke: "#fff", strokeWidth: 2 }}
                animationDuration={1100}
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      )}
    </Widget>
  );
}

/* ================================================================ meter */
export function Meter({ value, tone = "good", className }: { value: number; tone?: "good" | "accent"; className?: string }) {
  return (
    <div className={cn("h-3 w-full overflow-hidden rounded-[4px]", tone === "good" ? "bg-green-100" : "bg-accent/10", className)}>
      <motion.div
        className={cn("h-full rounded-[4px] bg-gradient-to-r", tone === "good" ? "from-green-500 to-green-400" : "from-accent to-[#5b8cff]")}
        initial={{ width: 0 }}
        animate={{ width: `${Math.max(0, Math.min(1, value)) * 100}%` }}
        transition={{ duration: 1, delay: 0.3, ease }}
      />
    </div>
  );
}

/* ================================================================ passing (stat + meter) */
export function PassingWidget({
  passed,
  total,
  title = "Test cases passing",
  delay,
  float,
  href,
}: {
  passed: number | null;
  total: number | null;
  title?: string;
  delay?: number;
  float?: number;
  href?: string;
}) {
  const ok = passed != null && total;
  const failing = ok ? total - passed : 0;
  return (
    <Widget title={title} delay={delay} float={float} href={ok ? href : undefined} hrefLabel="See failing cases" right={<CircleCheck size={18} className="text-green-600" />}>
      {!ok ? (
        <WidgetEmpty>Pass counts appear after an evaluation run.</WidgetEmpty>
      ) : (
        <div className="flex flex-1 items-stretch gap-4">
          <span className="w-[3px] shrink-0 rounded-full bg-gradient-to-b from-green-400 to-green-600" />
          <div className="flex min-w-0 flex-1 flex-col justify-center">
            <div className="flex items-baseline gap-1.5">
              <span className="text-[36px] font-semibold leading-none tracking-tight">
                <AnimatedNumber value={passed} />
              </span>
              <span className="text-lg font-medium text-muted">/ {total}</span>
            </div>
            <div className="mt-1.5 text-[13px] text-muted">{failing === 0 ? "Every check met" : `${failing} need${failing === 1 ? "s" : ""} attention`}</div>
            <Meter value={passed / total} className="mt-4" />
          </div>
        </div>
      )}
    </Widget>
  );
}

/* ================================================================ gauge (segmented arc) */
export function GaugeWidget({
  value,
  target,
  title,
  caption,
  delay = 0,
  float,
  href,
}: {
  value: number | null;
  target: number;
  title: string;
  caption: string;
  delay?: number;
  float?: number;
  href?: string;
}) {
  const N = 36;
  const START = 150; // degrees, SVG orientation (0 = right, clockwise)
  const SWEEP = 240;
  const cx = 110;
  const cy = 100;
  const met = value != null && value >= target;
  const [from, to, track] = met ? [chart.good, chart.goodLight, chart.goodTrack] : [chart.warn, chart.warnLight, chart.warnTrack];
  const at = (f: number, r: number) => {
    const a = ((START + SWEEP * f) * Math.PI) / 180;
    return [cx + r * Math.cos(a), cy + r * Math.sin(a)];
  };
  // target = a short notch just outside the arc (the badge below names it)
  const [tx1, ty1] = at(target, 95);
  const [tx2, ty2] = at(target, 103);
  return (
    <Widget
      title={title}
      subtitle={caption}
      delay={delay}
      float={float}
      href={value != null ? href : undefined}
      right={
        value != null && (
          <Badge tone={met ? "good" : "warn"} className="shrink-0" title={`Target: ${pct(target)}`}>
            {met ? <CircleCheck size={12} /> : <TriangleAlert size={12} />}
            {met ? `Above ${pct(target)} target` : `Below ${pct(target)} target`}
          </Badge>
        )
      }
    >
      {value == null ? (
        <WidgetEmpty>The gauge fills in after an evaluation run.</WidgetEmpty>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col items-center justify-center">
          <svg data-fit="gauge" viewBox="0 0 220 152" className="w-full max-w-[230px] font-sans" role="img" aria-label={`${caption}: ${pct(value)}, target ${pct(target)}`}>
            {Array.from({ length: N }, (_, i) => {
              const f = i / (N - 1);
              const lit = f <= value + 1e-9;
              const [x1, y1] = at(f, 72);
              const [x2, y2] = at(f, 90);
              return (
                <motion.line
                  key={i}
                  x1={x1}
                  y1={y1}
                  x2={x2}
                  y2={y2}
                  strokeWidth={5}
                  strokeLinecap="round"
                  initial={{ stroke: track }}
                  animate={{ stroke: lit ? mix(from, to, f) : track }}
                  transition={{ delay: delay + 0.25 + i * 0.022, duration: 0.25 }}
                />
              );
            })}
            <line x1={tx1} y1={ty1} x2={tx2} y2={ty2} stroke={chart.ink} strokeWidth={3} strokeLinecap="round">
              <title>{`Target ${pct(target)}`}</title>
            </line>
            <text x={cx} y={cy + 14} textAnchor="middle" fontSize={40} fontWeight={600} fill={chart.ink} letterSpacing={-1}>
              {Math.round(value * 100)}%
            </text>
          </svg>
        </div>
      )}
    </Widget>
  );
}

/* ================================================================ bars (one highlighted, the rest grey) */
export type BarItem = { key: string; label: string; value: number; detail: string };

export function BarsWidget({
  title,
  subtitle,
  items,
  highlight,
  format = (v) => pct(v),
  delay = 0,
  float,
  href,
}: {
  title: string;
  subtitle?: string;
  items: BarItem[];
  highlight?: string;
  format?: (v: number) => string;
  delay?: number;
  float?: number;
  href?: string;
}) {
  const [hover, setHover] = useState<string | null>(null);
  const shown = items.find((it) => it.key === (hover ?? highlight)) ?? null;
  return (
    <Widget
      title={title}
      subtitle={shown ? `${shown.label}: ${shown.detail}` : subtitle}
      delay={delay}
      float={float}
      href={items.length ? href : undefined}
    >
      {!items.length ? (
        <WidgetEmpty>The breakdown appears after an evaluation run.</WidgetEmpty>
      ) : (
        <div className="mt-1 flex min-h-0 flex-1 flex-col" onMouseLeave={() => setHover(null)}>
          <div data-fit className="flex h-[150px] items-stretch justify-between gap-1.5 px-1">
            {items.map((it, i) => {
              const hi = it.key === highlight;
              const on = hi || it.key === hover;
              return (
                <div key={it.key} className="flex min-w-0 flex-1 flex-col items-center">
                  <div className={cn("h-5 text-[13px] font-semibold text-fg transition-opacity duration-200", on ? "opacity-100" : "opacity-0")}>
                    {format(it.value)}
                  </div>
                  <button
                    type="button"
                    aria-label={`${it.label}: ${it.detail}`}
                    onMouseEnter={() => setHover(it.key)}
                    onFocus={() => setHover(it.key)}
                    onBlur={() => setHover(null)}
                    className="relative flex w-full flex-1 items-end justify-center rounded-t-lg outline-none focus-visible:bg-accent/5"
                  >
                    <motion.span
                      className={cn(
                        "block w-6 rounded-t-[6px] transition-[filter,background-color] duration-200",
                        hi ? "bg-gradient-to-b from-[#2563eb] to-[#5b8cff]" : "bg-[#e6e9ef]",
                        it.key === hover && (hi ? "brightness-110" : "bg-[#d9dde5]"),
                      )}
                      initial={{ height: 0 }}
                      animate={{ height: `${Math.max(3, it.value * 100)}%` }}
                      transition={{ delay: delay + 0.2 + i * 0.07, duration: 0.7, ease }}
                    />
                  </button>
                </div>
              );
            })}
          </div>
          <div className="h-px bg-line" />
          <div className="mt-2 flex justify-between gap-1.5 px-1">
            {items.map((it) => (
              <div key={it.key} className={cn("min-w-0 flex-1 truncate text-center text-[11px]", it.key === highlight ? "font-semibold text-fg" : "text-muted")}>
                {it.label}
              </div>
            ))}
          </div>
        </div>
      )}
    </Widget>
  );
}

/* ================================================================ donut (part-to-whole, ≤ 5 parts, always with a legend) */
export type Slice = { key: string; label: string; value: number; color: string };

export function DonutWidget({
  title,
  slices,
  totalLabel,
  delay,
  float,
  href,
}: {
  title: string;
  slices: Slice[];
  totalLabel: string;
  delay?: number;
  float?: number;
  href?: string;
}) {
  const total = slices.reduce((s, x) => s + x.value, 0);
  return (
    <Widget title={title} delay={delay} float={float} href={total ? href : undefined} right={<span className="grid h-6 w-6 place-items-center rounded-full bg-accent/10"><span className="h-2.5 w-2.5 rounded-full border-[3px] border-accent border-r-transparent" /></span>}>
      {!total ? (
        <WidgetEmpty>The test-set mix appears after an evaluation run.</WidgetEmpty>
      ) : (
        <div className="flex min-h-0 flex-1 items-center gap-5">
          {/* 136px by default; in the wide-screen hub it shrinks with the card (radii are relative). */}
          <div data-fit="donut" className="relative h-[136px] w-[136px] shrink-0">
            <ResponsiveContainer width="100%" height="100%">
            <PieChart margin={{ top: 0, right: 0, bottom: 0, left: 0 }}>
              <Pie
                data={slices}
                dataKey="value"
                nameKey="label"
                innerRadius="69%"
                outerRadius="97%"
                paddingAngle={2.5}
                cornerRadius={4}
                startAngle={90}
                endAngle={-270}
                stroke="none"
                animationDuration={900}
              >
                {slices.map((s) => (
                  <Cell key={s.key} fill={s.color} />
                ))}
              </Pie>
              <Tooltip
                content={({ active, payload }) => {
                  const s = active && (payload?.[0]?.payload as Slice | undefined);
                  if (!s) return null;
                  return (
                    <TipCard>
                      <div className="text-[13px] font-semibold text-fg">
                        {s.value} <span className="font-normal text-muted">({pct(s.value / total)})</span>
                      </div>
                      <div className="mt-0.5 flex items-center gap-1.5 text-muted">
                        <span className="h-0.5 w-3 rounded-full" style={{ background: s.color }} />
                        {s.label}
                      </div>
                    </TipCard>
                  );
                }}
              />
            </PieChart>
            </ResponsiveContainer>
            <div className="pointer-events-none absolute inset-0 grid place-items-center text-center">
              <div>
                <div className="text-[26px] font-semibold leading-none tracking-tight">{total}</div>
                <div data-optional className="mt-1 text-[11px] text-muted">
                  {totalLabel}
                </div>
              </div>
            </div>
          </div>
          <ul data-fit-legend className="flex min-w-0 flex-1 flex-col gap-2">
            {slices.map((s) => (
              <li key={s.key} className="flex items-center gap-2 text-[12px] leading-4">
                <span className="h-2.5 w-2.5 shrink-0 rounded-[3px]" style={{ background: s.color }} />
                <span className="truncate text-fg/80">{s.label}</span>
                <span className="num ml-auto font-semibold text-fg">{s.value}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Widget>
  );
}

/* ================================================================ spend (stat tile + trend) */
export function SpendWidget({ budget, points, delay, float }: { budget?: Budget | null; points: SpendPoint[]; delay?: number; float?: number }) {
  const id = svgId(useId());
  const data = useMemo(() => points.map((p) => ({ t: p.t, v: p.v })), [points]);
  const last = data.length - 1;
  // Until there is a trend, show where the money went (real ledger data, not a placeholder line).
  const models = Object.entries(budget?.by_model ?? {})
    .filter(([, m]) => m && m.calls > 0)
    .sort((a, b) => b[1].usd - a[1].usd)
    .slice(0, 3);
  return (
    <Widget title="API spend" delay={delay} float={float} right={<TrendingUp size={18} className="text-accent" />}>
      {!budget ? (
        <WidgetEmpty>Spend appears once the backend is reachable.</WidgetEmpty>
      ) : (
        <>
          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
            <span className="text-[28px] font-semibold leading-none tracking-tight">{money(budget.spent_usd)}</span>
            <span className="text-xs text-muted">
              of {money(budget.cap_usd)} cap · {budget.calls} call{budget.calls === 1 ? "" : "s"}
            </span>
          </div>
          {budget.exceeded && (
            <Badge tone="bad" className="mt-2 self-start">
              <TriangleAlert size={12} /> Cap reached: model calls are blocked
            </Badge>
          )}
          {data.length < 2 && models.length > 0 ? (
            <div className="mt-3 flex min-h-0 flex-1 flex-col justify-end gap-2.5">
              {models.map(([name, m], i) => {
                const share = budget.spent_usd > 0 ? m.usd / budget.spent_usd : 0;
                return (
                  <div key={name}>
                    <div className="flex items-baseline justify-between gap-3 text-[12px]">
                      <span className="min-w-0 truncate font-mono text-[11px] text-fg/80" title={name}>
                        {name}
                      </span>
                      <span className="shrink-0 text-muted">
                        <span className="font-medium text-fg">{money(m.usd)}</span> · {m.calls} call{m.calls === 1 ? "" : "s"}
                      </span>
                    </div>
                    <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-[#fdeee6]">
                      <motion.div
                        className="h-full rounded-full bg-[#f47230]"
                        initial={{ width: 0 }}
                        animate={{ width: `${Math.max(2, share * 100)}%` }}
                        transition={{ duration: 0.8, delay: (delay ?? 0) + 0.3 + i * 0.08, ease }}
                      />
                    </div>
                  </div>
                );
              })}
              <p data-optional="tall" className="text-[11px] text-muted">
                Share of spend by model. The trend line starts after the next model call.
              </p>
            </div>
          ) : data.length < 2 ? (
            <div className="mt-3 flex flex-1 flex-col justify-end">
              <div className="relative h-px bg-line">
                <span className="absolute -top-[5px] right-0 h-[11px] w-[11px] rounded-full border-2 border-white bg-[#f47230] shadow" />
              </div>
              <p className="mt-2 text-[11px] text-muted">The trend line starts after the next model call.</p>
            </div>
          ) : (
            <div data-fit className="-mx-1 mt-2 h-[92px]">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={data} margin={{ top: 12, right: 14, bottom: 4, left: 6 }}>
                  <defs>
                    <linearGradient id={`${id}-spend`} x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor={chart.orange} stopOpacity={0.18} />
                      <stop offset="100%" stopColor={chart.orange} stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <XAxis dataKey="t" type="number" domain={["dataMin", "dataMax"]} hide />
                  <YAxis hide domain={["dataMin", "dataMax"]} />
                  <Tooltip
                    cursor={{ stroke: chart.baseline, strokeWidth: 1 }}
                    content={({ active, payload }) => {
                      const d = active && (payload?.[0]?.payload as { t: number; v: number } | undefined);
                      if (!d) return null;
                      return (
                        <TipCard>
                          <div className="text-[13px] font-semibold text-fg">{money(d.v)}</div>
                          <div className="mt-0.5 text-muted">{new Date(d.t).toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}</div>
                        </TipCard>
                      );
                    }}
                  />
                  <Area
                    type="monotone"
                    dataKey="v"
                    stroke={chart.orange}
                    strokeWidth={2}
                    fill={`url(#${id}-spend)`}
                    activeDot={{ r: 4.5, fill: chart.orange, stroke: "#fff", strokeWidth: 2 }}
                    animationDuration={1100}
                    dot={(p: { cx?: number; cy?: number; index?: number }) =>
                      p.index === last && p.cx != null && p.cy != null ? (
                        <g key="end">
                          <circle cx={p.cx} cy={p.cy} r={5} fill={chart.orange} className="animate-halo" style={{ transformBox: "fill-box", transformOrigin: "center" }} />
                          <circle cx={p.cx} cy={p.cy} r={4.5} fill={chart.orange} stroke="#fff" strokeWidth={2} />
                        </g>
                      ) : (
                        <g key={p.index} />
                      )
                    }
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          )}
        </>
      )}
    </Widget>
  );
}
