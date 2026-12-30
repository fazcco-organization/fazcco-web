# FAZCCO — Post-Audit Fix 4: Sitemap Completeness, Published-Page Filtering, and Caching Report

**Project:** `d:\FEDONIX\fazcco`  
**Status:** Complete & Verified  
**Scope:** Dedicated paginated sitemap query (`sitemap-service.ts`), published-only CMS/legal page filtering, 1-hour ISR caching + on-demand tag/path invalidation, and unit tests.

---

## 1. Implementation Details

| File | Change |
|---|---|
| [sitemap-service.ts](file:///d:/FEDONIX/fazcco/src/features/seo/sitemap-service.ts) | Added `readSitemapEntriesUncached()`, `getSitemapEntries()` (`unstable_cache` with tags `sitemap-data` and `cms-pages`, `revalidate: 3600`), `invalidateSitemapCache()`, and `resolveSitemapBaseUrl()` |
| [sitemap.ts](file:///d:/FEDONIX/fazcco/src/app/sitemap.ts) | Replaced `force-dynamic` and `listProducts({ pageSize: 1000 })` (which clamped to 48) with `export const revalidate = 3600` calling `getSitemapEntries()` |
| [cms/service.ts](file:///d:/FEDONIX/fazcco/src/features/cms/service.ts) | Added `revalidateTag(SITEMAP_CACHE_TAG, { expire: 0 })` to `invalidateCmsPageCache()` |
| [products/admin-service.ts](file:///d:/FEDONIX/fazcco/src/features/products/admin-service.ts) | Added `invalidateSitemapCache()` to `createAdminProduct()`, `updateAdminProduct()`, and `deleteAdminProduct()` |
| [categories/service.ts](file:///d:/FEDONIX/fazcco/src/features/categories/service.ts) | Added `invalidateSitemapCache()` to `createCategory()`, `updateCategory()`, and `deleteCategory()` |
| [sitemap-service.test.ts](file:///d:/FEDONIX/fazcco/src/features/seo/sitemap-service.test.ts) | Added unit tests covering >48 products, published vs unpublished CMS pages, deduplication, `lastModified`, DB-unavailable fallback, and cache invalidation |

---

## 2. Caching, Filtering & Completeness Strategy

- **Product Completeness:** `readSitemapEntriesUncached()` queries `products` (`WHERE status = 'active'`) in 500-row batches (`limit(500).offset(...)` ordered by `asc(products.id)`), selecting only `(slug, updatedAt)` so every active product beyond #48 is included with minimal memory and TiDB RU usage.
- **Published-Page Filtering:** Static core routes are limited to `["/", "/products", "/contact", "/track-order"]`. `/about` and legal/editorial/guide pages are queried from `cms_pages WHERE is_published = true` with `updatedAt` as `lastModified`, ensuring unpublished draft legal pages are excluded.
- **Caching & Invalidation:** `/sitemap.xml` uses `revalidate = 3600` + `unstable_cache` (`tags: ["sitemap-data", "cms-pages"]`), and is immediately invalidated via `revalidateTag("sitemap-data", { expire: 0 })` + `revalidatePath("/sitemap.xml")` whenever a product, category, or CMS page is created, updated, published, unpublished, or deleted.
- **URL Correctness & Fallback:** `resolveSitemapBaseUrl()` enforces canonical non-localhost `https://` when `VERCEL_ENV === "production"`, deduplicates URLs via a `Set<string>`, and falls back to `STATIC_PUBLIC_PATHS` if the database is unavailable.

---

## 3. Verification Results

All checks ran after the final edit and passed:
- `pnpm typecheck`: **Passed**
- `pnpm lint`: **Passed**
- `pnpm test`: **79 test files passed, 391 tests passed** (including `src/features/seo/sitemap-service.test.ts`)
- `pnpm build`: **Passed** (`├ ○ /sitemap.xml  1h  1y` compiled cleanly across 59 routes)

---

## 4. Remaining Limitations

- Sitemap product batching caps at 40 batches × 500 rows (20,000 active products), which exceeds any near-term catalog size and prevents runaway loops; if the catalog ever exceeds 20,000 active products, split into a sitemap index.
