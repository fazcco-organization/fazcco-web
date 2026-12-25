# FAZCCO — Phase 3.3D: Cloudinary Media Management — Read-Only Audit

**Date:** 2026-12-25  
**Scope:** Comprehensive read-only audit of the existing media architecture, database schema, Cloudinary integration status, admin media UI/picker, security posture, test coverage, and recommended Phase 3.3D scope.  
**Status:** Audit complete. No code, database records, migrations, Cloudinary assets, `.env.local`, or Git history were modified.

---

## 1. Executive Summary

FAZCCO's database schema and storefront rendering layer are already prepared for Cloudinary-backed media, but **no active Cloudinary integration, upload pipeline, Media Library UI, or deletion queue processor exists yet**.

- **Stack verified (`package.json`):** Next.js `^16.5.3` (App Router), React `^19.3.1`, TypeScript `^6.0.3` (strict), Tailwind CSS v4 (`@tailwindcss/postcss` `^4.3.5`), Drizzle ORM `^0.45.4`, `mysql2` `^3.27.0` (TiDB Cloud), Zod `^4.6.7`, Vitest `^5.1.2`.
- **What is already built:**
  - `media_assets` and `media_deletion_queue` tables in `src/lib/db/schema/media.ts` and `drizzle/0000_wandering_bushwacker.sql`.
  - `product_images` (`ON DELETE RESTRICT` to `media_assets.id`) and `categories.image_asset_id` (`ON DELETE SET NULL` to `media_assets.id`) in `src/lib/db/schema/catalog.ts`.
  - `next.config.ts` already allows `https://res.cloudinary.com` in `images.remotePatterns` with `["image/avif", "image/webp"]`.
  - `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, and `CLOUDINARY_API_SECRET` are present in `.env.local` (verified as set without reading or printing values) and documented in `.env.example`.
  - Storefront `ProductGallery` and `ProductVisual` render Cloudinary URLs when present and fall back to procedural SVG packaging when absent.
  - Admin category and product forms already read from `media_assets` via `listMediaPickerOptions()` and validate asset `publicId`s on save.
- **What is missing:**
  - `cloudinary` SDK is not installed in `package.json`, and `src/lib/env.ts` does not validate `CLOUDINARY_*` env vars.
  - No signed upload endpoint, no Cloudinary server client, no `media_assets` creation/update/delete service or API routes.
  - `/admin/media` is still a generic placeholder (`src/app/admin/(protected)/[section]/page.tsx`).
  - The existing media picker in Categories and Products is a plain `<select>` capped at 50 items with no thumbnails, search, pagination, or inline upload.
  - No `media_deletion_queue` worker or `POST /api/jobs/process-media-deletions` cron route exists.
- **Migration verdict:** **No database migration is required** to implement Phase 3.3D unless the owner opts to add optional `uploaded_by_admin_id` or `status` columns to `media_assets` (see Section 13).

---

## 2. Existing Media Architecture

### Documentation & Planned Architecture
- `docs/ARCHITECTURE.md`: Specifies `cloudinary` SDK (server only) + `next/image`, scheduled deletion retries via `POST /api/jobs/<name>` guarded by `CRON_SECRET` (plus opportunistic retries), and `ProductVisual` SVG fallback when a product has no image.
- `docs/DATABASE_PLAN.md`: Documents `media_assets` (metadata-only references, never binary blobs), `media_deletion_queue` (retryable remote deletion queue), `product_images` (`ON DELETE RESTRICT`), and `categories.image_asset_id` (`ON DELETE SET NULL`).
- `docs/IMPLEMENTATION_ROADMAP.md`: Originally listed Cloudinary upload/replace/delete lifecycle under Phase 4; Phase 3.3D brings this forward into the Admin Panel.

### Admin Auth, RBAC, CSRF & Audit Patterns
- **Admin Auth (`src/lib/auth/admin-auth.ts`):** Separate `admin_users` and `admin_sessions` tables, opaque 256-bit tokens hashed with SHA-256, `HttpOnly`/`SameSite=Lax` cookies. `requireAdmin()` and `requireAdminPermission(perm)` enforce authentication and RBAC.
- **RBAC (`src/lib/auth/permissions.ts`, `src/features/admin/sections.ts`):**
  - `ADMIN_PERMISSIONS` currently includes `products:read`, `products:write`, `categories:write`, `content:write`, etc. There is **no** dedicated `media:read` or `media:write` permission.
  - `adminSections` in `src/features/admin/sections.ts` defines the `media` section (`/admin/media`) with `requiredAnyPermissions: ["products:write", "content:write"]`.
- **CSRF (`src/lib/auth/csrf.ts`):** `assertSameOrigin(req)` validates `Sec-Fetch-Site`, `Origin`, and `Referer` on all state-changing browser API routes (`POST`, `PATCH`, `DELETE`).
- **Audit Logging (`src/features/admin/audit.ts`):** `recordAdminAuditLog()` writes actor, action, entity type/ID, JSON metadata, and hashed IP to `audit_logs`.
- **Error Handling (`src/lib/http.ts`, `src/lib/errors.ts`):** `parseJsonBody()` with Zod schemas and `handleApiError()` mapping `AppError` subclasses (`400`, `401`, `403`, `404`, `409`, `429`, `503`, `500`).

---

## 3. Database Schema and Relationships

Inspected `src/lib/db/schema/media.ts`, `src/lib/db/schema/catalog.ts`, `src/lib/db/schema/common.ts`, and `drizzle/0000_wandering_bushwacker.sql`.

### 3.1 `media_assets`
| Column | Type | Constraints / Default | Notes |
|---|---|---|---|
| `id` | `BIGINT UNSIGNED` | `AUTO_INCREMENT PRIMARY KEY` | Internal PK |
| `public_id` | `CHAR(26)` | `NOT NULL UNIQUE` | Crockford Base32 ULID exposed in APIs |
| `provider` | `VARCHAR(32)` | `NOT NULL DEFAULT 'cloudinary'` | Storage provider |
| `provider_public_id` | `VARCHAR(255)` | `NOT NULL` | Cloudinary `public_id` |
| `secure_url` | `VARCHAR(512)` | `NOT NULL` | HTTPS delivery URL |
| `resource_type` | `VARCHAR(32)` | `NOT NULL DEFAULT 'image'` | Cloudinary resource type |
| `format` | `VARCHAR(16)` | `NULL` | e.g. `webp`, `jpg`, `png`, `avif` |
| `width` | `INT UNSIGNED` | `NULL` | Pixel width |
| `height` | `INT UNSIGNED` | `NULL` | Pixel height |
| `bytes` | `INT UNSIGNED` | `NULL` | File size in bytes |
| `alt_text` | `VARCHAR(255)` | `NULL` | Accessibility / SEO alt text |
| `created_at` | `DATETIME(3)` | `NOT NULL DEFAULT CURRENT_TIMESTAMP(3)` | UTC timestamp |
| `updated_at` | `DATETIME(3)` | `NOT NULL DEFAULT CURRENT_TIMESTAMP(3)` | UTC timestamp (`$onUpdate`) |

- **Unique indexes:** `media_assets_public_id_unique(public_id)`, `uq_media_assets_provider_public_id(provider, provider_public_id)`.
- **Missing fields (note):** No `uploaded_by_admin_id` column and no `status` column (uploader identity can be recorded in `audit_logs` without a schema change).

### 3.2 `media_deletion_queue`
| Column | Type | Constraints / Default | Notes |
|---|---|---|---|
| `id` | `BIGINT UNSIGNED` | `AUTO_INCREMENT PRIMARY KEY` | Internal PK |
| `provider` | `VARCHAR(32)` | `NOT NULL DEFAULT 'cloudinary'` | Storage provider |
| `provider_public_id` | `VARCHAR(255)` | `NOT NULL` | Cloudinary `public_id` to destroy |
| `resource_type` | `VARCHAR(32)` | `NOT NULL DEFAULT 'image'` | Cloudinary resource type |
| `status` | `ENUM('pending','processing','deleted','failed')` | `NOT NULL DEFAULT 'pending'` | Queue state machine |
| `attempts` | `INT UNSIGNED` | `NOT NULL DEFAULT 0` | Retry counter |
| `last_error` | `TEXT` | `NULL` | Last Cloudinary/network error |
| `next_attempt_at` | `DATETIME(3)` | `NOT NULL` | Scheduled retry timestamp (UTC) |
| `created_at` | `DATETIME(3)` | `NOT NULL DEFAULT CURRENT_TIMESTAMP(3)` | UTC |
| `updated_at` | `DATETIME(3)` | `NOT NULL DEFAULT CURRENT_TIMESTAMP(3)` | UTC |

- **Indexes:** `idx_media_deletion_queue_status_next(status, next_attempt_at)`, `idx_media_deletion_queue_provider_id(provider_public_id)`.

### 3.3 Referencing Tables
1. **`product_images` (`src/lib/db/schema/catalog.ts`):**
   - `id` (`BIGINT UNSIGNED PK`), `product_id` (`FK -> products.id ON DELETE CASCADE`), `asset_id` (`FK -> media_assets.id ON DELETE RESTRICT`), `sort_order` (`INT DEFAULT 0`), `alt_text` (`VARCHAR(255)`), `created_at`.
   - Indexes: `uq_product_images_product_asset(product_id, asset_id)`, `idx_product_images_product_sort(product_id, sort_order)`, `idx_product_images_asset_id(asset_id)`.
2. **`categories` (`src/lib/db/schema/catalog.ts`):**
   - `image_asset_id` (`BIGINT UNSIGNED NULL`, `FK -> media_assets.id ON DELETE SET NULL`).
3. **Other tables:** No other tables in `src/lib/db/schema/` reference `media_assets`.

### 3.4 Read-Only TiDB Inspection (`fazcco-web-db`)
- **Applied migrations (`__drizzle_migrations`):** 1 migration (`0000_wandering_bushwacker.sql`, hash `12fa47c9385844fa9019b9b844f39415591170fbfae8733ab57138791ae7aeb2`).
- **Row counts (verified read-only):**
  - `media_assets`: `0`
  - `media_deletion_queue`: `0`
  - `product_images`: `0`
  - `categories`: `2` (`0` with `image_asset_id IS NOT NULL`)
  - `products`: `0`
  - `audit_logs`: `32`

---

## 4. Current Cloudinary Integration Status

- **SDK installation:** **Not installed.** `cloudinary` is absent from `package.json`.
- **Environment variables:**
  - `.env.example` defines `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`.
  - Read-only check confirmed all three are set in `.env.local` (values never read or printed).
  - `src/lib/env.ts` (`envSchema`) does **not** yet include `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, or `CLOUDINARY_API_SECRET`.
