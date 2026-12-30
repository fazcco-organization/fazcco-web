import { beforeEach, describe, expect, it, vi } from "vitest";
import { DatabaseUnavailableError, RateLimitError } from "@/lib/errors";

const mockAssertSameOrigin = vi.fn();
const mockGetCurrentCustomer = vi.fn();
const mockEnforceRateLimit = vi.fn();
const mockCreateRazorpayOrder = vi.fn();
const mockVerifyRazorpayPayment = vi.fn();
const mockResolveCartOwner = vi.fn();
const mockCreatePendingOrder = vi.fn();

vi.mock("@/lib/auth/csrf", () => ({
  assertSameOrigin: (...args: unknown[]) => mockAssertSameOrigin(...args),
}));

vi.mock("@/lib/auth/customer-auth", () => ({
  getCurrentCustomer: (...args: unknown[]) => mockGetCurrentCustomer(...args),
  requireCustomer: vi.fn(),
}));

vi.mock("@/lib/auth/rate-limit", () => ({
  enforceRateLimit: (...args: unknown[]) => mockEnforceRateLimit(...args),
}));

vi.mock("@/features/payments/service", () => ({
  createRazorpayOrderForAppOrder: (...args: unknown[]) => mockCreateRazorpayOrder(...args),
  verifyRazorpayPaymentForOrder: (...args: unknown[]) => mockVerifyRazorpayPayment(...args),
}));

vi.mock("@/features/orders/service", () => ({
  createPendingOrder: (...args: unknown[]) => mockCreatePendingOrder(...args),
  listCustomerOrders: vi.fn(),
}));

vi.mock("@/lib/http", async () => {
  const actual = await vi.importActual<typeof import("@/lib/http")>("@/lib/http");
  return {
    ...actual,
    resolveCartOwner: (...args: unknown[]) => mockResolveCartOwner(...args),
  };
});

import { POST as createAppOrderPost } from "../../orders/route";
import { POST as createRzpOrderPost } from "./order/route";
import { POST as verifyRzpPaymentPost } from "./verify/route";

describe("Order & Razorpay endpoint rate limiting", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAssertSameOrigin.mockReturnValue(undefined);
    mockEnforceRateLimit.mockResolvedValue(undefined);
    mockGetCurrentCustomer.mockResolvedValue(null);
    mockResolveCartOwner.mockResolvedValue({ owner: null, userId: null });
    mockCreatePendingOrder.mockResolvedValue({
      order: { orderNumber: "FZC-20261230-000001" },
      trackingToken: "tok_123",
      idempotentReplay: false,
    });
    mockCreateRazorpayOrder.mockResolvedValue({ id: "order_rzp_1" });
    mockVerifyRazorpayPayment.mockResolvedValue({ verified: true, orderNumber: "FZC-20261230-000001" });
  });

  it("POST /api/orders uses u:<id> for authenticated customer and ip:<ip> for guest", async () => {
    const body = {
      checkoutMode: "buy_now",
      items: [{ variantId: "VAR1", quantity: 1 }],
      paymentMethod: "razorpay",
      shippingAddress: {
        fullName: "Asha",
        phone: "9876543210",
        email: "asha@example.com",
        line1: "12 MG Road",
        city: "Kochi",
        district: "Ernakulam",
        stateCode: "KL",
        pincode: "682011",
      },
    };

    mockResolveCartOwner.mockResolvedValueOnce({ owner: { userId: 42 }, userId: 42 });
    const authRes = await createAppOrderPost(
      new Request("https://www.fazcco.com/api/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-forwarded-for": "1.2.3.4" },
        body: JSON.stringify(body),
      }),
    );
    expect(authRes.status).toBe(201);
    expect(mockEnforceRateLimit).toHaveBeenLastCalledWith({
      scope: "order_create",
      identifier: "u:42",
      maxRequests: 15,
      windowMs: 10 * 60_000,
    });

    mockResolveCartOwner.mockResolvedValueOnce({ owner: null, userId: null });
    const guestRes = await createAppOrderPost(
      new Request("https://www.fazcco.com/api/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-forwarded-for": "5.6.7.8" },
        body: JSON.stringify(body),
      }),
    );
    expect(guestRes.status).toBe(201);
    expect(mockEnforceRateLimit).toHaveBeenLastCalledWith({
      scope: "order_create",
      identifier: "ip:5.6.7.8",
      maxRequests: 15,
      windowMs: 10 * 60_000,
    });
  });

  it("returns 429 with Retry-After and standardized error when rate limit is exceeded", async () => {
    mockEnforceRateLimit.mockRejectedValueOnce(new RateLimitError(120));
    const res = await createRzpOrderPost(
      new Request("https://www.fazcco.com/api/payments/razorpay/order", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orderNumber: "FZC-20261230-000001", trackingToken: "tok_1234567890123456" }),
      }),
    );

    expect(res.status).toBe(429);
    expect(res.headers.get("Retry-After")).toBe("120");
    const json = await res.json();
    expect(json.error.code).toBe("RATE_LIMITED");
  });

  it("allows payment creation and verification retries within limits and blocks excess", async () => {
    mockGetCurrentCustomer.mockResolvedValue({ id: 7 });

    const rzpOrderRes = await createRzpOrderPost(
      new Request("https://www.fazcco.com/api/payments/razorpay/order", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orderNumber: "FZC-20261230-000001" }),
      }),
    );
    expect(rzpOrderRes.status).toBe(200);
    expect(mockEnforceRateLimit).toHaveBeenLastCalledWith({
      scope: "razorpay_order_create",
      identifier: "u:7",
      maxRequests: 20,
      windowMs: 10 * 60_000,
    });

    const verifyRes = await verifyRzpPaymentPost(
      new Request("https://www.fazcco.com/api/payments/razorpay/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          orderNumber: "FZC-20261230-000001",
          razorpayOrderId: "order_1",
          razorpayPaymentId: "pay_1",
          razorpaySignature: "sig_1234567890123456",
        }),
      }),
    );
    expect(verifyRes.status).toBe(200);
    expect(mockEnforceRateLimit).toHaveBeenLastCalledWith({
      scope: "razorpay_payment_verify",
      identifier: "u:7",
      maxRequests: 30,
      windowMs: 10 * 60_000,
    });

    mockEnforceRateLimit.mockRejectedValueOnce(new RateLimitError(60));
    const blockedVerify = await verifyRzpPaymentPost(
      new Request("https://www.fazcco.com/api/payments/razorpay/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          orderNumber: "FZC-20261230-000001",
          razorpayOrderId: "order_1",
          razorpayPaymentId: "pay_1",
          razorpaySignature: "sig_1234567890123456",
        }),
      }),
    );
    expect(blockedVerify.status).toBe(429);
  });

  it("handles rate-limit storage unavailability cleanly without leaking internals", async () => {
    mockEnforceRateLimit.mockRejectedValueOnce(new DatabaseUnavailableError());
    const res = await verifyRzpPaymentPost(
      new Request("https://www.fazcco.com/api/payments/razorpay/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          orderNumber: "FZC-20261230-000001",
          razorpayOrderId: "order_1",
          razorpayPaymentId: "pay_1",
          razorpaySignature: "sig_1234567890123456",
        }),
      }),
    );
    expect(res.status).toBe(503);
    const json = await res.json();
    expect(json.error.code).toBe("DATABASE_UNAVAILABLE");
    expect(json.error.message).toContain("unavailable");
  });
});
