import { describe, expect, it } from "vitest";
import { MAX_LINE_QUANTITY } from "@/config/site";
import type { AuthoritativeVariant } from "@/features/products/repository";
import { parseBuyNowParams, resolveBuyNowItem } from "./buy-now";

function makeVariant(overrides: Partial<AuthoritativeVariant> = {}): AuthoritativeVariant {
  return {
    id: 10,
    publicId: "01ARZ3NDEKTSV4RRFFQ69G5FAV",
    productId: 1,
    productPublicId: "01ARZ3NDEKTSV4RRFFQ69G5FA0",
    productSlug: "saffron-glow-serum",
    productName: "Saffron Glow Serum",
    productStatus: "active",
    packStyle: "dropper",
    tint: "#f5efe6",
    sku: "FZC-SRM-30",
    label: "30 ml",
    pricePaise: 129900,
    salePricePaise: 99900,
    effectivePricePaise: 99900,
    isActive: true,
    onHand: 15,
    reserved: 3,
    availableStock: 12,
    imageUrl: "https://cdn.example.com/serum.webp",
    ...overrides,
  };
}

describe("parseBuyNowParams", () => {
  it("returns active: false when mode is not buy-now", () => {
    expect(parseBuyNowParams({})).toEqual({ active: false });
    expect(parseBuyNowParams({ mode: "bag", variant: "01ARZ3NDEKTSV4RRFFQ69G5FAV", qty: "1" })).toEqual({ active: false });
  });

  it("rejects missing or invalid variant IDs and invalid quantities", () => {
    expect(parseBuyNowParams({ mode: "buy-now", variant: "", qty: "1" })).toEqual({
      active: true,
      ok: false,
      error: "The selected product variant is invalid.",
    });
    expect(parseBuyNowParams({ mode: "buy-now", variant: "bad$id!", qty: "1" })).toEqual({
      active: true,
      ok: false,
      error: "The selected product variant is invalid.",
    });
    expect(parseBuyNowParams({ mode: "buy-now", variant: "01ARZ3NDEKTSV4RRFFQ69G5FAV", qty: "0" })).toEqual({
      active: true,
      ok: false,
      error: "Quantity must be at least 1.",
    });
    expect(parseBuyNowParams({ mode: "buy-now", variant: "01ARZ3NDEKTSV4RRFFQ69G5FAV", qty: "abc" })).toEqual({
      active: true,
      ok: false,
      error: "Please select a valid quantity.",
    });
  });

  it("clamps quantity to MAX_LINE_QUANTITY", () => {
    expect(parseBuyNowParams({ mode: "buy-now", variant: "01ARZ3NDEKTSV4RRFFQ69G5FAV", qty: "999" })).toEqual({
      active: true,
      ok: true,
      variantId: "01ARZ3NDEKTSV4RRFFQ69G5FAV",
      quantity: MAX_LINE_QUANTITY,
    });
  });
});

describe("resolveBuyNowItem", () => {
  it("resolves an active in-stock variant using server-authoritative pricing", async () => {
    const v = makeVariant();
    const res = await resolveBuyNowItem(
      { mode: "buy-now", variant: v.publicId, qty: "2" },
      async () => new Map([[v.publicId, v]]),
    );

    expect(res).toEqual({
      active: true,
      ok: true,
      item: {
        variantId: v.publicId,
        productSlug: "saffron-glow-serum",
        name: "Saffron Glow Serum",
        variantLabel: "30 ml",
        displayPricePaise: 99900,
        packStyle: "dropper",
        tint: "#f5efe6",
        imageUrl: "https://cdn.example.com/serum.webp",
        quantity: 2,
      },
    });
  });

  it("rejects missing, inactive, out-of-stock, or over-stock variants", async () => {
    const missing = await resolveBuyNowItem(
      { mode: "buy-now", variant: "01ARZ3NDEKTSV4RRFFQ69G5FAV", qty: "1" },
      async () => new Map(),
    );
    expect(missing).toEqual({
      active: true,
      ok: false,
      error: "This product variant is no longer available for purchase.",
    });

    const inactive = makeVariant({ isActive: false });
    const inactiveRes = await resolveBuyNowItem(
      { mode: "buy-now", variant: inactive.publicId, qty: "1" },
      async () => new Map([[inactive.publicId, inactive]]),
    );
    expect(inactiveRes.active && !inactiveRes.ok).toBe(true);

    const oos = makeVariant({ availableStock: 0 });
    const oosRes = await resolveBuyNowItem(
      { mode: "buy-now", variant: oos.publicId, qty: "1" },
      async () => new Map([[oos.publicId, oos]]),
    );
    expect(oosRes).toEqual({
      active: true,
      ok: false,
      error: '"Saffron Glow Serum" (30 ml) is currently out of stock.',
      productSlug: "saffron-glow-serum",
    });

    const lowStock = makeVariant({ availableStock: 2 });
    const lowRes = await resolveBuyNowItem(
      { mode: "buy-now", variant: lowStock.publicId, qty: "5" },
      async () => new Map([[lowStock.publicId, lowStock]]),
    );
    expect(lowRes).toEqual({
      active: true,
      ok: false,
      error: 'Only 2 left in stock for "Saffron Glow Serum" (30 ml).',
      productSlug: "saffron-glow-serum",
    });
  });
});
