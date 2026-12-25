# FAZCCO — Phase 3.3D: Partial Cloudinary Success Final Audit

**Date:** 2026-12-25  
**Scope:** Strictly read-only audit of partial Cloudinary deletion success (remote delete succeeds, subsequent DB update fails or worker crashes), with focus on attempt 5.  
**Files Inspected:**
- `src/features/media/service.ts` (`L299-360`, `L455-545`)
- `src/lib/cloudinary.ts` (`L175-198`)
- `src/features/media/service.test.ts`
- `src/lib/db/schema/media.ts` (`L25-44`)

---

## 1. Exact Code Paths Observed

- `requestMediaAssetDeletion()` (`src/features/media/service.ts:L455-479`): Calls `claimQueueItem(queuedItem.id, db)` (sets `status = 'processing'`, `attempts = 1`, `next_attempt_at = now + 5m`), then calls `processClaimedQueueItem(..., attempts: 1)`.
- `processMediaDeletionQueue()` (`src/features/media/service.ts:L481-547`):
  1. `L489-502`: Transitions any `processing` row with `attempts >= 5` and `next_attempt_at <= now` to `status = 'failed'`.
  2. `L504-516`: Selects candidates with `status IN ('pending', 'processing')`, `attempts < 5`, `next_attempt_at <= now`.
  3. `L526-539`: Calls `claimQueueItem(item.id, db, now)` (`attempts = attempts + 1`, `status = 'processing'`, `next_attempt_at = now + 5m`), then calls `processClaimedQueueItem(..., attempts: item.attempts + 1)`.
- `processClaimedQueueItem()` (`src/features/media/service.ts:L304-338`):
  - Single `try` block wraps **both** `await destroyCloudinaryAsset(...)` (`L309`) **and** `await db.update(mediaDeletionQueue).set({ status: "deleted", lastError: null })` (`L310-313`).
  - Single `catch` block (`L322-337`) sets `status = item.attempts >= 5 ? "failed" : "pending"`, `lastError`, and `nextAttemptAt = now + min(60, 2^attempts)m`.

---

## 2. Scenario-by-Scenario Outcome Table

| # | Scenario | Cloudinary Deleted? | Resulting Queue `status` | Resulting `attempts` | `next_attempt_at` | Re-selected by Worker? | Auto-Reconcilable? |
|---|---|---|---|---|---|---|---|
| 1 | Cloudinary succeeds + DB `deleted` update succeeds | **Yes** | `deleted` | `1`–`5` | Lease timestamp (no longer queried) | No | Already reconciled |
| 2 | Cloudinary succeeds + DB `deleted` update fails (attempt 1); `catch` DB update succeeds | **Yes** | `pending` | `1` | `now + 2m` | **Yes** (after 2m) | **Yes** (`destroy` gets `"not found"` → `deleted`) |
| 3 | Cloudinary succeeds + DB `deleted` update fails (attempt 4); `catch` DB update succeeds | **Yes** | `pending` | `4` | `now + 16m` | **Yes** (after 16m) | **Yes** (`destroy` gets `"not found"` → `deleted`) |
| 4 | Cloudinary succeeds + DB `deleted` update fails (attempt 5); `catch` DB update succeeds | **Yes** | **`failed`** | `5` | `now + 32m` | **No** (`status = 'failed'`) | **No** (requires manual operator action) |
| 5 | Cloudinary succeeds + worker crashes before DB update (attempt 5) | **Yes** | `processing` → **`failed`** after 5m lease | `5` | `now + 5m` (lease) | Terminalized by `L489-502`, not re-claimed | **No** (requires manual operator action) |
| 6 | Cloudinary returns `"not found"` on subsequent retry (attempts 2–5) | **Yes** (already absent) | `deleted` | `2`–`5` | Lease timestamp | No | **Yes** (reconciled) |
| 7 | DB remains unavailable during `catch` update (any attempt) | **Yes** | `processing` | `1`–`5` | `now + 5m` (lease) | If `attempts < 5`: Yes after 5m. If `attempts == 5`: marked `failed` after 5m. | Yes if `attempts < 5`; No if `attempts == 5` |
| 8 | Normal Cloudinary failure on attempt 5 | **No** | `failed` | `5` | `now + 32m` | No | No (manual retry needed) |

---

## 3. Answers to Critical Questions

1. **Does the `catch` block distinguish Cloudinary destruction errors from database persistence errors?**
   - **No.** `destroyCloudinaryAsset()` (`L309`) and `db.update(... status: "deleted")` (`L310-313`) share the same `try/catch` block (`L308-337`).
2. **Can a database persistence error after successful Cloudinary deletion cause immediate transition to `failed`?**
   - **Yes, on attempt 5.** If `db.update(... status: "deleted")` fails transiently (e.g. deadlock/timeout) on attempt 5 and the `catch` block's `db.update` succeeds, `catch` sees `item.attempts >= 5` and immediately sets `status = "failed"` (`L327-333`), even though Cloudinary already deleted the asset.
3. **If an item becomes `failed`, can the existing worker process it again?**
   - **No.** `processMediaDeletionQueue()` (`L504-516`) only selects `status IN ('pending', 'processing')` with `attempts < 5`.
4. **Does the current code preserve a safe recovery path without a new database column?**
   - **For attempts 1–4, yes** (subsequent retries receive `"not found"` and reconcile to `deleted`). **For attempt 5, no**—a transient DB error on `status = 'deleted'` immediately marks it `failed` instead of retrying the DB reconciliation.
5. **Are `PHASE_3_3D_FINAL_QUEUE_RETRY_FIX_REPORT.md` claims accurate?**
   - **One nuance to clarify:** Section 4 of that report states *"If the DB `UPDATE` to `status = 'deleted'` fails after Cloudinary succeeds, the error propagates without falsely reporting `deleted`."* In reality, the error only propagates if the **second** `db.update` inside `catch` also fails; if the first `db.update` fails transiently and the `catch` `db.update` succeeds, `processClaimedQueueItem()` catches the error and returns `"rescheduled"` (attempts 1–4) or `"failed"` (attempt 5).

---

## 4. Recommended Smallest Safe Correction (Do Not Implement Yet)

Without adding any database column or migration:
1. **Separate `try/catch` blocks in `processClaimedQueueItem()` (`src/features/media/service.ts:L304-338`):**
   - Wrap **only** `await destroyCloudinaryAsset(...)` in the Cloudinary `try/catch` that reschedules (`pending` / `failed`) on provider error.
   - Once `destroyCloudinaryAsset()` succeeds, execute `db.update(mediaDeletionQueue).set({ status: "deleted", lastError: null })` with a small bounded in-process retry (e.g. 2–3 attempts with short delay) for transient DB errors. If it still fails, let the error propagate (keeping `status = 'processing'` rather than immediately overwriting with `failed` on attempt 5).
2. **Additional tests to add alongside the correction:**
   - Attempt 5: Cloudinary succeeds, `db.update` to `deleted` fails once transiently and succeeds on retry → `status = 'deleted'`, never `failed`.
   - Attempt 5: Cloudinary succeeds, `db.update` to `deleted` fails persistently → propagates error without calling `catch` reschedule/fail.
