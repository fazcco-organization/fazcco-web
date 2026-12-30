import { beforeEach, describe, expect, it, vi } from "vitest";
import { ConflictError } from "@/lib/errors";
import {
  auditLogs,
  orderAddresses,
  orderItems,
  orders,
  orderStatusHistory,
  payments,
} from "@/lib/db/schema";

const { withTransactionMock, requireAdminPermissionMock, assertSameOriginMock, enforceRateLimitMock } = vi.hoisted(
  () => ({
    withTransactionMock: vi.fn(),
    requireAdminPermissionMock: vi.fn(),
    assertSameOriginMock: vi.fn(),
    enforceRateLimitMock: vi.fn(),
  }),
);

vi.mock("@/lib/db", async () => {
  const actual = await vi.importActual<typeof import("@/lib/db")>("@/lib/db");
  return {
    ...actual,
    withTransaction: withTransactionMock,
  };
});

vi.mock("@/features/notifications/order-emails", () => ({
  notifyOrderStatusTransitionSafe: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("@/lib/auth/admin-auth", () => ({
  requireAdminPermission: (...args: unknown[]) => requireAdminPermissionMock(...args),
}));

vi.mock("@/lib/auth/csrf", () => ({
  assertSameOrigin: (...args: unknown[]) => assertSameOriginMock(...args),
}));

vi.mock("@/lib/auth/rate-limit", () => ({
  enforceRateLimit: (...args: unknown[]) => enforceRateLimitMock(...args),
}));

import { confirmAdminCodCashCollected, transitionAdminOrderStatus } from "./admin-service";
import { POST as codCollectedPost } from "@/app/api/admin/orders/[orderNumber]/cod-collected/route";

function createCodAdminDb(seed: {
  orderStatus?: string;
  paymentStatus?: string;
  provider?: "cod" | "razorpay";
  paymentRowStatus?: string;
}) {
  const now = new Date();
  const state = {
    order: {
      id: 1,
      publicId: "01ORDCOD1",
      orderNumber: "FZC-20261230-COD001",
      userId: 5,
      guestEmail: "buyer@example.com",
      guestPhone: "9876543210",
      status: seed.orderStatus ?? "delivered",
      paymentStatus: seed.paymentStatus ?? "pending",
      currency: "INR",
      subtotalPaise: 49900,
      discountPaise: 0,
      shippingPaise: 0,
      taxPaise: 0,
      totalPaise: 49900,
      couponCodeSnapshot: null,
      courierName: "Delhivery",
      trackingId: "DLV123456",
      trackingUrl: null,
      estimatedDeliveryDate: null,
      customerNotes: null,
      reservationExpiresAt: null,
      createdAt: now,
      updatedAt: now,
    },
    payment: {
      id: 10,
      publicId: "01PAYCOD1",
      orderId: 1,
      provider: seed.provider ?? "cod",
      providerOrderId: null,
      providerPaymentId: null,
      amountPaise: 49900,
      currency: "INR",
      status: seed.paymentRowStatus ?? "pending",
      capturedAt: null as Date | null,
      createdAt: now,
      updatedAt: now,
    },
    history: [] as Array<Record<string, unknown>>,
    audits: [] as Array<Record<string, unknown>>,
  };

  function makeExecutor() {
    return {
      select: () => ({
        from: (table: unknown) => {
          const buildResult = () => {
            if (table === orders) return [state.order];
            if (table === payments) {
              // For confirmAdminCodCashCollected, filter by provider === "cod" if order's payment is razorpay
              return [state.payment];
            }
            if (table === orderItems || table === orderAddresses) return [];
            return [];
          };
          const orderByResult = () =>
            Object.assign(Promise.resolve(table === payments ? buildResult() : []), {
              limit: async () => {
                if (table === payments && state.payment.provider !== "cod") {
                  return [];
                }
                return buildResult();
              },
            });
          const whereResult = () =>
            Object.assign(Promise.resolve(buildResult()), {
              orderBy: () => orderByResult(),
              limit: (n: number) => {
                const rows = buildResult().slice(0, n);
                return Object.assign(Promise.resolve(rows), {
                  for: async () => rows,
                });
              },
            });
          const chain = {
            where: () => whereResult(),
            orderBy: () => orderByResult(),
            limit: async () => buildResult(),
            leftJoin: () => chain,
            innerJoin: () => chain,
          };
          return chain;
        },
      }),
      update: (table: unknown) => ({
        set: (patch: Record<string, unknown>) => ({
          where: async () => {
            if (table === orders) {
              Object.assign(state.order, patch);
              return [{ affectedRows: 1 }];
            }
            if (table === payments) {
              Object.assign(state.payment, patch);
              return [{ affectedRows: 1 }];
            }
            return [{ affectedRows: 0 }];
          },
        }),
      }),
      insert: (table: unknown) => ({
        values: async (vals: Record<string, unknown>) => {
          if (table === orderStatusHistory) state.history.push(vals);
          if (table === auditLogs) state.audits.push(vals);
          return [{ insertId: 1 }];
        },
      }),
    };
  }

  const db = makeExecutor();
  withTransactionMock.mockImplementation(async (fn: (tx: unknown) => Promise<unknown>) => fn(db));

  return { db: db as never, state };
}

const actor = { adminId: 1, adminPublicId: "01ADM1", ip: "127.0.0.1" };

describe("COD payment collection status consistency", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    requireAdminPermissionMock.mockResolvedValue({ id: 1, publicId: "01ADM1" });
    assertSameOriginMock.mockReturnValue(undefined);
    enforceRateLimitMock.mockResolvedValue(undefined);
  });

  it("does not mark COD paid on confirmation, packing, shipping, or delivery alone", async () => {
    const fake = createCodAdminDb({ orderStatus: "confirmed", paymentStatus: "pending" });

    for (const nextStatus of ["processing", "packed", "shipped", "out_for_delivery", "delivered"] as const) {
      await transitionAdminOrderStatus("FZC-20261230-COD001", { toStatus: nextStatus }, actor, fake.db);
      expect(fake.state.order.status).toBe(nextStatus);
      expect(fake.state.order.paymentStatus).toBe("pending");
      expect(fake.state.payment.status).toBe("pending");
    }
  });

  it("marks COD paid only on explicit cash-collection confirmation and is idempotent", async () => {
    const fake = createCodAdminDb({ orderStatus: "delivered", paymentStatus: "pending" });

    const first = await confirmAdminCodCashCollected(
      "FZC-20261230-COD001",
      { note: "Cash received by Delhivery" },
      actor,
      fake.db,
    );
    expect(first.paymentStatus).toBe("paid");
    expect(fake.state.payment.status).toBe("captured");
    expect(fake.state.payment.capturedAt).toBeInstanceOf(Date);
    expect(fake.state.history).toHaveLength(1);
    expect(fake.state.audits).toHaveLength(1);

    // Duplicate call must be idempotent without creating duplicate history or audit logs
    const second = await confirmAdminCodCashCollected(
      "FZC-20261230-COD001",
      { note: "Duplicate click" },
      actor,
      fake.db,
    );
    expect(second.paymentStatus).toBe("paid");
    expect(fake.state.history).toHaveLength(1);
    expect(fake.state.audits).toHaveLength(1);
  });

  it("rejects cash collection on cancelled COD orders and non-COD Razorpay orders", async () => {
    const cancelledCod = createCodAdminDb({ orderStatus: "cancelled", paymentStatus: "pending" });
    await expect(
      confirmAdminCodCashCollected("FZC-20261230-COD001", {}, actor, cancelledCod.db),
    ).rejects.toBeInstanceOf(ConflictError);
    expect(cancelledCod.state.order.paymentStatus).toBe("pending");

    const razorpayOrder = createCodAdminDb({
      orderStatus: "delivered",
      paymentStatus: "pending",
      provider: "razorpay",
    });
    await expect(
      confirmAdminCodCashCollected("FZC-20261230-COD001", {}, actor, razorpayOrder.db),
    ).rejects.toBeInstanceOf(ConflictError);
  });

  it("enforces admin RBAC permission on POST /api/admin/orders/[orderNumber]/cod-collected", async () => {
    requireAdminPermissionMock.mockRejectedValueOnce(new ConflictError("Forbidden"));
    const res = await codCollectedPost(
      new Request("https://www.fazcco.com/api/admin/orders/FZC-20261230-COD001/cod-collected", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      }),
      { params: Promise.resolve({ orderNumber: "FZC-20261230-COD001" }) },
    );
    expect(res.status).toBe(409);
    expect(requireAdminPermissionMock).toHaveBeenCalledWith("orders:write");
  });
});
