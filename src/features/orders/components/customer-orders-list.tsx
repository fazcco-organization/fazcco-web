import Link from "next/link";
import Badge from "@/components/ui/badge";
import { LinkButton } from "@/components/ui/button";
import Icon from "@/components/ui/icon";
import { formatMoney } from "@/lib/money";
import type { OrderSummaryDto } from "../service";
import {
  formatOrderDate,
  formatStatusLabel,
  orderStatusTone,
  paymentStatusTone,
} from "./order-badges";
import OrderItemThumbnail from "./order-item-thumbnail";

export default function CustomerOrdersList({ orders }: { orders: OrderSummaryDto[] }) {
  if (orders.length === 0) {
    return (
      <div className="border border-ink/20 bg-white/50 px-6 py-10 text-center">
        <h2 className="font-display text-2xl">No orders yet</h2>
        <p className="mt-2 text-sm text-ink/75">When you place an order while signed in, it will appear here.</p>
        <div className="mt-6 flex flex-wrap justify-center gap-3">
          <LinkButton href="/products">Shop products</LinkButton>
          <LinkButton href="/track-order" variant="outline">
            Track a guest order
          </LinkButton>
        </div>
      </div>
    );
  }

  return (
    <div className="grid gap-4">
      {orders.map((order) => {
        const detailHref = `/account/orders/${encodeURIComponent(order.orderNumber)}`;
        const preview = order.previewItem ?? null;
        const extraLines = Math.max(0, (order.lineCount ?? 1) - 1);

        return (
          <article
            key={order.publicId}
            className="flex flex-col gap-4 border border-ink/20 bg-white/50 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5"
          >
            <div className="flex min-w-0 items-start gap-3.5 sm:items-center sm:gap-4">
              <Link href={detailHref} aria-label="View order details" className="shrink-0">
                <OrderItemThumbnail item={preview} size="md" />
              </Link>

              <div className="min-w-0 space-y-1">
                <Link
                  href={detailHref}
                  className="block truncate font-display text-lg leading-snug text-ink hover:underline sm:text-xl"
                >
                  {preview ? preview.productName : "FAZCCO Order"}
                </Link>

                {preview && (
                  <p className="truncate text-sm text-ink/75">
                    {preview.variantLabel} · Qty {preview.quantity}
                    {extraLines > 0 && (
                      <span className="ml-1.5 text-olive font-medium">
                        +{extraLines} more {extraLines === 1 ? "item" : "items"}
                      </span>
                    )}
                  </p>
                )}

                <div className="flex flex-wrap items-center gap-2 pt-0.5">
                  <span className="text-xs text-ink/70">Placed on {formatOrderDate(order.createdAt)}</span>
                  <Badge tone={orderStatusTone(order.status)} uppercase={false}>
                    {formatStatusLabel(order.status)}
                  </Badge>
                  <Badge tone={paymentStatusTone(order.paymentStatus)} uppercase={false}>
                    {formatStatusLabel(order.paymentStatus)}
                  </Badge>
                </div>
              </div>
            </div>

            <div className="flex items-center justify-between gap-4 border-t border-ink/10 pt-3 sm:justify-end sm:border-t-0 sm:pt-0">
              <p className="font-display text-xl tabular-nums">{formatMoney(order.totalPaise)}</p>
              <Link
                href={detailHref}
                aria-label="View order details"
                title="View order details"
                className="grid size-11 shrink-0 place-items-center border border-olive/35 text-ink transition-colors hover:bg-olive hover:text-white"
              >
                <Icon name="eye" className="size-5" />
              </Link>
            </div>
          </article>
        );
      })}
    </div>
  );
}
