import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mockGetServerEnv = vi.fn();

vi.mock("@/lib/env", () => ({
  getServerEnv: () => mockGetServerEnv(),
}));

import {
  createRazorpayOrder,
  fetchRazorpayOrdersByReceipt,
  RazorpayOrderRejectedError,
  RazorpayUncertainError,
} from "./razorpay";

describe("Razorpay HTTP client classification & pagination", () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    vi.clearAllMocks();
    mockGetServerEnv.mockReturnValue({
      RAZORPAY_KEY_ID: "rzp_test_id",
      RAZORPAY_KEY_SECRET: "rzp_test_secret",
    });
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it("classifies fetch timeouts/network errors and 408/429/5xx as RazorpayUncertainError, and 400 as RazorpayOrderRejectedError", async () => {
    globalThis.fetch = vi.fn().mockRejectedValueOnce(new DOMException("Timed out", "TimeoutError"));
    await expect(
      createRazorpayOrder({ amountPaise: 1000, currency: "INR", receipt: "FZC-1" }),
    ).rejects.toBeInstanceOf(RazorpayUncertainError);

    for (const status of [408, 429, 500, 502, 504]) {
      globalThis.fetch = vi.fn().mockResolvedValueOnce(new Response("err", { status }));
      await expect(
        createRazorpayOrder({ amountPaise: 1000, currency: "INR", receipt: "FZC-1" }),
      ).rejects.toBeInstanceOf(RazorpayUncertainError);
    }

    globalThis.fetch = vi.fn().mockResolvedValueOnce(new Response("bad", { status: 400 }));
    await expect(
      createRazorpayOrder({ amountPaise: 1000, currency: "INR", receipt: "FZC-1" }),
    ).rejects.toBeInstanceOf(RazorpayOrderRejectedError);
  });

  it("requests count=100 and paginates when more than 100 receipt orders exist", async () => {
    const page1Items = Array.from({ length: 100 }, (_, i) => ({
      id: `order_p1_${i}`,
      entity: "order",
      amount: 1000,
      amount_paid: 0,
      amount_due: 1000,
      currency: "INR",
      receipt: "FZC-1",
      status: "created",
    }));
    const page2Items = [
      {
        id: "order_p2_0",
        entity: "order",
        amount: 1000,
        amount_paid: 0,
        amount_due: 1000,
        currency: "INR",
        receipt: "FZC-1",
        status: "created",
      },
    ];

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ items: page1Items, count: 101 }), { status: 200 }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ items: page2Items, count: 101 }), { status: 200 }),
      );
    globalThis.fetch = fetchMock;

    const results = await fetchRazorpayOrdersByReceipt("FZC-1");

    expect(results).toHaveLength(101);
    expect(fetchMock).toHaveBeenNthCalledWith(
      1,
      "https://api.razorpay.com/v1/orders?receipt=FZC-1&count=100&skip=0",
      expect.objectContaining({ method: "GET" }),
    );
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      "https://api.razorpay.com/v1/orders?receipt=FZC-1&count=100&skip=100",
      expect.objectContaining({ method: "GET" }),
    );
  });
});
