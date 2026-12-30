import { beforeEach, describe, expect, it, vi } from "vitest";
import { ConflictError } from "@/lib/errors";
import {
  coupons,
  couponUsage,
  inventory,
  inventoryMovements,
  inventoryReservations,
  orders,
  orderStatusHistory,
  paymentRefunds,
  payments,
} from "@/lib/db/schema";

const mockCreateRazorpayRefund = vi.fn();
const mockFetchRazorpayRefund = vi.fn();
const mockNotifyOrderStatusTransitionSafe = vi.fn();

vi.mock("@/lib/razorpay", async () => {
  const actual = await vi.importActual<typeof import("@/lib/razorpay")>("@/lib/razorpay");
  return {
    ...actual,
    createRazorpayRefund: (...args: unknown[]) => mockCreateRazorpayRefund(...args),
    fetchRazorpayRefund: (...args: unknown[]) => mockFetchRazorpayRefund(...args),
  };
});

vi.mock("@/features/notifications/order-emails", () => ({
  notifyOrderStatusTransitionSafe: (...args: unknown[]) => mockNotifyOrderStatusTransitionSafe(...args),
}));

import { initiateAdminOrderRefund, transitionAdminOrderStatus } from "./admin-service";
import { applyVerifiedRefundOutcome } from "@/features/payments/service";

const ADMIN_ACTOR = { adminId: 1, adminPublicId: "ADM1", ip: "127.0.0.1" };

type SimState = {
  order: {
    id: number;
    publicId: string;
    orderNumber: string;
    status: "pending_payment" | "payment_review" | "confirmed" | "processing" | "packed" | "shipped" | "out_for_delivery" | "delivered" | "cancelled" | "refunded";
    paymentStatus: "pending" | "authorized" | "paid" | "failed" | "refunded";
    totalPaise: number;
    currency: string;
    courierName: string | null;
    trackingId: string | null;
    couponId: number | null;
    updatedAt: Date;
  };
  payment: {
    id: number;
    publicId: string;
    orderId: number;
    provider: "razorpay" | "cod";
    providerPaymentId: string | null;
    amountPaise: number;
    currency: string;
    status: "created" | "pending" | "authorized" | "captured" | "failed" | "refunded";
  };
  reservation: {
    id: number;
    orderId: number;
    variantId: number;
    quantity: number;
    status: "active" | "committed" | "released" | "expired";
    releasedAt: Date | null;
  };
  inventoryOnHand: number;
  couponUsedCount: number;
  couponUsageExists: boolean;
  refundRow: {
    id: number;
    publicId: string;
    orderId: number;
    paymentId: number;
    provider: string;
    providerRefundId: string | null;
    idempotencyKey: string;
    amountPaise: number;
    currency: string;
    reason: string;
    status: "pending" | "uncertain" | "processed" | "failed";
    failureReason: string | null;
    lockedAt: Date | null;
    lastReconciledAt: Date | null;
    createdAt: Date;
  } | null;
  movements: { delta: number; reason: string }[];
  history: { fromStatus: string | null; toStatus: string }[];
};

