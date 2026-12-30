import { beforeEach, describe, expect, it, vi } from "vitest";
import { sha256Hex } from "@/lib/auth/tokens";
import type { FazccoDb } from "@/lib/db";
import { orderAddresses, orders, payments } from "@/lib/db/schema";
import { AuthenticationError, ConflictError } from "@/lib/errors";
import { RazorpayOrderRejectedError, RazorpayUncertainError } from "@/lib/razorpay";

const mockCreateRazorpayOrder = vi.fn();
const mockFetchRazorpayOrdersByReceipt = vi.fn();
const mockGetServerEnv = vi.fn();

vi.mock("@/lib/env", () => ({
  getServerEnv: () => mockGetServerEnv(),
}));

vi.mock("@/lib/razorpay", async () => {
  const actual = await vi.importActual<typeof import("@/lib/razorpay")>("@/lib/razorpay");
  return {
    ...actual,
    createRazorpayOrder: (...args: unknown[]) => mockCreateRazorpayOrder(...args),
    fetchRazorpayOrdersByReceipt: (...args: unknown[]) => mockFetchRazorpayOrdersByReceipt(...args),
  };
});

import { createRazorpayOrderForAppOrder } from "./service";

type OrderRow = typeof orders.$inferSelect;
type PaymentRow = typeof payments.$inferSelect;
type AddressRow = typeof orderAddresses.$inferSelect;

function createInMemoryPaymentDb(seed: {
  orders: OrderRow[];
  payments?: PaymentRow[];
  addresses?: AddressRow[];
}) {
  const state = {
    orders: [...seed.orders],
    payments: [...(seed.payments ?? [])],
    addresses: [...(seed.addresses ?? [])],
  };
  let nextPaymentId = state.payments.reduce((m, p) => Math.max(m, p.id), 0) + 1;

  // Serialize transactions to simulate InnoDB/TiDB row locking on `orders`
  let lockChain = Promise.resolve();

  function extractParams(node: unknown): unknown[] {
    const out: unknown[] = [];
    const seen = new Set<unknown>();
    function walk(v: unknown) {
      if (!v || typeof v !== "object" || seen.has(v)) return;
      seen.add(v);
      if ("value" in v && Object.keys(v).length <= 4) {
        out.push((v as { value: unknown }).value);
      }
      if ("queryChunks" in v && Array.isArray((v as { queryChunks: unknown[] }).queryChunks)) {
        for (const c of (v as { queryChunks: unknown[] }).queryChunks) walk(c);
      }
    }
    walk(node);
    return out;
  }

  function makeExecutor() {
    return {
      select: () => ({
        from: (table: unknown) => ({
          where: (whereNode: unknown) => {
            const params = extractParams(whereNode);
            const execSelect = () => {
              if (table === orders) {
                const orderNum = params.find((p): p is string => typeof p === "string");
                return state.orders.filter((o) => (orderNum ? o.orderNumber === orderNum : true));
              }
              if (table === payments) {
                const orderId = params.find((p): p is number => typeof p === "number");
                return state.payments.filter((p) => (orderId !== undefined ? p.orderId === orderId : true));
              }
              if (table === orderAddresses) {
                const orderId = params.find((p): p is number => typeof p === "number");
                return state.addresses.filter((a) => (orderId !== undefined ? a.orderId === orderId : true));
              }
              return [];
            };
            const chain = {
              orderBy: () => ({
                limit: async (n: number) => execSelect().slice().reverse().slice(0, n),
              }),
              limit: (n: number) => {
                const rows = execSelect().slice(0, n);
                return Object.assign(Promise.resolve(rows), {
                  for: async () => rows,
                });
              },
            };
            return chain;
          },
        }),
      }),
      insert: (table: unknown) => ({
        values: async (vals: Partial<PaymentRow>) => {
          if (table === payments) {
            const id = nextPaymentId++;
            state.payments.push({
              id,
              publicId: vals.publicId ?? `pay_${id}`,
              orderId: vals.orderId!,
              provider: vals.provider ?? "razorpay",
              providerOrderId: vals.providerOrderId ?? null,
              providerPaymentId: vals.providerPaymentId ?? null,
              amountPaise: vals.amountPaise!,
              currency: vals.currency ?? "INR",
              status: vals.status ?? "created",
              failureReason: vals.failureReason ?? null,
              capturedAt: vals.capturedAt ?? null,
              createdAt: vals.createdAt ?? new Date(),
              updatedAt: vals.updatedAt ?? new Date(),
            });
            return [{ insertId: id }];
          }
          return [{ insertId: 0 }];
        },
      }),
      update: (table: unknown) => ({
        set: (patch: Partial<PaymentRow>) => ({
          where: async (whereNode: unknown) => {
            if (table === payments) {
              const params = extractParams(whereNode).filter((p): p is string => typeof p === "string");
              const pubId = params[0];
              const expectedStatus = params[1];
              const expectedFailureReason = params[2];
              const row = state.payments.find((p) => {
                if (pubId && p.publicId !== pubId) return false;
                if (expectedStatus && p.status !== expectedStatus) return false;
                if (expectedFailureReason && p.failureReason !== expectedFailureReason) return false;
                return true;
              });
              if (row) {
                Object.assign(row, patch);
                return [{ affectedRows: 1 }];
              }
              return [{ affectedRows: 0 }];
            }
            return [{ affectedRows: 0 }];
          },
        }),
      }),
      transaction: async <T>(fn: (tx: unknown) => Promise<T>): Promise<T> => {
        const prev = lockChain;
        let release!: () => void;
        lockChain = new Promise<void>((r) => {
          release = r;
        });
        await prev;
        try {
          return await fn(makeExecutor());
        } finally {
          release();
        }
      },
    };
  }

  return {
    db: makeExecutor() as unknown as FazccoDb,
    state,
  };
}

