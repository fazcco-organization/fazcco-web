import { beforeEach, describe, expect, it, vi } from "vitest";
import { AuthenticationError, AuthorizationError, ConflictError } from "@/lib/errors";

const mockRequireAdmin = vi.fn();
const mockRequireAdminPermission = vi.fn();
const mockListAdminCategories = vi.fn();
const mockListMediaPickerOptions = vi.fn();
const mockCreateCategory = vi.fn();
const mockUpdateCategory = vi.fn();
const mockDeleteCategory = vi.fn();
const mockReorderCategories = vi.fn();

vi.mock("@/lib/auth/admin-auth", () => ({
  requireAdmin: (...args: unknown[]) => mockRequireAdmin(...args),
  requireAdminPermission: (...args: unknown[]) => mockRequireAdminPermission(...args),
}));

vi.mock("@/features/categories/service", () => ({
  listAdminCategories: (...args: unknown[]) => mockListAdminCategories(...args),
  listMediaPickerOptions: (...args: unknown[]) => mockListMediaPickerOptions(...args),
  createCategory: (...args: unknown[]) => mockCreateCategory(...args),
  updateCategory: (...args: unknown[]) => mockUpdateCategory(...args),
  deleteCategory: (...args: unknown[]) => mockDeleteCategory(...args),
  reorderCategories: (...args: unknown[]) => mockReorderCategories(...args),
}));

vi.mock("@/lib/db", () => ({
  classifyDbError: () => "error",
}));

import { GET as listGet, POST as createPost } from "./route";
import { DELETE as deleteHandler, PATCH as patchHandler } from "./[publicId]/route";
import { POST as reorderPost } from "./reorder/route";

const SAME_ORIGIN_HEADERS = {
  "content-type": "application/json",
  origin: "https://fazcco.com",
  host: "fazcco.com",
};

