import { beforeEach, describe, expect, it, vi } from "vitest";
import { ConflictError, InsufficientStockError } from "@/lib/errors";
import {
  auditLogs,
  inventory,
  inventoryMovements,
  orderAddresses,
  orderItems,
  orders,
  orderStatusHistory,
  paymentEvents,
  paymentRefunds,
  payments,
} from "@/lib/db/schema";
import { RazorpayRefundRejectedError, RazorpayUncertainError } from "@/lib/razorpay";

vi.mock("server-only", () => ({}));

const mockCreateRazorpayRefund = vi.fn();
const mockFetchRazorpayRefund = vi.fn();
const mockFetchRazorpayPaymentRefunds = vi.fn();
const mockFetchRazorpayOrderPayments = vi.fn();

vi.mock("@/lib/razorpay", async () => {
  const actual = await vi.importActual<typeof import("@/lib/razorpay")>("@/lib/razorpay");
  return {
    ...actual,
    createRazorpayRefund: (...args: unknown[]) => mockCreateRazorpayRefund(...args),
    fetchRazorpayRefund: (...args: unknown[]) => mockFetchRazorpayRefund(...args),
    fetchRazorpayPaymentRefunds: (...args: unknown[]) => mockFetchRazorpayPaymentRefunds(...args),
    fetchRazorpayOrderPayments: (...args: unknown[]) => mockFetchRazorpayOrderPayments(...args),
  };
});

import { initiateAdminOrderRefund, reconcileAdminOrder, recoverLatePaidOrderWithStock } from "./admin-service";

type MockOrder = {
  id: number;
  publicId: string;
  orderNumber: string;
  status: string;
  paymentStatus: string;
  currency: string;
  subtotalPaise: number;
  discountPaise: number;
  shippingPaise: number;
  taxPaise: number;
  totalPaise: number;
  couponCode: string | null;
  customerNotes: string | null;
  userId: number | null;
  guestEmail: string;
  userEmail: string | null;
  userName: string | null;
  reservationExpiresAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
};

type MockPayment = {
  id: number;
  publicId: string;
  orderId: number;
  provider: string;
  providerOrderId: string;
  providerPaymentId: string | null;
  amountPaise: number;
  currency: string;
  status: string;
  failureReason: string | null;
  createdAt: Date;
};

type MockRefund = {
  id: number;
  publicId: string;
  orderId: number;
  paymentId: number;
  provider: string;
  providerRefundId: string | null;
  idempotencyKey: string;
  requestPayloadJson: string;
  amountPaise: number;
  currency: string;
  reason: string | null;
  status: "pending" | "uncertain" | "processed" | "failed";
  failureReason: string | null;
  lockedAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
};

