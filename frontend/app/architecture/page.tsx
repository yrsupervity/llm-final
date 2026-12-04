"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Background, BackgroundVariant, Controls, MarkerType, ReactFlow, useNodesInitialized, useReactFlow, useStore, type FitViewOptions,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { MousePointerClick, Pause, Play } from "lucide-react";
import { isAtlasEngine, type DataInfo } from "@/lib/api";
import { useConfig } from "@/lib/config-context";
import { useApi } from "@/lib/use-api";
import { Button, PageHeader, PageSkeleton, cn } from "@/components/ui";
import { ease } from "@/components/motion";
import { buildFlow, type FlowSpec, type Group, type Side } from "@/components/architecture/flows";
import { StepNode, type StepNodeType } from "@/components/architecture/flow-node";
import { EDGE_INK, FlowEdge, type FlowEdgeType } from "@/components/architecture/flow-edge";
import { FlowLegend, StepDetails } from "@/components/architecture/details";

const nodeTypes = { step: StepNode };
const edgeTypes = { flow: FlowEdge };
/** Room at the top for the hint pill and at the bottom for the zoom controls / play bar. */
const FIT: FitViewOptions = { padding: { top: "56px", bottom: "60px", x: "28px" }, maxZoom: 1.05 };
/** Narrow canvases (phones) hide the hint pill, so every pixel goes to the graph. */
const FIT_NARROW: FitViewOptions = { padding: { top: "14px", bottom: "52px", x: "10px" }, maxZoom: 1.05 };
const STEP_MS = 1500;

/** React Flow reads these variables for its zoom controls. */
const FLOW_STYLE = {
  background: "transparent",
  "--xy-controls-button-background-color": "#ffffff",
  "--xy-controls-button-background-color-hover": "#f6f7f9",
  "--xy-controls-button-color": "#6b7280",
  "--xy-controls-button-color-hover": "#111827",
  "--xy-controls-button-border-color": "#eef0f3",
  "--xy-controls-box-shadow": "0 10px 24px -14px rgb(17 24 39 / 0.25), 0 0 0 1px rgb(0 0 0 / 0.05)",
} as React.CSSProperties;

export default function ArchitecturePage() {
  const { config } = useConfig();
  const atlas = isAtlasEngine(config?.problem);
  // Policy file names for the System prompt step (Atlas only). Same request and cache as the Data page.
  const data = useApi<DataInfo>(config && atlas ? "/api/data" : null, config?.file);
  const docs = useMemo(() => {
    const d = data.data?.documents;
    return d && "sources" in d && Array.isArray(d.sources) && d.sources.length ? d.sources : null;
  }, [data.data]);
  const flow = useMemo(() => (config ? buildFlow(config, docs) : null), [config, docs]);
  if (!config || !flow) return <PageSkeleton />;
  return <Architecture flow={flow} />;
}

