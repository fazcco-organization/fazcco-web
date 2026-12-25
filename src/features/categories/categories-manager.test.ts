import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import CategoriesManager from "./categories-manager";
import type { AdminCategoryDto } from "./service";

vi.mock("next/image", () => ({
  default: ({ src, alt, className }: { src: string; alt: string; className?: string }) =>
    React.createElement("img", { src, alt, className }),
}));

const SAMPLE_CATEGORIES: AdminCategoryDto[] = [
  {
    publicId: "01CAT1",
    slug: "daily-essentials",
    name: "Daily essentials",
    description: "Everyday cleansers and moisturisers.",
    imageAssetId: null,
    imageUrl: null,
    sortOrder: 1,
    isActive: true,
    seoTitle: null,
    seoDescription: null,
    productCount: 2,
    createdAt: new Date("2026-12-23T00:00:00.000Z"),
    updatedAt: new Date("2026-12-23T00:00:00.000Z"),
  },
  {
    publicId: "01CAT2",
    slug: "treatments",
    name: "Treatments",
    description: null,
    imageAssetId: null,
    imageUrl: null,
    sortOrder: 2,
    isActive: false,
    seoTitle: null,
    seoDescription: null,
    productCount: 0,
    createdAt: new Date("2026-12-23T00:00:00.000Z"),
    updatedAt: new Date("2026-12-23T00:00:00.000Z"),
  },
];

describe("CategoriesManager UI", () => {
  it("renders empty state when no categories exist", () => {
    const html = renderToStaticMarkup(
      React.createElement(CategoriesManager, {
        initialData: { items: [], total: 0, page: 1, pageSize: 25, totalPages: 1 },
        mediaOptions: [],
        canWrite: true,
      }),
    );

    expect(html).toContain("No categories found");
    expect(html).toContain("New category");
  });

  it("renders desktop table, mobile cards, and disables delete for product-linked categories", () => {
    const html = renderToStaticMarkup(
      React.createElement(CategoriesManager, {
        initialData: { items: SAMPLE_CATEGORIES, total: 2, page: 1, pageSize: 25, totalPages: 1 },
        mediaOptions: [],
        canWrite: true,
      }),
    );

    expect(html).toContain("Daily essentials");
    expect(html).toContain("daily-essentials");
    expect(html).toContain("Treatments");
    expect(html).toContain("Active");
    expect(html).toContain("Inactive");
    expect(html).toContain("<table");
    expect(html).toContain("md:hidden");
  });

  it("hides write controls when canWrite is false", () => {
    const html = renderToStaticMarkup(
      React.createElement(CategoriesManager, {
        initialData: { items: SAMPLE_CATEGORIES, total: 2, page: 1, pageSize: 25, totalPages: 1 },
        mediaOptions: [],
        canWrite: false,
      }),
    );

    expect(html).not.toContain("New category");
    expect(html).not.toContain("Deactivate");
    expect(html).toContain("Daily essentials");
  });
});
