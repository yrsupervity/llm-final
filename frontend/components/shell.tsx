"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { ChevronDown, Database, Network, RefreshCw, Sparkles, WifiOff } from "lucide-react";
import { API, MODE_META, isAtlasEngine } from "@/lib/api";
import { useConfig } from "@/lib/config-context";
import { money } from "@/lib/format";
import { AtlasLogo, AtlasMark } from "./logo";
import { Badge, Dot, cn } from "./ui";
import { ease } from "./motion";

const NAV = [
  { href: "/", label: "Assistant", icon: Sparkles },
  { href: "/data", label: "Data", icon: Database },
  { href: "/architecture", label: "Architecture", icon: Network },
];

const isActive = (path: string, href: string) => (href === "/" ? path === "/" || path.startsWith("/workspace") : path.startsWith(href));

export function Shell({ children }: { children: React.ReactNode }) {
  const path = usePathname();
  const { config, error } = useConfig();

  return (
    <div className="flex min-h-screen flex-col">
      <header className="sticky top-0 z-40 px-3 pt-3 md:px-6 md:pt-4">
        {/* Covers whatever scrolls under the header, including the strip above the pill, and fades out below it. */}
        <div
          aria-hidden
          className="pointer-events-none absolute inset-x-0 -bottom-4 top-0 bg-bg/85 backdrop-blur-md [mask-image:linear-gradient(to_bottom,#000_70%,transparent)]"
        />
        <div className="relative mx-auto flex h-14 max-w-[1400px] items-center gap-2 rounded-full border border-black/[0.06] bg-white/80 px-2 shadow-soft backdrop-blur-xl md:gap-3">
          <Link
            href="/"
            className="flex shrink-0 items-center gap-3 rounded-full py-1 pl-2.5 pr-2 sm:pl-4"
            aria-label="Atlas SkillTech University · LLM Workbench, home"
          >
            <AtlasMark className="h-9 w-auto sm:hidden" />
            <AtlasLogo className="hidden h-11 w-auto sm:block" />
            <span aria-hidden className="hidden h-7 w-px bg-black/10 xl:block" />
            <span className="hidden text-[11px] font-medium leading-tight text-muted xl:block">
              LLM
              <br />
              Workbench
            </span>
          </Link>

          <nav className="flex min-w-0 items-center gap-0.5 overflow-x-auto rounded-full bg-black/[0.035] p-1" aria-label="Main">
            {NAV.map(({ href, label, icon: Icon }) => {
              const active = isActive(path, href);
              return (
                <Link
                  key={href}
                  href={href}
                  aria-current={active ? "page" : undefined}
                  title={label}
                  className={cn(
                    "relative flex shrink-0 items-center gap-2 rounded-full px-3 py-1.5 text-[13px] font-medium transition-colors duration-200 md:px-3.5",
                    active ? "text-fg" : "text-muted hover:text-fg",
                  )}
                >
                  {active && (
                    <motion.span
                      layoutId="nav-pill"
                      className="absolute inset-0 rounded-full bg-white shadow-card ring-1 ring-black/[0.04]"
                      transition={{ type: "spring", stiffness: 420, damping: 34 }}
                    />
                  )}
                  <Icon size={15} className={cn("relative transition-colors", active && "text-accent")} />
                  <span className="relative hidden lg:inline">{label}</span>
                </Link>
              );
            })}
          </nav>

          <div className="ml-auto flex shrink-0 items-center gap-2">
            {config?.provider === "mock" && <Badge tone="warn">Mock LLM</Badge>}
            <ProblemSwitcher />
            <SystemMenu />
          </div>
        </div>
      </header>

      <AnimatePresence>{error && <OfflineBanner key="offline" />}</AnimatePresence>

      <main key={config?.file} className="mx-auto w-full max-w-[1400px] flex-1 overflow-x-clip px-3 pb-12 pt-6 md:px-6">
        {children}
      </main>
    </div>
  );
}

function ProblemSwitcher() {
  const { config, switchProblem } = useConfig();
  if (!config || config.available.length < 2) return null;
  return (
    <div className="relative hidden sm:block">
      <select
        value={config.file}
        onChange={(e) => switchProblem(e.target.value)}
        className="h-9 max-w-[180px] cursor-pointer appearance-none truncate rounded-full bg-black/[0.035] pl-3.5 pr-8 text-xs font-medium text-fg outline-none transition-colors hover:bg-black/[0.06] focus-visible:ring-4 focus-visible:ring-accent/20"
        aria-label="Active problem"
        title="Active problem file"
      >
        {config.available.map((f) => (
          <option key={f} value={f}>
            {f.replace("problems/", "")}
          </option>
        ))}
      </select>
      <ChevronDown size={14} className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-muted" />
    </div>
  );
}

