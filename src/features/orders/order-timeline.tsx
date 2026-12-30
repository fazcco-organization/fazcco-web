import Icon from "@/components/ui/icon";

export const ORDER_STAGES = [
  "Order received",
  "Payment confirmed",
  "Processing",
  "Packed",
  "Shipped",
  "Out for delivery",
  "Delivered",
] as const;

export const TERMINAL_ORDER_STATUSES = new Set(["cancelled", "failed", "refunded"]);

export function mapOrderStatusToStageIndex(status: string, paymentStatus?: string): number | undefined {
  const s = status.toLowerCase();
  if (TERMINAL_ORDER_STATUSES.has(s)) return undefined;
  switch (s) {
    case "pending_payment":
      return 0;
    case "confirmed":
      return paymentStatus === "paid" ? 1 : 0;
    case "processing":
      return 2;
    case "packed":
      return 3;
    case "shipped":
      return 4;
    case "out_for_delivery":
      return 5;
    case "delivered":
      return 6;
    default:
      return 0;
  }
}

/** Vertical order progress. `current` is an index into ORDER_STAGES supplied by the server record. */
export default function OrderTimeline({ current }: { current?: number }) {
  return (
    <ol className="space-y-0">
      {ORDER_STAGES.map((stage, i) => {
        const done = current !== undefined && i <= current;
        const isCurrent = current === i;
        return (
          <li
            key={stage}
            className="relative flex min-h-12 items-start gap-4 pb-4 last:pb-0"
            aria-current={isCurrent ? "step" : undefined}
          >
            {i < ORDER_STAGES.length - 1 && (
              <span
                aria-hidden="true"
                className={`absolute left-[15px] top-8 h-[calc(100%-1.5rem)] w-px ${
                  current !== undefined && i < current ? "bg-olive" : "bg-ink/25"
                }`}
              />
            )}
            <span
              className={`relative grid size-8 shrink-0 place-items-center rounded-full border ${
                done ? "border-olive bg-olive text-white" : "border-ink/30 bg-paper"
              } ${isCurrent ? "ring-2 ring-olive/35 ring-offset-2 ring-offset-paper" : ""}`}
            >
              {done ? <Icon name="check" className="size-4" /> : <span className="size-1.5 rounded-full bg-ink/40" />}
            </span>
            <span className={`pt-1 text-sm ${done ? "font-semibold" : "text-ink/75"}`}>
              {stage}
              {isCurrent && (
                <span className="ml-2 inline-block border border-olive/30 bg-linen px-1.5 py-0.5 text-[11px] font-semibold uppercase tracking-wider text-olive">
                  Current
                </span>
              )}
              {done && !isCurrent && <span className="sr-only"> (completed)</span>}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
