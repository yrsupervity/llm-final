"use client";
import { memo } from "react";
import { BaseEdge, EdgeLabelRenderer, getSmoothStepPath, type Edge, type EdgeProps } from "@xyflow/react";
import { useReducedMotion } from "framer-motion";

export const EDGE_INK = { accent: "#2563eb", idle: "#a9b3c7", label: "#6b7280", surface: "#ffffff" };

export type FlowEdgeData = {
  label?: string;
  /** Touches the selected (or currently playing) step: blue, with a dot travelling along it. */
  hot: boolean;
  /** Faded while the legend highlights a group this edge does not touch. */
  faded: boolean;
  /** Verifier feedback: dashed. */
  retry: boolean;
};
export type FlowEdgeType = Edge<FlowEdgeData, "flow">;

/** Solid smoothstep edge; a moving dot shows data flowing on hot edges (no dot with reduced motion).
 *  The label sits in React Flow's HTML label layer, above the dot. */
function FlowEdgeImpl({ id, sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, markerEnd, data }: EdgeProps<FlowEdgeType>) {
  const reduce = useReducedMotion();
  const [path, labelX, labelY] = getSmoothStepPath({ sourceX, sourceY, sourcePosition, targetX, targetY, targetPosition, borderRadius: 14, offset: 16 });
  const hot = !!data?.hot;
  const faded = !!data?.faded;
  return (
    <>
      <BaseEdge
        id={id}
        path={path}
        markerEnd={markerEnd}
        interactionWidth={0}
        style={{
          stroke: hot ? EDGE_INK.accent : EDGE_INK.idle,
          strokeWidth: hot ? 2 : 1.5,
          strokeDasharray: data?.retry ? "5 5" : undefined,
          opacity: faded ? 0.3 : 1,
          transition: "stroke 0.3s ease, opacity 0.3s ease",
        }}
      />
      {hot && !reduce && (
        <circle r={3.5} fill={EDGE_INK.accent} stroke={EDGE_INK.surface} strokeWidth={1.5} opacity={faded ? 0.3 : 1}>
          <animateMotion dur="1.6s" repeatCount="indefinite" path={path} />
        </circle>
      )}
      {data?.label && (
        <EdgeLabelRenderer>
          <div
            className="nodrag nopan pointer-events-none absolute whitespace-nowrap rounded-md bg-white/95 px-1.5 py-[3px] font-mono text-[10.5px] font-medium leading-none transition-[color,opacity] duration-300"
            style={{
              transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)`,
              color: hot ? EDGE_INK.accent : EDGE_INK.label,
              opacity: faded ? 0.4 : 1,
            }}
          >
            {data.label}
          </div>
        </EdgeLabelRenderer>
      )}
    </>
  );
}

export const FlowEdge = memo(FlowEdgeImpl);
