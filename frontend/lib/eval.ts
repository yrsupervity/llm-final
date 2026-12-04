import type { EvalResults, EvalRow, Metrics } from "./api";
import { list, num, truthy } from "./format";

/** Key-fact recall the assistant should reach. The gauge draws it as the target marker. */
export const KEY_FACT_TARGET = 0.9;

/** Question types in eval.py's test set. The fixed order keeps each type's chart colour stable. */
export const TYPE_ORDER = ["doc", "tool", "mixed", "trick", "ambiguous"];
export const TYPE_LABEL: Record<string, string> = { doc: "Doc", tool: "Tool", mixed: "Mixed", trick: "Trick", ambiguous: "Ambiguous" };
export const TYPE_LONG: Record<string, string> = {
  doc: "Documents only",
  tool: "Live tools only",
  mixed: "Documents + tools",
  trick: "Trick (not answerable)",
  ambiguous: "Ambiguous (needs a clarifying question)",
};
const rank = (t: string) => {
  const i = TYPE_ORDER.indexOf(t);
  return i < 0 ? 99 : i;
};
export const typeLabel = (t: string) => TYPE_LABEL[t] ?? t.charAt(0).toUpperCase() + t.slice(1);

/** Results only count for the active problem. Atlas results carry no problem title, so they always count. */
export function forProblem(res: EvalResults | undefined | null, title?: string): EvalResults | null {
  if (!res || !Object.keys(res).length) return null;
  if (res.problem && title && res.problem !== title) return null;
  return res;
}

export const isAtlasRun = (res: EvalResults | null): res is EvalResults & { rows: EvalRow[] } =>
  !!res && Array.isArray(res.rows) && res.rows.length > 0;

/** The checks eval.py's problems() applies, so this UI and eval_report.md flag the same rows. */
export function rowProblems(r: EvalRow): string[] {
  const out: string[] = [];
  if (r.error) out.push(`Error: ${r.error}`);
  if (!truthy(r.source_exact)) out.push(`Source: expected “${r.expected_source ?? "?"}”, got “${r.source ?? "?"}”`);
  const missing = list(r.missing_facts);
  if (missing.length) out.push(`Key facts missing from the answer: ${missing.join(", ")}`);
  if (r.behaviour_ok === false || r.behaviour_ok === "False") out.push(`Behaviour: ${r.behaviour_note || "not as expected"}`);
  const writes = list(r.unrequested_writes);
  if (writes.length) out.push(`Write action nobody asked for: ${writes.join(", ")}`);
  if (r.judge === "partial" || r.judge === "incorrect") out.push(`Judge: ${r.judge}${r.judge_reason ? `: ${r.judge_reason}` : ""}`);
  return out;
}

const mean = (xs: (number | null)[]) => {
  const v = xs.filter((x): x is number => x != null);
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
};

export type Group = {
  key: string;
  n: number;
  passing: number;
  sourceExact: number;
  sourceN: number;
  keyFacts: number | null;
  f1: number | null;
  latency: number | null;
  behaviourOk: number;
  behaviourN: number;
};

function group(rows: EvalRow[], key: string): Group {
  const src = rows.filter((r) => r.source_exact != null);
  const beh = rows.filter((r) => r.behaviour_ok != null && r.behaviour_ok !== "None");
  return {
    key,
    n: rows.length,
    passing: rows.filter((r) => rowProblems(r).length === 0).length,
    sourceExact: src.filter((r) => truthy(r.source_exact)).length,
    sourceN: src.length,
    keyFacts: mean(rows.map((r) => num(r.key_fact_recall))),
    f1: mean(rows.map((r) => num(r.source_f1))),
    latency: mean(rows.map((r) => num(r.latency_s))),
    behaviourOk: beh.filter((r) => truthy(r.behaviour_ok)).length,
    behaviourN: beh.length,
  };
}

/** Every figure the UI shows for an Atlas run, computed from its rows so all numbers agree with the rows you can open. */
export function summarise(rows: EvalRow[]) {
  const types = [...new Set(rows.map((r) => String(r.type ?? "other")))].sort((a, b) => rank(a) - rank(b));
  const verdicts = rows.map((r) => String(r.judge ?? "")).filter((j) => ["correct", "partial", "incorrect"].includes(j));
  return {
    ...group(rows, "all"),
    precision: mean(rows.map((r) => num(r.source_precision))),
    recall: mean(rows.map((r) => num(r.source_recall))),
    modelCalls: mean(rows.map((r) => num(r.model_calls))),
    errors: rows.filter((r) => r.error).length,
    writes: rows.filter((r) => list(r.unrequested_writes).length > 0).length,
    judge: verdicts.length
      ? {
          n: verdicts.length,
          correct: verdicts.filter((v) => v === "correct").length,
          partial: verdicts.filter((v) => v === "partial").length,
          incorrect: verdicts.filter((v) => v === "incorrect").length,
        }
      : null,
    byType: types.map((t) => group(rows.filter((r) => String(r.type ?? "other") === t), t)),
    failing: rows.map((row, i) => ({ row, i, problems: rowProblems(row) })).filter((x) => x.problems.length > 0),
  };
}
export type AtlasSummary = ReturnType<typeof summarise>;

/** The colour slot for a question type: fixed by type, never by rank. */
export const typeSlot = (t: string, all: string[]) => {
  const known = TYPE_ORDER.indexOf(t);
  return known >= 0 ? known : TYPE_ORDER.length + all.filter((x) => !TYPE_ORDER.includes(x)).indexOf(t);
};

/* ------------------------------------------------------------------ generic evaluator */
const SKIP = new Set(["n", "errors", "tokens_in", "tokens_out", "latency_avg_ms", "latency_p95_ms", "avg_steps"]);

/** Every quality metric of the generic evaluator on one 0-1 scale. */
export function normalise(summary: Metrics | undefined) {
  return Object.entries(summary ?? {})
    .filter(([k, v]) => !SKIP.has(k) && typeof v === "number")
    .map(([k, v]) => ({
      metric: k.replace("_1to5", "").replaceAll("_", " "),
      key: k,
      value: k.endsWith("_1to5") ? (v as number) / 5 : (v as number),
    }));
}

/** The one metric the generic evaluator leads with. */
export function headlineMetric(summary: Metrics | undefined) {
  const m = normalise(summary);
  return m.find((x) => /correctness|exact_row|accuracy|hit@/.test(x.key)) ?? m[0] ?? null;
}
