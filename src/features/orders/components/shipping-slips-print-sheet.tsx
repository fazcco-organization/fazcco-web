"use client";

import { useEffect, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { BrandWordmark } from "@/components/ui/brand-logo";
import { formatMoney } from "@/lib/money";
import type { AdminShippingSlipDto } from "../admin-service";
import { formatOrderDate } from "./order-badges";

export function chunkShippingSlips<T>(items: readonly T[], perPage = 6): T[][] {
  const pages: T[][] = [];
  for (let i = 0; i < items.length; i += perPage) {
    pages.push(items.slice(i, i + perPage));
  }
  return pages;
}

function getSlipDensity(slip: AdminShippingSlipDto): {
  compact: boolean;
  extreme: boolean;
  visibleItemsCount: number;
} {
  const addrLen = slip.shippingAddress
    ? slip.shippingAddress.fullName.length +
      slip.shippingAddress.line1.length +
      (slip.shippingAddress.line2?.length ?? 0) +
      slip.shippingAddress.city.length +
      slip.shippingAddress.district.length
    : 0;
  const itemsTextLen = slip.items.reduce(
    (sum, item) => sum + item.productName.length + item.variantLabel.length,
    0,
  );
  const notesLen = slip.customerNotes?.length ?? 0;

  const extreme = addrLen > 160 || addrLen + itemsTextLen + notesLen > 280;
  const compact = extreme || addrLen > 95 || slip.items.length > 2 || notesLen > 60;
  const visibleItemsCount = extreme ? 1 : compact ? 2 : 3;

  return { compact, extreme, visibleItemsCount };
}

export function ShippingSlipsDocument({ slips }: { slips: AdminShippingSlipDto[] }) {
  const pages = chunkShippingSlips(slips, 6);

  return (
    <div id="shipping-slips-print-root" className="hidden print:block font-sans text-ink">
      {pages.map((pageSlips, pageIndex) => (
        <section key={`slip-page-${pageIndex}`} className="shipping-slip-page">
          {pageSlips.map((slip) => {
            const addr = slip.shippingAddress;
            const isCod = slip.paymentMethod === "cod";
            const totalUnits = slip.items.reduce((sum, item) => sum + item.quantity, 0);
            const { compact, extreme, visibleItemsCount } = getSlipDensity(slip);
            const visibleItems = slip.items.slice(0, visibleItemsCount);
            const hiddenLinesCount = Math.max(0, slip.items.length - visibleItems.length);

            return (
              <article
                key={slip.orderNumber}
                data-slip-density={extreme ? "extreme" : compact ? "compact" : "standard"}
                className={`shipping-slip-card flex min-h-0 flex-col justify-between border border-dashed border-ink/50 bg-white text-ink ${
                  compact ? "p-2 text-[10px] leading-[1.25]" : "p-2.5 text-[11px] leading-[1.32]"
                }`}
              >
                <div className={compact ? "space-y-1.5" : "space-y-2"}>
                  {/* Brand & Order Header */}
                  <header className="flex items-start justify-between gap-2 border-b border-ink/20 pb-1">
                    <div>
                      <BrandWordmark className="text-xs tracking-[0.12em] text-ink" />
                      <p className="text-[8.5px] uppercase tracking-[0.12em] text-ink/70">Shipping Slip</p>
                    </div>
                    <div className="text-right">
                      <p className="font-semibold tracking-tight text-ink">{slip.orderNumber}</p>
                      <p className="text-[9.5px] text-ink/70">{formatOrderDate(slip.createdAt)}</p>
                    </div>
                  </header>

                  {/* Recipient & Full Historical Address (never truncated/clipped) */}
                  <div>
                    <p className="text-[8.5px] font-semibold uppercase tracking-[0.12em] text-ink/65">Deliver To</p>
                    {addr ? (
                      <div className="mt-0.5 space-y-0.5">
                        <p
                          className={`font-bold leading-tight text-ink [overflow-wrap:anywhere] ${
                            compact ? "text-[11px]" : "text-xs"
                          }`}
                        >
                          {addr.fullName}
                        </p>
                        <p className="font-medium text-ink">Ph: {addr.phone}</p>
                        <p
                          className={`text-ink/90 [overflow-wrap:anywhere] ${
                            compact ? "text-[9.5px] leading-[1.2]" : "text-[10.5px] leading-[1.28]"
                          }`}
                        >
                          {addr.line1}
                          {addr.line2 ? `, ${addr.line2}` : ""}
                        </p>
                        <p
                          className={`text-ink/90 [overflow-wrap:anywhere] ${
                            compact ? "text-[9.5px] leading-[1.2]" : "text-[10.5px] leading-[1.28]"
                          }`}
                        >
                          {addr.city}, {addr.district}
                        </p>
                        <p
                          className={`font-semibold text-ink [overflow-wrap:anywhere] ${
                            compact ? "text-[9.5px]" : "text-[10.5px]"
                          }`}
                        >
                          {addr.stateName} – {addr.pincode}, {addr.country || "India"}
                        </p>
                      </div>
                    ) : (
                      <p className="mt-0.5 text-[10px] italic text-ink/65">No shipping address recorded.</p>
                    )}
                  </div>

                  {/* Product Summary (compacted safely when space is limited) */}
                  <div className="border-t border-ink/15 pt-1">
                    <div className="flex items-center justify-between text-[8.5px] font-semibold uppercase tracking-[0.12em] text-ink/65">
                      <span>Items ({totalUnits})</span>
                    </div>
                    <ul className={`mt-0.5 space-y-0.5 ${compact ? "text-[9.5px] leading-[1.2]" : "text-[10px] leading-[1.25]"}`}>
                      {visibleItems.map((item, idx) => (
                        <li key={`${slip.orderNumber}-item-${idx}`} className="flex justify-between gap-2">
                          <span className="min-w-0 [overflow-wrap:anywhere]">
                            {item.productName} ({item.variantLabel})
                          </span>
                          <span className="shrink-0 font-semibold tabular-nums">×{item.quantity}</span>
                        </li>
                      ))}
                      {hiddenLinesCount > 0 && (
                        <li className="text-[9px] font-medium text-ink/75">
                          +{hiddenLinesCount} more {hiddenLinesCount === 1 ? "item" : "items"} — see order {slip.orderNumber}
                        </li>
                      )}
                    </ul>
                  </div>
                </div>

                {/* Payment & Notes Footer */}
                <footer className="mt-1.5 space-y-0.5 border-t border-ink/20 pt-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="border border-ink/40 px-1.5 py-0.5 text-[9.5px] font-bold uppercase tracking-wider">
                      {isCod ? "COD" : "PREPAID"}
                    </span>
                    <div className="text-right tabular-nums">
                      {isCod && slip.codAmountPaise > 0 ? (
                        <p className="text-[11px] font-bold text-ink">
                          Collect COD: {formatMoney(slip.codAmountPaise)}
                        </p>
                      ) : (
                        <p className="text-[10px] font-semibold text-ink">
                          Order Total: {formatMoney(slip.totalPaise)}
                        </p>
                      )}
                    </div>
                  </div>
                  {slip.customerNotes && (
                    <p className="text-[9px] leading-tight text-ink/80 [overflow-wrap:anywhere]">
                      <span className="font-semibold">Note:</span>{" "}
                      {extreme
                        ? `Delivery note on file — see order ${slip.orderNumber}`
                        : slip.customerNotes}
                    </p>
                  )}
                </footer>
              </article>
            );
          })}
        </section>
      ))}
    </div>
  );
}

const subscribeNoop = () => () => {};
const getClientSnapshot = () => true;
const getServerSnapshot = () => false;

export default function ShippingSlipsPrintSheet({
  slips,
  onAfterPrint,
}: {
  slips: AdminShippingSlipDto[];
  onAfterPrint: () => void;
}) {
  const mounted = useSyncExternalStore(subscribeNoop, getClientSnapshot, getServerSnapshot);

  useEffect(() => {
    if (!mounted || slips.length === 0) return;
    document.body.setAttribute("data-printing-slips", "true");

    const handleAfterPrint = () => {
      document.body.removeAttribute("data-printing-slips");
      onAfterPrint();
    };

    window.addEventListener("afterprint", handleAfterPrint);
    const raf = window.requestAnimationFrame(() => {
      window.print();
    });

    return () => {
      window.cancelAnimationFrame(raf);
      window.removeEventListener("afterprint", handleAfterPrint);
      document.body.removeAttribute("data-printing-slips");
    };
  }, [mounted, slips, onAfterPrint]);

  if (!mounted || slips.length === 0) return null;

  return createPortal(<ShippingSlipsDocument slips={slips} />, document.body);
}
