# FAZCCO — Phase 3.3D: Reliability Fixes and Product Picker Form Correction — Report

**Date:** 2026-12-25  
**Status:** Implemented and verified with mocked automated tests, `pnpm typecheck`, `pnpm lint`, and `pnpm build`.  
**Note:** Chrome browser verification was NOT re-run after these fixes (per stop-point instructions); the earlier browser verification report applies to the pre-fix implementation.

---

## 1. Summary of All Three Fixes

1. **Fix A — Media Deletion Queue Crash Recovery (`src/features/media/service.ts`):**
   - Added a 5-minute processing lease (`PROCESSING_LEASE_MS = 5 * 60_000`) using the existing `next_attempt_at` column.
   - `claimQueueItem()` atomically sets `status = 'processing'` and `next_attempt_at = now + 5 min`, preventing concurrent workers from claiming active leases while allowing `processMediaDeletionQueue()` to reclaim expired `processing` leases (`next_attempt_at <= now` and `attempts < MAX_DELETION_ATTEMPTS`).
2. **Fix B — Category Image Reference Concurrency (`src/features/media/service.ts`, `src/features/categories/service.ts`):**
   - `requestMediaAssetDeletion()` now locks the target `media_assets` row with `SELECT ... FOR UPDATE` inside `withTransaction()` before checking `product_images` and `categories.image_asset_id`.
   - `createCategory()` and `updateCategory()` now execute inside `withTransaction()` and lock the referenced `media_assets` row with `SELECT ... FOR UPDATE` in `resolveMediaAssetNumericId()`.
3. **Fix C — Nested HTML Form in Product Media Picker (`src/features/media/components/media-picker-modal.tsx`):**
   - Replaced the internal `<form onSubmit={handleSearch}>` inside `MediaPickerModal` with a `<div>` using `onKeyDown` (`Enter` triggers `loadMedia(q, 1)` with `preventDefault()` + `stopPropagation()`) and `type="button"` on the `Search` button, eliminating the invalid nested `<form>` inside `AdminProductForm`.

---

## 2. Exact Files Modified

- `src/features/media/service.ts` — Added `PROCESSING_LEASE_MS`, `claimQueueItem()`, expired-lease recovery in `processMediaDeletionQueue()`, and `.for("update")` locking in `requestMediaAssetDeletion()`.
- `src/features/categories/service.ts` — Added `.for("update")` locking in `resolveMediaAssetNumericId()` and wrapped `createCategory()` and `updateCategory()` in `withTransaction()`.
- `src/features/media/components/media-picker-modal.tsx` — Replaced `<form>` with `<div>` + `onKeyDown` and `type="button"` on `Search`.
- `src/features/media/service.test.ts` — Added lease-claim, expired-lease recovery, and `FOR UPDATE` deletion-lock tests.
- `src/features/categories/service.test.ts` — Updated transaction mocks and added `FOR UPDATE` category image creation, clearing, and missing-asset rejection tests.
- `src/features/media/components/media-library-manager.test.ts` — Added nested-`<form>` absence assertions for `AdminProductForm` + `MediaPickerModal`.

---

## 3. Deletion Lease and Recovery Behavior

- **Constants (`src/features/media/service.ts:L10-11`):** `MAX_DELETION_ATTEMPTS = 5`, `PROCESSING_LEASE_MS = 5 * 60_000`.
- **Atomic Claim (`claimQueueItem`, `src/features/media/service.ts:L341-359`):**
  - Sets `status = 'processing'` and `nextAttemptAt = now + 5 min` where `id = ?`, `status IN ('pending', 'processing')`, `attempts < 5`, and `next_attempt_at <= now`.
  - Checks `getAffectedRows(claimRes) === 1` so concurrent workers cannot claim the same row, and active leases (`next_attempt_at > now`) are never reclaimed.
