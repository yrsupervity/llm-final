"use client";
import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { ChatTurn, Source, StreamEvent, streamChat } from "./api";
import { useConfig } from "./config-context";

export type TraceItem = { kind: "step" | "call" | "result"; label: string; data?: unknown; ms?: number };
export type Msg = {
  id: string;
  role: "user" | "assistant";
  content: string;
  trace: TraceItem[];
  sources: Source[];
  fields?: Record<string, unknown>;
  /** Short replies the student could send next, suggested by the engine. */
  suggestions?: string[];
  latency?: number;
  error?: string;
  pending?: boolean;
  stopped?: boolean;
};

type Ctx = {
  msgs: Msg[];
  busy: boolean;
  /** Assistant card opened to the full conversation (vs. the dashboard). */
  expanded: boolean;
  /** Microphone is capturing speech (drives the orb). */
  listening: boolean;
  /** Assistant message whose trace and sources the inspector shows. */
  selectedId: string | null;
  /** Citation number the reader clicked, highlighted in the sources panel. */
  activeSource: number | null;
  send: (text: string) => void;
  stop: () => void;
  reset: () => void;
  retry: (assistantId: string) => void;
  setExpanded: (v: boolean) => void;
  setListening: (v: boolean) => void;
  select: (id: string | null) => void;
  focusSource: (n: number | null) => void;
};

const noop = () => {};
const ChatContext = createContext<Ctx>({
  msgs: [],
  busy: false,
  expanded: false,
  listening: false,
  selectedId: null,
  activeSource: null,
  send: noop,
  stop: noop,
  reset: noop,
  retry: noop,
  setExpanded: noop,
  setListening: noop,
  select: noop,
  focusSource: noop,
});

const uid = () => Math.random().toString(36).slice(2, 10);

function humanError(err: unknown) {
  const text = err instanceof Error ? err.message : String(err);
  if (/failed to fetch|networkerror|load failed/i.test(text)) return "Can't reach the backend. Is “python main.py serve” running?";
  return text;
}

type Conversation = { key: string | null; msgs: Msg[]; expanded: boolean };

