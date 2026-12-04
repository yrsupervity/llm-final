"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { ArrowUp, Loader2, Mic, Paperclip, Square } from "lucide-react";
import { isAtlasEngine, uploadFile } from "@/lib/api";
import { useChat } from "@/lib/chat-context";
import { useConfig } from "@/lib/config-context";
import { useToast } from "../toast";
import { cn } from "../ui";

/** True on phone-width screens; a long placeholder can't fit one line there (and textarea placeholders don't ellipsize). */
function useNarrow(query = "(max-width: 639px)") {
  const [narrow, setNarrow] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia(query);
    const update = () => setNarrow(mq.matches);
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, [query]);
  return narrow;
}

/* ---------------------------------------------------------------- voice input (Web Speech API, no backend) */
type Recognition = {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  start: () => void;
  stop: () => void;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
};

const SPEECH_ERRORS: Record<string, string> = {
  "not-allowed": "Microphone access was blocked. Allow it in the browser's site settings.",
  "service-not-allowed": "Microphone access was blocked. Allow it in the browser's site settings.",
  network: "Voice input needs an internet connection in this browser.",
  "no-speech": "Didn't catch anything. Try again a little closer to the mic.",
  "audio-capture": "No microphone was found.",
};

function useSpeech(onText: (text: string) => void, onError: (msg: string) => void) {
  const { setListening } = useChat();
  const [supported, setSupported] = useState(false);
  const [listening, setLocal] = useState(false);
  const rec = useRef<Recognition | null>(null);

  useEffect(() => {
    const w = window as unknown as { SpeechRecognition?: unknown; webkitSpeechRecognition?: unknown };
    setSupported(!!(w.SpeechRecognition || w.webkitSpeechRecognition));
  }, []);

  const set = useCallback(
    (v: boolean) => {
      setLocal(v);
      setListening(v);
    },
    [setListening],
  );

  const start = useCallback(
    (current: string) => {
      const w = window as unknown as { SpeechRecognition?: new () => Recognition; webkitSpeechRecognition?: new () => Recognition };
      const SR = w.SpeechRecognition ?? w.webkitSpeechRecognition;
      if (!SR) return;
      const r = new SR();
      r.lang = navigator.language || "en-US";
      r.interimResults = true;
      r.continuous = false;
      const base = current.trim() ? current.trimEnd() + " " : "";
      r.onresult = (e) => {
        let text = "";
        for (let i = 0; i < e.results.length; i++) text += e.results[i][0].transcript;
        onText(base + text);
      };
      r.onerror = (e) => {
        if (e.error !== "aborted") onError(SPEECH_ERRORS[e.error] ?? `Voice input failed (${e.error}).`);
        set(false);
      };
      r.onend = () => set(false);
      try {
        r.start();
        rec.current = r;
        set(true);
      } catch {
        set(false);
      }
    },
    [onText, onError, set],
  );

  const stop = useCallback(() => rec.current?.stop(), []);
  useEffect(() => () => rec.current?.stop(), []);
  return { supported, listening, start, stop };
}

/* ---------------------------------------------------------------- composer */
function RoundButton({ label, onClick, active, disabled, children }: { label: string; onClick: () => void; active?: boolean; disabled?: boolean; children: React.ReactNode }) {
  return (
    <motion.button
      type="button"
      whileTap={{ scale: 0.92 }}
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      title={label}
      className={cn(
        "relative grid h-11 w-11 shrink-0 place-items-center rounded-full bg-panel text-muted shadow-card ring-1 ring-black/[0.05] transition-colors duration-200 hover:text-fg disabled:opacity-50",
        active && "text-accent ring-accent/30",
      )}
    >
      {active && <span className="absolute inset-0 animate-halo rounded-full border border-accent/50" />}
      {children}
    </motion.button>
  );
}

