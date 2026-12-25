# FAZCCO — Phase 3.3D: Final Deletion Queue Retry Semantics Audit

**Date:** 2026-12-25  
**Scope:** Strictly read-only code review of deletion queue attempt counting, crash recovery, and terminal-state handling.  
**Files Inspected:**
- `src/features/media/service.ts`
- `src/lib/db/schema/media.ts`
- `src/lib/cloudinary.ts`
- `src/features/media/service.test.ts`

---

## 1. Attempt-Counting Behavior & Crash Scenario Trace

In the current implementation:
- `claimQueueItem()` (`src/features/media/service.ts:L341-359`) sets `status = "processing"` and `nextAttemptAt = now + PROCESSING_LEASE_MS` (5 minutes), **without incrementing `attempts`**.
- `attempts` is **only** incremented inside the `catch` block of `processClaimedQueueItem()` (`src/features/media/service.ts:L319-338`) via `const nextAttempts = item.attempts + 1`.
- `processMediaDeletionQueue()` (`src/features/media/service.ts:L475-486`) only selects rows where `lt(mediaDeletionQueue.attempts, MAX_DELETION_ATTEMPTS)` (`attempts < 5`).

### Scenario-by-Scenario Trace

| # | Scenario | Current Outcome |
|---|---|---|
| 1 | **Worker crashes immediately after claiming** | `status = 'processing'`, `attempts` stays `0`, `next_attempt_at = now + 5m`. After 5 minutes, the item is reclaimed with `attempts = 0`. |
| 2 | **Worker crashes before calling Cloudinary** | Same as #1: `attempts` is not incremented; reclaimed after 5 minutes with `attempts` unchanged. |
| 3 | **Cloudinary succeeds, DB update (`L303-306`) fails** | Execution enters `catch` (`L319`) and attempts `UPDATE ... SET status = ..., attempts = nextAttempts` (`L324-334`). If DB is still down, that update also fails, leaving `status = 'processing'` and `attempts` unchanged. After 5 minutes, the item is reclaimed; `destroyCloudinaryAsset()` (`src/lib/cloudinary.ts:L175-198`) treats `"not found"` as idempotent success and reconciles `status = 'deleted'`. |
| 4 | **Cloudinary fails normally** | `catch` (`L319-338`) increments `attempts` by 1, sets `status = 'pending'` (or `'failed'` if `nextAttempts >= 5`), stores `lastError`, and sets exponential backoff `nextAttemptAt`. |
| 5 | **Worker crashes repeatedly after each lease renewal** | **Defect — Unlimited Reclaim Loop:** Because `claimQueueItem()` does not increment `attempts`, a poison-pill item that crashes the worker before reaching `catch` is reclaimed every 5 minutes indefinitely with `attempts` remaining `< 5`. |
| 6 | **Maximum attempt count (`5`) is reached** | On normal Cloudinary failure at `item.attempts === 4`, `nextAttempts = 5 >= MAX_DELETION_ATTEMPTS`, so `processClaimedQueueItem()` sets `status = 'failed'` and `attempts = 5` (`L324-334`). |

---

## 2. Terminal-State Handling

- **Normal exhaustion:** Handled cleanly (`status = 'failed'`, `attempts = 5`, `lastError` preserved). Operators can inspect `media_deletion_queue` and manually reconcile or reset `status = 'pending', attempts = 0` if needed.
- **Exhausted `processing` edge case:**
  - Currently, because `attempts` is not incremented on claim, an item cannot enter `processing` with `attempts >= 5` unless modified externally.
  - **However**, if `claimQueueItem()` is updated to increment `attempts` at claim time (recommended below), then on the 5th attempt (`attempts` becomes `5`), a worker crash *before* `processClaimedQueueItem()` completes would leave the row in `status = 'processing'` with `attempts = 5`.
  - Because `processMediaDeletionQueue()` (`L479-484`) filters `lt(mediaDeletionQueue.attempts, MAX_DELETION_ATTEMPTS)`, that row would be skipped forever and remain stuck in `processing` unless expired `processing` rows with `attempts >= MAX_DELETION_ATTEMPTS` are explicitly transitioned to `failed`.

---

## 3. Verdict & Recommended Minimal Correction

**Correction Required:** **Yes** — to bound repeated worker crashes without double-counting normal Cloudinary failures, and to ensure exhausted `processing` rows always transition to `failed`.

### Recommended Correction (No Schema Migration Required)

1. **Increment `attempts` atomically at claim time in `claimQueueItem()` (`src/features/media/service.ts:L341-359`):**
   - Update `claimQueueItem()` to set:
     - `status: "processing"`
     - `attempts: sql\`\${mediaDeletionQueue.attempts} + 1\``
     - `nextAttemptAt: leaseExpiresAt`
   - Pass `attempts: item.attempts + 1` into `processClaimedQueueItem()`.
2. **Avoid double-counting in `processClaimedQueueItem()` (`src/features/media/service.ts:L319-338`):**
   - In the `catch` block, `item.attempts` already reflects the claimed attempt. Use:
     - `const isExhausted = item.attempts >= MAX_DELETION_ATTEMPTS;`
     - Set `status: isExhausted ? "failed" : "pending"`, `lastError: safeError`, and `nextAttemptAt: computeNextRetryAt(item.attempts)` (without incrementing `attempts` again).
3. **Transition expired exhausted `processing` rows to `failed` in `processMediaDeletionQueue()` (`src/features/media/service.ts:L469`):**
   - At the start of `processMediaDeletionQueue()`, run:
     ```ts
     await db
       .update(mediaDeletionQueue)
       .set({
         status: "failed",
         lastError: "Processing lease expired after maximum attempts.",
       })
       .where(
         and(
           eq(mediaDeletionQueue.status, "processing"),
           gte(mediaDeletionQueue.attempts, MAX_DELETION_ATTEMPTS),
           lte(mediaDeletionQueue.nextAttemptAt, now),
         ),
       );
     ```
   - This guarantees that if the 5th attempt crashes mid-flight and its 5-minute lease expires, the next worker run cleanly marks it `failed` instead of leaving it stuck in `processing`.

### Why This Meets Every Requirement
- **Bounds repeated worker crashes:** Every claim consumes 1 attempt (`max 5`), so crashes cannot loop infinitely.
- **Bounds normal provider failures without double-counting:** `attempts` is incremented once on claim, not again in `catch`.
- **Preserves idempotency:** Reclaimed items still call `destroyCloudinaryAsset()`, which treats `"not found"` as success and reconciles `status = 'deleted'`.
- **Never leaves exhausted rows stuck in `processing`:** Expired `processing` rows with `attempts >= 5` are transitioned to `failed`.
- **Zero schema changes:** Uses only existing `status`, `attempts`, `last_error`, and `next_attempt_at` columns in `src/lib/db/schema/media.ts`.