- **Upload / signature / delete integration:** **None exists.** No signature generator, no signed upload endpoint, no server-side upload handler, no Cloudinary `destroy` call, and no webhook or reconciliation job exist.
- **Image delivery & optimization:** `next.config.ts` already configures `images.formats: ["image/avif", "image/webp"]` and `images.remotePatterns: [{ protocol: "https", hostname: "res.cloudinary.com" }]`. Storefront `ProductGallery` (`src/features/products/components/product-gallery.tsx`) and `ProductVisual` (`src/features/products/components/product-visual.tsx`) use `next/image` with `secureUrl`.

---

## 5. Existing Media Picker and Admin UI Status

- **`/admin/media`:** Currently renders the generic "Coming in Phase 3.2+" placeholder from `src/app/admin/(protected)/[section]/page.tsx`.
- **Category Image Management (`src/features/categories/categories-manager.tsx`, `src/features/categories/service.ts`):**
  - `listMediaPickerOptions()` queries `media_assets` (real DB, ordered by `asc(mediaAssets.id)`, hard limit `50`).
  - `CategoriesManager` renders a `<SelectField>` dropdown (`<option value={m.publicId}>{m.altText || m.publicId}</option>`) with hint `"No uploaded media assets yet. Cloudinary upload arrives in Phase 4."` when empty.
  - Category table/cards render a `40x40` `<Image>` thumbnail when `cat.imageUrl` is present.
  - `createCategory` / `updateCategory` validate `imageAssetId` against `media_assets.public_id` via `resolveMediaAssetNumericId()`.
