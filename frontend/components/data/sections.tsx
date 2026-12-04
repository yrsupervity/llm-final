"use client";
import { useMemo, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { ChevronDown, Columns3, Database, FileText, PenLine, Rows3, Table2, Wrench } from "lucide-react";
import type { ColumnProfile, CorpusStats, TableProfile } from "@/lib/api";
import { chart } from "@/lib/chart";
import { pct } from "@/lib/format";
import { DataTable } from "../common";
import { Badge, Card, Collapse, IconChip, Tabs, cn, stagger, type ChipTone } from "../ui";
import { ease } from "../motion";
import { HBars, type HBar } from "./hbars";
import { OTHER_TOPIC, docTopic, dtypeLabel, fileKind, prettyName, sortTools, toolMeta } from "./meta";

/* ---------------------------------------------------------------- types the API sends but lib/api.ts doesn't name yet */
/** data.profile() also sends min / max for numeric columns. */
export type ColumnInfo = ColumnProfile & { min?: number | null; max?: number | null };
export type TableInfo = Omit<TableProfile, "columns"> & { columns: ColumnInfo[] };
/** Optional per-file stats. Not sent by the backend today; used as soon as /api/data adds them. */
export type DocFile = { source?: string; name?: string; chars?: number; words?: number; pages?: number; preview?: string; text?: string };
export type DocsInfo = CorpusStats & { files?: DocFile[] };

const short = (v: number) => (Math.abs(v) >= 100 ? Math.round(v).toLocaleString() : String(Number(v.toFixed(2))));

/* ---------------------------------------------------------------- section header (icon chip + title + description) */
export function SectionTitle({
  icon,
  tone = "blue",
  title,
  desc,
  right,
}: {
  icon: React.ReactNode;
  tone?: ChipTone;
  title: string;
  desc?: React.ReactNode;
  right?: React.ReactNode;
}) {
  return (
    <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
      <div className="flex min-w-0 items-center gap-3">
        <IconChip tone={tone} size={36}>
          {icon}
        </IconChip>
        <div className="min-w-0">
          <h2 className="text-[15px] font-semibold tracking-tight">{title}</h2>
          {desc && <p className="mt-0.5 text-xs leading-relaxed text-muted">{desc}</p>}
        </div>
      </div>
      {right}
    </div>
  );
}

/* ---------------------------------------------------------------- documents (+ the page's one chart, linked to the grid) */
export function DocumentsCard({ docs, atlas, delay = 0 }: { docs: DocsInfo; atlas: boolean; delay?: number }) {
  const files = useMemo(() => {
    const m = new Map<string, DocFile>();
    for (const f of docs.files ?? []) {
      const key = f.source ?? f.name;
      if (key) m.set(key, f);
    }
    return m;
  }, [docs.files]);
  const spec = useMemo(() => docChart(docs, atlas), [docs, atlas]);
  const [hover, setHover] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  const lit = hover && spec ? new Set(spec.members[hover] ?? []) : null;
  /** Phones show the first few files; the rest are a tap away (always shown from the sm breakpoint up). */
  const FOLD = 6;
  const folded = !all && docs.sources.length > FOLD + 2;

  return (
    <Card delay={delay} className="min-w-0">
      <SectionTitle
        icon={<FileText size={16} />}
        title={atlas ? "Policy documents" : "Corpus"}
        desc={
          atlas
            ? "Loaded into the system prompt in full on every question, so no retrieval step can miss a rule."
            : `Split into ${docs.chunks.toLocaleString()} chunks and embedded for retrieval.`
        }
        right={<Badge>{docs.sources.length} files</Badge>}
      />
      <div className={cn("grid gap-6", spec && "xl:grid-cols-[300px_minmax(0,1fr)]")}>
        {spec && (
          <section aria-label={spec.title} className="min-w-0 xl:border-r xl:border-line xl:pr-6">
            <h3 className="text-[13px] font-semibold tracking-tight">{spec.title}</h3>
            <p className="mb-3 mt-0.5 text-[11px] text-muted">{spec.desc}</p>
            <div className="max-w-xl">
              <HBars items={spec.items} ariaLabel={`${spec.title}: ${spec.desc}`} stacked onHover={setHover} />
            </div>
            <p className="mt-3 text-[11px] text-faint">Hover or tap a bar to find its documents.</p>
          </section>
        )}
        <div className="min-w-0">
          <motion.ul
            variants={stagger.container}
            initial="hidden"
            animate="show"
            className={cn("grid content-start gap-2.5 sm:grid-cols-2 lg:grid-cols-3", !spec && "xl:grid-cols-4")}
          >
            {docs.sources.map((s, i) => (
              <DocCard
                key={s}
                source={s}
                file={files.get(s)}
                topic={atlas ? docTopic(s) : null}
                dim={!!lit && !lit.has(s)}
                lit={!!lit?.has(s)}
                className={folded && i >= FOLD && !lit?.has(s) ? "max-sm:hidden" : undefined}
              />
            ))}
          </motion.ul>
          {docs.sources.length > FOLD + 2 && (
            <button
              type="button"
              onClick={() => setAll((a) => !a)}
              className="mt-3 w-full rounded-full bg-subtle py-2.5 text-[13px] font-medium text-fg/80 ring-1 ring-inset ring-black/[0.05] transition-colors hover:bg-black/[0.05] sm:hidden"
            >
              {all ? "Show fewer" : `Show all ${docs.sources.length} documents`}
            </button>
          )}
        </div>
      </div>
    </Card>
  );
}

function DocCard({
  source,
  file,
  topic,
  dim,
  lit,
  className,
}: {
  source: string;
  file?: DocFile;
  topic: string | null;
  dim: boolean;
  lit: boolean;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const kind = fileKind(source);
  const Icon = kind.icon;
  const preview = file?.preview ?? file?.text;
  const size =
    file?.words != null
      ? `${file.words.toLocaleString()} words`
      : file?.chars != null
        ? `${file.chars.toLocaleString()} chars`
        : file?.pages != null
          ? `${file.pages} page${file.pages === 1 ? "" : "s"}`
          : null;
  const meta = [topic && topic !== OTHER_TOPIC ? topic : null, size].filter(Boolean).join(" · ");

  // The entrance variant owns the <li>'s inline opacity, so the dimming lives on an inner wrapper.
  return (
    <motion.li variants={stagger.item} className={cn("min-w-0", className)}>
      <div
        className={cn(
          "h-full rounded-2xl ring-1 ring-inset transition-[background-color,opacity,box-shadow] duration-200",
          lit ? "bg-accent/[0.06] ring-accent/30" : "bg-subtle/70 ring-black/[0.04] hover:bg-subtle",
          dim && "opacity-40",
        )}
      >
        <button
          type="button"
          onClick={() => preview && setOpen((o) => !o)}
          aria-expanded={preview ? open : undefined}
          className={cn("flex w-full items-center gap-3 p-3 text-left", !preview && "cursor-default")}
          title={source}
        >
          <IconChip tone={kind.tone} size={34}>
            <Icon size={15} />
          </IconChip>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[13px] font-medium text-fg">{prettyName(source)}</span>
            <span className="mt-0.5 block truncate font-mono text-[11px] text-muted">{source}</span>
            {meta && <span className="mt-0.5 block truncate text-[11px] text-faint">{meta}</span>}
          </span>
          {preview && <ChevronDown size={15} className={cn("shrink-0 text-muted transition-transform duration-300", open && "rotate-180")} />}
        </button>
        {preview && (
          <Collapse open={open}>
            <p className="max-h-60 overflow-auto whitespace-pre-wrap border-t border-black/[0.05] px-3.5 py-3 text-xs leading-relaxed text-fg/80">{preview}</p>
          </Collapse>
        )}
      </div>
    </motion.li>
  );
}

/* ---------------------------------------------------------------- the one chart: document length, or policy coverage */
type ChartSpec = { title: string; desc: string; items: HBar[]; unit: string; members: Record<string, string[]> };

/** Document length when the backend sends per-file sizes; otherwise (Atlas) how many documents cover each policy area.
 *  `members` maps each bar to the files it stands for, so hovering a bar can highlight them.
 *  Returns null when neither would say anything (e.g. every file in one "Other" group). */
function docChart(docs: DocsInfo, atlas: boolean): ChartSpec | null {
  const sized = (docs.files ?? []).filter((f) => (f.source ?? f.name) && (f.words != null || f.chars != null));
  if (sized.length >= 2) {
    const byWords = sized.every((f) => f.words != null);
    const items = sized
      .map((f) => {
        const name = (f.source ?? f.name)!;
        const value = byWords ? f.words! : f.chars!;
        return {
          key: name,
          label: prettyName(name),
          value,
          detail: (
            <>
              <div className="font-mono text-[11px] text-muted">{name}</div>
              <div className="mt-0.5 text-[13px] font-semibold text-fg">
                {value.toLocaleString()} {byWords ? "words" : "characters"}
              </div>
              {byWords && f.chars != null && <div className="text-muted">{f.chars.toLocaleString()} characters</div>}
            </>
          ),
        };
      })
      .sort((a, b) => b.value - a.value);
    return {
      title: "Document length",
      desc: byWords ? "Words per document, longest first" : "Characters per document, longest first",
      items,
      unit: byWords ? "words" : "chars",
      members: Object.fromEntries(items.map((it) => [it.key, [it.key]])),
    };
  }
  if (!atlas) return null;
  const groups = new Map<string, string[]>();
  for (const s of docs.sources) groups.set(docTopic(s), [...(groups.get(docTopic(s)) ?? []), s]);
  if ([...groups.keys()].filter((k) => k !== OTHER_TOPIC).length < 2) return null;
  const items = [...groups]
    .map(([label, list]) => ({
      key: label,
      label,
      value: list.length,
      detail: (
        <>
          <div className="mb-1 text-[13px] font-semibold text-fg">
            {list.length} document{list.length === 1 ? "" : "s"}
          </div>
          <ul className="space-y-0.5 text-muted">
            {list.map((s) => (
              <li key={s} className="truncate">
                {prettyName(s)}
              </li>
            ))}
          </ul>
        </>
      ),
    }))
    .sort((a, b) => b.value - a.value || (a.key === OTHER_TOPIC ? 1 : b.key === OTHER_TOPIC ? -1 : a.label.localeCompare(b.label)));
  return { title: "Policy coverage", desc: "Documents per policy area, grouped by file name", items, unit: "docs", members: Object.fromEntries(groups) };
}

/* ---------------------------------------------------------------- live tools (Atlas) */
export function ToolsCard({ tools, delay = 0 }: { tools: string[]; delay?: number }) {
  const sorted = sortTools(tools);
  const writes = sorted.filter((t) => toolMeta(t).write).length;
  return (
    <Card delay={delay}>
      <SectionTitle
        icon={<Wrench size={16} />}
        tone="teal"
        title="Live tools"
        desc="Student-specific facts come from these functions in tools_stub.py, never from the documents. Every call is logged and named in the answer's source."
        right={
          <Badge>
            {sorted.length - writes} look-ups · {writes} actions
          </Badge>
        }
      />
      <motion.ul variants={stagger.container} initial="hidden" animate="show" className="grid gap-2.5 sm:grid-cols-2 xl:grid-cols-4">
        {sorted.map((name) => {
          const m = toolMeta(name);
          const Icon = m.icon;
          return (
            <motion.li key={name} variants={stagger.item} className="flex min-w-0 flex-col rounded-2xl bg-subtle/70 p-4 ring-1 ring-inset ring-black/[0.04]">
              <div className="flex items-start gap-3">
                <IconChip tone={m.tone} size={36}>
                  <Icon size={16} />
                </IconChip>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="text-[13px] font-semibold tracking-tight text-fg">{m.title}</span>
                    {m.write && (
                      <Badge tone="warn" title="Changes data. Called only when the student explicitly asks.">
                        <PenLine size={11} /> Writes
                      </Badge>
                    )}
                  </div>
                  <div className="mt-0.5 truncate font-mono text-[11px] text-muted">{name}</div>
                </div>
              </div>
              <p className="mt-3 text-[12px] leading-relaxed text-fg/75">{m.desc}</p>
              <div className="mt-auto flex items-center gap-1.5 pt-3 text-[11px] text-muted">
                <Database size={12} className="shrink-0" />
                <span className="truncate">
                  {m.write ? "Writes" : "Reads"} <span className="text-fg/80">{m.data}</span>
                </span>
              </div>
            </motion.li>
          );
        })}
      </motion.ul>
      <p className="mt-4 text-[11px] leading-relaxed text-faint">
        The records are fictional demo data held in memory: a new ticket or certificate request lasts until the backend restarts.
      </p>
    </Card>
  );
}

/* ---------------------------------------------------------------- tables: column profile + row preview */
export type TableTab = { key: string; label: string; table: TableInfo; path?: string; note?: string };

export function TablesCard({ tabs, title, desc, delay = 0 }: { tabs: TableTab[]; title: string; desc: string; delay?: number }) {
  const [tab, setTab] = useState(tabs[0]?.key ?? "");
  const current = tabs.find((t) => t.key === tab) ?? tabs[0];
  if (!current) return null;
  const t = current.table;
  return (
    <Card delay={delay}>
      <SectionTitle
        icon={<Table2 size={16} />}
        tone="green"
        title={title}
        desc={desc}
        right={
          tabs.length > 1 ? (
            <Tabs
              id="data-tables"
              value={current.key}
              onChange={setTab}
              items={tabs.map((x) => ({
                value: x.key,
                label: (
                  <>
                    {x.label} <span className="text-muted">{x.table.rows.toLocaleString()}</span>
                  </>
                ),
              }))}
            />
          ) : undefined
        }
      />
      <AnimatePresence mode="wait" initial={false}>
        <motion.div key={current.key} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} transition={{ duration: 0.25, ease }}>
          <div className="mb-4 flex flex-wrap items-center gap-2 text-xs text-muted">
            <Badge tone="cyan">
              <Rows3 size={12} /> {t.rows.toLocaleString()} rows
            </Badge>
            <Badge tone="cyan">
              <Columns3 size={12} /> {t.columns.length} columns
            </Badge>
            {current.path && <span className="truncate font-mono text-[11px]">{current.path}</span>}
            {current.note && <span className="text-[11px]">{current.note}</span>}
          </div>

          <h3 className="mb-2.5 text-[13px] font-semibold tracking-tight">Columns</h3>
          <ColumnProfileTable table={t} />

          <div className="mb-2.5 mt-7 flex flex-wrap items-baseline justify-between gap-2">
            <h3 className="text-[13px] font-semibold tracking-tight">Rows</h3>
            <span className="text-[11px] text-muted">
              {t.preview.length < t.rows ? `First ${t.preview.length} of ${t.rows.toLocaleString()}` : `All ${t.rows.toLocaleString()}`}
            </span>
          </div>
          <DataTable rows={t.preview} maxHeight={380} empty="This table has no rows." />
        </motion.div>
      </AnimatePresence>
    </Card>
  );
}

function ColumnProfileTable({ table }: { table: TableInfo }) {
  const rows = table.columns.map((c) => ({ column: c.name, type: c.dtype, missing: table.rows ? c.nulls / table.rows : 0, distinct: c.unique, values: "", _c: c }));
  return (
    <DataTable
      rows={rows}
      maxHeight={400}
      rowKey={(r) => String(r.column)}
      columns={[
        { key: "column", label: "Column" },
        { key: "type", label: "Type" },
        { key: "missing", label: "Missing", align: "left" },
        { key: "distinct", label: "Distinct" },
        { key: "values", label: "Values", className: "min-w-[220px]" },
      ]}
      format={(key, v, row) => {
        const c = row._c as ColumnInfo;
        if (key === "column") return <span className="font-medium text-fg">{c.name}</span>;
        if (key === "type")
          return (
            <span title={c.dtype} className="inline-flex rounded-full bg-subtle px-2 py-0.5 text-[11px] text-muted ring-1 ring-inset ring-black/[0.05]">
              {dtypeLabel(c.dtype)}
            </span>
          );
        if (key === "missing") return <MissingMeter frac={Number(v) || 0} nulls={c.nulls} />;
        if (key === "values") return <ValuesCell c={c} rows={table.rows} />;
        return undefined;
      }}
    />
  );
}

function MissingMeter({ frac, nulls }: { frac: number; nulls: number }) {
  return (
    <span className="flex items-center gap-2" title={`${nulls.toLocaleString()} missing`}>
      <span className="h-1.5 w-14 shrink-0 overflow-hidden rounded-full" style={{ background: chart.track }}>
        <span className="block h-full rounded-full" style={{ width: `${frac > 0 ? Math.max(6, frac * 100) : 0}%`, background: chart.muted }} />
      </span>
      <span className={frac ? "text-fg/80" : "text-faint"}>{frac ? pct(frac, frac < 0.1 ? 1 : 0) : "none"}</span>
    </span>
  );
}

function ValuesCell({ c, rows }: { c: ColumnInfo; rows: number }) {
  if (c.min != null || c.max != null || c.mean != null) {
    return (
      <span className="flex items-center gap-3 text-fg/80">
        {c.min != null && (
          <span>
            <span className="text-muted">min</span> {short(c.min)}
          </span>
        )}
        {c.max != null && (
          <span>
            <span className="text-muted">max</span> {short(c.max)}
          </span>
        )}
        {c.mean != null && (
          <span>
            <span className="text-muted">mean</span> {short(c.mean)}
          </span>
        )}
      </span>
    );
  }
  const top = c.top ?? [];
  if (!top.length) return <span className="text-faint">—</span>;
  if (rows > 1 && c.unique >= rows) {
    return (
      <span className="block truncate text-fg/80">
        <span className="text-muted">all distinct · e.g.</span> {top.slice(0, 3).map((t) => t.value).join(", ")}
      </span>
    );
  }
  return (
    <span className="flex min-w-0 items-center gap-1.5 overflow-hidden">
      {top.slice(0, 3).map((t) => (
        <span key={t.value} className="inline-flex min-w-0 max-w-[150px] items-center gap-1 rounded-full bg-subtle px-2 py-0.5 ring-1 ring-inset ring-black/[0.05]" title={`${t.value}: ${t.count}`}>
          <span className="truncate text-fg/85">{t.value}</span>
          <span className="shrink-0 text-muted">{t.count}</span>
        </span>
      ))}
      {c.unique > 3 && <span className="shrink-0 text-faint">+{(c.unique - 3).toLocaleString()}</span>}
    </span>
  );
}
