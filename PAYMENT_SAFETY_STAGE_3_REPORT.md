# FAZCCO — Payment Safety Stage 3 Implementation Report

**Date:** 2026-12-28  
**Scope:** Stage 3 — Automated Daily Payment Reconciliation Cron & Stale-Worker Refund Fencing  
**Production Migrations / Live Payments:** Not applied / Not enabled  

---

## 1. Cron Architecture & Schedule

- **Endpoint:** [src/app/api/jobs/reconcile-payments/route.ts](file:///d:/FEDONIX/fazcco/src/app/api/jobs/reconcile-payments/route.ts)
  - Supports both `GET` (Vercel Cron) and `POST` (manual / Hostinger / external cron).
  - Enforces `assertCronAuthorized(req)` (`Authorization: Bearer <CRON_SECRET>` with constant-time comparison) and `runCronJobExclusive("reconcile-payments", ...)` to prevent overlapping in-runtime executions.
  - Returns a strictly sanitized JSON summary (`status`, `startedAt`, `finishedAt`, `budgetReached`, and per-category `inspected`, `reconciled`, `skipped`, `failed` counts) with zero customer PII, zero full provider IDs, zero secrets, and zero raw exception messages.
- **Schedule ([vercel.json](file:///d:/FEDONIX/fazcco/vercel.json)):**
  - `/api/jobs/release-reservations`: `0 2 * * *` (02:00 UTC)
  - `/api/jobs/process-media-deletions`: `30 2 * * *` (02:30 UTC)
  - `/api/jobs/reconcile-payments`: `45 2 * * *` (02:45 UTC)
  - All three comply with Vercel Hobby's once-daily cron limit and are staggered to prevent concurrent DB/API spikes.

---

## 2. Reconciliation Categories (`reconcilePaymentsDaily`)

Implemented in [src/features/payments/service.ts](file:///d:/FEDONIX/fazcco/src/features/payments/service.ts):

1. **Category A — Captured Payments Awaiting Finalization:**
   - Queries `payments.status = 'captured'` joined with `orders.status IN ('pending_payment', 'cancelled')`.
   - Re-runs `recordCapturedPaymentAndFinalizeOrder()` (Tx 1 idempotent + Tx 2 `commitOrderReservationsInTx` or `payment_review` escalation) without wasting redundant Razorpay API calls.
2. **Category B — Authorized Payments:**
   - Queries `payments.status = 'authorized'` where `orders.paymentStatus NOT IN ('paid', 'refunded')`.
   - Fetches authoritative status from Razorpay (`fetchRazorpayPayment` / `fetchRazorpayOrderPayments`).
   - Transitions `"captured"` (after 6-point `validatePaymentMatch`) through `recordCapturedPaymentAndFinalizeOrder()`, transitions voided/all-failed to `"failed"`, and skips still-`"authorized"` payments (never fulfilling them).
3. **Category C — Pending or Uncertain Refunds:**
   - Queries `paymentRefunds` where `status IN ('pending', 'uncertain')` and `lockedAt IS NULL OR lockedAt <= now - 2 min` (excluding active 2-minute leases).
   - Matches via `fetchRazorpayRefund(providerRefundId)` or `fetchRazorpayPaymentRefunds(providerPaymentId)` by `notes.refundPublicId`.
   - Never creates a new refund when no match is found; only verified `"processed"` / `"failed"` outcomes update state via `applyVerifiedRefundOutcome()`.
4. **Category D — Failed or Expired-Processing Webhook Events:**
   - Queries `paymentEvents` where `(status = 'failed' AND attempts < 5)` or `(status = 'processing' AND lockedAt <= now - 5 min)` (excluding active leases).
   - Reprocesses via `reprocessStoredWebhookEvent()`, retaining atomic lease claiming and all Stage 1/Stage 2 validation checks.

---

## 3. Query Limits & Execution Budget

- **Per-Category Limit:** `limitPerCategory` clamped to `1..20` (default `20`), ordered deterministically (`asc(id)` / `asc(updatedAt)`).
- **Total Execution Budget:** `timeBudgetMs` clamped to `500..45_000` (default `20_000` ms). `isBudgetExhausted()` is checked before each category and each record; when reached, returns `status: "partial_budget_reached"` and `budgetReached: true` so the next run resumes remaining items cleanly.

---

## 4. Refund Lease Fencing ([src/features/orders/admin-service.ts](file:///d:/FEDONIX/fazcco/src/features/orders/admin-service.ts))

- `initiateAdminOrderRefund()` records `claimedAt` when acquiring `lockedAt` in the pre-flight transaction.
- All post-API error/uncertain/cleanup `UPDATE`s (`RazorpayUncertainError`, `RazorpayRefundRejectedError`, and fallback cleanup) fence on `eq(paymentRefunds.lockedAt, prepared.claimedAt)` alongside `inArray(paymentRefunds.status, ["pending", "uncertain"])`, preventing a stale worker from clearing a newer worker's active lease or overwriting `"processed"`.

---

## 5. Tests & Verification Results

- **New Tests:**
  - [src/features/payments/reconcile-daily.test.ts](file:///d:/FEDONIX/fazcco/src/features/payments/reconcile-daily.test.ts) (4 tests): `CRON_SECRET` auth, 4-category reconciliation + sanitized output, `authorized`->`captured` / still-`authorized` / no-match-`uncertain` refund, and max-20 limit + active-lease exclusion + `timeBudgetMs` budget cutoff.
  - [src/features/orders/payment-recovery.test.ts](file:///d:/FEDONIX/fazcco/src/features/orders/payment-recovery.test.ts) (+1 test, 10 total): Stale-worker lease-fencing test verifying a timed-out worker cannot clear a newer worker's `lockedAt`.
- **Full Unit Test Suite (`pnpm test`):** **60 files, 284 tests passed**.
- **TypeScript (`pnpm typecheck`):** Passed (exit code `0`).
- **ESLint (`pnpm lint`):** Passed (exit code `0`, 0 errors, 0 warnings).
- **Production Build (`pnpm build`):** Passed (exit code `0`, 54/54 static pages generated, `/api/jobs/reconcile-payments` compiled).

---

## 6. Free-Tier Resource Considerations & Remaining Risks

- **Free-Tier Impact:** 1 Vercel Cron invocation/day (`45 2 * * *`), bounded to max 20 records/category and 20s execution budget, keeping TiDB RUs and Vercel CPU-hours negligible.
- **Remaining Risks:**
  1. Pending migrations (`0001_lumpy_vance_astro.sql`, `0002_chilly_sunset_bain.sql`) must be applied via `pnpm db:migrate` before deploying.
  2. Live MySQL/TiDB integration tests (`pnpm test:integration`) were not run against a live DB in this environment.

---

## 7. Readiness for Independent Audit

**YES — Stage 3 is complete, verified, and ready for independent audit.**
