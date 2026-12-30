import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { categories, cmsPages, products } from "@/lib/db/schema";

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

import {
  invalidateSitemapCache,
  readSitemapEntriesUncached,
  SITEMAP_CACHE_TAG,
} from "./sitemap-service";
import type { FazccoDb } from "@/lib/db";

function createSitemapMockDb(opts: {
  activeCategories?: { slug: string; updatedAt: Date }[];
  publishedCmsPages?: { slug: string; updatedAt: Date }[];
  activeProducts?: { slug: string; updatedAt: Date }[];
}) {
  return {
    select: () => ({
      from: (table: unknown) => ({
        where: () => ({
          orderBy: () => {
            if (table === categories) {
              return Promise.resolve(opts.activeCategories ?? []);
            }
            if (table === cmsPages) {
              return Promise.resolve(opts.publishedCmsPages ?? []);
            }
            if (table === products) {
              return {
                limit: (lim: number) => ({
                  offset: async (off: number) =>
                    (opts.activeProducts ?? []).slice(off, off + lim),
                }),
              };
            }
            return Promise.resolve([]);
          },
        }),
      }),
    }),
  } as unknown as FazccoDb;
}

describe("sitemap-service", () => {
  const prevSiteUrl = process.env.NEXT_PUBLIC_SITE_URL;

  beforeEach(() => {
    vi.clearAllMocks();
    process.env.NEXT_PUBLIC_SITE_URL = "https://www.fazcco.com";
  });

  afterEach(() => {
    if (prevSiteUrl === undefined) {
      delete process.env.NEXT_PUBLIC_SITE_URL;
    } else {
      process.env.NEXT_PUBLIC_SITE_URL = prevSiteUrl;
    }
  });

  it("includes all active products beyond 48, published CMS pages, active categories, and static routes without duplicates", async () => {
    const now = new Date("2026-12-30T10:00:00.000Z");
    const activeProducts = Array.from({ length: 65 }, (_, i) => ({
      slug: `product-${i + 1}`,
      updatedAt: now,
    }));
    // Add a duplicate slug to verify deduplication
    activeProducts.push({ slug: "product-1", updatedAt: now });

    const db = createSitemapMockDb({
      activeCategories: [{ slug: "treatments", updatedAt: now }],
      publishedCmsPages: [
        { slug: "about", updatedAt: now },
        { slug: "privacy-policy", updatedAt: now },
      ],
      activeProducts,
    });

    const entries = await readSitemapEntriesUncached(db);
    const urls = entries.map((e) => e.url);

    // Static routes
    expect(urls).toContain("https://www.fazcco.com/");
    expect(urls).toContain("https://www.fazcco.com/products");
    expect(urls).toContain("https://www.fazcco.com/contact");
    expect(urls).toContain("https://www.fazcco.com/track-order");

    // Published CMS pages included; unpublished legal slugs not in DB result are excluded
    expect(urls).toContain("https://www.fazcco.com/about");
    expect(urls).toContain("https://www.fazcco.com/privacy-policy");
    expect(urls).not.toContain("https://www.fazcco.com/terms");
    expect(urls).not.toContain("https://www.fazcco.com/shipping-policy");
    expect(urls).not.toContain("https://www.fazcco.com/returns-refunds");

    // Categories and products beyond 48
    expect(urls).toContain("https://www.fazcco.com/categories/treatments");
    expect(urls).toContain("https://www.fazcco.com/products/product-49");
    expect(urls).toContain("https://www.fazcco.com/products/product-65");

    // Deduplicated
    expect(new Set(urls).size).toBe(urls.length);

    // lastModified preserved
    const p65 = entries.find((e) => e.url === "https://www.fazcco.com/products/product-65");
    expect(p65?.lastModified).toEqual(now);
  });

  it("falls back safely to static routes when database is unavailable", async () => {
    mockIsDatabaseConfigured.mockReturnValue(true);
    mockGetDb.mockImplementation(() => {
      throw new Error("DB unavailable");
    });

    const entries = await readSitemapEntriesUncached();
    expect(entries.map((e) => e.url)).toEqual([
      "https://www.fazcco.com/",
      "https://www.fazcco.com/products",
      "https://www.fazcco.com/contact",
      "https://www.fazcco.com/track-order",
    ]);
  });

  it("invalidates sitemap cache tag and path", () => {
    invalidateSitemapCache();
    expect(mockRevalidateTag).toHaveBeenCalledWith(SITEMAP_CACHE_TAG, { expire: 0 });
    expect(mockRevalidatePath).toHaveBeenCalledWith("/sitemap.xml");
  });
});
