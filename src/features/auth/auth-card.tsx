import type { ReactNode } from "react";
import { frameClass } from "@/components/layout/page-frame";

export default function AuthCard({ eyebrow, title, intro, children, footer }: { eyebrow: ReactNode; title: string; intro?: string; children: ReactNode; footer?: ReactNode }) {
  return (
    <div className="bg-linen">
      <div className={`${frameClass} py-12 sm:py-20`}>
        <div className="mx-auto w-full max-w-md">
          <p className="text-sm font-semibold uppercase tracking-[.2em] text-olive">{eyebrow}</p>
          <h1 className="mt-3 font-display text-4xl leading-tight tracking-[-.03em] sm:text-5xl">{title}</h1>
          {intro && <p className="mt-3 text-sm leading-6">{intro}</p>}
          <div className="mt-8 bg-paper p-5 sm:p-7">{children}</div>
          {footer && <div className="mt-6 text-sm">{footer}</div>}
        </div>
      </div>
    </div>
  );
}
