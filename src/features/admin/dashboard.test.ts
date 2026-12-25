import { describe, expect, it, vi } from "vitest";
import type { FazccoDb } from "@/lib/db";
import { DatabaseUnavailableError } from "@/lib/errors";
import { getAdminDashboardData } from "./dashboard";

function createMockDb(results: unknown[]) {
  let callIndex = 0;

  const makeChain = () => {
    const idx = callIndex++;
    const resolveValue = () => Promise.resolve(results[idx] ?? []);
    const chain: Record<string, unknown> = {
      from: () => chain,
      leftJoin: () => chain,
      where: () => chain,
      groupBy: () => chain,
      having: () => chain,
      orderBy: () => chain,
      limit: () => resolveValue(),
      then: (onFulfilled: (v: unknown) => unknown, onRejected?: (e: unknown) => unknown) =>
        resolveValue().then(onFulfilled, onRejected),
    };
    return chain;
  };

  return {
    select: vi.fn(() => makeChain()),
  } as unknown as FazccoDb;
}

describe("getAdminDashboardData", () => {
  it("handles empty database tables with zero metrics and empty recentOrders", async () => {
    const db = createMockDb([
      [
        {
          totalOrders: 0,
          totalRevenuePaise: 0,
          pendingOrders: 0,
          processingOrders: 0,
          shippedOrders: 0,
          deliveredOrders: 0,
          cancelledOrders: 0,
          pendingPayments: 0,
        },
      ],
      [{ activeProducts: 0, totalUnitsAvailable: 0, lowStockProducts: 0 }],
      [],
      [],
    ]);

    const data = await getAdminDashboardData(db);

    expect(data).toEqual({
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
    });
  });

  it("maps aggregated order, revenue, inventory, and recent order rows with safe display names", async () => {
    const createdAt = new Date("2026-12-23T10:00:00.000Z");
    const db = createMockDb([
      [
        {
          totalOrders: "12",
          totalRevenuePaise: "249900",
          pendingOrders: "3",
          processingOrders: "2",
          shippedOrders: "4",
          deliveredOrders: "2",
          cancelledOrders: "1",
          pendingPayments: "2",
        },
      ],
      [{ activeProducts: "8", totalUnitsAvailable: "145", lowStockProducts: "2" }],
      [{ productId: 10, maxAvail: 0 }],
      [
        {
          orderNumber: "FZC-20261223-ABC123",
          createdAt,
          userName: "Asha Nair",
          shippingName: "Asha N",
          totalPaise: 129900,
          paymentStatus: "paid",
          status: "delivered",
        },
        {
          orderNumber: "FZC-20261223-XYZ999",
          createdAt,
          userName: null,
          shippingName: "Guest Buyer",
          totalPaise: 49900,
          paymentStatus: "pending",
          status: "pending_payment",
        },
        {
          orderNumber: "FZC-20261223-NONAME",
          createdAt,
          userName: null,
          shippingName: null,
          totalPaise: 49900,
          paymentStatus: "pending",
          status: "pending_payment",
        },
      ],
    ]);

    const data = await getAdminDashboardData(db);

    expect(data.orders).toEqual({
      totalOrders: 12,
      totalRevenuePaise: 249900,
      pendingOrders: 3,
      processingOrders: 2,
      shippedOrders: 4,
      deliveredOrders: 2,
      cancelledOrders: 1,
      pendingPayments: 2,
    });
    expect(data.inventory).toEqual({
      activeProducts: 8,
      totalUnitsAvailable: 145,
      lowStockProducts: 2,
      outOfStockProducts: 1,
    });
    expect(data.recentOrders).toEqual([
      {
        orderNumber: "FZC-20261223-ABC123",
        createdAt,
        customerDisplayName: "Asha Nair",
        totalPaise: 129900,
        paymentStatus: "paid",
        status: "delivered",
      },
      {
        orderNumber: "FZC-20261223-XYZ999",
        createdAt,
        customerDisplayName: "Guest Buyer",
        totalPaise: 49900,
        paymentStatus: "pending",
        status: "pending_payment",
      },
      {
        orderNumber: "FZC-20261223-NONAME",
        createdAt,
        customerDisplayName: "Guest",
        totalPaise: 49900,
        paymentStatus: "pending",
        status: "pending_payment",
      },
    ]);
  });

  it("throws DatabaseUnavailableError when the database connection fails", async () => {
    const db = {
      select: vi.fn(() => ({
        from: () => {
          throw Object.assign(new Error("connect ECONNREFUSED"), { code: "ECONNREFUSED" });
        },
      })),
    } as unknown as FazccoDb;

    await expect(getAdminDashboardData(db)).rejects.toThrow(DatabaseUnavailableError);
  });
});
