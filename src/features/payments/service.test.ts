import { createHmac } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AuthenticationError, ConflictError } from "@/lib/errors";
import { auditLogs, orderItems, orders, orderStatusHistory, paymentEvents, paymentRefunds, payments } from "@/lib/db/schema";

vi.mock("server-only", () => ({}));

const mockCommitOrderReservationsInTx = vi.fn();
const mockReleaseOrderReservationsInTx = vi.fn();
vi.mock("@/features/inventory/service", () => ({
  commitOrderReservationsInTx: (...args: unknown[]) => mockCommitOrderReservationsInTx(...args),
  releaseOrderReservationsInTx: (...args: unknown[]) => mockReleaseOrderReservationsInTx(...args),
}));

const mockCreateRazorpayOrder = vi.fn();
const mockFetchRazorpayPayment = vi.fn();
vi.mock("@/lib/razorpay", async () => {
  const actual = await vi.importActual<typeof import("@/lib/razorpay")>("@/lib/razorpay");
  return {
    ...actual,
    createRazorpayOrder: (...args: unknown[]) => mockCreateRazorpayOrder(...args),
    fetchRazorpayPayment: (...args: unknown[]) => mockFetchRazorpayPayment(...args),
  };
});

import { sha256Hex } from "@/lib/auth/tokens";
import { verifyRazorpayCheckoutSignature, verifyRazorpayWebhookSignature } from "@/lib/razorpay";
import {
  createRazorpayOrderForAppOrder,
  processRazorpayWebhook,
  verifyRazorpayPaymentForOrder,
} from "./service";

type MockOrder = {
  id: number;
  publicId: string;
  orderNumber: string;
  trackingTokenHash: string;
  userId: number | null;
  guestEmail: string;
  guestPhone: string;
  status: string;
  paymentStatus: string;
  currency: string;
  totalPaise: number;
  reservationExpiresAt: Date | null;
  updatedAt?: Date;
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
  capturedAt?: Date | null;
  failureReason?: string | null;
  updatedAt?: Date;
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
  paymentId: number | null;
  orderId: number | null;
  payloadJson: string;
  processedAt: Date | null;
};

function createStatefulPaymentDb(opts: {
  order?: MockOrder;
  payment?: MockPayment;
  address?: { fullName: string } | null;
  orderItems?: { variantId: number; quantity: number }[];
  events?: MockEvent[];
  refunds?: {
    id: number;
    publicId: string;
    orderId: number;
    paymentId: number;
    providerRefundId: string | null;
    amountPaise: number;
    currency: string;
    status: "pending" | "uncertain" | "processed" | "failed";
    failureReason?: string | null;
  }[];
}) {
  const state = {
    order: opts.order ? { ...opts.order } : null,
    payment: opts.payment ? { ...opts.payment } : null,
    refunds: (opts.refunds ?? []).map((r) => ({ ...r })),
    address: opts.address ?? null,
    orderItems: opts.orderItems ?? [{ variantId: 5, quantity: 1 }],
    events: (opts.events ?? []).map((e) => ({ ...e })),
    history: [] as Record<string, unknown>[],
    audits: [] as Record<string, unknown>[],
  };

  const makeDb = () => {
    const db = {
      select: () => ({
        from: (table: unknown) => ({
          where: () => {
            const getRows = () => {
              if (table === orders) return state.order ? [{ ...state.order }] : [];
              if (table === payments) return state.payment ? [{ ...state.payment }] : [];
              if (table === paymentRefunds) return state.refunds.map((r) => ({ ...r }));
              if (table === orderItems) return [...state.orderItems];
              if (table === paymentEvents) return state.events.map((e) => ({ ...e }));
              return state.address ? [state.address] : [];
            };
            return {
              orderBy: () => ({
                limit: async () => getRows(),
              }),
              limit: async () => getRows(),
              then: (resolve: (v: unknown[]) => void) => resolve(getRows()),
            };
          },
        }),
      }),
      insert: (table: unknown) => ({
        values: (vals: Record<string, unknown>) => {
          const runInsert = () => {
            if (table === orderStatusHistory) {
              state.history.push(vals);
              return [{ id: state.history.length }];
            }
            if (table === auditLogs) {
              state.audits.push(vals);
              return [{ id: state.audits.length }];
            }
            if (table === paymentEvents) {
              const dup = state.events.find(
                (e) => e.provider === vals.provider && e.providerEventId === vals.providerEventId,
              );
              if (dup) {
                const err = new Error("Duplicate entry") as Error & { code?: string };
                err.code = "ER_DUP_ENTRY";
                throw err;
              }
              const nextId = state.events.length + 1;
              state.events.push({
                id: nextId,
                provider: String(vals.provider),
                providerEventId: String(vals.providerEventId),
                eventType: String(vals.eventType),
                status: (vals.status as MockEvent["status"]) ?? "received",
                attempts: Number(vals.attempts ?? 0),
                lockedAt: (vals.lockedAt as Date | null) ?? null,
                lastError: (vals.lastError as string | null) ?? null,
                paymentId: null,
                orderId: null,
                payloadJson: String(vals.payloadJson ?? "{}"),
                processedAt: null,
              });
              return [{ id: nextId }];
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
            if (table === payments && state.payment) {
              if (state.payment.status === "refunded") return [{ affectedRows: 0 }];
              if (state.payment.status === "captured" && vals.status !== "refunded") return [{ affectedRows: 0 }];
              Object.assign(state.payment, vals);
              return [{ affectedRows: 1 }];
            }
            if (table === orders && state.order) {
              if (state.order.paymentStatus === "refunded") return [{ affectedRows: 0 }];
              if (
                state.order.paymentStatus === "paid" &&
                vals.paymentStatus !== undefined &&
                vals.paymentStatus !== "paid" &&
                vals.paymentStatus !== "refunded"
              ) {
                return [{ affectedRows: 0 }];
              }
              Object.assign(state.order, vals);
              return [{ affectedRows: 1 }];
            }
            if (table === paymentRefunds && state.refunds.length > 0) {
              const target = state.refunds[state.refunds.length - 1]!;
              if (target.status === "processed") {
                return [{ affectedRows: 0 }];
              }
              Object.assign(target, vals);
              return [{ affectedRows: 1 }];
            }
            if (table === paymentEvents && state.events.length > 0) {
              const target = state.events[state.events.length - 1]!;
              if (vals.status === "processing") {
                const leaseCutoff = Date.now() - 5 * 60_000;
                const isClaimable =
                  target.status === "received" ||
                  target.status === "failed" ||
                  (target.status === "processing" &&
                    target.lockedAt !== null &&
                    target.lockedAt.getTime() <= leaseCutoff);
                if (!isClaimable) {
                  return [{ affectedRows: 0 }];
                }
              }
              Object.assign(target, {
                ...vals,
                attempts: typeof vals.attempts === "object" ? target.attempts + 1 : (vals.attempts ?? target.attempts),
              });
              return [{ affectedRows: 1 }];
            }
            return [{ affectedRows: 0 }];
          },
        }),
      }),
      transaction: async <T>(fn: (tx: unknown) => Promise<T>) => fn(makeDb()),
    };
    return db;
  };

  return { db: makeDb(), state };
}

