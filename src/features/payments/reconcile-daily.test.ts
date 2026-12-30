import { beforeEach, describe, expect, it, vi } from "vitest";
import { orderItems, orders, orderStatusHistory, paymentEvents, paymentRefunds, payments } from "@/lib/db/schema";

vi.mock("server-only", () => ({}));

const mockGetServerEnv = vi.fn();
vi.mock("@/lib/env", () => ({
  getServerEnv: () => mockGetServerEnv(),
}));

const mockCommitOrderReservationsInTx = vi.fn();
const mockReleaseOrderReservationsInTx = vi.fn();
const mockRestockCommittedOrderReservationsInTx = vi.fn().mockResolvedValue(0);
vi.mock("@/features/inventory/service", () => ({
  commitOrderReservationsInTx: (...args: unknown[]) => mockCommitOrderReservationsInTx(...args),
  releaseOrderReservationsInTx: (...args: unknown[]) => mockReleaseOrderReservationsInTx(...args),
  restockCommittedOrderReservationsInTx: (...args: unknown[]) => mockRestockCommittedOrderReservationsInTx(...args),
}));

const mockFetchRazorpayPayment = vi.fn();
const mockFetchRazorpayOrderPayments = vi.fn();
const mockFetchRazorpayRefund = vi.fn();
const mockFetchRazorpayPaymentRefunds = vi.fn();
vi.mock("@/lib/razorpay", async () => {
  const actual = await vi.importActual<typeof import("@/lib/razorpay")>("@/lib/razorpay");
  return {
    ...actual,
    fetchRazorpayPayment: (...args: unknown[]) => mockFetchRazorpayPayment(...args),
    fetchRazorpayOrderPayments: (...args: unknown[]) => mockFetchRazorpayOrderPayments(...args),
    fetchRazorpayRefund: (...args: unknown[]) => mockFetchRazorpayRefund(...args),
    fetchRazorpayPaymentRefunds: (...args: unknown[]) => mockFetchRazorpayPaymentRefunds(...args),
  };
});

import { GET as reconcileGet, POST as reconcilePost } from "@/app/api/jobs/reconcile-payments/route";
import { reconcilePaymentsDaily } from "./service";

type MockOrder = {
  id: number;
  publicId: string;
  orderNumber: string;
  status: string;
  paymentStatus: string;
  currency: string;
  totalPaise: number;
};

type MockPayment = {
  id: number;
  orderId: number;
  provider: string;
  providerOrderId: string;
  providerPaymentId: string | null;
  amountPaise: number;
  currency: string;
  status: string;
  capturedAt: Date | null;
  failureReason: string | null;
  updatedAt: Date;
};

type MockRefund = {
  id: number;
  publicId: string;
  orderId: number;
  paymentId: number;
  providerRefundId: string | null;
  amountPaise: number;
  currency: string;
  status: "pending" | "uncertain" | "processed" | "failed";
  lockedAt: Date | null;
  lastReconciledAt: Date | null;
  updatedAt: Date;
};

type MockEvent = {
  id: number;
  provider: string;
  providerEventId: string;
  eventType: string;
  status: "received" | "processing" | "processed" | "failed";
  attempts: number;
  lockedAt: Date | null;
  lastError: string | null;
  payloadJson: string;
  processedAt: Date | null;
};

