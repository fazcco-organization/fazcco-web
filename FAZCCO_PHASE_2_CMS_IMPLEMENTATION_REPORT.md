# FAZCCO — Phase 2: CMS Pages & Legal Content Implementation Report

**Project:** `d:\FEDONIX\fazcco`  
**Status:** Complete & Verified  
**Scope:** `cms_pages` schema & migration, idempotent seeding, `/admin/content` Pages & Legal CMS, public `/about` and legal routes (`/privacy-policy`, `/terms`, `/shipping-policy`, `/returns-refunds`), caching & invalidation, tests, and browser verification.

---

## 1. Files Changed & Created

| File | Purpose |
|---|---|
| [content.ts](file:///d:/FEDONIX/fazcco/src/lib/db/schema/content.ts) | Drizzle `cms_pages` table (`publicId`, `slug`, `kind`, `eyebrow`, `title`, `intro`, `sectionsJson`, `seoTitle`, `seoDescription`, `isPublished`, `publishedAt`, `isSystem`, `createdByAdminId`, `updatedByAdminId`, `createdAt`, `updatedAt`) |
| [index.ts](file:///d:/FEDONIX/fazcco/src/lib/db/schema/index.ts) | Exported `content.ts` from Drizzle schema index |
| [0004_opposite_black_knight.sql](file:///d:/FEDONIX/fazcco/drizzle/0004_opposite_black_knight.sql) | Forward-only TiDB/MySQL migration creating `cms_pages` |
| [pages.ts](file:///d:/FEDONIX/fazcco/src/features/cms/pages.ts) | Zod schemas (`cmsSlugSchema`, `cmsSectionSchema`, `cmsPageInputSchema`, `publishCmsPageSchema`), reserved route protection, `parseCmsSectionsJson()`, `INITIAL_CMS_PAGES` |
| [service.ts](file:///d:/FEDONIX/fazcco/src/features/cms/service.ts) | Cached public reader (`getPublishedCmsPageBySlug`), DB-unavailable fallback (`getFallbackAboutPage`), cache invalidation (`invalidateCmsPageCache`), and transactional admin CRUD (`listAdminCmsPages`, `getAdminCmsPageByPublicId`, `createAdminCmsPage`, `updateAdminCmsPage`, `setAdminCmsPagePublished`, `deleteAdminCmsPage`) |
| [03-cms-pages.ts](file:///d:/FEDONIX/fazcco/scripts/seed/03-cms-pages.ts) | Idempotent seeder inserting `about` (published) and 4 legal pages (drafts) without overwriting existing records |
| [run.ts](file:///d:/FEDONIX/fazcco/scripts/seed/run.ts) | Integrated `seedCmsPages(db)` into `pnpm db:seed` |
| [route.ts](file:///d:/FEDONIX/fazcco/src/app/api/admin/content/pages/route.ts) | `GET` and `POST` `/api/admin/content/pages` |
| [[publicId]/route.ts](file:///d:/FEDONIX/fazcco/src/app/api/admin/content/pages/%5BpublicId%5D/route.ts) | `GET`, `PATCH`, and `DELETE` `/api/admin/content/pages/[publicId]` |
| [[publicId]/publish/route.ts](file:///d:/FEDONIX/fazcco/src/app/api/admin/content/pages/%5BpublicId%5D/publish/route.ts) | `PATCH` `/api/admin/content/pages/[publicId]/publish` |
| [cms-page-renderer.tsx](file:///d:/FEDONIX/fazcco/src/features/cms/components/cms-page-renderer.tsx) | Safe plain-text structured React renderer (no `dangerouslySetInnerHTML`) shared by public pages and admin draft preview |
| [admin-content-manager.tsx](file:///d:/FEDONIX/fazcco/src/features/cms/components/admin-content-manager.tsx) | `/admin/content` client UI: filter/search list, create/edit form, repeatable section builder (add/remove/reorder), SEO fields, Preview modal, and Publish/Unpublish/Delete confirmation dialogs |
| [content/page.tsx](file:///d:/FEDONIX/fazcco/src/app/admin/(protected)/content/page.tsx) | Protected `/admin/content` Server Component (`content:write` RBAC check + DB-unavailable handling) |
| [[section]/page.tsx](file:///d:/FEDONIX/fazcco/src/app/admin/(protected)/%5Bsection%5D/page.tsx) | Excluded `"content"` from placeholder `generateStaticParams()` |
| [about/page.tsx](file:///d:/FEDONIX/fazcco/src/app/(storefront)/about/page.tsx) | Renders published `about` CMS page (falls back to `getFallbackAboutPage()` if DB is unavailable; `notFound()` if unpublished) |
| [legal-page.tsx](file:///d:/FEDONIX/fazcco/src/features/pages/legal-page.tsx) | Renders published legal CMS pages via `CmsPageRenderer`; hides unpublished/draft content behind an honest `"currently being finalized"` notice with `getStoreProfile()` support links |
| [privacy-policy/page.tsx](file:///d:/FEDONIX/fazcco/src/app/(storefront)/privacy-policy/page.tsx), [terms/page.tsx](file:///d:/FEDONIX/fazcco/src/app/(storefront)/terms/page.tsx), [shipping-policy/page.tsx](file:///d:/FEDONIX/fazcco/src/app/(storefront)/shipping-policy/page.tsx), [returns-refunds/page.tsx](file:///d:/FEDONIX/fazcco/src/app/(storefront)/returns-refunds/page.tsx) | Updated to async `generateMetadata()` + `LegalPage` |
| [pages.test.ts](file:///d:/FEDONIX/fazcco/src/features/cms/pages.test.ts) | Unit tests for validation, seed defaults, draft non-exposure, cache invalidation, and safe HTML-escaped rendering |
| [route.test.ts](file:///d:/FEDONIX/fazcco/src/app/api/admin/content/pages/route.test.ts) | API tests for 401/403/409/201/200, CSRF, and full CRUD/publish lifecycle |

---

## 2. Migration & Database Application Status

- **Migration File:** `drizzle/0004_opposite_black_knight.sql`
- **Applied via:** `pnpm db:migrate` against `gateway01.ap-southeast-1.prod.aws.tidbcloud.com:4000/fazcco-web-db` — **Applied cleanly**, existing data preserved.
- **Seeded via:** `pnpm db:seed` — Inserted 5 CMS pages (`pagesInserted: 5`, `pagesSkipped: 0`), preserving all existing roles, permissions, `store_profile` settings, and categories.

---

## 3. CMS Architecture & Public Page Behavior

- **Structured JSON Content:** Each page stores `sections_json` as an array of `{ id, heading, body: string[] }`. `CmsPageRenderer` renders plain React elements (`<section>`, `<h2>`, `<p>`) with zero raw HTML or `dangerouslySetInnerHTML`.
- **Canonical Routes Preserved:** `/about`, `/privacy-policy`, `/terms`, `/shipping-policy`, `/returns-refunds`.
- **Draft Isolation:** `getPublishedCmsPageBySlug()` queries `WHERE slug = ? AND is_published = true`. Drafts are never returned on public routes.
- **Caching:** Cached via `unstable_cache` with global tag `cms-pages` and per-slug tag `cms-page:<slug>` (`revalidate: 300`). Every create, update, publish, unpublish, and delete immediately calls `revalidateTag` (`{ expire: 0 }`) and `revalidatePath` for affected routes and `/sitemap.xml`.

---

## 4. Legal-Content Limitations Requiring Client Confirmation

All 4 legal pages (`shipping-policy`, `returns-refunds`, `privacy-policy`, `terms`) are intentionally seeded with `is_published = false` (Draft) and include explicit confirmation notes in `intro`:
- **`shipping-policy`:** Confirm dispatch timelines, courier partners, delivery estimates, and PIN code restrictions.
- **`returns-refunds`:** Confirm return/replacement eligibility window, damaged-item claim timeframe, and refund processing SLA.
- **`privacy-policy`:** Confirm data retention periods, cookie usage, and grievance/privacy contact details.
- **`terms`:** Confirm governing law/jurisdiction (Kerala, India), pricing/order terms, and legal entity details.

Publishing any legal page requires an explicit admin action (`Publish` + confirmation dialog) in `/admin/content`.

---

## 5. Security & Permission Checks

- **RBAC:** All `/admin/content` UI and `/api/admin/content/pages/**` routes enforce `content:write` on the server via `requireAdminPermission("content:write")`.
- **CSRF & Rate Limiting:** All `POST`, `PATCH`, and `DELETE` endpoints call `assertSameOrigin(req)` and `enforceRateLimit(...)`.
- **Server-Authoritative Ownership:** `createdByAdminId`, `updatedByAdminId`, `isSystem`, and `publishedAt` are derived exclusively on the server; core system page slugs cannot be renamed or deleted.
- **Audit Logging:** All create, update, publish, unpublish, and delete operations record `cms.page.*` events in `audit_logs` inside the same DB transaction.

---

## 6. Automated & Browser Verification Results

All automated checks ran after the final edit and passed:
- `pnpm typecheck`: **Passed**
- `pnpm lint`: **Passed**
- `pnpm test`: **70 test files passed, 354 tests passed**
- `pnpm build`: **Passed** (55 routes compiled, including `/admin/content` and all `/api/admin/content/pages/**` endpoints)

Browser verification on `http://localhost:3000`:
- **`/admin/content` (`1366×768` & `390×844`):** Verified 5 seeded pages (`about` Published; 4 legal pages Draft), Draft Preview modal, creating `Test CMS Draft`, previewing, publishing, unpublishing, and deleting it.
- **`/about`:** Verified published CMS content renders cleanly.
- **`/privacy-policy`:** Verified draft content is hidden publicly and replaced by the `"currently being finalized"` notice with `info@fazcco.com` and `+91 9645117229`.
- **Layout & Console:** Zero horizontal overflow and zero console errors across all verified pages.

---

## 7. Remaining Issues / Next Steps

- No blocking issues remain for Phase 2.
- **Client Action Needed:** Review and publish the 4 draft legal pages in `/admin/content` once business terms are finalized.
- **Next Phase (awaiting approval):** Phase 3 will move homepage sections (`home_sections`) and navigation/footer (`site_navigation`) into admin-manageable CMS configuration.
