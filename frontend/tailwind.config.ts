import type { Config } from "tailwindcss";

const token = (name: string) => `rgb(var(--${name}) / <alpha-value>)`;

export default {
  content: ["./app/**/*.{ts,tsx}", "./components/**/*.{ts,tsx}", "./lib/**/*.{ts,tsx}"],
  theme: {
    extend: {
      fontFamily: {
        sans: ["var(--font-geist-sans)", "ui-sans-serif", "system-ui"],
        mono: ["var(--font-geist-mono)", "ui-monospace"],
      },
      colors: {
        bg: token("bg"),
        panel: token("panel"),
        subtle: token("subtle"),
        line: token("line"),
        fg: token("fg"),
        muted: token("muted"),
        faint: token("faint"),
        accent: token("accent"),
        "accent-fg": token("accent-fg"),
        good: token("good"),
        warn: token("warn"),
        bad: token("bad"),
      },
      borderRadius: { "4xl": "28px" },
      boxShadow: {
        card: "0 1px 2px rgb(16 24 40 / 0.04), 0 6px 16px -8px rgb(16 24 40 / 0.08)",
        soft: "0 1px 2px rgb(16 24 40 / 0.04), 0 12px 32px -14px rgb(16 24 40 / 0.14)",
        lift: "0 2px 4px rgb(16 24 40 / 0.04), 0 22px 44px -18px rgb(16 24 40 / 0.22)",
        pop: "0 2px 6px rgb(16 24 40 / 0.04), 0 30px 70px -28px rgb(16 24 40 / 0.30)",
        glow: "0 10px 22px -8px rgb(37 99 235 / 0.6)",
      },
      transitionTimingFunction: { out: "cubic-bezier(0.22, 1, 0.36, 1)" },
      keyframes: {
        shimmer: { "0%": { backgroundPosition: "-480px 0" }, "100%": { backgroundPosition: "480px 0" } },
        blink: { "0%,100%": { opacity: "1" }, "50%": { opacity: "0" } },
        pulseDot: { "0%,100%": { opacity: "0.35", transform: "scale(0.85)" }, "50%": { opacity: "1", transform: "scale(1)" } },
        sheen: { "0%": { backgroundPosition: "200% 0" }, "100%": { backgroundPosition: "-200% 0" } },
        halo: { "0%": { transform: "scale(1)", opacity: "0.55" }, "100%": { transform: "scale(2.6)", opacity: "0" } },
      },
      animation: {
        shimmer: "shimmer 1.4s linear infinite",
        blink: "blink 1s steps(1) infinite",
        pulseDot: "pulseDot 1.2s ease-in-out infinite",
        sheen: "sheen 2.2s linear infinite",
        halo: "halo 1.8s ease-out infinite",
      },
    },
  },
  plugins: [require("tailwindcss-animate"), require("@tailwindcss/typography")],
} satisfies Config;
