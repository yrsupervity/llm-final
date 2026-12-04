import type { LucideIcon } from "lucide-react";
import {
  Bot, Braces, CheckCheck, Database, FileText, Fingerprint, Gauge, Layers, MessageSquare, Repeat, Route, Scissors, Search,
  ShieldCheck, Sparkles, Table2, Wrench,
} from "lucide-react";
import { MODE_META, isAtlasEngine, type AppConfig } from "@/lib/api";
import type { ChipTone } from "@/components/ui";

/* ---------------------------------------------------------------- vocabulary */
export type Group = "input" | "model" | "tools" | "guardrail" | "output" | "evaluation";

export const GROUPS: Record<Group, { label: string; tone: ChipTone; icon: LucideIcon; desc: string }> = {
  input: { label: "Input", tone: "teal", icon: MessageSquare, desc: "What goes into each call" },
  model: { label: "Model", tone: "blue", icon: Sparkles, desc: "Gemini calls and the agent loop" },
  tools: { label: "Tools", tone: "violet", icon: Wrench, desc: "Code that runs when the model asks" },
  guardrail: { label: "Guardrail", tone: "orange", icon: ShieldCheck, desc: "Checks that keep answers grounded" },
  output: { label: "Output", tone: "green", icon: Braces, desc: "What the system returns" },
  evaluation: { label: "Evaluation", tone: "pink", icon: Gauge, desc: "How quality is measured" },
};
export const GROUP_ORDER: Group[] = ["input", "model", "tools", "guardrail", "output", "evaluation"];

export type Side = "l" | "t" | "r" | "b";
export type TagTone = "warn" | "muted" | "accent" | "good";
export type ListItem = { name: string; note?: string; tag?: { label: string; tone: TagTone } };

export type StepSpec = {
  id: string;
  group: Group;
  icon: LucideIcon;
  title: string;
  /** One line under the title on the card. */
  sub: string;
  /** Small mono line on the card: where it lives. */
  code: string;
  /** What it does (details panel). */
  detail: string;
  where: { file: string; fn?: string }[];
  inputs: string[];
  outputs: string[];
  list?: { title: string; items: ListItem[]; collapseAfter?: number };
  x: number;
  y: number;
};

export type EdgeSpec = {
  from: string;
  to: string;
  label?: string;
  /** Side of the source node the edge leaves from (default right). */
  out?: Side;
  /** Side of the target node the edge enters (default left). */
  in?: Side;
  /** loop: the observe → repeat cycle; retry: verifier feedback (dashed). */
  kind?: "flow" | "loop" | "retry";
};

export type FlowSpec = {
  key: string;
  title: string;
  desc: string;
  /** In request order: the play-through visits them in this order. */
  steps: StepSpec[];
  edges: EdgeSpec[];
  /** Step selected when the page opens. */
  start: string;
  meta: { label: string; value: string; mono?: boolean }[];
};

/** Card width; layouts below use columns at x = 0 / 330 / 700 and rows of ~160 px. */
export const NODE_W = 232;
const C0 = 0, C1 = 330, C2 = 700;

/* ---------------------------------------------------------------- Atlas (assistant.py) */
/** Mirrors assistant.py: MAX_STEPS, RETRY_STEPS, WRITE_TOOLS and the MODELS order. */
const ATLAS_MAX_STEPS = 6;
const ATLAS_RETRY_STEPS = 2;
const WRITE_TOOLS = new Set(["request_certificate", "raise_ticket"]);
const ATLAS_TOOL_NOTES: Record<string, string> = {
  check_attendance: "Course-wise attendance % and the overall % of one student",
  check_result_status: "Declared or not, days since declaration, grades and SGPA (semester 3 by default)",
  check_revaluation_status: "Status and outcome of a revaluation request (REV-####)",
  check_library_dues: "Outstanding library dues in INR and what they are for",
  request_certificate: "Creates a bonafide or transcript request",
  raise_ticket: "Raises a support ticket with the Academic Office",
  get_ticket_status: "Status of a support ticket (TKT-####)",
};

