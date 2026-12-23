"use client";

import { useState, type FormEvent, type ReactNode } from "react";

/**
 * Real, validated HTML form whose backend does not exist yet (Phase 2+).
 * Native validation runs first; on a valid submit nothing is sent and the user is told
 * plainly that the feature isn't live. This avoids pretending an action succeeded.
 */
export default function PendingForm({ children, className = "", notice = "This isn't available yet. Nothing was sent.", id }: { children: ReactNode; className?: string; notice?: string; id?: string }) {
  const [shown, setShown] = useState(false);
  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setShown(true);
  }
  return (
    <form id={id} onSubmit={onSubmit} onChange={() => shown && setShown(false)} className={className}>
      {children}
      <p role="status" aria-live="polite" className={shown ? "mt-4 border border-ink/30 bg-stone p-3 text-sm" : "sr-only"}>{shown ? notice : ""}</p>
    </form>
  );
}