export function Composer({ placeholder = "Ask me anything…", autoFocus = false, className }: { placeholder?: string; autoFocus?: boolean; className?: string }) {
  const { send, busy, stop } = useChat();
  const { config } = useConfig();
  const toast = useToast();
  const narrow = useNarrow();
  const [text, setText] = useState("");
  const [uploading, setUploading] = useState(false);
  const ta = useRef<HTMLTextAreaElement>(null);
  const file = useRef<HTMLInputElement>(null);
  const speech = useSpeech(setText, (m) => toast(m, "bad"));

  const p = config?.problem;
  // Attach only where the model will actually read the file: RAG re-indexes uploads, extract reads text.
  const attach = p && !isAtlasEngine(p) ? (p.mode === "rag" ? "upload" : p.mode === "extract" ? "read" : null) : null;

  useEffect(() => {
    const el = ta.current;
    if (!el) return;
    // Empty: one line. Chrome counts a wrapped placeholder in scrollHeight, which would grow an empty box.
    if (!text) {
      el.style.height = "";
      return;
    }
    el.style.height = "0px";
    el.style.height = `${Math.min(el.scrollHeight, 168)}px`;
  }, [text]);

  useEffect(() => {
    if (autoFocus) ta.current?.focus({ preventScroll: true });
  }, [autoFocus]);

  // "/" focuses the composer from anywhere on the page.
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (e.key !== "/" || e.metaKey || e.ctrlKey || e.altKey) return;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable)) return;
      e.preventDefault();
      ta.current?.focus();
    };
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, []);

  const submit = () => {
    if (!text.trim() || busy) return;
    speech.stop();
    send(text);
    setText("");
  };

  async function onFile(f: File) {
    if (attach === "read") {
      const content = await f.text();
      setText(content.slice(0, 20000));
      toast(`Loaded ${f.name} into the message`, "good");
      ta.current?.focus();
      return;
    }
    setUploading(true);
    try {
      const r = await uploadFile(f);
      toast(`Added ${r.saved.split("/").pop()} and rebuilt the index`, "good");
    } catch (e) {
      toast(`Upload failed: ${e instanceof Error ? e.message : String(e)}`, "bad");
    } finally {
      setUploading(false);
    }
  }

  return (
    <div
      className={cn(
        "flex items-end gap-2 rounded-[30px] border border-line bg-subtle p-2 transition-[border-color,box-shadow,background-color] duration-200",
        "focus-within:border-accent focus-within:bg-panel focus-within:shadow-[0_0_0_4px_rgba(37,99,235,0.12)]",
        className,
      )}
    >
      {attach && (
        <>
          <input
            ref={file}
            type="file"
            hidden
            accept={attach === "read" ? ".txt,.md,.csv,.json" : ".pdf,.txt,.md,.docx,.html,.htm"}
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (f) onFile(f);
            }}
          />
          <RoundButton label={attach === "read" ? "Load a text file into the message" : "Add a document to the knowledge base"} onClick={() => file.current?.click()} disabled={uploading}>
            {uploading ? <Loader2 size={18} className="animate-spin" /> : <Paperclip size={18} />}
          </RoundButton>
        </>
      )}
      <textarea
        ref={ta}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            submit();
          }
        }}
        rows={1}
        placeholder={speech.listening ? "Listening…" : narrow && placeholder.length > 28 ? "Ask me anything…" : placeholder}
        aria-label="Message"
        className={cn("max-h-[168px] min-h-[44px] flex-1 resize-none bg-transparent py-[11px] text-[15px] leading-[22px] text-fg outline-none placeholder:truncate placeholder:text-faint", attach ? "px-1.5" : "px-4")}
      />
      {speech.supported && (
        <RoundButton label={speech.listening ? "Stop listening" : "Speak your question"} onClick={() => (speech.listening ? speech.stop() : speech.start(text))} active={speech.listening}>
          <Mic size={18} />
        </RoundButton>
      )}
      <AnimatePresence mode="wait" initial={false}>
        {busy ? (
          <motion.button
            key="stop"
            type="button"
            initial={{ scale: 0.6, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            exit={{ scale: 0.6, opacity: 0 }}
            whileTap={{ scale: 0.92 }}
            onClick={stop}
            aria-label="Stop"
            title="Stop"
            className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-fg text-white shadow-lift"
          >
            <Square size={14} fill="currentColor" />
          </motion.button>
        ) : (
          <motion.button
            key="send"
            type="button"
            initial={{ scale: 0.6, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            exit={{ scale: 0.6, opacity: 0 }}
            whileTap={{ scale: 0.92 }}
            onClick={submit}
            disabled={!text.trim()}
            aria-label="Send"
            title="Send (Enter)"
            className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-gradient-to-b from-[#3b82f6] to-[#2563eb] text-white shadow-glow transition-opacity disabled:opacity-60"
          >
            <ArrowUp size={19} strokeWidth={2.4} />
          </motion.button>
        )}
      </AnimatePresence>
    </div>
  );
}
