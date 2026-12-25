# FAZCCO — Phase 3.3D: Cloudinary Media Management — Implementation Report

**Date:** 2026-12-25  
**Status:** Implemented and verified with mocked automated tests, `pnpm typecheck`, `pnpm lint`, and `pnpm build`.  
**Not executed:** Live Cloudinary uploads/deletions, `pnpm test:integration` against TiDB, and Chrome browser verification (per safety constraints).

---

## 1. Executive Summary

Phase 3.3D implements a secure, database-backed Cloudinary Media Library under `/admin/media`, a direct browser-to-Cloudinary signed upload pipeline with server-side signature verification, reusable visual media pickers in Category and Product management, product image gallery reordering, and a retryable `media_deletion_queue` lifecycle with a `CRON_SECRET`-protected worker endpoint.

All implementation constraints were respected:
- No database migration was created or applied.
- Existing `products:write` and `content:write` permissions were reused (no new `media:*` permissions added).
- Uploader identity is tracked in `audit_logs` without altering `media_assets`.
- No live Cloudinary uploads/deletions or destructive TiDB operations were executed.

---

## 2. Exact Files Created and Modified

### Modified
- `package.json` & `pnpm-lock.yaml` — Added `cloudinary` (`2.12.1`).
- `src/lib/env.ts` — Added `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, and `CLOUDINARY_API_SECRET` to `envSchema`.
- `src/lib/validation/schemas.ts` — Added `mediaListQuerySchema`, `mediaSignRequestSchema`, `registerMediaAssetSchema`, and `updateMediaAssetSchema`.
- `src/app/admin/(protected)/[section]/page.tsx` — Excluded `"media"` from `generateStaticParams()`.
- `src/features/categories/categories-manager.tsx` — Replaced the plain `<SelectField>` with thumbnail preview, `Choose image` / `Change image` / `Clear` controls, and `MediaPickerModal`.
- `src/features/products/components/admin-product-form.tsx` — Replaced the plain `<SelectField>` with `MediaPickerModal` and added `Up` / `Down` gallery reorder controls.

### Created
- `src/lib/cloudinary.ts` — Server-only Cloudinary configuration, signed upload parameter generation, upload response signature verification, and idempotent asset destruction.
- `src/features/media/service.ts` — Media CRUD, batch usage counts, reference-aware deletion protection, deletion queue enqueueing, and `processMediaDeletionQueue()` worker.
- `src/features/media/upload-client.ts` — Client-side MIME/size validation and 3-step direct upload helper (`sign` → Cloudinary → `register`).
- `src/features/media/components/media-library-manager.tsx` — `/admin/media` UI (grid, search, format filter, pagination, upload progress/errors, detail/alt-text modal, safe delete confirmation).
- `src/features/media/components/media-picker-modal.tsx` — Reusable searchable/paginated Media Picker modal with inline upload.
- `src/app/admin/(protected)/media/page.tsx` — Protected `/admin/media` Server Component page.
- `src/app/api/admin/media/route.ts` — `GET` (list/search/filter) and `POST` (verify & register).
- `src/app/api/admin/media/sign/route.ts` — `POST` (generate signed upload parameters).
- `src/app/api/admin/media/[publicId]/route.ts` — `GET`, `PATCH` (alt text), and `DELETE` (reference-checked).
- `src/app/api/jobs/process-media-deletions/route.ts` — `POST` (`CRON_SECRET`-guarded deletion queue processor).
- `src/lib/cloudinary.test.ts` — Cloudinary signing, verification, and destroy unit tests.
- `src/features/media/service.test.ts` — Media service and queue worker unit tests.
- `src/app/api/admin/media/route.test.ts` — Media API & deletion job route security/validation tests.
- `src/features/media/components/media-library-manager.test.ts` — Media Library, Media Picker, Product Form reorder UI, and client validation tests.

---

## 3. Dependencies Added

- `cloudinary` (`^2.12.1`) added to `dependencies` in `package.json`.

---

## 4. Cloudinary Upload Architecture

1. Client validates MIME type (`image/jpeg`, `image/png`, `image/webp`, `image/avif`) and file size (`<= 5 MB`, `5,242,880` bytes) in `src/features/media/upload-client.ts`.
2. Client calls `POST /api/admin/media/sign` with `{ filename, mimeType, bytes }`.
3. Server authenticates admin (`requireAdmin`), checks `products:write` or `content:write`, enforces `assertSameOrigin`, enforces rate limit (`30/min`), validates `mediaSignRequestSchema`, and returns short-lived signed upload parameters (`folder: "fazcco/media"`, `allowed_formats: "jpg,jpeg,png,webp,avif"`, `overwrite: false`, `unique_filename: true`, `timestamp`, `signature`, `apiKey`, `cloudName`, `uploadUrl`). `CLOUDINARY_API_SECRET` is never returned.
4. Browser uploads directly to `https://api.cloudinary.com/v1_1/<cloudName>/image/upload`.
5. Browser submits Cloudinary's response (`public_id`, `version`, `signature`, `secure_url`, `resource_type`, `format`, `width`, `height`, `bytes`) to `POST /api/admin/media`.
6. Server verifies the signature and metadata, inserts into `media_assets`, records an `audit_logs` entry, and returns `201 Created`.

