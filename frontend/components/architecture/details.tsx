"use client";
import { useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { ArrowDownRight, ArrowUpRight, ChevronDown, ChevronLeft, ChevronRight, Code2, TriangleAlert } from "lucide-react";
import { Badge, IconChip, cn } from "@/components/ui";
import { ease } from "@/components/motion";
import { GROUPS, GROUP_ORDER, type FlowSpec, type Group, type ListItem, type StepSpec } from "./flows";

/* ---------------------------------------------------------------- details panel */
export function StepDetails({ flow, step, onSelect }: { flow: FlowSpec; step: StepSpec; onSelect: (id: string) => void }) {
  const i = flow.steps.findIndex((s) => s.id === step.id);
  const g = GROUPS[step.group];
  const Icon = step.icon;
  const go = (d: number) => onSelect(flow.steps[(i + d + flow.steps.length) % flow.steps.length].id);

  return (
    <section aria-label="Step details" className="surface flex flex-col p-6">
      <AnimatePresence mode="wait" initial={false}>
        <motion.div
          key={step.id}
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -6 }}
          transition={{ duration: 0.25, ease }}
        >
          <div className="flex items-start gap-3.5">
            <IconChip tone={g.tone} size={44}>
              <Icon size={19} strokeWidth={2.1} />
            </IconChip>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-[17px] font-semibold leading-tight tracking-tight">{step.title}</h2>
                <Badge tone="muted">{g.label}</Badge>
              </div>
              <p className="mt-1 text-[12px] leading-snug text-muted">{step.sub}</p>
            </div>
          </div>

          <p className="mt-5 text-[14px] leading-relaxed text-fg/80">{step.detail}</p>

          <Section title="In the code">
            <ul className="space-y-1.5">
              {step.where.map((w) => (
                <li key={`${w.file}-${w.fn ?? ""}`} className="flex min-w-0 items-center gap-2 font-mono text-[11.5px]">
                  <Code2 size={13} className="shrink-0 text-faint" aria-hidden />
                  <span className="truncate text-fg/85" title={w.fn ? `${w.file} · ${w.fn}` : w.file}>
                    {w.file}
                    {w.fn && <span className="text-muted"> · {w.fn}</span>}
                  </span>
                </li>
              ))}
            </ul>
          </Section>

          <div className="mt-5 grid gap-4 sm:grid-cols-2 xl:grid-cols-1 2xl:grid-cols-2">
            <IOList title="Inputs" icon={<ArrowDownRight size={13} />} items={step.inputs} />
            <IOList title="Outputs" icon={<ArrowUpRight size={13} />} items={step.outputs} />
          </div>

          {step.list && <ItemList {...step.list} />}
        </motion.div>
      </AnimatePresence>

      <div className="mt-6 flex items-center gap-3 border-t border-line pt-4">
        <StepButton label="Previous step" onClick={() => go(-1)}>
          <ChevronLeft size={15} />
        </StepButton>
        <div className="flex min-w-0 flex-1 flex-col gap-2">
          <div className="text-center text-[11px] text-muted">
            Step {i + 1} of {flow.steps.length}
          </div>
          <div className="flex gap-1" role="group" aria-label="Steps">
            {flow.steps.map((s, k) => (
              <button
                key={s.id}
                type="button"
                onClick={() => onSelect(s.id)}
                aria-label={`Step ${k + 1}: ${s.title}`}
                aria-current={k === i ? "step" : undefined}
                title={s.title}
                className={cn(
                  "h-1.5 flex-1 rounded-full transition-colors duration-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40",
                  k === i ? "bg-accent" : "bg-black/[0.07] hover:bg-black/[0.15]",
                )}
              />
            ))}
          </div>
        </div>
        <StepButton label="Next step" onClick={() => go(1)}>
          <ChevronRight size={15} />
        </StepButton>
      </div>
    </section>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="mt-5">
      <div className="label mb-2">{title}</div>
      {children}
    </div>
  );
}

function IOList({ title, icon, items }: { title: string; icon: React.ReactNode; items: string[] }) {
  return (
    <div className="min-w-0 rounded-2xl bg-subtle p-3.5 ring-1 ring-inset ring-black/[0.04]">
      <div className="mb-2 flex items-center gap-1.5 text-[11px] font-medium text-muted">
        <span className="text-faint" aria-hidden>
          {icon}
        </span>
        {title}
      </div>
      <ul className="space-y-1">
        {items.map((t) => (
          <li key={t} className="text-[12.5px] leading-snug text-fg/85">
            {t}
          </li>
        ))}
      </ul>
    </div>
  );
}

const TAG_TONE = { warn: "warn", muted: "muted", accent: "accent", good: "good" } as const;

function ItemList({ title, items, collapseAfter }: { title: string; items: ListItem[]; collapseAfter?: number }) {
  const [open, setOpen] = useState(false);
  const limit = collapseAfter && items.length > collapseAfter + 2 ? collapseAfter : items.length;
  const shown = open ? items : items.slice(0, limit);
  return (
    <Section title={title}>
      <ul className="divide-y divide-line overflow-hidden rounded-2xl ring-1 ring-inset ring-black/[0.06]">
        {shown.map((it) => (
          <li key={it.name} className="flex items-start gap-3 bg-white px-3.5 py-2.5">
            <div className="min-w-0 flex-1">
              <div className="truncate font-mono text-[12px] text-fg" title={it.name}>
                {it.name}
              </div>
              {it.note && <div className="mt-0.5 text-[12px] leading-snug text-muted">{it.note}</div>}
            </div>
            {it.tag && (
              <Badge tone={TAG_TONE[it.tag.tone]} className="mt-0.5 shrink-0">
                {it.tag.tone === "warn" && <TriangleAlert size={11} aria-hidden />}
                {it.tag.label}
              </Badge>
            )}
          </li>
        ))}
      </ul>
      {limit < items.length && (
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          aria-expanded={open}
          className="mt-2 inline-flex items-center gap-1 rounded-full px-2 py-1 text-[12px] font-medium text-accent transition-colors hover:bg-accent/10"
        >
          {open ? "Show fewer" : `Show all ${items.length}`}
          <ChevronDown size={13} className={cn("transition-transform duration-200", open && "rotate-180")} />
        </button>
      )}
    </Section>
  );
}

function StepButton({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-white text-muted shadow-card ring-1 ring-black/[0.06] transition-colors hover:text-fg focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-accent/20"
    >
      {children}
    </button>
  );
}

/* ---------------------------------------------------------------- legend */
export function FlowLegend({ groups, hover, onHover }: { groups: Group[]; hover: Group | null; onHover: (g: Group | null) => void }) {
  const present = GROUP_ORDER.filter((g) => groups.includes(g));
  return (
    <ul className="flex flex-wrap items-center gap-x-5 gap-y-2.5" aria-label="Node types">
      {present.map((key) => {
        const g = GROUPS[key];
        const Icon = g.icon;
        return (
          <li key={key}>
            <button
              type="button"
              onMouseEnter={() => onHover(key)}
              onMouseLeave={() => onHover(null)}
              onFocus={() => onHover(key)}
              onBlur={() => onHover(null)}
              title={g.desc}
              className={cn(
                "flex items-center gap-2 rounded-full py-0.5 pr-2 text-[12px] font-medium transition-opacity duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/30",
                hover && hover !== key ? "opacity-45" : "opacity-100",
              )}
            >
              <IconChip tone={g.tone} size={22}>
                <Icon size={11} strokeWidth={2.4} />
              </IconChip>
              <span className="text-fg/85">{g.label}</span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}
