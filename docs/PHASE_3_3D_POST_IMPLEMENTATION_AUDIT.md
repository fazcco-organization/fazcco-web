# FAZCCO — Phase 3.3D: Post-Implementation Security and Reliability Audit

**Date:** 2026-12-25  
**Scope:** Strictly read-only security, concurrency, and reliability review of the Phase 3.3D Cloudinary Media Management implementation prior to browser verification.  
**Safety Confirmation:** Zero files modified (other than creating this report), zero migrations created/applied, zero TiDB records altered, zero Cloudinary uploads/deletions executed.

---

## 1. Files Inspected

- `src/lib/cloudinary.ts`
- `src/lib/env.ts`
- `src/lib/validation/schemas.ts`
- `src/lib/db/schema/media.ts`
- `src/lib/db/schema/catalog.ts`
- `src/features/media/service.ts`
- `src/features/media/upload-client.ts`
- `src/features/media/components/media-library-manager.tsx`
- `src/features/media/components/media-picker-modal.tsx`
- `src/features/categories/service.ts`
- `src/features/products/admin-service.ts`
- `src/app/api/admin/media/route.ts`
- `src/app/api/admin/media/sign/route.ts`
- `src/app/api/admin/media/[publicId]/route.ts`
- `src/app/api/jobs/process-media-deletions/route.ts`
- `public/client-given-Images/` (read-only directory & file-size check)

---

## 2. Findings by Review Section

### 2.1 Deletion Queue Crash Recovery
**Inspected:** `src/features/media/service.ts` (`L299-339`, `L425-449`, `L468-528`), `src/app/api/jobs/process-media-deletions/route.ts`, `src/lib/db/schema/media.ts`.

- **Confirmed Safe:**
  - Concurrent workers cannot claim the same `pending` row: `processMediaDeletionQueue()` (`L496-507`) uses an atomic conditional `UPDATE ... SET status = 'processing' WHERE id = ? AND status = 'pending' AND next_attempt_at <= now` and checks `getAffectedRows(claimRes) === 1`.
  - If Cloudinary destroys an asset and a retry later runs on the same `provider_public_id`, `destroyCloudinaryAsset()` (`src/lib/cloudinary.ts:L175-198`) treats `{ result: "not found" }` as idempotent success.
  - Bounded retries (`MAX_DELETION_ATTEMPTS = 5`) and exponential backoff (`computeNextRetryAt`, `L294-297`) prevent infinite retry loops.
- **Confirmed Reliability Issue — Medium Severity (`src/features/media/service.ts:L429-439`, `L473-507`):**
  - **No processing lease / stale `processing` recovery:** When `requestMediaAssetDeletion()` or `processMediaDeletionQueue()` claims a row by setting `status = 'processing'`, `next_attempt_at` is not updated to a future lease deadline, and `processMediaDeletionQueue()` only selects `status = 'pending'`.
  - **Consequence:** If the serverless function or Node worker crashes, times out, or loses DB connectivity *after* claiming `status = 'processing'` (including after Cloudinary `destroy` succeeds but before `UPDATE ... SET status = 'deleted'` on `L302-305`), the queue row remains stuck in `status = 'processing'` indefinitely.
  - **Recommended Minimal Correction (no schema migration required):**
    - On claim, set `status = 'processing'` **and** `nextAttemptAt = new Date(Date.now() + 5 * 60_000)` (a 5-minute lease).
    - In `processMediaDeletionQueue()`, select candidates where `(status = 'pending' OR (status = 'processing' AND attempts < MAX_DELETION_ATTEMPTS)) AND next_attempt_at <= now`, and apply the same predicate in the atomic claim `UPDATE`. Because `destroyCloudinaryAsset()` is idempotent on `"not found"`, reclaiming an expired `processing` lease is safe.

### 2.2 Deletion Transaction and Concurrency Safety
**Inspected:** `src/features/media/service.ts` (`L346-423`), `src/features/categories/service.ts` (`L49-64`, `L235-245`, `L301-320`), `src/features/products/admin-service.ts` (`L177-194`, `L523-526`, `L753-756`).

- **Confirmed Safe:**
  - `requestMediaAssetDeletion()` checks both `product_images` and `categories.image_asset_id` inside `withTransaction()` (`L354-372`) before deleting `media_assets` and inserting into `media_deletion_queue`.
  - `media_deletion_queue` row creation is inside the same transaction as `DELETE FROM media_assets`, so if the transaction fails, neither row is committed and Cloudinary `destroy` is never called (`L427`).
  - `product_images.asset_id` has `ON DELETE RESTRICT`, preventing concurrent product image attachment from being silently dropped.
- **Potential Race Condition — Medium Severity (`src/features/categories/service.ts:L235-245`, `L301-320` vs `src/features/media/service.ts:L348-375`):**
  - `createCategory()` and `updateCategory()` resolve `imageAssetId` outside a transaction, and `categories.image_asset_id` uses `ON DELETE SET NULL`.
  - `requestMediaAssetDeletion()` performs non-locking `SELECT`s inside `withTransaction()`. If `updateCategory()` commits `image_asset_id = existing.id` *after* `requestMediaAssetDeletion()`'s snapshot began (or between the check and `DELETE FROM media_assets`), TiDB/MySQL's `ON DELETE SET NULL` FK would allow `DELETE FROM media_assets` to succeed and silently set `categories.image_asset_id = NULL` instead of returning `409 Conflict`.
  - **Recommended Minimal Correction (no schema migration required):**
    - Wrap `createCategory` / `updateCategory` in `withTransaction` when `imageAssetId` is provided, and lock the `media_assets` row (`FOR UPDATE` or equivalent) in both `resolveMediaAssetNumericId()` and `requestMediaAssetDeletion()` so category assignment and asset deletion serialize on the `media_assets` row.

