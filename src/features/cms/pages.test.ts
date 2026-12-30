import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import CmsPageRenderer from "./components/cms-page-renderer";
import {
  CMS_PAGES_CACHE_TAG,
  cmsPageCacheTag,
  cmsPageInputSchema,
  INITIAL_CMS_PAGES,
  parseCmsSectionsJson,
} from "./pages";

const mockRevalidateTag = vi.fn();
const mockRevalidatePath = vi.fn();
const mockIsDatabaseConfigured = vi.fn();
const mockGetDb = vi.fn();

vi.mock("next/cache", () => ({
  revalidateTag: (...args: unknown[]) => mockRevalidateTag(...args),
  revalidatePath: (...args: unknown[]) => mockRevalidatePath(...args),
  unstable_cache: (fn: () => unknown) => fn,
}));

vi.mock("@/lib/db", () => ({
  isDatabaseConfigured: () => mockIsDatabaseConfigured(),
  getDb: () => mockGetDb(),
  classifyDbError: () => "unavailable",
}));

import { invalidateCmsPageCache, readPublishedCmsPageUncached } from "./service";

describe("CMS page validation and initial seeds", () => {
  it("seeds about as published and all legal pages as drafts", () => {
    const about = INITIAL_CMS_PAGES.find((p) => p.slug === "about");
    expect(about?.isPublished).toBe(true);

    const legalSlugs = ["shipping-policy", "returns-refunds", "privacy-policy", "terms"];
    for (const slug of legalSlugs) {
      const page = INITIAL_CMS_PAGES.find((p) => p.slug === slug);
      expect(page).toBeDefined();
      expect(page?.kind).toBe("legal");
      expect(page?.isPublished).toBe(false);
    }
  });

  it("rejects reserved slugs, invalid characters, and empty sections", () => {
    const reserved = cmsPageInputSchema.safeParse({
      slug: "checkout",
      kind: "editorial",
      title: "Bad",
      sections: [{ id: "s1", heading: "H", body: ["P"] }],
    });
    expect(reserved.success).toBe(false);

    const invalidSlug = cmsPageInputSchema.safeParse({
      slug: "bad slug!",
      kind: "editorial",
      title: "Bad",
      sections: [{ id: "s1", heading: "H", body: ["P"] }],
    });
    expect(invalidSlug.success).toBe(false);

    const emptySections = cmsPageInputSchema.safeParse({
      slug: "skincare-guide",
      kind: "guide",
      title: "Guide",
      sections: [],
    });
    expect(emptySections.success).toBe(false);
  });

  it("parses valid sections JSON and falls back to empty array on malformed JSON", () => {
    expect(parseCmsSectionsJson("not-json")).toEqual([]);
    const parsed = parseCmsSectionsJson(
      JSON.stringify([{ id: "s1", heading: "Intro", body: ["Hello world"] }]),
    );
    expect(parsed).toEqual([{ id: "s1", heading: "Intro", body: ["Hello world"] }]);
  });
});

describe("CMS public visibility and cache invalidation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns unavailable when database is not configured", async () => {
    mockIsDatabaseConfigured.mockReturnValue(false);
    const res = await readPublishedCmsPageUncached("about");
    expect(res).toEqual({ status: "unavailable" });
  });

  it("returns not_published when query finds no published row (drafts are never exposed)", async () => {
    mockIsDatabaseConfigured.mockReturnValue(true);
    mockGetDb.mockReturnValue({
      select: () => ({
        from: () => ({
          where: () => ({
            limit: async () => [],
          }),
        }),
      }),
    });

    const res = await readPublishedCmsPageUncached("privacy-policy");
    expect(res).toEqual({ status: "not_published" });
  });

  it("invalidates global, per-slug, and sitemap cache entries", () => {
    invalidateCmsPageCache(["privacy-policy", "about"]);
    expect(mockRevalidateTag).toHaveBeenCalledWith(CMS_PAGES_CACHE_TAG, { expire: 0 });
    expect(mockRevalidateTag).toHaveBeenCalledWith(cmsPageCacheTag("privacy-policy"), { expire: 0 });
    expect(mockRevalidateTag).toHaveBeenCalledWith(cmsPageCacheTag("about"), { expire: 0 });
    expect(mockRevalidatePath).toHaveBeenCalledWith("/privacy-policy");
    expect(mockRevalidatePath).toHaveBeenCalledWith("/about");
    expect(mockRevalidatePath).toHaveBeenCalledWith("/sitemap.xml");
  });
});

describe("CmsPageRenderer safe structured rendering", () => {
  it("escapes any HTML-like text and renders plain paragraphs safely", () => {
    const html = renderToStaticMarkup(
      CmsPageRenderer({
        eyebrow: "Policies",
        title: "Safe Page",
        intro: "Intro <script>alert(1)</script>",
        sections: [
          {
            id: "s1",
            heading: "Heading <b>test</b>",
            body: ["Paragraph <img src=x onerror=alert(1)>"],
          },
        ],
      }),
    );

    expect(html).not.toContain("<script>");
    expect(html).not.toContain("<img");
    expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
    expect(html).toContain("&lt;img src=x onerror=alert(1)&gt;");
  });
});
