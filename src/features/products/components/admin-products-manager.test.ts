import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import AdminProductsManager from "./admin-products-manager";
import type { AdminProductListItem } from "../admin-service";

vi.mock("next/image", () => ({
  default: ({ src, alt, className }: { src: string; alt: string; className?: string }) =>
    React.createElement("img", { src, alt, className }),
}));

vi.mock("next/link", () => ({
  default: ({ href, children, className }: { href: string; children: React.ReactNode; className?: string }) =>
    React.createElement("a", { href, className }, children),
}));

const SAMPLE_PRODUCTS: AdminProductListItem[] = [
  {
    publicId: "01PROD1",
    slug: "rice-water-toner",
    name: "Rice Water Toner",
    stepLabel: "Tone",
    status: "active",
    isFeatured: true,
    packStyle: "pump",
    tint: "#e5d6bb",
    primaryCategoryName: "Daily essentials",
    variantCount: 2,
    activeVariantCount: 2,
    minEffectivePricePaise: 49900,
    maxEffectivePricePaise: 79900,
    totalAvailableStock: 0,
    imageUrl: null,
    updatedAt: new Date("2026-12-25T00:00:00.000Z"),
  },
];

describe("AdminProductsManager UI", () => {
  it("renders empty state when no products exist", () => {
    const html = renderToStaticMarkup(
      React.createElement(AdminProductsManager, {
        initialData: { items: [], total: 0, page: 1, pageSize: 25, totalPages: 1 },
        categoryOptions: [{ publicId: "01CAT1", name: "Daily essentials" }],
        canWrite: true,
      }),
    );

    expect(html).toContain("No products found");
    expect(html).toContain("New product");
  });

  it("renders INR price range, variant summary, desktop table, and mobile cards", () => {
    const html = renderToStaticMarkup(
      React.createElement(AdminProductsManager, {
        initialData: { items: SAMPLE_PRODUCTS, total: 1, page: 1, pageSize: 25, totalPages: 1 },
        categoryOptions: [{ publicId: "01CAT1", name: "Daily essentials" }],
        canWrite: true,
      }),
    );

    expect(html).toContain("Rice Water Toner");
    expect(html).toContain("₹499 – ₹799");
    expect(html).toContain("2 / 2 active");
    expect(html).toContain("<table");
    expect(html).toContain("md:hidden");
  });

  it("hides write actions when canWrite is false", () => {
    const html = renderToStaticMarkup(
      React.createElement(AdminProductsManager, {
        initialData: { items: SAMPLE_PRODUCTS, total: 1, page: 1, pageSize: 25, totalPages: 1 },
        categoryOptions: [],
        canWrite: false,
      }),
    );

    expect(html).not.toContain("New product");
    expect(html).not.toContain(">Archive<");
    expect(html).toContain("View");
  });
});
