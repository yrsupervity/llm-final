"use client";
import { forwardRef, useEffect } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { ArrowRight, Maximize2, MessagesSquare, Minimize2, Plus } from "lucide-react";
import { isAtlasEngine, type Problem } from "@/lib/api";
import { useChat } from "@/lib/chat-context";
import { useConfig } from "@/lib/config-context";
import { Orb, type OrbState } from "../orb";
import { Button, IconButton, IconChip, cn } from "../ui";
import { ease } from "../motion";
import { Composer } from "./composer";
import { Inspector } from "./inspector";
import { MessageList } from "./messages";
import { topicFor } from "./topics";

const CARD_SPRING = { type: "spring", stiffness: 260, damping: 32 } as const;

export function useOrbState(): OrbState {
  const { busy, listening } = useChat();
  const { error } = useConfig();
  return error ? "offline" : listening ? "listening" : busy ? "thinking" : "idle";
}

function placeholderFor(p?: Problem) {
  if (!p) return "Ask me anything…";
  if (isAtlasEngine(p)) return "Ask about exams, attendance, results, tickets or campus policy…";
  if (p.mode === "extract") return "Paste text to extract structured fields…";
  if (p.mode === "agent") return "Ask a question about the data…";
  return "Ask a question about the documents…";
}

/* ---------------------------------------------------------------- quick actions */
export function QuickTiles({ questions, wide = false }: { questions: string[]; wide?: boolean }) {
  const { send, busy } = useChat();
  return (
    <div className={cn("grid grid-cols-1 gap-3", wide ? "sm:grid-cols-2 xl:grid-cols-3" : "sm:grid-cols-2")}>
      {questions.map((q, i) => {
        const t = topicFor(q, i);
        const Icon = t.icon;
        return (
          <motion.button
            key={q}
            type="button"
            disabled={busy}
            onClick={() => send(q)}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.12 + i * 0.05, duration: 0.45, ease }}
            whileHover={{ y: -2 }}
            whileTap={{ scale: 0.98 }}
            title={q}
            className="group flex min-w-0 items-center gap-3 rounded-[20px] border border-line bg-panel p-3 pr-4 text-left shadow-[0_1px_2px_rgba(16,24,40,0.03)] transition-[border-color,box-shadow] duration-200 hover:border-accent/25 hover:shadow-soft disabled:pointer-events-none disabled:opacity-60"
          >
            <IconChip tone={t.tone} size={38}>
              <Icon size={17} />
            </IconChip>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[14px] font-medium text-fg">{t.label}</span>
              <span className={cn("block text-xs text-muted", wide ? "line-clamp-2 leading-[1.45]" : "truncate")}>{q}</span>
            </span>
            <ArrowRight size={15} className="shrink-0 -translate-x-1 text-faint opacity-0 transition-all duration-200 group-hover:translate-x-0 group-hover:opacity-100" />
          </motion.button>
        );
      })}
    </div>
  );
}

/* ---------------------------------------------------------------- dashboard card */
export const AssistantHubCard = forwardRef<HTMLElement>(function AssistantHubCard(_, ref) {
  const { config } = useConfig();
  const chat = useChat();
  const state = useOrbState();
  const p = config?.problem;
  const asked = chat.msgs.filter((m) => m.role === "user").length;
  const status =
    state === "offline" ? "The backend is offline" : state === "listening" ? "Listening…" : state === "thinking" ? "Working on it…" : "How can I help today?";
  return (
    <motion.section
      ref={ref}
      layoutId="assistant-card"
      transition={CARD_SPRING}
      style={{ borderRadius: 28 }}
      className="relative flex flex-col bg-panel p-6 shadow-pop ring-1 ring-black/[0.04] md:p-7 xl:h-full"
    >
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1, transition: { delay: 0.18, duration: 0.3 } }}
        exit={{ opacity: 0, transition: { duration: 0.1 } }}
        className="flex min-h-0 flex-1 flex-col"
      >
        <header className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-[22px] font-semibold tracking-tight">AI Assistant</h2>
            <p className="mt-0.5 truncate text-[13px] text-muted">{p?.title}</p>
          </div>
          <IconButton label="Open the full conversation" onClick={() => chat.setExpanded(true)}>
            <Maximize2 size={18} />
          </IconButton>
        </header>

        {/* flex-1: on wide screens the card is as tall as the widget columns, and the orb sits in the spare space */}
        <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-4 py-5">
          <Orb state={state} size={104} />
          <AnimatePresence mode="wait">
            <motion.p
              key={status}
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.25 }}
              className="text-[15px] font-medium text-fg/75"
            >
              {status}
            </motion.p>
          </AnimatePresence>
        </div>

        {asked > 0 && (
          <motion.button
            type="button"
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            onClick={() => chat.setExpanded(true)}
            className="mb-3 flex items-center justify-between gap-3 rounded-[18px] bg-accent/[0.06] px-4 py-2.5 text-left text-[13px] font-medium text-accent ring-1 ring-inset ring-accent/15 transition-colors hover:bg-accent/10"
          >
            <span className="flex items-center gap-2">
              <MessagesSquare size={15} /> Continue the conversation · {asked} question{asked === 1 ? "" : "s"}
            </span>
            <ArrowRight size={14} />
          </motion.button>
        )}

        {p && p.sample_questions.length > 0 && <QuickTiles questions={p.sample_questions.slice(0, 4)} />}
        <Composer className="mt-4" />
      </motion.div>
    </motion.section>
  );
});