/** Model status pill; opens a card with the model setup and the spend ledger. */
function SystemMenu() {
  const { config, error } = useConfig();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const b = config?.budget;
  const share = b ? Math.min(1, b.spent_usd / Math.max(b.cap_usd, 1e-9)) : 0;
  const p = config?.problem;
  const mode = p ? (isAtlasEngine(p) ? "Atlas agent · documents + live tools" : MODE_META[p.mode].long) : "—";

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-haspopup="dialog"
        className="flex h-9 items-center gap-2 rounded-full bg-black/[0.035] px-3 text-xs font-medium text-fg transition-colors hover:bg-black/[0.06]"
      >
        <Dot tone={error ? "bad" : "good"} pulse={!error} />
        <span className="hidden max-w-[150px] truncate font-mono text-[11px] lg:inline">{error ? "offline" : (config?.model ?? "…")}</span>
        <ChevronDown size={13} className={cn("text-muted transition-transform duration-200", open && "rotate-180")} />
      </button>
      <AnimatePresence>
        {open && (
          <motion.div
            role="dialog"
            aria-label="System status"
            initial={{ opacity: 0, y: -6, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -6, scale: 0.97 }}
            transition={{ duration: 0.18, ease }}
            className="absolute right-0 top-11 z-50 w-[300px] origin-top-right rounded-3xl border border-black/[0.06] bg-white p-5 shadow-pop"
          >
            <div className="mb-4 flex items-center justify-between">
              <span className="text-[15px] font-semibold tracking-tight">System</span>
              <Badge tone={error ? "bad" : "good"}>
                <Dot tone={error ? "bad" : "good"} /> {error ? "Offline" : "Online"}
              </Badge>
            </div>
            <dl className="space-y-2.5 text-[13px]">
              {[
                ["Mode", mode],
                ["Model", config?.model],
                ["Fallback", config?.fallback_model],
                ["Embeddings", config?.embedder],
                ["Provider", config?.provider],
              ].map(([k, v]) => (
                <div key={k} className="flex items-start justify-between gap-4">
                  <dt className="shrink-0 text-muted">{k}</dt>
                  <dd className={cn("min-w-0 text-right", k === "Mode" ? "leading-snug" : "truncate font-mono text-[12px]")} title={v ?? ""}>
                    {v ?? "…"}
                  </dd>
                </div>
              ))}
            </dl>
            {b && (
              <div className="mt-5 rounded-2xl bg-subtle p-3.5">
                <div className="mb-2 flex items-baseline justify-between text-[13px]">
                  <span className="text-muted">API spend</span>
                  <span>
                    <span className={cn("font-semibold", b.exceeded ? "text-red-600" : "text-fg")}>{money(b.spent_usd)}</span>
                    <span className="text-muted"> / {money(b.cap_usd)}</span>
                  </span>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-accent/10">
                  <motion.div
                    className={cn("h-full rounded-full", b.exceeded ? "bg-red-500" : share > 0.8 ? "bg-amber-500" : "bg-accent")}
                    initial={{ width: 0 }}
                    animate={{ width: `${Math.max(share * 100, 1.5)}%` }}
                    transition={{ duration: 0.8, ease }}
                  />
                </div>
                <div className="num mt-2 flex justify-between text-[11px] text-muted">
                  <span>
                    {b.calls} call{b.calls === 1 ? "" : "s"}
                  </span>
                  {b.input_tokens != null && (
                    <span>
                      {b.input_tokens.toLocaleString()} in · {(b.output_tokens ?? 0).toLocaleString()} out
                    </span>
                  )}
                </div>
                {b.exceeded && <div className="mt-2 text-[11px] font-medium text-red-600">Cap reached: model calls are blocked.</div>}
              </div>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function OfflineBanner() {
  const { reload } = useConfig();
  const [busy, setBusy] = useState(false);
  return (
    <motion.div initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }} className="px-3 pt-3 md:px-6">
      <div className="mx-auto flex max-w-[1400px] flex-wrap items-center gap-3 rounded-2xl bg-red-50/90 px-4 py-2.5 text-[13px] text-red-700 ring-1 ring-inset ring-red-600/15 backdrop-blur">
        <WifiOff size={15} className="shrink-0" />
        <span className="min-w-0 flex-1">
          Can&apos;t reach the backend at <span className="font-mono">{API}</span>. Start it with <span className="font-mono">python main.py serve</span>; this page reconnects by itself.
        </span>
        <button
          type="button"
          onClick={async () => {
            setBusy(true);
            await reload();
            setBusy(false);
          }}
          className="inline-flex items-center gap-1.5 rounded-full bg-white px-3 py-1 text-xs font-medium text-red-700 shadow-card ring-1 ring-red-600/15 hover:bg-red-50"
        >
          <RefreshCw size={12} className={busy ? "animate-spin" : ""} /> Retry now
        </button>
      </div>
    </motion.div>
  );
}
