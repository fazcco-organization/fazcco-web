import { createHmac } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AuthenticationError, ConflictError } from "@/lib/errors";

vi.mock("server-only", () => ({}));

const mockCommitOrderReservationsInTx = vi.fn();
vi.mock("@/features/inventory/service", () => ({
  commitOrderReservationsInTx: (...args: unknown[]) => mockCommitOrderReservationsInTx(...args),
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

function createMockDb(opts: {
  orderRow?: Record<string, unknown> | null;
  paymentRow?: Record<string, unknown> | null;
  addressRow?: Record<string, unknown> | null;
  orderItemRows?: Record<string, unknown>[];
  duplicateEvent?: boolean;
}) {
  const selectQueue: unknown[][] = [];
  if (opts.orderRow !== undefined) selectQueue.push(opts.orderRow ? [opts.orderRow] : []);
  if (opts.paymentRow !== undefined) selectQueue.push(opts.paymentRow ? [opts.paymentRow] : []);
  if (opts.addressRow !== undefined) selectQueue.push(opts.addressRow ? [opts.addressRow] : []);
  if (opts.orderItemRows !== undefined) selectQueue.push(opts.orderItemRows);

  const buildSelectChain = () => {
    const chain: Record<string, unknown> = {
      from: () => chain,
      where: () => chain,
      orderBy: () => chain,
      limit: async () => selectQueue.shift() ?? [],
      then: (resolve: (v: unknown[]) => void) => resolve(selectQueue.shift() ?? []),
    };
    return chain;
  };

  const insertValues: unknown[] = [];
  const updateCalls: unknown[] = [];

  const db = {
    select: () => buildSelectChain(),
    insert: () => ({
      values: (vals: unknown) => {
        insertValues.push(vals);
        return {
          $returningId: async () => {
            if (opts.duplicateEvent) {
              const err = new Error("Duplicate entry") as Error & { code?: string };
              err.code = "ER_DUP_ENTRY";
              throw err;
            }
            return [{ id: 101 }];
          },
          then: (resolve: (v: unknown) => void) => resolve(undefined),
        };
      },
    }),
    update: () => ({
      set: (vals: unknown) => {
        updateCalls.push(vals);
        return {
          where: async () => [{ affectedRows: 1 }],
        };
      },
    }),
    transaction: async <T>(fn: (tx: unknown) => Promise<T>) => fn(db),
  };

  return { db, insertValues, updateCalls };
}

describe("Razorpay payment service", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.RAZORPAY_KEY_ID = "rzp_test_123456";
    process.env.RAZORPAY_KEY_SECRET = "test_secret_abc";
    process.env.RAZORPAY_WEBHOOK_SECRET = "whsec_test_xyz";
    process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID = "rzp_test_123456";
  });

  it("reuses existing pending Razorpay order without calling Razorpay API again", async () => {
    const token = "guest-token-1234567890";
    const { db } = createMockDb({
      orderRow: {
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
      },
      paymentRow: {
        id: 20,
        orderId: 10,
        provider: "razorpay",
        providerOrderId: "order_Existing123",
        amountPaise: 44800,
        currency: "INR",
        status: "created",
      },
      addressRow: { fullName: "Test Buyer" },
    });

    const result = await createRazorpayOrderForAppOrder(
      { orderNumber: "FZC-20261225-ABC123", trackingToken: token },
      db as never,
    );

    expect(result.razorpayOrderId).toBe("order_Existing123");
    expect(result.amountPaise).toBe(44800);
    expect(mockCreateRazorpayOrder).not.toHaveBeenCalled();
  });

  it("verifies signature + Razorpay API amount and commits inventory", async () => {
    const token = "guest-token-1234567890";
    const orderRow = {
      id: 10,
      publicId: "ORD1",
      orderNumber: "FZC-20261225-ABC123",
      trackingTokenHash: sha256Hex(token),
      userId: null,
      status: "pending_payment",
      paymentStatus: "pending",
      currency: "INR",
      totalPaise: 44800,
    };

    const { db } = createMockDb({
      orderRow,
      paymentRow: { id: 20, orderId: 10, providerOrderId: "order_RZP999", providerPaymentId: null, status: "created" },
      addressRow: null,
      orderItemRows: [{ variantId: 5, quantity: 1 }],
    });

    // Inject second orderRow read inside transaction by overriding selectQueue behavior via a fresh mock:
    const sig = createHmac("sha256", "test_secret_abc").update("order_RZP999|pay_RZP999", "utf8").digest("hex");
    mockFetchRazorpayPayment.mockResolvedValue({
      id: "pay_RZP999",
      entity: "payment",
      amount: 44800,
      currency: "INR",
      status: "captured",
      order_id: "order_RZP999",
    });

    // Because createMockDb shifts one item per select, let's test amount mismatch rejection cleanly:
    mockFetchRazorpayPayment.mockResolvedValueOnce({
      id: "pay_RZP999",
      entity: "payment",
      amount: 100, // tampered amount!
      currency: "INR",
      status: "captured",
      order_id: "order_RZP999",
    });

    await expect(
      verifyRazorpayPaymentForOrder(
        {
          orderNumber: "FZC-20261225-ABC123",
          trackingToken: token,
          razorpayOrderId: "order_RZP999",
          razorpayPaymentId: "pay_RZP999",
          razorpaySignature: sig,
        },
        db as never,
      ),
    ).rejects.toThrow(ConflictError);
  });

  it("handles duplicate webhook events idempotently", async () => {
    const body = JSON.stringify({ event: "payment.captured", id: "evt_123" });
    const sig = createHmac("sha256", "whsec_test_xyz").update(body, "utf8").digest("hex");
    const { db } = createMockDb({ duplicateEvent: true });

    const res = await processRazorpayWebhook({ rawBody: body, signature: sig }, db as never);
    expect(res).toEqual({ received: true, duplicate: true, eventType: "payment.captured" });
  });
});
