import { beforeEach, describe, expect, it, vi } from "vitest";
import { AuthenticationError, AuthorizationError, DatabaseUnavailableError } from "@/lib/errors";

const mockRequireAdminPermission = vi.fn();
const mockGetAdminDashboardData = vi.fn();

vi.mock("@/lib/auth/admin-auth", () => ({
  requireAdminPermission: (...args: unknown[]) => mockRequireAdminPermission(...args),
}));

vi.mock("@/features/admin/dashboard", () => ({
  getAdminDashboardData: (...args: unknown[]) => mockGetAdminDashboardData(...args),
}));

vi.mock("@/lib/db", () => ({
  classifyDbError: (err: unknown) => (err instanceof DatabaseUnavailableError ? "unavailable" : "error"),
}));

import { GET } from "./route";

describe("GET /api/admin/dashboard", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns 401 when unauthenticated", async () => {
    mockRequireAdminPermission.mockRejectedValue(new AuthenticationError("Admin authentication required."));
    const res = await GET();
    expect(res.status).toBe(401);
  });

  it("returns 403 when admin lacks dashboard:read permission", async () => {
    mockRequireAdminPermission.mockRejectedValue(new AuthorizationError("Missing required permission: dashboard:read"));
    const res = await GET();
    expect(res.status).toBe(403);
  });

  it("returns 503 when database is unavailable", async () => {
    mockRequireAdminPermission.mockResolvedValue({ id: 1, roleSlug: "super_admin", permissions: ["dashboard:read"] });
    mockGetAdminDashboardData.mockRejectedValue(new DatabaseUnavailableError("Dashboard data is temporarily unavailable."));
    const res = await GET();
    expect(res.status).toBe(503);
  });

  it("returns 200 with dashboard payload when authorized", async () => {
    mockRequireAdminPermission.mockResolvedValue({ id: 1, roleSlug: "super_admin", permissions: ["dashboard:read"] });
    mockGetAdminDashboardData.mockResolvedValue({
      orders: {
        totalOrders: 1,
        totalRevenuePaise: 50000,
        pendingOrders: 0,
        processingOrders: 0,
        shippedOrders: 0,
        deliveredOrders: 1,
        cancelledOrders: 0,
        pendingPayments: 0,
      },
      inventory: {
        activeProducts: 2,
        totalUnitsAvailable: 20,
        lowStockProducts: 0,
        outOfStockProducts: 0,
      },
      recentOrders: [],
    });

    const res = await GET();
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.dashboard.orders.totalRevenuePaise).toBe(50000);
  });
});
