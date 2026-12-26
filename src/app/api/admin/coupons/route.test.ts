import { beforeEach, describe, expect, it, vi } from "vitest";
import { AuthenticationError, AuthorizationError, ConflictError } from "@/lib/errors";

const mockRequireAdminPermission = vi.fn();
const mockListAdminCoupons = vi.fn();
const mockCreateAdminCoupon = vi.fn();
const mockGetAdminCouponByPublicId = vi.fn();
const mockPatchAdminCoupon = vi.fn();
const mockDeleteAdminCoupon = vi.fn();

vi.mock("@/lib/auth/admin-auth", () => ({
  requireAdminPermission: (...args: unknown[]) => mockRequireAdminPermission(...args),
}));

vi.mock("@/features/coupons/admin-service", () => ({
  listAdminCoupons: (...args: unknown[]) => mockListAdminCoupons(...args),
  createAdminCoupon: (...args: unknown[]) => mockCreateAdminCoupon(...args),
  getAdminCouponByPublicId: (...args: unknown[]) => mockGetAdminCouponByPublicId(...args),
  patchAdminCoupon: (...args: unknown[]) => mockPatchAdminCoupon(...args),
  deleteAdminCoupon: (...args: unknown[]) => mockDeleteAdminCoupon(...args),
}));

import { GET as listGet, POST as createPost } from "./route";
import { DELETE as deleteCoupon, GET as detailGet, PATCH as patchCoupon } from "./[publicId]/route";

const SAME_ORIGIN_HEADERS = {
  "content-type": "application/json",
  origin: "https://fazcco.com",
  host: "fazcco.com",
};

describe("admin coupons API routes", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("GET /api/admin/coupons enforces auth, RBAC, and query validation", async () => {
    mockRequireAdminPermission.mockRejectedValueOnce(new AuthenticationError("Admin authentication required."));
    const unauth = await listGet(new Request("https://fazcco.com/api/admin/coupons"));
    expect(unauth.status).toBe(401);

    mockRequireAdminPermission.mockRejectedValueOnce(new AuthorizationError("Missing required permission: coupons:write"));
    const forbidden = await listGet(new Request("https://fazcco.com/api/admin/coupons"));
    expect(forbidden.status).toBe(403);

    mockRequireAdminPermission.mockResolvedValue({
      publicId: "01ADMIN",
      roleSlug: "store_manager",
      permissions: ["coupons:write"],
    });

    const badStatus = await listGet(new Request("https://fazcco.com/api/admin/coupons?status=invalid"));
    expect(badStatus.status).toBe(400);

    mockListAdminCoupons.mockResolvedValueOnce({
      items: [],
      summary: { totalCount: 0, activeCount: 0, inactiveCount: 0, scheduledCount: 0, expiredCount: 0, totalRedemptions: 0 },
      total: 0,
      page: 2,
      pageSize: 10,
      totalPages: 1,
    });
    const ok = await listGet(new Request("https://fazcco.com/api/admin/coupons?q=welcome&status=active&page=2&pageSize=10"));
    expect(ok.status).toBe(200);
    expect(mockListAdminCoupons).toHaveBeenCalledWith({
      q: "welcome",
      status: "active",
      page: 2,
      pageSize: 10,
    });
  });

  it("POST /api/admin/coupons enforces CSRF, RBAC, Zod validation, and returns 201 on valid create", async () => {
    const csrfRes = await createPost(
      new Request("https://fazcco.com/api/admin/coupons", {
        method: "POST",
        headers: { ...SAME_ORIGIN_HEADERS, origin: "https://evil.example" },
        body: JSON.stringify({ code: "SAVE10", discountType: "percentage", discountValue: 10 }),
      }),
    );
    expect(csrfRes.status).toBe(403);

    mockRequireAdminPermission.mockResolvedValue({
      publicId: "01ADMIN",
      roleSlug: "super_admin",
      permissions: ["coupons:write"],
    });

    const badPct = await createPost(
      new Request("https://fazcco.com/api/admin/coupons", {
        method: "POST",
        headers: SAME_ORIGIN_HEADERS,
        body: JSON.stringify({ code: "SAVE200", discountType: "percentage", discountValue: 150 }),
      }),
    );
    expect(badPct.status).toBe(400);

    mockCreateAdminCoupon.mockResolvedValueOnce({
      publicId: "01COUPON000000000000000001",
      code: "WELCOME10",
    });

    const ok = await createPost(
      new Request("https://fazcco.com/api/admin/coupons", {
        method: "POST",
        headers: SAME_ORIGIN_HEADERS,
        body: JSON.stringify({
          code: "welcome10",
          discountType: "percentage",
          discountValue: 10,
          minOrderPaise: 50000,
        }),
      }),
    );
    expect(ok.status).toBe(201);
    expect(mockCreateAdminCoupon).toHaveBeenCalledWith(
      expect.objectContaining({ code: "WELCOME10", discountType: "percentage", discountValue: 10 }),
      expect.objectContaining({ adminPublicId: "01ADMIN" }),
    );
  });

  it("GET / PATCH / DELETE /api/admin/coupons/[publicId] enforce validation, CSRF, and conflict handling", async () => {
    mockRequireAdminPermission.mockResolvedValue({
      publicId: "01ADMIN",
      roleSlug: "store_manager",
      permissions: ["coupons:write"],
    });

    const badId = await detailGet(new Request("https://fazcco.com/api/admin/coupons/bad!id"), {
      params: Promise.resolve({ publicId: "bad!id" }),
    });
    expect(badId.status).toBe(400);

    mockGetAdminCouponByPublicId.mockResolvedValueOnce({ publicId: "01COUPON000000000000000001", code: "SAVE10" });
    const getOk = await detailGet(new Request("https://fazcco.com/api/admin/coupons/01COUPON000000000000000001"), {
      params: Promise.resolve({ publicId: "01COUPON000000000000000001" }),
    });
    expect(getOk.status).toBe(200);

    mockPatchAdminCoupon.mockResolvedValueOnce({ publicId: "01COUPON000000000000000001", isActive: false });
    const patchOk = await patchCoupon(
      new Request("https://fazcco.com/api/admin/coupons/01COUPON000000000000000001", {
        method: "PATCH",
        headers: SAME_ORIGIN_HEADERS,
        body: JSON.stringify({ isActive: false }),
      }),
      { params: Promise.resolve({ publicId: "01COUPON000000000000000001" }) },
    );
    expect(patchOk.status).toBe(200);

    mockDeleteAdminCoupon.mockRejectedValueOnce(new ConflictError("Used coupon cannot be deleted."));
    const delConflict = await deleteCoupon(
      new Request("https://fazcco.com/api/admin/coupons/01COUPON000000000000000001", {
        method: "DELETE",
        headers: SAME_ORIGIN_HEADERS,
      }),
      { params: Promise.resolve({ publicId: "01COUPON000000000000000001" }) },
    );
    expect(delConflict.status).toBe(409);
  });
});
