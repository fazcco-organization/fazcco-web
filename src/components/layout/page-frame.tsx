import type { ReactNode } from "react";

export const frameClass = "mx-auto w-full max-w-[1440px] px-5 sm:px-10 lg:px-[6%]";

/** Standard inner-page frame: eyebrow + display H1 + content, as in the original catalog page. */
export function PageFrame({ eyebrow, title, children, narrow = false, intro }: { eyebrow?: ReactNode; title: string; children?: ReactNode; narrow?: boolean; intro?: ReactNode }) {
  return (
    <div className={`${frameClass} py-12 sm:py-20`}>
      <div className={narrow ? "mx-auto max-w-3xl" : undefined}>
        {eyebrow && <p className="text-sm font-semibold uppercase tracking-[.2em] text-olive">{eyebrow}</p>}
        <h1 className="mt-4 font-display text-[clamp(2.2rem,5vw,4.8rem)] leading-none tracking-[-.045em] [overflow-wrap:anywhere]">{title}</h1>
        {intro && <div className="mt-5 max-w-2xl leading-7">{intro}</div>}
        {children}
      </div>
    </div>
  );
}