- **Worker Recovery (`processMediaDeletionQueue`, `src/features/media/service.ts:L469-515`):**
  - Queries `(status = 'pending' OR status = 'processing') AND attempts < 5 AND next_attempt_at <= now`.
  - Reclaims any crashed/abandoned `processing` row once its 5-minute lease expires.

---

## 4. Retry and Idempotency Behavior

- **Cloudinary Idempotency (`src/lib/cloudinary.ts:L175-198`):** `destroyCloudinaryAsset()` treats `{ result: "ok" }` and `{ result: "not found" }` as success. If a worker destroys the Cloudinary asset and crashes before updating the DB, the reclaimed retry observes `"not found"` and reconciles `status = 'deleted'` (`src/features/media/service.ts:L301-306`).
- **Backoff & Max Retries (`src/features/media/service.ts:L294-339`):** Failed Cloudinary calls increment `attempts`, schedule `nextAttemptAt = now + min(60, 2^attempts)` minutes, and mark `status = 'failed'` once `attempts >= 5`.

---

## 5. Transaction and Lock-Ordering Strategy

- **Consistent Lock Order (`media_assets` first):**
  1. Both `requestMediaAssetDeletion()` (`src/features/media/service.ts:L368-375`) and `resolveMediaAssetNumericId()` (`src/features/categories/service.ts:L55-61`) acquire `SELECT ... FROM media_assets ... LIMIT 1 FOR UPDATE` inside `withTransaction()`.
  2. `requestMediaAssetDeletion()` then checks `product_images` and `categories.image_asset_id` before deleting `media_assets` and inserting `media_deletion_queue`.
  3. `createCategory()` (`src/features/categories/service.ts:L238-269`) and `updateCategory()` (`src/features/categories/service.ts:L299-350`) perform the category `INSERT`/`UPDATE` and `recordAdminAuditLog()` inside the same transaction.
- **Outcome:** Serializes category image assignment and media deletion on the `media_assets` row, preventing `ON DELETE SET NULL` from silently clearing a concurrently assigned category image.

---

## 6. Concurrency & Unit Test Results

- `pnpm test` (`vitest run --exclude src/tests/integration/**`): **35 test files passed, 135 tests passed** (mocked Cloudinary SDK & DB):
  - `src/features/media/service.test.ts`: 9 tests passed (including 5-minute lease claim, expired `processing` lease recovery with `"not found"` idempotency, and `FOR UPDATE` locking).
  - `src/features/categories/service.test.ts`: 8 tests passed (including `FOR UPDATE` on category create/update, clearing `imageAssetId`, and rejecting missing assets).
  - `src/features/media/components/media-library-manager.test.ts`: 6 tests passed (including verifying zero nested `<form>` elements in `AdminProductForm` + `MediaPickerModal`).

---

## 7. Nested Form Correction

- `src/features/media/components/media-picker-modal.tsx:L95-118`: Replaced `<form onSubmit={handleSearch}>` with `<div onKeyDown={...}>` (`Enter` calls `e.preventDefault()`, `e.stopPropagation()`, and `void loadMedia(q, 1)`) and `<Button type="button" onClick={() => void loadMedia(q, 1)}>`.
- Preserves search, `Enter`-key submission, selection, cancellation, focus restoration, and `AdminProductForm` submission.

---

## 8. Typecheck, Lint, and Build Results

- `pnpm typecheck` (`tsc --noEmit`): **Pass (0 errors)**
- `pnpm lint` (`eslint .`): **Pass (0 errors, 0 warnings)**
- `pnpm build` (`next build`): **Pass (58 static pages + all dynamic/API routes)**

---

## 9. Safety & Scope Confirmations

- **Database migration:** None created or applied.
- **Live Cloudinary operations:** None performed.
- **Production/TiDB data & client images:** Untouched.
- **Unresolved limitations:** `pnpm test:integration` was intentionally not run against the shared TiDB database; Chrome browser verification has not yet been re-run against the post-fix build.