describe("Razorpay signature helpers", () => {
  beforeEach(() => {
    process.env.RAZORPAY_KEY_ID = "rzp_test_123456";
    process.env.RAZORPAY_KEY_SECRET = "test_secret_abc";
    process.env.RAZORPAY_WEBHOOK_SECRET = "whsec_test_xyz";
    process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID = "rzp_test_123456";
  });

  it("verifies valid checkout signature and rejects tampered signature", () => {
    const sig = createHmac("sha256", "test_secret_abc")
      .update("order_RZP1|pay_RZP1", "utf8")
      .digest("hex");

    expect(
      verifyRazorpayCheckoutSignature({
        razorpayOrderId: "order_RZP1",
        razorpayPaymentId: "pay_RZP1",
        razorpaySignature: sig,
      }),
    ).toBe(true);

    expect(
      verifyRazorpayCheckoutSignature({
        razorpayOrderId: "order_RZP1",
        razorpayPaymentId: "pay_RZP1",
        razorpaySignature: "0".repeat(64),
      }),
    ).toBe(false);
  });

  it("verifies valid webhook signature and throws AuthenticationError on invalid/missing", () => {
    const body = JSON.stringify({ event: "payment.captured" });
    const sig = createHmac("sha256", "whsec_test_xyz").update(body, "utf8").digest("hex");

    expect(() => verifyRazorpayWebhookSignature(body, sig)).not.toThrow();
    expect(() => verifyRazorpayWebhookSignature(body, null)).toThrow(AuthenticationError);
    expect(() => verifyRazorpayWebhookSignature(body, "bad_sig")).toThrow(AuthenticationError);
  });
});

