# FAZCCO — Phase 3.3D: Partial Cloudinary Success Fix Report

**Date:** 2026-12-25  
**Status:** Implemented and verified with mocked automated tests, `pnpm typecheck`, `pnpm lint`, and `pnpm build`.

---

## 1. Files Changed

- `src/features/media/service.ts` — Separated `destroyCloudinaryAsset()` and `markQueueItemDeleted()` into distinct error-handling domains in `processClaimedQueueItem()`.
- `src/features/media/service.test.ts` — Added focused tests verifying transient DB persistence retry (without duplicate Cloudinary destroy), persistent DB failure propagation on attempt 5 (without entering Cloudinary's `catch`), and intact lease/attempts.

---

## 2. Separation of Cloudinary and Database Error Handling

- **Cloudinary Domain (`src/features/media/service.ts:L326-341`):**
  - `await destroyCloudinaryAsset(item.providerPublicId, item.resourceType)` is wrapped in its own `try/catch`.
  - Genuine Cloudinary errors reschedule (`pending` with exponential backoff, or `failed` when `item.attempts >= MAX_DELETION_ATTEMPTS`) without incrementing `attempts` a second time.
- **Database Persistence Domain (`markQueueItemDeleted`, `src/features/media/service.ts:L302-320`, called at `L346`):**
  - Runs *outside* the Cloudinary `catch` block only after `destroyCloudinaryAsset()` confirms deletion or idempotent `"not found"`.
  - Uses a bounded in-process retry (`DB_PERSIST_MAX_ATTEMPTS = 3`, delays `25ms` and `50ms`, matching `runWithTransaction` in `src/lib/db/tx.ts`) to absorb transient DB glitches without re-invoking `destroyCloudinaryAsset()`.

---

## 3. Behavior When Persistence Continues to Fail & Attempt 5 Behavior

- **Persistent DB failure (`attempts` 1–4):** All 3 `markQueueItemDeleted()` attempts fail and the DB error propagates. `status` remains `'processing'`, `next_attempt_at` (5-minute lease) and `attempts` remain intact, and the item is not falsely marked `deleted`, `pending`, or `failed`. Once the lease expires, a later worker reclaims it and reconciles via idempotent `"not found"` → `"deleted"`.
- **Transient DB failure on attempt 5:** If the first DB update fails transiently and a retry within `markQueueItemDeleted()` succeeds, the item is marked `status = 'deleted'` immediately—never falsely marked `failed`.
- **Persistent DB failure on attempt 5:** All 3 `markQueueItemDeleted()` attempts fail and the DB error propagates, leaving `status = 'processing'` and `attempts = 5` until the 5-minute lease expires, at which point `processMediaDeletionQueue()` terminalizes it to `status = 'failed'` (requiring manual operator reconciliation since the remote asset may already be deleted).

---

## 4. Verification Results

- **Focused media service tests (`pnpm exec vitest run src/features/media/service.test.ts`):** **10 passed (10)**
- **Full unit test suite (`pnpm test`):** **35 test files passed, 136 tests passed** (mocked Cloudinary SDK & DB)
- **Typecheck (`pnpm typecheck`):** **Pass (0 errors)**
- **Lint (`pnpm lint`):** **Pass (0 errors, 0 warnings)**
- **Build (`pnpm build`):** **Pass (58 static pages + all dynamic/API routes)**

---

## 5. Safety Confirmation

- No database schema changes or migrations were created or applied.
- No live Cloudinary uploads or deletions were performed.
- No TiDB records or client-provided images were modified.
- No unrelated refactoring, manual retry endpoints, or Git commits/pushes were made.