export function ChatProvider({ children }: { children: React.ReactNode }) {
  const { config, refreshUsage } = useConfig();
  // One conversation per problem file, kept in sessionStorage: it survives navigation and reloads, not a new tab.
  const key = config?.file ? `atlas-chat:${config.file}` : null;
  const [conv, setConv] = useState<Conversation>({ key: null, msgs: [], expanded: false });
  const [busy, setBusy] = useState(false);
  const [listening, setListening] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [activeSource, setActiveSource] = useState<number | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const busyRef = useRef(false);
  const convRef = useRef(conv);
  convRef.current = conv;

  // Restore the conversation of the active problem.
  useEffect(() => {
    if (!key) return;
    abortRef.current?.abort();
    let msgs: Msg[] = [];
    let expanded = false;
    try {
      const saved = JSON.parse(sessionStorage.getItem(key) ?? "null");
      msgs = (saved?.msgs ?? []).map((m: Msg) =>
        m.pending ? { ...m, pending: false, error: m.content ? m.error : (m.error ?? "Interrupted by a page reload.") } : m,
      );
      expanded = !!saved?.expanded;
    } catch {}
    setConv({ key, msgs, expanded });
    setSelectedId(null);
    setActiveSource(null);
  }, [key]);

  // Persist only once the stored conversation belongs to the active key.
  useEffect(() => {
    if (!conv.key || conv.key !== key) return;
    try {
      sessionStorage.setItem(conv.key, JSON.stringify({ msgs: conv.msgs, expanded: conv.expanded }));
    } catch {}
  }, [conv, key]);

  const patch = useCallback((id: string, fn: (m: Msg) => Msg) => {
    setConv((c) => ({ ...c, msgs: c.msgs.map((m) => (m.id === id ? fn(m) : m)) }));
  }, []);

  /** `prior` = the messages before this question (memory is built from them). */
  const run = useCallback(
    async (text: string, prior: Msg[]) => {
      const q = text.trim();
      if (!q || busyRef.current) return;
      busyRef.current = true;
      setBusy(true);
      // Conversation memory: the last 6 finished turns of this chat, oldest first.
      const history: ChatTurn[] = prior
        .filter((m) => m.content.trim() !== "" && !m.pending && !m.error)
        .slice(-6)
        .map((m) => ({ role: m.role, text: m.content }));
      const aid = uid();
      setConv((c) => ({
        ...c,
        expanded: true,
        msgs: [
          ...c.msgs,
          { id: uid(), role: "user", content: q, trace: [], sources: [] },
          { id: aid, role: "assistant", content: "", trace: [], sources: [], pending: true },
        ],
      }));
      setSelectedId(aid);
      setActiveSource(null);
      const ctrl = new AbortController();
      abortRef.current = ctrl;
      try {
        await streamChat(
          q,
          (e: StreamEvent) => {
            switch (e.type) {
              case "token":
                patch(aid, (m) => ({ ...m, content: m.content + e.text }));
                break;
              case "step":
                patch(aid, (m) => ({ ...m, trace: [...m.trace, { kind: "step", label: e.label }] }));
                break;
              case "tool_call":
                patch(aid, (m) => ({ ...m, trace: [...m.trace, { kind: "call", label: e.name, data: e.args }] }));
                break;
              case "tool_result":
                patch(aid, (m) => ({ ...m, trace: [...m.trace, { kind: "result", label: e.name, data: e.result, ms: e.ms }] }));
                break;
              case "sources":
                patch(aid, (m) => ({ ...m, sources: e.sources }));
                break;
              case "fields":
                patch(aid, (m) => ({ ...m, fields: e.fields }));
                break;
              case "suggestions":
                patch(aid, (m) => ({ ...m, suggestions: e.items.filter((s) => typeof s === "string" && s.trim()) }));
                break;
              case "done":
                patch(aid, (m) => ({ ...m, latency: e.latency_ms, pending: false }));
                break;
              case "error":
                patch(aid, (m) => ({ ...m, error: e.message, pending: false }));
                break;
            }
          },
          ctrl.signal,
          history,
        );
      } catch (err) {
        if (!ctrl.signal.aborted) patch(aid, (m) => ({ ...m, error: humanError(err) }));
      } finally {
        const aborted = ctrl.signal.aborted;
        patch(aid, (m) => ({
          ...m,
          pending: false,
          stopped: aborted || m.stopped,
          error: !aborted && !m.error && !m.content && !m.fields ? "The answer stream ended without a reply." : m.error,
        }));
        busyRef.current = false;
        setBusy(false);
        abortRef.current = null;
        refreshUsage();
      }
    },
    [patch, refreshUsage],
  );

  const send = useCallback((text: string) => run(text, convRef.current.msgs), [run]);
  const stop = useCallback(() => abortRef.current?.abort(), []);

  const reset = useCallback(() => {
    abortRef.current?.abort();
    setConv((c) => ({ ...c, msgs: [] }));
    setSelectedId(null);
    setActiveSource(null);
  }, []);

  const retry = useCallback(
    (assistantId: string) => {
      const msgs = convRef.current.msgs;
      const i = msgs.findIndex((m) => m.id === assistantId);
      const question = i > 0 && msgs[i - 1].role === "user" ? msgs[i - 1].content : null;
      if (!question || busyRef.current) return;
      const prior = msgs.filter((_, j) => j !== i && j !== i - 1);
      setConv((c) => ({ ...c, msgs: prior }));
      run(question, prior);
    },
    [run],
  );

  const setExpanded = useCallback((v: boolean) => setConv((c) => ({ ...c, expanded: v })), []);
  const focusSource = useCallback((n: number | null) => setActiveSource(n), []);
  const select = useCallback((id: string | null) => {
    setSelectedId(id);
    setActiveSource(null);
  }, []);

  const msgs = conv.key === key ? conv.msgs : [];
  const expanded = conv.key === key ? conv.expanded : false;

  return (
    <ChatContext.Provider
      value={{ msgs, busy, expanded, listening, selectedId, activeSource, send, stop, reset, retry, setExpanded, setListening, select, focusSource }}
    >
      {children}
    </ChatContext.Provider>
  );
}

export const useChat = () => useContext(ChatContext);
