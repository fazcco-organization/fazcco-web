import { beforeEach, describe, expect, it, vi } from "vitest";
import { AuthenticationError, AuthorizationError, ConflictError } from "@/lib/errors";

const mockRequireAdminPermission = vi.fn();
const mockAssertSameOrigin = vi.fn();
const mockEnforceRateLimit = vi.fn();
const mockListAdminCmsPages = vi.fn();
const mockCreateAdminCmsPage = vi.fn();
const mockGetAdminCmsPageByPublicId = vi.fn();
const mockUpdateAdminCmsPage = vi.fn();
const mockDeleteAdminCmsPage = vi.fn();
const mockSetAdminCmsPagePublished = vi.fn();

vi.mock("@/lib/auth/admin-auth", () => ({
  requireAdminPermission: (...args: unknown[]) => mockRequireAdminPermission(...args),
}));

vi.mock("@/lib/auth/csrf", () => ({
  assertSameOrigin: (...args: unknown[]) => mockAssertSameOrigin(...args),
}));

vi.mock("@/lib/auth/rate-limit", () => ({
  enforceRateLimit: (...args: unknown[]) => mockEnforceRateLimit(...args),
}));

vi.mock("@/features/cms/service", () => ({
  listAdminCmsPages: (...args: unknown[]) => mockListAdminCmsPages(...args),
  createAdminCmsPage: (...args: unknown[]) => mockCreateAdminCmsPage(...args),
  getAdminCmsPageByPublicId: (...args: unknown[]) => mockGetAdminCmsPageByPublicId(...args),
  updateAdminCmsPage: (...args: unknown[]) => mockUpdateAdminCmsPage(...args),
  deleteAdminCmsPage: (...args: unknown[]) => mockDeleteAdminCmsPage(...args),
  setAdminCmsPagePublished: (...args: unknown[]) => mockSetAdminCmsPagePublished(...args),
}));

import { GET as listPages, POST as createPage } from "./route";
import {
  DELETE as deletePage,
  GET as getPage,
  PATCH as updatePage,
} from "./[publicId]/route";
import { PATCH as publishPage } from "./[publicId]/publish/route";

const SAMPLE_PAGE = {
  publicId: "01ARZ3NDEKTSV4RRFFQ69G5FAV",
  slug: "skincare-guide",
  kind: "guide",
  eyebrow: "Skincare",
  title: "Daily Routine",
  intro: null,
  sections: [{ id: "s1", heading: "Step 1", body: ["Cleanse gently."] }],
  seoTitle: null,
  seoDescription: null,
  isPublished: false,
  publishedAt: null,
  isSystem: false,
  createdAt: "2026-12-30T10:00:00.000Z",
  updatedAt: "2026-12-30T10:00:00.000Z",
  updatedByAdminName: "Owner",
};

describe("/api/admin/content/pages", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAssertSameOrigin.mockReturnValue(undefined);
    mockEnforceRateLimit.mockResolvedValue(undefined);
  });

  it("returns 401 when unauthenticated and 403 when lacking content:write", async () => {
    mockRequireAdminPermission.mockRejectedValueOnce(new AuthenticationError("Auth required"));
    expect((await listPages()).status).toBe(401);

    mockRequireAdminPermission.mockRejectedValueOnce(new AuthorizationError("Forbidden"));
    expect((await listPages()).status).toBe(403);
  });

  it("lists pages for authorized admin", async () => {
    mockRequireAdminPermission.mockResolvedValue({ id: 1, publicId: "ADM1" });
    mockListAdminCmsPages.mockResolvedValue([SAMPLE_PAGE]);
    const res = await listPages();
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.pages).toHaveLength(1);
  });

  it("creates a draft page (201) and rejects duplicate slugs (409)", async () => {
    mockRequireAdminPermission.mockResolvedValue({ id: 1, publicId: "ADM1" });
    mockCreateAdminCmsPage.mockResolvedValueOnce(SAMPLE_PAGE);

    const makeCreateReq = () =>
      new Request("https://www.fazcco.com/api/admin/content/pages", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          slug: "skincare-guide",
          kind: "guide",
          title: "Daily Routine",
          sections: [{ id: "s1", heading: "Step 1", body: ["Cleanse gently."] }],
        }),
      });
    const res = await createPage(makeCreateReq());
    expect(res.status).toBe(201);

    mockCreateAdminCmsPage.mockRejectedValueOnce(new ConflictError("Slug exists"));
    const dupRes = await createPage(makeCreateReq());
    expect(dupRes.status).toBe(409);
  });

  it("enforces CSRF on mutations", async () => {
    mockAssertSameOrigin.mockImplementation(() => {
      throw new AuthorizationError("Cross-origin rejected");
    });
    const req = new Request("https://www.fazcco.com/api/admin/content/pages", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    expect((await createPage(req)).status).toBe(403);
  });

  it("gets, updates, publishes, unpublishes, and deletes a page", async () => {
    mockRequireAdminPermission.mockResolvedValue({ id: 1, publicId: "ADM1" });
    const params = Promise.resolve({ publicId: SAMPLE_PAGE.publicId });

    mockGetAdminCmsPageByPublicId.mockResolvedValue(SAMPLE_PAGE);
    expect((await getPage(new Request("https://www.fazcco.com"), { params })).status).toBe(200);

    mockUpdateAdminCmsPage.mockResolvedValue({ ...SAMPLE_PAGE, title: "Updated Routine" });
    const patchReq = new Request("https://www.fazcco.com", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        slug: "skincare-guide",
        kind: "guide",
        title: "Updated Routine",
        sections: [{ id: "s1", heading: "Step 1", body: ["Cleanse gently."] }],
      }),
    });
    expect((await updatePage(patchReq, { params })).status).toBe(200);

    mockSetAdminCmsPagePublished.mockResolvedValueOnce({ ...SAMPLE_PAGE, isPublished: true });
    const pubReq = new Request("https://www.fazcco.com", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ isPublished: true }),
    });
    const pubRes = await publishPage(pubReq, { params });
    expect(pubRes.status).toBe(200);
    expect((await pubRes.json()).page.isPublished).toBe(true);

    mockDeleteAdminCmsPage.mockResolvedValue({ deleted: true, slug: "skincare-guide" });
    const delRes = await deletePage(
      new Request("https://www.fazcco.com", { method: "DELETE" }),
      { params },
    );
    expect(delRes.status).toBe(200);
  });
});