function Architecture({ flow }: { flow: FlowSpec }) {
  const [sel, setSel] = useState(flow.start);
  const [active, setActive] = useState(-1);
  const [hover, setHover] = useState<Group | null>(null);
  const playing = active >= 0;
  const stepsRef = useRef(flow.steps);
  stepsRef.current = flow.steps;
  const count = flow.steps.length;

  // Play-through: visit every step in request order, then stop.
  useEffect(() => {
    if (active < 0) return;
    if (active >= count) {
      setActive(-1);
      return;
    }
    setSel(stepsRef.current[active].id);
    const t = setTimeout(() => setActive((a) => a + 1), STEP_MS);
    return () => clearTimeout(t);
  }, [active, count]);

  const select = useCallback((id: string) => {
    setActive(-1); // picking a step yourself ends the play-through
    setSel(id);
  }, []);

  const step = flow.steps.find((s) => s.id === sel) ?? flow.steps.find((s) => s.id === flow.start) ?? flow.steps[0];
  const activeId = playing ? (flow.steps[active]?.id ?? null) : null;
  const focusId = activeId ?? step.id;

  const handles = useMemo(() => {
    const m = new Map<string, { side: Side; type: "source" | "target" }[]>();
    const add = (id: string, side: Side, type: "source" | "target") => {
      const list = m.get(id) ?? [];
      if (!list.some((h) => h.side === side && h.type === type)) list.push({ side, type });
      m.set(id, list);
    };
    for (const e of flow.edges) {
      add(e.from, e.out ?? "r", "source");
      add(e.to, e.in ?? "l", "target");
    }
    return m;
  }, [flow.edges]);

  const groupOf = useMemo(() => new Map(flow.steps.map((s) => [s.id, s.group])), [flow.steps]);
  const groups = useMemo(() => [...new Set(flow.steps.map((s) => s.group))], [flow.steps]);

  const nodes: StepNodeType[] = flow.steps.map((s, index) => ({
    id: s.id,
    type: "step",
    position: { x: s.x, y: s.y },
    draggable: false,
    selectable: false,
    focusable: false,
    data: {
      spec: s,
      handles: handles.get(s.id) ?? [],
      selected: s.id === step.id,
      active: s.id === activeId,
      dim: !!hover && s.group !== hover,
      index,
      onSelect: select,
    },
  }));

  const edges: FlowEdgeType[] = flow.edges.map((e) => {
    const hot = e.from === focusId || e.to === focusId;
    const faded = !!hover && groupOf.get(e.from) !== hover && groupOf.get(e.to) !== hover;
    return {
      id: `${e.from}->${e.to}`,
      source: e.from,
      target: e.to,
      sourceHandle: `s-${e.out ?? "r"}`,
      targetHandle: `t-${e.in ?? "l"}`,
      type: "flow" as const,
      selectable: false,
      focusable: false,
      // no per-edge zIndex: it moves the edge into an SVG layer above the HTML labels
      data: { label: e.label, hot, faded, retry: e.kind === "retry" },
      markerEnd: { type: MarkerType.ArrowClosed, color: hot ? EDGE_INK.accent : EDGE_INK.idle, width: 14, height: 14 },
    };
  });

  const hasRetry = flow.edges.some((e) => e.kind === "retry");

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Architecture"
        title={flow.title}
        desc={flow.desc}
        right={
          <Button onClick={() => setActive(playing ? -1 : 0)} variant={playing ? "secondary" : "primary"} aria-pressed={playing}>
            {playing ? <Pause size={14} /> : <Play size={14} />} {playing ? "Stop" : "Play request flow"}
          </Button>
        }
      />

      <ul className="-mt-2 flex flex-wrap gap-2" aria-label="Configuration">
        {flow.meta.map((m) => (
          <li key={m.label} className="inline-flex items-center gap-1.5 rounded-full bg-white px-3 py-1.5 text-[12px] shadow-card ring-1 ring-black/[0.05]">
            <span className="text-muted">{m.label}</span>
            <span className={cn("font-medium text-fg", m.mono && "font-mono text-[11.5px]")}>{m.value}</span>
          </li>
        ))}
      </ul>

      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_380px]">
        <div className="surface flex flex-col overflow-hidden p-0">
          <div className="relative h-[300px] sm:h-[52vh] sm:min-h-[420px] md:h-[62vh] xl:h-[70vh] xl:min-h-[560px]">
            <ReactFlow
              nodes={nodes}
              edges={edges}
              nodeTypes={nodeTypes}
              edgeTypes={edgeTypes}
              fitView
              fitViewOptions={FIT}
              // Also what gives the (non-selectable, non-draggable) nodes pointer events at all;
              // the card's own <button> covers keyboard use.
              onNodeClick={(_, n) => select(n.id)}
              minZoom={0.2}
              maxZoom={1.6}
              nodesDraggable={false}
              nodesConnectable={false}
              nodesFocusable={false}
              edgesFocusable={false}
              elementsSelectable={false}
              zoomOnScroll={false}
              panOnScroll={false}
              preventScrolling={false}
              zoomOnDoubleClick={false}
              colorMode="light"
              proOptions={{ hideAttribution: true }}
              style={FLOW_STYLE}
              aria-label={`${flow.title}: ${count} steps`}
            >
              <Background variant={BackgroundVariant.Dots} color="#c7d2fe" gap={18} size={1.6} />
              <Controls
                showInteractive={false}
                orientation="horizontal"
                position="bottom-right"
                fitViewOptions={FIT}
                className="!m-3 overflow-hidden rounded-xl [&>button]:!h-8 [&>button]:!w-8 [&>button]:!border-b-0 [&>button:not(:last-child)]:!border-r"
              />
              <AutoFit />
            </ReactFlow>

            <div className="pointer-events-none absolute left-4 top-4 hidden items-center gap-2 rounded-full bg-white/90 px-3 py-1.5 text-[12px] text-muted shadow-card ring-1 ring-black/[0.05] backdrop-blur md:flex">
              <MousePointerClick size={13} aria-hidden /> {count} steps · select one for details
            </div>

            <AnimatePresence>
              {playing && (
                <motion.div
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: 8 }}
                  transition={{ duration: 0.25, ease }}
                  className="absolute bottom-3 left-3 right-[132px] flex max-w-md items-center gap-3 rounded-2xl bg-white/95 px-3.5 py-2 text-xs shadow-lift ring-1 ring-black/[0.05] backdrop-blur"
                  role="status"
                >
                  <span className="num font-mono text-muted">
                    {String(Math.min(active + 1, count)).padStart(2, "0")}/{String(count).padStart(2, "0")}
                  </span>
                  <span className="min-w-0 truncate font-medium">{flow.steps[active]?.title}</span>
                  <div className="ml-auto h-1.5 w-24 shrink-0 overflow-hidden rounded-full bg-accent/10 sm:w-36">
                    <motion.div
                      className="h-full rounded-full bg-accent"
                      animate={{ width: `${(Math.min(active + 1, count) / count) * 100}%` }}
                      transition={{ duration: 0.5, ease }}
                    />
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 border-t border-line px-5 py-3.5">
            <FlowLegend groups={groups} hover={hover} onHover={setHover} />
            <div className="flex items-center gap-4 text-[11px] text-muted" aria-hidden>
              <span className="flex items-center gap-1.5">
                <svg width="22" height="8">
                  <line x1="1" y1="4" x2="21" y2="4" stroke={EDGE_INK.idle} strokeWidth="1.5" />
                </svg>
                data flow
              </span>
              {hasRetry && (
                <span className="flex items-center gap-1.5">
                  <svg width="22" height="8">
                    <line x1="1" y1="4" x2="21" y2="4" stroke={EDGE_INK.idle} strokeWidth="1.5" strokeDasharray="5 4" />
                  </svg>
                  verifier feedback
                </span>
              )}
            </div>
          </div>
        </div>

        <StepDetails flow={flow} step={step} onSelect={select} />
      </div>
    </div>
  );
}

/** Frames the graph for the canvas width (tighter padding on phones) and re-frames it whenever the
 *  canvas changes size (window resize, layout shift). */
function AutoFit() {
  const { fitView } = useReactFlow();
  const dom = useStore((s) => s.domNode);
  const initialized = useNodesInitialized();
  const reduce = useReducedMotion();

  const fit = useCallback(
    (animate: boolean) => {
      if (!dom) return;
      void fitView({ ...(dom.clientWidth < 640 ? FIT_NARROW : FIT), duration: animate && !reduce ? 300 : 0 });
    },
    [dom, fitView, reduce],
  );

  useEffect(() => {
    if (initialized) fit(false);
  }, [initialized, fit]);

  useEffect(() => {
    if (!dom) return;
    let t: ReturnType<typeof setTimeout> | undefined;
    let first = true;
    const ro = new ResizeObserver(() => {
      if (first) {
        first = false; // the initial fit above frames the first render
        return;
      }
      clearTimeout(t);
      t = setTimeout(() => fit(true), 150);
    });
    ro.observe(dom);
    return () => {
      ro.disconnect();
      clearTimeout(t);
    };
  }, [dom, fit]);
  return null;
}