function createReconcileMockDb(opts: {
  orders?: MockOrder[];
  payments?: MockPayment[];
  refunds?: MockRefund[];
  events?: MockEvent[];
  now?: Date;
}) {
  const now = opts.now ?? new Date();
  const state = {
    orders: (opts.orders ?? []).map((o) => ({ ...o })),
    payments: (opts.payments ?? []).map((p) => ({ ...p })),
    refunds: (opts.refunds ?? []).map((r) => ({ ...r })),
    events: (opts.events ?? []).map((e) => ({ ...e })),
    history: [] as Record<string, unknown>[],
  };

  let selectMode: "capturedJoin" | "authorizedJoin" | "refundList" | "eventList" | "single" = "single";

  const makeDb = () => ({
    select: (fields?: Record<string, unknown>) => ({
      from: (table: unknown) => {
        const isCapturedJoin =
          table === payments && fields && "paymentId" in fields && !("providerOrderId" in fields);
        const isAuthorizedJoin =
          table === payments && fields && "paymentId" in fields && "providerOrderId" in fields;
        if (isCapturedJoin) selectMode = "capturedJoin";
        else if (isAuthorizedJoin) selectMode = "authorizedJoin";
        else if (table === paymentRefunds && fields && "publicId" in fields) selectMode = "refundList";
        else if (table === paymentEvents && fields && "payloadJson" in fields) selectMode = "eventList";
        else selectMode = "single";

        const chain = {
          innerJoin: () => chain,
          where: () => chain,
          orderBy: () => chain,
          limit: async (lim: number) => {
            if (selectMode === "capturedJoin") {
              return state.payments
                .filter((p) => {
                  const o = state.orders.find((ord) => ord.id === p.orderId);
                  return p.status === "captured" && o && ["pending_payment", "cancelled"].includes(o.status);
                })
                .slice(0, lim)
                .map((p) => ({ paymentId: p.id, orderId: p.orderId, providerPaymentId: p.providerPaymentId }));
            }
            if (selectMode === "authorizedJoin") {
              return state.payments
                .filter((p) => {
                  const o = state.orders.find((ord) => ord.id === p.orderId);
                  return p.status === "authorized" && o && !["paid", "refunded"].includes(o.paymentStatus);
                })
                .slice(0, lim)
                .map((p) => ({
                  paymentId: p.id,
                  orderId: p.orderId,
                  providerOrderId: p.providerOrderId,
                  providerPaymentId: p.providerPaymentId,
                }));
            }
            if (selectMode === "refundList") {
              const cutoff = now.getTime() - 2 * 60_000;
              return state.refunds
                .filter(
                  (r) =>
                    (r.status === "pending" || r.status === "uncertain") &&
                    (!r.lockedAt || r.lockedAt.getTime() <= cutoff),
                )
                .slice(0, lim);
            }
            if (selectMode === "eventList") {
              const cutoff = now.getTime() - 5 * 60_000;
              return state.events
                .filter(
                  (e) =>
                    (e.status === "failed" && e.attempts < 5) ||
                    (e.status === "processing" && e.lockedAt && e.lockedAt.getTime() <= cutoff),
                )
                .slice(0, lim);
            }
            if (table === orders) return state.orders.slice(0, 1);
            if (table === payments) return state.payments.slice(0, 1);
            if (table === paymentRefunds) return state.refunds.slice(0, 1);
            return [];
          },
          then: (resolve: (v: unknown[]) => void) => {
            if (table === orderItems) return resolve([{ variantId: 5, quantity: 1 }]);
            return resolve([]);
          },
        };
        return chain;
      },
    }),
    insert: (table: unknown) => ({
      values: async (vals: Record<string, unknown>) => {
        if (table === orderStatusHistory) state.history.push(vals);
        return [{ id: 1 }];
      },
    }),
    update: (table: unknown) => ({
      set: (vals: Record<string, unknown>) => ({
        where: async () => {
          if (table === payments && state.payments[0]) {
            Object.assign(state.payments[0], vals);
            return [{ affectedRows: 1 }];
          }
          if (table === orders && state.orders[0]) {
            Object.assign(state.orders[0], vals);
            return [{ affectedRows: 1 }];
          }
          if (table === paymentRefunds && state.refunds[0]) {
            Object.assign(state.refunds[0], vals);
            return [{ affectedRows: 1 }];
          }
          if (table === paymentEvents && state.events[0]) {
            const ev = state.events[0];
            if (vals.status === "processing") {
              const cutoff = now.getTime() - 5 * 60_000;
              const ok =
                ev.status === "failed" ||
                ev.status === "received" ||
                (ev.status === "processing" && ev.lockedAt && ev.lockedAt.getTime() <= cutoff);
              if (!ok) return [{ affectedRows: 0 }];
            }
            Object.assign(ev, {
              ...vals,
              attempts: typeof vals.attempts === "object" ? ev.attempts + 1 : (vals.attempts ?? ev.attempts),
            });
            return [{ affectedRows: 1 }];
          }
          return [{ affectedRows: 0 }];
        },
      }),
    }),
    transaction: async <T>(fn: (tx: unknown) => Promise<T>) => fn(makeDb()),
  });

  return { db: makeDb(), state };
}

