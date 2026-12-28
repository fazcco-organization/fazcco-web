# FAZCCO — Payment Safety Stage 2 Corrective Report

**Date:** 2026-12-28  
**Scope:** Stage 2 Corrective Pass (Atomic Refund Claim/Lease, Refund Webhook `payment_id` Validation, and 5 Missing Tests)  
**Stage 3 Status:** Not started (as instructed)  

---

## 1. Root Cause & Solution for Concurrent Refund Initiation

### Root Cause
In the initial Stage 2 `initiateAdminOrderRefund()`, the `withTransaction` block inserted a `payment_refunds` row (`status = "pending"`) and committed before calling `createRazorpayRefund()`. A second concurrent request could enter `withTransaction` right after the first committed, observe `inFlight` (`status = "pending"`, `providerRefundId = null`), and also call `createRazorpayRefund()` concurrently—potentially receiving `409 Conflict` from Razorpay and overwriting `payment_refunds.status` to `"uncertain"` while the first request was still succeeding.

### Atomic DB-Backed Claim / Lease Design
- **Schema & Migration:** Added `lockedAt` (`locked_at datetime(3)`, nullable) to `payment_refunds` in [src/lib/db/schema/commerce.ts](file:///d:/FEDONIX/fazcco/src/lib/db/schema/commerce.ts#L327) and generated [drizzle/0002_chilly_sunset_bain.sql](file:///d:/FEDONIX/fazcco/drizzle/0002_chilly_sunset_bain.sql) (`ALTER TABLE payment_refunds ADD locked_at datetime(3);`). Migration has **not** been applied to production.
- **Claim Ownership (`REFUND_LEASE_MS = 2 * 60_000`):**
  1. **New attempt:** `withTransaction` inserts `payment_refunds` with `status = "pending"` and `lockedAt = now`, atomically establishing ownership before releasing the transaction lock.
  2. **Competing request while lease is active (`lockedAt > now - 2 min`):** Returns `claimed: false` without calling Razorpay, safely returning `{ order, refundStatus: inFlight.status }`.
  3. **Expired lease (`lockedAt IS NULL OR lockedAt <= now - 2 min`) or `uncertain` retry:** Claims ownership via atomic conditional `UPDATE` (`WHERE id = ? AND status IN ('pending', 'uncertain') AND (locked_at IS NULL OR locked_at <= leaseExpiredAt)`), checking `affectedRows === 1`.
  4. **Recovery before retry:** Any claimed `uncertain` or expired-lease `pending` attempt sets `isUncertain: true` and reconciles via `fetchRazorpayRefund` / `fetchRazorpayPaymentRefunds` **first** before retrying `createRazorpayRefund` with the exact same `X-Refund-Idempotency` key and `requestPayloadJson`.
  5. **Monotonicity & Lease Release:** All post-API updates (`processed`, `failed`, `uncertain`, or unexpected error cleanup) clear `lockedAt = null` with `WHERE status IN ('pending', 'uncertain')`, ensuring a concurrent worker can never overwrite a `"processed"` refund.

---

## 2. Refund Webhook `payment_id` Validation

In `processRazorpayWebhook()` ([src/features/payments/service.ts](file:///d:/FEDONIX/fazcco/src/features/payments/service.ts)):
- For `refund.processed` and `refund.failed` events, when `refundEntity.payment_id` is present, it is compared against the linked `payments.providerPaymentId`.
- On mismatch: records sanitized evidence in admin-restricted `audit_logs` (`action: "payment.mismatch_detected"`, `mismatchCategory: "refund_payment_id_mismatch"`), leaves `payment_refunds`, `payments`, and `orders` untouched, and throws `ConflictError` (marking `payment_events.status = "failed"`).
- When `refundEntity.payment_id` is omitted, compatibility is preserved.

---

## 3. Five Tests Added & What Each Verifies

1. **Positive `uncertain` reconciliation** ([src/features/orders/payment-recovery.test.ts](file:///d:/FEDONIX/fazcco/src/features/orders/payment-recovery.test.ts)): `initiateAdminOrderRefund` times out (`RazorpayUncertainError`), then on retry `fetchRazorpayPaymentRefunds` returns the matching refund (`notes.refundPublicId`) and reconciles to `"processed"` / `"refunded"` with `createRazorpayRefund` called only **once**.
2. **Concurrent duplicate refund initiation** ([src/features/orders/payment-recovery.test.ts](file:///d:/FEDONIX/fazcco/src/features/orders/payment-recovery.test.ts)): Two simultaneous `initiateAdminOrderRefund` calls run against the same order; `createRazorpayRefund` is called **once**, and the competing request returns safely with `refundStatus: "pending"`.
3. **DB failure after provider refund success** ([src/features/orders/payment-recovery.test.ts](file:///d:/FEDONIX/fazcco/src/features/orders/payment-recovery.test.ts)): Simulates a DB write failure inside `applyVerifiedRefundOutcome` after Razorpay returns `processed`; verifies `payment_refunds` stays `"pending"` with `lockedAt = null`, and `reconcileAdminOrder` recovers to `"refunded"` without calling `createRazorpayRefund` again.
4. **Out-of-order `refund.failed` after `refund.processed`** ([src/features/payments/service.test.ts](file:///d:/FEDONIX/fazcco/src/features/payments/service.test.ts)): Verifies `refund.failed` webhook cannot regress `payment_refunds.status`, `payments.status`, or `orders.paymentStatus` from `"processed"` / `"refunded"`.
5. **Refund amount/currency mismatch & `payment_id` mismatch** ([src/features/payments/service.test.ts](file:///d:/FEDONIX/fazcco/src/features/payments/service.test.ts)): Verifies mismatched refund amounts or `payment_id`s throw `ConflictError`, record `audit_logs` on `payment_id` mismatch, leave state untouched, and preserve compatibility when `payment_id` is omitted.

---

## 4. Verification Results

- **Focused Payment & Recovery Tests:** 3 files, **27 tests passed**.
- **Full Unit Test Suite (`pnpm test`):** **59 files, 279 tests passed**.
- **TypeScript (`pnpm typecheck`):** Passed (exit code `0`).
- **ESLint (`pnpm lint`):** Passed (exit code `0`, 0 errors, 0 warnings).
- **Production Build (`pnpm build`):** Passed (exit code `0`, 53/53 static pages generated).
- **Customer API Isolation & RBAC:** Preserved (`audit_logs` and `payment_refunds` remain admin-only; `orders:refund` enforced).

---

## 5. Remaining Risks & Readiness for Final Audit

- **Remaining Risks:** `drizzle/0001_lumpy_vance_astro.sql` and `drizzle/0002_chilly_sunset_bain.sql` must be applied sequentially via `pnpm db:migrate` before deploying Stage 2; Stage 3 daily reconciliation cron (`/api/jobs/reconcile-payments`) remains pending.
- **Readiness for Final Independent Audit:** **YES — Stage 2 is ready for final independent audit.**
