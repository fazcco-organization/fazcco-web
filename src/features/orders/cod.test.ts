import { beforeEach, describe, expect, it, vi } from "vitest";
import { ConflictError } from "@/lib/errors";
import {
  inventory,
  inventoryMovements,
  inventoryReservations,
  orderAddresses,
  orderItems,
  orders,
  orderStatusHistory,
  payments,
} from "@/lib/db/schema";

const {
  computeCheckoutQuoteMock,
  clearCartInTxMock,
  reserveInventoryForOrderMock,
  commitOrderReservationsInTxMock,
  releaseExpiredReservationsMock,
  claimCouponUsageInTxMock,
  withTransactionMock,
} = vi.hoisted(() => ({
  computeCheckoutQuoteMock: vi.fn(),
  clearCartInTxMock: vi.fn(),
  reserveInventoryForOrderMock: vi.fn(),
  commitOrderReservationsInTxMock: vi.fn(),
  releaseExpiredReservationsMock: vi.fn(),
  claimCouponUsageInTxMock: vi.fn(),
  withTransactionMock: vi.fn(),
}));

vi.mock("@/features/cart/service", () => ({
  computeCheckoutQuote: computeCheckoutQuoteMock,
  clearCartInTx: clearCartInTxMock,
}));

vi.mock("@/features/inventory/service", async () => {
  const actual = await vi.importActual<typeof import("@/features/inventory/service")>("@/features/inventory/service");
  return {
    ...actual,
    reserveInventoryForOrder: reserveInventoryForOrderMock,
    commitOrderReservationsInTx: commitOrderReservationsInTxMock,
    releaseExpiredReservations: releaseExpiredReservationsMock,
  };
});

vi.mock("@/features/coupons/service", () => ({
  claimCouponUsageInTx: claimCouponUsageInTxMock,
  releaseCouponUsageInTx: vi.fn(),
}));

vi.mock("@/lib/db", async () => {
  const actual = await vi.importActual<typeof import("@/lib/db")>("@/lib/db");
  return {
    ...actual,
    withTransaction: withTransactionMock,
  };
});

import { createPendingOrder } from "./service";
import { restockCommittedOrderReservationsInTx } from "@/features/inventory/service";
import { getCheckoutOrderOutcome } from "@/features/payments/service";
import { sha256Hex } from "@/lib/auth/tokens";

const validAddress = {
  fullName: "Asha Nair",
  phone: "9876543210",
  email: "asha@example.com",
  line1: "12 MG Road",
  city: "Kochi",
  district: "Ernakulam",
  stateCode: "KL",
  pincode: "682011",
};

const sampleQuote = {
  items: [
    {
      variantId: "01ARZ3NDEKTSV4RRFFQ69G5FAV",
      internalVariantId: 10,
      productId: 1,
      productSlug: "saffron-glow-serum",
      name: "Saffron Glow Serum",
      variantLabel: "30 ml",
      sku: "FZC-SRM-30",
      unitPricePaise: 99900,
      quantity: 2,
      lineTotalPaise: 199800,
    },
  ],
  shipping: { stateCode: "KL", stateName: "Kerala", chargePaise: 0 },
  coupon: null,
  totals: {
    subtotalPaise: 199800,
    discountPaise: 0,
    shippingPaise: 0,
    taxPaise: 0,
    totalPaise: 199800,
    taxConfig: { mode: "inclusive", rateBps: 0 },
  },
};

