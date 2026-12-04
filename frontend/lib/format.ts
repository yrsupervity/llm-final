/** Small formatting and parsing helpers shared by the pages. */

export function money(v: number) {
  if (!Number.isFinite(v)) return "—";
  if (v === 0) return "$0.00";
  if (v < 0.01) return `$${v.toFixed(4)}`;
  if (v < 100) return `$${v.toFixed(2)}`;
  return `$${Math.round(v).toLocaleString()}`;
}

export const pct = (v: number, digits = 0) => `${(v * 100).toFixed(digits)}%`;

/** Numbers arrive as numbers or numeric strings; "-" and None mean "not measured". */
export function num(v: unknown): number | null {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v === "string" && v.trim() !== "" && !Number.isNaN(Number(v))) return Number(v);
  return null;
}

/** "17/20" → [17, 20] */
export function ratio(v: unknown): [number, number] | null {
  const m = typeof v === "string" ? v.match(/^\s*(\d+)\s*\/\s*(\d+)\s*$/) : null;
  return m ? [Number(m[1]), Number(m[2])] : null;
}

export const truthy = (v: unknown) => v === true || v === 1 || v === "True" || v === "true" || v === "1";

/** Lists arrive as arrays, or as Python-style strings like "['75', '14']". */
export function list(v: unknown): string[] {
  if (Array.isArray(v)) return v.map(String);
  if (typeof v === "string" && v.trim().startsWith("[")) {
    try {
      return (JSON.parse(v.replace(/'/g, '"')) as unknown[]).map(String);
    } catch {
      return [];
    }
  }
  return [];
}

export const STATUS_LABEL: Record<string, string> = {
  answered: "Answered",
  answered_with_assumption: "Answered with an assumption",
  clarification_needed: "Needs clarification",
  not_available: "Not available",
};

/** Atlas writes confidence_or_reasoning as "[status; confidence high] reasoning… Tool calls: a(x=1); b(y=2)." */
export function parseReasoning(value: unknown) {
  const text = String(value ?? "").trim();
  const m = text.match(/^\[([a-z_]+);\s*confidence\s+(\w+)\]\s*([\s\S]*)$/i);
  const body = m ? m[3] : text;
  const cut = body.search(/\s*Tool calls:\s*/);
  const reasoning = (cut >= 0 ? body.slice(0, cut) : body).trim();
  const calls = cut >= 0 ? body.slice(cut).replace(/^\s*Tool calls:\s*/, "").replace(/\.\s*$/, "").split(/;\s+(?=[a-z_]+\()/i) : [];
  return { status: m?.[1] ?? null, confidence: m?.[2]?.toLowerCase() ?? null, reasoning, calls: calls.filter(Boolean) };
}

export type SourcePart = { kind: "document" | "tool" | "other"; name: string };

/** "document: a.txt + tool: check_attendance" → parts; "none" → []. */
export function parseSource(value: unknown): SourcePart[] {
  const text = String(value ?? "").trim();
  if (!text || text.toLowerCase() === "none") return [];
  return text.split(/\s*\+\s*/).map((part) => {
    const m = part.match(/^(document|tool):\s*(.+)$/i);
    return m ? { kind: m[1].toLowerCase() as "document" | "tool", name: m[2].trim() } : { kind: "other", name: part };
  });
}

export function relTime(ts: number) {
  const s = Math.round((Date.now() - ts) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return new Date(ts).toLocaleDateString();
}
