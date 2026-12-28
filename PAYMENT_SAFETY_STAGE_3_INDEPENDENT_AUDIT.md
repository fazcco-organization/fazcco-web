# FAZCCO — Payment Safety Stage 3 Independent Audit

**Date:** 2026-12-28  
**Scope:** Strict read-only audit of Stage 3 (Automated Daily Payment Reconciliation Cron & Refund Lease Fencing)  
**Production Migrations / Live Payments:** Not applied / Not enabled  

---

## Audit 1 — Cron Security & Scheduling: **PASS**

- **Inspected:** [src/app/api/jobs/reconcile-payments/route.ts](file:///d:/FEDONIX/fazcco/src/app/api/jobs/reconcile-payments/route.ts), [src/lib/jobs/cron.ts](file:///d:/FEDONIX/fazcco/src/lib/jobs/cron.ts), [vercel.json](file:///d:/FEDONIX/fazcco/vercel.json), and sibling cron routes.
- **Verified:**
  - Both `GET` (Vercel Cron) and `POST` (manual/external) invoke `assertCronAuthorized(req)` (`CRON_SECRET` Bearer with constant-time `timingSafeEqualStrings`), rejecting unauthorized requests with `401` (`UNAUTHENTICATED`).
  - `runCronJobExclusive("reconcile-payments", ...)` prevents overlapping executions in the same warm runtime; cross-instance safety is enforced at the DB layer via atomic `payment_events` / `payment_refunds` leases and idempotent transactions.
  - Schedule `45 2 * * *` in `vercel.json` does not conflict with `0 2 * * *` (`release-reservations`) or `30 2 * * *` (`process-media-deletions`) and complies with Vercel Hobby's once-daily limit.
  - Response returns only `{ ok: true, status, startedAt, finishedAt, budgetReached, categories }` — zero PII, zero full provider IDs, zero secrets, and zero raw exception messages.

---

## Audit 2 — Total Execution Budget: **PASS**

- **Inspected:** `reconcilePaymentsDaily()` ([src/features/payments/service.ts:1408-1715](file:///d:/FEDONIX/fazcco/src/features/payments/service.ts#L1408-L1715)).
- **Verified:**
  - `limitPerCategory` is clamped to `1..20` (`L1412`); `timeBudgetMs` is clamped to `500..45_000` (default `20_000` ms, `L1413`).
  - `startedMs = Date.now()` is captured once at function entry (`L1414`), so `isBudgetExhausted()` (`L1419-L1425`) shares the total budget across all four categories and is checked before every category and every record (`L1432, L1451, L1477, L1499, L1591, L1609, L1658, L1678`).
  - All Razorpay `fetch` calls use `AbortSignal.timeout(15_000)` ([src/lib/razorpay.ts](file:///d:/FEDONIX/fazcco/src/lib/razorpay.ts)) and are awaited synchronously; no unawaited background promises remain.
  - When exhausted, returns `status: "partial_budget_reached"` and `budgetReached: true`, leaving remaining records untouched for the next daily run.

---

## Audit 3 — Four Reconciliation Categories: **PASS**

- **A. Captured Payments Awaiting Finalization ([L1432-L1474](file:///d:/FEDONIX/fazcco/src/features/payments/service.ts#L1432-L1474)):** Queries `payments.status = "captured"` + `orders.status IN ('pending_payment', 'cancelled')`, skips redundant Razorpay API calls when `providerPaymentId` is present, and runs `recordCapturedPaymentAndFinalizeOrder` (Tx 1 idempotent + Tx 2 `commitOrderReservationsInTx` or `payment_review` escalation).
- **B. Authorized Payments ([L1477-L1588](file:///d:/FEDONIX/fazcco/src/features/payments/service.ts#L1477-L1588)):** Queries `payments.status = "authorized"` + `orders.paymentStatus NOT IN ('paid', 'refunded')`, verifies via Razorpay (`fetchRazorpayPayment` / `fetchRazorpayOrderPayments`), enters capture finalization only on `"captured"` (with 6-point `validatePaymentMatch`), marks `"failed"` if all Razorpay payments failed/refunded, and skips still-`"authorized"` payments.
- **C. Pending/Uncertain Refunds ([L1591-L1655](file:///d:/FEDONIX/fazcco/src/features/payments/service.ts#L1591-L1655)):** Excludes active 2-minute leases (`lockedAt IS NULL OR lockedAt <= now - 2m`), matches by `providerRefundId` or `notes.refundPublicId`, skips without creating a new refund on no match, and updates state only via `applyVerifiedRefundOutcome`.
- **D. Failed/Expired-Processing Webhooks ([L1658-L1697](file:///d:/FEDONIX/fazcco/src/features/payments/service.ts#L1658-L1697)):** Excludes active 5-minute leases, retries `failed` (`attempts < 5`) and expired `processing` events via `reprocessStoredWebhookEvent`, preserving atomic lease claiming and all Stage 1/2 validation guards.

---

## Audit 4 — Refund Fencing: **PASS**

- **Inspected:** `initiateAdminOrderRefund()` ([src/features/orders/admin-service.ts:950-1155](file:///d:/FEDONIX/fazcco/src/features/orders/admin-service.ts#L950-L1155)).
- **Verified:**
  - `prepared.claimedAt` captures the exact `now` written to `paymentRefunds.lockedAt` (`L971, L1022, L1028`).
  - All post-provider error/uncertain/cleanup updates (`RazorpayUncertainError` `L1090-L1104`, `RazorpayRefundRejectedError` `L1120-L1135`, generic `catch` `L1139-L1147`) fence on `eq(paymentRefunds.lockedAt, prepared.claimedAt)` and `inArray(paymentRefunds.status, ["pending", "uncertain"])`.
  - Under the Worker A → lease expiry → Worker B claim → Worker A late response race, Worker A's fenced `UPDATE` affects `0` rows and cannot clear Worker B's `lockedAt` or overwrite a `"processed"` result.

---

## Audit 5 — Webhook & Reconciliation Concurrency: **PASS**

- **Verified:** `reprocessStoredWebhookEvent` (`payments/service.ts:1180-1197`) claims `payment_events` atomically (`affectedRows === 1`), Category C excludes active `payment_refunds` leases, and `recordCapturedPaymentAndFinalizeOrder` / `applyVerifiedRefundOutcome` are idempotent and monotonic. Provider success followed by DB failure remains recoverable on the next run.

---

## Audit 6 — Database & Query Efficiency: **PASS (1 Minor Index Note)**

- **Verified:** All 4 queries use deterministic `ORDER BY` and `LIMIT <= 20`. `idx_payment_events_status_locked(status, locked_at)` and `idx_payment_refunds_status_updated(status, updated_at)` exist in [src/lib/db/schema/commerce.ts](file:///d:/FEDONIX/fazcco/src/lib/db/schema/commerce.ts).
- **Minor Index Note (Non-Blocking):** `payments` has `idx_payments_order_id` and unique provider indexes, but no composite index on `(provider, status)`. At FAZCCO's planning target (~1,000–4,000 users/month), `payments` row count is small and negligible; an index can be added later if `payments` grows into tens of thousands of rows.

---

## Audit 7 — Free-Tier Resource Budget: **PASS**

- **Infrastructure Spend:** ₹0/month additional cost; zero paid dependencies or external schedulers.
- **Estimated Daily Worst-Case (20 records/category):**
  - Vercel Cron invocations: `1/day` (~30/month, <0.01% of 1M Hobby limit).
  - TiDB queries: ~4 list queries + up to ~80 item reads/transactions/day (estimated, not measured against live TiDB).
  - Razorpay API calls: `0` for Category A, up to `20` for Category B, up to `20` for Category C, `0` for Category D (max ~40/day).
  - Execution duration: < 1–5s typical; hard-capped at `20,000` ms budget.

---

## Audit 8 — Test Quality: **PASS (Minor Integration Note)**

- **Existing Coverage (60 test files, 284 unit tests passing):**
  - [src/features/payments/reconcile-daily.test.ts](file:///d:/FEDONIX/fazcco/src/features/payments/reconcile-daily.test.ts) (4 tests): `CRON_SECRET` auth (`GET`/`POST`), 4-category reconciliation + sanitized output, `authorized`→`captured` / still-`authorized` / no-match `uncertain` refund, max-20 limit + active webhook lease exclusion + `timeBudgetMs` cutoff.
  - [src/features/orders/payment-recovery.test.ts](file:///d:/FEDONIX/fazcco/src/features/orders/payment-recovery.test.ts) (10 tests): includes stale-worker `lockedAt` fencing test (`L581-L600`).
  - [src/app/api/jobs/cron-routes.test.ts](file:///d:/FEDONIX/fazcco/src/app/api/jobs/cron-routes.test.ts) (6 tests): `runCronJobExclusive` overlap prevention on shared `src/lib/jobs/cron.ts`.
- **Minor Gap (Non-Blocking):** Tests use in-memory mock DBs rather than live MySQL/TiDB (`pnpm test:integration`).

---

## Audit 9 — Migration & Deployment Readiness: **PASS**

- **Verified:** [drizzle/meta/_journal.json](file:///d:/FEDONIX/fazcco/drizzle/meta/_journal.json) is strictly ordered (`0000` → `0001` → `0002`). Stage 3 introduces no schema changes and depends only on `0001` and `0002`. No production migration was applied, `.env.example` documents `CRON_SECRET` and `RAZORPAY_*`, and `next build` compiled `/api/jobs/reconcile-payments` cleanly alongside existing cron routes.

---

## Final Verdict

**APPROVED — Complete payment-safety implementation ready for deployment preparation.**
