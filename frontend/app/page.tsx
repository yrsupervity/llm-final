"use client";
import { forwardRef, useRef, useState } from "react";
import { AnimatePresence, LayoutGroup, motion } from "framer-motion";
import { RefreshCw, Terminal } from "lucide-react";
import { API } from "@/lib/api";
import { useChat } from "@/lib/chat-context";
import { useConfig } from "@/lib/config-context";
import { AssistantHubCard, ChatView } from "@/components/assistant/views";
import { DotField } from "@/components/dot-field";
import { Orb } from "@/components/orb";
import { Button, PageHeader, Skeleton, stagger } from "@/components/ui";

export default function Home() {
  const { config, error } = useConfig();
  const { expanded } = useChat();
  if (!config) return error ? <OfflineHero /> : <HubSkeleton />;
  if (!config.configured) return <SetupGuide />;
  return (
    <LayoutGroup>
      <AnimatePresence mode="popLayout" initial={false}>
        {expanded ? <ChatView key="chat" /> : <Hub key="hub" />}
      </AnimatePresence>
    </LayoutGroup>
  );
}

/* ---------------------------------------------------------------- home: the assistant only */
// The evaluation and spend panels were removed from the home page; their data stays in the backend
// (/api/eval/*, /api/usage) and on the evaluation pages.
const Hub = forwardRef<HTMLDivElement>(function Hub(_, ref) {
  const chat = useChat();
  const cardRef = useRef<HTMLElement>(null);
  const energy = chat.busy ? 1 : chat.listening ? 0.6 : 0;

  return (
    // xl:-mb-6 trims the shell's bottom padding so header + hub + gap is exactly one screen on wide displays.
    <motion.div ref={ref} className="relative xl:-mb-6" exit={{ opacity: 0, transition: { duration: 0.25 } }}>
      {/* Below xl the card spans the full width, so the halo would only show as a dotted frame: wide screens only. */}
      <DotField focusRef={cardRef} energy={energy} className="-inset-y-6 hidden xl:-inset-x-6 xl:block" />
      {/* Areas come from .hub-grid in globals.css; the assistant is first in reading order on every size. */}
      <div className="hub-grid relative">
        <Cell area="asst">
          <AssistantHubCard ref={cardRef} />
        </Cell>
      </div>
    </motion.div>
  );
});

function Cell({ area, children }: { area: string; children: React.ReactNode }) {
  return (
    <div className="min-h-0 min-w-0" style={{ gridArea: area }}>
      {children}
    </div>
  );
}

/* ---------------------------------------------------------------- loading, offline, setup */
function HubSkeleton() {
  return (
    <div className="hub-grid xl:-mb-6">
      <Cell area="asst">
        <Skeleton className="h-[480px] rounded-4xl xl:h-full" />
      </Cell>
    </div>
  );
}

function OfflineHero() {
  const { reload } = useConfig();
  const [busy, setBusy] = useState(false);
  return (
    <div className="relative grid min-h-[70vh] place-items-center">
      <DotField focus={{ x: 0.5, y: 0.45, w: 0.32, h: 0.42 }} reach={200} />
      <motion.div
        initial={{ opacity: 0, y: 14 }}
        animate={{ opacity: 1, y: 0 }}
        className="relative flex w-full max-w-md flex-col items-center rounded-4xl bg-panel p-8 text-center shadow-pop ring-1 ring-black/[0.04]"
      >
        <Orb state="offline" size={96} />
        <h1 className="mt-7 text-[22px] font-semibold tracking-tight">The backend is offline</h1>
        <p className="mt-2 text-sm leading-relaxed text-muted">
          Start the API, then this page connects by itself. It is expected at <span className="font-mono text-fg/80">{API}</span>.
        </p>
        <code className="mt-5 flex w-full items-center gap-2 rounded-2xl bg-subtle px-4 py-3 text-left font-mono text-[12px] text-fg/85 ring-1 ring-inset ring-black/[0.05]">
          <Terminal size={14} className="shrink-0 text-muted" /> cd backend &amp;&amp; python main.py serve
        </code>
        <Button
          className="mt-5"
          variant="secondary"
          onClick={async () => {
            setBusy(true);
            await reload();
            setBusy(false);
          }}
        >
          <RefreshCw size={14} className={busy ? "animate-spin" : ""} /> Retry now
        </Button>
      </motion.div>
    </div>
  );
}

const SETUP_STEPS = [
  { t: "Add the dataset", c: "data/<files or folder>" },
  { t: "Inspect it", c: "python main.py inspect ../data/<file-or-folder>" },
  { t: "Generate the problem file", c: "python main.py new --mode rag|agent|extract --data ../data/<path>" },
  { t: "Resolve the TODOs", c: "problems/exam.yaml → prompt, output fields, samples" },
  { t: "Draft and verify a test set", c: "python main.py testset --n 15" },
  { t: "Restart the API", c: "python main.py serve" },
];

function SetupGuide() {
  return (
    <div>
      <PageHeader
        eyebrow="Get started"
        title="No problem configured"
        desc="The pipelines, interface and evaluation are ready. Point the workbench at a dataset and every page fills in."
      />
      <motion.div variants={stagger.container} initial="hidden" animate="show" className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {SETUP_STEPS.map((s, i) => (
          <motion.div key={s.t} variants={stagger.item} className="surface p-6">
            <div className="mb-3 grid h-8 w-8 place-items-center rounded-full bg-accent/10 text-[13px] font-semibold text-accent">{i + 1}</div>
            <div className="text-[15px] font-semibold tracking-tight">{s.t}</div>
            <code className="mt-3 block rounded-2xl bg-subtle px-3.5 py-2.5 font-mono text-[11px] text-fg/85 ring-1 ring-inset ring-black/[0.05]">{s.c}</code>
          </motion.div>
        ))}
      </motion.div>
    </div>
  );
}