function atlasFlow(c: AppConfig, docs: string[] | null): FlowSpec {
  const tools = c.tools?.length ? c.tools : Object.keys(ATLAS_TOOL_NOTES);
  const writes = tools.filter((t) => WRITE_TOOLS.has(t)).length;
  const chain = [...new Set([c.model, "gemini-3.8-flash", c.fallback_model, "gemini-3.5-flash-lite", "gemini-2.5-flash"].filter(Boolean))];

  const steps: StepSpec[] = [
    {
      id: "question", group: "input", icon: MessageSquare, x: C0, y: 80,
      title: "Student question", sub: "query + 6 earlier turns", code: "assistant.py · _run_events()",
      detail:
        "The last message is the question. In the web UI, up to six earlier turns of the chat come with it, merged into alternating turns that start with the student, so a reply such as a student ID given after a clarifying question is understood. run.py and eval.py send the question alone.",
      where: [{ file: "assistant.py", fn: "_run_events()" }, { file: "assistant.py", fn: "_history_contents()" }, { file: "backend/app/pipeline.py", fn: "_atlas_stream()" }],
      inputs: ["query text", "history [{role, text}], web UI only"],
      outputs: ["Gemini contents: alternating user / model turns"],
    },
    {
      id: "prompt", group: "input", icon: FileText, x: C0, y: 240,
      title: "System prompt", sub: docs ? `11 rules + ${docs.length} policy docs` : "11 rules + all policy docs", code: "assistant.py · _system_prompt()",
      detail:
        "Every .txt file in docs/ is read once at start-up and appended to the rules as a “### FILE: name” block. The corpus is small (about 830 words), so nothing is retrieved: the model sees every policy on every call, labelled with its file name. The rules say when to use documents, tools or both, and how to handle trick and ambiguous questions.",
      where: [{ file: "assistant.py", fn: "load_docs()" }, { file: "assistant.py", fn: "RULES · _system_prompt()" }],
      inputs: ["docs/**/*.txt"],
      outputs: ["system_instruction: rules + documents"],
      list: docs ? { title: `Policy documents (${docs.length})`, items: docs.map((name) => ({ name })), collapseAfter: 6 } : undefined,
    },
    {
      id: "agent", group: "model", icon: Sparkles, x: C1, y: 160,
      title: "Gemini agent", sub: c.model, code: "assistant.py · _agent()",
      detail:
        "Each step sends the conversation and the tool declarations to Gemini with function calling forced (mode ANY), so every reply is a tool call or final_answer. A failing call is retried up to 3 times with backoff, then falls back down the model chain, and the first model that works is kept for later calls. The primary model runs with a low thinking level; non-Gemini-3 fallbacks run at temperature 0.",
      where: [{ file: "assistant.py", fn: "_agent()" }, { file: "assistant.py", fn: "_generate() · _config()" }],
      inputs: ["system prompt", "conversation so far", `${tools.length} tool declarations + final_answer`],
      outputs: ["function calls", "final_answer(…)"],
      list: {
        title: "Model chain",
        items: chain.map((m, i) => ({ name: m, tag: i === 0 ? { label: "primary", tone: "accent" as const } : { label: "fallback", tone: "muted" as const } })),
      },
    },
    {
      id: "router", group: "tools", icon: Route, x: C1, y: 0,
      title: "Tool router", sub: "normalises IDs · memoised", code: "assistant.py · _run_tool()",
      detail:
        "Our code, not the model, runs each call against the imported tools_stub module, so the examiner's call log sees every call. IDs are normalised first (“s 2001” → S2001, “rev3001” → REV-3001, “tkt 7001” → TKT-7001) and semesters become integers. Results are memoised by name and arguments, so the same call never runs twice in one query, and errors go back to the model so it can correct itself. If policy_tools.py is present, calculate and check_eligibility are declared too; their lookups go through the same logged calls and they never appear in the source.",
      where: [{ file: "assistant.py", fn: "_run_tool()" }, { file: "assistant.py", fn: "_normalise()" }, { file: "assistant.py", fn: "_run_internal()" }],
      inputs: ["function_call {name, args}"],
      outputs: ["function_response {result}", "an entry in the call log"],
    },
    {
      id: "tools", group: "tools", icon: Wrench, x: C2, y: 0,
      title: "tools_stub.py", sub: `${tools.length} tools · ${tools.length - writes} read, ${writes} write`, code: "tools_stub.py",
      detail:
        "The university's mock backend: attendance, results, revaluation requests, library dues and support tickets, all fictional and held in memory. Two tools change records, request_certificate and raise_ticket. The rules allow them only when the student explicitly asks, and eval.py flags any write nobody asked for.",
      where: [{ file: "tools_stub.py" }, { file: "assistant.py", fn: "TOOL_DECLS" }],
      inputs: ["normalised arguments"],
      outputs: ["a JSON record, or {found: false, message}"],
      list: {
        title: "Tools",
        items: tools.map((t) => ({
          name: t,
          note: ATLAS_TOOL_NOTES[t],
          tag: WRITE_TOOLS.has(t) ? { label: "changes records", tone: "warn" as const } : { label: "read", tone: "muted" as const },
        })),
      },
    },
    {
      id: "loop", group: "model", icon: Repeat, x: C2, y: 160,
      title: "Observe & repeat", sub: `≤ ${ATLAS_MAX_STEPS} steps · last must answer`, code: `assistant.py · MAX_STEPS = ${ATLAS_MAX_STEPS}`,
      detail: `Tool results go back to Gemini as function responses and the agent takes another step; it can call several tools in one step. On the last of the ${ATLAS_MAX_STEPS} steps only final_answer is allowed, so the loop always ends with an answer. Claims the verifier rejects come back the same way, with ${ATLAS_RETRY_STEPS} more steps to revise.`,
      where: [{ file: "assistant.py", fn: "_agent()" }, { file: "assistant.py", fn: "MAX_STEPS · RETRY_STEPS" }],
      inputs: ["tool results", "verifier feedback"],
      outputs: ["the next agent step"],
    },
    {
      id: "final", group: "model", icon: CheckCheck, x: C1, y: 330,
      title: "final_answer()", sub: "answer · status · confidence", code: "assistant.py · FINAL_DECL",
      detail:
        "The agent must finish by calling final_answer exactly once. documents_used can only name real policy files and tools_used only the stub tools, because both are enums. suggested_replies (up to 3) become quick-reply buttons in the UI and are never executed.",
      where: [{ file: "assistant.py", fn: "FINAL_DECL" }],
      inputs: ["evidence from the documents and tools"],
      outputs: ["answer", "status", "documents_used", "tools_used", "reasoning", "confidence", "suggested_replies"],
      list: {
        title: "Status values",
        items: [
          { name: "answered", note: "A direct, grounded answer" },
          { name: "answered_with_assumption", note: "Answers and states the default it assumed, e.g. semester 3" },
          { name: "clarification_needed", note: "Asks for the missing detail; source none" },
          { name: "not_available", note: "Not in the documents or records; source none" },
        ],
      },
    },
    {
      id: "verify", group: "guardrail", icon: ShieldCheck, x: C2, y: 330,
      title: "Verifier", sub: "checks every claim", code: "assistant.py · _verify_loop()",
      detail:
        "For answered replies, a second Gemini call checks every claim against the documents and the logged tool outputs and returns supported, unsupported_claims and a corrected answer. Unsupported claims go back to the agent, which revises once. If the revision still fails, the verifier's corrected answer is used. Clarifying questions and “not available” replies skip this check, and if the verifier is unreachable the answer is kept and the reasoning says so.",
      where: [{ file: "assistant.py", fn: "_verify_loop()" }, { file: "assistant.py", fn: "_verify() · VERIFY_RULES" }],
      inputs: ["answer", "policy documents", "call log"],
      outputs: ["verified or corrected answer", "a note in the reasoning"],
    },
    {
      id: "source", group: "guardrail", icon: Fingerprint, x: C2, y: 490,
      title: "Source builder", sub: "built in code from call log", code: "assistant.py · _finish()",
      detail:
        "The model never writes the source field. Code assembles it from the cited documents that match real file names and the student-record tools that were actually called and used, for example “document: x.txt + tool: y”. Clarifying questions and “not available” answers get source none. confidence_or_reasoning is built the same way: [status; confidence], the reasoning, then every tool call with its arguments.",
      where: [{ file: "assistant.py", fn: "_finish()" }],
      inputs: ["final_answer fields", "call log"],
      outputs: ["source", "confidence_or_reasoning"],
    },
    {
      id: "output", group: "output", icon: Braces, x: C1, y: 490,
      title: "Output JSON", sub: "the 4 keys the exam asks for", code: "run.py → results.json",
      detail:
        "The four keys the exam asks for: query, answer, source and confidence_or_reasoning. run.py writes one object per query, and a query that fails still gets a “System error” entry instead of stopping the run. The web UI streams the same result as sources, fields, the answer and suggested replies, and trace_log.py appends one JSONL trace per query (TRACE=0 turns it off).",
      where: [{ file: "run.py", fn: "answer_query()" }, { file: "backend/app/pipeline.py", fn: "_atlas_stream()" }, { file: "trace_log.py", fn: "Trace" }],
      inputs: ["answer, source, confidence_or_reasoning"],
      outputs: ["results.json", "stream events for the UI", "JSONL trace"],
    },
    {
      id: "eval", group: "evaluation", icon: Gauge, x: C0, y: 490,
      title: "eval.py", sub: "source match · key facts", code: "eval.py · evaluate()",
      detail:
        "Runs every row of the Q&A sheet through answer_query with logging wrappers around the tools. It scores exact source match, source precision, recall and F1, key-fact recall (the reference answer's numbers found in the answer) and trick or ambiguous behaviour (source none, plus “not available”, a question or a stated assumption). It also flags write actions nobody asked for, and --judge adds an LLM-as-judge verdict.",
      where: [{ file: "eval.py", fn: "evaluate()" }, { file: "eval.py", fn: "problems() · summarise()" }],
      inputs: ["qna - qna.csv"],
      outputs: ["eval_results.json", "eval_history.json", "eval_report.md"],
    },
  ];

  const edges: EdgeSpec[] = [
    { from: "question", to: "agent" },
    { from: "prompt", to: "agent" },
    { from: "agent", to: "router", out: "t", in: "b", label: "call" },
    { from: "router", to: "tools", label: "run" },
    { from: "tools", to: "loop", out: "b", in: "t", label: "result" },
    { from: "loop", to: "agent", out: "l", in: "r", label: `repeat · max ${ATLAS_MAX_STEPS}`, kind: "loop" },
    { from: "agent", to: "final", out: "b", in: "t", label: "final_answer" },
    { from: "final", to: "verify", label: "if answered" },
    { from: "verify", to: "loop", out: "t", in: "b", label: "revise once", kind: "retry" },
    { from: "verify", to: "source", out: "b", in: "t", label: "checked" },
    { from: "source", to: "output", out: "l", in: "r" },
    { from: "output", to: "eval", out: "l", in: "r", label: "results" },
  ];

  return {
    key: "atlas",
    title: "How Atlas answers a question",
    desc: "One Gemini agent per question. The policy documents are in its prompt, live student data comes through tools, and the answer's source is built in code from what was actually called. Select a step to see what it does and where it lives in the code.",
    steps,
    edges,
    start: "agent",
    meta: [
      { label: "Engine", value: "Atlas agent" },
      { label: "Model", value: c.model, mono: true },
      { label: "Fallback", value: c.fallback_model, mono: true },
      { label: "Max steps", value: String(ATLAS_MAX_STEPS) },
      { label: "Tools", value: String(tools.length) },
      { label: "Verifier", value: "on by default" },
      // last, so the pill row does not shift when the document list arrives
      ...(docs ? [{ label: "Documents", value: String(docs.length) }] : []),
    ],
  };
}