---

## 5. Signature Verification Implementation

`verifyCloudinaryUploadResponse()` in `src/lib/cloudinary.ts`:
- Calls `cloudinary.utils.verify_api_response_signature(providerPublicId, version, signature)` using `CLOUDINARY_API_SECRET` on the server.
- Rejects missing or invalid signatures.
- Rejects `providerPublicId` values outside `fazcco/media/` or containing `..` or whitespace.
- Rejects `resourceType !== "image"`.
- Rejects formats outside `["jpg", "jpeg", "png", "webp", "avif"]`.
- Rejects `bytes <= 0` or `bytes > 5 * 1024 * 1024`.
- Rejects invalid dimensions (`<= 0` or `> 20,000`).
- Parses `secureUrl` and requires `https:`, `hostname === "res.cloudinary.com"`, and `pathname.startsWith("/<cloudName>/image/upload/")`.

---

## 6. Actual Enforcement Guarantees and Limitations

- **Client-side (`upload-client.ts`):** Rejects unsupported MIME types and files `> 5 MB` before any network call.
- **Server pre-sign (`POST /api/admin/media/sign`):** Rejects invalid `mimeType` or `bytes > 5 MB` before issuing a signature.
- **Cloudinary upload endpoint:** `folder`, `allowed_formats`, `overwrite`, and `unique_filename` are signed parameters enforced by Cloudinary. However, Cloudinary's standard signed `/image/upload` endpoint does **not** enforce a `max_bytes` parameter unless configured in a Cloudinary Upload Preset or account-level upload limit.
- **Server registration (`POST /api/admin/media`):** Enforces `bytes <= 5 * 1024 * 1024` against the signed Cloudinary response before inserting into `media_assets`. Thus, an oversized file uploaded directly by a crafted client would be rejected from registration in TiDB, but could still consume Cloudinary storage until an Upload Preset / account limit is configured in the Cloudinary dashboard.

---

## 7. Orphan-Upload Recovery Strategy

If Cloudinary accepts an upload but `POST /api/admin/media` fails (network drop, validation rejection, or DB outage):
- The client surfaces an explicit error explaining that the image uploaded to Cloudinary but database registration failed (never silently claiming success).
- No automatic blind deletion is triggered from an untrusted browser payload.
- Orphaned assets in `fazcco/media/` can be identified by comparing Cloudinary Admin API resource listings in `fazcco/media/` against `media_assets.provider_public_id` in TiDB and manually/safely reconciling unreferenced items.

---

## 8. Media Library UI Implementation

`MediaLibraryManager` (`src/features/media/components/media-library-manager.tsx`) at `/admin/media`:
- Responsive 2/3/4-column thumbnail grid using `bg-paper`, `border-ink/20`, `text-olive`, and `next/image`.
- Search by public ID / alt text, format filter (`All`, `JPG`, `JPEG`, `PNG`, `WebP`, `AVIF`), and pagination.
- Upload button with stage progress (`Requesting upload signature…` → `Uploading image to Cloudinary…` → `Verifying and saving asset…`) and clear error/success banners.
- Asset detail modal showing preview, format, dimensions, byte size, `providerPublicId`, upload date, and product/category usage counts, with alt-text editing (`PATCH`) and reference-aware delete (`ConfirmDialog` + `DELETE`).