function makeOrder(overrides: Partial<OrderRow> = {}): OrderRow {
  const now = new Date();
  return {
    id: 1,
    publicId: "01ORD1",
    orderNumber: "FZC-20261230-000001",
    userId: 10,
    guestEmail: "asha@example.com",
    guestPhone: "9876543210",
    trackingTokenHash: sha256Hex("guest-secret-token-123456"),
    paymentMethod: "razorpay",
    paymentStatus: "pending",
    status: "pending_payment",
    currency: "INR",
    subtotalPaise: 49900,
    discountPaise: 0,
    shippingPaise: 0,
    taxPaise: 0,
    totalPaise: 49900,
    couponCode: null,
    reservationExpiresAt: new Date(now.getTime() + 15 * 60_000),
    shippingCourier: null,
    shippingTrackingId: null,
    shippingTrackingUrl: null,
    estimatedDeliveryAt: null,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  } as OrderRow;
}

describe("createRazorpayOrderForAppOrder concurrency, fencing & recovery", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetServerEnv.mockReturnValue({
      NEXT_PUBLIC_RAZORPAY_KEY_ID: "rzp_test_pub",
      RAZORPAY_KEY_ID: "rzp_test_pub",
      RAZORPAY_KEY_SECRET: "rzp_test_secret",
    });
  });

  it("blocks concurrent creation for the same order and only calls Razorpay once", async () => {
    const fake = createInMemoryPaymentDb({ orders: [makeOrder()] });
    let resolveProvider!: (val: { id: string }) => void;
    mockCreateRazorpayOrder.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveProvider = resolve;
        }),
    );

    const p1 = createRazorpayOrderForAppOrder(
      { orderNumber: "FZC-20261230-000001", userId: 10 },
      fake.db,
    );

    await new Promise((r) => setTimeout(r, 10));

    await expect(
      createRazorpayOrderForAppOrder({ orderNumber: "FZC-20261230-000001", userId: 10 }, fake.db),
    ).rejects.toBeInstanceOf(ConflictError);

    expect(mockCreateRazorpayOrder).toHaveBeenCalledTimes(1);

    resolveProvider({ id: "order_rzp_1" });
    const res1 = await p1;
    expect(res1.razorpayOrderId).toBe("order_rzp_1");
    expect(fake.state.payments).toHaveLength(1);
    expect(fake.state.payments[0]?.status).toBe("created");
  });

  it("fences stale R1 when R2 reclaims: R1 late completion cannot overwrite R2 or return conflicting order ID", async () => {
    const fake = createInMemoryPaymentDb({ orders: [makeOrder()] });
    let resolveR1!: (val: { id: string }) => void;
    mockCreateRazorpayOrder.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveR1 = resolve;
        }),
    );

    const p1 = createRazorpayOrderForAppOrder(
      { orderNumber: "FZC-20261230-000001", userId: 10 },
      fake.db,
    );
    await new Promise((r) => setTimeout(r, 10));

    // Age R1's claim past the 30s lease
    fake.state.payments[0]!.updatedAt = new Date(Date.now() - 60_000);

    // R2 reclaims and recovers R1's upstream order via receipt lookup
    mockFetchRazorpayOrdersByReceipt.mockResolvedValueOnce([
      {
        id: "order_rzp_winner",
        amount: 49900,
        currency: "INR",
        status: "created",
        receipt: "FZC-20261230-000001",
      },
    ]);

    const r2 = await createRazorpayOrderForAppOrder(
      { orderNumber: "FZC-20261230-000001", userId: 10 },
      fake.db,
    );
    expect(r2.razorpayOrderId).toBe("order_rzp_winner");
    expect(fake.state.payments).toHaveLength(2);
    expect(fake.state.payments[0]?.status).toBe("failed");
    expect(fake.state.payments[0]?.failureReason).toBe("stale_claim_superseded");
    expect(fake.state.payments[1]?.status).toBe("created");
    expect(fake.state.payments[1]?.providerOrderId).toBe("order_rzp_winner");

    // Now R1 resolves late with a different ID: it MUST fail with ConflictError and NOT touch R2's claim
    resolveR1({ id: "order_rzp_stale_loser" });
    await expect(p1).rejects.toBeInstanceOf(ConflictError);
    expect(fake.state.payments[1]?.providerOrderId).toBe("order_rzp_winner");
    expect(fake.state.payments[1]?.status).toBe("created");
  });

  it("prevents R1 late failure from overwriting R2's reclaimed claim", async () => {
    const fake = createInMemoryPaymentDb({ orders: [makeOrder()] });
    let rejectR1!: (err: unknown) => void;
    mockCreateRazorpayOrder.mockImplementationOnce(
      () =>
        new Promise((_, reject) => {
          rejectR1 = reject;
        }),
    );

    const p1 = createRazorpayOrderForAppOrder(
      { orderNumber: "FZC-20261230-000001", userId: 10 },
      fake.db,
    );
    await new Promise((r) => setTimeout(r, 10));
    fake.state.payments[0]!.updatedAt = new Date(Date.now() - 60_000);

    let resolveLookup!: (val: unknown[]) => void;
    mockFetchRazorpayOrdersByReceipt.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveLookup = resolve;
        }),
    );

    const p2 = createRazorpayOrderForAppOrder(
      { orderNumber: "FZC-20261230-000001", userId: 10 },
      fake.db,
    );
    await new Promise((r) => setTimeout(r, 10));

    // R1 fails late while R2's claim is still pending
    rejectR1(new RazorpayOrderRejectedError("Delayed 400"));
    await expect(p1).rejects.toBeInstanceOf(RazorpayOrderRejectedError);

    // R2's claim must still be pending with its own token, NOT overwritten to failed!
    expect(fake.state.payments[1]?.status).toBe("pending");
    expect(fake.state.payments[1]?.failureReason).toMatch(/^recover:/);

    resolveLookup([
      {
        id: "order_rzp_r2_ok",
        amount: 49900,
        currency: "INR",
        status: "created",
        receipt: "FZC-20261230-000001",
      },
    ]);
    const r2 = await p2;
    expect(r2.razorpayOrderId).toBe("order_rzp_r2_ok");
  });

  it("validates exact receipt, excludes paid orders, and deterministically picks among >10 and multiple unpaid orders", async () => {
    const staleTime = new Date(Date.now() - 60_000);
    const fake = createInMemoryPaymentDb({
      orders: [makeOrder()],
      payments: [
        {
          id: 1,
          publicId: "claim_uncertain",
          orderId: 1,
          provider: "razorpay",
          providerOrderId: null,
          providerPaymentId: null,
          amountPaise: 49900,
          currency: "INR",
          status: "pending",
          failureReason: "uncertain_provider_outcome",
          capturedAt: null,
          createdAt: staleTime,
          updatedAt: staleTime,
        },
      ],
    });

    const decoyOrders = Array.from({ length: 12 }, (_, idx) => ({
      id: `order_other_${idx}`,
      amount: 49900,
      currency: "INR",
      status: "created",
      receipt: "FZC-OTHER-ORDER",
      created_at: 2000 + idx,
    }));

    mockFetchRazorpayOrdersByReceipt.mockResolvedValueOnce([
      ...decoyOrders,
      {
        id: "order_paid_skip",
        amount: 49900,
        currency: "INR",
        status: "paid",
        receipt: "FZC-20261230-000001",
        created_at: 9999,
      },
      {
        id: "order_attempted_older",
        amount: 49900,
        currency: "INR",
        status: "attempted",
        receipt: "FZC-20261230-000001",
        created_at: 5000,
      },
      {
        id: "order_created_newest",
        amount: 49900,
        currency: "INR",
        status: "created",
        receipt: "FZC-20261230-000001",
        created_at: 4000,
      },
    ]);

    const res = await createRazorpayOrderForAppOrder(
      { orderNumber: "FZC-20261230-000001", userId: 10 },
      fake.db,
    );

    expect(res.razorpayOrderId).toBe("order_created_newest");
    expect(mockCreateRazorpayOrder).not.toHaveBeenCalled();
  });

  it("never blindly creates a second order when receipt lookup is empty after an uncertain outcome", async () => {
    const fake = createInMemoryPaymentDb({ orders: [makeOrder()] });
    mockCreateRazorpayOrder.mockRejectedValueOnce(new RazorpayUncertainError("Timeout"));
    mockFetchRazorpayOrdersByReceipt.mockResolvedValueOnce([]);

    await expect(
      createRazorpayOrderForAppOrder({ orderNumber: "FZC-20261230-000001", userId: 10 }, fake.db),
    ).rejects.toBeInstanceOf(RazorpayUncertainError);

    // Retry sees empty receipt lookup: must preserve uncertain claim and throw RazorpayUncertainError
    await expect(
      createRazorpayOrderForAppOrder({ orderNumber: "FZC-20261230-000001", userId: 10 }, fake.db),
    ).rejects.toBeInstanceOf(RazorpayUncertainError);

    expect(mockCreateRazorpayOrder).toHaveBeenCalledTimes(1);
    expect(fake.state.payments[1]?.status).toBe("pending");
    expect(fake.state.payments[1]?.failureReason).toBe("uncertain_provider_outcome");
  });

  it("reuses active order and allows legitimate retry after confirmed 4xx rejection", async () => {
    const fake = createInMemoryPaymentDb({ orders: [makeOrder()] });
    mockCreateRazorpayOrder
      .mockRejectedValueOnce(new RazorpayOrderRejectedError("Bad request"))
      .mockResolvedValueOnce({ id: "order_rzp_retry_ok" });

    await expect(
      createRazorpayOrderForAppOrder({ orderNumber: "FZC-20261230-000001", userId: 10 }, fake.db),
    ).rejects.toBeInstanceOf(RazorpayOrderRejectedError);

    expect(fake.state.payments[0]?.status).toBe("failed");
    expect(fake.state.payments[0]?.failureReason).toBe("provider_rejected");

    const retry = await createRazorpayOrderForAppOrder(
      { orderNumber: "FZC-20261230-000001", userId: 10 },
      fake.db,
    );
    expect(retry.razorpayOrderId).toBe("order_rzp_retry_ok");

    const reused = await createRazorpayOrderForAppOrder(
      { orderNumber: "FZC-20261230-000001", userId: 10 },
      fake.db,
    );
    expect(reused.razorpayOrderId).toBe("order_rzp_retry_ok");
    expect(mockCreateRazorpayOrder).toHaveBeenCalledTimes(2);
  });

  it("isolates separate customers/orders and supports guest tracking tokens", async () => {
    const order1 = makeOrder({ id: 1, orderNumber: "FZC-20261230-000001", userId: 10 });
    const order2 = makeOrder({
      id: 2,
      publicId: "01ORD2",
      orderNumber: "FZC-20261230-000002",
      userId: null,
      trackingTokenHash: sha256Hex("guest-token-order-2-xyz"),
    });
    const fake = createInMemoryPaymentDb({ orders: [order1, order2] });

    mockCreateRazorpayOrder
      .mockResolvedValueOnce({ id: "order_rzp_cust1" })
      .mockResolvedValueOnce({ id: "order_rzp_guest2" });

    await expect(
      createRazorpayOrderForAppOrder({ orderNumber: "FZC-20261230-000001", userId: 99 }, fake.db),
    ).rejects.toBeInstanceOf(AuthenticationError);

    const r1 = await createRazorpayOrderForAppOrder(
      { orderNumber: "FZC-20261230-000001", userId: 10 },
      fake.db,
    );
    const r2 = await createRazorpayOrderForAppOrder(
      { orderNumber: "FZC-20261230-000002", trackingToken: "guest-token-order-2-xyz" },
      fake.db,
    );

    expect(r1.razorpayOrderId).toBe("order_rzp_cust1");
    expect(r2.razorpayOrderId).toBe("order_rzp_guest2");
  });
});
