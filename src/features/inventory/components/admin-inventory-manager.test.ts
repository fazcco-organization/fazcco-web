import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import AdminInventoryManager from "./admin-inventory-manager";
import type { AdminInventoryListResult } from "../admin-service";

const EMPTY_DATA: AdminInventoryListResult = {
  overview: {
    trackedVariants: 0,
    totalOnHand: 0,
    totalReserved: 0,
    totalAvailable: 0,
    lowStockVariants: 0,
    outOfStockVariants: 0,
  },
  items: [],
  total: 0,
  page: 1,
  pageSize: 25,
  totalPages: 1,
};

const POPULATED_DATA: AdminInventoryListResult = {
  overview: {
    trackedVariants: 2,
    totalOnHand: 23,
    totalReserved: 3,
    totalAvailable: 20,
    lowStockVariants: 1,
    outOfStockVariants: 0,
  },
  items: [
    {
      variantPublicId: "01VAR1",
      productPublicId: "01PROD1",
      productName: "Rice Water Toner",
      productStatus: "active",
      variantLabel: "100 ml",
      sku: "RWT-100",
      isVariantActive: true,
      onHand: 5,
      reserved: 2,
      available: 3,
      lowStockThreshold: 5,
      stockStatus: "low_stock",
      updatedAt: new Date("2026-12-25T00:00:00.000Z"),
    },
  ],
  total: 1,
  page: 1,
  pageSize: 25,
  totalPages: 1,
};

describe("AdminInventoryManager UI", () => {
  it("renders empty state and zero overview KPIs", () => {
    const html = renderToStaticMarkup(
      React.createElement(AdminInventoryManager, { initialData: EMPTY_DATA, canWrite: true }),
    );
    expect(html).toContain("No inventory records found");
    expect(html).toContain("Tracked variants");
  });

  it("renders on-hand, reserved, available, desktop table, and mobile cards", () => {
    const html = renderToStaticMarkup(
      React.createElement(AdminInventoryManager, { initialData: POPULATED_DATA, canWrite: true }),
    );
    expect(html).toContain("Rice Water Toner");
    expect(html).toContain("RWT-100");
    expect(html).toContain("Low stock");
    expect(html).toContain("<table");
    expect(html).toContain("md:hidden");
    expect(html).toContain(">Adjust<");
    expect(html).toContain(">Threshold<");
  });

  it("hides Adjust and Threshold controls when canWrite is false while keeping History", () => {
    const html = renderToStaticMarkup(
      React.createElement(AdminInventoryManager, { initialData: POPULATED_DATA, canWrite: false }),
    );
    expect(html).toContain(">History</button>");
    expect(html).not.toContain(">Adjust</button>");
    expect(html).not.toContain(">Threshold</button>");
  });
});
