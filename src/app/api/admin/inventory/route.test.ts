import { beforeEach, describe, expect, it, vi } from "vitest";
import { AuthenticationError, AuthorizationError, ConflictError } from "@/lib/errors";

const mockRequireAdminPermission = vi.fn();
const mockListAdminInventory = vi.fn();
const mockAdjustInventoryStock = vi.fn();
const mockUpdateInventoryThreshold = vi.fn();
const mockListVariantMovements = vi.fn();

vi.mock("@/lib/auth/admin-auth", () => ({
  requireAdminPermission: (...args: unknown[]) => mockRequireAdminPermission(...args),
}));

vi.mock("@/features/inventory/admin-service", () => ({
  listAdminInventory: (...args: unknown[]) => mockListAdminInventory(...args),
  adjustInventoryStock: (...args: unknown[]) => mockAdjustInventoryStock(...args),
  updateInventoryThreshold: (...args: unknown[]) => mockUpdateInventoryThreshold(...args),
  listVariantMovements: (...args: unknown[]) => mockListVariantMovements(...args),
}));

vi.mock("@/lib/db", () => ({
  classifyDbError: () => "error",
}));

vi.mock("@/lib/auth/rate-limit", () => ({
  enforceRateLimit: vi.fn().mockResolvedValue(undefined),
}));

import { GET as listGet } from "./route";
import { POST as adjustPost } from "./[variantPublicId]/adjust/route";
import { PATCH as thresholdPatch } from "./[variantPublicId]/threshold/route";
import { GET as movementsGet } from "./[variantPublicId]/movements/route";

const SAME_ORIGIN_HEADERS = {
  "content-type": "application/json",
  origin: "https://fazcco.com",
  host: "fazcco.com",
};

