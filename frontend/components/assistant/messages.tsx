"use client";
import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { ArrowDown, ArrowUp, Ban, Check, CircleHelp, Copy, FileText, RotateCcw, Timer, TriangleAlert, Wrench } from "lucide-react";
import { isAtlasEngine } from "@/lib/api";
import { Msg, useChat } from "@/lib/chat-context";
import { useConfig } from "@/lib/config-context";
import { STATUS_LABEL, parseReasoning, parseSource } from "@/lib/format";
import { MiniOrb } from "../orb";
import { Badge, cn } from "../ui";
import { ease } from "../motion";

/* ---------------------------------------------------------------- helpers */
export const STATUS_TONE: Record<string, "good" | "warn" | "accent" | "muted"> = {
  answered: "good",
  answered_with_assumption: "warn",
  clarification_needed: "accent",
  not_available: "muted",
};

/** Atlas answers carry source + confidence_or_reasoning; extraction answers carry schema fields. */
export function isAtlasFields(f?: Record<string, unknown>) {
  return !!f && ("confidence_or_reasoning" in f || "source" in f);
}

/** Status and confidence: the engine reports them directly in fields; older runs only have them inside confidence_or_reasoning. */
export function answerInfo(f?: Record<string, unknown>) {
  const parsed = parseReasoning(f?.confidence_or_reasoning);
  const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
  return {
    ...parsed,
    status: str(f?.status) ?? parsed.status,
    confidence: (str(f?.confidence) ?? parsed.confidence)?.toLowerCase() ?? null,
  };
}

/** Engine-suggested next replies. A click sends the text exactly as if it had been typed. */
function Suggestions({ items }: { items: string[] }) {
  const { send } = useChat();
  return (
    <div className="mt-3 flex flex-wrap gap-2 pl-1">
      {items.map((s, i) => (
        <motion.button
          key={`${i}-${s}`}
          type="button"
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.15 + i * 0.06, duration: 0.35, ease }}
          whileHover={{ y: -2 }}
          whileTap={{ scale: 0.98 }}
          onClick={() => send(s)}
          title={s}
          className="group inline-flex max-w-full items-center gap-1.5 rounded-full border border-accent/20 bg-accent/[0.05] px-3 py-1.5 text-[13px] font-medium text-accent transition-colors duration-200 hover:bg-accent/10"
        >
          <span className="min-w-0 truncate">{s}</span>
          <ArrowUp size={12} className="shrink-0 rotate-45 transition-transform duration-200 group-hover:rotate-90" />
        </motion.button>
      ))}
    </div>
  );
}

/** Turn "[2]" into a link the markdown renderer shows as a clickable citation (only for real source numbers). */
function linkCitations(text: string, max: number) {
  if (!max) return text;
  return text.replace(/\[(\d{1,2})\](?!\()/g, (m, n) => (Number(n) >= 1 && Number(n) <= max ? `[[${n}]](#cite-${n})` : m));
}

function Markdown({ text, sources }: { text: string; sources: number }) {
  const { focusSource } = useChat();
  return (
    <div className="prose prose-sm max-w-none text-[15px] leading-relaxed text-fg prose-p:my-1.5 prose-p:leading-relaxed prose-a:text-accent prose-strong:text-fg prose-li:my-0.5 prose-table:text-xs">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          a: ({ href, children }) => {
            if (href?.startsWith("#cite-")) {
              const n = Number(href.slice(6));
              return (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    focusSource(n);
                  }}
                  className="mx-0.5 inline-grid h-[18px] min-w-[18px] translate-y-[-1px] place-items-center rounded-md bg-accent/10 px-1 align-middle text-[10px] font-semibold text-accent no-underline transition-colors hover:bg-accent hover:text-white"
                  aria-label={`Show source ${n}`}
                >
                  {n}
                </button>
              );
            }
            return (
              <a href={href} target="_blank" rel="noreferrer">
                {children}
              </a>
            );
          },
        }}
      >
        {linkCitations(text, sources)}
      </ReactMarkdown>
    </div>
  );
}

