# FAZCCO — Phase 1 Reliability Implementation Report

**Date:** 2026-12-28  
**Scope:** Phase 1 critical reliability improvements (Vercel Cron compatibility & Database connection reliability)  
**Additional Infrastructure Cost:** ₹0/month  

---

## 1. Initial Findings

Based on [FREE_TIER_CAPACITY_AND_OPTIMIZATION_AUDIT.md](file:///d:/FEDONIX/fazcco/FREE_TIER_CAPACITY_AND_OPTIMIZATION_AUDIT.md) and direct inspection of the job routes and database modules:

1. **Vercel Cron Incompatibility:**
   - No `vercel.json` existed in the repository.
   - Both `/api/jobs/release-reservations` and `/api/jobs/process-media-deletions` only exported `POST`, whereas Vercel Cron invokes scheduled routes with `GET`.
   - `CRON_SECRET` Bearer verification was duplicated across both route files, and there was no in-process overlap guard for concurrent triggers on the same warm runtime.
2. **Unbounded Database Pool Queue & Error Misclassification:**
   - `src/lib/db/config.ts` left `queueLimit` unset (defaulting to `0` = unbounded queue in `mysql2`), allowing requests to pile up until timeout under connection exhaustion.
   - Serverless idle pool settings (`maxIdle: 3`, `idleTimeout: 60_000`) held idle connections longer than needed for short-lived serverless instances.
   - `src/lib/db/index.ts` omitted connection-exhaustion error codes (`ER_CON_COUNT_ERROR`, `ER_USER_LIMIT_REACHED`, `ER_TOO_MANY_USER_CONNECTIONS`, `POOL_ENQUEUELIMIT`, `POOL_CLOSED`, `EAI_AGAIN`, `EPIPE`), causing connection capacity failures to return HTTP `500` instead of `503`.

---

## 2. Files Changed

### Created
- [vercel.json](file:///d:/FEDONIX/fazcco/vercel.json) — Staggered once-daily Vercel Hobby cron schedule.
- [src/lib/jobs/cron.ts](file:///d:/FEDONIX/fazcco/src/lib/jobs/cron.ts) — Shared `assertCronAuthorized()` and `runCronJobExclusive()` helpers.
- [src/app/api/jobs/cron-routes.test.ts](file:///d:/FEDONIX/fazcco/src/app/api/jobs/cron-routes.test.ts) — Unit tests for cron auth, `GET`/`POST`, idempotency, concurrency guard, and `503` DB error mapping.
- [src/lib/db/index.test.ts](file:///d:/FEDONIX/fazcco/src/lib/db/index.test.ts) — Unit tests for `classifyDbError()` and `handleApiError()` HTTP `503` vs `500` mapping.

### Modified
- [src/app/api/jobs/release-reservations/route.ts](file:///d:/FEDONIX/fazcco/src/app/api/jobs/release-reservations/route.ts) — Added `GET` handler alongside `POST`, using shared `assertCronAuthorized` and `runCronJobExclusive`.
- [src/app/api/jobs/process-media-deletions/route.ts](file:///d:/FEDONIX/fazcco/src/app/api/jobs/process-media-deletions/route.ts) — Added `GET` handler alongside `POST`, using shared `assertCronAuthorized` and `runCronJobExclusive`.
- [src/lib/db/config.ts](file:///d:/FEDONIX/fazcco/src/lib/db/config.ts) — Added bounded `queueLimit` (`DB_QUEUE_LIMIT`) and tighter serverless idle release (`maxIdle`, `idleTimeout`).
- [src/lib/db/index.ts](file:///d:/FEDONIX/fazcco/src/lib/db/index.ts) — Expanded `classifyDbError()` for connection-limit, pool-queue, and transient network/DNS errors.
- [src/lib/db/config.test.ts](file:///d:/FEDONIX/fazcco/src/lib/db/config.test.ts) — Added assertions for `queueLimit`, `maxIdle`, `idleTimeout`, and `DB_QUEUE_LIMIT` bounds.

*(Note: No database migrations, schema changes, or dependency additions were required.)*

---

## 3. Cron Schedule & Authentication

- **Schedule (`vercel.json`):**
  - `/api/jobs/release-reservations`: `0 2 * * *` (02:00 UTC / 07:30 IST daily)
  - `/api/jobs/process-media-deletions`: `30 2 * * *` (02:30 UTC / 08:00 IST daily)
  - Both comply with Vercel Hobby's once-daily cron limit and are staggered by 30 minutes to avoid concurrent DB load.
- **HTTP Methods:** Both routes export `GET` (for Vercel Cron) and `POST` (preserving manual, Hostinger cron, and external pinger compatibility).
- **Authentication:** `assertCronAuthorized()` enforces `Authorization: Bearer <CRON_SECRET>` using constant-time `timingSafeEqualStrings()`. Missing, malformed, or mismatched tokens—or an unset `CRON_SECRET`—return HTTP `401` (`UNAUTHENTICATED`).
- **Concurrency & Idempotency:**
  - `runCronJobExclusive()` prevents overlapping in-flight executions of the same job within a warm runtime (`{ ok: true, skipped: true, reason: "already_running" }`), releasing the lock in `finally`.
  - Cross-instance idempotency remains enforced in SQL (`releaseExpiredReservations` uses conditional `WHERE status = 'active'` / `WHERE status = 'pending_payment'` updates; `processMediaDeletionQueue` uses atomic lease claiming with `affectedRows === 1`).

---

## 4. Database Pool Settings & Rationale

In [src/lib/db/config.ts](file:///d:/FEDONIX/fazcco/src/lib/db/config.ts):

| Setting | Serverless (`VERCEL` / Lambda) | Persistent Node (Hostinger) | Rationale |
|---|---|---|---|
| `connectionLimit` | `3` (or `DB_POOL_SIZE`, clamped `1–50`) | `5` (or `DB_POOL_SIZE`, clamped `1–50`) | Keeps per-instance connections small to protect TiDB Cloud Starter from connection spikes across concurrent Lambdas. |
| `queueLimit` | `10` (or `DB_QUEUE_LIMIT`, clamped `1–100`) | `20` (or `DB_QUEUE_LIMIT`, clamped `1–100`) | Replaces `mysql2`'s unbounded `0` queue so overloaded instances fail fast instead of hanging requests until function timeout. |
| `maxIdle` | `min(connectionLimit, 2)` | `min(connectionLimit, 3)` | Releases surplus idle connections sooner on serverless while keeping up to 2 warm for burst reuse. |
| `idleTimeout` | `30_000` ms | `60_000` ms | Returns idle TiDB connections faster when serverless containers cool down. |
| `connectTimeout` | `10_000` ms | `10_000` ms | Allows TLSv1.2 handshake on cold start without hanging indefinitely. |

The `globalThis` singleton in [src/lib/db/index.ts](file:///d:/FEDONIX/fazcco/src/lib/db/index.ts) (`getDb()` / `closeDb()`) is preserved so no duplicate pools are created per runtime.

---

## 5. Error-Handling Improvements

In [src/lib/db/index.ts](file:///d:/FEDONIX/fazcco/src/lib/db/index.ts), `classifyDbError()` now classifies the following as `"unavailable"`:
- **Connection & User Limits:** `ER_CON_COUNT_ERROR` (`1040`), `ER_TOO_MANY_USER_CONNECTIONS` (`1203`), `ER_USER_LIMIT_REACHED` (`1226`).
- **Pool Exhaustion / Lifecycle:** `POOL_ENQUEUELIMIT`, `POOL_CLOSED`, and `mysql2` error messages `"Queue limit reached"` / `"Pool is closed"` (including wrapped `cause` errors).
- **Transient Network / DNS:** `EAI_AGAIN`, `EPIPE`, plus existing `ECONNREFUSED`, `ETIMEDOUT`, `ENOTFOUND`, `EHOSTUNREACH`, `ECONNRESET`, `PROTOCOL_CONNECTION_LOST`, `PROTOCOL_ENQUEUE_AFTER_FATAL_ERROR`, `ER_ACCESS_DENIED_ERROR`, `ER_BAD_DB_ERROR`, and `DatabaseUnavailableError`.

Through `handleApiError()` in [src/lib/http.ts](file:///d:/FEDONIX/fazcco/src/lib/http.ts), all of these return HTTP `503` with `{ error: { code: "DATABASE_UNAVAILABLE", message: "Service is temporarily unavailable. Please try again shortly." } }`, without exposing credentials, hostnames, or internal SQL messages.

---

## 6. Test Results

- **Focused Tests (`pnpm vitest run src/features/inventory/reservation-cleanup.test.ts src/lib/db/index.test.ts src/lib/db/config.test.ts src/app/api/jobs/cron-routes.test.ts`):**
  - **4 test files passed, 24 tests passed.**
- **Full Unit Test Suite (`pnpm test`):**
  - **57 test files passed, 257 tests passed** (integration suite `src/tests/integration/**` excluded by script as configured).

---

## 7. Build, Lint & Typecheck Results

- **`pnpm typecheck` (`tsc --noEmit`):** Passed (exit code `0`).
- **`pnpm lint` (`eslint .`):** Passed (exit code `0`).
- **`pnpm build` (`next build`):** Passed (exit code `0`, 53/53 static pages generated, all API routes compiled cleanly).

---

## 8. Remaining Risks

1. **Storefront "Out of Stock" Display Lag Before Checkout:** Because lazy reservation cleanup triggers only when `computeCheckoutQuote` or `createPendingOrder` encounters insufficient stock (zero extra queries on storefront browsing), a product page could briefly show "Out of Stock" after a 20-minute reservation expires until either a checkout/quote occurs or the daily 02:00 UTC cron runs.
2. **Vercel Hobby Commercial-Use Policy:** Still requires upgrading to Vercel Pro or hosting on Hostinger Node before full commercial launch.
3. **Out-of-Scope Phase 2+ Items:** Storefront ISR/caching, duplicate PDP/category queries, missing DB indexes, unbounded `listAdminCustomers` / `getAdminDashboardData` queries, and `getCheckoutOrderOutcome` `503` handling remain deferred to subsequent phases as instructed.

---

## 9. Manual Verification Steps

1. **Verify Vercel Cron Deployment:** After deploying to Vercel, confirm both cron jobs appear under **Project -> Settings -> Cron Jobs** with schedules `0 2 * * *` and `30 2 * * *`, and ensure `CRON_SECRET` is set in Vercel Environment Variables.
2. **Smoke-Test Cron Auth & Methods (Staging/Preview):**
   - `GET /api/jobs/release-reservations` without `Authorization` header -> expect `401`.
   - `GET /api/jobs/release-reservations` with `Authorization: Bearer <CRON_SECRET>` -> expect `200 { ok: true, ... }`.
   - `POST /api/jobs/process-media-deletions` with `Authorization: Bearer <CRON_SECRET>` -> expect `200 { ok: true, ... }`.
3. **Monitor TiDB Cloud Connections:** After deployment, check TiDB Cloud Console connection count and error logs during normal browsing and checkout.

---

## 10. Phase 1 Follow-Up Audit & Corrections

### Issue 1 — 20-Minute Inventory Reservation Expiry vs. Once-Daily Cron
- **Finding:** Although `ORDER_RESERVATION_TTL_MINUTES` is 20 minutes, Vercel Hobby only allows once-daily cron runs. Abandoned `pending_payment` orders (or `payment.failed` webhooks) could therefore hold `inventory.reserved` for up to 24 hours.
- **Correction (₹0 cost, zero happy-path query overhead):**
  - Updated `releaseExpiredReservations()` in [src/features/inventory/service.ts](file:///d:/FEDONIX/fazcco/src/features/inventory/service.ts) to support targeted `variantIds` and bounded `limit`, and added an in-transaction `order.status === "pending_payment"` + `order.reservationExpiresAt <= now` + `order.paymentStatus !== "paid"` safety guard.
  - Updated `computeCheckoutQuote()` in [src/features/cart/service.ts](file:///d:/FEDONIX/fazcco/src/features/cart/service.ts) to lazily release expired reservations for insufficient-stock variants and re-read inventory before failing.
  - Updated `createPendingOrder()` in [src/features/orders/service.ts](file:///d:/FEDONIX/fazcco/src/features/orders/service.ts) to catch `InsufficientStockError` after transaction rollback, run bounded `releaseExpiredReservations()`, and retry the order transaction once if expired stock was freed.
- **Regression Tests:** Added [src/features/inventory/reservation-cleanup.test.ts](file:///d:/FEDONIX/fazcco/src/features/inventory/reservation-cleanup.test.ts) covering prompt expiry release, unexpired reservation protection, paid/confirmed order protection, and concurrent cleanup idempotency.

### Issue 2 — Database Error Classification (Transient vs. Permanent Configuration)
- **Finding:** `ER_ACCESS_DENIED_ERROR` (`1045`), `ER_BAD_DB_ERROR` (`1049`), and `ENOTFOUND` were previously classified as `"unavailable"` (`503`), masking permanent credential or database configuration mistakes as temporary unavailability.
- **Correction:**
  - Added `classifyDbErrorCategory()` (`"unavailable" | "config_error" | "error"`) in [src/lib/db/index.ts](file:///d:/FEDONIX/fazcco/src/lib/db/index.ts).
  - Temporary connection exhaustion (`ER_CON_COUNT_ERROR`, `ER_TOO_MANY_USER_CONNECTIONS`, `ER_USER_LIMIT_REACHED`), pool queue exhaustion (`POOL_ENQUEUELIMIT`, `POOL_CLOSED`, `"Queue limit reached"`), and transient network/DNS failures (`ECONNREFUSED`, `ETIMEDOUT`, `EHOSTUNREACH`, `ECONNRESET`, `EAI_AGAIN`, `EPIPE`, `PROTOCOL_CONNECTION_LOST`, `PROTOCOL_ENQUEUE_AFTER_FATAL_ERROR`) remain `"unavailable"` (HTTP `503`).
  - Invalid credentials (`ER_ACCESS_DENIED_ERROR` / `1045`) and invalid DB/host configuration (`ER_BAD_DB_ERROR` / `1049`, `ENOTFOUND`) are classified as `"config_error"` (`classifyDbError()` returns `"error"` -> HTTP `500` without leaking internal credentials or SQL messages).
- **Regression Tests:** Expanded [src/lib/db/index.test.ts](file:///d:/FEDONIX/fazcco/src/lib/db/index.test.ts) to verify all six categories and safe HTTP `503` vs `500` responses.