function createRecoveryMockDb(opts: {
  order: MockOrder;
  payment: MockPayment;
  refunds?: MockRefund[];
  onHand?: number;
  reserved?: number;
  failRefundOutcomeUpdateOnce?: boolean;
}) {
  const state = {
    order: { ...opts.order },
    payment: { ...opts.payment },
    refunds: (opts.refunds ?? []).map((r) => ({ ...r })),
    failRefundOutcomeUpdateOnce: Boolean(opts.failRefundOutcomeUpdateOnce),
    fenceMismatchNextUpdate: false,
    inventory: { variantId: 5, sku: "FZC-SERUM-30", onHand: opts.onHand ?? 5, reserved: opts.reserved ?? 0 },
    orderItems: [
      {
        orderId: opts.order.id,
        variantId: 5,
        productSlugSnapshot: "glow-serum",
        productNameSnapshot: "Glow Serum",
        variantLabelSnapshot: "30ml",
        skuSnapshot: "FZC-SERUM-30",
        unitPricePaise: 44800,
        quantity: 2,
        lineTotalPaise: 89600,
      },
    ],
    movements: [] as Record<string, unknown>[],
    history: [] as Record<string, unknown>[],
    audits: [] as Record<string, unknown>[],
    txQueue: Promise.resolve() as Promise<void>,
  };

  const makeExec = () => {
    const db = {
      select: () => ({
        from: (table: unknown) => {
          const makeChain = () => {
            const getRows = () => {
              if (table === orders) return [{ ...state.order }];
              if (table === payments) return [{ ...state.payment }];
              if (table === paymentRefunds) return state.refunds.map((r) => ({ ...r }));
              if (table === orderItems) return [...state.orderItems];
              if (table === inventory) return [{ ...state.inventory }];
              if (table === orderAddresses) return [];
              if (table === orderStatusHistory) return [...state.history];
              if (table === paymentEvents) return [];
              if (table === auditLogs) return [...state.audits];
              return [];
            };
            const chain: Record<string, unknown> = {
              leftJoin: () => chain,
              innerJoin: () => chain,
              where: () => chain,
              orderBy: () => chain,
              limit: () => chain,
              for: async () => getRows(),
              then: (resolve: (v: unknown[]) => void) => resolve(getRows()),
            };
            return chain;
          };
          return makeChain();
        },
      }),
      insert: (table: unknown) => ({
        values: (vals: Record<string, unknown>) => {
          const runInsert = () => {
            if (table === paymentRefunds) {
              const dup = state.refunds.find((r) => r.idempotencyKey === vals.idempotencyKey);
              if (dup) throw Object.assign(new Error("Duplicate key"), { code: "ER_DUP_ENTRY" });
              const id = state.refunds.length + 1;
              state.refunds.push({
                id,
                publicId: String(vals.publicId),
                orderId: Number(vals.orderId),
                paymentId: Number(vals.paymentId),
                provider: "razorpay",
                providerRefundId: (vals.providerRefundId as string | null) ?? null,
                idempotencyKey: String(vals.idempotencyKey),
                requestPayloadJson: String(vals.requestPayloadJson),
                amountPaise: Number(vals.amountPaise),
                currency: String(vals.currency),
                reason: (vals.reason as string | null) ?? null,
                status: (vals.status as MockRefund["status"]) ?? "pending",
                failureReason: null,
                lockedAt: (vals.lockedAt as Date | null) ?? null,
                createdAt: new Date(),
                updatedAt: new Date(),
              });
              return [{ id }];
            }
            if (table === inventoryMovements) {
              state.movements.push(vals);
              return [{ id: state.movements.length }];
            }
            if (table === orderStatusHistory) {
              state.history.push(vals);
              return [{ id: state.history.length }];
            }
            if (table === auditLogs) {
              state.audits.push(vals);
              return [{ id: state.audits.length }];
            }
            return [{ id: 1 }];
          };
          return {
            $returningId: async () => runInsert(),
            then: (resolve: (v: unknown) => void) => resolve(runInsert()),
          };
        },
      }),
      update: (table: unknown) => ({
        set: (vals: Record<string, unknown>) => ({
          where: async () => {
            if (table === inventory) {
              if (state.inventory.onHand - state.inventory.reserved < 2) {
                return [{ affectedRows: 0 }];
              }
              state.inventory.onHand -= 2;
              return [{ affectedRows: 1 }];
            }
            if (table === orders) {
              Object.assign(state.order, vals);
              return [{ affectedRows: 1 }];
            }
            if (table === payments) {
              Object.assign(state.payment, vals);
              return [{ affectedRows: 1 }];
            }
            if (table === paymentRefunds && state.refunds.length > 0) {
              const target = state.refunds[state.refunds.length - 1]!;
              if (state.failRefundOutcomeUpdateOnce && vals.status === "processed") {
                state.failRefundOutcomeUpdateOnce = false;
                throw new Error("Simulated transient DB write failure");
              }
              if (target.status === "processed") {
                return [{ affectedRows: 0 }];
              }
              // Simulate lease fencing when lockedAt is cleared or updated
              if ("lockedAt" in vals && vals.lockedAt === null && state.fenceMismatchNextUpdate) {
                state.fenceMismatchNextUpdate = false;
                return [{ affectedRows: 0 }];
              }
              Object.assign(target, vals);
              return [{ affectedRows: 1 }];
            }
            return [{ affectedRows: 0 }];
          },
        }),
      }),
      transaction: <T>(fn: (tx: unknown) => Promise<T>) => {
        // Serialize transactions to mirror InnoDB/TiDB FOR UPDATE locking
        const run = state.txQueue.then(() => fn(makeExec()));
        state.txQueue = run.then(
          () => undefined,
          () => undefined,
        );
        return run;
      },
    };
    return db;
  };

  return { db: makeExec(), state };
}

const ACTOR = { adminId: 1, adminPublicId: "ADM_01", ip: "127.0.0.1" };

const makeReviewOrder = (overrides: Partial<MockOrder> = {}): MockOrder => ({
  id: 10,
  publicId: "ORD_REV_1",
  orderNumber: "FZC-20261228-REV001",
  status: "payment_review",
  paymentStatus: "paid",
  currency: "INR",
  subtotalPaise: 89600,
  discountPaise: 0,
  shippingPaise: 0,
  taxPaise: 0,
  totalPaise: 89600,
  couponCode: null,
  customerNotes: null,
  userId: null,
  guestEmail: "guest@example.com",
  userEmail: null,
  userName: null,
  reservationExpiresAt: new Date(Date.now() - 600_000),
  createdAt: new Date(),
  updatedAt: new Date(),
  ...overrides,
});

