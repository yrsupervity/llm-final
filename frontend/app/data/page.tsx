"use client";
import { useRef, useState } from "react";
import { motion } from "framer-motion";
import {
  Boxes,
  Columns3,
  Cpu,
  FileOutput,
  FileText,
  Hash,
  Layers,
  Loader2,
  RefreshCw,
  Rows3,
  ScrollText,
  Table2,
  TriangleAlert,
  Upload,
  Wrench,
  type LucideIcon,
} from "lucide-react";
import { isAtlasEngine, post, uploadFile, type AppConfig, type DataInfo } from "@/lib/api";
import { useConfig } from "@/lib/config-context";
import { useApi } from "@/lib/use-api";
import { useToast } from "@/components/toast";
import { Button, Card, Empty, IconChip, PageHeader, PageSkeleton, Stat, type ChipTone } from "@/components/ui";
import { DocumentsCard, TablesCard, ToolsCard, type DocsInfo, type TableInfo, type TableTab } from "@/components/data/sections";
import { SubmissionCard } from "@/components/data/submission";
import { toolMeta } from "@/components/data/meta";

/** /api/data as the backend sends it (lib/api.ts DataInfo, plus min/max on numeric columns and optional per-file stats). */
type Info = Omit<DataInfo, "tables" | "documents" | "input" | "testset"> & {
  tables: Record<string, TableInfo>;
  documents: DocsInfo | { error: string } | null;
  input?: TableInfo;
  testset?: TableInfo;
};

type Kpi = { label: string; value: React.ReactNode; hint?: React.ReactNode; icon: LucideIcon; tone: ChipTone; decimals?: number; prefix?: string; suffix?: string };

const thousands = (v: number) => (v >= 1000 ? `${(v / 1000).toFixed(1)}k` : String(Math.round(v)));

export default function DataPage() {
  const { config } = useConfig();
  const toast = useToast();
  const { data: info, error, loading, reload } = useApi<Info>(config ? "/api/data" : null, config?.file);
  const fileRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [reindexing, setReindexing] = useState(false);

  if (!config || (!info && loading)) return <PageSkeleton />;
  if (!info) {
    return (
      <Card className="mx-auto max-w-lg">
        <Empty icon={<TriangleAlert size={18} />} title="Couldn't load the data" hint={error ?? "The backend did not answer."}>
          <Button variant="secondary" onClick={reload}>
            <RefreshCw size={14} /> Try again
          </Button>
        </Empty>
      </Card>
    );
  }

  const p = config.problem;
  const atlas = isAtlasEngine(p);
  const docs = info.documents && !("error" in info.documents) ? info.documents : null;
  const docsError = info.documents && "error" in info.documents ? info.documents.error : null;
  const canUpload = p.mode === "rag" && !atlas;

  async function upload(f: File) {
    setUploading(true);
    try {
      const r = await uploadFile(f);
      toast(`Added ${r.saved.split("/").pop()} and re-indexed the corpus.`, "good");
      await reload();
    } catch (e) {
      toast(`Upload failed: ${e instanceof Error ? e.message : String(e)}`, "bad");
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  async function reindex() {
    setReindexing(true);
    try {
      await post("/api/reindex");
      await reload();
      toast("Corpus re-indexed.", "good");
    } catch (e) {
      toast(`Re-index failed: ${e instanceof Error ? e.message : String(e)}`, "bad");
    } finally {
      setReindexing(false);
    }
  }

  const tabs: TableTab[] = [
    ...Object.entries(info.tables ?? {}).map(([k, t]) => ({ key: `t:${k}`, label: k, table: t, path: t.path })),
    ...(info.input ? [{ key: "input", label: "Batch input", table: info.input, path: info.input.path, note: `ID column: ${p.data.id_column} · text column: ${p.data.text_column}` }] : []),
    ...(info.testset ? [{ key: "testset", label: "Test set", table: info.testset, path: info.testset.path }] : []),
  ];
  const tableCopy =
    p.mode === "agent"
      ? {
          title: Object.keys(info.tables ?? {}).length ? "SQL tables" : "Tables",
          desc: config.tools.length ? `The agent reads these with ${config.tools.join(", ")}. Profiles cover every row; the preview shows the first rows.` : "Profiles cover every row; the preview shows the first rows.",
        }
      : p.mode === "extract"
        ? { title: "Batch input", desc: "The rows the extractor reads to build the submission file, and the gold test set." }
        : { title: "Batch input and test set", desc: "Questions the batch runner answers for the submission file, and the gold test set." };

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow={
          <>
            <Boxes size={12} /> {atlas ? "Data · Atlas engine" : "Data & output"}
          </>
        }
        title={atlas ? "What the assistant knows" : p.mode === "rag" ? "Corpus and submission" : p.mode === "agent" ? "Tables and submission" : "Input and submission"}
        desc={
          atlas
            ? `${docs?.documents ?? "The"} policy documents go into the system prompt in full, so nothing depends on retrieval. Student-specific facts come from ${config.tools.length} live tools.`
            : "Inspect exactly what the model sees, then generate the submission file in the required format."
        }
        right={
          canUpload && (
            <div className="flex flex-wrap gap-2">
              <input ref={fileRef} type="file" hidden accept=".pdf,.txt,.md,.docx,.html,.htm,.json,.csv" onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} />
              <Button variant="secondary" onClick={() => fileRef.current?.click()} disabled={uploading}>
                {uploading ? <Loader2 size={14} className="animate-spin" /> : <Upload size={14} />} Add document
              </Button>
              <Button variant="secondary" onClick={reindex} disabled={reindexing}>
                <RefreshCw size={14} className={reindexing ? "animate-spin" : ""} /> Re-index
              </Button>
            </div>
          )
        }
      />

      <KpiRow items={kpis(info, config, docs, atlas)} />

      {(docsError || info.errors?.length) && (
        <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="space-y-1.5 rounded-3xl bg-amber-50 px-5 py-4 text-[13px] text-amber-800 ring-1 ring-inset ring-amber-600/20">
          <div className="flex items-center gap-2 font-semibold">
            <TriangleAlert size={15} /> Some data could not be loaded
          </div>
          {docsError && <p className="font-mono text-[12px]">Index: {docsError}</p>}
          {info.errors?.map((e) => (
            <p key={e} className="font-mono text-[12px]">
              {e}
            </p>
          ))}
        </motion.div>
      )}

      {docs && <DocumentsCard docs={docs} atlas={atlas} delay={0.1} />}
      {atlas && config.tools.length > 0 && <ToolsCard tools={config.tools} delay={0.15} />}
      {tabs.length > 0 && <TablesCard tabs={tabs} title={tableCopy.title} desc={tableCopy.desc} delay={0.15} />}
      <SubmissionCard problem={p} atlas={atlas} delay={0.2} />
    </div>
  );
}

