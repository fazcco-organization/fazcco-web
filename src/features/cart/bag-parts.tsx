"use client";

import Link from "next/link";
import { LinkButton } from "@/components/ui/button";
import Icon from "@/components/ui/icon";
import QuantityStepper from "@/components/ui/quantity-stepper";
import ProductVisual from "@/features/products/components/product-visual";
import type { PackStyle } from "@/features/products/types";
import { formatMoney } from "@/lib/money";
import { useBag, type BagLine } from "./bag-context";

export function BagLines({ editable = true, lines }: { editable?: boolean; lines?: BagLine[] }) {
  const bag = useBag();
  const activeLines = lines ?? bag.lines;
  return (
    <ul>
      {activeLines.map((l) => (
        <li key={l.variantId} className="flex gap-4 border-b border-ink/15 py-4 first:pt-0">
          <Link href={`/products/${l.productSlug}`} className="w-20 shrink-0 self-start sm:w-28" aria-label={l.name}>
            <ProductVisual name={l.name} slug={l.productSlug} packStyle={l.packStyle as PackStyle} tint={l.tint} image={l.imageUrl ? { url: l.imageUrl, alt: l.name, width: 320, height: 290 } : undefined} sizes="112px" />
          </Link>
          <div className="min-w-0 flex-1">
            <Link href={`/products/${l.productSlug}`} className="inline-flex min-h-11 items-center font-display text-lg leading-tight hover:underline">{l.name}</Link>
            <div className="mb-2 flex flex-wrap justify-between gap-x-3 text-sm"><span>{l.variantLabel}{!editable && ` × ${l.quantity}`}</span><span className="font-semibold">{formatMoney(l.displayPricePaise * l.quantity)}</span></div>
            {editable && (
              <div className="flex flex-wrap items-center gap-x-3">
                <QuantityStepper label={l.name} value={l.quantity} onChange={(q) => bag.setQuantity(l.variantId, q)} />
                <button type="button" className="min-h-11 text-sm underline" aria-label={`Remove ${l.name}`} onClick={() => bag.remove(l.variantId)}>Remove</button>
              </div>
            )}
          </div>
        </li>
      ))}
    </ul>
  );
}

export function EmptyBag() {
  return (
    <div className="py-14 text-center">
      <Icon name="bag" className="mx-auto mb-4 size-9" />
      <h2 className="font-display text-2xl">Your bag is empty</h2>
      <p className="mt-2 text-sm text-ink/75">Add a few essentials to begin your routine.</p>
      <div className="mt-6 flex flex-wrap justify-center gap-3">
        <LinkButton href="/products">Explore skincare <Icon name="arrow" /></LinkButton>
        <LinkButton href="/search" variant="outline">Search products</LinkButton>
      </div>
    </div>
  );
}

export function BagPending() {
  return <div className="py-14 text-center text-sm" role="status">Loading your bag…</div>;
}

export type QuoteSummary = {
  subtotalPaise: number;
  discountPaise: number;
  shippingPaise: number;
  taxPaise: number;
  totalPaise: number;
  freeShippingApplied?: boolean;
};

/** Order summary box. Amounts other than the item subtotal are decided by the server at checkout. */
export function OrderSummary({ quote, quoteLoading, lines, children }: { quote?: QuoteSummary | null; quoteLoading?: boolean; lines?: BagLine[]; children?: React.ReactNode }) {
  const bag = useBag();
  const activeLines = lines ?? bag.lines;
  const itemCount = activeLines.reduce((n, l) => n + l.quantity, 0);
  const displaySubtotalPaise = activeLines.reduce((n, l) => n + l.quantity * l.displayPricePaise, 0);
  return (
    <div className="border border-ink/20 bg-white/40 p-5 sm:p-6">
      <h2 className="font-display text-2xl">Order summary</h2>
      <dl className="mt-4 space-y-2 text-sm">
        <div className="flex justify-between gap-3"><dt>Items ({itemCount})</dt><dd>{formatMoney(quote ? quote.subtotalPaise : displaySubtotalPaise)}</dd></div>
        <div className="flex justify-between gap-3">
          <dt>Discount</dt>
          <dd className="text-right">{quote ? (quote.discountPaise > 0 ? `-${formatMoney(quote.discountPaise)}` : "₹0") : "Applied at checkout"}</dd>
        </div>
        <div className="flex justify-between gap-3">
          <dt>Shipping</dt>
          <dd className="text-right">
            {quoteLoading ? "Calculating…" : quote ? (quote.shippingPaise === 0 ? "Free" : formatMoney(quote.shippingPaise)) : "Based on your delivery state"}
          </dd>
        </div>
        <div className="flex justify-between gap-3">
          <dt>Taxes</dt>
          <dd className="text-right">{quote ? (quote.taxPaise > 0 ? formatMoney(quote.taxPaise) : "Included") : "Shown at checkout if applicable"}</dd>
        </div>
        {quote && (
          <div className="flex justify-between gap-3 border-t border-ink/15 pt-3 text-base font-semibold">
            <dt>Total</dt>
            <dd>{formatMoney(quote.totalPaise)}</dd>
          </div>
        )}
      </dl>
      <p className="mt-4 border-t border-ink/15 pt-4 text-sm">The final payable amount is calculated and confirmed by our server before payment.</p>
      {children}
    </div>
  );
}
