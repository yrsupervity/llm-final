/** Chart colours as concrete strings (SVG attributes cannot read CSS variables reliably).
 *
 *  Categorical order checked with the dataviz palette validator on the white card surface:
 *  every hard check passes (worst adjacent CVD ΔE 11.8, normal-vision ΔE 20.5). Slots 2-5 sit
 *  below 3:1 contrast, so every multi-series chart ships a legend with visible values.
 *  Assign slots by entity in a fixed order, never by rank. */
export const chart = {
  series: ["#2563eb", "#f47230", "#00b894", "#f2a600", "#ee7fac"],
  accent: "#2563eb",
  accentLight: "#5b8cff",
  good: "#16a34a",
  goodLight: "#4ade80",
  goodTrack: "#dcfce7",
  warn: "#d97706",
  warnLight: "#fbbf24",
  warnTrack: "#fef3c7",
  bad: "#dc2626",
  orange: "#f47230",
  grid: "#eef0f3",
  axis: "#9ca3af",
  baseline: "#d1d5db",
  track: "#e8ebf0",
  ink: "#111827",
  muted: "#6b7280",
  surface: "#ffffff",
  subtle: "#f6f7f9",
} as const;

export const axisProps = {
  tick: { fill: chart.axis, fontSize: 11 },
  axisLine: false,
  tickLine: false,
} as const;

/** Blend two hex colours; t = 0 gives a, t = 1 gives b. */
export function mix(a: string, b: string, t: number) {
  const pa = [1, 3, 5].map((i) => parseInt(a.slice(i, i + 2), 16));
  const pb = [1, 3, 5].map((i) => parseInt(b.slice(i, i + 2), 16));
  return `rgb(${pa.map((v, i) => Math.round(v + (pb[i] - v) * t)).join(",")})`;
}
