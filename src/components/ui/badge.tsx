import type { ReactNode } from "react";

const tones = {
  neutral: "bg-paper text-ink border border-ink/15",
  olive: "bg-olive text-white",
  stone: "bg-stone text-olive",
  success: "bg-success/15 text-success",
  error: "bg-error/15 text-error",
  gold: "bg-gold/15 text-ink",
} as const;

export type BadgeTone = keyof typeof tones;

export default function Badge({ tone = "neutral", className = "", children }: { tone?: BadgeTone; className?: string; children: ReactNode }) {
  return (
    <span className={`inline-flex items-center px-2.5 py-1 text-xs font-semibold uppercase tracking-widest ${tones[tone]} ${className}`}>
      {children}
    </span>
  );
}
