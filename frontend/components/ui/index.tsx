"use client";
import { cva, type VariantProps } from "class-variance-authority";
import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";
import { AnimatePresence, animate, motion, useInView, useMotionValue, useTransform, type HTMLMotionProps } from "framer-motion";
import * as React from "react";
import { ease } from "../motion";

export const cn = (...c: ClassValue[]) => twMerge(clsx(c));

/* ---------------------------------------------------------------- Button */
const button = cva(
  "relative inline-flex select-none items-center justify-center gap-2 whitespace-nowrap rounded-full text-sm font-medium transition-[background-color,border-color,color,box-shadow,opacity] duration-200 disabled:pointer-events-none disabled:opacity-50 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-accent/20",
  {
    variants: {
      variant: {
        primary: "bg-accent text-accent-fg shadow-glow hover:bg-[#1f57d6]",
        secondary: "border border-line bg-panel text-fg shadow-card hover:border-black/10 hover:bg-subtle",
        ghost: "text-muted hover:bg-black/[0.04] hover:text-fg",
        soft: "bg-accent/10 text-accent hover:bg-accent/15",
      },
      size: { sm: "h-8 px-3.5 text-xs", md: "h-10 px-4", lg: "h-11 px-6 text-[15px]", icon: "h-10 w-10", "icon-sm": "h-8 w-8" },
    },
    defaultVariants: { variant: "primary", size: "md" },
  },
);
type ButtonProps = Omit<HTMLMotionProps<"button">, "children"> & VariantProps<typeof button> & { children?: React.ReactNode };
export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(function Button({ className, variant, size, ...p }, ref) {
  return (
    <motion.button
      ref={ref}
      whileTap={{ scale: 0.97 }}
      transition={{ type: "spring", stiffness: 500, damping: 30 }}
      className={cn(button({ variant, size }), className)}
      {...p}
    />
  );
});

/** Round icon-only button (expand, collapse, menus). */
export function IconButton({
  label,
  onClick,
  children,
  className,
  active = false,
}: {
  label: string;
  onClick?: () => void;
  children: React.ReactNode;
  className?: string;
  active?: boolean;
}) {
  return (
    <motion.button
      type="button"
      whileTap={{ scale: 0.92 }}
      onClick={onClick}
      aria-label={label}
      title={label}
      className={cn(
        "grid h-9 w-9 shrink-0 place-items-center rounded-full text-faint transition-colors duration-200 hover:bg-black/[0.04] hover:text-fg focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-accent/20",
        active && "bg-accent/10 text-accent",
        className,
      )}
    >
      {children}
    </motion.button>
  );
}

/* ---------------------------------------------------------------- Icon chip (gradient circle, as in the quick actions) */
const CHIP = {
  blue: "from-sky-400 to-blue-600 shadow-[0_8px_16px_-8px_rgba(37,99,235,0.75)]",
  violet: "from-violet-400 to-purple-600 shadow-[0_8px_16px_-8px_rgba(124,58,237,0.75)]",
  green: "from-emerald-400 to-green-600 shadow-[0_8px_16px_-8px_rgba(22,163,74,0.75)]",
  orange: "from-amber-400 to-orange-500 shadow-[0_8px_16px_-8px_rgba(249,115,22,0.75)]",
  pink: "from-pink-400 to-rose-500 shadow-[0_8px_16px_-8px_rgba(225,29,72,0.7)]",
  teal: "from-cyan-400 to-teal-600 shadow-[0_8px_16px_-8px_rgba(13,148,136,0.7)]",
  slate: "from-slate-400 to-slate-600 shadow-[0_8px_16px_-8px_rgba(71,85,105,0.7)]",
} as const;
export type ChipTone = keyof typeof CHIP;
export const CHIP_TONES = Object.keys(CHIP) as ChipTone[];

export function IconChip({ tone = "blue", size = 40, className, children }: { tone?: ChipTone; size?: number; className?: string; children: React.ReactNode }) {
  return (
    <span
      className={cn("relative grid shrink-0 place-items-center overflow-hidden rounded-full bg-gradient-to-br text-white", CHIP[tone], className)}
      style={{ width: size, height: size }}
    >
      <span className="pointer-events-none absolute inset-x-[12%] top-[6%] h-[42%] rounded-[50%] bg-gradient-to-b from-white/45 to-white/0" />
      <span className="relative grid place-items-center">{children}</span>
    </span>
  );
}

/* ---------------------------------------------------------------- Card */
export function Card({
  className,
  children,
  delay = 0,
  interactive = false,
}: {
  className?: string;
  children: React.ReactNode;
  delay?: number;
  interactive?: boolean;
}) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.5, delay, ease }}
      whileHover={interactive ? { y: -3, transition: { duration: 0.25, ease } } : undefined}
      className={cn("surface p-6", interactive && "cursor-pointer transition-shadow duration-300 hover:shadow-lift", className)}
    >
      {children}
    </motion.div>
  );
}

