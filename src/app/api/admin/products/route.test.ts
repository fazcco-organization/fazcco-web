import { beforeEach, describe, expect, it, vi } from "vitest";
import { AuthenticationError, AuthorizationError, ConflictError, NotFoundError } from "@/lib/errors";

const mockRequireAdminPermission = vi.fn();
const mockListAdminProducts = vi.fn();
const mockCreateAdminProduct = vi.fn();
const mockGetAdminProductDetail = vi.fn();
const mockUpdateAdminProduct = vi.fn();
const mockDeleteAdminProduct = vi.fn();

vi.mock("@/lib/auth/admin-auth", () => ({
  requireAdminPermission: (...args: unknown[]) => mockRequireAdminPermission(...args),
}));

vi.mock("@/features/products/admin-service", () => ({
  listAdminProducts: (...args: unknown[]) => mockListAdminProducts(...args),
  createAdminProduct: (...args: unknown[]) => mockCreateAdminProduct(...args),
  getAdminProductDetail: (...args: unknown[]) => mockGetAdminProductDetail(...args),
  updateAdminProduct: (...args: unknown[]) => mockUpdateAdminProduct(...args),
  deleteAdminProduct: (...args: unknown[]) => mockDeleteAdminProduct(...args),
}));

vi.mock("@/lib/db", () => ({
  classifyDbError: () => "error",
}));

import { GET as listGet, POST as createPost } from "./route";
import { DELETE as deleteHandler, GET as detailGet, PATCH as patchHandler } from "./[publicId]/route";

const SAME_ORIGIN_HEADERS = {
  "content-type": "application/json",
  origin: "https://fazcco.com",
  host: "fazcco.com",
};

describe("admin products API routes", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("GET /api/admin/products enforces products:read", async () => {
    mockRequireAdminPermission.mockRejectedValueOnce(new AuthenticationError("Admin authentication required."));
    expect((await listGet(new Request("https://fazcco.com/api/admin/products"))).status).toBe(401);

    mockRequireAdminPermission.mockRejectedValueOnce(new AuthorizationError("Missing required permission: products:read"));
    expect((await listGet(new Request("https://fazcco.com/api/admin/products"))).status).toBe(403);

    mockRequireAdminPermission.mockResolvedValueOnce({ publicId: "01ADMIN" });
    mockListAdminProducts.mockResolvedValueOnce({ items: [], total: 0, page: 1, pageSize: 25, totalPages: 1 });
    expect((await listGet(new Request("https://fazcco.com/api/admin/products"))).status).toBe(200);
  });

  it("POST /api/admin/products enforces CSRF, RBAC, Zod validation, and duplicate SKU/slug 409", async () => {
    const csrfRes = await createPost(
      new Request("https://fazcco.com/api/admin/products", {
        method: "POST",
        headers: { ...SAME_ORIGIN_HEADERS, origin: "https://evil.example" },
        body: JSON.stringify({}),
      }),
    );
    expect(csrfRes.status).toBe(403);

    mockRequireAdminPermission.mockResolvedValue({ publicId: "01ADMIN" });

    // Invalid: salePricePaise >= pricePaise
    const badPrice = await createPost(
      new Request("https://fazcco.com/api/admin/products", {
        method: "POST",
        headers: SAME_ORIGIN_HEADERS,
        body: JSON.stringify({
          name: "Face Wash",
          description: "Gentle daily cleanser for sensitive skin.",
          variants: [{ label: "100 ml", sku: "FW-100", pricePaise: 40000, salePricePaise: 45000 }],
        }),
      }),
    );
    expect(badPrice.status).toBe(400);

    // Invalid: active without category
    const activeNoCat = await createPost(
      new Request("https://fazcco.com/api/admin/products", {
        method: "POST",
        headers: SAME_ORIGIN_HEADERS,
        body: JSON.stringify({
          name: "Face Wash",
          description: "Gentle daily cleanser for sensitive skin.",
          status: "active",
          categoryIds: [],
          variants: [{ label: "100 ml", sku: "FW-100", pricePaise: 40000 }],
        }),
      }),
    );
    expect(activeNoCat.status).toBe(400);

    mockCreateAdminProduct.mockRejectedValueOnce(new ConflictError("Duplicate SKU"));
    const dupRes = await createPost(
      new Request("https://fazcco.com/api/admin/products", {
        method: "POST",
        headers: SAME_ORIGIN_HEADERS,
        body: JSON.stringify({
          name: "Face Wash",
          description: "Gentle daily cleanser for sensitive skin.",
          variants: [{ label: "100 ml", sku: "FW-100", pricePaise: 40000 }],
        }),
      }),
    );
    expect(dupRes.status).toBe(409);

    mockCreateAdminProduct.mockResolvedValueOnce({ publicId: "01PROD1", slug: "face-wash" });
    const okRes = await createPost(
      new Request("https://fazcco.com/api/admin/products", {
        method: "POST",
        headers: SAME_ORIGIN_HEADERS,
        body: JSON.stringify({
          name: "Face Wash",
          description: "Gentle daily cleanser for sensitive skin.",
          variants: [{ label: "100 ml", sku: "FW-100", pricePaise: 40000 }],
        }),
      }),
    );
    expect(okRes.status).toBe(201);
  });

  it("GET, PATCH, and DELETE /api/admin/products/[publicId] handle 404, 400, 409, and 200", async () => {
    mockRequireAdminPermission.mockResolvedValue({ publicId: "01ADMIN" });

    mockGetAdminProductDetail.mockRejectedValueOnce(new NotFoundError("Product not found."));
    expect(
      (await detailGet(new Request("https://fazcco.com/api/admin/products/01MISS"), { params: Promise.resolve({ publicId: "01MISS" }) })).status,
    ).toBe(404);

    const emptyPatch = await patchHandler(
      new Request("https://fazcco.com/api/admin/products/01PROD1", {
        method: "PATCH",
        headers: SAME_ORIGIN_HEADERS,
        body: JSON.stringify({}),
      }),
      { params: Promise.resolve({ publicId: "01PROD1" }) },
    );
    expect(emptyPatch.status).toBe(400);

    mockUpdateAdminProduct.mockResolvedValueOnce({ publicId: "01PROD1", status: "archived" });
    const okPatch = await patchHandler(
      new Request("https://fazcco.com/api/admin/products/01PROD1", {
        method: "PATCH",
        headers: SAME_ORIGIN_HEADERS,
        body: JSON.stringify({ status: "archived" }),
      }),
      { params: Promise.resolve({ publicId: "01PROD1" }) },
    );
    expect(okPatch.status).toBe(200);

    mockDeleteAdminProduct.mockRejectedValueOnce(new ConflictError("Has history"));
    const conflictDel = await deleteHandler(
      new Request("https://fazcco.com/api/admin/products/01PROD1", {
        method: "DELETE",
        headers: SAME_ORIGIN_HEADERS,
      }),
      { params: Promise.resolve({ publicId: "01PROD1" }) },
    );
    expect(conflictDel.status).toBe(409);

    mockDeleteAdminProduct.mockResolvedValueOnce({ deletedPublicId: "01PROD1" });
    const okDel = await deleteHandler(
      new Request("https://fazcco.com/api/admin/products/01PROD1", {
        method: "DELETE",
        headers: SAME_ORIGIN_HEADERS,
      }),
      { params: Promise.resolve({ publicId: "01PROD1" }) },
    );
    expect(okDel.status).toBe(200);
  });
});
