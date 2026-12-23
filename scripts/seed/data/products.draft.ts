import type { PackStyle } from "../../../src/features/products/types";

/**
 * PREPARED DRAFT PRODUCT DATASET ONLY — NOT EXECUTED BY `pnpm db:seed`.
 *
 * Extracted strictly from the original FAZCCO design (`design-reference/src/App.tsx`).
 * - All 8 products remain `status: "draft"` (never published automatically).
 * - `designPreviewPricePaise` records the Figma preview price for reference ONLY;
 *   `confirmedPricePaise` and `sku` remain `null` until the store owner provides real commercial values.
 * - `initialOnHand` is strictly `0` (out of stock until confirmed).
 * - `images` is empty (no fake Cloudinary URLs; storefront falls back to `ProductVisual`).
 */
export type DraftProductSeed = {
  slug: string;
  name: string;
  primaryCategorySlug: "daily-essentials" | "treatments";
  stepLabel: string;
  description: string;
  status: "draft";
  isFeatured: boolean;
  packStyle: PackStyle;
  tint: string;
  images: readonly [];
  defaultVariant: {
    label: string;
    sku: string | null;
    confirmedPricePaise: number | null;
    designPreviewPricePaise: number;
    initialOnHand: 0;
    lowStockThreshold: number;
  };
};

export const DRAFT_PRODUCTS: readonly DraftProductSeed[] = [
  {
    slug: "rice-water-toner",
    name: "Rice Water Toner",
    primaryCategorySlug: "daily-essentials",
    stepLabel: "Tone",
    description: "A refreshing toner with rice water. Make it the step between cleansing and moisturizing.",
    status: "draft",
    isFeatured: true,
    packStyle: "box",
    tint: "#e5d6bb",
    images: [],
    defaultVariant: { label: "100 ml", sku: null, confirmedPricePaise: null, designPreviewPricePaise: 49900, initialOnHand: 0, lowStockThreshold: 5 },
  },
  {
    slug: "retinol-night-cream",
    name: "Retinol Night Cream",
    primaryCategorySlug: "treatments",
    stepLabel: "Night care",
    description: "An evening cream with retinol and hyaluronic acid. Follow the directions on the packaging when introducing retinol to your routine.",
    status: "draft",
    isFeatured: true,
    packStyle: "creamBox",
    tint: "#e3ccb4",
    images: [],
    defaultVariant: { label: "50 g", sku: null, confirmedPricePaise: null, designPreviewPricePaise: 79900, initialOnHand: 0, lowStockThreshold: 5 },
  },
  {
    slug: "vitamin-c-sheet-mask",
    name: "Vitamin C Brightening Face Sheet Mask",
    primaryCategorySlug: "treatments",
    stepLabel: "Mask",
    description: "A single-use sheet mask with vitamin C, hyaluronic acid, and niacinamide.",
    status: "draft",
    isFeatured: true,
    packStyle: "sachet",
    tint: "#ebd9aa",
    images: [],
    defaultVariant: { label: "25 ml · 1 sheet", sku: null, confirmedPricePaise: null, designPreviewPricePaise: 19900, initialOnHand: 0, lowStockThreshold: 5 },
  },
  {
    slug: "moisturizer",
    name: "Moisturizer",
    primaryCategorySlug: "daily-essentials",
    stepLabel: "Moisturize",
    description: "A daily face moisturizer to follow your cleansing and toning steps.",
    status: "draft",
    isFeatured: true,
    packStyle: "jar",
    tint: "#ddc7b3",
    images: [],
    defaultVariant: { label: "50 g", sku: null, confirmedPricePaise: null, designPreviewPricePaise: 54900, initialOnHand: 0, lowStockThreshold: 5 },
  },
  {
    slug: "face-wash",
    name: "Face Wash",
    primaryCategorySlug: "daily-essentials",
    stepLabel: "Cleanse",
    description: "Start your morning or evening ritual with a clean face.",
    status: "draft",
    isFeatured: true,
    packStyle: "pump",
    tint: "#ddd5c3",
    images: [],
    defaultVariant: { label: "100 ml", sku: null, confirmedPricePaise: null, designPreviewPricePaise: 44900, initialOnHand: 0, lowStockThreshold: 5 },
  },
  {
    slug: "sunscreen-moisturizer",
    name: "Sunscreen Moisturizer",
    primaryCategorySlug: "daily-essentials",
    stepLabel: "Day care",
    description: "A sunscreen moisturizer for the last step of your morning skincare routine. Follow the directions on the label.",
    status: "draft",
    isFeatured: true,
    packStyle: "pump",
    tint: "#e6d4bf",
    images: [],
    defaultVariant: { label: "100 ml", sku: null, confirmedPricePaise: null, designPreviewPricePaise: 64900, initialOnHand: 0, lowStockThreshold: 5 },
  },
  {
    slug: "serum",
    name: "Serum",
    primaryCategorySlug: "treatments",
    stepLabel: "Treat",
    description: "A facial serum to use after cleansing and before moisturizing, as directed on the label.",
    status: "draft",
    isFeatured: true,
    packStyle: "dropper",
    tint: "#e2cdbf",
    images: [],
    defaultVariant: { label: "30 ml", sku: null, confirmedPricePaise: null, designPreviewPricePaise: 69900, initialOnHand: 0, lowStockThreshold: 5 },
  },
  {
    slug: "lip-gel",
    name: "Lip Gel",
    primaryCategorySlug: "treatments",
    stepLabel: "Lip care",
    description: "A lip gel for whenever you want to give your lips a little extra care.",
    status: "draft",
    isFeatured: true,
    packStyle: "jar",
    tint: "#e5d5c4",
    images: [],
    defaultVariant: { label: "15 g", sku: null, confirmedPricePaise: null, designPreviewPricePaise: 29900, initialOnHand: 0, lowStockThreshold: 5 },
  },
] as const;

/**
 * Guardrail preventing draft products from being inserted into the database
 * before real SKUs and confirmed commercial prices are approved.
 */
export function validateDraftProductsForSeeding(items: readonly DraftProductSeed[]): { ready: boolean; missingFields: string[] } {
  const missingFields: string[] = [];
  const seenSlugs = new Set<string>();
  const seenSkus = new Set<string>();

  for (const item of items) {
    if (seenSlugs.has(item.slug)) missingFields.push(`${item.slug}: duplicate slug`);
    seenSlugs.add(item.slug);

    if (!item.defaultVariant.sku?.trim()) {
      missingFields.push(`${item.slug}: missing confirmed SKU`);
    } else if (seenSkus.has(item.defaultVariant.sku)) {
      missingFields.push(`${item.slug}: duplicate SKU "${item.defaultVariant.sku}"`);
    } else {
      seenSkus.add(item.defaultVariant.sku);
    }

    if (item.defaultVariant.confirmedPricePaise === null || !Number.isInteger(item.defaultVariant.confirmedPricePaise) || item.defaultVariant.confirmedPricePaise <= 0) {
      missingFields.push(`${item.slug}: missing confirmed commercial price (paise)`);
    }
  }

  return { ready: missingFields.length === 0, missingFields };
}
