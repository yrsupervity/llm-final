export const API = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

export type FieldSpec = { name: string; type: string; description: string; enum?: string[] | null };
export type Problem = {
  title: string;
  subtitle: string;
  problem_statement: string;
  mode: "rag" | "agent" | "extract";
  /** "atlas" runs the exam assistant in ../assistant.py instead of the generic pipelines. */
  engine?: string;
  system_prompt: string;
  sample_questions: string[];
  data: { docs_dir?: string; tables: string[]; input_file?: string; id_column: string; text_column: string };
  rag: { chunk_size: number; chunk_overlap: number; top_k: number };
  agent: { max_steps: number; tools: string[] };
  output: { path: string; format: string; fields: FieldSpec[] };
  eval: { testset?: string; use_llm_judge: boolean };
  few_shot: { input: string; output: Record<string, unknown> }[];
};

export type Budget = {
  spent_usd: number;
  cap_usd: number;
  remaining_usd: number;
  exceeded: boolean;
  calls: number;
  input_tokens?: number;
  output_tokens?: number;
  since?: string;
  by_model?: Record<string, { calls: number; usd: number }>;
  /** Per-call spend log, oldest first. Optional: only present if the backend records it. */
  history?: { ts: string | number; usd: number; model?: string }[];
};

export type AppConfig = {
  problem: Problem;
  configured: boolean;
  file: string;
  available: string[];
  provider: string;
  model: string;
  fallback_model: string;
  embedder: string;
  tools: string[];
  budget: Budget;
};

export type StreamEvent =
  | { type: "step"; node: string; label: string }
  | { type: "token"; text: string }
  | { type: "sources"; sources: Source[] }
  | { type: "tool_call"; name: string; args: Record<string, unknown>; step: number }
  | { type: "tool_result"; name: string; result: unknown; ms: number; step: number }
  | { type: "fields"; fields: Record<string, unknown> }
  /** Short replies the student could send next (0 to 3); only sent when non-empty. */
  | { type: "suggestions"; items: string[] }
  | { type: "done"; latency_ms: number; usage: Record<string, number> }
  | { type: "error"; message: string };

export type Source = { n: number; source: string; page: number; score: number; text: string };

/* ------------------------------------------------------------------ evaluation */
export type Metrics = Record<string, number | string | null>;
export type EvalRow = Record<string, unknown>;
/** One evaluation run. Atlas runs (eval.py) carry summary + by_type + rows; the generic evaluator carries items, failures and charts. */
export type EvalResults = {
  label?: string;
  timestamp?: string;
  model?: string;
  problem?: string;
  mode?: string;
  qna?: string;
  seconds?: number;
  summary?: Metrics;
  by_type?: Record<string, Metrics>;
  rows?: EvalRow[];
  items?: any[];
  failures?: any[];
  config?: Record<string, unknown>;
  charts?: any;
};
export type EvalRun = { label: string; timestamp?: string; model?: string; problem?: string; summary: Metrics; by_type?: Record<string, Metrics> };

/* ------------------------------------------------------------------ data */
export type ColumnProfile = { name: string; dtype: string; unique: number; nulls: number; mean?: number | null; min?: number | null; max?: number | null; top?: { value: string; count: number }[] };
export type TableProfile = { rows: number; columns: ColumnProfile[]; preview: Record<string, unknown>[]; path?: string };
export type CorpusStats = { chunks: number; documents: number; sources: string[]; avg_chunk_chars: number; embedder: string; dim: number };
export type DataInfo = {
  mode: string;
  tables: Record<string, TableProfile>;
  documents: CorpusStats | { error: string } | null;
  input?: TableProfile;
  testset?: TableProfile;
  errors?: string[];
};

/* ------------------------------------------------------------------ requests */
export async function get<T = any>(path: string): Promise<T> {
  const r = await fetch(`${API}${path}`, { cache: "no-store" });
  if (!r.ok) throw new Error(`${r.status} ${await r.text()}`);
  return r.json();
}

export async function post<T = any>(path: string, body: unknown = {}): Promise<T> {
  const r = await fetch(`${API}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!r.ok) throw new Error(`${r.status} ${await r.text()}`);
  return r.json();
}

export async function uploadFile(file: File): Promise<{ saved: string }> {
  const fd = new FormData();
  fd.append("file", file);
  const r = await fetch(`${API}/api/upload`, { method: "POST", body: fd });
  if (!r.ok) throw new Error(`${r.status} ${await r.text()}`);
  return r.json();
}

/** One earlier turn of the current chat, sent to the backend as conversation memory. */
export type ChatTurn = { role: "user" | "assistant"; text: string };

/** POST + Server-Sent Events. EventSource only supports GET, so we parse the stream manually.
 *  `history`: earlier turns of this chat, oldest first (optional, defaults to none).
 *  A malformed event is skipped (and logged) instead of ending the whole answer. */
export async function streamChat(message: string, onEvent: (e: StreamEvent) => void, signal?: AbortSignal, history: ChatTurn[] = []) {
  const r = await fetch(`${API}/api/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ message, history }),
    signal,
  });
  if (!r.ok || !r.body) throw new Error(`Chat failed: ${r.status} ${r.statusText}`);
  const reader = r.body.getReader();
  const decoder = new TextDecoder();
  let buf = "";
  const emit = (block: string) => {
    // One event = one or more "data:" lines; the spec joins them with newlines.
    const data = block
      .split(/\r?\n/)
      .filter((l) => l.startsWith("data:"))
      .map((l) => l.slice(5).replace(/^ /, ""))
      .join("\n");
    if (!data) return;
    try {
      onEvent(JSON.parse(data));
    } catch {
      console.warn("Skipped a malformed stream event:", data.slice(0, 200));
    }
  };
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    const parts = buf.split(/\r?\n\r?\n/);
    buf = parts.pop() ?? "";
    parts.forEach(emit);
  }
  buf += decoder.decode();
  if (buf.trim()) emit(buf);
}

export const MODE_META = {
  rag: { label: "RAG", long: "Retrieval-Augmented Generation" },
  agent: { label: "Agent", long: "Tool-calling Agent" },
  extract: { label: "Extract", long: "Structured Extraction" },
} as const;

export const isAtlasEngine = (p?: Problem | null) => p?.engine === "atlas";