export function CardTitle({ icon, title, desc, right }: { icon?: React.ReactNode; title: string; desc?: string; right?: React.ReactNode }) {
  return (
    <div className="mb-5 flex items-start justify-between gap-3">
      <div className="flex min-w-0 items-center gap-3">
        {icon && <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-subtle text-muted ring-1 ring-black/[0.04]">{icon}</span>}
        <div className="min-w-0">
          <div className="text-[15px] font-semibold tracking-tight">{title}</div>
          {desc && <p className="mt-0.5 text-xs text-muted">{desc}</p>}
        </div>
      </div>
      {right}
    </div>
  );
}

/* ---------------------------------------------------------------- Badge */
const badge = cva("inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-medium leading-none", {
  variants: {
    tone: {
      accent: "bg-accent/10 text-accent",
      cyan: "bg-subtle text-fg/80 ring-1 ring-inset ring-black/[0.05]",
      good: "bg-green-50 text-green-700 ring-1 ring-inset ring-green-600/15",
      warn: "bg-amber-50 text-amber-700 ring-1 ring-inset ring-amber-600/20",
      bad: "bg-red-50 text-red-700 ring-1 ring-inset ring-red-600/15",
      muted: "bg-subtle text-muted ring-1 ring-inset ring-black/[0.05]",
      dark: "bg-fg text-white",
    },
  },
  defaultVariants: { tone: "muted" },
});
export function Badge({ tone, className, children, title }: VariantProps<typeof badge> & { className?: string; children: React.ReactNode; title?: string }) {
  return (
    <span className={cn(badge({ tone }), className)} title={title}>
      {children}
    </span>
  );
}

export function Dot({ tone = "good", pulse = false }: { tone?: "good" | "warn" | "bad" | "accent" | "muted"; pulse?: boolean }) {
  const c = { good: "bg-good", warn: "bg-warn", bad: "bg-bad", accent: "bg-accent", muted: "bg-faint" }[tone];
  return (
    <span className="relative inline-flex h-2 w-2">
      {pulse && <span className={cn("absolute inset-0 animate-ping rounded-full opacity-60", c)} />}
      <span className={cn("relative h-2 w-2 rounded-full", c)} />
    </span>
  );
}

/* ---------------------------------------------------------------- Animated number */
/** Counts up once when scrolled into view. Proportional figures by default (large standalone numbers);
 *  pass `tabular` for numbers that must align in columns. */
export function AnimatedNumber({
  value,
  decimals,
  prefix = "",
  suffix = "",
  tabular = false,
}: {
  value: number;
  decimals?: number;
  prefix?: string;
  suffix?: string;
  tabular?: boolean;
}) {
  const ref = React.useRef<HTMLSpanElement>(null);
  const inView = useInView(ref, { once: true });
  const mv = useMotionValue(0);
  const d = decimals ?? (Number.isInteger(value) ? 0 : value < 10 ? 2 : 1);
  const text = useTransform(mv, (v) => `${prefix}${v.toLocaleString(undefined, { minimumFractionDigits: d, maximumFractionDigits: d })}${suffix}`);
  React.useEffect(() => {
    if (!inView) return;
    const c = animate(mv, value, { duration: 1.1, ease });
    return () => c.stop();
  }, [value, inView, mv]);
  return (
    <motion.span ref={ref} className={tabular ? "num" : undefined}>
      {text}
    </motion.span>
  );
}

/* ---------------------------------------------------------------- Stat */
export function Stat({
  label,
  value,
  hint,
  icon,
  delta,
  delay = 0,
  decimals,
  suffix,
  prefix,
  className,
}: {
  label: string;
  value: React.ReactNode;
  hint?: React.ReactNode;
  icon?: React.ReactNode;
  delta?: number | null;
  delay?: number;
  decimals?: number;
  suffix?: string;
  prefix?: string;
  className?: string;
}) {
  return (
    <Card delay={delay} className={cn("p-5", className)}>
      <div className="flex items-center justify-between gap-2">
        <span className="truncate text-[13px] font-medium text-muted">{label}</span>
        {icon}
      </div>
      <div className="mt-3 flex items-baseline gap-2">
        <span className="text-[28px] font-semibold leading-none tracking-tight">
          {typeof value === "number" ? <AnimatedNumber value={value} decimals={decimals} suffix={suffix} prefix={prefix} /> : value}
        </span>
        <AnimatePresence>
          {delta != null && delta !== 0 && (
            <motion.span
              initial={{ opacity: 0, x: -4 }}
              animate={{ opacity: 1, x: 0 }}
              className={cn("num text-xs font-medium", delta > 0 ? "text-green-700" : "text-red-600")}
            >
              {delta > 0 ? "↑" : "↓"} {Math.abs(delta).toFixed(3)}
            </motion.span>
          )}
        </AnimatePresence>
      </div>
      {hint && <div className="mt-2 truncate text-xs text-muted">{hint}</div>}
    </Card>
  );
}

/* ---------------------------------------------------------------- Tabs (sliding pill) */
export function Tabs<T extends string>({
  value,
  onChange,
  items,
  id,
}: {
  value: T;
  onChange: (v: T) => void;
  items: { value: T; label: React.ReactNode }[];
  id: string;
}) {
  return (
    <div className="inline-flex flex-wrap items-center gap-0.5 rounded-full bg-black/[0.04] p-1">
      {items.map((it) => (
        <button
          key={it.value}
          onClick={() => onChange(it.value)}
          className={cn(
            "relative rounded-full px-3.5 py-1.5 text-xs font-medium transition-colors duration-200",
            value === it.value ? "text-fg" : "text-muted hover:text-fg",
          )}
        >
          {value === it.value && (
            <motion.span
              layoutId={`tab-${id}`}
              className="absolute inset-0 rounded-full bg-panel shadow-card"
              transition={{ type: "spring", stiffness: 480, damping: 36 }}
            />
          )}
          <span className="relative flex items-center gap-1.5">{it.label}</span>
        </button>
      ))}
    </div>
  );
}

/* ---------------------------------------------------------------- Collapse */
export function Collapse({ open, children }: { open: boolean; children: React.ReactNode }) {
  return (
    <AnimatePresence initial={false}>
      {open && (
        <motion.div
          initial={{ height: 0, opacity: 0 }}
          animate={{ height: "auto", opacity: 1 }}
          exit={{ height: 0, opacity: 0 }}
          transition={{ duration: 0.3, ease }}
          className="overflow-hidden"
        >
          {children}
        </motion.div>
      )}
    </AnimatePresence>
  );
}

/* ---------------------------------------------------------------- Stagger */
export const stagger = {
  container: { hidden: {}, show: { transition: { staggerChildren: 0.06, delayChildren: 0.05 } } },
  item: { hidden: { opacity: 0, y: 10 }, show: { opacity: 1, y: 0, transition: { duration: 0.45, ease } } },
};

/* ---------------------------------------------------------------- misc */
export function Skeleton({ className }: { className?: string }) {
  return (
    <div
      className={cn(
        "animate-shimmer rounded-3xl bg-black/[0.035] bg-[linear-gradient(90deg,transparent,rgb(255_255_255/0.8),transparent)] bg-[length:480px_100%] bg-no-repeat",
        className,
      )}
    />
  );
}

export function PageSkeleton() {
  return (
    <div className="space-y-5">
      <Skeleton className="h-9 w-72 rounded-full" />
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} className="h-28" />
        ))}
      </div>
      <Skeleton className="h-72 w-full" />
    </div>
  );
}