function Working({ m }: { m: Msg }) {
  const step = [...m.trace].reverse().find((t) => t.kind === "step")?.label ?? "Starting";
  const calls = m.trace.filter((t) => t.kind === "call");
  return (
    <div className="space-y-2.5">
      <div className="flex items-center gap-2.5 text-sm">
        <span className="flex gap-1">
          {[0, 1, 2].map((i) => (
            <span key={i} className="h-1.5 w-1.5 animate-pulseDot rounded-full bg-accent" style={{ animationDelay: `${i * 0.15}s` }} />
          ))}
        </span>
        <AnimatePresence mode="wait">
          <motion.span
            key={step}
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            className="animate-sheen bg-[linear-gradient(90deg,rgb(var(--muted))_0%,rgb(var(--fg))_50%,rgb(var(--muted))_100%)] bg-[length:200%_100%] bg-clip-text text-transparent"
          >
            {step}
          </motion.span>
        </AnimatePresence>
      </div>
      {calls.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {calls.map((c, i) => (
            <motion.span
              key={i}
              initial={{ opacity: 0, scale: 0.9 }}
              animate={{ opacity: 1, scale: 1 }}
              className="inline-flex items-center gap-1 rounded-full bg-accent/10 px-2 py-0.5 font-mono text-[11px] text-accent"
            >
              <Wrench size={10} /> {c.label}
            </motion.span>
          ))}
        </div>
      )}
    </div>
  );
}

function CopyButton({ text }: { text: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        navigator.clipboard?.writeText(text).then(() => {
          setDone(true);
          window.setTimeout(() => setDone(false), 1400);
        });
      }}
      className="inline-flex items-center gap-1 rounded-full px-2 py-1 text-[11px] text-muted transition-colors hover:bg-black/[0.04] hover:text-fg"
      aria-label="Copy answer"
    >
      {done ? <Check size={12} className="text-green-600" /> : <Copy size={12} />} {done ? "Copied" : "Copy"}
    </button>
  );
}

/** Status, confidence and where the answer came from, under each finished answer. */
function AnswerMeta({ m, atlas }: { m: Msg; atlas: boolean }) {
  const { focusSource } = useChat();
  const info = atlas && isAtlasFields(m.fields) ? answerInfo(m.fields) : null;
  const parts = atlas && isAtlasFields(m.fields) ? parseSource(m.fields?.source) : [];
  return (
    <motion.div initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.35, ease }} className="mt-2 flex flex-wrap items-center gap-1.5 pl-1">
      {info?.status && (
        <Badge tone={STATUS_TONE[info.status] ?? "muted"}>
          {info.status === "not_available" ? <Ban size={11} /> : info.status === "clarification_needed" ? <CircleHelp size={11} /> : info.status === "answered_with_assumption" ? <TriangleAlert size={11} /> : <Check size={11} />}
          {STATUS_LABEL[info.status] ?? info.status}
        </Badge>
      )}
      {info?.confidence && <Badge tone="muted">{info.confidence} confidence</Badge>}
      {parts.map((s, i) => (
        <Badge key={i} tone="cyan" className="font-mono" title={s.kind === "tool" ? "Live backend tool" : "Policy document"}>
          {s.kind === "tool" ? <Wrench size={11} className="text-accent" /> : <FileText size={11} className="text-accent" />}
          {s.name}
        </Badge>
      ))}
      {atlas && isAtlasFields(m.fields) && parts.length === 0 && (
        <Badge tone="muted">
          <Ban size={11} /> source: none
        </Badge>
      )}
      {!atlas &&
        m.sources.map((s) => (
          <button key={s.n} type="button" onClick={() => focusSource(s.n)} className="rounded-full">
            <Badge tone="cyan" className="transition-colors hover:bg-accent/10 hover:text-accent">
              [{s.n}] {s.source}
            </Badge>
          </button>
        ))}
      {m.latency != null && (
        <span className="num ml-1 inline-flex items-center gap-1 text-[11px] text-muted">
          <Timer size={12} /> {(m.latency / 1000).toFixed(1)}s
        </span>
      )}
      {m.content && <CopyButton text={m.content} />}
    </motion.div>
  );
}

