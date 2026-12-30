import type { ProductFaqItem } from "./supplementary";

/** Pack styles used by the design's packaging illustration (visual fallback when no photo exists). */
export type PackStyle = "box" | "creamBox" | "sachet" | "jar" | "pump" | "dropper";

export type ProductVariant = {
  id: string;
  sku: string;
  /** e.g. "100 ml". Optional variants: a product always has at least one (default) variant. */
  label: string;
  /** Integer paise. */
  pricePaise: number;
  salePricePaise?: number;
  inStock: boolean;
};

export type ProductImage = { url: string; alt: string; width: number; height: number };

export type Product = {
  id: string;
  slug: string;
  name: string;
  categorySlug: string;
  categoryName: string;
  /** Routine step shown on the card tag (Tone, Cleanse...). */
  step: string;
  description: string;
  ingredients?: string[];
  howToUse?: string[];
  additionalInfo?: string | null;
  faqs?: ProductFaqItem[];
  packStyle: PackStyle;
  tint: string;
  images: ProductImage[];
  variants: ProductVariant[];
};

export type Category = { slug: string; name: string };

/** Distinguishes failure modes so the UI never treats them as the same thing. */
export type DataResult<T> =
  | { status: "ok"; data: T; source: "database" | "fixtures" }
  | { status: "unavailable"; message: string }
  | { status: "error"; message: string };

export function defaultVariant(product: Product): ProductVariant {
  const first = product.variants[0];
  if (!first) throw new Error(`Product ${product.slug} has no variants`);
  return first;
}

export function effectivePrice(variant: ProductVariant): number {
  return variant.salePricePaise ?? variant.pricePaise;
}
