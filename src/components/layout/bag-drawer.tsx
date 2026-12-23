"use client";

import Link from "next/link";
import { useEffect, useRef } from "react";
import Icon from "@/components/ui/icon";
import { LinkButton } from "@/components/ui/button";
import QuantityStepper from "@/components/ui/quantity-stepper";
import { useBag } from "@/features/cart/bag-context";
import ProductVisual from "@/features/products/components/product-visual";
import type { PackStyle } from "@/features/products/types";
import { formatMoney } from "@/lib/money";

/** Right-hand drawer, built on the native <dialog> exactly as in the original design. */
export default function BagDrawer() {
  const ref = useRef<HTMLDialogElement>(null);
  const bag = useBag();

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (bag.drawerOpen && !el.open) el.showModal();
    if (!bag.drawerOpen && el.open) el.close();
  }, [bag.drawerOpen]);

  return (
    <dialog
      ref={ref}
      aria-labelledby="bag-title"
      onClose={bag.closeDrawer}
      onClick={(e) => e.target === e.currentTarget && bag.closeDrawer()}
      className="fixed inset-y-0 left-auto right-0 m-0 h-dvh max-h-none w-full max-w-[470px] overflow-hidden border-0 bg-paper p-0 text-ink backdrop:bg-black/55"
    >
      <div className="flex h-full flex-col">
        <div className="flex items-center justify-between border-b border-ink/15 p-5 sm:px-7">
          <h2 id="bag-title" className="font-display text-3xl">Your bag ({bag.count})</h2>
          <button type="button" className="grid size-11 place-items-center hover:bg-ink/10" aria-label="Close bag" onClick={bag.closeDrawer}><Icon name="close" /></button>
        </div>
        <div className="flex-1 overflow-y-auto p-5 sm:px-7">
          {bag.lines.length === 0 ? (
            <div className="py-14 text-center">
              <Icon name="bag" className="mx-auto mb-4 size-9" />
              <p>Your bag is empty.</p>
              <LinkButton href="/products" onClick={bag.closeDrawer} className="mt-5">Explore skincare <Icon name="arrow" /></LinkButton>
            </div>
          ) : (
            bag.lines.map((l) => (
              <article key={l.variantId} className="flex gap-4 border-b border-ink/15 py-4 first:pt-0">
                <Link href={`/products/${l.productSlug}`} onClick={bag.closeDrawer} className="w-24 shrink-0 self-start" aria-label={l.name}>
                  <ProductVisual name={l.name} slug={l.productSlug} packStyle={l.packStyle as PackStyle} tint={l.tint} image={l.imageUrl ? { url: l.imageUrl, alt: l.name, width: 320, height: 290 } : undefined} sizes="96px" />
                </Link>
                <div className="min-w-0 flex-1">
                  <Link href={`/products/${l.productSlug}`} onClick={bag.closeDrawer} className="inline-flex min-h-11 items-center font-display text-lg leading-tight hover:underline">{l.name}</Link>
                  <div className="mb-2 flex flex-wrap justify-between gap-x-2 text-sm"><span>{l.variantLabel}</span><span>{formatMoney(l.displayPricePaise * l.quantity)}</span></div>
                  <div className="flex flex-wrap items-center gap-x-3">
                    <QuantityStepper label={l.name} value={l.quantity} onChange={(q) => bag.setQuantity(l.variantId, q)} />
                    <button type="button" className="min-h-11 text-sm underline" aria-label={`Remove ${l.name}`} onClick={() => bag.remove(l.variantId)}>Remove</button>
                  </div>
                </div>
              </article>
            ))
          )}
        </div>
        {bag.lines.length > 0 && (
          <div className="border-t border-ink/15 p-5 sm:px-7">
            <div className="flex justify-between font-semibold"><span>Subtotal</span><span>{formatMoney(bag.displaySubtotalPaise)}</span></div>
            <p className="mt-1 text-sm">Shipping, discounts and any taxes are calculated at checkout.</p>
            <div className="mt-4 grid gap-3">
              <LinkButton href="/checkout" onClick={bag.closeDrawer}>Checkout <Icon name="arrow" /></LinkButton>
              <LinkButton href="/cart" variant="outline" onClick={bag.closeDrawer}>View bag</LinkButton>
            </div>
          </div>
        )}
      </div>
    </dialog>
  );
}
