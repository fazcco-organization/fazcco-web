import { describe, expect, it } from "vitest";
import { defaultVariant, effectivePrice, type Product } from "./types";

const sampleProduct: Product = {
  id: "p1",
  slug: "face-wash",
  name: "Face Wash",
  categorySlug: "daily-essentials",
  categoryName: "Daily essentials",
  step: "Cleanse",
  description: "Gentle daily face wash.",
  packStyle: "pump",
  tint: "#ddd5c3",
  images: [],
  variants: [
    { id: "v1", sku: "FW-100", label: "100 ml", pricePaise: 44900, inStock: true },
    { id: "v2", sku: "FW-200", label: "200 ml", pricePaise: 79900, salePricePaise: 69900, inStock: true },
  ],
};

describe("product variant helpers", () => {
  it("returns the first variant as default and throws when empty", () => {
    expect(defaultVariant(sampleProduct).id).toBe("v1");
    expect(() => defaultVariant({ ...sampleProduct, variants: [] })).toThrow();
  });

  it("uses salePricePaise when present, else pricePaise", () => {
    expect(effectivePrice(sampleProduct.variants[0]!)).toBe(44900);
    expect(effectivePrice(sampleProduct.variants[1]!)).toBe(69900);
  });
});