/* ---------------------------------------------------------------- one message */
function Message({ m, selected, latest }: { m: Msg; selected: boolean; latest: boolean }) {
  const { select, retry, busy } = useChat();
  const { config } = useConfig();
  const atlas = isAtlasEngine(config?.problem) || isAtlasFields(m.fields);

  if (m.role === "user") {
    return (
      <motion.div layout="position" initial={{ opacity: 0, y: 10, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} transition={{ duration: 0.35, ease }} className="flex justify-end">
        <div className="max-w-[80%] whitespace-pre-wrap rounded-[22px] rounded-br-[8px] bg-gradient-to-b from-[#3b82f6] to-[#2563eb] px-4 py-2.5 text-[15px] leading-relaxed text-white shadow-[0_10px_24px_-14px_rgba(37,99,235,0.9)]">
          {m.content}
        </div>
      </motion.div>
    );
  }

  const fieldsAsChips = m.fields && !isAtlasFields(m.fields);
  return (
    <motion.div layout="position" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.4, ease }} className="flex gap-3">
      <div className="pt-1">
        <MiniOrb size={30} busy={m.pending} />
      </div>
      <div className="min-w-0 max-w-[88%] flex-1">
        <div
          role="button"
          tabIndex={0}
          onClick={() => select(m.id)}
          onKeyDown={(e) => e.key === "Enter" && select(m.id)}
          className={cn(
            "cursor-pointer rounded-[22px] rounded-tl-[8px] border px-4 py-3 text-left transition-[border-color,box-shadow,background-color] duration-300",
            selected ? "border-accent/30 bg-accent/[0.025] shadow-[0_0_0_4px_rgba(37,99,235,0.06)]" : "border-line bg-panel hover:border-black/10",
          )}
          aria-label="Show this answer's trace and sources"
        >
          {m.pending && !m.content && <Working m={m} />}
          {m.content && (
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.4 }}>
              <Markdown text={m.content} sources={m.sources.length} />
              {m.pending && <span className="ml-0.5 inline-block h-4 w-[2px] translate-y-0.5 animate-blink bg-fg" />}
            </motion.div>
          )}
          {fieldsAsChips && (
            <div className="mt-3 flex flex-wrap gap-1.5">
              {Object.entries(m.fields!).map(([k, v]) => (
                <Badge key={k} tone="cyan">
                  <span className="text-muted">{k}</span> {Array.isArray(v) ? v.join(", ") : String(v).slice(0, 60)}
                </Badge>
              ))}
            </div>
          )}
          {m.stopped && !m.content && <div className="text-sm text-muted">Stopped.</div>}
          {m.error && (
            <div className="mt-1 flex flex-wrap items-center gap-2 rounded-2xl bg-red-50 px-3 py-2 text-[13px] text-red-700 ring-1 ring-inset ring-red-600/15">
              <TriangleAlert size={14} className="shrink-0" />
              <span className="min-w-0 flex-1">{m.error}</span>
              {!busy && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    retry(m.id);
                  }}
                  className="inline-flex items-center gap-1 rounded-full bg-white px-2.5 py-1 text-xs font-medium text-red-700 shadow-card ring-1 ring-red-600/15 hover:bg-red-50"
                >
                  <RotateCcw size={12} /> Retry
                </button>
              )}
            </div>
          )}
        </div>
        {!m.pending && (m.content || m.fields) && <AnswerMeta m={m} atlas={atlas} />}
        {/* Suggestions only make sense as the next turn, so only the latest answer shows them. */}
        {latest && !busy && !m.pending && !!m.suggestions?.length && <Suggestions items={m.suggestions} />}
      </div>
    </motion.div>
  );
}

/* ---------------------------------------------------------------- list with polite auto-scroll */
/** Follows new content only while the reader is at the bottom; otherwise offers a "Jump to latest" button. */
export function MessageList({ empty }: { empty: React.ReactNode }) {
  const { msgs, selectedId } = useChat();
  const box = useRef<HTMLDivElement>(null);
  const atBottom = useRef(true);
  const [showJump, setShowJump] = useState(false);
  const lastAssistant = [...msgs].reverse().find((m) => m.role === "assistant")?.id ?? null;
  const selected = selectedId ?? lastAssistant;
  const signature = msgs.map((m) => `${m.id}:${m.content.length}:${m.trace.length}:${m.pending ? 1 : 0}`).join("|");

  useEffect(() => {
    const el = box.current;
    if (!el || !signature) return; // empty state: stay at the top so the greeting is visible
    if (atBottom.current) el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
    else setShowJump(true);
  }, [signature]);

  // A new question always scrolls into view; a cleared chat goes back to the top.
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    atBottom.current = true;
    if (msgs.length === 0) {
      setShowJump(false);
      el.scrollTo({ top: 0 });
      return;
    }
    el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
  }, [msgs.length]);

  return (
    <div className="relative min-h-0 flex-1">
      <div
        ref={box}
        onScroll={(e) => {
          const el = e.currentTarget;
          atBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
          if (atBottom.current) setShowJump(false);
        }}
        className="h-full space-y-6 overflow-y-auto px-5 py-6 md:px-7"
      >
        {msgs.length === 0 ? empty : msgs.map((m) => <Message key={m.id} m={m} selected={m.id === selected} latest={m.id === lastAssistant} />)}
      </div>
      <AnimatePresence>
        {showJump && (
          <motion.button
            type="button"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 8 }}
            onClick={() => {
              const el = box.current;
              if (!el) return;
              atBottom.current = true;
              setShowJump(false);
              el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
            }}
            className="absolute inset-x-0 bottom-3 mx-auto flex w-fit items-center gap-1.5 rounded-full border border-black/[0.06] bg-white px-3 py-1.5 text-xs font-medium text-fg shadow-lift"
          >
            <ArrowDown size={13} /> Jump to latest
          </motion.button>
        )}
      </AnimatePresence>
    </div>
  );
}