function createStatefulMockDb(initial: Partial<SimState> = {}) {
  const state: SimState = {
    order: {
      id: 10,
      publicId: "ORD10",
      orderNumber: "FZC-20261230-000010",
      status: "confirmed",
      paymentStatus: "paid",
      totalPaise: 59900,
      currency: "INR",
      courierName: null,
      trackingId: null,
      couponId: 5,
      updatedAt: new Date("2026-12-30T10:00:00.000Z"),
      ...initial.order,
    },
    payment: {
      id: 20,
      publicId: "PAY20",
      orderId: 10,
      provider: "razorpay",
      providerPaymentId: "pay_rzp_123",
      amountPaise: 59900,
      currency: "INR",
      status: "captured",
      ...initial.payment,
    },
    reservation: {
      id: 30,
      orderId: 10,
      variantId: 7,
      quantity: 2,
      status: "committed",
      releasedAt: null,
      ...initial.reservation,
    },
    inventoryOnHand: initial.inventoryOnHand ?? 10,
    couponUsedCount: initial.couponUsedCount ?? 1,
    couponUsageExists: initial.couponUsageExists ?? true,
    refundRow: initial.refundRow ?? null,
    movements: [],
    history: [],
  };

  const makeChain = (table: unknown, projection?: Record<string, unknown>): Record<string, unknown> => ({
    leftJoin: () => makeChain(table, projection),
    where: () => {
      if (table === orders) {
        const ordRow = {
          ...state.order,
          customerId: null,
          customerName: null,
          customerEmail: null,
          customerPhone: null,
        };
        return {
          limit: () => {
            const p = Promise.resolve([ordRow]);
            return Object.assign(p, {
              for: async () => [ordRow],
            });
          },
        };
      }
      if (table === payments) {
        const rows = [state.payment].filter((p) => {
          if (projection && "id" in projection && Object.keys(projection).length === 1) {
            return p.provider === "cod";
          }
          return true;
        });
        return {
          orderBy: async () => rows.map((r) => ({ ...r })),
          limit: () => {
            const p = Promise.resolve(rows.map((r) => ({ ...r })));
            return Object.assign(p, {
              for: async () => rows.map((r) => ({ ...r })),
            });
          },
        };
      }
      if (table === inventoryReservations) {
        // Only return matching reservation if it's still committed (simulates WHERE status = 'committed')
        const matching = state.reservation.status === "committed" ? [{ ...state.reservation }] : [];
        return Object.assign(Promise.resolve(matching), {
          orderBy: async () => matching,
        });
      }
      if (table === couponUsage) {
        return {
          limit: async () =>
            state.couponUsageExists
              ? [{ id: 99, couponId: state.order.couponId ?? 5 }]
              : [],
        };
      }
      if (table === paymentRefunds) {
        const rows = state.refundRow ? [{ ...state.refundRow }] : [];
        return {
          orderBy: () => {
            const p = Promise.resolve(rows);
            return Object.assign(p, {
              for: async () => rows,
            });
          },
          limit: async () => rows,
        };
      }
      return Object.assign(Promise.resolve([]), {
        orderBy: async () => [],
        limit: async () => [],
      });
    },
  });

  const tx = {
    select: (projection?: Record<string, unknown>) => ({
      from: (table: unknown) => makeChain(table, projection),
    }),
    update: (table: unknown) => ({
      set: (values: Record<string, unknown>) => ({
        where: async () => {
          if (table === inventoryReservations) {
            if (state.reservation.status !== "committed") return [{ affectedRows: 0 }];
            state.reservation.status = (values.status as SimState["reservation"]["status"]) ?? "released";
            return [{ affectedRows: 1 }];
          }
          if (table === inventory) {
            state.inventoryOnHand += state.reservation.quantity;
            return [{ affectedRows: 1 }];
          }
          if (table === coupons) {
            state.couponUsedCount = Math.max(0, state.couponUsedCount - 1);
            return [{ affectedRows: 1 }];
          }
          if (table === orders) {
            if (values.status) state.order.status = values.status as SimState["order"]["status"];
            if (values.paymentStatus) {
              state.order.paymentStatus = values.paymentStatus as SimState["order"]["paymentStatus"];
            }
            return [{ affectedRows: 1 }];
          }
          if (table === payments) {
            if (values.status) state.payment.status = values.status as SimState["payment"]["status"];
            return [{ affectedRows: 1 }];
          }
          if (table === paymentRefunds && state.refundRow) {
            Object.assign(state.refundRow, values);
            return [{ affectedRows: 1 }];
          }
          return [{ affectedRows: 1 }];
        },
      }),
    }),
    delete: (table: unknown) => ({
      where: async () => {
        if (table === couponUsage) {
          if (!state.couponUsageExists) return [{ affectedRows: 0 }];
          state.couponUsageExists = false;
          return [{ affectedRows: 1 }];
        }
        return [{ affectedRows: 0 }];
      },
    }),
    insert: (table: unknown) => ({
      values: (vals: Record<string, unknown>) => {
        if (table === inventoryMovements) {
          state.movements.push({
            delta: Number(vals.delta ?? 0),
            reason: String(vals.reason ?? ""),
          });
        }
        if (table === orderStatusHistory) {
          state.history.push({
            fromStatus: (vals.fromStatus as string | null) ?? null,
            toStatus: String(vals.toStatus ?? ""),
          });
        }
        if (table === paymentRefunds) {
          state.refundRow = {
            id: 500,
            publicId: String(vals.publicId ?? "REF500"),
            orderId: state.order.id,
            paymentId: state.payment.id,
            provider: "razorpay",
            providerRefundId: null,
            idempotencyKey: String(vals.idempotencyKey ?? "idem"),
            amountPaise: Number(vals.amountPaise ?? state.order.totalPaise),
            currency: "INR",
            reason: String(vals.reason ?? "Reason"),
            status: (vals.status as "pending" | "uncertain" | "processed" | "failed") ?? "pending",
            failureReason: null,
            lockedAt: (vals.lockedAt as Date) ?? null,
            lastReconciledAt: null,
            createdAt: new Date(),
          };
          return { $returningId: async () => [{ id: 500 }] };
        }
        return Promise.resolve({});
      },
    }),
  };

  const db = {
    ...tx,
    transaction: async (cb: (t: typeof tx) => Promise<unknown>) => cb(tx),
  };

  return { state, db };
}