/* ---------------------------------------------------------------- full conversation */
function EmptyChat() {
  const { config } = useConfig();
  const state = useOrbState();
  const p = config?.problem;
  return (
    <div className="flex min-h-full flex-col items-center justify-center gap-6 py-4 text-center">
      <Orb state={state} size={88} />
      <div>
        <h3 className="text-[22px] font-semibold tracking-tight">How can I help today?</h3>
        {p?.subtitle && <p className="mx-auto mt-1.5 max-w-lg text-sm leading-relaxed text-muted">{p.subtitle}</p>}
      </div>
      {p && p.sample_questions.length > 0 && (
        <div className="w-full max-w-3xl text-left">
          <QuickTiles questions={p.sample_questions} wide />
        </div>
      )}
    </div>
  );
}

export const ChatView = forwardRef<HTMLDivElement>(function ChatView(_, ref) {
  const chat = useChat();
  const { config } = useConfig();
  const state = useOrbState();
  const live = [...chat.msgs].reverse().find((m) => m.pending);
  // The chat fills the viewport; start it at the top even if the hub was scrolled when it opened.
  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, []);
  const status =
    state === "offline"
      ? "Backend offline"
      : state === "listening"
        ? "Listening…"
        : state === "thinking"
          ? ([...(live?.trace ?? [])].reverse().find((t) => t.kind === "step")?.label ?? "Working on it…")
          : "Ready";
  return (
    // lg:-mb-6 trims the shell's bottom padding so header + chat + gap equal exactly one viewport (no page scroll).
    <div ref={ref} className="grid grid-cols-1 gap-5 lg:-mb-6 lg:h-[calc(100dvh-7.5rem)] lg:grid-cols-[minmax(0,1fr)_360px] xl:grid-cols-[minmax(0,1fr)_400px]">
      <motion.section
        layoutId="assistant-card"
        transition={CARD_SPRING}
        style={{ borderRadius: 28 }}
        className="flex h-[78dvh] min-h-0 flex-col overflow-hidden bg-panel shadow-pop ring-1 ring-black/[0.04] lg:h-auto"
      >
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1, transition: { delay: 0.2, duration: 0.3 } }}
          exit={{ opacity: 0, transition: { duration: 0.1 } }}
          className="flex min-h-0 flex-1 flex-col"
        >
          <header className="flex items-center justify-between gap-3 border-b border-line px-5 py-3 md:px-6">
            <div className="flex min-w-0 items-center gap-3">
              <Orb state={state} size={34} />
              <div className="min-w-0">
                <div className="text-[15px] font-semibold tracking-tight">AI Assistant</div>
                <div className="truncate text-xs text-muted">{status}</div>
              </div>
            </div>
            <div className="flex items-center gap-1">
              {chat.msgs.length > 0 && !chat.busy && (
                <Button variant="ghost" size="sm" onClick={chat.reset}>
                  <Plus size={14} /> New chat
                </Button>
              )}
              <IconButton label="Back to the dashboard" onClick={() => chat.setExpanded(false)}>
                <Minimize2 size={18} />
              </IconButton>
            </div>
          </header>
          <MessageList empty={<EmptyChat />} />
          <div className="border-t border-line/70 p-3 md:p-4">
            <Composer autoFocus placeholder={placeholderFor(config?.problem)} />
            <div className="mt-2 hidden justify-end gap-3 px-2 text-[11px] text-faint sm:flex">
              <span>
                <span className="kbd">/</span> focus
              </span>
              <span>
                <span className="kbd">Enter</span> send
              </span>
              <span>
                <span className="kbd">Shift</span> + <span className="kbd">Enter</span> new line
              </span>
            </div>
          </div>
        </motion.div>
      </motion.section>
      <motion.div
        initial={{ opacity: 0, x: 24 }}
        animate={{ opacity: 1, x: 0, transition: { delay: 0.15, duration: 0.5, ease } }}
        exit={{ opacity: 0, x: 24, transition: { duration: 0.15 } }}
        className="min-h-0"
      >
        <Inspector className="lg:h-full" />
      </motion.div>
    </div>
  );
});