function KpiRow({ items }: { items: Kpi[] }) {
  if (!items.length) return null;
  return (
    <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
      {items.map((k, i) => {
        const Icon = k.icon;
        return (
          <Stat
            key={k.label}
            delay={0.04 * i}
            label={k.label}
            value={k.value}
            decimals={k.decimals}
            prefix={k.prefix}
            suffix={k.suffix}
            hint={k.hint}
            className="min-w-0"
            icon={
              <IconChip tone={k.tone} size={30}>
                <Icon size={14} />
              </IconChip>
            }
          />
        );
      })}
    </div>
  );
}

/** Four headline numbers, chosen by what this problem actually has. */
function kpis(info: Info, config: AppConfig, docs: DocsInfo | null, atlas: boolean): Kpi[] {
  const p = config.problem;
  const out: Kpi[] = [];
  const tables = Object.values(info.tables ?? {});

  if (atlas) {
    if (docs) {
      const exact = docs.files?.length && docs.files.every((f) => f.chars != null) ? docs.files.reduce((s, f) => s + (f.chars ?? 0), 0) : null;
      const chars = exact ?? docs.chunks * docs.avg_chunk_chars;
      out.push({ label: "Documents", value: docs.documents, hint: "in every prompt", icon: FileText, tone: "blue" });
      out.push({
        label: "Policy text",
        value: chars / 1000,
        decimals: 1,
        prefix: exact != null ? "" : "≈ ",
        suffix: "k",
        hint: `chars · ≈ ${thousands(chars / 4)} tokens`,
        icon: ScrollText,
        tone: "violet",
      });
    }
    const writes = config.tools.filter((t) => toolMeta(t).write).length;
    out.push({ label: "Live tools", value: config.tools.length, hint: `${config.tools.length - writes} look-ups · ${writes} writes`, icon: Wrench, tone: "teal" });
    out.push({ label: "Output fields", value: p.output.fields.length, hint: `${p.output.format.toUpperCase()} · ${fileName(p.output.path)}`, icon: FileOutput, tone: "orange" });
    return out.slice(0, 4);
  }

  if (docs) {
    out.push({ label: "Documents", value: docs.documents, hint: `${docs.chunks.toLocaleString()} chunks`, icon: FileText, tone: "blue" });
    out.push({ label: "Avg chunk", value: docs.avg_chunk_chars, hint: `chars · size ${p.rag.chunk_size}, overlap ${p.rag.chunk_overlap}`, icon: Layers, tone: "violet" });
    out.push({ label: "Embedding size", value: docs.dim, hint: `${docs.embedder} vectors`, icon: Cpu, tone: "teal" });
    out.push({ label: "Top-k", value: p.rag.top_k, hint: "chunks per question", icon: Hash, tone: "orange" });
  }
  if (tables.length) {
    out.push({ label: "Tables", value: tables.length, hint: Object.keys(info.tables).join(", "), icon: Table2, tone: "green" });
    out.push({ label: "Rows", value: tables.reduce((s, t) => s + t.rows, 0), hint: "across all tables", icon: Rows3, tone: "blue" });
    out.push({ label: "Columns", value: tables.reduce((s, t) => s + t.columns.length, 0), hint: "profiled below", icon: Columns3, tone: "violet" });
  }
  if (p.mode === "agent" && config.tools.length) out.push({ label: "Tools", value: config.tools.length, hint: config.tools.join(", "), icon: Wrench, tone: "teal" });
  if (info.input) {
    out.push({ label: "Input rows", value: info.input.rows, hint: fileName(info.input.path ?? "batch input"), icon: Rows3, tone: "blue" });
    out.push({ label: "Input columns", value: info.input.columns.length, hint: `text: ${p.data.text_column}`, icon: Columns3, tone: "violet" });
  }
  out.push({ label: "Output fields", value: p.output.fields.length, hint: `${p.output.format.toUpperCase()} · ${fileName(p.output.path)}`, icon: FileOutput, tone: "orange" });
  if (info.testset) out.push({ label: "Test set", value: info.testset.rows, hint: fileName(info.testset.path ?? "gold answers"), icon: Hash, tone: "pink" });
  return out.slice(0, 4);
}

const fileName = (path: string) => path.split("/").pop() ?? path;
