# FAZCCO — Post-Audit Fix 6: Bounded Expired Rate-Limit Record Cleanup Report

## 1. Summary

Implemented bounded, index-backed cleanup of expired `rate_limits` records and integrated it into the existing daily `/api/jobs/release-reservations` maintenance cron job without adding a new Vercel cron schedule, database migration, or paid dependency.

---

## 2. Schema & Index Inspection

- Table: `rate_limits` in `src/lib/db/schema/operations.ts`
- Primary key: `bucket_key` (`varchar(128)`)
- Existing secondary index: `idx_rate_limits_expires` on `window_expires_at` (`utcDatetime("window_expires_at")`)
- Because `idx_rate_limits_expires` already exists on `window_expires_at`, no database migration was required.

---

## 3. Bounded Cleanup Strategy (`src/lib/auth/rate-limit.ts`)

Added `cleanupExpiredRateLimits(opts)` using the exact window-expiry semantics already used by `checkRateLimit()`:

- **Condition:** `lte(rateLimits.windowExpiresAt, now)` (`window_expires_at <= now`), matching `IF(window_expires_at <= ${now}, 1, count + 1)` in `checkRateLimit()`. Active rows (`window_expires_at > now`) are never eligible for deletion.
- **Bounded Batching:** Uses `.limit(batchSize)` on the MySQL/TiDB `DELETE` statement (`DEFAULT_RATE_LIMIT_CLEANUP_BATCH_SIZE = 500`, clamped to `[1, 2000]`).
- **Backlog Draining:** Returns `{ deletedCount, hasMore }` (`hasMore: deletedCount >= batchSize`) so repeated cron or manual `POST` executions safely drain any larger backlog without unbounded table locks or serverless timeouts.

---

## 4. Cron Integration & Reliability (`src/app/api/jobs/release-reservations/route.ts`)

- Integrated `cleanupExpiredRateLimits()` into the existing daily `/api/jobs/release-reservations` job (`0 2 * * *` in `vercel.json`).
- **No new cron schedule** was added, and `/api/jobs/reconcile-payments`, `/api/jobs/process-notifications`, and `/api/jobs/process-media-deletions` remain unchanged.
- `releaseExpiredReservations()` runs first under `assertCronAuthorized(req)` and `runCronJobExclusive("release-reservations", ...)`.
- `cleanupExpiredRateLimits()` is wrapped in its own `try/catch`: if cleanup fails, the route logs a safe operational warning (`[cron:release-reservations] Expired rate-limit cleanup failed` with `{ errorName }` only—never raw bucket keys, customer identifiers, or internal connection strings) and still returns `200 OK` with the reservation release summary (`rateLimitsDeleted: 0`).

---

## 5. Files Changed

- `src/lib/auth/rate-limit.ts` — Added `cleanupExpiredRateLimits`, `DEFAULT_RATE_LIMIT_CLEANUP_BATCH_SIZE` (`500`), and `MAX_RATE_LIMIT_CLEANUP_BATCH_SIZE` (`2000`).
- `src/app/api/jobs/release-reservations/route.ts` — Invokes `cleanupExpiredRateLimits()` after `releaseExpiredReservations()` inside an isolated `try/catch`.
- `src/lib/auth/rate-limit.test.ts` — Added unit tests covering expired-only deletion, active-row preservation, batch-limit enforcement, multi-run draining, batch-size clamping, and existing `checkRateLimit`/`enforceRateLimit` behavior.
- `src/app/api/jobs/cron-routes.test.ts` — Updated `release-reservations` expectations to include `rateLimitsDeleted` and added a test verifying cleanup failure does not interrupt the parent cron job or leak sensitive error details.

---

## 6. Verification Results

Executed after the final edit:

- `pnpm typecheck` (`tsc --noEmit`): **Passed** (0 errors)
- `pnpm lint` (`eslint .`): **Passed** (0 errors)
- `pnpm test` (`vitest run --exclude src/tests/integration/**`): **Passed** — 81 test files passed (81), 400 tests passed (400)
- `pnpm build` (`next build`): **Passed** (59/59 static pages generated, exit code 0)

---

## 7. Remaining Limitations

- Each daily cron run deletes up to `500` expired rows; if a sustained traffic spike creates more than `500` expired buckets in a single day, the excess is drained across subsequent daily runs (or manual `POST /api/jobs/release-reservations` triggers).
- Unit tests exercise `cleanupExpiredRateLimits()` against an in-memory fake DB adapter; live TiDB query execution relies on Drizzle's `DELETE ... WHERE window_expires_at <= ? LIMIT ?` support.