- **Product Image Management (`src/features/products/components/admin-product-form.tsx`, `src/features/products/admin-service.ts`):**
  - Uses the same `listMediaPickerOptions()` (capped at 50) in a `<SelectField>` + `"Add image"` button.
  - Attached images render in a 2-column grid with `56x56` `<Image>` thumbnails, editable per-product `altText`, and a `"Remove"` button.
  - Note: There is no drag/button reordering UI in `AdminProductForm` (only array order `sortOrder: idx` on save), no search/filtering, no pagination, and no inline upload.
  - `createAdminProduct` / `updateAdminProduct` validate all `images[].assetId` against `media_assets.public_id` via `resolveMediaAssetMap()` and persist `product_images` transactionally.

---

## 6. Upload Security Assessment

Because no upload endpoint exists yet, the following controls must be built in Phase 3.3D:

1. **Authentication & RBAC:** Require `requireAdmin()` + permission check (`products:write` or `content:write`, matching `adminSections` for `media`, or a dedicated `media:write` if added).
2. **CSRF Protection:** Enforce `assertSameOrigin(req)` on all state-changing routes (`/api/admin/media/sign`, `/api/admin/media`, `/api/admin/media/[publicId]`).
3. **Signed Upload Authorization:**
   - Generate short-lived Cloudinary upload signatures server-side using `CLOUDINARY_API_SECRET` (never exposed to the browser).
   - Pin signed parameters (`folder`, `allowed_formats`, `overwrite: false`, `unique_filename: true`, `resource_type: "image"`, `timestamp`, and upload constraints) so the browser cannot upload arbitrary file types, overwrite existing assets, or upload outside the designated folder (e.g., `fazcco/products` or `fazcco/media`).
