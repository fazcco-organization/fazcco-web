"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import Icon from "@/components/ui/icon";
import Price from "@/components/ui/price";
import QuantityStepper from "@/components/ui/quantity-stepper";
import { useBag } from "@/features/cart/bag-context";
import { defaultVariant, type Product } from "../types";
import { toBagLine } from "./add-to-bag-button";

/** Variant picker (only when a product has several), quantity and add-to-bag. */
export default function PurchasePanel({ product }: { product: Product }) {
  const bag = useBag();
  const router = useRouter();
  const [variantId, setVariantId] = useState(defaultVariant(product).id);
  const [quantity, setQuantity] = useState(1);
  const [addedNotice, setAddedNotice] = useState(false);
  const variant = product.variants.find((v) => v.id === variantId) ?? defaultVariant(product);

  return (
    <div>
      <div className="mt-5 flex flex-wrap items-baseline gap-x-4 gap-y-1">
        <p className="text-xl"><Price pricePaise={variant.pricePaise} salePricePaise={variant.salePricePaise} /></p>
        <p className={`text-xs font-semibold uppercase tracking-[.14em] ${variant.inStock ? "text-success" : "text-error"}`}>
          {variant.inStock ? "In stock" : "Currently out of stock"}
        </p>
      </div>
      <p className="mt-1 text-sm text-ink/75">Price shown is confirmed again at checkout.</p>
      {product.variants.length > 1 && (
        <fieldset className="mt-6">
          <legend className="mb-2 text-sm font-semibold">Size</legend>
          <div className="flex flex-wrap gap-2">
            {product.variants.map((v) => (
              <label key={v.id} className={`inline-flex min-h-11 items-center rounded-full border px-4 text-sm ${v.id === variant.id ? "border-olive bg-olive text-white" : "border-olive/30"} ${v.inStock ? "cursor-pointer" : "opacity-50"} has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2`}>
                <input type="radio" name="variant" value={v.id} checked={v.id === variant.id} disabled={!v.inStock} onChange={() => setVariantId(v.id)} className="sr-only" />
                {v.label}{!v.inStock && " (sold out)"}
              </label>
            ))}
          </div>
        </fieldset>
      )}
      <div className="mt-6 flex flex-wrap items-center gap-3">
        <QuantityStepper label={product.name} value={quantity} onChange={setQuantity} />
        <Button
          disabled={!variant.inStock}
          onClick={() => {
            bag.add(toBagLine(product, variant), quantity);
            setAddedNotice(true);
            bag.openDrawer();
          }}
        >
          {variant.inStock ? <>Add to bag <Icon name="bag" /></> : "Out of stock"}
        </Button>
        <Button
          variant="outline"
          disabled={!variant.inStock}
          onClick={() => {
            router.push(`/checkout?mode=buy-now&variant=${encodeURIComponent(variant.id)}&qty=${quantity}`);
          }}
        >
          Buy now <Icon name="arrow" />
        </Button>
      </div>
      <p aria-live="polite" className="mt-2 min-h-5 text-xs font-medium text-success">
        {addedNotice ? `Added ${quantity} × ${product.name} (${variant.label}) to your bag.` : ""}
      </p>
    </div>
  );
}
