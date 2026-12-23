import Icon from "@/components/ui/icon";

export const ORDER_STAGES = ["Order received", "Payment confirmed", "Processing", "Packed", "Shipped", "Out for delivery", "Delivered"] as const;

/** Vertical order progress. `current` is an index into ORDER_STAGES supplied by the server record. */
export default function OrderTimeline({ current }: { current?: number }) {
  return (
    <ol className="space-y-0">
      {ORDER_STAGES.map((stage, i) => {
        const done = current !== undefined && i <= current;
        return (
          <li key={stage} className="relative flex min-h-12 items-start gap-4 pb-4 last:pb-0" aria-current={current === i ? "step" : undefined}>
            {i < ORDER_STAGES.length - 1 && <span aria-hidden="true" className="absolute left-[15px] top-8 h-[calc(100%-1.5rem)] w-px bg-ink/25" />}
            <span className={`relative grid size-8 shrink-0 place-items-center rounded-full border ${done ? "border-olive bg-olive text-white" : "border-ink/30 bg-paper"}`}>{done ? <Icon name="check" className="size-4" /> : <span className="size-1.5 rounded-full bg-ink/40" />}</span>
            <span className={`pt-1 text-sm ${done ? "font-semibold" : ""}`}>{stage}{done && <span className="sr-only"> (completed)</span>}</span>
          </li>
        );
      })}
    </ol>
  );
}
