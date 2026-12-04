"use client";
import { MotionConfig } from "framer-motion";

/** Global motion defaults. Respects the OS "reduce motion" setting. */
export const ease = [0.22, 1, 0.36, 1] as const;

export function Motion({ children }: { children: React.ReactNode }) {
  return (
    <MotionConfig reducedMotion="user" transition={{ duration: 0.45, ease }}>
      {children}
    </MotionConfig>
  );
}