export function Empty({ icon, title, hint, children }: { icon: React.ReactNode; title: string; hint?: React.ReactNode; children?: React.ReactNode }) {
  return (
    <motion.div initial={{ opacity: 0, scale: 0.98 }} animate={{ opacity: 1, scale: 1 }} className="flex flex-col items-center justify-center gap-3 py-12 text-center">
      <div className="grid h-12 w-12 place-items-center rounded-full bg-subtle text-muted ring-1 ring-black/[0.05]">{icon}</div>
      <div className="text-[15px] font-semibold tracking-tight">{title}</div>
      {hint && <div className="max-w-md text-sm leading-relaxed text-muted">{hint}</div>}
      {children}
    </motion.div>
  );
}

export function Progress({ value, className }: { value: number; className?: string }) {
  return (
    <div className={cn("h-2 w-full overflow-hidden rounded-full bg-accent/10", className)}>
      <motion.div
        className="h-full rounded-full bg-gradient-to-r from-accent to-[#5b8cff]"
        initial={{ width: 0 }}
        animate={{ width: `${Math.min(100, Math.max(0, value))}%` }}
        transition={{ type: "spring", stiffness: 80, damping: 20 }}
      />
    </div>
  );
}

export function PageHeader({ eyebrow, title, desc, right }: { eyebrow?: React.ReactNode; title: string; desc?: React.ReactNode; right?: React.ReactNode }) {
  return (
    <div className="relative mb-8 flex flex-wrap items-end justify-between gap-5">
      <div className="min-w-0">
        {eyebrow && (
          <div className="mb-3 inline-flex items-center gap-1.5 rounded-full bg-accent/10 px-2.5 py-1 text-[11px] font-semibold text-accent">{eyebrow}</div>
        )}
        <h1 className="text-[30px] font-semibold leading-tight tracking-tight">{title}</h1>
        {desc && <p className="mt-2 max-w-2xl text-[15px] leading-relaxed text-muted">{desc}</p>}
      </div>
      {right}
    </div>
  );
}

export function fmt(v: unknown): string {
  if (typeof v === "number") return Number.isInteger(v) ? v.toLocaleString() : v.toFixed(3);
  if (v == null) return "—";
  return String(v);
}