describe("admin categories API routes", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("GET /api/admin/categories enforces authentication and permissions", async () => {
    mockRequireAdmin.mockRejectedValueOnce(new AuthenticationError("Admin authentication required."));
    const unauth = await listGet(new Request("https://fazcco.com/api/admin/categories"));
    expect(unauth.status).toBe(401);

    mockRequireAdmin.mockResolvedValueOnce({ publicId: "01OPS", roleSlug: "order_fulfillment", permissions: ["orders:read"] });
    const forbidden = await listGet(new Request("https://fazcco.com/api/admin/categories"));
    expect(forbidden.status).toBe(403);

    mockRequireAdmin.mockResolvedValueOnce({ publicId: "01MGR", roleSlug: "store_manager", permissions: ["categories:write"] });
    mockListAdminCategories.mockResolvedValueOnce({ items: [], total: 0, page: 1, pageSize: 25, totalPages: 1 });
    mockListMediaPickerOptions.mockResolvedValueOnce([]);
    const ok = await listGet(new Request("https://fazcco.com/api/admin/categories"));
    expect(ok.status).toBe(200);
  });

  it("POST /api/admin/categories enforces CSRF, RBAC, Zod validation, and duplicate slug 409", async () => {
    const csrfRes = await createPost(
      new Request("https://fazcco.com/api/admin/categories", {
        method: "POST",
        headers: { ...SAME_ORIGIN_HEADERS, origin: "https://evil.example" },
        body: JSON.stringify({ name: "Cleansers" }),
      }),
    );
    expect(csrfRes.status).toBe(403);

    mockRequireAdminPermission.mockRejectedValueOnce(new AuthorizationError("Missing required permission: categories:write"));
    const rbacRes = await createPost(
      new Request("https://fazcco.com/api/admin/categories", {
        method: "POST",
        headers: SAME_ORIGIN_HEADERS,
        body: JSON.stringify({ name: "Cleansers" }),
      }),
    );
    expect(rbacRes.status).toBe(403);

    mockRequireAdminPermission.mockResolvedValue({ publicId: "01ADMIN", roleSlug: "super_admin", permissions: ["categories:write"] });
    const invalidRes = await createPost(
      new Request("https://fazcco.com/api/admin/categories", {
        method: "POST",
        headers: SAME_ORIGIN_HEADERS,
        body: JSON.stringify({ name: "A", slug: "Invalid Slug!" }),
      }),
    );
    expect(invalidRes.status).toBe(400);

    mockCreateCategory.mockRejectedValueOnce(new ConflictError("A category with this slug already exists."));
    const dupRes = await createPost(
      new Request("https://fazcco.com/api/admin/categories", {
        method: "POST",
        headers: SAME_ORIGIN_HEADERS,
        body: JSON.stringify({ name: "Daily essentials", slug: "daily-essentials" }),
      }),
    );
    expect(dupRes.status).toBe(409);

    mockCreateCategory.mockResolvedValueOnce({ publicId: "01CATNEW", name: "Cleansers", slug: "cleansers" });
    const createdRes = await createPost(
      new Request("https://fazcco.com/api/admin/categories", {
        method: "POST",
        headers: SAME_ORIGIN_HEADERS,
        body: JSON.stringify({ name: "Cleansers" }),
      }),
    );
    expect(createdRes.status).toBe(201);
  });

  it("PATCH & DELETE /api/admin/categories/[publicId] enforce validation and product protection", async () => {
    mockRequireAdminPermission.mockResolvedValue({ publicId: "01ADMIN", roleSlug: "super_admin", permissions: ["categories:write"] });

    const emptyPatch = await patchHandler(
      new Request("https://fazcco.com/api/admin/categories/01CAT1", {
        method: "PATCH",
        headers: SAME_ORIGIN_HEADERS,
        body: JSON.stringify({}),
      }),
      { params: Promise.resolve({ publicId: "01CAT1" }) },
    );
    expect(emptyPatch.status).toBe(400);

    mockUpdateCategory.mockResolvedValueOnce({ publicId: "01CAT1", name: "Updated", isActive: false });
    const okPatch = await patchHandler(
      new Request("https://fazcco.com/api/admin/categories/01CAT1", {
        method: "PATCH",
        headers: SAME_ORIGIN_HEADERS,
        body: JSON.stringify({ isActive: false }),
      }),
      { params: Promise.resolve({ publicId: "01CAT1" }) },
    );
    expect(okPatch.status).toBe(200);

    mockDeleteCategory.mockRejectedValueOnce(new ConflictError("Cannot delete because linked to products."));
    const protectedDel = await deleteHandler(
      new Request("https://fazcco.com/api/admin/categories/01CAT1", {
        method: "DELETE",
        headers: SAME_ORIGIN_HEADERS,
      }),
      { params: Promise.resolve({ publicId: "01CAT1" }) },
    );
    expect(protectedDel.status).toBe(409);

    mockDeleteCategory.mockResolvedValueOnce({ deletedPublicId: "01CAT2" });
    const okDel = await deleteHandler(
      new Request("https://fazcco.com/api/admin/categories/01CAT2", {
        method: "DELETE",
        headers: SAME_ORIGIN_HEADERS,
      }),
      { params: Promise.resolve({ publicId: "01CAT2" }) },
    );
    expect(okDel.status).toBe(200);
  });

  it("POST /api/admin/categories/reorder enforces categories:write and reorders", async () => {
    mockRequireAdminPermission.mockResolvedValueOnce({ publicId: "01ADMIN", roleSlug: "super_admin", permissions: ["categories:write"] });
    mockReorderCategories.mockResolvedValueOnce(undefined);

    const res = await reorderPost(
      new Request("https://fazcco.com/api/admin/categories/reorder", {
        method: "POST",
        headers: SAME_ORIGIN_HEADERS,
        body: JSON.stringify({
          items: [
            { publicId: "01CAT2", sortOrder: 1 },
            { publicId: "01CAT1", sortOrder: 2 },
          ],
        }),
      }),
    );
    expect(res.status).toBe(200);
  });
});
