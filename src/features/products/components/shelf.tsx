"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import Icon from "@/components/ui/icon";

/** "Recommended products" band content: heading, previous/next controls and a snap shelf (original design). */
export default function Shelf({ title, intro, children }: { title: string; intro: string; children: ReactNode }) {
  const shelf = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState({ start: true, end: false });

  const check = useCallback(() => {
    const el = shelf.current;
    if (el) setEdges({ start: el.scrollLeft < 2, end: el.scrollWidth - el.scrollLeft - el.clientWidth < 2 });
  }, []);

  useEffect(() => {
    check();
    window.addEventListener("resize", check);
    return () => window.removeEventListener("resize", check);
  }, [check]);

  function move(direction: number) {
    const el = shelf.current;
    const item = el?.firstElementChild;
    if (!el || !item) return;
    el.scrollBy({ left: direction * (item.getBoundingClientRect().width + 12), behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" });
  }

  const arrow = "grid size-11 place-items-center rounded-full border border-white disabled:opacity-50";
  return (
    <>
      <div className="mb-4 flex items-start justify-between gap-3 px-5 sm:px-[3%]">
        <h2 id="recommended-title" className="min-w-0 max-w-[12ch] text-[clamp(1.65rem,3.6vw,3.5rem)] font-medium leading-[.98] tracking-[-.055em]">{title}</h2>
        <div className="flex shrink-0 gap-2">
          <button type="button" aria-controls="recommended-shelf" aria-label="Previous recommended products" disabled={edges.start} onClick={() => move(-1)} className={arrow}><Icon name="back" /></button>
          <button type="button" aria-controls="recommended-shelf" aria-label="Next recommended products" disabled={edges.end} onClick={() => move(1)} className={arrow}><Icon name="arrow" /></button>
        </div>
      </div>
      <div className="grid items-end gap-4 sm:grid-cols-[.8fr_3.2fr]">
        <p className="px-5 text-sm leading-[1.45] sm:pl-[14%] sm:pr-0">{intro}</p>
        <div ref={shelf} id="recommended-shelf" tabIndex={0} aria-label="Recommended products" onScroll={check} className="flex snap-x items-stretch gap-3 overflow-x-auto px-5 py-1 sm:scroll-pl-1 sm:pl-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {children}
        </div>
      </div>
    </>
  );
}