---

## 9. Category Picker Integration

`CategoriesManager` (`src/features/categories/categories-manager.tsx`):
- Replaced `<SelectField id="cat-image">` with a thumbnail preview box, `Choose image` / `Change image` button opening `MediaPickerModal`, and `Clear` button.
- Server-side `resolveMediaAssetNumericId()` in `src/features/categories/service.ts` remains unchanged and continues to validate `imageAssetId` independently.

---

## 10. Product Picker and Image Ordering Integration

`AdminProductForm` (`src/features/products/components/admin-product-form.tsx`):
- Replaced `<SelectField id="prod-media-picker">` with `Select or upload image` opening `MediaPickerModal` (`selectedAssetIds` prevents duplicate attachments).
- Added `Up` and `Down` reorder buttons per attached image, updating array order and persisting `sortOrder: idx` on save via existing `product_images` schema.

---

## 11. Deletion Lifecycle and Queue Worker Design

- `requestMediaAssetDeletion()` (`src/features/media/service.ts`) runs inside `withTransaction()`:
  1. Checks `product_images.asset_id` and `categories.image_asset_id` counts; if `> 0`, throws `ConflictError` (`409`).
  2. Deletes the `media_assets` row (also guarded by `ON DELETE RESTRICT` on `product_images`).
  3. Inserts a `pending` row into `media_deletion_queue` and records `media.delete_requested` in `audit_logs`.
- After commit, it opportunistically attempts to claim and destroy the asset on Cloudinary (`invalidate: true`). If Cloudinary is unreachable or errors, the queue row remains `pending` for retry.
- `processMediaDeletionQueue()` (`POST /api/jobs/process-media-deletions`, `CRON_SECRET`-protected):
  - Claims bounded batches (`10` items) atomically via conditional `UPDATE ... SET status = 'processing' WHERE id = ? AND status = 'pending' AND next_attempt_at <= now`, checking `affectedRows === 1` for concurrency safety.
  - Retries up to `5` attempts with exponential backoff (`min(60, 2^attempts)` minutes), marking exhausted items `failed` with truncated `last_error`.

---

## 12. Authentication, Permissions, CSRF, Rate Limiting, and Audit Logging

- **Auth & RBAC:** `GET /api/admin/media` and `GET /api/admin/media/[publicId]` require `products:write`, `content:write`, `categories:write`, or `products:read`. All mutations (`/sign`, `POST /media`, `PATCH`, `DELETE`) require `products:write` or `content:write`.
- **CSRF:** `assertSameOrigin(req)` enforced on all `POST`, `PATCH`, and `DELETE` routes.
- **Rate Limiting:** `enforceRateLimit` (`30/min` per admin) on `POST /api/admin/media/sign` and `POST /api/admin/media`.
- **Audit Logging:** `recordAdminAuditLog()` tracks `media.register`, `media.update`, `media.delete_requested`, and `media.remote_deleted` without logging secrets or tokens.

---

## 13. Database Schema Verification

- **No migration created or applied.**
- `src/lib/db/schema/media.ts` and `src/lib/db/schema/catalog.ts` were not modified.
- `pnpm test:integration` was **not** run against the shared TiDB database.

---

## 14. Automated Tests Added and Results

- `pnpm test` (`vitest run --exclude src/tests/integration/**`): **35 test files passed, 131 tests passed** (mocked Cloudinary SDK & DB; zero live uploads/deletions):
  - `src/lib/cloudinary.test.ts` (4 tests)
  - `src/features/media/service.test.ts` (7 tests)
  - `src/app/api/admin/media/route.test.ts` (5 tests)
  - `src/features/media/components/media-library-manager.test.ts` (5 tests)

---

## 15. Typecheck, Lint, and Build Results