function makeOrderCreationMockDb() {
  const insertedOrders: Record<string, unknown>[] = [];
  const insertedPayments: Record<string, unknown>[] = [];
  const insertedHistory: Record<string, unknown>[] = [];
  let createdOrderRow: Record<string, unknown> | null = null;

  const tx = {
    insert: vi.fn((table: unknown) => ({
      values: vi.fn((vals: Record<string, unknown>) => {
        if (table === orders) {
          insertedOrders.push(vals);
          createdOrderRow = {
            id: 77,
            ...vals,
            createdAt: new Date(),
            updatedAt: new Date(),
          };
          return { $returningId: async () => [{ id: 77 }] };
        }
        if (table === payments) insertedPayments.push(vals);
        if (table === orderStatusHistory) insertedHistory.push(vals);
        if (table === orderItems || table === orderAddresses) return Promise.resolve();
        return Promise.resolve();
      }),
    })),
  };

  withTransactionMock.mockImplementation(async (fn: (t: unknown) => Promise<unknown>) => fn(tx));

  const db = {
    select: vi.fn(() => ({
      from: vi.fn((table: unknown) => ({
        where: vi.fn(() => {
          if (table === orders) {
            return {
              limit: vi.fn(async () => (createdOrderRow ? [createdOrderRow] : [])),
            };
          }
          if (table === orderItems) return Promise.resolve([]);
          if (table === orderAddresses) {
            return { limit: vi.fn(async () => []) };
          }
          if (table === orderStatusHistory) return Promise.resolve(insertedHistory);
          return Promise.resolve([]);
        }),
      })),
    })),
  };

  return { db, insertedOrders, insertedPayments, insertedHistory };
}

