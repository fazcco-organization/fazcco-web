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

export default function Badge({
  tone = "neutral",
  uppercase = true,
  className = "",
  children,
}: {
  tone?: BadgeTone;
  uppercase?: boolean;
  className?: string;
  children: ReactNode;
}) {
  const caseClasses = uppercase ? "uppercase tracking-widest" : "whitespace-nowrap tracking-[0.01em] leading-none";
  return (
    <span className={`inline-flex items-center px-2.5 py-1 text-xs font-semibold ${caseClasses} ${tones[tone]} ${className}`}>
      {children}
    </span>
  );
}