- `pnpm typecheck` (`tsc --noEmit`): **Pass (0 errors)**
- `pnpm lint` (`eslint .`): **Pass (0 errors, 0 warnings)**
- `pnpm build` (`next build`): **Pass (58 static pages + all dynamic/API routes compiled)**

---

## 16. Client-Provided Images Inspection (`public/client-given-Images/`)

- **Inspected:** Yes, all files in `public/client-given-Images/` were listed, visually inspected, and measured (read-only; none moved, renamed, modified, or uploaded).
- **Files discovered:** `9` JPEG files (`73,457` to `181,401` bytes — all well under the 5 MB limit):
  - `IMG_3104.JPG.jpeg` (`1066×1599`, `80,220` B): Glutathione + Vitamin C Face Wash (box)
  - `IMG_3105.JPG.jpeg` (`1599×1066`, `73,457` B): Glutathione + Vitamin C Face Wash (bottle + box)
  - `IMG_3106.JPG.jpeg` (`1600×1600`, `86,361` B): Hydra Moisture Sunscreen SPF 50 PA++++ (box)
  - `IMG_3107.JPG.jpeg` (`1600×1600`, `88,011` B): Rice Water Toner Face Mist (box)
  - `IMG_3108.JPG.jpeg` (`1080×1350`, `95,933` B): Glutathione + Vitamin C Face Wash Benefits infographic
  - `IMG_3109.JPG.jpeg` (`1000×1000`, `122,514` B): Beetroot Lip Balm 15GM (box + jar)
  - `IMG_3110.JPG.jpeg` (`1000×1000`, `181,401` B): Brightening Revitalizing Anti-Aging Face Serum 30 ml (box + dropper)
  - `IMG_3111.JPG.jpeg` (`1000×1000`, `122,347` B): Retinol Night Cream 50 gm (box + jar)
  - `IMG_3112.JPG.jpeg` (`1080×1350`, `95,933` B): Duplicate of `IMG_3108.JPG.jpeg`
- **Existing `public/images/` references:** `src/app/(storefront)/page.tsx`, `src/app/(storefront)/about/page.tsx`, and `src/app/layout.tsx` reference the 9 `.webp` editorial assets in `public/images/`. These were left untouched per Phase 3.3D scope.
- **Media Library compatibility:** Fully compatible with all 9 supplied JPEG images (`image/jpeg`, `1000×1000` to `1600×1600`, `< 200 KB`), preserving exact FAZCCO packaging branding and dimensions without destructive recompression.
- **Missing brand assets / config:** No standalone vector FAZCCO wordmark exists separately from the product packaging; account-level `max_file_size` enforcement in Cloudinary Dashboard is recommended if strict pre-upload byte rejection is desired for non-browser clients.

---

## 17. Known Limitations, Risks & Items Not Verified

- **Not verified:**
  - Live Cloudinary upload (`POST` to `api.cloudinary.com`) and live Cloudinary destruction (`cloudinary.uploader.destroy`).
  - Chrome end-to-end browser verification of `/admin/media`, Category Picker, and Product Picker.
  - `pnpm test:integration` against TiDB.
- **Cloudinary dashboard recommendation:** Configure an account-level max image size limit (5 MB) in Cloudinary if you want pre-upload rejection for crafted API requests that bypass the browser UI.

---

## 18. Final Database & Repository Safety Check

- No migration file created or applied: **Confirmed**
- No database reset or destructive command run: **Confirmed**
- No real Cloudinary asset uploaded or deleted: **Confirmed**
- No existing media asset or production record modified: **Confirmed**
- No secrets printed or committed: **Confirmed**
- No Git commit or push made: **Confirmed**
- Git working-tree status: modified `package.json`, `pnpm-lock.yaml`, `src/lib/env.ts`, `src/lib/validation/schemas.ts`, `src/app/admin/(protected)/[section]/page.tsx`, `src/features/categories/categories-manager.tsx`, `src/features/products/components/admin-product-form.tsx`; untracked Phase 3.3D files under `src/lib/cloudinary*`, `src/features/media/`, `src/app/admin/(protected)/media/`, `src/app/api/admin/media/`, `src/app/api/jobs/process-media-deletions/`, and `docs/PHASE_3_3D_*`.
