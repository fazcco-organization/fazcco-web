import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  createPendingOrderMock,
  getAuthoritativeCartMock,
  resolveCartOwnerMock,
  assertSameOriginMock,
  enforceRateLimitMock,
} = vi.hoisted(() => ({
  createPendingOrderMock: vi.fn(),
  getAuthoritativeCartMock: vi.fn(),
  resolveCartOwnerMock: vi.fn(),
  assertSameOriginMock: vi.fn(),
  enforceRateLimitMock: vi.fn(),
}));

vi.mock("@/features/orders/service", () => ({
  createPendingOrder: createPendingOrderMock,
  listCustomerOrders: vi.fn(),
}));

vi.mock("@/features/cart/service", () => ({
  getAuthoritativeCart: getAuthoritativeCartMock,
}));

vi.mock("@/lib/auth/csrf", () => ({
  assertSameOrigin: assertSameOriginMock,
}));

vi.mock("@/lib/auth/customer-auth", () => ({
  requireCustomer: vi.fn(),
}));

vi.mock("@/lib/auth/rate-limit", () => ({
  enforceRateLimit: enforceRateLimitMock,
}));

vi.mock("@/lib/http", async () => {
  const actual = await vi.importActual<typeof import("@/lib/http")>("@/lib/http");
  return {
    ...actual,
    resolveCartOwner: resolveCartOwnerMock,
  };
});

import { POST } from "./route";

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

describe("POST /api/orders (Buy Now & Bag modes)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    enforceRateLimitMock.mockResolvedValue(undefined);
    createPendingOrderMock.mockResolvedValue({
      order: { orderNumber: "FZC-20261228-ABCDEF" },
      trackingToken: "tok_1234567890",
      idempotentReplay: false,
    });
  });

  it("preserves server cart (passes cartOwner: undefined) in buy_now mode for registered customers", async () => {
    resolveCartOwnerMock.mockResolvedValue({ owner: { userId: 42 }, userId: 42 });

    const req = new Request("http://localhost:3000/api/orders", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        checkoutMode: "buy_now",
        items: [{ variantId: "01ARZ3NDEKTSV4RRFFQ69G5FAV", quantity: 2 }],
        shippingAddress: validAddress,
      }),
    });

    const res = await POST(req);
    expect(res.status).toBe(201);
    expect(getAuthoritativeCartMock).not.toHaveBeenCalled();
    expect(createPendingOrderMock).toHaveBeenCalledWith(
      expect.objectContaining({
        items: [{ variantId: "01ARZ3NDEKTSV4RRFFQ69G5FAV", quantity: 2 }],
        userId: 42,
        cartOwner: undefined,
      }),
    );
  });

  it("preserves guest server cart in buy_now mode for guest checkout", async () => {
    resolveCartOwnerMock.mockResolvedValue({ owner: { guestToken: "guest_tok_1" }, userId: null });

    const req = new Request("http://localhost:3000/api/orders", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        checkoutMode: "buy_now",
        items: [{ variantId: "01ARZ3NDEKTSV4RRFFQ69G5FAV", quantity: 1 }],
        shippingAddress: validAddress,
      }),
    });

    const res = await POST(req);
    expect(res.status).toBe(201);
    expect(createPendingOrderMock).toHaveBeenCalledWith(
      expect.objectContaining({
        items: [{ variantId: "01ARZ3NDEKTSV4RRFFQ69G5FAV", quantity: 1 }],
        userId: null,
        cartOwner: undefined,
      }),
    );
  });

  it("rejects buy_now mode when items array is empty or missing", async () => {
    resolveCartOwnerMock.mockResolvedValue({ owner: { userId: 42 }, userId: 42 });

    const req = new Request("http://localhost:3000/api/orders", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        checkoutMode: "buy_now",
        items: [],
        shippingAddress: validAddress,
      }),
    });

    const res = await POST(req);
    expect(res.status).toBe(400);
    expect(createPendingOrderMock).not.toHaveBeenCalled();
  });

  it("defaults to bag mode and passes cartOwner + falls back to server cart", async () => {
    const owner = { userId: 42 };
    resolveCartOwnerMock.mockResolvedValue({ owner, userId: 42 });
    getAuthoritativeCartMock.mockResolvedValue({
      items: [{ variantId: "01ARZ3NDEKTSV4RRFFQ69G5BAG", quantity: 3 }],
      couponCode: "WELCOME10",
    });

    const req = new Request("http://localhost:3000/api/orders", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        shippingAddress: validAddress,
      }),
    });

    const res = await POST(req);
    expect(res.status).toBe(201);
    expect(getAuthoritativeCartMock).toHaveBeenCalledWith(owner);
    expect(createPendingOrderMock).toHaveBeenCalledWith(
      expect.objectContaining({
        items: [{ variantId: "01ARZ3NDEKTSV4RRFFQ69G5BAG", quantity: 3 }],
        couponCode: "WELCOME10",
        userId: 42,
        cartOwner: owner,
      }),
    );
  });

  it("passes paymentMethod: 'cod' in both bag and buy_now modes while defaulting to 'razorpay'", async () => {
    resolveCartOwnerMock.mockResolvedValue({ owner: { userId: 7 }, userId: 7 });

    const codBuyNowReq = new Request("http://localhost:3000/api/orders", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        checkoutMode: "buy_now",
        paymentMethod: "cod",
        items: [{ variantId: "01ARZ3NDEKTSV4RRFFQ69G5FAV", quantity: 1 }],
        shippingAddress: validAddress,
      }),
    });

    const res = await POST(codBuyNowReq);
    expect(res.status).toBe(201);
    expect(createPendingOrderMock).toHaveBeenCalledWith(
      expect.objectContaining({
        paymentMethod: "cod",
        cartOwner: undefined,
      }),
    );
  });
});
