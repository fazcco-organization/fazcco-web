import "server-only";

import { asc, eq } from "drizzle-orm";
import type { MetadataRoute } from "next";
import { revalidatePath, revalidateTag, unstable_cache } from "next/cache";
import { resolveSiteUrl } from "@/config/site";
import { CMS_PAGES_CACHE_TAG } from "@/features/cms/pages";
import { classifyDbError, getDb, isDatabaseConfigured, type FazccoDb } from "@/lib/db";
import { categories, cmsPages, products } from "@/lib/db/schema";
import { areDevFixturesAllowed } from "@/lib/env";

export const SITEMAP_CACHE_TAG = "sitemap-data" as const;
const SITEMAP_PRODUCT_BATCH_SIZE = 500;
const SITEMAP_MAX_BATCHES = 40; // Safety cap: 20,000 products

export const STATIC_PUBLIC_PATHS = ["/", "/products", "/contact", "/track-order"] as const;

export function resolveSitemapBaseUrl(): string {
  const raw = process.env.NEXT_PUBLIC_SITE_URL;
  return resolveSiteUrl(raw, {
    requireCanonical: process.env.VERCEL_ENV === "production",
  });
}

export function invalidateSitemapCache(): void {
  try {
    revalidateTag(SITEMAP_CACHE_TAG, { expire: 0 });
    revalidatePath("/sitemap.xml");
  } catch {
    // No-op outside Next.js request context (e.g. unit tests)
  }
}

export async function readSitemapEntriesUncached(
  overrideDb?: FazccoDb,
): Promise<MetadataRoute.Sitemap> {
  const baseUrl = resolveSitemapBaseUrl();
  const seen = new Set<string>();
  const entries: MetadataRoute.Sitemap = [];

  const pushEntry = (path: string, lastModified?: Date | null) => {
    const cleanPath = path.startsWith("/") ? path : `/${path}`;
    const url = `${baseUrl}${cleanPath}`;
    if (seen.has(url)) return;
    seen.add(url);
    entries.push(lastModified ? { url, lastModified } : { url });
  };

  for (const path of STATIC_PUBLIC_PATHS) {
    pushEntry(path);
  }

  if (!overrideDb && !isDatabaseConfigured()) {
    if (areDevFixturesAllowed()) {
      pushEntry("/about");
      const { fixtureProducts } = await import("@/dev-fixtures/products");
      const catSlugs = new Set<string>();
      for (const p of fixtureProducts) {
        if (!catSlugs.has(p.categorySlug)) {
          catSlugs.add(p.categorySlug);
          pushEntry(`/categories/${p.categorySlug}`);
        }
        pushEntry(`/products/${p.slug}`);
      }
    }
    return entries;
  }

  try {
    const db = overrideDb ?? getDb();

    const [catRows, cmsRows] = await Promise.all([
      db
        .select({ slug: categories.slug, updatedAt: categories.updatedAt })
        .from(categories)
        .where(eq(categories.isActive, true))
        .orderBy(asc(categories.sortOrder), asc(categories.id)),
      db
        .select({ slug: cmsPages.slug, updatedAt: cmsPages.updatedAt })
        .from(cmsPages)
        .where(eq(cmsPages.isPublished, true))
        .orderBy(asc(cmsPages.id)),
    ]);

    for (const c of catRows) {
      pushEntry(`/categories/${c.slug}`, c.updatedAt);
    }

    for (const page of cmsRows) {
      pushEntry(`/${page.slug}`, page.updatedAt);
    }

    let offset = 0;
    for (let batch = 0; batch < SITEMAP_MAX_BATCHES; batch++) {
      const prodRows = await db
        .select({ slug: products.slug, updatedAt: products.updatedAt })
        .from(products)
        .where(eq(products.status, "active"))
        .orderBy(asc(products.id))
        .limit(SITEMAP_PRODUCT_BATCH_SIZE)
        .offset(offset);

      for (const p of prodRows) {
        pushEntry(`/products/${p.slug}`, p.updatedAt);
      }

      if (prodRows.length < SITEMAP_PRODUCT_BATCH_SIZE) {
        break;
      }
      offset += SITEMAP_PRODUCT_BATCH_SIZE;
    }
  } catch (err) {
    const kind = classifyDbError(err);
    console.warn(`[sitemap] Failed to load dynamic entries (${kind}); returning static routes.`);
  }

  return entries;
}

const getCachedSitemapEntries = unstable_cache(
  () => readSitemapEntriesUncached(),
  ["fazcco-sitemap"],
  {
    tags: [SITEMAP_CACHE_TAG, CMS_PAGES_CACHE_TAG],
    revalidate: 3600,
  },
);

export async function getSitemapEntries(): Promise<MetadataRoute.Sitemap> {
  try {
    return await getCachedSitemapEntries();
  } catch {
    return readSitemapEntriesUncached();
  }
}
