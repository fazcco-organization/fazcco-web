import { beforeEach, describe, expect, it, vi } from "vitest";
import { AuthenticationError, AuthorizationError, ConflictError, NotFoundError } from "@/lib/errors";

const mockRequireAdminPermission = vi.fn();
const mockListAdminOrders = vi.fn();
const mockGetAdminOrderDetail = vi.fn();
const mockTransitionAdminOrderStatus = vi.fn();

vi.mock("@/lib/auth/admin-auth", () => ({
  requireAdminPermission: (...args: unknown[]) => mockRequireAdminPermission(...args),
}));

vi.mock("@/features/orders/admin-service", () => ({
  listAdminOrders: (...args: unknown[]) => mockListAdminOrders(...args),
  getAdminOrderDetail: (...args: unknown[]) => mockGetAdminOrderDetail(...args),
  transitionAdminOrderStatus: (...args: unknown[]) => mockTransitionAdminOrderStatus(...args),
}));

vi.mock("@/lib/db", () => ({
  classifyDbError: () => "error",
}));

vi.mock("@/lib/auth/rate-limit", () => ({
  enforceRateLimit: vi.fn().mockResolvedValue(undefined),
}));

import { GET as listGet } from "./route";
import { GET as detailGet } from "./[orderNumber]/route";
import { PATCH as statusPatch } from "./[orderNumber]/status/route";

const SAME_ORIGIN_HEADERS = {
  "content-type": "application/json",
  origin: "https://fazcco.com",
  host: "fazcco.com",
};