describe("Stage 3: Daily payment reconciliation cron & service", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetServerEnv.mockReturnValue({ CRON_SECRET: "cron-secret-stage3" });
    mockCommitOrderReservationsInTx.mockResolvedValue(1);
    mockReleaseOrderReservationsInTx.mockResolvedValue(1);
  });

  it("enforces CRON_SECRET authorization on GET and POST", async () => {
    const unauth = await reconcileGet(
      new Request("https://fazcco.com/api/jobs/reconcile-payments", { method: "GET" }),
    );
    expect(unauth.status).toBe(401);

    const wrong = await reconcilePost(
      new Request("https://fazcco.com/api/jobs/reconcile-payments", {
        method: "POST",
        headers: { authorization: "Bearer wrong" },
      }),
    );
    expect(wrong.status).toBe(401);
  });

  it("reconciles captured payments awaiting finalization, authorized->captured, uncertain refunds, and failed webhooks", async () => {
    const now = new Date();
    const { db, state } = createReconcileMockDb({
      now,
      orders: [
        {
          id: 1,
          publicId: "ORD_1",
          orderNumber: "FZC-1",
          status: "pending_payment",
          paymentStatus: "paid",
          currency: "INR",
          totalPaise: 44800,
        },
      ],
      payments: [
        {
          id: 10,
          orderId: 1,
          provider: "razorpay",
          providerOrderId: "order_RZP1",
          providerPaymentId: "pay_CAP1",
          amountPaise: 44800,
          currency: "INR",
          status: "captured",
          capturedAt: now,
          failureReason: null,
          updatedAt: now,
        },
      ],
      refunds: [
        {
          id: 20,
          publicId: "REF_U1",
          orderId: 1,
          paymentId: 10,
          providerRefundId: null,
          amountPaise: 44800,
          currency: "INR",
          status: "uncertain",
          lockedAt: null,
          lastReconciledAt: null,
          updatedAt: now,
        },
      ],
      events: [
        {
          id: 30,
          provider: "razorpay",
          providerEventId: "evt_fail_1",
          eventType: "payment.failed",
          status: "failed",
          attempts: 1,
          lockedAt: new Date(now.getTime() - 600_000),
          lastError: "DB error",
          payloadJson: JSON.stringify({ event: "payment.failed", payload: { payment: { entity: { id: "pay_1", order_id: "order_RZP1" } } } }),
          processedAt: null,
        },
      ],
    });

    mockFetchRazorpayPaymentRefunds.mockResolvedValueOnce([
      {
        id: "rfnd_REC1",
        entity: "refund",
        amount: 44800,
        currency: "INR",
        payment_id: "pay_CAP1",
        status: "processed",
        notes: { refundPublicId: "REF_U1" },
      },
    ]);

    const summary = await reconcilePaymentsDaily({ now }, db as never);
    expect(summary.status).toBe("completed");
    expect(summary.budgetReached).toBe(false);
    expect(summary.categories.capturedPayments).toEqual({ inspected: 1, reconciled: 1, skipped: 0, failed: 0 });
    expect(summary.categories.refunds).toEqual({ inspected: 1, reconciled: 1, skipped: 0, failed: 0 });
    expect(summary.categories.webhookEvents).toEqual({ inspected: 1, reconciled: 1, skipped: 0, failed: 0 });
    expect(state.orders[0]?.status).toBe("refunded");
    expect(state.refunds[0]?.status).toBe("processed");
    expect(state.events[0]?.status).toBe("processed");
    // Sanitized output check: no PII or full provider IDs
    const serialized = JSON.stringify(summary);
    expect(serialized).not.toContain("pay_CAP1");
    expect(serialized).not.toContain("rfnd_REC1");
  });

  it("handles authorized-to-captured, still-authorized, and uncertain-refund-no-match safely", async () => {
    const now = new Date();
    // 1. Authorized remains authorized -> skipped, never fulfilled
    const { db: dbAuth, state: sAuth } = createReconcileMockDb({
      now,
      orders: [
        {
          id: 2,
          publicId: "ORD_2",
          orderNumber: "FZC-2",
          status: "pending_payment",
          paymentStatus: "authorized",
          currency: "INR",
          totalPaise: 44800,
        },
      ],
      payments: [
        {
          id: 11,
          orderId: 2,
          provider: "razorpay",
          providerOrderId: "order_RZP2",
          providerPaymentId: "pay_AUTH2",
          amountPaise: 44800,
          currency: "INR",
          status: "authorized",
          capturedAt: null,
          failureReason: null,
          updatedAt: now,
        },
      ],
      refunds: [
        {
          id: 21,
          publicId: "REF_NONE",
          orderId: 2,
          paymentId: 11,
          providerRefundId: null,
          amountPaise: 44800,
          currency: "INR",
          status: "uncertain",
          lockedAt: null,
          lastReconciledAt: null,
          updatedAt: now,
        },
      ],
    });
    mockFetchRazorpayPayment.mockResolvedValueOnce({
      id: "pay_AUTH2",
      entity: "payment",
      amount: 44800,
      currency: "INR",
      status: "authorized",
      order_id: "order_RZP2",
    });
    mockFetchRazorpayPaymentRefunds.mockResolvedValueOnce([]);

    const res1 = await reconcilePaymentsDaily({ now }, dbAuth as never);
    expect(res1.categories.authorizedPayments).toEqual({ inspected: 1, reconciled: 0, skipped: 1, failed: 0 });
    expect(res1.categories.refunds).toEqual({ inspected: 1, reconciled: 0, skipped: 1, failed: 0 });
    expect(sAuth.orders[0]?.status).toBe("pending_payment");
    expect(sAuth.orders[0]?.paymentStatus).toBe("authorized");

    // 2. Authorized becomes captured -> finalized to confirmed/paid
    mockFetchRazorpayPayment.mockResolvedValueOnce({
      id: "pay_AUTH2",
      entity: "payment",
      amount: 44800,
      currency: "INR",
      status: "captured",
      order_id: "order_RZP2",
    });
    mockFetchRazorpayPaymentRefunds.mockResolvedValueOnce([]);
    const res2 = await reconcilePaymentsDaily({ now }, dbAuth as never);
    expect(res2.categories.authorizedPayments).toEqual({ inspected: 1, reconciled: 1, skipped: 0, failed: 0 });
    expect(sAuth.orders[0]?.status).toBe("confirmed");
    expect(sAuth.orders[0]?.paymentStatus).toBe("paid");
  });

  it("enforces bounded limit (max 20), excludes active webhook leases, and stops when time budget is reached", async () => {
    const now = new Date();
    const manyOrders = Array.from({ length: 25 }, (_, i) => ({
      id: i + 1,
      publicId: `ORD_${i + 1}`,
      orderNumber: `FZC-${i + 1}`,
      status: "pending_payment",
      paymentStatus: "paid",
      currency: "INR",
      totalPaise: 44800,
    }));
    const manyPayments = manyOrders.map((o) => ({
      id: o.id + 100,
      orderId: o.id,
      provider: "razorpay",
      providerOrderId: `order_${o.id}`,
      providerPaymentId: `pay_${o.id}`,
      amountPaise: 44800,
      currency: "INR",
      status: "captured",
      capturedAt: now,
      failureReason: null,
      updatedAt: now,
    }));

    const { db } = createReconcileMockDb({
      now,
      orders: manyOrders,
      payments: manyPayments,
      events: [
        {
          id: 99,
          provider: "razorpay",
          providerEventId: "evt_active_lease",
          eventType: "payment.captured",
          status: "processing",
          attempts: 1,
          lockedAt: new Date(now.getTime() - 60_000), // Active 1m lease -> must be excluded
          lastError: null,
          payloadJson: "{}",
          processedAt: null,
        },
      ],
    });

    // Request limit 50 -> clamped to 20
    const bounded = await reconcilePaymentsDaily({ limitPerCategory: 50, now }, db as never);
    expect(bounded.categories.capturedPayments.inspected).toBe(20);
    expect(bounded.categories.webhookEvents.inspected).toBe(0);

    // Bounded limit test passes; now test timeBudgetMs exhaustion deterministically via Date.now
    const realNow = Date.now;
    let calls = 0;
    const dateSpy = vi.spyOn(Date, "now").mockImplementation(() => {
      calls++;
      // After initial startedMs + first item, jump past 500ms budget
      return calls <= 3 ? 1_000_000 : 1_000_600;
    });
    try {
      const budgeted = await reconcilePaymentsDaily({ timeBudgetMs: 500, now }, db as never);
      expect(budgeted.budgetReached).toBe(true);
      expect(budgeted.status).toBe("partial_budget_reached");
      expect(budgeted.categories.capturedPayments.inspected).toBeLessThan(20);
    } finally {
      dateSpy.mockRestore();
      Date.now = realNow;
    }
  });
});
