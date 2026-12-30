# FAZCCO — Phase 3: Homepage, Navigation & Footer CMS Report

**Project:** `d:\FEDONIX\fazcco`  
**Status:** Complete & Verified  
**Scope:** Admin-manageable homepage sections, header/mobile navigation, and footer configuration stored in `site_settings`, with `/admin/content` editors, `MediaPickerModal` integration, live preview, caching/invalidation, tests, and browser verification.

---

## 1. Architecture & Schema Decisions

- **Reused `site_settings` (Zero New Schema Migration Needed):**
  - Stored `home_sections`, `site_navigation`, and `site_footer` as validated JSON records in the existing `site_settings` table (`src/lib/db/schema/operations.ts`), preserving `updated_at`, `updated_by_admin_id`, and `audit_logs` integration.
  - Preserved `store_profile` (Phase 1) and `tax_config` untouched. Contact details and social links in the footer continue to be read exclusively from `getStoreProfile()`—no duplicate contact source was created.
- **Typed Discriminated Union for Homepage Sections:**
  - `homeSectionsConfigSchema` validates all 8 homepage sections (`hero`, `story`, `care`, `range`, `ingredients`, `routine`, `recommended`, `philosophy`) with `enabled`, `sortOrder`, and section-specific fields, ensuring safe mapping to `HomeSectionsRenderer` without raw HTML or `dangerouslySetInnerHTML`.

---

## 2. Files Changed & Created

| File | Purpose |
|---|---|
| [site-config.ts](file:///d:/FEDONIX/fazcco/src/features/cms/site-config.ts) | Zod schemas, URL safety validator (`isSafeHref`), `DEFAULT_HOME_SECTIONS_CONFIG`, `DEFAULT_SITE_NAVIGATION_CONFIG`, `DEFAULT_SITE_FOOTER_CONFIG`, and JSON parsers |
| [site-config-service.ts](file:///d:/FEDONIX/fazcco/src/features/cms/site-config-service.ts) | Server-only cached readers (`getHomeSections`, `getSiteNavigation`, `getSiteFooter`), DB-unavailable fallbacks, transactional updaters with `audit_logs`, and `revalidateTag`/`revalidatePath` invalidation |
| [04-site-cms.ts](file:///d:/FEDONIX/fazcco/scripts/seed/04-site-cms.ts) | Idempotent seeder for `home_sections`, `site_navigation`, and `site_footer` |
| [run.ts](file:///d:/FEDONIX/fazcco/scripts/seed/run.ts) | Integrated `seedSiteCms(db)` into `pnpm db:seed` |
| [home/route.ts](file:///d:/FEDONIX/fazcco/src/app/api/admin/content/home/route.ts) | `GET` & `PATCH` `/api/admin/content/home` |
| [navigation/route.ts](file:///d:/FEDONIX/fazcco/src/app/api/admin/content/navigation/route.ts) | `GET` & `PATCH` `/api/admin/content/navigation` |
| [footer/route.ts](file:///d:/FEDONIX/fazcco/src/app/api/admin/content/footer/route.ts) | `GET` & `PATCH` `/api/admin/content/footer` |
| [home-sections-renderer.tsx](file:///d:/FEDONIX/fazcco/src/features/cms/components/home-sections-renderer.tsx) | Shared renderer for `/` and Homepage Preview modal; respects `enabled` & `sortOrder`, preserves hero `priority` LCP image |
| [admin-home-editor.tsx](file:///d:/FEDONIX/fazcco/src/features/cms/components/admin-home-editor.tsx) | Homepage section list, Up/Down reordering, visibility toggle, field editors, `MediaPickerModal` integration, and Preview modal |
| [admin-navigation-editor.tsx](file:///d:/FEDONIX/fazcco/src/features/cms/components/admin-navigation-editor.tsx) | Header/mobile navigation link editor with add/reorder/toggle/delete (`ConfirmDialog`) and `/products` essential link protection |
| [admin-footer-editor.tsx](file:///d:/FEDONIX/fazcco/src/features/cms/components/admin-footer-editor.tsx) | Footer description, copyright, contact/social visibility toggles, and link-group/link editors |
| [admin-content-workspace.tsx](file:///d:/FEDONIX/fazcco/src/features/cms/components/admin-content-workspace.tsx) | Tabbed `/admin/content` workspace (`Homepage`, `Navigation`, `Footer`, `Pages & Legal`) |
| [content/page.tsx](file:///d:/FEDONIX/fazcco/src/app/admin/(protected)/content/page.tsx) | Loads both `cms_pages` and `getAdminSiteCmsBundle()` into `AdminContentWorkspace` |
| [page.tsx](file:///d:/FEDONIX/fazcco/src/app/(storefront)/page.tsx) | Homepage wired to `getHomeSections()` + `HomeSectionsRenderer` |
| [layout.tsx](file:///d:/FEDONIX/fazcco/src/app/(storefront)/layout.tsx) | Storefront layout passes active `getSiteNavigation()` links to `SiteHeader` |
| [site-header.tsx](file:///d:/FEDONIX/fazcco/src/components/layout/site-header.tsx) | Renders active CMS navigation links across desktop header and mobile drawer |
| [site-footer.tsx](file:///d:/FEDONIX/fazcco/src/components/layout/site-footer.tsx) | Renders `getSiteFooter()` link groups, description, copyright, and `getStoreProfile()` contact/social info |
| [site-config.test.ts](file:///d:/FEDONIX/fazcco/src/features/cms/site-config.test.ts) | Unit tests for URL safety, section/nav sorting, duplicate/essential nav protection, DB fallback, and cache invalidation |
| [site/route.test.ts](file:///d:/FEDONIX/fazcco/src/app/api/admin/content/site/route.test.ts) | API tests for 401/403/400/200 on `/api/admin/content/{home,navigation,footer}` |

---

## 3. Migration & Seed Status

- **Migration:** None required (`site_settings` table reused).
- **Seed (`pnpm db:seed`):** `siteCms: { settingsInserted: 3, settingsSkipped: 0 }`; all existing `system`, `categories`, and `cms_pages` records preserved.

---

## 4. Security Controls

- All `/api/admin/content/{home,navigation,footer}` routes enforce `requireAdminPermission("content:write")`.
- All `PATCH` endpoints enforce `assertSameOrigin(req)` (CSRF), `enforceRateLimit(...)`, strict Zod validation (blocking `javascript:` / `data:` / protocol-relative URLs, duplicate nav items, and disabling `/products`), and transactional `audit_logs` entries.

---

## 5. Automated & Browser Verification Results

All automated checks ran after the final edit and passed:
- `pnpm typecheck`: **Passed**
- `pnpm lint`: **Passed**
- `pnpm test`: **72 test files passed, 364 tests passed**
- `pnpm build`: **Passed**

Browser verification on `http://localhost:3000` (`1366×768` desktop & `390×844` mobile):
- **`/`:** Verified all 8 homepage sections, desktop & mobile navigation drawer, and footer columns (`SHOP`, `COMPANY`, `POLICIES`, `CUSTOMER CARE`).
- **`/admin/content`:** Verified `Homepage` tab (8 sections, `MediaPickerModal`, `Homepage Preview` modal, save & reload persistence test with clean revert), `Navigation` tab (`Catalog` protected as `Essential`), and `Footer` tab.
- **Layout & Console:** Zero horizontal overflow and zero console errors.

---

## 6. Remaining Limitations

- Phase 3 intentionally stops before Phase 4 (CMS media-deletion reference protection and product supplemental fields such as ingredients/how-to-use/FAQs).
