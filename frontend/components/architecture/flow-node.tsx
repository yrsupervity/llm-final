"use client";
import { memo } from "react";
import { Handle, Position, type Node, type NodeProps } from "@xyflow/react";
import { motion } from "framer-motion";
import { IconChip, cn } from "@/components/ui";
import { ease } from "@/components/motion";
import { GROUPS, NODE_W, type Side, type StepSpec } from "./flows";

export type StepData = {
  spec: StepSpec;
  /** Handles this node needs, from the edges that touch it. */
  handles: { side: Side; type: "source" | "target" }[];
  selected: boolean;
  /** Current step of the play-through. */
  active: boolean;
  /** Faded while another group is highlighted from the legend. */
  dim: boolean;
  index: number;
  onSelect: (id: string) => void;
};
export type StepNodeType = Node<StepData, "step">;

const POS: Record<Side, Position> = { l: Position.Left, t: Position.Top, r: Position.Right, b: Position.Bottom };

function StepNodeImpl({ data }: NodeProps<StepNodeType>) {
  const { spec, selected, active, dim, handles, index, onSelect } = data;
  const g = GROUPS[spec.group];
  const Icon = spec.icon;
  // The handles sit on a static wrapper: React Flow measures handle positions once (no re-measure after a
  // transform), so entrance / scale motion lives on the inner card only, or edges end a few px off.
  return (
    <div style={{ width: NODE_W, opacity: dim ? 0.35 : 1 }} className="relative transition-opacity duration-300">
      {handles.map((h) => (
        <Handle
          key={`${h.type}-${h.side}`}
          id={`${h.type === "source" ? "s" : "t"}-${h.side}`}
          type={h.type}
          position={POS[h.side]}
          isConnectable={false}
          className="!h-2 !w-2 !min-w-0 !rounded-full !border-2 !border-white !bg-[#c3cbe0]"
        />
      ))}
      <motion.div
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0, scale: active ? 1.04 : 1 }}
        transition={{ duration: 0.4, delay: Math.min(index, 12) * 0.05, ease }}
      >
        <button
          type="button"
          onClick={() => onSelect(spec.id)}
          aria-pressed={selected}
          aria-label={`${spec.title}: ${spec.sub}`}
          className={cn(
            "nodrag block w-full rounded-2xl bg-white p-3 text-left ring-1 transition-[box-shadow,transform] duration-300",
            "focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-accent/25",
            active
              ? "shadow-[0_0_0_4px_rgb(37_99_235/0.16),0_18px_36px_-16px_rgb(37_99_235/0.45)] ring-accent"
              : selected
                ? "shadow-lift ring-2 ring-accent/70"
                : "shadow-card ring-black/[0.06] hover:-translate-y-0.5 hover:shadow-lift",
          )}
        >
          <span className="flex items-center gap-3">
            <IconChip tone={g.tone} size={34}>
              <Icon size={16} strokeWidth={2.1} />
            </IconChip>
            <span className="min-w-0">
              <span className="block truncate text-[13px] font-semibold leading-tight tracking-tight text-fg">{spec.title}</span>
              <span className="mt-0.5 block truncate text-[11px] leading-snug text-muted">{spec.sub}</span>
            </span>
          </span>
          <span className="mt-2.5 block truncate rounded-lg bg-subtle px-2 py-1 font-mono text-[10px] text-muted ring-1 ring-inset ring-black/[0.03]">
            {spec.code}
          </span>
        </button>
      </motion.div>
    </div>
  );
}

export const StepNode = memo(StepNodeImpl);
