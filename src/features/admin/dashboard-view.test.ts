import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { DEFAULT_ROLE_PERMISSIONS } from "@/lib/auth/permissions";
import AdminDashboardView from "./dashboard-view";

vi.mock("next/link", () => ({
  default: ({ href, children, className }: { href: string; children: React.ReactNode; className?: string }) =>
    React.createElement("a", { href, className }, children),
}));

describe("AdminDashboardView", () => {
  const superAdmin = {
    name: "Super Owner",
    roleSlug: "super_admin",
    permissions: DEFAULT_ROLE_PERMISSIONS.super_admin!,
  };

  it("renders genuine zero values, empty states, and no misleading Add product CTA when database is empty", () => {
    const html = renderToStaticMarkup(
      React.createElement(AdminDashboardView, {
        admin: superAdmin,
        data: {
          orders: {
            totalOrders: 0,
            totalRevenuePaise: 0,
            pendingOrders: 0,
            processingOrders: 0,
            shippedOrders: 0,
            deliveredOrders: 0,
            cancelledOrders: 0,
            pendingPayments: 0,
          },
          inventory: {
            activeProducts: 0,
            totalUnitsAvailable: 0,
            lowStockProducts: 0,
            outOfStockProducts: 0,
          },
          recentOrders: [],
        },
      }),
    );

    expect(html).toContain("₹0");
    expect(html).toContain("No orders yet");
    expect(html).toContain("No active products in the catalogue yet.");
    expect(html).not.toContain("Add product");
    expect(html).toContain("View orders");
    expect(html).toContain("Manage categories");
    expect(html).toContain("Manage inventory");
  });

  it("renders INR revenue, desktop table, and mobile cards for recent orders", () => {
    const html = renderToStaticMarkup(
      React.createElement(AdminDashboardView, {
        admin: superAdmin,
        data: {
          orders: {
            totalOrders: 2,
            totalRevenuePaise: 129900,
            pendingOrders: 1,
            processingOrders: 0,
            shippedOrders: 0,
            deliveredOrders: 1,
            cancelledOrders: 0,
            pendingPayments: 1,
          },
          inventory: {
            activeProducts: 4,
            totalUnitsAvailable: 35,
            lowStockProducts: 1,
            outOfStockProducts: 0,
          },
          recentOrders: [
            {
              orderNumber: "FZC-20261223-TEST01",
              createdAt: new Date("2026-12-23T09:00:00.000Z"),
              customerDisplayName: "Asha Nair",
              totalPaise: 129900,
              paymentStatus: "paid",
              status: "delivered",
            },
          ],
        },
      }),
    );

    expect(html).toContain("₹1,299");
    expect(html).toContain("FZC-20261223-TEST01");
    expect(html).toContain("Asha Nair");
    expect(html).toContain("<table");
    expect(html).toContain("md:hidden");
  });
});
