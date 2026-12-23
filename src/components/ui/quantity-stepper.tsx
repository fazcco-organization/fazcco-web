"use client";

import Icon from "./icon";

export default function QuantityStepper({ label, value, onChange, min = 1, max = 99 }: { label: string; value: number; onChange: (v: number) => void; min?: number; max?: number }) {
  return (
    <div className="inline-flex shrink-0 items-center border border-ink/30" role="group" aria-label={`${label} quantity`}>
      <button type="button" className="grid size-11 place-items-center hover:bg-ink/10 disabled:opacity-40" aria-label={`Decrease ${label} quantity`} disabled={value <= min} onClick={() => onChange(value - 1)}>
        <Icon name="minus" className="size-4" />
      </button>
      <span className="min-w-8 text-center text-sm tabular-nums" aria-live="polite">{value}</span>
      <button type="button" className="grid size-11 place-items-center hover:bg-ink/10 disabled:opacity-40" aria-label={`Increase ${label} quantity`} disabled={value >= max} onClick={() => onChange(value + 1)}>
        <Icon name="plus" className="size-4" />
      </button>
    </div>
  );
}
