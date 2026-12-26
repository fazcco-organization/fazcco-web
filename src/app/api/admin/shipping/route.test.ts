import { beforeEach, describe, expect, it, vi } from "vitest";
import { AuthenticationError, AuthorizationError, NotFoundError } from "@/lib/errors";

const mockRequireAdminPermission = vi.fn();
const mockListAdminShippingRules = vi.fn();
const mockUpsertAdminShippingRule = vi.fn();
const mockPatchAdminShippingRule = vi.fn();

vi.mock("@/lib/auth/admin-auth", () => ({
  requireAdminPermission: (...args: unknown[]) => mockRequireAdminPermission(...args),
}));

vi.mock("@/features/shipping/admin-service", () => ({
  listAdminShippingRules: (...args: unknown[]) => mockListAdminShippingRules(...args),
  upsertAdminShippingRule: (...args: unknown[]) => mockUpsertAdminShippingRule(...args),
  patchAdminShippingRule: (...args: unknown[]) => mockPatchAdminShippingRule(...args),
}));

import { GET as listGet } from "./route";
import { PATCH as patchRule, PUT as putRule } from "./[stateCode]/route";

const SAME_ORIGIN_HEADERS = {
  "content-type": "application/json",
  origin: "https://fazcco.com",
  host: "fazcco.com",
};

