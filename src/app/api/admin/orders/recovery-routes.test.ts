import { beforeEach, describe, expect, it, vi } from "vitest";
import { AuthorizationError } from "@/lib/errors";

const mockRequireAdminPermission = vi.fn();
const mockEnforceRateLimit = vi.fn();
const mockRecoverLatePaidOrderWithStock = vi.fn();
const mockInitiateAdminOrderRefund = vi.fn();
const mockReconcileAdminOrder = vi.fn();

vi.mock("@/lib/auth/admin-auth", () => ({
  requireAdminPermission: (perm: string) => mockRequireAdminPermission(perm),
}));

vi.mock("@/lib/auth/rate-limit", () => ({
  enforceRateLimit: (...args: unknown[]) => mockEnforceRateLimit(...args),
}));

vi.mock("@/features/orders/admin-service", () => ({
  recoverLatePaidOrderWithStock: (...args: unknown[]) => mockRecoverLatePaidOrderWithStock(...args),
  initiateAdminOrderRefund: (...args: unknown[]) => mockInitiateAdminOrderRefund(...args),
  reconcileAdminOrder: (...args: unknown[]) => mockReconcileAdminOrder(...args),
}));

import { hasAdminPermission } from "@/lib/auth/permissions";
import { POST as recoverPost } from "./[orderNumber]/recover/route";
import { POST as refundPost } from "./[orderNumber]/refund/route";
import { POST as reconcilePost } from "./[orderNumber]/reconcile/route";

const SAME_ORIGIN_HEADERS = {
  "content-type": "application/json",
  origin: "https://fazcco.com",
  host: "fazcco.com",
};

describe("admin order recovery & refund routes", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockEnforceRateLimit.mockResolvedValue(undefined);
  });

  it("enforces orders:refund permission (blocks order_fulfillment, allows store_manager)", async () => {
    expect(
      hasAdminPermission({ roleSlug: "order_fulfillment", permissions: ["orders:read", "orders:write"] }, "orders:refund"),
    ).toBe(false);
    expect(
      hasAdminPermission({ roleSlug: "store_manager", permissions: ["orders:read", "orders:write", "orders:refund"] }, "orders:refund"),
    ).toBe(true);

    mockRequireAdminPermission.mockRejectedValueOnce(new AuthorizationError("Missing required permission: orders:refund"));

    const res = await refundPost(
      new Request("https://fazcco.com/api/admin/orders/FZC-20261228-REV001/refund", {
        method: "POST",
        headers: SAME_ORIGIN_HEADERS,
        body: JSON.stringify({ reason: "Out of stock" }),
      }),
      { params: Promise.resolve({ orderNumber: "FZC-20261228-REV001" }) },
    );

    expect(res.status).toBe(403);
    expect(mockInitiateAdminOrderRefund).not.toHaveBeenCalled();
  });

  it("allows recover and reconcile with orders:write and rejects cross-origin CSRF", async () => {
    mockRequireAdminPermission.mockResolvedValue({ id: 1, publicId: "ADM_1", permissions: ["orders:write"] });
    mockRecoverLatePaidOrderWithStock.mockResolvedValueOnce({ orderNumber: "FZC-20261228-REV001", status: "confirmed" });
    mockReconcileAdminOrder.mockResolvedValueOnce({ orderNumber: "FZC-20261228-REV001", status: "payment_review" });

    const csrfRes = await recoverPost(
      new Request("https://fazcco.com/api/admin/orders/FZC-20261228-REV001/recover", {
        method: "POST",
        headers: { "content-type": "application/json", origin: "https://evil.example", host: "fazcco.com" },
        body: JSON.stringify({}),
      }),
      { params: Promise.resolve({ orderNumber: "FZC-20261228-REV001" }) },
    );
    expect(csrfRes.status).toBe(403);

    const recRes = await recoverPost(
      new Request("https://fazcco.com/api/admin/orders/FZC-20261228-REV001/recover", {
        method: "POST",
        headers: SAME_ORIGIN_HEADERS,
        body: JSON.stringify({ note: "Fulfill" }),
      }),
      { params: Promise.resolve({ orderNumber: "FZC-20261228-REV001" }) },
    );
    expect(recRes.status).toBe(200);

    const syncRes = await reconcilePost(
      new Request("https://fazcco.com/api/admin/orders/FZC-20261228-REV001/reconcile", {
        method: "POST",
        headers: SAME_ORIGIN_HEADERS,
      }),
      { params: Promise.resolve({ orderNumber: "FZC-20261228-REV001" }) },
    );
    expect(syncRes.status).toBe(200);
  });

  it("returns 202 when refund outcome is uncertain and validates reason length", async () => {
    mockRequireAdminPermission.mockResolvedValue({ id: 1, publicId: "ADM_1", permissions: ["orders:refund"] });

    const invalidRes = await refundPost(
      new Request("https://fazcco.com/api/admin/orders/FZC-20261228-REV001/refund", {
        method: "POST",
        headers: SAME_ORIGIN_HEADERS,
        body: JSON.stringify({ reason: "no" }),
      }),
      { params: Promise.resolve({ orderNumber: "FZC-20261228-REV001" }) },
    );
    expect(invalidRes.status).toBe(400);

    mockInitiateAdminOrderRefund.mockResolvedValueOnce({
      order: { orderNumber: "FZC-20261228-REV001", status: "payment_review" },
      refundStatus: "uncertain",
    });

    const uncertainRes = await refundPost(
      new Request("https://fazcco.com/api/admin/orders/FZC-20261228-REV001/refund", {
        method: "POST",
        headers: SAME_ORIGIN_HEADERS,
        body: JSON.stringify({ reason: "Out of stock" }),
      }),
      { params: Promise.resolve({ orderNumber: "FZC-20261228-REV001" }) },
    );
    expect(uncertainRes.status).toBe(202);
  });
});