describe("admin inventory API routes", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("GET /api/admin/inventory enforces inventory:read", async () => {
    mockRequireAdminPermission.mockRejectedValueOnce(new AuthenticationError("Admin authentication required."));
    expect((await listGet(new Request("https://fazcco.com/api/admin/inventory"))).status).toBe(401);

    mockRequireAdminPermission.mockRejectedValueOnce(new AuthorizationError("Missing required permission: inventory:read"));
    expect((await listGet(new Request("https://fazcco.com/api/admin/inventory"))).status).toBe(403);

    mockRequireAdminPermission.mockResolvedValueOnce({ id: 1, publicId: "01ADMIN" });
    mockListAdminInventory.mockResolvedValueOnce({
      overview: { trackedVariants: 0, totalOnHand: 0, totalReserved: 0, totalAvailable: 0, lowStockVariants: 0, outOfStockVariants: 0 },
      items: [],
      total: 0,
      page: 1,
      pageSize: 25,
      totalPages: 1,
    });
    expect((await listGet(new Request("https://fazcco.com/api/admin/inventory"))).status).toBe(200);
  });

  it("POST /api/admin/inventory/[variantPublicId]/adjust enforces CSRF, RBAC, validation, and conflict handling", async () => {
    const csrfRes = await adjustPost(
      new Request("https://fazcco.com/api/admin/inventory/01VAR1/adjust", {
        method: "POST",
        headers: { ...SAME_ORIGIN_HEADERS, origin: "https://evil.example" },
        body: JSON.stringify({}),
      }),
      { params: Promise.resolve({ variantPublicId: "01VAR1" }) },
    );
    expect(csrfRes.status).toBe(403);

    mockRequireAdminPermission.mockRejectedValueOnce(new AuthorizationError("Missing required permission: inventory:write"));
    const rbacRes = await adjustPost(
      new Request("https://fazcco.com/api/admin/inventory/01VAR1/adjust", {
        method: "POST",
        headers: SAME_ORIGIN_HEADERS,
        body: JSON.stringify({ mode: "increase", quantity: 5, reason: "manual_increase", note: "Batch 1" }),
      }),
      { params: Promise.resolve({ variantPublicId: "01VAR1" }) },
    );
    expect(rbacRes.status).toBe(403);

    mockRequireAdminPermission.mockResolvedValue({ id: 1, publicId: "01ADMIN" });

    // Zero quantity for increase -> 400
    const zeroRes = await adjustPost(
      new Request("https://fazcco.com/api/admin/inventory/01VAR1/adjust", {
        method: "POST",
        headers: SAME_ORIGIN_HEADERS,
        body: JSON.stringify({ mode: "increase", quantity: 0, reason: "manual_increase", note: "Batch 1" }),
      }),
      { params: Promise.resolve({ variantPublicId: "01VAR1" }) },
    );
    expect(zeroRes.status).toBe(400);

    // Negative quantity -> 400
    const negRes = await adjustPost(
      new Request("https://fazcco.com/api/admin/inventory/01VAR1/adjust", {
        method: "POST",
        headers: SAME_ORIGIN_HEADERS,
        body: JSON.stringify({ mode: "set", quantity: -5, reason: "manual_correction", note: "Fix" }),
      }),
      { params: Promise.resolve({ variantPublicId: "01VAR1" }) },
    );
    expect(negRes.status).toBe(400);

    // Short/missing note -> 400
    const noNoteRes = await adjustPost(
      new Request("https://fazcco.com/api/admin/inventory/01VAR1/adjust", {
        method: "POST",
        headers: SAME_ORIGIN_HEADERS,
        body: JSON.stringify({ mode: "increase", quantity: 5, reason: "manual_increase", note: "ok" }),
      }),
      { params: Promise.resolve({ variantPublicId: "01VAR1" }) },
    );
    expect(noNoteRes.status).toBe(400);

    // Conflict (on_hand < reserved or concurrent change) -> 409
    mockAdjustInventoryStock.mockRejectedValueOnce(new ConflictError("Cannot set below reserved"));
    const conflictRes = await adjustPost(
      new Request("https://fazcco.com/api/admin/inventory/01VAR1/adjust", {
        method: "POST",
        headers: SAME_ORIGIN_HEADERS,
        body: JSON.stringify({ mode: "decrease", quantity: 5, reason: "manual_decrease", note: "Damaged" }),
      }),
      { params: Promise.resolve({ variantPublicId: "01VAR1" }) },
    );
    expect(conflictRes.status).toBe(409);

    mockAdjustInventoryStock.mockResolvedValueOnce({ variantPublicId: "01VAR1", onHand: 15, reserved: 2, available: 13, delta: 5 });
    const okRes = await adjustPost(
      new Request("https://fazcco.com/api/admin/inventory/01VAR1/adjust", {
        method: "POST",
        headers: SAME_ORIGIN_HEADERS,
        body: JSON.stringify({ mode: "increase", quantity: 5, reason: "manual_increase", note: "Restock" }),
      }),
      { params: Promise.resolve({ variantPublicId: "01VAR1" }) },
    );
    expect(okRes.status).toBe(200);
  });

  it("PATCH /threshold & GET /movements enforce permissions and validation", async () => {
    mockRequireAdminPermission.mockResolvedValue({ id: 1, publicId: "01ADMIN" });

    const badThresh = await thresholdPatch(
      new Request("https://fazcco.com/api/admin/inventory/01VAR1/threshold", {
        method: "PATCH",
        headers: SAME_ORIGIN_HEADERS,
        body: JSON.stringify({ lowStockThreshold: -1 }),
      }),
      { params: Promise.resolve({ variantPublicId: "01VAR1" }) },
    );
    expect(badThresh.status).toBe(400);

    mockUpdateInventoryThreshold.mockResolvedValueOnce({ variantPublicId: "01VAR1", lowStockThreshold: 10 });
    const okThresh = await thresholdPatch(
      new Request("https://fazcco.com/api/admin/inventory/01VAR1/threshold", {
        method: "PATCH",
        headers: SAME_ORIGIN_HEADERS,
        body: JSON.stringify({ lowStockThreshold: 10 }),
      }),
      { params: Promise.resolve({ variantPublicId: "01VAR1" }) },
    );
    expect(okThresh.status).toBe(200);

    mockListVariantMovements.mockResolvedValueOnce({
      variantPublicId: "01VAR1",
      productName: "Face Wash",
      variantLabel: "100 ml",
      sku: "FW-100",
      onHand: 10,
      reserved: 0,
      available: 10,
      items: [],
      total: 0,
      page: 1,
      pageSize: 15,
      totalPages: 1,
    });
    const histRes = await movementsGet(
      new Request("https://fazcco.com/api/admin/inventory/01VAR1/movements?reasonGroup=manual&page=1"),
      { params: Promise.resolve({ variantPublicId: "01VAR1" }) },
    );
    expect(histRes.status).toBe(200);
    expect(mockListVariantMovements).toHaveBeenCalledWith("01VAR1", expect.objectContaining({ reasonGroup: "manual", page: 1 }));
  });
});
