import { beforeEach, describe, expect, it, vi } from "vitest";
import { AuthenticationError, AuthorizationError, RateLimitError } from "@/lib/errors";

const mockRequireAdminPermission = vi.fn();
const mockEnforceRateLimit = vi.fn();
const mockGetAdminShippingSlips = vi.fn();

vi.mock("@/lib/auth/admin-auth", () => ({
  requireAdminPermission: (...args: unknown[]) => mockRequireAdminPermission(...args),
}));

vi.mock("@/lib/auth/rate-limit", () => ({
  enforceRateLimit: (...args: unknown[]) => mockEnforceRateLimit(...args),
}));

vi.mock("@/features/orders/admin-service", () => ({
  getAdminShippingSlips: (...args: unknown[]) => mockGetAdminShippingSlips(...args),
}));

import { POST } from "./route";

const SAME_ORIGIN_HEADERS = {
  "content-type": "application/json",
  origin: "https://fazcco.com",
  host: "fazcco.com",
};

describe("POST /api/admin/orders/shipping-slips", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockEnforceRateLimit.mockResolvedValue(undefined);
  });

  it("enforces same-origin, orders:read permission, rate limit (20/15m), and validates orderNumbers", async () => {
    const crossOriginReq = new Request("https://fazcco.com/api/admin/orders/shipping-slips", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: "https://evil.example",
        host: "fazcco.com",
      },
      body: JSON.stringify({ orderNumbers: ["FZC-1"] }),
    });
    expect((await POST(crossOriginReq)).status).toBe(403);

    mockRequireAdminPermission.mockRejectedValueOnce(new AuthenticationError("Admin authentication required."));
    const unauthReq = new Request("https://fazcco.com/api/admin/orders/shipping-slips", {
      method: "POST",
      headers: SAME_ORIGIN_HEADERS,
      body: JSON.stringify({ orderNumbers: ["FZC-1"] }),
    });
    expect((await POST(unauthReq)).status).toBe(401);

    mockRequireAdminPermission.mockRejectedValueOnce(new AuthorizationError("Missing orders:read"));
    const forbiddenReq = new Request("https://fazcco.com/api/admin/orders/shipping-slips", {
      method: "POST",
      headers: SAME_ORIGIN_HEADERS,
      body: JSON.stringify({ orderNumbers: ["FZC-1"] }),
    });
    expect((await POST(forbiddenReq)).status).toBe(403);

    mockRequireAdminPermission.mockResolvedValue({ id: 1, publicId: "01ADM1" });
    mockEnforceRateLimit.mockRejectedValueOnce(new RateLimitError(60));
    const rateLimitedReq = new Request("https://fazcco.com/api/admin/orders/shipping-slips", {
      method: "POST",
      headers: SAME_ORIGIN_HEADERS,
      body: JSON.stringify({ orderNumbers: ["FZC-1"] }),
    });
    expect((await POST(rateLimitedReq)).status).toBe(429);
    expect(mockEnforceRateLimit).toHaveBeenCalledWith({
      scope: "admin_shipping_slips",
      identifier: "01ADM1",
      maxRequests: 20,
      windowMs: 15 * 60_000,
    });

    const emptyReq = new Request("https://fazcco.com/api/admin/orders/shipping-slips", {
      method: "POST",
      headers: SAME_ORIGIN_HEADERS,
      body: JSON.stringify({ orderNumbers: [] }),
    });
    expect((await POST(emptyReq)).status).toBe(400);

    const overMaxReq = new Request("https://fazcco.com/api/admin/orders/shipping-slips", {
      method: "POST",
      headers: SAME_ORIGIN_HEADERS,
      body: JSON.stringify({ orderNumbers: Array.from({ length: 101 }, (_, i) => `FZC-${i + 1}`) }),
    });
    expect((await POST(overMaxReq)).status).toBe(400);

    mockGetAdminShippingSlips.mockResolvedValueOnce([{ orderNumber: "FZC-1" }]);
    const okReq = new Request("https://fazcco.com/api/admin/orders/shipping-slips", {
      method: "POST",
      headers: SAME_ORIGIN_HEADERS,
      body: JSON.stringify({ orderNumbers: ["FZC-1"] }),
    });
    const okRes = await POST(okReq);
    expect(okRes.status).toBe(200);
    const json = await okRes.json();
    expect(json.slips).toHaveLength(1);
    expect(mockRequireAdminPermission).toHaveBeenCalledWith("orders:read");
  });
});
