"use client";
import { useEffect, useRef } from "react";
import { cn } from "./ui";

type Box = { x: number; y: number; w: number; h: number };
type Props = {
  className?: string;
  /** Element the halo radiates from (the assistant card). Dots are largest right at its edges. */
  focusRef?: React.RefObject<HTMLElement | null>;
  /** Fallback focus box as fractions of the field (centre x/y, width/height) when there is no ref. */
  focus?: Box;
  spacing?: number;
  maxRadius?: number;
  /** How far the halo reaches from the focus box, in px. */
  reach?: number;
  /** Vertical falloff multiplier: > 1 makes the halo a horizontal band, like the template. */
  squash?: number;
  /** 0 = calm, 1 = busy: faster, stronger waves while the assistant works. */
  energy?: number;
};

const LOW = [199, 210, 254]; // #c7d2fe, the faint outer dots
const HIGH = [37, 99, 235]; // #2563eb, the dots hugging the card
const LEVELS = 14; // dots are batched into this many size/colour buckets (one fill() each)

/** Halftone dot field drawn on a canvas. Waves travel outward from the focus element.
 *  Runs at ~30 fps, pauses off-screen and draws one still frame for "reduce motion" users. */
export function DotField({
  className,
  focusRef,
  focus = { x: 0.5, y: 0.5, w: 0.3, h: 0.3 },
  spacing = 14,
  maxRadius = 3.6,
  reach = 240,
  squash = 1.6,
  energy = 0,
}: Props) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const energyRef = useRef(energy);
  energyRef.current = energy;
  const { x: fx, y: fy, w: fw, h: fh } = focus;

  useEffect(() => {
    const wrap = wrapRef.current;
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!wrap || !canvas || !ctx) return;
    const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
    let W = 0;
    let H = 0;
    let dpr = 1;
    // Per point: x, y, distance to the focus box, base intensity.
    let pts = new Float32Array(0);
    let count = 0;
    let raf = 0;
    let last = 0;
    let t = 0;
    let e = energyRef.current;
    let visible = true;

    const measure = () => {
      const r = wrap.getBoundingClientRect();
      W = r.width;
      H = r.height;
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.max(1, Math.round(W * dpr));
      canvas.height = Math.max(1, Math.round(H * dpr));
      canvas.style.width = `${W}px`;
      canvas.style.height = `${H}px`;
      const f = focusRef?.current?.getBoundingClientRect();
      const box = f
        ? { x0: f.left - r.left, y0: f.top - r.top, x1: f.right - r.left, y1: f.bottom - r.top }
        : { x0: (fx - fw / 2) * W, y0: (fy - fh / 2) * H, x1: (fx + fw / 2) * W, y1: (fy + fh / 2) * H };
      const cols = Math.floor(W / spacing) + 1;
      const rows = Math.floor(H / spacing) + 1;
      const buf = new Float32Array(cols * rows * 4);
      const ox = (W - (cols - 1) * spacing) / 2;
      const oy = (H - (rows - 1) * spacing) / 2;
      count = 0;
      for (let j = 0; j < rows; j++) {
        const y = oy + j * spacing;
        for (let i = 0; i < cols; i++) {
          const x = ox + i * spacing;
          const ex = Math.max(box.x0 - x, 0, x - box.x1);
          const ey = Math.max(box.y0 - y, 0, y - box.y1);
          if (ex === 0 && ey === 0) continue; // under the card
          const d = Math.hypot(ex, ey * squash);
          const base = Math.exp(-(d * d) / (reach * reach));
          if (base < 0.02) continue;
          buf.set([x, y, d, base], count * 4);
          count++;
        }
      }
      pts = buf;
    };

    const buckets: number[][] = Array.from({ length: LEVELS }, () => []);
    const draw = () => {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, W, H);
      for (const b of buckets) b.length = 0;
      const amp = 0.2 + 0.22 * e;
      const speed = 1.1 + 2.4 * e;
      for (let k = 0; k < count; k++) {
        const o = k * 4;
        const I = pts[o + 3] * (1 - amp + amp * Math.sin(t * speed - pts[o + 2] * 0.045));
        if (I < 0.035) continue;
        buckets[Math.min(LEVELS - 1, Math.floor(I * LEVELS))].push(o);
      }
      for (let l = 0; l < LEVELS; l++) {
        const b = buckets[l];
        if (!b.length) continue;
        const I = (l + 0.5) / LEVELS;
        const r = Math.max(0.55, maxRadius * Math.pow(I, 0.85));
        const c = LOW.map((lo, k) => Math.round(lo + (HIGH[k] - lo) * I));
        ctx.fillStyle = `rgba(${c[0]},${c[1]},${c[2]},${(0.35 + 0.65 * I).toFixed(3)})`;
        ctx.beginPath();
        for (const o of b) {
          ctx.moveTo(pts[o] + r, pts[o + 1]);
          ctx.arc(pts[o], pts[o + 1], r, 0, Math.PI * 2);
        }
        ctx.fill();
      }
    };

    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      if (!visible || now - last < 33) return;
      const dt = last ? Math.min(0.1, (now - last) / 1000) : 0;
      last = now;
      e += (energyRef.current - e) * 0.06;
      t += dt;
      draw();
    };

    const refresh = () => {
      measure();
      draw();
    };
    refresh();
    // Entrance animations move the focus card for a moment; measure again once they settle.
    const settle = window.setTimeout(refresh, 900);
    const ro = new ResizeObserver(refresh);
    ro.observe(wrap);
    if (focusRef?.current) ro.observe(focusRef.current);
    const io = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
    });
    io.observe(wrap);
    if (!reduce) raf = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(raf);
      window.clearTimeout(settle);
      ro.disconnect();
      io.disconnect();
    };
  }, [focusRef, fx, fy, fw, fh, spacing, maxRadius, reach, squash]);

  return (
    <div ref={wrapRef} className={cn("pointer-events-none absolute inset-0", className)} aria-hidden>
      <canvas ref={canvasRef} className="block" />
    </div>
  );
}
