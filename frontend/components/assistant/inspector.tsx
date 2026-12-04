"use client";
import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Ban, Check, ChevronRight, CircleHelp, FileText, ListTree, Loader2, Sparkles, TriangleAlert, Wrench } from "lucide-react";
import type { Source } from "@/lib/api";
import { Msg, TraceItem, useChat } from "@/lib/chat-context";
import { STATUS_LABEL, parseSource } from "@/lib/format";
import { Badge, Collapse, IconChip, cn } from "../ui";
import { ease } from "../motion";
import { STATUS_TONE, answerInfo, isAtlasFields } from "./messages";

function Panel({ title, icon, right, children, delay = 0 }: { title: string; icon: React.ReactNode; right?: React.ReactNode; children: React.ReactNode; delay?: number }) {
  return (
    <motion.section
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: 8 }}
      transition={{ duration: 0.45, delay, ease }}
      className="surface p-5"
    >
      <div className="mb-4 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 text-[15px] font-semibold tracking-tight">
          {icon}
          {title}
        </div>
        {right}
      </div>
      {children}
    </motion.section>
  );
}

function args(data: unknown) {
  if (!data || typeof data !== "object") return "";
  return Object.entries(data as Record<string, unknown>)
    .map(([k, v]) => `${k}=${typeof v === "string" ? v : JSON.stringify(v)}`)
    .join(", ");
}

function JsonBlock({ data }: { data: unknown }) {
  const [open, setOpen] = useState(false);
  const text = JSON.stringify(data, null, 2) ?? String(data);
  const flat = text.replace(/\s+/g, " ");
  return (
    <div className="mt-1.5">
      <button type="button" onClick={() => setOpen((o) => !o)} className="flex w-full items-center gap-1 text-left font-mono text-[11px] text-muted transition-colors hover:text-fg">
        <ChevronRight size={11} className={cn("shrink-0 transition-transform duration-300", open && "rotate-90")} />
        <span className="truncate">{flat.length > 72 ? flat.slice(0, 72) + "…" : flat}</span>
      </button>
      <Collapse open={open}>
        <pre className="mt-1.5 max-h-64 overflow-auto rounded-2xl bg-subtle p-3 font-mono text-[11px] leading-relaxed text-fg/90 ring-1 ring-inset ring-black/[0.05]">{text}</pre>
      </Collapse>
    </div>
  );
}

function TraceRow({ t, i, live }: { t: TraceItem; i: number; live: boolean }) {
  return (
    <motion.li initial={{ opacity: 0, x: -8 }} animate={{ opacity: 1, x: 0 }} transition={{ duration: 0.35, delay: Math.min(i * 0.03, 0.3), ease }} className="relative pl-9">
      <span className="absolute left-0 top-0">
        {t.kind === "call" ? (
          <IconChip tone="blue" size={24}>
            <Wrench size={11} />
          </IconChip>
        ) : t.kind === "result" ? (
          <IconChip tone="green" size={24}>
            <Check size={12} />
          </IconChip>
        ) : (
          <span className="grid h-6 w-6 place-items-center rounded-full bg-subtle ring-1 ring-black/[0.06]">
            {live ? <Loader2 size={12} className="animate-spin text-accent" /> : <Sparkles size={11} className="text-muted" />}
          </span>
        )}
      </span>
      <div className="flex items-baseline gap-2 pt-[3px] text-[13px]">
        <span className={cn("min-w-0", t.kind === "step" ? "text-fg/80" : "font-medium")}>
          {t.kind === "call" ? <span className="font-mono text-[12px]">{t.label}</span> : t.kind === "result" ? <><span className="font-mono text-[12px]">{t.label}</span> returned</> : t.label}
        </span>
        {t.ms != null && <span className="num ml-auto shrink-0 font-mono text-[10px] text-muted">{t.ms} ms</span>}
      </div>
      {t.kind === "call" && args(t.data) && <div className="mt-0.5 truncate font-mono text-[11px] text-muted">({args(t.data)})</div>}
      {t.kind === "result" && t.data != null && <JsonBlock data={t.data} />}
    </motion.li>
  );
}