describe("Razorpay payment service — Stage 1 durable capture & corrective checks", () => {
  const token = "guest-token-1234567890";

  const makeOrder = (overrides: Partial<MockOrder> = {}): MockOrder => ({
    id: 10,
    publicId: "ORD1",
    orderNumber: "FZC-20261225-ABC123",
    trackingTokenHash: sha256Hex(token),
    userId: null,
    guestEmail: "buyer@example.com",
    guestPhone: "9876543210",
    status: "pending_payment",
    paymentStatus: "pending",
    currency: "INR",
    totalPaise: 44800,
    reservationExpiresAt: new Date(Date.now() + 600_000),
    ...overrides,
  });

  const makePayment = (overrides: Partial<MockPayment> = {}): MockPayment => ({
    id: 20,
    orderId: 10,
    provider: "razorpay",
    providerOrderId: "order_RZP999",
    providerPaymentId: null,
    amountPaise: 44800,
    currency: "INR",
    status: "created",
    capturedAt: null,
    ...overrides,
  });

  beforeEach(() => {
    vi.clearAllMocks();
    process.env.RAZORPAY_KEY_ID = "rzp_test_123456";
    process.env.RAZORPAY_KEY_SECRET = "test_secret_abc";
    process.env.RAZORPAY_WEBHOOK_SECRET = "whsec_test_xyz";
    process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID = "rzp_test_123456";
    mockCommitOrderReservationsInTx.mockResolvedValue(1);
    mockReleaseOrderReservationsInTx.mockResolvedValue(1);
  });

  it("reuses existing pending Razorpay order without calling Razorpay API again", async () => {
    const { db } = createStatefulPaymentDb({
      order: makeOrder(),
      payment: makePayment({ providerOrderId: "order_Existing123" }),
      address: { fullName: "Test Buyer" },
    });

    const result = await createRazorpayOrderForAppOrder(
      { orderNumber: "FZC-20261225-ABC123", trackingToken: token },
      db as never,
    );

    expect(result.razorpayOrderId).toBe("order_Existing123");
    expect(result.amountPaise).toBe(44800);
    expect(mockCreateRazorpayOrder).not.toHaveBeenCalled();
  });

  it("records normal captured payment, commits inventory, and confirms order", async () => {
    const { db, state } = createStatefulPaymentDb({
      order: makeOrder(),
      payment: makePayment(),
    });
    const sig = createHmac("sha256", "test_secret_abc").update("order_RZP999|pay_RZP999", "utf8").digest("hex");
    mockFetchRazorpayPayment.mockResolvedValueOnce({
      id: "pay_RZP999",
      entity: "payment",
      amount: 44800,
      currency: "INR",
      status: "captured",
      order_id: "order_RZP999",
    });

    const res = await verifyRazorpayPaymentForOrder(
      {
        orderNumber: "FZC-20261225-ABC123",
        trackingToken: token,
        razorpayOrderId: "order_RZP999",
        razorpayPaymentId: "pay_RZP999",
        razorpaySignature: sig,
      },
      db as never,
    );

    expect(res).toEqual({
      orderNumber: "FZC-20261225-ABC123",
      status: "confirmed",
      paymentStatus: "paid",
      alreadyProcessed: false,
    });
    expect(state.payment?.status).toBe("captured");
    expect(state.payment?.capturedAt).toBeInstanceOf(Date);
    expect(state.order?.status).toBe("confirmed");
    expect(state.order?.paymentStatus).toBe("paid");
    expect(mockCommitOrderReservationsInTx).toHaveBeenCalledTimes(1);
  });

  it("keeps authorized-only payment as authorized without marking paid or confirming order", async () => {
    const { db, state } = createStatefulPaymentDb({
      order: makeOrder(),
      payment: makePayment(),
    });
    const sig = createHmac("sha256", "test_secret_abc").update("order_RZP999|pay_AUTH1", "utf8").digest("hex");
    mockFetchRazorpayPayment.mockResolvedValueOnce({
      id: "pay_AUTH1",
      entity: "payment",
      amount: 44800,
      currency: "INR",
      status: "authorized",
      order_id: "order_RZP999",
    });

    const res = await verifyRazorpayPaymentForOrder(
      {
        orderNumber: "FZC-20261225-ABC123",
        trackingToken: token,
        razorpayOrderId: "order_RZP999",
        razorpayPaymentId: "pay_AUTH1",
        razorpaySignature: sig,
      },
      db as never,
    );

    expect(res).toEqual({
      orderNumber: "FZC-20261225-ABC123",
      status: "pending_payment",
      paymentStatus: "authorized",
      alreadyProcessed: false,
    });
    expect(state.payment?.status).toBe("authorized");
    expect(state.order?.paymentStatus).toBe("authorized");
    expect(state.order?.status).toBe("pending_payment");
    expect(mockCommitOrderReservationsInTx).not.toHaveBeenCalled();
  });

  it("durably preserves captured payment and escalates to payment_review when reservation expired", async () => {
    const { db, state } = createStatefulPaymentDb({
      order: makeOrder(),
      payment: makePayment(),
    });
    const sig = createHmac("sha256", "test_secret_abc").update("order_RZP999|pay_LATE1", "utf8").digest("hex");
    mockFetchRazorpayPayment.mockResolvedValueOnce({
      id: "pay_LATE1",
      entity: "payment",
      amount: 44800,
      currency: "INR",
      status: "captured",
      order_id: "order_RZP999",
    });
    mockCommitOrderReservationsInTx.mockRejectedValueOnce(
      new ConflictError("Order reservation has expired and cannot be confirmed."),
    );

    const res = await verifyRazorpayPaymentForOrder(
      {
        orderNumber: "FZC-20261225-ABC123",
        trackingToken: token,
        razorpayOrderId: "order_RZP999",
        razorpayPaymentId: "pay_LATE1",
        razorpaySignature: sig,
      },
      db as never,
    );

    expect(res).toEqual({
      orderNumber: "FZC-20261225-ABC123",
      status: "payment_review",
      paymentStatus: "paid",
      alreadyProcessed: false,
    });
    expect(state.payment?.status).toBe("captured");
    expect(state.payment?.providerPaymentId).toBe("pay_LATE1");
    expect(state.order?.paymentStatus).toBe("paid");
    expect(state.order?.status).toBe("payment_review");
    expect(mockReleaseOrderReservationsInTx).toHaveBeenCalledTimes(1);
  });

  it("durably preserves late webhook capture when order was already cancelled by cleanup", async () => {
    const { db, state } = createStatefulPaymentDb({
      order: makeOrder({ status: "cancelled", paymentStatus: "failed" }),
      payment: makePayment(),
    });
    const body = JSON.stringify({
      event: "payment.captured",
      id: "evt_late_cancel",
      payload: {
        payment: {
          entity: {
            id: "pay_LATE_CANCEL",
            order_id: "order_RZP999",
            amount: 44800,
            currency: "INR",
            status: "captured",
          },
        },
      },
    });
    const sig = createHmac("sha256", "whsec_test_xyz").update(body, "utf8").digest("hex");

    const res = await processRazorpayWebhook({ rawBody: body, signature: sig }, db as never);

    expect(res).toEqual({ received: true, duplicate: false, eventType: "payment.captured" });
    expect(state.payment?.status).toBe("captured");
    expect(state.payment?.providerPaymentId).toBe("pay_LATE_CANCEL");
    expect(state.order?.paymentStatus).toBe("paid");
    expect(state.order?.status).toBe("payment_review");
    expect(state.events[0]?.status).toBe("processed");
  });

  it("records sanitized mismatch evidence in admin audit_logs (never customer order_status_history) on verify & webhook", async () => {
    const sig = createHmac("sha256", "test_secret_abc").update("order_RZP999|pay_MISMATCH", "utf8").digest("hex");

    const cases = [
      {
        payment: { id: "pay_MISMATCH", entity: "payment", amount: 100, currency: "INR", status: "captured", order_id: "order_RZP999" },
        expectedCategory: "amount_mismatch",
      },
      {
        payment: { id: "pay_MISMATCH", entity: "payment", amount: 44800, currency: "USD", status: "captured", order_id: "order_RZP999" },
        expectedCategory: "currency_mismatch",
      },
      {
        payment: { id: "pay_MISMATCH", entity: "payment", amount: 44800, currency: "INR", status: "captured", order_id: "order_OTHER" },
        expectedCategory: "provider_order_id_mismatch",
      },
    ] as const;

    for (const c of cases) {
      const { db, state } = createStatefulPaymentDb({
        order: makeOrder(),
        payment: makePayment(),
      });
      mockFetchRazorpayPayment.mockResolvedValueOnce(c.payment);

      await expect(
        verifyRazorpayPaymentForOrder(
          {
            orderNumber: "FZC-20261225-ABC123",
            trackingToken: token,
            razorpayOrderId: "order_RZP999",
            razorpayPaymentId: "pay_MISMATCH",
            razorpaySignature: sig,
          },
          db as never,
        ),
      ).rejects.toThrow(ConflictError);

      expect(state.payment?.status).toBe("created");
      expect(state.order?.paymentStatus).toBe("pending");
      expect(state.order?.status).toBe("pending_payment");
      expect(state.history).toHaveLength(0); // Never leaked to customer-facing orderStatusHistory
      expect(state.audits).toHaveLength(1);
      expect(state.audits[0]?.action).toBe("payment.mismatch_detected");
      expect(state.audits[0]?.entityType).toBe("order");
      expect(state.audits[0]?.entityId).toBe("ORD1");

      const meta = JSON.parse(String(state.audits[0]?.metadataJson)) as Record<string, unknown>;
      expect(meta).toMatchObject({
        source: "verify",
        mismatchCategory: c.expectedCategory,
        internalOrderId: 10,
        providerPaymentId: "pay_MISMATCH",
        observedAmountPaise: c.payment.amount,
        observedCurrency: c.payment.currency,
        observedProviderOrderId: c.payment.order_id,
      });
      expect(JSON.stringify(meta)).not.toContain("test_secret_abc");
    }

    // Webhook mismatch path
    const { db: whDb, state: whState } = createStatefulPaymentDb({
      order: makeOrder(),
      payment: makePayment(),
    });
    const whBody = JSON.stringify({
      event: "payment.captured",
      id: "evt_mismatch_1",
      payload: {
        payment: {
          entity: {
            id: "pay_WH_MISMATCH",
            order_id: "order_RZP999",
            amount: 100,
            currency: "INR",
            status: "captured",
          },
        },
      },
    });
    const whSig = createHmac("sha256", "whsec_test_xyz").update(whBody, "utf8").digest("hex");

    await expect(processRazorpayWebhook({ rawBody: whBody, signature: whSig }, whDb as never)).rejects.toThrow(
      ConflictError,
    );
    expect(whState.history).toHaveLength(0);
    expect(whState.audits).toHaveLength(1);
    const whMeta = JSON.parse(String(whState.audits[0]?.metadataJson)) as Record<string, unknown>;
    expect(whMeta).toMatchObject({
      source: "webhook",
      mismatchCategory: "amount_mismatch",
      providerPaymentId: "pay_WH_MISMATCH",
      observedAmountPaise: 100,
      webhookEventType: "payment.captured",
    });
  });

  it("enforces paymentEntity.status === 'captured' on payment.captured/order.paid when status is present, while allowing omitted status", async () => {
    // 1. Non-captured status ("authorized") on payment.captured event -> rejected, NOT captured/paid
    const { db: db1, state: s1 } = createStatefulPaymentDb({
      order: makeOrder(),
      payment: makePayment(),
    });
    const badBody = JSON.stringify({
      event: "payment.captured",
      id: "evt_non_cap",
      payload: {
        payment: {
          entity: {
            id: "pay_AUTH_ONLY",
            order_id: "order_RZP999",
            amount: 44800,
            currency: "INR",
            status: "authorized",
          },
        },
      },
    });
    const badSig = createHmac("sha256", "whsec_test_xyz").update(badBody, "utf8").digest("hex");
    await expect(processRazorpayWebhook({ rawBody: badBody, signature: badSig }, db1 as never)).rejects.toThrow(
      ConflictError,
    );
    expect(s1.payment?.status).toBe("created");
    expect(s1.order?.paymentStatus).toBe("pending");
    expect(s1.events[0]?.status).toBe("failed");

    // 2. Omitted status on order.paid event -> compatibility preserved, captured/confirmed
    const { db: db2, state: s2 } = createStatefulPaymentDb({
      order: makeOrder(),
      payment: makePayment(),
    });
    const omittedBody = JSON.stringify({
      event: "order.paid",
      id: "evt_omitted_status",
      payload: {
        payment: {
          entity: {
            id: "pay_OMIT_STATUS",
            order_id: "order_RZP999",
            amount: 44800,
            currency: "INR",
          },
        },
      },
    });
    const omittedSig = createHmac("sha256", "whsec_test_xyz").update(omittedBody, "utf8").digest("hex");
    const res = await processRazorpayWebhook({ rawBody: omittedBody, signature: omittedSig }, db2 as never);
    expect(res).toEqual({ received: true, duplicate: false, eventType: "order.paid" });
    expect(s2.payment?.status).toBe("captured");
    expect(s2.order?.status).toBe("confirmed");
  });

  it("never downgrades captured or refunded state on out-of-order authorized/failed/captured webhooks", async () => {
    // 1. Captured order rejects authorized/failed downgrades
    const { db: capDb, state: capState } = createStatefulPaymentDb({
      order: makeOrder({ status: "confirmed", paymentStatus: "paid" }),
      payment: makePayment({ status: "captured", providerPaymentId: "pay_CAP1" }),
    });
    for (const [idx, eventName] of ["payment.authorized", "payment.failed"].entries()) {
      const body = JSON.stringify({
        event: eventName,
        id: `evt_cap_ooo_${idx}`,
        payload: {
          payment: {
            entity: {
              id: "pay_CAP1",
              order_id: "order_RZP999",
              amount: 44800,
              currency: "INR",
              status: eventName === "payment.authorized" ? "authorized" : "failed",
            },
          },
        },
      });
      const sig = createHmac("sha256", "whsec_test_xyz").update(body, "utf8").digest("hex");
      await processRazorpayWebhook({ rawBody: body, signature: sig }, capDb as never);
      expect(capState.payment?.status).toBe("captured");
      expect(capState.order?.paymentStatus).toBe("paid");
      expect(capState.order?.status).toBe("confirmed");
    }

    // 2. Refunded order rejects authorized/failed/captured downgrades
    const { db: refDb, state: refState } = createStatefulPaymentDb({
      order: makeOrder({ status: "refunded", paymentStatus: "refunded" }),
      payment: makePayment({ status: "refunded", providerPaymentId: "pay_REF1" }),
    });
    for (const [idx, eventName] of ["payment.authorized", "payment.failed", "payment.captured"].entries()) {
      const body = JSON.stringify({
        event: eventName,
        id: `evt_ref_ooo_${idx}`,
        payload: {
          payment: {
            entity: {
              id: "pay_REF1",
              order_id: "order_RZP999",
              amount: 44800,
              currency: "INR",
              status: eventName === "payment.authorized" ? "authorized" : eventName === "payment.failed" ? "failed" : "captured",
            },
          },
        },
      });
      const sig = createHmac("sha256", "whsec_test_xyz").update(body, "utf8").digest("hex");
      await processRazorpayWebhook({ rawBody: body, signature: sig }, refDb as never);
      expect(refState.payment?.status).toBe("refunded");
      expect(refState.order?.paymentStatus).toBe("refunded");
      expect(refState.order?.status).toBe("refunded");
    }
  });

  it("reclaims expired processing leases and rejects concurrent active lease claims (affectedRows === 0)", async () => {
    const body = JSON.stringify({
      event: "payment.captured",
      id: "evt_lease_test",
      payload: {
        payment: {
          entity: {
            id: "pay_LEASE1",
            order_id: "order_RZP999",
            amount: 44800,
            currency: "INR",
            status: "captured",
          },
        },
      },
    });
    const sig = createHmac("sha256", "whsec_test_xyz").update(body, "utf8").digest("hex");

    // 1. Active processing lease (1 minute old) -> concurrent claim rejected with ConflictError
    const { db: activeDb, state: activeState } = createStatefulPaymentDb({
      order: makeOrder(),
      payment: makePayment(),
      events: [
        {
          id: 1,
          provider: "razorpay",
          providerEventId: "evt_lease_test",
          eventType: "payment.captured",
          status: "processing",
          attempts: 1,
          lockedAt: new Date(Date.now() - 60_000),
          lastError: null,
          paymentId: null,
          orderId: null,
          payloadJson: body,
          processedAt: null,
        },
      ],
    });
    await expect(processRazorpayWebhook({ rawBody: body, signature: sig }, activeDb as never)).rejects.toThrow(
      ConflictError,
    );
    expect(activeState.order?.status).toBe("pending_payment");

    // 2. Expired processing lease (6 minutes old) -> reclaimed and processed
    const { db: expiredDb, state: expiredState } = createStatefulPaymentDb({
      order: makeOrder(),
      payment: makePayment(),
      events: [
        {
          id: 1,
          provider: "razorpay",
          providerEventId: "evt_lease_test",
          eventType: "payment.captured",
          status: "processing",
          attempts: 1,
          lockedAt: new Date(Date.now() - 6 * 60_000),
          lastError: null,
          paymentId: null,
          orderId: null,
          payloadJson: body,
          processedAt: null,
        },
      ],
    });
    const res = await processRazorpayWebhook({ rawBody: body, signature: sig }, expiredDb as never);
    expect(res).toEqual({ received: true, duplicate: false, eventType: "payment.captured" });
    expect(expiredState.events[0]?.status).toBe("processed");
    expect(expiredState.events[0]?.attempts).toBe(2);
    expect(expiredState.order?.status).toBe("confirmed");
  });

  it("recovers cleanly when a crash occurs after durable Tx 1 capture and before Tx 2 inventory commitment", async () => {
    const body = JSON.stringify({
      event: "payment.captured",
      id: "evt_crash_recovery",
      payload: {
        payment: {
          entity: {
            id: "pay_CRASH1",
            order_id: "order_RZP999",
            amount: 44800,
            currency: "INR",
            status: "captured",
          },
        },
      },
    });
    const sig = createHmac("sha256", "whsec_test_xyz").update(body, "utf8").digest("hex");
    const { db, state } = createStatefulPaymentDb({
      order: makeOrder(),
      payment: makePayment(),
    });

    // Simulate transient crash inside Tx 2 after Tx 1 already persisted capture
    mockCommitOrderReservationsInTx.mockRejectedValueOnce(new Error("Transient DB connection lost"));

    await expect(processRazorpayWebhook({ rawBody: body, signature: sig }, db as never)).rejects.toThrow(
      /Transient DB connection lost/,
    );

    // Durable Tx 1 capture is preserved despite Tx 2 failure
    expect(state.payment?.status).toBe("captured");
    expect(state.payment?.providerPaymentId).toBe("pay_CRASH1");
    expect(state.order?.paymentStatus).toBe("paid");
    expect(state.order?.status).toBe("pending_payment");
    expect(state.events[0]?.status).toBe("failed");

    // Retry succeeds: Tx 1 is idempotent no-op and Tx 2 commits inventory -> confirmed
    mockCommitOrderReservationsInTx.mockResolvedValueOnce(1);
    const retryRes = await processRazorpayWebhook({ rawBody: body, signature: sig }, db as never);
    expect(retryRes).toEqual({ received: true, duplicate: false, eventType: "payment.captured" });
    expect(state.order?.status).toBe("confirmed");
    expect(state.events[0]?.status).toBe("processed");
    expect(state.events[0]?.attempts).toBe(2);
  });

  it("handles duplicate processed webhooks and duplicate verify calls idempotently", async () => {
    const processedBody = JSON.stringify({ event: "payment.captured", id: "evt_done" });
    const processedSig = createHmac("sha256", "whsec_test_xyz").update(processedBody, "utf8").digest("hex");
    const { db: db1 } = createStatefulPaymentDb({
      events: [
        {
          id: 1,
          provider: "razorpay",
          providerEventId: "evt_done",
          eventType: "payment.captured",
          status: "processed",
          attempts: 1,
          lockedAt: new Date(),
          lastError: null,
          paymentId: 20,
          orderId: 10,
          payloadJson: processedBody,
          processedAt: new Date(),
        },
      ],
    });
    expect(await processRazorpayWebhook({ rawBody: processedBody, signature: processedSig }, db1 as never)).toEqual({
      received: true,
      duplicate: true,
      eventType: "payment.captured",
    });

    const { db: db2 } = createStatefulPaymentDb({
      order: makeOrder({ status: "confirmed", paymentStatus: "paid" }),
      payment: makePayment({ status: "captured", providerPaymentId: "pay_RZP999" }),
    });
    const sig = createHmac("sha256", "test_secret_abc").update("order_RZP999|pay_RZP999", "utf8").digest("hex");
    mockFetchRazorpayPayment.mockResolvedValueOnce({
      id: "pay_RZP999",
      entity: "payment",
      amount: 44800,
      currency: "INR",
      status: "captured",
      order_id: "order_RZP999",
    });

    expect(
      await verifyRazorpayPaymentForOrder(
        {
          orderNumber: "FZC-20261225-ABC123",
          trackingToken: token,
          razorpayOrderId: "order_RZP999",
          razorpayPaymentId: "pay_RZP999",
          razorpaySignature: sig,
        },
        db2 as never,
      ),
    ).toEqual({
      orderNumber: "FZC-20261225-ABC123",
      status: "confirmed",
      paymentStatus: "paid",
      alreadyProcessed: true,
    });
    expect(mockCommitOrderReservationsInTx).not.toHaveBeenCalled();
  });

  it("processes refund.processed and refund.failed webhooks idempotently", async () => {
    const { db, state } = createStatefulPaymentDb({
      order: makeOrder({ status: "payment_review", paymentStatus: "paid" }),
      payment: makePayment({ status: "captured", providerPaymentId: "pay_CAP1" }),
      refunds: [
        {
          id: 1,
          publicId: "REF_1",
          orderId: 10,
          paymentId: 20,
          providerRefundId: null,
          amountPaise: 44800,
          currency: "INR",
          status: "uncertain",
        },
      ],
    });

    const failBody = JSON.stringify({
      event: "refund.failed",
      id: "evt_ref_fail",
      payload: {
        refund: {
          entity: {
            id: "rfnd_FAIL1",
            payment_id: "pay_CAP1",
            amount: 44800,
            currency: "INR",
            status: "failed",
            notes: { refundPublicId: "REF_1" },
          },
        },
      },
    });
    const failSig = createHmac("sha256", "whsec_test_xyz").update(failBody, "utf8").digest("hex");
    await processRazorpayWebhook({ rawBody: failBody, signature: failSig }, db as never);
    expect(state.refunds[0]?.status).toBe("failed");
    expect(state.payment?.status).toBe("captured");
    expect(state.order?.paymentStatus).toBe("paid");

    state.refunds[0]!.status = "pending";
    const procBody = JSON.stringify({
      event: "refund.processed",
      id: "evt_ref_proc",
      payload: {
        refund: {
          entity: {
            id: "rfnd_PROC1",
            payment_id: "pay_CAP1",
            amount: 44800,
            currency: "INR",
            status: "processed",
            notes: { refundPublicId: "REF_1" },
          },
        },
      },
    });
    const procSig = createHmac("sha256", "whsec_test_xyz").update(procBody, "utf8").digest("hex");
    await processRazorpayWebhook({ rawBody: procBody, signature: procSig }, db as never);
    expect(state.refunds[0]?.status).toBe("processed");
    expect(state.payment?.status).toBe("refunded");
    expect(state.order?.paymentStatus).toBe("refunded");
    expect(state.order?.status).toBe("refunded");

    // Duplicate delivery is ignored
    const dup = await processRazorpayWebhook({ rawBody: procBody, signature: procSig }, db as never);
    expect(dup.duplicate).toBe(true);

    // Out-of-order refund.failed after refund.processed cannot regress state
    const lateFailBody = JSON.stringify({
      event: "refund.failed",
      id: "evt_ref_late_fail",
      payload: {
        refund: {
          entity: {
            id: "rfnd_PROC1",
            payment_id: "pay_CAP1",
            amount: 44800,
            currency: "INR",
            status: "failed",
            notes: { refundPublicId: "REF_1" },
          },
        },
      },
    });
    const lateFailSig = createHmac("sha256", "whsec_test_xyz").update(lateFailBody, "utf8").digest("hex");
    await processRazorpayWebhook({ rawBody: lateFailBody, signature: lateFailSig }, db as never);
    expect(state.refunds[0]?.status).toBe("processed");
    expect(state.payment?.status).toBe("refunded");
    expect(state.order?.paymentStatus).toBe("refunded");
  });

  it("rejects refund amount/currency mismatch and refund webhook payment_id mismatch without changing state", async () => {
    // 1. Amount mismatch on refund.processed
    const { db: db1, state: s1 } = createStatefulPaymentDb({
      order: makeOrder({ status: "payment_review", paymentStatus: "paid" }),
      payment: makePayment({ status: "captured", providerPaymentId: "pay_CAP1" }),
      refunds: [
        {
          id: 1,
          publicId: "REF_AMT",
          orderId: 10,
          paymentId: 20,
          providerRefundId: null,
          amountPaise: 44800,
          currency: "INR",
          status: "pending",
        },
      ],
    });
    const badAmtBody = JSON.stringify({
      event: "refund.processed",
      id: "evt_ref_bad_amt",
      payload: {
        refund: {
          entity: {
            id: "rfnd_BAD_AMT",
            payment_id: "pay_CAP1",
            amount: 10000,
            currency: "INR",
            status: "processed",
            notes: { refundPublicId: "REF_AMT" },
          },
        },
      },
    });
    const badAmtSig = createHmac("sha256", "whsec_test_xyz").update(badAmtBody, "utf8").digest("hex");
    await expect(processRazorpayWebhook({ rawBody: badAmtBody, signature: badAmtSig }, db1 as never)).rejects.toThrow(
      ConflictError,
    );
    expect(s1.refunds[0]?.status).toBe("pending");
    expect(s1.payment?.status).toBe("captured");
    expect(s1.order?.paymentStatus).toBe("paid");

    // 2. Payment ID mismatch on refund.processed -> audit_logs mismatch recorded, state untouched
    const { db: db2, state: s2 } = createStatefulPaymentDb({
      order: makeOrder({ status: "payment_review", paymentStatus: "paid" }),
      payment: makePayment({ status: "captured", providerPaymentId: "pay_CAP1" }),
      refunds: [
        {
          id: 1,
          publicId: "REF_PAY_MM",
          orderId: 10,
          paymentId: 20,
          providerRefundId: "rfnd_MM1",
          amountPaise: 44800,
          currency: "INR",
          status: "pending",
        },
      ],
    });
    const badPayBody = JSON.stringify({
      event: "refund.processed",
      id: "evt_ref_bad_pay",
      payload: {
        refund: {
          entity: {
            id: "rfnd_MM1",
            payment_id: "pay_OTHER",
            amount: 44800,
            currency: "INR",
            status: "processed",
          },
        },
      },
    });
    const badPaySig = createHmac("sha256", "whsec_test_xyz").update(badPayBody, "utf8").digest("hex");
    await expect(processRazorpayWebhook({ rawBody: badPayBody, signature: badPaySig }, db2 as never)).rejects.toThrow(
      ConflictError,
    );
    expect(s2.refunds[0]?.status).toBe("pending");
    expect(s2.payment?.status).toBe("captured");
    expect(s2.audits).toHaveLength(1);
    expect(JSON.parse(String(s2.audits[0]?.metadataJson))).toMatchObject({
      mismatchCategory: "refund_payment_id_mismatch",
      providerPaymentId: "pay_OTHER",
    });

    // 3. Omitted payment_id preserves compatibility
    const { db: db3, state: s3 } = createStatefulPaymentDb({
      order: makeOrder({ status: "payment_review", paymentStatus: "paid" }),
      payment: makePayment({ status: "captured", providerPaymentId: "pay_CAP1" }),
      refunds: [
        {
          id: 1,
          publicId: "REF_NO_PAY",
          orderId: 10,
          paymentId: 20,
          providerRefundId: "rfnd_NP1",
          amountPaise: 44800,
          currency: "INR",
          status: "pending",
        },
      ],
    });
    const noPayBody = JSON.stringify({
      event: "refund.processed",
      id: "evt_ref_no_pay",
      payload: {
        refund: {
          entity: {
            id: "rfnd_NP1",
            amount: 44800,
            currency: "INR",
            status: "processed",
          },
        },
      },
    });
    const noPaySig = createHmac("sha256", "whsec_test_xyz").update(noPayBody, "utf8").digest("hex");
    await processRazorpayWebhook({ rawBody: noPayBody, signature: noPaySig }, db3 as never);
    expect(s3.refunds[0]?.status).toBe("processed");
    expect(s3.order?.status).toBe("refunded");
  });
});