/* ---------------------------------------------------------------- generic pipelines (backend/app) */
function ragFlow(c: AppConfig): FlowSpec {
  const r = c.problem.rag;
  const steps: StepSpec[] = [
    {
      id: "docs", group: "input", icon: FileText, x: C0, y: 0,
      title: "Documents", sub: "PDF · MD · DOCX · HTML", code: "data.py · load_documents()",
      detail: "Loaders read every file in the docs folder. PDFs are read page by page with PyMuPDF, so each chunk keeps its page number for citations.",
      where: [{ file: "backend/app/data.py", fn: "load_documents()" }, { file: "backend/app/data.py", fn: "_read_doc()" }],
      inputs: [c.problem.data.docs_dir || "docs folder"],
      outputs: ["page texts with source and page"],
    },
    {
      id: "chunk", group: "input", icon: Scissors, x: C1, y: 0,
      title: "Chunking", sub: `${r.chunk_size} chars · ${r.chunk_overlap} overlap`, code: "data.py · chunk_documents()",
      detail: "Text is split on paragraph boundaries into chunks of roughly chunk_size characters. The overlap keeps sentences that cross a boundary retrievable. Smaller chunks give more precise retrieval but less context per chunk.",
      where: [{ file: "backend/app/data.py", fn: "chunk_documents()" }],
      inputs: ["page texts"],
      outputs: ["chunks with source and page"],
    },
    {
      id: "embed", group: "model", icon: Layers, x: C2, y: 0,
      title: "Embeddings", sub: c.embedder, code: "llm.py · Embedder",
      detail: "Each chunk becomes a dense vector (task type RETRIEVAL_DOCUMENT). Vectors are L2-normalised, so cosine similarity is a dot product. Offline fallback: TF-IDF vectors.",
      where: [{ file: "backend/app/llm.py", fn: "Embedder" }],
      inputs: ["chunk texts"],
      outputs: ["normalised vectors"],
    },
    {
      id: "query", group: "input", icon: MessageSquare, x: C0, y: 160,
      title: "User question", sub: "embedded as a query", code: "rag.py · stream_answer()",
      detail: "The question is embedded with the same model (query task type), so it lives in the same vector space as the chunks.",
      where: [{ file: "backend/app/rag.py", fn: "stream_answer()" }],
      inputs: ["question text"],
      outputs: ["query vector"],
    },
    {
      id: "retrieve", group: "tools", icon: Search, x: C1, y: 160,
      title: "Top-k retrieval", sub: `k = ${r.top_k} · cosine`, code: "rag.py · Index.search()",
      detail: "Score = matrix · query vector. The top-k chunks become the context. Retrieval quality is measured separately with hit@k and MRR.",
      where: [{ file: "backend/app/rag.py", fn: "Index.search()" }],
      inputs: ["query vector", "vector store"],
      outputs: [`top ${r.top_k} chunks with scores`],
    },
    {
      id: "store", group: "tools", icon: Database, x: C2, y: 160,
      title: "Vector store", sub: "NumPy matrix · cached", code: "rag.py · get_index()",
      detail: "All chunk vectors are stacked into one matrix and cached to disk. For thousands of chunks, brute-force search is exact and takes milliseconds. FAISS or Chroma only matter at millions of vectors, where they use approximate nearest-neighbour search.",
      where: [{ file: "backend/app/rag.py", fn: "get_index()" }],
      inputs: ["vectors"],
      outputs: ["cached index"],
    },
    {
      id: "prompt", group: "guardrail", icon: ShieldCheck, x: C1, y: 330,
      title: "Grounded prompt", sub: "context only · cite [n]", code: "rag.py · build_prompt()",
      detail: "The numbered chunks go into the prompt with their source and page, under rules that say: answer only from the context, cite chunks inline as [1], [2], and say “I don't know based on the provided documents.” when the context does not contain the answer.",
      where: [{ file: "backend/app/rag.py", fn: "build_prompt() · RAG_RULES" }],
      inputs: ["question", "top-k chunks"],
      outputs: ["grounded prompt"],
    },
    {
      id: "generate", group: "model", icon: Sparkles, x: C2, y: 330,
      title: "Generation", sub: c.model, code: "llm.py · stream()",
      detail: "Gemini writes the answer from the grounded prompt, and it streams back token by token over Server-Sent Events.",
      where: [{ file: "backend/app/llm.py", fn: "stream()" }, { file: "backend/app/rag.py", fn: "stream_answer()" }],
      inputs: ["grounded prompt", "system prompt"],
      outputs: ["answer tokens"],
    },
    {
      id: "answer", group: "output", icon: CheckCheck, x: C2, y: 490,
      title: "Cited answer", sub: "+ sources panel", code: "SSE · sources + tokens",
      detail: "The answer with [n] citations, plus the retrieved chunks and their similarity scores so the user can verify it.",
      where: [{ file: "backend/app/pipeline.py", fn: "stream()" }],
      inputs: ["answer tokens", "sources"],
      outputs: ["streamed answer", "sources with scores"],
    },
    {
      id: "eval", group: "evaluation", icon: Gauge, x: C1, y: 490,
      title: "Evaluation", sub: `hit@${r.top_k} · MRR · judge · F1`, code: "evaluate.py · run()",
      detail: "Retrieval: hit@k and MRR. Generation: an LLM judge scores correctness against the reference and faithfulness to the context (1–5), plus token-level F1. Latency and tokens are tracked too.",
      where: [{ file: "backend/app/evaluate.py", fn: "run()" }, { file: "backend/app/evaluate.py", fn: "_eval_qa_item()" }],
      inputs: ["test set"],
      outputs: ["eval_results.json", "history"],
    },
  ];
  const edges: EdgeSpec[] = [
    { from: "docs", to: "chunk" },
    { from: "chunk", to: "embed", label: "chunks" },
    { from: "embed", to: "store", out: "b", in: "t", label: "vectors" },
    { from: "query", to: "retrieve", label: "embedded" },
    { from: "store", to: "retrieve", out: "l", in: "r", label: "cosine" },
    { from: "retrieve", to: "prompt", out: "b", in: "t", label: `top ${r.top_k}` },
    { from: "prompt", to: "generate", label: "context" },
    { from: "generate", to: "answer", out: "b", in: "t", label: "SSE" },
    { from: "answer", to: "eval", out: "l", in: "r" },
  ];
  return {
    key: "rag",
    title: "System design",
    desc: "Retrieval-augmented generation: documents are chunked and embedded once, each question retrieves the closest chunks, and Gemini answers only from them with citations.",
    steps,
    edges,
    start: "retrieve",
    meta: [
      { label: "Mode", value: MODE_META.rag.long },
      { label: "Model", value: c.model, mono: true },
      { label: "Fallback", value: c.fallback_model, mono: true },
      { label: "Embeddings", value: c.embedder, mono: true },
      { label: "Chunks", value: `${r.chunk_size} / ${r.chunk_overlap}` },
      { label: "Top-k", value: String(r.top_k) },
    ],
  };
}