function TracePanel({ m }: { m: Msg | null }) {
  const n = m?.trace.length ?? 0;
  return (
    <Panel title="Execution trace" icon={<ListTree size={16} className="text-muted" />} right={<Badge className="num">{n} events</Badge>}>
      {!m || n === 0 ? (
        <p className="text-sm leading-relaxed text-muted">Planning steps, tool calls and their results appear here, in order, while the answer is worked out.</p>
      ) : (
        <ol className="relative space-y-3.5">
          <span className="absolute bottom-3 left-3 top-3 w-px bg-line" />
          <AnimatePresence initial={false}>
            {m.trace.map((t, i) => (
              <TraceRow key={i} t={t} i={i} live={!!m.pending && i === n - 1 && t.kind === "step"} />
            ))}
          </AnimatePresence>
        </ol>
      )}
    </Panel>
  );
}

function ConfidenceBars({ level }: { level: string }) {
  const n = level === "high" ? 3 : level === "medium" ? 2 : level === "low" ? 1 : 0;
  return (
    <span className="inline-flex items-center gap-2">
      <span className="flex gap-1" aria-hidden>
        {[1, 2, 3].map((i) => (
          <span key={i} className={cn("h-1.5 w-5 rounded-full", i <= n ? "bg-accent" : "bg-accent/15")} />
        ))}
      </span>
      <span className="capitalize">{level}</span>
    </span>
  );
}

/** Atlas answer details: status, confidence, the source string built from the real call log, and the reasoning. */
function DetailsPanel({ m }: { m: Msg }) {
  const f = m.fields ?? {};
  if (!isAtlasFields(f)) {
    return (
      <Panel title="Extracted fields" icon={<FileText size={16} className="text-muted" />}>
        <dl className="divide-y divide-line">
          {Object.entries(f).map(([k, v]) => (
            <div key={k} className="flex items-start justify-between gap-4 py-2 text-[13px]">
              <dt className="text-muted">{k}</dt>
              <dd className="max-w-[60%] text-right font-medium">{Array.isArray(v) ? v.join(", ") : String(v)}</dd>
            </div>
          ))}
        </dl>
      </Panel>
    );
  }
  const info = answerInfo(f);
  const parts = parseSource(f.source);
  const StatusIcon = info.status === "not_available" ? Ban : info.status === "clarification_needed" ? CircleHelp : info.status === "answered_with_assumption" ? TriangleAlert : Check;
  return (
    <Panel title="Answer details" icon={<Sparkles size={16} className="text-muted" />} delay={0.05}>
      <dl className="space-y-3 text-[13px]">
        {info.status && (
          <div className="flex items-center justify-between gap-4">
            <dt className="text-muted">Status</dt>
            <dd>
              <Badge tone={STATUS_TONE[info.status] ?? "muted"}>
                <StatusIcon size={11} /> {STATUS_LABEL[info.status] ?? info.status}
              </Badge>
            </dd>
          </div>
        )}
        {info.confidence && (
          <div className="flex items-center justify-between gap-4">
            <dt className="text-muted">Confidence</dt>
            <dd className="text-fg">
              <ConfidenceBars level={info.confidence} />
            </dd>
          </div>
        )}
        <div>
          <dt className="mb-1.5 text-muted">Source</dt>
          <dd className="flex flex-wrap gap-1.5">
            {parts.length ? (
              parts.map((s, i) => (
                <Badge key={i} tone="cyan" className="font-mono">
                  {s.kind === "tool" ? <Wrench size={11} className="text-accent" /> : <FileText size={11} className="text-accent" />}
                  {s.name}
                </Badge>
              ))
            ) : (
              <Badge tone="muted">none</Badge>
            )}
          </dd>
          <p className="mt-1.5 text-[11px] text-faint">Built in code from the tools actually called and the documents cited, so it cannot be invented.</p>
        </div>
        {info.reasoning && (
          <div>
            <dt className="mb-1 text-muted">Reasoning</dt>
            <dd className="leading-relaxed text-fg/85">{info.reasoning}</dd>
          </div>
        )}
        {info.calls.length > 0 && (
          <div>
            <dt className="mb-1 text-muted">Tool calls</dt>
            <dd className="space-y-1">
              {info.calls.map((c, i) => (
                <div key={i} className="truncate rounded-xl bg-subtle px-2.5 py-1.5 font-mono text-[11px] text-fg/85" title={c}>
                  {c}
                </div>
              ))}
            </dd>
          </div>
        )}
      </dl>
    </Panel>
  );
}