describe("Payment, cancellation, and refund integrity", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockNotifyOrderStatusTransitionSafe.mockResolvedValue(undefined);
  });

  it.each(["confirmed", "processing", "packed"] as const)(
    "restocks committed inventory and releases coupon once on paid %s cancellation",
    async (startStatus) => {
      const { state, db } = createStatefulMockDb({
        order: { status: startStatus, paymentStatus: "paid" } as SimState["order"],
      });

      await transitionAdminOrderStatus(
        state.order.orderNumber,
        { toStatus: "cancelled", note: "Customer requested cancel" },
        ADMIN_ACTOR,
        db as never,
      );

      expect(state.order.status).toBe("cancelled");
      expect(state.reservation.status).toBe("released");
      expect(state.inventoryOnHand).toBe(12);
      expect(state.couponUsageExists).toBe(false);
      expect(state.couponUsedCount).toBe(0);
      expect(state.movements).toEqual([{ delta: 2, reason: "order_cancelled_restock" }]);

      // Repeated cancellation request must be rejected and never double-restock
      await expect(
        transitionAdminOrderStatus(
          state.order.orderNumber,
          { toStatus: "cancelled", note: "Duplicate" },
          ADMIN_ACTOR,
          db as never,
        ),
      ).rejects.toThrow(ConflictError);

      expect(state.inventoryOnHand).toBe(12);
      expect(state.couponUsedCount).toBe(0);
    },
  );

  it("restores stock and coupon once on pre-shipment refund and ignores repeated webhooks", async () => {
    const { state, db } = createStatefulMockDb({
      order: { status: "processing", paymentStatus: "paid" } as SimState["order"],
      refundRow: {
        id: 500,
        publicId: "REF500",
        orderId: 10,
        paymentId: 20,
        provider: "razorpay",
        providerRefundId: null,
        idempotencyKey: "fzc_ref_REF500",
        amountPaise: 59900,
        currency: "INR",
        reason: "Customer cancel",
        status: "pending",
        failureReason: null,
        lockedAt: new Date(),
        lastReconciledAt: null,
        createdAt: new Date(),
      },
    });

    const r1 = await applyVerifiedRefundOutcome(
      {
        refundRowId: 500,
        providerRefund: {
          id: "rfnd_1",
          entity: "refund",
          payment_id: "pay_rzp_123",
          amount: 59900,
          currency: "INR",
          status: "processed",
        },
        actorType: "webhook",
        actorId: null,
      },
      db as never,
    );

    expect(r1).toBe("processed");
    expect(state.order.status).toBe("refunded");
    expect(state.order.paymentStatus).toBe("refunded");
    expect(state.payment.status).toBe("refunded");
    expect(state.inventoryOnHand).toBe(12);
    expect(state.couponUsedCount).toBe(0);

    // Repeated webhook delivery is an idempotent no-op
    const r2 = await applyVerifiedRefundOutcome(
      {
        refundRowId: 500,
        providerRefund: {
          id: "rfnd_1",
          entity: "refund",
          payment_id: "pay_rzp_123",
          amount: 59900,
          currency: "INR",
          status: "processed",
        },
        actorType: "webhook",
        actorId: null,
      },
      db as never,
    );

    expect(r2).toBe("processed");
    expect(state.inventoryOnHand).toBe(12);
    expect(state.couponUsedCount).toBe(0);
  });

  it("does not double-restock when a cancelled paid order is subsequently refunded", async () => {
    const { state, db } = createStatefulMockDb({
      order: { status: "confirmed", paymentStatus: "paid" } as SimState["order"],
    });

    await transitionAdminOrderStatus(
      state.order.orderNumber,
      { toStatus: "cancelled", note: "Cancelled first" },
      ADMIN_ACTOR,
      db as never,
    );
    expect(state.inventoryOnHand).toBe(12);
    expect(state.couponUsedCount).toBe(0);

    state.refundRow = {
      id: 501,
      publicId: "REF501",
      orderId: 10,
      paymentId: 20,
      provider: "razorpay",
      providerRefundId: null,
      idempotencyKey: "fzc_ref_REF501",
      amountPaise: 59900,
      currency: "INR",
      reason: "Refund after cancel",
      status: "pending",
      failureReason: null,
      lockedAt: new Date(),
      lastReconciledAt: null,
      createdAt: new Date(),
    };

    await applyVerifiedRefundOutcome(
      {
        refundRowId: 501,
        providerRefund: {
          id: "rfnd_after_cancel",
          entity: "refund",
          payment_id: "pay_rzp_123",
          amount: 59900,
          currency: "INR",
          status: "processed",
        },
        actorType: "admin",
        actorId: "ADM1",
      },
      db as never,
    );

    expect(state.order.status).toBe("refunded");
    expect(state.inventoryOnHand).toBe(12);
    expect(state.couponUsedCount).toBe(0);
    expect(state.movements).toHaveLength(1);
  });

  it("allows refunding delivered orders without automatically restocking inventory", async () => {
    const { state, db } = createStatefulMockDb({
      order: { status: "delivered", paymentStatus: "paid" } as SimState["order"],
    });

    mockCreateRazorpayRefund.mockResolvedValue({
      id: "rfnd_deliv_1",
      payment_id: "pay_rzp_123",
      amount: 59900,
      currency: "INR",
      status: "processed",
    });

    // Note: getAdminOrderDetail is called at the end of initiateAdminOrderRefund,
    // which reads order items/addresses; we verify the refund creation + outcome directly.
    await expect(
      initiateAdminOrderRefund(
        state.order.orderNumber,
        { reason: "Damaged on delivery" },
        ADMIN_ACTOR,
        db as never,
      ),
    ).resolves.toBeDefined();

    expect(mockCreateRazorpayRefund).toHaveBeenCalledTimes(1);
    expect(state.order.status).toBe("refunded");
    expect(state.order.paymentStatus).toBe("refunded");
    // Delivered items MUST NOT be automatically restocked
    expect(state.inventoryOnHand).toBe(10);
    expect(state.reservation.status).toBe("committed");
    expect(state.couponUsedCount).toBe(1);
    expect(state.movements).toHaveLength(0);
  });

  it("preserves existing COD cancellation behavior", async () => {
    const { state, db } = createStatefulMockDb({
      order: { status: "confirmed", paymentStatus: "pending" } as SimState["order"],
      payment: {
        id: 21,
        publicId: "PAY21",
        orderId: 10,
        provider: "cod",
        providerPaymentId: null,
        amountPaise: 59900,
        currency: "INR",
        status: "pending",
      },
    });

    await transitionAdminOrderStatus(
      state.order.orderNumber,
      { toStatus: "cancelled", note: "COD cancel" },
      ADMIN_ACTOR,
      db as never,
    );

    expect(state.order.status).toBe("cancelled");
    expect(state.inventoryOnHand).toBe(12);
    expect(state.couponUsedCount).toBe(0);
  });

  it("preserves safe paid state when refund fails", async () => {
    const { state, db } = createStatefulMockDb({
      order: { status: "confirmed", paymentStatus: "paid" } as SimState["order"],
      refundRow: {
        id: 502,
        publicId: "REF502",
        orderId: 10,
        paymentId: 20,
        provider: "razorpay",
        providerRefundId: null,
        idempotencyKey: "fzc_ref_REF502",
        amountPaise: 59900,
        currency: "INR",
        reason: "Failed refund",
        status: "pending",
        failureReason: null,
        lockedAt: new Date(),
        lastReconciledAt: null,
        createdAt: new Date(),
      },
    });

    const outcome = await applyVerifiedRefundOutcome(
      {
        refundRowId: 502,
        providerRefund: {
          id: "rfnd_fail_1",
          entity: "refund",
          payment_id: "pay_rzp_123",
          amount: 59900,
          currency: "INR",
          status: "failed",
        },
        actorType: "webhook",
        actorId: null,
      },
      db as never,
    );

    expect(outcome).toBe("failed");
    expect(state.order.status).toBe("confirmed");
    expect(state.order.paymentStatus).toBe("paid");
    expect(state.payment.status).toBe("captured");
    expect(state.inventoryOnHand).toBe(10);
    expect(state.couponUsedCount).toBe(1);
  });
});
