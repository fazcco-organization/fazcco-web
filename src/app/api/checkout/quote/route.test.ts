import { beforeEach, describe, expect, it, vi } from "vitest";
import { computeOrderTotals } from "@/features/cart/service";
import { evaluateShippingRule } from "@/features/shipping/service";
import { ValidationError } from "@/lib/errors";

const mockResolveCartOwner = vi.fn();
const mockGetAuthoritativeCart = vi.fn();
const mockComputeCheckoutQuote = vi.fn();
const mockEnforceRateLimit = vi.fn();

vi.mock("@/lib/auth/rate-limit", () => ({
  enforceRateLimit: (...args: unknown[]) => mockEnforceRateLimit(...args),
}));

vi.mock("@/lib/http", async () => {
  const actual = await vi.importActual<typeof import("@/lib/http")>("@/lib/http");
  return {
    ...actual,
    resolveCartOwner: (...args: unknown[]) => mockResolveCartOwner(...args),
  };
});

vi.mock("@/features/cart/service", async () => {
  const actual = await vi.importActual<typeof import("@/features/cart/service")>("@/features/cart/service");
  return {
    ...actual,
    getAuthoritativeCart: (...args: unknown[]) => mockGetAuthoritativeCart(...args),
    computeCheckoutQuote: (...args: unknown[]) => mockComputeCheckoutQuote(...args),
  };
});

import { POST as quotePost } from "./route";

const SAME_ORIGIN_HEADERS = {
  "content-type": "application/json",
  origin: "https://fazcco.com",
  host: "fazcco.com",
};

describe("POST /api/checkout/quote shipping integration", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockResolveCartOwner.mockResolvedValue({ owner: null, userId: null });
  });

  it("computes quote using server shipping rules and ignores client-supplied shipping amounts", async () => {
    const shipping = evaluateShippingRule(
      {
        stateCode: "KL",
        stateName: "Kerala",
        chargePaise: 6000,
        freeOverPaise: 99900,
        estimatedDaysMin: 2,
        estimatedDaysMax: 4,
        isActive: true,
      },
      50000,
    );
    const totals = computeOrderTotals({
      lines: [{ unitPricePaise: 50000, quantity: 1 }],
      shippingPaise: shipping.chargePaise,
    });

    mockComputeCheckoutQuote.mockResolvedValueOnce({
      items: [],
      coupon: null,
      shipping,
      totals,
    });

    const res = await quotePost(
      new Request("https://fazcco.com/api/checkout/quote", {
        method: "POST",
        headers: SAME_ORIGIN_HEADERS,
        body: JSON.stringify({
          stateCode: "KL",
          items: [{ variantId: "01VAR1", quantity: 1 }],
          shippingPaise: 0, // tampered client field must never be forwarded or trusted
        }),
      }),
    );

    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.quote.shipping.chargePaise).toBe(6000);
    expect(json.quote.totals.shippingPaise).toBe(6000);
    expect(json.quote.totals.totalPaise).toBe(56000);
    expect(mockComputeCheckoutQuote).toHaveBeenCalledWith({
      items: [{ variantId: "01VAR1", quantity: 1 }],
      stateCode: "KL",
      couponCode: undefined,
      userId: null,
    });
  });

  it("returns 400 when shipping rule for selected state is disabled", async () => {
    mockComputeCheckoutQuote.mockRejectedValueOnce(
      new ValidationError("Delivery is currently unavailable for Kerala."),
    );

    const res = await quotePost(
      new Request("https://fazcco.com/api/checkout/quote", {
        method: "POST",
        headers: SAME_ORIGIN_HEADERS,
        body: JSON.stringify({
          stateCode: "KL",
          items: [{ variantId: "01VAR1", quantity: 1 }],
        }),
      }),
    );

    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.error.message).toContain("unavailable");
  });
});