function SourceRow({ s, ranked, active, index }: { s: Source; ranked: boolean; active: boolean; index: number }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!active) return;
    setOpen(true);
    ref.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [active]);
  return (
    <motion.div
      ref={ref}
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: index * 0.05, ease }}
      className={cn(
        "rounded-2xl border bg-panel transition-[border-color,box-shadow] duration-300",
        active ? "border-accent/40 shadow-[0_0_0_4px_rgba(37,99,235,0.08)]" : open ? "border-black/10" : "border-line hover:border-black/10",
      )}
    >
      <button type="button" onClick={() => setOpen((o) => !o)} className="flex w-full items-center gap-2.5 p-3 text-left text-[13px]">
        <IconChip tone="blue" size={28}>
          <FileText size={13} />
        </IconChip>
        <span className="min-w-0 flex-1">
          <span className="block truncate font-medium">{s.source}</span>
          <span className="num text-[11px] text-muted">
            [{s.n}]{ranked ? ` · p.${s.page} · score ${s.score.toFixed(3)}` : ""}
          </span>
        </span>
        <ChevronRight size={14} className={cn("shrink-0 text-muted transition-transform duration-300", open && "rotate-90")} />
      </button>
      {ranked && (
        <div className="mx-3 mb-3 h-1 overflow-hidden rounded-full bg-accent/10">
          <motion.div className="h-full rounded-full bg-accent" initial={{ width: 0 }} animate={{ width: `${Math.max(4, Math.min(100, s.score * 100))}%` }} transition={{ duration: 0.8, delay: 0.1 + index * 0.05, ease }} />
        </div>
      )}
      <Collapse open={open}>
        <p className="whitespace-pre-wrap border-t border-line px-3.5 py-3 text-xs leading-relaxed text-muted">{s.text || "No preview available."}</p>
      </Collapse>
    </motion.div>
  );
}

function SourcesPanel({ m, active }: { m: Msg; active: number | null }) {
  const ranked = m.sources.some((s) => s.score !== 1 || s.page !== 1);
  return (
    <Panel title={ranked ? "Retrieved context" : "Documents used"} icon={<FileText size={16} className="text-muted" />} right={<Badge className="num">{m.sources.length}</Badge>} delay={0.1}>
      <div className="space-y-2">
        {m.sources.map((s, i) => (
          <SourceRow key={`${m.id}-${s.n}`} s={s} ranked={ranked} active={active === s.n} index={i} />
        ))}
      </div>
    </Panel>
  );
}

export function Inspector({ className }: { className?: string }) {
  const { msgs, selectedId, activeSource } = useChat();
  const m = msgs.find((x) => x.id === selectedId) ?? [...msgs].reverse().find((x) => x.role === "assistant") ?? null;
  return (
    <div className={cn("min-h-0 space-y-4 overflow-y-auto pb-2", className)}>
      <TracePanel m={m} />
      <AnimatePresence>{m?.fields && <DetailsPanel key={`d-${m.id}`} m={m} />}</AnimatePresence>
      <AnimatePresence>{m && m.sources.length > 0 && <SourcesPanel key={`s-${m.id}`} m={m} active={activeSource} />}</AnimatePresence>
    </div>
  );
}