4. **Server-Side Validation & Persistence:**
   - Validate the Cloudinary upload response / registration payload with Zod (`providerPublicId`, `secureUrl`, `format`, `width`, `height`, `bytes`, `altText`).
   - Verify `secureUrl` is `https://res.cloudinary.com/<cloud_name>/...` and `providerPublicId` starts with the expected folder prefix; optionally verify against Cloudinary Admin/Upload API or signature before persisting to `media_assets` so forged URLs cannot be injected.
   - Enforce allowed formats (`jpg`, `jpeg`, `png`, `webp`, `avif`) and max file size (e.g., `5 MB` or `10 MB`) both in the signed upload policy and server-side registration.
5. **Rate Limiting:** Apply `enforceRateLimit()` on signature generation and registration endpoints to prevent quota/credit abuse.

---

## 7. Asset Deletion and Reconciliation Assessment

1. **Reference-Aware Deletion Protection:**
   - `product_images.asset_id` has `ON DELETE RESTRICT`, so MySQL/TiDB blocks deleting a `media_assets` row referenced by any product.
   - **Gap:** `categories.image_asset_id` has `ON DELETE SET NULL`. If application code only relies on DB foreign-key errors, deleting an asset used by a category would silently null out the category's image! The media delete service **must** explicitly check both `product_images` and `categories.image_asset_id` inside a transaction and return `409 Conflict` if referenced.
2. **Deletion Queue & Retry Lifecycle:**
   - Deleting an unreferenced `media_assets` row should transactionally delete the `media_assets` row and enqueue a `media_deletion_queue` row (`status: 'pending'`), or attempt immediate Cloudinary `uploader.destroy(providerPublicId, { resource_type, invalidate: true })` and enqueue/update `media_deletion_queue` on failure (or always enqueue first for crash safety, then attempt opportunistic immediate processing).
   - `media_deletion_queue` supports `status` (`pending | processing | deleted | failed`), `attempts`, `last_error`, and `next_attempt_at` for exponential backoff retries.
   - A `CRON_SECRET`-protected job route (`POST /api/jobs/process-media-deletions`, following `src/app/api/jobs/release-reservations/route.ts`) is needed to process pending/retryable queue items.
3. **Orphan Prevention:**
   - Direct browser-to-Cloudinary uploads can leave orphaned assets in Cloudinary if the browser uploads a file but fails to call `POST /api/admin/media` to persist it in `media_assets`. Mitigation: record intent or run periodic reconciliation, or keep registration atomic right after upload with clear error recovery.

---

## 8. Existing Tests and Coverage Gaps

