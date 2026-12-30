"use client";

import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { adminType } from "@/features/admin/typography";

type BulkActionBarProps = {
  selectedCount: number;
  itemLabel?: string;
  onClear: () => void;
  actions: ReactNode;
};

/**
 * Reusable contextual toolbar shown when one or more table/list items are selected.
 */
export default function BulkActionBar({
  selectedCount,
  itemLabel = "order",
  onClear,
  actions,
}: BulkActionBarProps) {
  if (selectedCount <= 0) return null;

  const plural = selectedCount === 1 ? itemLabel : `${itemLabel}s`;

  return (
    <div
      role="region"
      aria-label="Bulk actions"
      className="flex flex-wrap items-center justify-between gap-3 border border-olive/35 bg-linen/90 px-4 py-3 print:hidden"
    >
      <div className="flex flex-wrap items-center gap-3">
        <span className="font-sans text-sm font-semibold text-ink tabular-nums">
          {selectedCount} {plural} selected
        </span>
        <button
          type="button"
          onClick={onClear}
          className={`${adminType.metaStrong} underline underline-offset-4 hover:text-olive`}
        >
          Clear selection
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {actions}
      </div>
    </div>
  );
}

export function BulkActionButton({
  children,
  ...props
}: React.ComponentProps<typeof Button>) {
  return (
    <Button {...props} className={`min-h-10 px-4 py-2 text-xs ${props.className ?? ""}`}>
      {children}
    </Button>
  );
}
