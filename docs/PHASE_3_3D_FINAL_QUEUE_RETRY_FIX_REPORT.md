# FAZCCO — Phase 3.3D: Final Deletion Queue Retry Fix Report

**Date:** 2026-12-25  
**Status:** Implemented and verified with mocked automated tests, `pnpm typecheck`, `pnpm lint`, and `pnpm build`.

---

## 1. Files Changed

- `src/features/media/service.ts` — Updated `claimQueueItem()`, `processClaimedQueueItem()`, `requestMediaAssetDeletion()`, and `processMediaDeletionQueue()` to implement claim-time attempt counting and terminalization of expired exhausted `processing` jobs.
- `src/features/media/service.test.ts` — Updated and added unit tests covering claim-time attempt counting, lease expiry, exhausted terminalization, idempotent `"not found"` reconciliation, concurrent claim protection, and DB error propagation.

---

## 2. Exact Retry & Claim Semantics

- **Claim-time attempt increment (`claimQueueItem`, `src/features/media/service.ts:L336-355`):**
  - Atomically executes `UPDATE media_deletion_queue SET status = 'processing', attempts = attempts + 1, next_attempt_at = now + 5m WHERE id = ? AND status IN ('pending', 'processing') AND attempts < 5 AND next_attempt_at <= now`.
  - Checks `getAffectedRows(claimRes) === 1` so concurrent workers cannot claim the same active job, and failed conditional claims do not increment `attempts`.
- **Single-count failure handling (`processClaimedQueueItem`, `src/features/media/service.ts:L299-334`):**
  - Receives the already-incremented `attempts` (`1` for opportunistic immediate claim in `requestMediaAssetDeletion()`, or `item.attempts + 1` in `processMediaDeletionQueue()`).
  - On Cloudinary failure, does **not** increment `attempts` again; evaluates `isExhausted = item.attempts >= MAX_DELETION_ATTEMPTS` (`5`), sets `status = isExhausted ? "failed" : "pending"`, records sanitized `lastError` (truncated to 500 chars), and sets `nextAttemptAt = computeNextRetryAt(item.attempts)` (`min(60, 2^attempts)` minutes).

---

## 3. Terminalization of Expired Exhausted Jobs

- At the start of `processMediaDeletionQueue()` (`src/features/media/service.ts:L472-485`), any `processing` row whose 5-minute lease has expired (`next_attempt_at <= now`) and whose `attempts >= MAX_DELETION_ATTEMPTS` (`5`) is atomically transitioned to `status = 'failed'` with `lastError = "Processing lease expired after maximum deletion attempts."`.
- Its count is included in `summary.failed`. No exhausted record can remain stuck in `processing`.

---

## 4. Partial Cloudinary Success Handling

- If `destroyCloudinaryAsset()` succeeds (or returns `"not found"`) and the worker crashes before updating `media_deletion_queue`, the row remains in `status = 'processing'` until its 5-minute lease expires.
- On reclaim (provided `attempts < 5`), `destroyCloudinaryAsset()` treats `"not found"` as idempotent success and marks `status = 'deleted'`.
- If the DB `UPDATE` to `status = 'deleted'` fails after Cloudinary succeeds, the error propagates without falsely reporting `deleted`.
- If all 5 claims are exhausted before DB reconciliation succeeds, the row transitions to `status = 'failed'` after its final lease expires, preserving `provider_public_id` and `last_error` without deleting unrelated `media_assets` rows.

---

## 5. Manual Reconciliation / Requeue Limitation

- **Current limitation:** There is no dedicated admin UI or API endpoint to requeue `failed` rows in `media_deletion_queue` (only `POST /api/jobs/process-media-deletions` for `pending` and expired `processing` rows).
- **Smallest safe follow-up (if needed later):** Add a `POST /api/admin/media/deletion-queue/[id]/retry` endpoint (guarded by `products:write` / `content:write` + `assertSameOrigin` + `recordAdminAuditLog`) that resets `status = 'pending', attempts = 0, next_attempt_at = now` for a `failed` queue item.

---

## 6. Verification Results

- **Focused media service tests (`pnpm exec vitest run src/features/media/service.test.ts`):** **10 passed (10)**
- **Full unit test suite (`pnpm test`):** **35 test files passed, 136 tests passed** (mocked Cloudinary SDK & DB)
- **Typecheck (`pnpm typecheck`):** **Pass (0 errors)**
- **Lint (`pnpm lint`):** **Pass (0 errors, 0 warnings)**
- **Build (`pnpm build`):** **Pass (58 static pages + all dynamic/API routes)**

---

## 7. Safety Confirmation

- No database schema changes or migrations were created or applied.
- No live Cloudinary uploads or deletions were performed.
- No TiDB records or client-provided images were modified.
- No unrelated source files were changed, and no Git commits or pushes were made.