### 2.3 Cloudinary Upload Signature and Registration Binding
**Inspected:** `src/lib/cloudinary.ts`, `src/features/media/upload-client.ts`, `src/app/api/admin/media/sign/route.ts`, `src/app/api/admin/media/route.ts`, `src/lib/validation/schemas.ts`.

- **Confirmed Safe:**
  - `createSignedUploadParams()` (`src/lib/cloudinary.ts:L66-92`) uses `cloudinary.utils.api_sign_request()` with `folder: "fazcco/media"`, `allowed_formats: "jpg,jpeg,png,webp,avif"`, `overwrite: false`, `unique_filename: true`, and `timestamp`. `CLOUDINARY_API_SECRET` is never returned or bundled to clients (`import "server-only"`).
  - `verifyCloudinaryUploadResponse()` (`src/lib/cloudinary.ts:L98-169`) verifies `cloudinary.utils.verify_api_response_signature(providerPublicId, version, signature)` and validates folder prefix (`fazcco/media/`), no `..` or whitespace, `resourceType === "image"`, allowed formats, `0 < bytes <= 5 MB`, `0 < width/height <= 20000`, and `https://res.cloudinary.com/<cloudName>/image/upload/...`.
  - Duplicate `providerPublicId` is rejected with `409 ConflictError` (`src/features/media/service.ts:L226-228`).
  - Failed DB registration surfaces an explicit error in `upload-client.ts:L122-127` without claiming success.
- **Confirmed Minor Observation — Low Severity:**
  - `POST /api/admin/media/sign` validates `mimeType` and `bytes`, but Cloudinary's response signature only signs `{ public_id, version }` (not the original `/sign` request's `bytes` or `mimeType`). This is mitigated because `verifyCloudinaryUploadResponse()` independently enforces `format`, `bytes <= 5 MB`, `folder`, and `secureUrl` on registration.

### 2.4 Authorization and API Protection
**Inspected:** `src/app/api/admin/media/route.ts`, `src/app/api/admin/media/sign/route.ts`, `src/app/api/admin/media/[publicId]/route.ts`, `src/app/api/jobs/process-media-deletions/route.ts`.

- **Confirmed Safe:**
  - All admin media routes enforce `requireAdmin()`.
  - Read routes (`GET /api/admin/media`, `GET /api/admin/media/[publicId]`) allow `["products:write", "content:write", "categories:write", "products:read"]`; mutation routes (`/sign`, `POST /media`, `PATCH`, `DELETE`) strictly require `["products:write", "content:write"]`. No new permission names were added.
  - All mutations enforce `assertSameOrigin(req)`.
  - `POST /api/admin/media/sign` and `POST /api/admin/media` enforce `enforceRateLimit` (`30/min` per admin).
  - `POST /api/jobs/process-media-deletions` enforces `CRON_SECRET` via `timingSafeEqualStrings`.
  - All inputs are Zod-validated and errors flow through `handleApiError`.

### 2.5 File-Size and Format Enforcement
- **Browser (`src/features/media/upload-client.ts:L20-34`):** Enforces `image/jpeg`, `image/png`, `image/webp`, `image/avif` and `<= 5 MB` (`5,242,880` bytes).
- **Server pre-sign (`src/lib/validation/schemas.ts:L380-389`):** Enforces `mimeType` and `bytes <= 5 MB` before generating a signature.
- **Cloudinary upload-time:** `allowed_formats` (`jpg,jpeg,png,webp,avif`) is signed and enforced by Cloudinary at upload time. However, **5 MB `max_bytes` is NOT enforced by Cloudinary's signed `/image/upload` parameters**; a crafted client bypassing the browser UI could upload a file `> 5 MB` to Cloudinary before registration rejects it.
- **Server registration (`src/lib/cloudinary.ts:L132-134`):** Enforces `bytes <= 5 MB` and allowed formats before persisting to `media_assets`.
- **Required Cloudinary Dashboard Configuration:** To prevent oversized files (`> 5 MB`) from consuming Cloudinary storage/bandwidth before registration rejects them, configure a **5 MB max image file size limit** in the Cloudinary Dashboard (Account Upload Settings or a signed Upload Preset).

### 2.6 Client-Provided Images
- Verified `public/client-given-Images/` (read-only): all 9 `.JPG.jpeg` files (`IMG_3104`–`IMG_3112`, `73,457` B to `181,401` B) remain untouched, unmoved, and un-uploaded.
- `IMG_3112.JPG.jpeg` (`95,933` B) remains confirmed as a duplicate of `IMG_3108.JPG.jpeg` (`95,933` B).
- Existing `public/images/*.webp` editorial references remain intact.
- The Media Library supports `image/jpeg` up to `5 MB` and preserves dimensions/metadata without destructive recompression.

---

## 3. Summary & Browser Verification Readiness

| Severity | Issue | Location | Blocks Browser Verification? |
|---|---|---|---|
| **Medium** | No processing lease / recovery for stale `processing` rows in `media_deletion_queue` | `src/features/media/service.ts:L429-507` | No (fix recommended before production cron) |
| **Medium** | Non-locking `categories.image_asset_id` check vs `ON DELETE SET NULL` race | `src/features/media/service.ts:L348-375`, `src/features/categories/service.ts:L235-320` | No (fix recommended before production) |
| **Low** | Pre-sign `bytes` not enforced by Cloudinary `/image/upload` without Upload Preset | `src/lib/cloudinary.ts:L71-77` | No (document + configure in Cloudinary Dashboard) |

**Verdict:** **Safe to proceed to browser verification** (with the two Medium reliability/concurrency improvements recommended before production deployment, and the 5 MB Upload Preset/account limit recommended in Cloudinary Dashboard).