const GENERIC_TOOL_NOTES: Record<string, string> = {
  describe_tables: "Columns, types, row counts and 3 sample rows of every table",
  sql_query: "Runs one read-only SELECT through the SQL guard",
  search_docs: "Top-k chunks from the document index",
};

function agentFlow(c: AppConfig): FlowSpec {
  const tools = c.problem.agent.tools.length ? c.problem.agent.tools : c.tools;
  const max = c.problem.agent.max_steps;
  const steps: StepSpec[] = [
    {
      id: "q", group: "input", icon: MessageSquare, x: C0, y: 160,
      title: "User question", sub: "natural language", code: "agent.py · run()",
      detail: "A question that needs exact values from the data, e.g. counts, totals, rankings or comparisons.",
      where: [{ file: "backend/app/agent.py", fn: "run()" }],
      inputs: ["question text"],
      outputs: ["first user turn"],
    },
    {
      id: "llm", group: "model", icon: Bot, x: C1, y: 160,
      title: "Planner", sub: c.model, code: "llm.py · tool_step()",
      detail: "The model gets the question plus JSON-schema declarations of the tools. It returns either a function_call {name, args} or a final text answer. This is the ReAct loop: reason, act, observe.",
      where: [{ file: "backend/app/agent.py", fn: "run()" }, { file: "backend/app/llm.py", fn: "tool_step()" }],
      inputs: ["system prompt + agent rules", "history", "tool declarations"],
      outputs: ["function calls", "final text"],
    },
    {
      id: "router", group: "tools", icon: Wrench, x: C1, y: 0,
      title: "Tool router", sub: tools.join(" · ") || "no tools enabled", code: "tools.py · run_tool()",
      detail: "Our code, not the model, executes the requested function and sends the result back as a function_response. Errors are returned to the model so it can correct itself.",
      where: [{ file: "backend/app/tools.py", fn: "run_tool()" }, { file: "backend/app/tools.py", fn: "REGISTRY" }],
      inputs: ["function_call {name, args}"],
      outputs: ["tool result"],
      list: tools.length ? { title: "Enabled tools", items: tools.map((t) => ({ name: t, note: GENERIC_TOOL_NOTES[t] })) } : undefined,
    },
    {
      id: "guard", group: "guardrail", icon: ShieldCheck, x: C2, y: 0,
      title: "SQL guard", sub: "sqlglot AST check", code: "tools.py · validate_sql()",
      detail: "Model-written SQL is parsed into an AST: exactly one statement, SELECT only, no INSERT/UPDATE/DELETE/DROP, and a LIMIT is added automatically. This blocks harmful or runaway queries.",
      where: [{ file: "backend/app/tools.py", fn: "validate_sql()" }],
      inputs: ["model-written SQL"],
      outputs: ["safe SELECT with LIMIT", "or an UnsafeSQL error"],
    },
    {
      id: "db", group: "tools", icon: Table2, x: C2, y: 160,
      title: "DuckDB", sub: "files → SQL tables", code: "tools.py · con()",
      detail: "An in-process analytical database. Each CSV/XLSX is registered as a table named after its file, so no database server is needed.",
      where: [{ file: "backend/app/tools.py", fn: "con()" }, { file: "backend/app/tools.py", fn: "sql_query()" }],
      inputs: ["validated SQL"],
      outputs: ["rows"],
    },
    {
      id: "loop", group: "model", icon: Repeat, x: C2, y: 330,
      title: "Observe → repeat", sub: `max ${max} steps`, code: "agent.py · run()",
      detail: "Tool results are appended to the conversation and the model is called again. max_steps stops infinite loops.",
      where: [{ file: "backend/app/agent.py", fn: "run()" }, { file: "backend/app/llm.py", fn: "tool_results_content()" }],
      inputs: ["tool results"],
      outputs: ["the next planner step"],
    },
    {
      id: "ans", group: "output", icon: CheckCheck, x: C1, y: 330,
      title: "Final answer", sub: "values from the data", code: "agent.py · answer()",
      detail: "When the model has enough evidence it returns text instead of a function call. The full trace is shown in the chat inspector.",
      where: [{ file: "backend/app/agent.py", fn: "answer()" }],
      inputs: ["planner text"],
      outputs: ["answer", "tool trace"],
    },
    {
      id: "eval", group: "evaluation", icon: Gauge, x: C1, y: 490,
      title: "Evaluation", sub: "numeric match · judge", code: "evaluate.py · run()",
      detail: "Each test question runs through the agent. It scores token F1 and numeric match against the expected answer, whether the expected tool was used, the number of steps and latency, plus an optional LLM judge for correctness (1–5).",
      where: [{ file: "backend/app/evaluate.py", fn: "run()" }, { file: "backend/app/evaluate.py", fn: "_eval_qa_item()" }],
      inputs: ["test set"],
      outputs: ["eval_results.json", "history"],
    },
  ];
  const edges: EdgeSpec[] = [
    { from: "q", to: "llm" },
    { from: "llm", to: "router", out: "t", in: "b", label: "function_call" },
    { from: "router", to: "guard", label: "sql_query" },
    { from: "guard", to: "db", out: "b", in: "t", label: "SELECT only" },
    { from: "db", to: "loop", out: "b", in: "t", label: "rows" },
    { from: "loop", to: "llm", out: "l", in: "r", label: `repeat · max ${max}`, kind: "loop" },
    { from: "llm", to: "ans", out: "b", in: "t", label: "text" },
    { from: "ans", to: "eval", out: "b", in: "t" },
  ];
  return {
    key: "agent",
    title: "System design",
    desc: "A tool-calling agent: Gemini plans, our code runs the tools (SQL through a guard), and the results go back to the model until it can answer with values from the data.",
    steps,
    edges,
    start: "llm",
    meta: [
      { label: "Mode", value: MODE_META.agent.long },
      { label: "Model", value: c.model, mono: true },
      { label: "Fallback", value: c.fallback_model, mono: true },
      { label: "Max steps", value: String(max) },
      { label: "Tools", value: String(tools.length) },
    ],
  };
}