const makeCapturedPayment = (overrides: Partial<MockPayment> = {}): MockPayment => ({
  id: 20,
  publicId: "PAY_1",
  orderId: 10,
  provider: "razorpay",
  providerOrderId: "order_RZP1",
  providerPaymentId: "pay_CAP1",
  amountPaise: 89600,
  currency: "INR",
  status: "captured",
  failureReason: null,
  createdAt: new Date(),
  ...overrides,
});

describe("Stage 2: Admin late-payment recovery & full refund workflow", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("recovers a payment_review order when stock is available, commits inventory once, and is idempotent", async () => {
    const { db, state } = createRecoveryMockDb({
      order: makeReviewOrder(),
      payment: makeCapturedPayment(),
      onHand: 5,
      reserved: 1,
    });

    const res1 = await recoverLatePaidOrderWithStock("FZC-20261228-REV001", { note: "Stock verified" }, ACTOR, db as never);
    expect(res1.status).toBe("confirmed");
    expect(state.inventory.onHand).toBe(3);
    expect(state.movements).toHaveLength(1);
    expect(state.audits.some((a) => a.action === "order.late_payment_recovered")).toBe(true);

    // Idempotent repeat call must NOT decrement inventory twice
    const res2 = await recoverLatePaidOrderWithStock("FZC-20261228-REV001", {}, ACTOR, db as never);
    expect(res2.status).toBe("confirmed");
    expect(state.inventory.onHand).toBe(3);
    expect(state.movements).toHaveLength(1);
  });

  it("preserves payment_review when stock is insufficient for fulfillment", async () => {
    const { db, state } = createRecoveryMockDb({
      order: makeReviewOrder(),
      payment: makeCapturedPayment(),
      onHand: 1,
      reserved: 0,
    });

    await expect(
      recoverLatePaidOrderWithStock("FZC-20261228-REV001", {}, ACTOR, db as never),
    ).rejects.toThrow(InsufficientStockError);
    expect(state.order.status).toBe("payment_review");
    expect(state.inventory.onHand).toBe(1);
  });

  it("rejects refunds for authorized-only, failed, or mismatched payments", async () => {
    for (const [orderOv, payOv] of [
      [{ paymentStatus: "authorized", status: "pending_payment" }, { status: "authorized" }],
      [{ paymentStatus: "failed", status: "cancelled" }, { status: "failed" }],
      [{ paymentStatus: "paid" }, { amountPaise: 100 }],
    ] as const) {
      const { db } = createRecoveryMockDb({
        order: makeReviewOrder(orderOv),
        payment: makeCapturedPayment(payOv),
      });

      await expect(
        initiateAdminOrderRefund("FZC-20261228-REV001", { reason: "Customer requested" }, ACTOR, db as never),
      ).rejects.toThrow(ConflictError);
      expect(mockCreateRazorpayRefund).not.toHaveBeenCalled();
    }
  });

  it("persists X-Refund-Idempotency before calling Razorpay, reconciles uncertain timeouts, and reuses exact key/payload", async () => {
    const { db, state } = createRecoveryMockDb({
      order: makeReviewOrder(),
      payment: makeCapturedPayment(),
    });

    // 1. First attempt times out -> marked uncertain, payment stays captured/paid
    mockCreateRazorpayRefund.mockRejectedValueOnce(new RazorpayUncertainError("Timeout"));
    const uncertainRes = await initiateAdminOrderRefund(
      "FZC-20261228-REV001",
      { reason: "Out of stock" },
      ACTOR,
      db as never,
    );
    expect(uncertainRes.refundStatus).toBe("uncertain");
    expect(state.refunds).toHaveLength(1);
    const firstKey = state.refunds[0]!.idempotencyKey;
    const firstPayload = state.refunds[0]!.requestPayloadJson;
    expect(firstKey).toMatch(/^fzc_ref_[A-Z0-9]{26}$/);
    expect(state.payment.status).toBe("captured");
    expect(state.order.paymentStatus).toBe("paid");

    // 2. Retry reconciles via fetchRazorpayPaymentRefunds; if not found, retries with EXACT same key & payload
    mockFetchRazorpayPaymentRefunds.mockResolvedValueOnce([]);
    mockCreateRazorpayRefund.mockResolvedValueOnce({
      id: "rfnd_PROC1",
      entity: "refund",
      amount: 89600,
      currency: "INR",
      payment_id: "pay_CAP1",
      status: "processed",
    });

    const processedRes = await initiateAdminOrderRefund(
      "FZC-20261228-REV001",
      { reason: "Retry after timeout" },
      ACTOR,
      db as never,
    );
    expect(processedRes.refundStatus).toBe("processed");
    expect(mockCreateRazorpayRefund).toHaveBeenLastCalledWith({
      paymentId: "pay_CAP1",
      idempotencyKey: firstKey,
      payloadJson: firstPayload,
    });
    expect(state.refunds).toHaveLength(1);
    expect(state.payment.status).toBe("refunded");
    expect(state.order.status).toBe("refunded");
    expect(state.order.paymentStatus).toBe("refunded");
  });

  it("keeps payment captured/paid when refund is pending or failed, and allows new key only after failure", async () => {
    const { db, state } = createRecoveryMockDb({
      order: makeReviewOrder(),
      payment: makeCapturedPayment(),
    });

    mockCreateRazorpayRefund.mockRejectedValueOnce(new RazorpayRefundRejectedError("Gateway temporary reject"));
    await expect(
      initiateAdminOrderRefund("FZC-20261228-REV001", { reason: "Out of stock" }, ACTOR, db as never),
    ).rejects.toThrow(ConflictError);
    expect(state.refunds[0]?.status).toBe("failed");
    expect(state.payment.status).toBe("captured");
    expect(state.order.paymentStatus).toBe("paid");

    // Subsequent retry creates a new refund row with a new key and handles pending status safely
    mockCreateRazorpayRefund.mockResolvedValueOnce({
      id: "rfnd_PEND1",
      entity: "refund",
      amount: 89600,
      currency: "INR",
      payment_id: "pay_CAP1",
      status: "pending",
    });
    const pendingRes = await initiateAdminOrderRefund(
      "FZC-20261228-REV001",
      { reason: "Retry refund" },
      ACTOR,
      db as never,
    );
    expect(pendingRes.refundStatus).toBe("pending");
    expect(state.refunds).toHaveLength(2);
    expect(state.refunds[1]!.idempotencyKey).not.toBe(state.refunds[0]!.idempotencyKey);
    expect(state.payment.status).toBe("captured");
    expect(state.order.paymentStatus).toBe("paid");
    expect(state.order.status).toBe("payment_review");
  });

  it("prevents concurrent fulfillment and refund from both succeeding", async () => {
    const { db, state } = createRecoveryMockDb({
      order: makeReviewOrder(),
      payment: makeCapturedPayment(),
      onHand: 5,
      reserved: 0,
    });

    mockCreateRazorpayRefund.mockResolvedValue({
      id: "rfnd_CONC1",
      entity: "refund",
      amount: 89600,
      currency: "INR",
      payment_id: "pay_CAP1",
      status: "processed",
    });

    const [fulfillOutcome, refundOutcome] = await Promise.allSettled([
      recoverLatePaidOrderWithStock("FZC-20261228-REV001", {}, ACTOR, db as never),
      initiateAdminOrderRefund(
        "FZC-20261228-REV001",
        { reason: "Concurrent test", expectedStatus: "payment_review" },
        ACTOR,
        db as never,
      ),
    ]);

    const succeeded = [fulfillOutcome, refundOutcome].filter((r) => r.status === "fulfilled");
    const rejected = [fulfillOutcome, refundOutcome].filter((r) => r.status === "rejected");
    expect(succeeded).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect(state.order.status).not.toBe("payment_review");
  });

  it("reconciles positive uncertain refund via fetchRazorpayPaymentRefunds without calling createRazorpayRefund again", async () => {
    const { db, state } = createRecoveryMockDb({
      order: makeReviewOrder(),
      payment: makeCapturedPayment(),
    });

    mockCreateRazorpayRefund.mockRejectedValueOnce(new RazorpayUncertainError("Gateway timeout"));
    const uncertainRes = await initiateAdminOrderRefund(
      "FZC-20261228-REV001",
      { reason: "Timeout test" },
      ACTOR,
      db as never,
    );
    expect(uncertainRes.refundStatus).toBe("uncertain");
    const refundPublicId = state.refunds[0]!.publicId;

    // Provider actually created the refund before timing out; list endpoint returns it
    mockFetchRazorpayPaymentRefunds.mockResolvedValueOnce([
      {
        id: "rfnd_FOUND_AFTER_TIMEOUT",
        entity: "refund",
        amount: 89600,
        currency: "INR",
        payment_id: "pay_CAP1",
        status: "processed",
        notes: { refundPublicId },
      },
    ]);

    const reconciledRes = await initiateAdminOrderRefund(
      "FZC-20261228-REV001",
      { reason: "Retry after timeout" },
      ACTOR,
      db as never,
    );
    expect(reconciledRes.refundStatus).toBe("processed");
    expect(mockCreateRazorpayRefund).toHaveBeenCalledTimes(1); // Never called a second time
    expect(state.refunds[0]?.providerRefundId).toBe("rfnd_FOUND_AFTER_TIMEOUT");
    expect(state.payment.status).toBe("refunded");
    expect(state.order.status).toBe("refunded");
  });

  it("allows only one concurrent duplicate refund initiation to call Razorpay and returns safely for the competing request", async () => {
    const { db, state } = createRecoveryMockDb({
      order: makeReviewOrder(),
      payment: makeCapturedPayment(),
    });

    let resolveRazorpay!: (v: unknown) => void;
    mockCreateRazorpayRefund.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveRazorpay = resolve;
        }),
    );

    const p1 = initiateAdminOrderRefund("FZC-20261228-REV001", { reason: "Concurrent 1" }, ACTOR, db as never);
    // Allow p1's pre-flight transaction to commit and acquire lockedAt before p2 starts
    await new Promise((r) => setTimeout(r, 10));
    const p2 = initiateAdminOrderRefund("FZC-20261228-REV001", { reason: "Concurrent 2" }, ACTOR, db as never);

    const res2 = await p2;
    expect(res2.refundStatus).toBe("pending");
    expect(mockCreateRazorpayRefund).toHaveBeenCalledTimes(1);
    expect(state.refunds).toHaveLength(1);

    resolveRazorpay({
      id: "rfnd_SINGLE1",
      entity: "refund",
      amount: 89600,
      currency: "INR",
      payment_id: "pay_CAP1",
      status: "processed",
    });

    const res1 = await p1;
    expect(res1.refundStatus).toBe("processed");
    expect(state.payment.status).toBe("refunded");
    expect(state.order.status).toBe("refunded");
  });

  it("recovers safely via reconciliation when local DB fails after Razorpay refund succeeds", async () => {
    const { db, state } = createRecoveryMockDb({
      order: makeReviewOrder(),
      payment: makeCapturedPayment(),
      failRefundOutcomeUpdateOnce: true,
    });

    mockCreateRazorpayRefund.mockResolvedValueOnce({
      id: "rfnd_DB_FAIL1",
      entity: "refund",
      amount: 89600,
      currency: "INR",
      payment_id: "pay_CAP1",
      status: "processed",
    });

    await expect(
      initiateAdminOrderRefund("FZC-20261228-REV001", { reason: "DB failure test" }, ACTOR, db as never),
    ).rejects.toThrow(/Simulated transient DB write failure/);

    // Refund row stays pending with original key and cleared lock; order is NOT refunded yet
    expect(state.refunds).toHaveLength(1);
    expect(state.refunds[0]?.status).toBe("pending");
    expect(state.refunds[0]?.lockedAt).toBeNull();
    expect(state.order.paymentStatus).toBe("paid");

    // Reconcile recovers the processed refund without calling createRazorpayRefund again
    mockFetchRazorpayPaymentRefunds.mockResolvedValueOnce([
      {
        id: "rfnd_DB_FAIL1",
        entity: "refund",
        amount: 89600,
        currency: "INR",
        payment_id: "pay_CAP1",
        status: "processed",
        notes: { refundPublicId: state.refunds[0]!.publicId },
      },
    ]);

    const reconciled = await reconcileAdminOrder("FZC-20261228-REV001", ACTOR, db as never);
    expect(reconciled.status).toBe("refunded");
    expect(state.payment.status).toBe("refunded");
    expect(mockCreateRazorpayRefund).toHaveBeenCalledTimes(1);
  });

  it("prevents a stale refund worker from clearing a newer worker's lease or overwriting a processed refund", async () => {
    const newerLock = new Date();
    const { db, state } = createRecoveryMockDb({
      order: makeReviewOrder(),
      payment: makeCapturedPayment(),
    });

    // Worker 1 times out after Worker 2 has already taken over the lease (fence mismatch)
    mockCreateRazorpayRefund.mockImplementationOnce(async () => {
      state.fenceMismatchNextUpdate = true;
      state.refunds[0]!.lockedAt = newerLock;
      throw new RazorpayUncertainError("Slow worker timed out");
    });

    await initiateAdminOrderRefund("FZC-20261228-REV001", { reason: "Stale fence test" }, ACTOR, db as never);
    // Worker 2's newer lease and pending status remain intact
    expect(state.refunds[0]?.lockedAt).toBe(newerLock);
    expect(state.refunds[0]?.status).toBe("pending");
  });
});