- **Current baseline:** `pnpm test` passed (`31` test files, `110` tests).
- **Existing media coverage:**
  - `src/features/categories/service.test.ts` and `src/app/api/admin/categories/route.test.ts` mock `listMediaPickerOptions` and test category CRUD.
  - `src/features/products/admin-service.test.ts` and `src/app/api/admin/products/route.test.ts` test product CRUD (with mocked DB/services).
  - `src/tests/integration/backend.integration.test.ts` inserts sample `media_assets` and `product_images` rows (not run against shared TiDB).
- **Coverage gaps (0% implemented):**
  - Cloudinary config/env validation tests.
  - Upload signature generation & parameter pinning tests.
  - Upload registration validation (URL host/folder/format/bytes) tests.
  - Media CRUD service tests (list/search/pagination, alt-text update, reference-checked delete).
  - `media_deletion_queue` retry/backoff and `POST /api/jobs/process-media-deletions` (`CRON_SECRET`) tests.
  - Auth, RBAC, and CSRF tests for `/api/admin/media/*`.

---

## 9. Missing Functionality

1. `cloudinary` npm package & server-only Cloudinary client wrapper.
2. `CLOUDINARY_*` validation in `src/lib/env.ts`.
3. Signed upload API (`POST /api/admin/media/sign`) and asset registration API (`POST /api/admin/media`).
4. Media library list/search/pagination/detail/update/delete APIs (`GET /api/admin/media`, `PATCH/DELETE /api/admin/media/[publicId]`).
5. `/admin/media` page (`src/app/admin/(protected)/media/page.tsx`) with thumbnail grid, search/filter, pagination, upload dropzone/button, alt-text editor, usage count display, and safe delete confirmation.
6. Reusable visual Media Picker modal/component replacing the 50-item `<select>` in `CategoriesManager` and `AdminProductForm`, with search, thumbnails, and inline upload.
7. Product image reordering controls in `AdminProductForm`.
8. `media_deletion_queue` processor + `POST /api/jobs/process-media-deletions` cron endpoint.

---

## 10. Recommended Phase 3.3D Implementation Scope

| # | Capability | Classification | Notes |
|---|---|---|---|
| 1 | Centralized Media Library under `/admin/media` | **Missing** | Currently a generic placeholder in `[section]/page.tsx` |
| 2 | Secure Cloudinary image uploads | **Missing** | Signed direct-to-Cloudinary upload + server registration |
| 3 | Persisted media asset metadata | **Partially implemented** | `media_assets` table & product/category queries exist; no insert/update/delete service |
| 4 | Image preview and thumbnail grid | **Missing** | Only 40px/56px thumbnails exist in category/product rows |
| 5 | Search, filtering and pagination | **Missing** | `listMediaPickerOptions()` is an unpaginated `limit(50)` query |
| 6 | Asset details and metadata | **Missing** | No UI/API to inspect dimensions/bytes/format/usage or edit `media_assets.alt_text` |
| 7 | Reusable media picker for products and categories | **Partially implemented** | Plain `<select>` exists; replace with searchable visual picker modal + inline upload |
| 8 | Safe asset replacement and removal | **Partially implemented** | Product/category unlinking works; product image reorder UI and media deletion are missing |
| 9 | Reference-aware deletion protection | **Partially implemented** | `product_images` has `ON DELETE RESTRICT`; `categories` uses `ON DELETE SET NULL` and needs explicit app-level check |
| 10 | Cloudinary deletion queue and failure reconciliation | **Partially implemented** | `media_deletion_queue` table exists; processor service & cron route are missing |
| 11 | Responsive admin UI | **Missing** | Required for `/admin/media` and the reusable Media Picker modal (320px–1440px) |
| 12 | Automated security and functionality tests | **Missing** | Unit/API tests needed for signing, validation, RBAC, CSRF, reference checks, and queue retries |

---

## 11. Potential Risks and Architectural Decisions Requiring Owner Approval

