import { beforeEach, describe, expect, it, vi } from "vitest";
import { AuthorizationError } from "@/lib/errors";
import { DEFAULT_ROLE_PERMISSIONS } from "@/lib/auth/permissions";

const mockRequireAdminPermission = vi.fn();
const mockAssertSameOrigin = vi.fn();
const mockEnforceRateLimit = vi.fn();
const mockListAdminCustomers = vi.fn();
const mockGetAdminCustomerDetail = vi.fn();
const mockSetAdminCustomerStatus = vi.fn();

vi.mock("@/lib/auth/admin-auth", () => ({
  requireAdminPermission: (...args: unknown[]) => mockRequireAdminPermission(...args),
}));

vi.mock("@/lib/auth/csrf", () => ({
  assertSameOrigin: (...args: unknown[]) => mockAssertSameOrigin(...args),
}));

vi.mock("@/lib/auth/rate-limit", () => ({
  enforceRateLimit: (...args: unknown[]) => mockEnforceRateLimit(...args),
}));

vi.mock("@/features/customers/admin-service", () => ({
  listAdminCustomers: (...args: unknown[]) => mockListAdminCustomers(...args),
  getAdminCustomerDetail: (...args: unknown[]) => mockGetAdminCustomerDetail(...args),
  setAdminCustomerStatus: (...args: unknown[]) => mockSetAdminCustomerStatus(...args),
}));

import { GET as listRoute } from "./route";
import { GET as detailRoute, PATCH as patchRoute } from "./[id]/route";

const VALID_REG_ID = "reg_01ARZ3NDEKTSV4RRFFQ69G5FAV";

describe("/api/admin/customers routes", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRequireAdminPermission.mockResolvedValue({
      id: 1,
      publicId: "01ADMIN",
      email: "admin@fazcco.com",
      name: "Admin",
      roleId: 2,
      roleSlug: "store_manager",
      permissions: DEFAULT_ROLE_PERMISSIONS.store_manager!,
    });
  });

  it("enforces customers:read on GET /api/admin/customers and validates query params", async () => {
    mockListAdminCustomers.mockResolvedValue({
      items: [],
      summary: { totalCustomers: 0, registeredCustomers: 0, guestCustomers: 0 },
      total: 0,
      page: 1,
      pageSize: 20,
      totalPages: 1,
    });

    const res = await listRoute(new Request("http://localhost:3000/api/admin/customers?type=guest&sort=spent_desc"));
    expect(res.status).toBe(200);
    expect(mockRequireAdminPermission).toHaveBeenCalledWith("customers:read");
    expect(mockListAdminCustomers).toHaveBeenCalledWith(
      expect.objectContaining({ type: "guest", sort: "spent_desc", page: 1, pageSize: 20 }),
    );

    const badRes = await listRoute(new Request("http://localhost:3000/api/admin/customers?type=invalid"));
    expect(badRes.status).toBe(400);
  });

  it("enforces customers:read on GET /api/admin/customers/[id] and rejects malformed IDs", async () => {
    mockGetAdminCustomerDetail.mockResolvedValue({
      id: VALID_REG_ID,
      customerType: "registered",
      name: "Asha",
      email: "asha@example.com",
      phone: null,
      accountStatus: "active",
      emailVerified: true,
      registeredAt: new Date().toISOString(),
      firstOrderAt: null,
      lastOrderAt: null,
      totalOrders: 0,
      lifetimeSpentPaise: 0,
      savedAddresses: [],
      recentShippingAddresses: [],
      orders: [],
    });

    const okRes = await detailRoute(new Request(`http://localhost:3000/api/admin/customers/${VALID_REG_ID}`), {
      params: Promise.resolve({ id: VALID_REG_ID }),
    });
    expect(okRes.status).toBe(200);
    const json = await okRes.json();
    expect(json.customer.passwordHash).toBeUndefined();

    const badRes = await detailRoute(new Request("http://localhost:3000/api/admin/customers/raw@email.com"), {
      params: Promise.resolve({ id: "raw@email.com" }),
    });
    expect(badRes.status).toBe(400);
  });

  it("enforces CSRF, customers:write RBAC, and rate limit on PATCH /api/admin/customers/[id]", async () => {
    mockAssertSameOrigin.mockImplementationOnce(() => {
      throw new AuthorizationError("Cross-site request rejected.");
    });

    const csrfRes = await patchRoute(
      new Request(`http://localhost:3000/api/admin/customers/${VALID_REG_ID}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ isActive: false }),
      }),
      { params: Promise.resolve({ id: VALID_REG_ID }) },
    );
    expect(csrfRes.status).toBe(403);

    // Simulate order_fulfillment lacking customers:write
    mockRequireAdminPermission.mockRejectedValueOnce(new AuthorizationError("Missing required permission: customers:write"));
    const rbacRes = await patchRoute(
      new Request(`http://localhost:3000/api/admin/customers/${VALID_REG_ID}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ isActive: false }),
      }),
      { params: Promise.resolve({ id: VALID_REG_ID }) },
    );
    expect(rbacRes.status).toBe(403);

    // Authorized store_manager
    mockSetAdminCustomerStatus.mockResolvedValue({
      customer: { id: VALID_REG_ID, accountStatus: "inactive" },
      changed: true,
      revokedSessions: 1,
    });
    const okRes = await patchRoute(
      new Request(`http://localhost:3000/api/admin/customers/${VALID_REG_ID}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ isActive: false, reason: "Requested closure" }),
      }),
      { params: Promise.resolve({ id: VALID_REG_ID }) },
    );
    expect(okRes.status).toBe(200);
    expect(mockRequireAdminPermission).toHaveBeenCalledWith("customers:write");
    expect(mockEnforceRateLimit).toHaveBeenCalled();
    expect(mockSetAdminCustomerStatus).toHaveBeenCalledWith(
      VALID_REG_ID,
      { isActive: false, reason: "Requested closure" },
      expect.objectContaining({ adminPublicId: "01ADMIN" }),
    );
  });
});
