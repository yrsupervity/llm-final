"use client";
import { motion } from "framer-motion";
import { cn } from "./ui";

export type OrbState = "idle" | "thinking" | "listening" | "offline";

/** The glossy blue assistant orb. It floats when idle, swirls and sends out ripples while the
 *  answer is being worked on, and pulses while the microphone listens. Transform animations stop
 *  automatically for "reduce motion" users (MotionConfig reducedMotion="user"). */
export function Orb({ state = "idle", size = 112, className }: { state?: OrbState; size?: number; className?: string }) {
  const active = state === "thinking" || state === "listening";
  const listening = state === "listening";
  return (
    <div className={cn("relative grid shrink-0 place-items-center", className)} style={{ width: size, height: size }} aria-hidden>
      {active &&
        [0, 1, 2].map((i) => (
          <motion.span
            key={`${state}-${i}`}
            className="absolute inset-0 rounded-full border border-accent/35"
            initial={{ scale: 1, opacity: 0.55 }}
            animate={{ scale: 1.85, opacity: 0 }}
            transition={{ duration: listening ? 1.3 : 2.1, repeat: Infinity, delay: i * (listening ? 0.42 : 0.7), ease: "easeOut" }}
          />
        ))}
      <motion.span
        className="absolute rounded-[50%] bg-blue-900/25 blur-md"
        style={{ width: size * 0.66, height: Math.max(4, size * 0.13), bottom: -size * 0.17 }}
        animate={state === "idle" ? { scaleX: [1, 0.84, 1], opacity: [0.55, 0.32, 0.55] } : { scaleX: 1, opacity: state === "offline" ? 0.2 : 0.45 }}
        transition={state === "idle" ? { duration: 5, repeat: Infinity, ease: "easeInOut" } : { duration: 0.4 }}
      />
      <motion.div
        className="orb relative h-full w-full overflow-hidden rounded-full"
        data-state={state}
        animate={
          state === "idle"
            ? { y: [0, -size * 0.055, 0], scale: 1 }
            : state === "thinking"
              ? { y: 0, scale: [1, 1.045, 1] }
              : listening
                ? { y: 0, scale: [1, 1.08, 0.97, 1.05, 1] }
                : { y: 0, scale: 1 }
        }
        transition={
          state === "idle"
            ? { duration: 5, repeat: Infinity, ease: "easeInOut" }
            : active
              ? { duration: listening ? 1.1 : 1.6, repeat: Infinity, ease: "easeInOut" }
              : { duration: 0.4 }
        }
      >
        <motion.span
          className="absolute inset-[-25%] rounded-full"
          style={{
            background:
              "conic-gradient(from 0deg, transparent 0deg, rgba(165,205,255,0.95) 70deg, transparent 150deg, rgba(255,255,255,0.7) 230deg, transparent 310deg)",
            mixBlendMode: "soft-light",
          }}
          initial={false}
          animate={active ? { rotate: 360, opacity: 0.95 } : { rotate: 0, opacity: 0 }}
          transition={active ? { rotate: { duration: 2.6, repeat: Infinity, ease: "linear" }, opacity: { duration: 0.4 } } : { duration: 0.5 }}
        />
        <span className="absolute left-[17%] top-[11%] h-[30%] w-[40%] -rotate-[28deg] rounded-[50%] bg-white/70 blur-[5px]" />
        <span className="absolute left-[30%] top-[18%] h-[9%] w-[14%] -rotate-[28deg] rounded-[50%] bg-white/90 blur-[2px]" />
      </motion.div>
    </div>
  );
}

/** A still, small orb for message avatars (many animated orbs in a list would be noise). */
export function MiniOrb({ size = 28, busy = false }: { size?: number; busy?: boolean }) {
  return (
    <span className="relative grid shrink-0 place-items-center" style={{ width: size, height: size }} aria-hidden>
      {busy && <span className="absolute inset-0 animate-halo rounded-full border border-accent/40" />}
      <span className="orb relative h-full w-full overflow-hidden rounded-full" style={{ boxShadow: "inset -3px -4px 8px rgb(15 32 110 / 0.4), 0 6px 12px -6px rgb(37 99 235 / 0.6)" }}>
        <span className="absolute left-[18%] top-[12%] h-[30%] w-[40%] -rotate-[28deg] rounded-[50%] bg-white/70 blur-[2px]" />
      </span>
    </span>
  );
}