describe("admin orders API routes", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("GET /api/admin/orders enforces orders:read, validates query params, and delegates to listAdminOrders", async () => {
    mockRequireAdminPermission.mockRejectedValueOnce(new AuthenticationError("Admin authentication required."));
    expect((await listGet(new Request("https://fazcco.com/api/admin/orders"))).status).toBe(401);

    mockRequireAdminPermission.mockRejectedValueOnce(new AuthorizationError("Missing required permission: orders:read"));
    expect((await listGet(new Request("https://fazcco.com/api/admin/orders"))).status).toBe(403);

    mockRequireAdminPermission.mockResolvedValueOnce({ id: 1, publicId: "01ADMIN1" });
    const badQueryRes = await listGet(
      new Request("https://fazcco.com/api/admin/orders?dateFrom=2026-12-25&dateTo=2026-12-01"),
    );
    expect(badQueryRes.status).toBe(400);
    expect(mockListAdminOrders).not.toHaveBeenCalled();

    mockRequireAdminPermission.mockResolvedValueOnce({ id: 1, publicId: "01ADMIN1" });
    mockListAdminOrders.mockResolvedValueOnce({ items: [], total: 0, page: 1, pageSize: 25, totalPages: 1 });
    const okRes = await listGet(
      new Request("https://fazcco.com/api/admin/orders?q=FZC&status=confirmed&paymentStatus=paid&page=2"),
    );
    expect(okRes.status).toBe(200);
    expect(mockRequireAdminPermission).toHaveBeenLastCalledWith("orders:read");
    expect(mockListAdminOrders).toHaveBeenCalledWith(
      expect.objectContaining({
        q: "FZC",
        status: "confirmed",
        paymentStatus: "paid",
        page: 2,
        pageSize: 25,
      }),
    );
  });

  it("GET /api/admin/orders/[orderNumber] enforces orders:read, handles 404, and delegates to getAdminOrderDetail", async () => {
    mockRequireAdminPermission.mockRejectedValueOnce(new AuthenticationError("Admin authentication required."));
    expect(
      (
        await detailGet(new Request("https://fazcco.com/api/admin/orders/FZC-1"), {
          params: Promise.resolve({ orderNumber: "FZC-1" }),
        })
      ).status,
    ).toBe(401);

    mockRequireAdminPermission.mockRejectedValueOnce(new AuthorizationError("Missing required permission: orders:read"));
    expect(
      (
        await detailGet(new Request("https://fazcco.com/api/admin/orders/FZC-1"), {
          params: Promise.resolve({ orderNumber: "FZC-1" }),
        })
      ).status,
    ).toBe(403);

    mockRequireAdminPermission.mockResolvedValueOnce({ id: 1, publicId: "01ADMIN1" });
    mockGetAdminOrderDetail.mockRejectedValueOnce(new NotFoundError("Order not found."));
    expect(
      (
        await detailGet(new Request("https://fazcco.com/api/admin/orders/FZC-MISSING"), {
          params: Promise.resolve({ orderNumber: "FZC-MISSING" }),
        })
      ).status,
    ).toBe(404);

    mockRequireAdminPermission.mockResolvedValueOnce({ id: 1, publicId: "01ADMIN1" });
    mockGetAdminOrderDetail.mockResolvedValueOnce({ orderNumber: "FZC-1", status: "confirmed" });
    const okRes = await detailGet(new Request("https://fazcco.com/api/admin/orders/FZC-1"), {
      params: Promise.resolve({ orderNumber: "FZC-1" }),
    });
    expect(okRes.status).toBe(200);
    expect(await okRes.json()).toEqual({ order: { orderNumber: "FZC-1", status: "confirmed" } });
    expect(mockGetAdminOrderDetail).toHaveBeenCalledWith("FZC-1");
  });

  it("PATCH /api/admin/orders/[orderNumber]/status enforces CSRF, auth, RBAC, validation, and derives actor from session", async () => {
    const csrfRes = await statusPatch(
      new Request("https://fazcco.com/api/admin/orders/FZC-1/status", {
        method: "PATCH",
        headers: { ...SAME_ORIGIN_HEADERS, origin: "https://evil.example" },
        body: JSON.stringify({ toStatus: "confirmed" }),
      }),
      { params: Promise.resolve({ orderNumber: "FZC-1" }) },
    );
    expect(csrfRes.status).toBe(403);
    expect(mockRequireAdminPermission).not.toHaveBeenCalled();

    mockRequireAdminPermission.mockRejectedValueOnce(new AuthenticationError("Admin authentication required."));
    const unauthRes = await statusPatch(
      new Request("https://fazcco.com/api/admin/orders/FZC-1/status", {
        method: "PATCH",
        headers: SAME_ORIGIN_HEADERS,
        body: JSON.stringify({ toStatus: "confirmed" }),
      }),
      { params: Promise.resolve({ orderNumber: "FZC-1" }) },
    );
    expect(unauthRes.status).toBe(401);

    mockRequireAdminPermission.mockRejectedValueOnce(
      new AuthorizationError("Missing required permission: orders:write"),
    );
    const rbacRes = await statusPatch(
      new Request("https://fazcco.com/api/admin/orders/FZC-1/status", {
        method: "PATCH",
        headers: SAME_ORIGIN_HEADERS,
        body: JSON.stringify({ toStatus: "confirmed" }),
      }),
      { params: Promise.resolve({ orderNumber: "FZC-1" }) },
    );
    expect(rbacRes.status).toBe(403);

    mockRequireAdminPermission.mockResolvedValueOnce({ id: 7, publicId: "01ADMIN7" });
    const badBodyRes = await statusPatch(
      new Request("https://fazcco.com/api/admin/orders/FZC-1/status", {
        method: "PATCH",
        headers: SAME_ORIGIN_HEADERS,
        body: JSON.stringify({ toStatus: "not_a_real_status" }),
      }),
      { params: Promise.resolve({ orderNumber: "FZC-1" }) },
    );
    expect(badBodyRes.status).toBe(400);
    expect(mockTransitionAdminOrderStatus).not.toHaveBeenCalled();

    // Client-supplied actorId/adminId/paymentStatus must be ignored; actor comes strictly from authenticated session
    mockRequireAdminPermission.mockResolvedValueOnce({ id: 7, publicId: "01ADMIN7" });
    mockTransitionAdminOrderStatus.mockResolvedValueOnce({ orderNumber: "FZC-1", status: "confirmed" });
    const okRes = await statusPatch(
      new Request("https://fazcco.com/api/admin/orders/FZC-1/status", {
        method: "PATCH",
        headers: { ...SAME_ORIGIN_HEADERS, "x-forwarded-for": "203.0.113.10" },
        body: JSON.stringify({
          toStatus: "confirmed",
          note: "Verified",
          actorId: "01FAKE_ADMIN",
          adminId: 999,
          paymentStatus: "paid",
        }),
      }),
      { params: Promise.resolve({ orderNumber: "FZC-1" }) },
    );
    expect(okRes.status).toBe(200);
    expect(mockRequireAdminPermission).toHaveBeenLastCalledWith("orders:write");
    expect(mockTransitionAdminOrderStatus).toHaveBeenCalledWith(
      "FZC-1",
      { toStatus: "confirmed", note: "Verified" },
      { adminId: 7, adminPublicId: "01ADMIN7", ip: "203.0.113.10" },
    );
  });

  it("maps ConflictError to 409 and hides internal details on unexpected errors", async () => {
    mockRequireAdminPermission.mockResolvedValueOnce({ id: 7, publicId: "01ADMIN7" });
    mockTransitionAdminOrderStatus.mockRejectedValueOnce(
      new ConflictError("Order cannot be confirmed until payment is marked paid."),
    );
    const conflictRes = await statusPatch(
      new Request("https://fazcco.com/api/admin/orders/FZC-1/status", {
        method: "PATCH",
        headers: SAME_ORIGIN_HEADERS,
        body: JSON.stringify({ toStatus: "confirmed" }),
      }),
      { params: Promise.resolve({ orderNumber: "FZC-1" }) },
    );
    expect(conflictRes.status).toBe(409);

    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    mockRequireAdminPermission.mockResolvedValueOnce({ id: 1, publicId: "01ADMIN1" });
    mockListAdminOrders.mockRejectedValueOnce(new Error("SENSITIVE_SQL_CONNECTION_STRING_LEAK"));
    const internalRes = await listGet(new Request("https://fazcco.com/api/admin/orders"));
    expect(internalRes.status).toBe(500);
    const internalJson = await internalRes.json();
    expect(JSON.stringify(internalJson)).not.toContain("SENSITIVE_SQL_CONNECTION_STRING_LEAK");
    errSpy.mockRestore();
  });
});