describe("COD order creation, idempotency, outcome, and restock safety", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    computeCheckoutQuoteMock.mockResolvedValue(sampleQuote);
    reserveInventoryForOrderMock.mockResolvedValue(undefined);
    commitOrderReservationsInTxMock.mockResolvedValue(1);
    clearCartInTxMock.mockResolvedValue(undefined);
  });

  it("creates a confirmed COD order with pending payment, commits stock immediately, and records COD payment row", async () => {
    const { db, insertedOrders, insertedPayments, insertedHistory } = makeOrderCreationMockDb();

    const result = await createPendingOrder(
      {
        items: [{ variantId: "01ARZ3NDEKTSV4RRFFQ69G5FAV", quantity: 2 }],
        shippingAddress: validAddress,
        paymentMethod: "cod",
        idempotencyKey: "key-12345678",
        userId: null,
        cartOwner: undefined,
      },
      db as never,
    );

    expect(result.order.status).toBe("confirmed");
    expect(result.order.paymentStatus).toBe("pending");
    expect(result.order.reservationExpiresAt).toBeNull();
    expect(insertedOrders[0]).toMatchObject({
      status: "confirmed",
      paymentStatus: "pending",
      reservationExpiresAt: null,
      totalPaise: 199800,
    });
    expect(insertedPayments[0]).toMatchObject({
      orderId: 77,
      provider: "cod",
      status: "pending",
      amountPaise: 199800,
      currency: "INR",
    });
    expect(insertedHistory[0]).toMatchObject({
      fromStatus: null,
      toStatus: "confirmed",
      note: "COD order confirmed; payment due on delivery",
    });
    expect(commitOrderReservationsInTxMock).toHaveBeenCalledTimes(1);
    expect(clearCartInTxMock).not.toHaveBeenCalled();
  });

  it("scopes idempotency keys separately for COD and Razorpay", async () => {
    const codMock = makeOrderCreationMockDb();
    await createPendingOrder(
      {
        items: [{ variantId: "01ARZ3NDEKTSV4RRFFQ69G5FAV", quantity: 1 }],
        shippingAddress: validAddress,
        paymentMethod: "cod",
        idempotencyKey: "shared-key-123",
        userId: 5,
      },
      codMock.db as never,
    );

    const rzpMock = makeOrderCreationMockDb();
    await createPendingOrder(
      {
        items: [{ variantId: "01ARZ3NDEKTSV4RRFFQ69G5FAV", quantity: 1 }],
        shippingAddress: validAddress,
        paymentMethod: "razorpay",
        idempotencyKey: "shared-key-123",
        userId: 5,
      },
      rzpMock.db as never,
    );

    expect(codMock.insertedOrders[0]?.idempotencyKey).toBe("u:5:cod:shared-key-123");
    expect(rzpMock.insertedOrders[0]?.idempotencyKey).toBe("u:5:razorpay:shared-key-123");
  });

  it("propagates transaction failure without returning a partial order", async () => {
    const { db } = makeOrderCreationMockDb();
    commitOrderReservationsInTxMock.mockRejectedValueOnce(new ConflictError("Stock commit failed"));

    await expect(
      createPendingOrder(
        {
          items: [{ variantId: "01ARZ3NDEKTSV4RRFFQ69G5FAV", quantity: 2 }],
          shippingAddress: validAddress,
          paymentMethod: "cod",
        },
        db as never,
      ),
    ).rejects.toThrow("Stock commit failed");
  });

  it("returns paymentMethod: 'cod' in getCheckoutOrderOutcome for confirmed COD orders", async () => {
    const token = "guest-tracking-secret-123456";
    const orderRow = {
      id: 88,
      orderNumber: "FZC-20261228-COD001",
      userId: null,
      trackingTokenHash: sha256Hex(token),
      status: "confirmed",
      paymentStatus: "pending",
      totalPaise: 199800,
      currency: "INR",
    };

    const db = {
      select: vi.fn(() => ({
        from: vi.fn((table: unknown) => {
          if (table === orders) {
            return {
              where: vi.fn(() => ({ limit: vi.fn(async () => [orderRow]) })),
            };
          }
          if (table === payments) {
            return {
              where: vi.fn(() => ({
                orderBy: vi.fn(() => ({ limit: vi.fn(async () => [{ provider: "cod" }]) })),
              })),
            };
          }
          return { where: vi.fn(async () => []) };
        }),
      })),
    };

    const outcome = await getCheckoutOrderOutcome(
      { orderNumber: "FZC-20261228-COD001", trackingToken: token, userId: null },
      db as never,
    );

    expect(outcome).toEqual({
      orderNumber: "FZC-20261228-COD001",
      status: "confirmed",
      paymentStatus: "pending",
      paymentMethod: "cod",
      totalPaise: 199800,
      currency: "INR",
    });
  });

  it("restocks committed COD reservations idempotently without double-restocking", async () => {
    let reservationStatus = "committed";
    let onHandUpdates = 0;
    const movements: unknown[] = [];

    const tx = {
      select: vi.fn(() => ({
        from: vi.fn(() => ({
          where: vi.fn(async () =>
            reservationStatus === "committed"
              ? [{ id: 1, variantId: 10, orderId: 77, quantity: 2, status: "committed" }]
              : [],
          ),
        })),
      })),
      update: vi.fn((table: unknown) => ({
        set: vi.fn(() => ({
          where: vi.fn(async () => {
            if (table === inventoryReservations) {
              if (reservationStatus === "committed") {
                reservationStatus = "released";
                return [{ affectedRows: 1 }];
              }
              return [{ affectedRows: 0 }];
            }
            if (table === inventory) {
              onHandUpdates++;
              return [{ affectedRows: 1 }];
            }
            return [{ affectedRows: 0 }];
          }),
        })),
      })),
      insert: vi.fn((table: unknown) => ({
        values: vi.fn(async (vals: unknown) => {
          if (table === inventoryMovements) movements.push(vals);
          return [{ insertId: 1 }];
        }),
      })),
    };

    const first = await restockCommittedOrderReservationsInTx(tx as never, 77, "COD cancelled", 1);
    const second = await restockCommittedOrderReservationsInTx(tx as never, 77, "COD cancelled", 1);

    expect(first).toBe(1);
    expect(second).toBe(0);
    expect(onHandUpdates).toBe(1);
    expect(movements).toHaveLength(1);
    expect(movements[0]).toMatchObject({
      variantId: 10,
      delta: 2,
      reason: "order_cancelled_restock",
    });
  });
});
