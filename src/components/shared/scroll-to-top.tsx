"use client";

import { usePathname } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";

const SIZE = 44;
const CENTER = SIZE / 2;
const RADIUS = 20;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;
const SCROLL_THRESHOLD = 300;

function getScrollMetrics() {
  const container = document.querySelector<HTMLElement>('[data-scroll-container="main"]');
  if (container && container.scrollHeight > container.clientHeight + 1) {
    return {
      container,
      scrollTop: container.scrollTop,
      maxScroll: container.scrollHeight - container.clientHeight,
    };
  }

  return {
    container: null,
    scrollTop: window.scrollY || document.documentElement.scrollTop,
    maxScroll: Math.max(0, document.documentElement.scrollHeight - window.innerHeight),
  };
}

/**
 * Floating circular back-to-top button with an SVG scroll-progress ring.
 * Updates the progress stroke via requestAnimationFrame and direct DOM mutation
 * to avoid per-frame React re-renders.
 */
export default function ScrollToTop() {
  const pathname = usePathname();
  const [visible, setVisible] = useState(false);
  const visibleRef = useRef(false);
  const progressRef = useRef<SVGCircleElement>(null);
  const rafRef = useRef<number | null>(null);

  const syncProgress = useCallback(() => {
    rafRef.current = null;
    const { scrollTop, maxScroll } = getScrollMetrics();
    const progress = maxScroll > 0 ? Math.min(1, Math.max(0, scrollTop / maxScroll)) : 0;

    if (progressRef.current) {
      progressRef.current.style.strokeDashoffset = String(CIRCUMFERENCE * (1 - progress));
    }

    const nextVisible = scrollTop >= SCROLL_THRESHOLD;
    if (nextVisible !== visibleRef.current) {
      visibleRef.current = nextVisible;
      setVisible(nextVisible);
    }
  }, []);

  const scheduleSync = useCallback(() => {
    if (rafRef.current !== null) return;
    rafRef.current = window.requestAnimationFrame(syncProgress);
  }, [syncProgress]);

  useEffect(() => {
    const container = document.querySelector<HTMLElement>('[data-scroll-container="main"]');
    scheduleSync();

    window.addEventListener("scroll", scheduleSync, { passive: true });
    window.addEventListener("resize", scheduleSync, { passive: true });
    container?.addEventListener("scroll", scheduleSync, { passive: true });

    const resizeObserver =
      typeof ResizeObserver !== "undefined" ? new ResizeObserver(scheduleSync) : null;
    resizeObserver?.observe(document.documentElement);
    if (container) {
      resizeObserver?.observe(container);
    }

    return () => {
      window.removeEventListener("scroll", scheduleSync);
      window.removeEventListener("resize", scheduleSync);
      container?.removeEventListener("scroll", scheduleSync);
      resizeObserver?.disconnect();
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [pathname, scheduleSync]);

  function handleClick(event: React.MouseEvent<HTMLButtonElement>) {
    event.currentTarget.blur();
    const prefersReducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const behavior: ScrollBehavior = prefersReducedMotion ? "auto" : "smooth";
    const { container } = getScrollMetrics();

    if (container) {
      container.scrollTo({ top: 0, behavior });
    } else {
      window.scrollTo({ top: 0, behavior });
    }
  }

  return (
    <button
      type="button"
      onClick={handleClick}
      aria-label="Back to top"
      aria-hidden={!visible}
      tabIndex={visible ? 0 : -1}
      className={`fixed bottom-[max(1.25rem,calc(env(safe-area-inset-bottom)+1rem))] right-[max(1.25rem,calc(env(safe-area-inset-right)+1rem))] z-30 grid size-11 place-items-center rounded-full border border-gold/25 bg-olive/95 text-paper shadow-[0_6px_20px_rgba(41,39,29,0.2)] backdrop-blur-sm transition-[opacity,transform,background-color,box-shadow] duration-200 ease-out hover:-translate-y-0.5 hover:bg-ink hover:shadow-[0_8px_24px_rgba(41,39,29,0.28)] active:scale-95 motion-reduce:transform-none motion-reduce:transition-none sm:bottom-6 sm:right-6 ${
        visible ? "pointer-events-auto translate-y-0 opacity-100" : "pointer-events-none translate-y-2 opacity-0"
      }`}
    >
      <svg
        aria-hidden="true"
        viewBox={`0 0 ${SIZE} ${SIZE}`}
        className="pointer-events-none absolute inset-0 size-full -rotate-90"
      >
        <circle
          cx={CENTER}
          cy={CENTER}
          r={RADIUS}
          fill="none"
          stroke="rgba(248, 244, 235, 0.16)"
          strokeWidth="2"
        />
        <circle
          ref={progressRef}
          cx={CENTER}
          cy={CENTER}
          r={RADIUS}
          fill="none"
          stroke="#c9933b"
          strokeWidth="2.25"
          strokeLinecap="round"
          strokeDasharray={CIRCUMFERENCE}
          strokeDashoffset={CIRCUMFERENCE}
        />
      </svg>
      <svg
        aria-hidden="true"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
        className="relative size-4"
      >
        <path d="M12 19V5m-6 6 6-6 6 6" />
      </svg>
    </button>
  );
}