function extractFlow(c: AppConfig): FlowSpec {
  const p = c.problem;
  const steps: StepSpec[] = [
    {
      id: "in", group: "input", icon: FileText, x: C0, y: 0,
      title: "Raw text", sub: "one record", code: "pipeline.py · run_batch()",
      detail: "Each row of the input file, or text pasted in the chat.",
      where: [{ file: "backend/app/pipeline.py", fn: "run_batch()" }],
      inputs: [p.data.input_file || "input file"],
      outputs: ["record text"],
    },
    {
      id: "prompt", group: "input", icon: Braces, x: C1, y: 0,
      title: "Prompt builder", sub: `${p.output.fields.length} fields + ${p.few_shot.length} few-shot`, code: "extract.py · _prompt()",
      detail: "Field list with allowed labels, extraction rules, and few-shot input → output examples that show the expected style and label boundaries.",
      where: [{ file: "backend/app/extract.py", fn: "_prompt() · EXTRACT_RULES" }],
      inputs: ["record text", "field specs", "few-shot examples"],
      outputs: ["extraction prompt"],
    },
    {
      id: "llm", group: "model", icon: Sparkles, x: C2, y: 0,
      title: "JSON mode", sub: "response_schema", code: "llm.py · generate_json()",
      detail: "response_mime_type=application/json plus a response_schema (a Pydantic model built from the YAML) forces valid JSON with exactly these fields and enum values: constrained decoding.",
      where: [{ file: "backend/app/llm.py", fn: "generate_json()" }, { file: "backend/app/problem.py", fn: "build_output_model()" }],
      inputs: ["extraction prompt", "response schema"],
      outputs: ["JSON object"],
    },
    {
      id: "val", group: "guardrail", icon: ShieldCheck, x: C2, y: 160,
      title: "Validation", sub: "Pydantic · types + enums", code: "extract.py · extract_one()",
      detail: "A second safety layer: types are coerced and checked, and invalid enums fail loudly instead of corrupting the output file.",
      where: [{ file: "backend/app/extract.py", fn: "extract_one()" }],
      inputs: ["JSON object"],
      outputs: ["validated fields"],
    },
    {
      id: "out", group: "output", icon: Table2, x: C1, y: 160,
      title: "Structured row", sub: (p.output.format || "json").toUpperCase(), code: "pipeline.py · run_batch()",
      detail: "Rows are written in parallel batches to the exact submission format (CSV / JSON / JSONL).",
      where: [{ file: "backend/app/pipeline.py", fn: "run_batch()" }],
      inputs: ["validated fields"],
      outputs: [p.output.path || "output file"],
    },
    {
      id: "eval", group: "evaluation", icon: Gauge, x: C0, y: 160,
      title: "Evaluation", sub: "accuracy · P/R/F1 · confusion", code: "evaluate.py · _eval_extract()",
      detail: "Per-field accuracy, exact-row match, macro precision/recall/F1 and a confusion matrix for every label field.",
      where: [{ file: "backend/app/evaluate.py", fn: "_eval_extract()" }],
      inputs: ["predicted rows", "gold labels"],
      outputs: ["eval_results.json", "history"],
    },
  ];
  const edges: EdgeSpec[] = [
    { from: "in", to: "prompt" },
    { from: "prompt", to: "llm" },
    { from: "llm", to: "val", out: "b", in: "t", label: "JSON" },
    { from: "val", to: "out", out: "l", in: "r" },
    { from: "out", to: "eval", out: "l", in: "r" },
  ];
  return {
    key: "extract",
    title: "System design",
    desc: "Structured extraction: each record becomes a prompt with field rules and examples, Gemini answers in schema-constrained JSON, and Pydantic validates it before it is written.",
    steps,
    edges,
    start: "llm",
    meta: [
      { label: "Mode", value: MODE_META.extract.long },
      { label: "Model", value: c.model, mono: true },
      { label: "Fallback", value: c.fallback_model, mono: true },
      { label: "Fields", value: String(p.output.fields.length) },
      { label: "Few-shot", value: String(p.few_shot.length) },
      { label: "Output", value: (p.output.format || "json").toUpperCase() },
    ],
  };
}

/** The flow for the active problem. `docs`: policy file names (Atlas only; shown when known). */
export function buildFlow(c: AppConfig, docs: string[] | null = null): FlowSpec {
  if (isAtlasEngine(c.problem)) return atlasFlow(c, docs);
  if (c.problem.mode === "rag") return ragFlow(c);
  if (c.problem.mode === "agent") return agentFlow(c);
  return extractFlow(c);
}