describe("admin shipping API routes", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("GET /api/admin/shipping enforces authentication, RBAC, and query validation", async () => {
    mockRequireAdminPermission.mockRejectedValueOnce(new AuthenticationError("Admin authentication required."));
    const unauth = await listGet(new Request("https://fazcco.com/api/admin/shipping"));
    expect(unauth.status).toBe(401);

    mockRequireAdminPermission.mockRejectedValueOnce(new AuthorizationError("Missing required permission: shipping:write"));
    const forbidden = await listGet(new Request("https://fazcco.com/api/admin/shipping"));
    expect(forbidden.status).toBe(403);

    mockRequireAdminPermission.mockResolvedValue({
      publicId: "01ADMIN",
      roleSlug: "store_manager",
      permissions: ["shipping:write"],
    });

    const invalidQuery = await listGet(new Request("https://fazcco.com/api/admin/shipping?status=bogus"));
    expect(invalidQuery.status).toBe(400);

    mockListAdminShippingRules.mockResolvedValueOnce({
      items: [],
      summary: { totalStates: 36, configuredCount: 0, activeCount: 0, inactiveCount: 0, unconfiguredCount: 36 },
    });
    const ok = await listGet(new Request("https://fazcco.com/api/admin/shipping?q=kerala&status=active"));
    expect(ok.status).toBe(200);
    expect(mockListAdminShippingRules).toHaveBeenCalledWith({ q: "kerala", status: "active" });
  });

  it("PUT /api/admin/shipping/[stateCode] enforces CSRF, RBAC, state validation, and paise validation", async () => {
    const csrfRes = await putRule(
      new Request("https://fazcco.com/api/admin/shipping/KL", {
        method: "PUT",
        headers: { ...SAME_ORIGIN_HEADERS, origin: "https://evil.example" },
        body: JSON.stringify({ chargePaise: 6000 }),
      }),
      { params: Promise.resolve({ stateCode: "KL" }) },
    );
    expect(csrfRes.status).toBe(403);

    mockRequireAdminPermission.mockRejectedValueOnce(new AuthorizationError("Missing required permission: shipping:write"));
    const rbacRes = await putRule(
      new Request("https://fazcco.com/api/admin/shipping/KL", {
        method: "PUT",
        headers: SAME_ORIGIN_HEADERS,
        body: JSON.stringify({ chargePaise: 6000 }),
      }),
      { params: Promise.resolve({ stateCode: "KL" }) },
    );
    expect(rbacRes.status).toBe(403);

    mockRequireAdminPermission.mockResolvedValue({
      publicId: "01ADMIN",
      roleSlug: "super_admin",
      permissions: ["shipping:write"],
    });

    const badState = await putRule(
      new Request("https://fazcco.com/api/admin/shipping/ZZ", {
        method: "PUT",
        headers: SAME_ORIGIN_HEADERS,
        body: JSON.stringify({ chargePaise: 6000 }),
      }),
      { params: Promise.resolve({ stateCode: "ZZ" }) },
    );
    expect(badState.status).toBe(400);

    const negativeCharge = await putRule(
      new Request("https://fazcco.com/api/admin/shipping/KL", {
        method: "PUT",
        headers: SAME_ORIGIN_HEADERS,
        body: JSON.stringify({ chargePaise: -100 }),
      }),
      { params: Promise.resolve({ stateCode: "KL" }) },
    );
    expect(negativeCharge.status).toBe(400);

    const floatCharge = await putRule(
      new Request("https://fazcco.com/api/admin/shipping/KL", {
        method: "PUT",
        headers: SAME_ORIGIN_HEADERS,
        body: JSON.stringify({ chargePaise: 59.5 }),
      }),
      { params: Promise.resolve({ stateCode: "KL" }) },
    );
    expect(floatCharge.status).toBe(400);

    const badDays = await putRule(
      new Request("https://fazcco.com/api/admin/shipping/KL", {
        method: "PUT",
        headers: SAME_ORIGIN_HEADERS,
        body: JSON.stringify({ chargePaise: 6000, estimatedDaysMin: 5, estimatedDaysMax: 2 }),
      }),
      { params: Promise.resolve({ stateCode: "KL" }) },
    );
    expect(badDays.status).toBe(400);

    mockUpsertAdminShippingRule.mockResolvedValueOnce({
      publicId: "01RULE1",
      stateCode: "KL",
      stateName: "Kerala",
      configured: true,
      chargePaise: 6000,
      freeOverPaise: 99900,
      estimatedDaysMin: 2,
      estimatedDaysMax: 4,
      isActive: true,
      createdAt: "2026-12-26T09:00:00.000Z",
      updatedAt: "2026-12-26T09:00:00.000Z",
    });

    const ok = await putRule(
      new Request("https://fazcco.com/api/admin/shipping/kl", {
        method: "PUT",
        headers: SAME_ORIGIN_HEADERS,
        body: JSON.stringify({
          chargePaise: 6000,
          freeOverPaise: 99900,
          estimatedDaysMin: 2,
          estimatedDaysMax: 4,
          isActive: true,
        }),
      }),
      { params: Promise.resolve({ stateCode: "kl" }) },
    );
    expect(ok.status).toBe(200);
    expect(mockUpsertAdminShippingRule).toHaveBeenCalledWith(
      "KL",
      {
        chargePaise: 6000,
        freeOverPaise: 99900,
        estimatedDaysMin: 2,
        estimatedDaysMax: 4,
        isActive: true,
      },
      { adminPublicId: "01ADMIN", ip: null },
    );
  });

  it("PATCH /api/admin/shipping/[stateCode] enforces validation, status toggle, and 404 for unconfigured state", async () => {
    mockRequireAdminPermission.mockResolvedValue({
      publicId: "01ADMIN",
      roleSlug: "super_admin",
      permissions: ["shipping:write"],
    });

    const emptyPatch = await patchRule(
      new Request("https://fazcco.com/api/admin/shipping/KL", {
        method: "PATCH",
        headers: SAME_ORIGIN_HEADERS,
        body: JSON.stringify({}),
      }),
      { params: Promise.resolve({ stateCode: "KL" }) },
    );
    expect(emptyPatch.status).toBe(400);

    const negativePatch = await patchRule(
      new Request("https://fazcco.com/api/admin/shipping/KL", {
        method: "PATCH",
        headers: SAME_ORIGIN_HEADERS,
        body: JSON.stringify({ chargePaise: -50 }),
      }),
      { params: Promise.resolve({ stateCode: "KL" }) },
    );
    expect(negativePatch.status).toBe(400);

    mockPatchAdminShippingRule.mockRejectedValueOnce(new NotFoundError("Shipping rule for Goa is not configured yet."));
    const notFoundRes = await patchRule(
      new Request("https://fazcco.com/api/admin/shipping/GA", {
        method: "PATCH",
        headers: SAME_ORIGIN_HEADERS,
        body: JSON.stringify({ isActive: false }),
      }),
      { params: Promise.resolve({ stateCode: "GA" }) },
    );
    expect(notFoundRes.status).toBe(404);

    mockPatchAdminShippingRule.mockResolvedValueOnce({
      publicId: "01RULE1",
      stateCode: "KL",
      stateName: "Kerala",
      configured: true,
      chargePaise: 6000,
      freeOverPaise: 99900,
      estimatedDaysMin: 2,
      estimatedDaysMax: 4,
      isActive: false,
      createdAt: "2026-12-26T09:00:00.000Z",
      updatedAt: "2026-12-26T09:05:00.000Z",
    });

    const ok = await patchRule(
      new Request("https://fazcco.com/api/admin/shipping/KL", {
        method: "PATCH",
        headers: SAME_ORIGIN_HEADERS,
        body: JSON.stringify({ isActive: false }),
      }),
      { params: Promise.resolve({ stateCode: "KL" }) },
    );
    expect(ok.status).toBe(200);
    expect(mockPatchAdminShippingRule).toHaveBeenCalledWith(
      "KL",
      { isActive: false },
      { adminPublicId: "01ADMIN", ip: null },
    );
  });
});
