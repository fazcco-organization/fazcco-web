import { MAX_LINE_QUANTITY } from "@/config/site";
import type { BagLine } from "@/features/cart/bag-context";
import { getAuthoritativeVariantsByPublicIds, type AuthoritativeVariant } from "@/features/products/repository";

export type BuyNowSearchParams = {
  mode?: string | string[];
  variant?: string | string[];
  qty?: string | string[];
};

export type ParsedBuyNowParams =
  | { active: false }
  | { active: true; ok: true; variantId: string; quantity: number }
  | { active: true; ok: false; error: string };

export type ResolvedBuyNowResult =
  | { active: false }
  | { active: true; ok: true; item: BagLine }
  | { active: true; ok: false; error: string; productSlug?: string };

function firstParam(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export function parseBuyNowParams(searchParams: BuyNowSearchParams): ParsedBuyNowParams {
  const mode = firstParam(searchParams.mode)?.trim();
  if (mode !== "buy-now") {
    return { active: false };
  }

  const variantId = firstParam(searchParams.variant)?.trim() ?? "";
  if (!variantId || variantId.length > 64 || !/^[A-Za-z0-9_-]+$/.test(variantId)) {
    return { active: true, ok: false, error: "The selected product variant is invalid." };
  }

  const rawQty = firstParam(searchParams.qty)?.trim();
  if (!rawQty || !/^\d+$/.test(rawQty)) {
    return { active: true, ok: false, error: "Please select a valid quantity." };
  }

  const parsedQty = Number.parseInt(rawQty, 10);
  if (!Number.isInteger(parsedQty) || parsedQty < 1) {
    return { active: true, ok: false, error: "Quantity must be at least 1." };
  }

  return {
    active: true,
    ok: true,
    variantId,
    quantity: Math.min(MAX_LINE_QUANTITY, parsedQty),
  };
}

export async function resolveBuyNowItem(
  searchParams: BuyNowSearchParams,
  lookupVariants: (ids: string[]) => Promise<Map<string, AuthoritativeVariant>> = getAuthoritativeVariantsByPublicIds,
): Promise<ResolvedBuyNowResult> {
  const parsed = parseBuyNowParams(searchParams);
  if (!parsed.active) {
    return { active: false };
  }
  if (!parsed.ok) {
    return { active: true, ok: false, error: parsed.error };
  }

  try {
    const map = await lookupVariants([parsed.variantId]);
    const v = map.get(parsed.variantId);
    if (!v || !v.isActive || v.productStatus !== "active") {
      return {
        active: true,
        ok: false,
        error: "This product variant is no longer available for purchase.",
      };
    }

    if (v.availableStock <= 0) {
      return {
        active: true,
        ok: false,
        error: `"${v.productName}" (${v.label}) is currently out of stock.`,
        productSlug: v.productSlug,
      };
    }

    if (parsed.quantity > v.availableStock) {
      return {
        active: true,
        ok: false,
        error: `Only ${v.availableStock} left in stock for "${v.productName}" (${v.label}).`,
        productSlug: v.productSlug,
      };
    }

    return {
      active: true,
      ok: true,
      item: {
        variantId: v.publicId,
        productSlug: v.productSlug,
        name: v.productName,
        variantLabel: v.label,
        displayPricePaise: v.effectivePricePaise,
        packStyle: v.packStyle,
        tint: v.tint,
        imageUrl: v.imageUrl ?? undefined,
        quantity: parsed.quantity,
      },
    };
  } catch {
    return {
      active: true,
      ok: false,
      error: "We could not load this product right now. Please try again.",
    };
  }
}
