"use client";
import { createContext, useCallback, useContext, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { CircleCheck, Info, TriangleAlert } from "lucide-react";
import { cn } from "./ui";

type Tone = "info" | "good" | "bad";
type Toast = { id: number; text: string; tone: Tone };
const ToastContext = createContext<(text: string, tone?: Tone) => void>(() => {});

let next = 1;

/** Short confirmations and errors (uploads, voice input, copy), stacked at the bottom centre. */
export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [items, setItems] = useState<Toast[]>([]);
  const push = useCallback((text: string, tone: Tone = "info") => {
    const id = next++;
    setItems((t) => [...t.slice(-2), { id, text, tone }]);
    window.setTimeout(() => setItems((t) => t.filter((x) => x.id !== id)), 4200);
  }, []);
  return (
    <ToastContext.Provider value={push}>
      {children}
      <div className="pointer-events-none fixed inset-x-0 bottom-6 z-[60] flex flex-col items-center gap-2 px-4" aria-live="polite">
        <AnimatePresence initial={false}>
          {items.map((t) => {
            const Icon = t.tone === "good" ? CircleCheck : t.tone === "bad" ? TriangleAlert : Info;
            return (
              <motion.div
                key={t.id}
                layout
                initial={{ opacity: 0, y: 16, scale: 0.96 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 8, scale: 0.96 }}
                className="pointer-events-auto flex max-w-md items-center gap-2.5 rounded-full border border-black/[0.06] bg-white/95 py-2.5 pl-3.5 pr-5 text-sm shadow-lift backdrop-blur"
              >
                <Icon size={16} className={cn(t.tone === "good" ? "text-green-600" : t.tone === "bad" ? "text-red-600" : "text-accent")} />
                <span className="text-fg/90">{t.text}</span>
              </motion.div>
            );
          })}
        </AnimatePresence>
      </div>
    </ToastContext.Provider>
  );
}

export const useToast = () => useContext(ToastContext);
