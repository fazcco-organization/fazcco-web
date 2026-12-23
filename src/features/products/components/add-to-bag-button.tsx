"use client";

import { useBag } from "@/features/cart/bag-context";
import { Button, type ButtonVariant } from "@/components/ui/button";
import Icon from "@/components/ui/icon";
import { defaultVariant, effectivePrice, type Product, type ProductVariant } from "@/features/products/types";

export function toBagLine(product: Product, variant: ProductVariant) {
  return {
    variantId: variant.id,
    productSlug: product.slug,
    name: product.name,
    variantLabel: variant.label,
    displayPricePaise: effectivePrice(variant),
    packStyle: product.packStyle,
    tint: product.tint,
    imageUrl: product.images[0]?.url,
  };
}

export default function AddToBagButton({ product, variant, quantity = 1, variantStyle = "outline", className = "", compactLabel }: { product: Product; variant?: ProductVariant; quantity?: number; variantStyle?: ButtonVariant; className?: string; compactLabel?: boolean }) {
  const bag = useBag();
  const chosen = variant ?? defaultVariant(product);
  return (
    <Button
      variant={variantStyle}
      className={className}
      disabled={!chosen.inStock}
      aria-label={`Add ${product.name} to bag`}
      onClick={() => {
        bag.add(toBagLine(product, chosen), quantity);
        bag.openDrawer();
      }}
    >
      {chosen.inStock ? <>Add to bag {!compactLabel && <Icon name="plus" className="size-4" />}</> : "Out of stock"}
    </Button>
  );
}