### Architectural Decisions for Owner Approval
1. **Upload Flow (Direct Signed vs. Server Proxy):** Recommend **Direct Browser-to-Cloudinary Signed Upload** (`POST /api/admin/media/sign` → browser `POST` to Cloudinary → `POST /api/admin/media` to persist) to avoid Vercel serverless body-size limits (4.5 MB) and function timeouts.
2. **RBAC Permissions:** Should `/admin/media` continue using `["products:write", "content:write"]` (already configured in `src/features/admin/sections.ts`), or should a dedicated `media:write` permission be added to `src/lib/auth/permissions.ts`? (Keeping `["products:write", "content:write"]` avoids modifying seeded `role_permissions` in TiDB.)
3. **Upload Constraints & Folder:** Confirm Cloudinary folder prefix (e.g., `fazcco/media`), max file size (e.g., `5 MB` or `10 MB`), and allowed formats (`jpg`, `jpeg`, `png`, `webp`, `avif`).
4. **Category Deletion Protection:** Confirm that deleting a media asset referenced by `categories.image_asset_id` should be **blocked (`409 Conflict`)** at the application layer (matching `product_images`), rather than silently setting `categories.image_asset_id = NULL`.
5. **Audit-Only vs. Uploader Column:** Confirm whether recording `adminPublicId` in `audit_logs` is sufficient for uploader tracking, or if a schema migration adding `uploaded_by_admin_id` to `media_assets` is desired.

### Key Risks
- **Orphaned Cloudinary assets:** If a browser upload succeeds on Cloudinary but the subsequent `POST /api/admin/media` registration fails, the file remains in Cloudinary without a DB row.
- **Unverified registration payloads:** `POST /api/admin/media` must strictly validate `secureUrl` origin/cloud-name, `providerPublicId` prefix, and optionally verify the asset via Cloudinary's `api.resource()` or signed response before inserting into `media_assets`.
- **Cloudinary free-tier credits:** Unbounded transformations or large uploads can consume credits; enforce size/format limits and use `next/image` / standard delivery URLs.

---

## 12. Exact Files Likely to Be Modified or Created During Implementation

- **Dependencies & Config:**
  - `package.json` (add `cloudinary`)
  - `src/lib/env.ts` (add optional/validated `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`)
- **Media Feature & Cloudinary Integration (New):**
  - `src/lib/cloudinary.ts` (server-only SDK config, signature generation, `destroyAsset`)
  - `src/features/media/service.ts` (list/search/paginate, register, update metadata, reference-checked delete, queue processor)
  - `src/features/media/components/media-library-manager.tsx` (client UI for `/admin/media`)
  - `src/features/media/components/media-picker-modal.tsx` (reusable visual picker + inline upload)
- **Validation & Admin Routes:**
  - `src/lib/validation/schemas.ts` (media sign, register, update, list query schemas)
  - `src/app/admin/(protected)/[section]/page.tsx` (exclude `"media"` from `generateStaticParams` once dedicated page exists)
  - `src/app/admin/(protected)/media/page.tsx` (new dedicated `/admin/media` page)
  - `src/app/api/admin/media/route.ts` (`GET` list, `POST` register)
  - `src/app/api/admin/media/sign/route.ts` (`POST` signed upload params)
  - `src/app/api/admin/media/[publicId]/route.ts` (`PATCH` metadata, `DELETE` reference-checked)
  - `src/app/api/jobs/process-media-deletions/route.ts` (`POST` `CRON_SECRET`-guarded queue worker)
- **Existing Admin UI Integration:**
  - `src/features/categories/categories-manager.tsx` (replace `<SelectField>` with `MediaPickerModal`)
  - `src/features/products/components/admin-product-form.tsx` (replace `<SelectField>` with `MediaPickerModal` + image reorder controls)
- **Tests (New):**
  - `src/features/media/service.test.ts`
  - `src/app/api/admin/media/route.test.ts`
  - `src/app/api/jobs/process-media-deletions/route.test.ts`

---

## 13. Is a Database Migration Genuinely Necessary?

**No.** Phase 3.3D can be implemented **without any database migration**:
- `media_assets` already contains `public_id`, `provider`, `provider_public_id`, `secure_url`, `resource_type`, `format`, `width`, `height`, `bytes`, `alt_text`, `created_at`, and `updated_at`.
- `media_deletion_queue` already contains `provider`, `provider_public_id`, `resource_type`, `status`, `attempts`, `last_error`, `next_attempt_at`, `created_at`, and `updated_at`.
- `product_images` and `categories.image_asset_id` already exist with appropriate indexes.
- Uploader identity can be tracked via `audit_logs` (`recordAdminAuditLog`), and category reference protection can be enforced in the service layer without altering the `categories` foreign key.
