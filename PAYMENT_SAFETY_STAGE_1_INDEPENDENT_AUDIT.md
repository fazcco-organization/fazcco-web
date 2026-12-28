# FAZCCO — Payment Safety Stage 1 Independent Verification Audit

**Date:** 2026-12-28  
**Scope:** Strict read-only verification of Stage 1 (Migration + Durable Payment Capture)  
**Overall Verdict:** **NEEDS ATTENTION (Conditional Pass — Fix 1 Mismatch-Audit Finding & Add 4 Missing Tests Before/During Stage 2)**  

---

## Executive Summary

Stage 1's core two-phase architecture—separating durable payment capture (**Tx 1**) from inventory commitment (**Tx 2**) and escalating late captures to `payment_review`—is **soundly implemented**. Verified captured payments are no longer lost on reservation expiry, `authorized` payments are cleanly separated from `captured`/`paid`, and `payment_events` supports atomic lease-based retry recovery.

However, this independent audit identified **1 concrete audit/privacy gap** in mismatch evidence storage and **4 missing test cases** that should be addressed before live production traffic.

---

## Area-by-Area Audit Results

### 1. Payment Mismatch Evidence — **NEEDS ATTENTION**

- **What is implemented:**
  - `validatePaymentMatch()` ([src/features/payments/service.ts:179-204](file:///d:/FEDONIX/fazcco/src/features/payments/service.ts#L179-L204)) checks `providerPaymentId`, `providerOrderId`, `payment.orderId === order.id`, `amount === order.totalPaise`, `currency === order.currency`, and conflicting `providerPaymentId`.
  - On mismatch, both `verifyRazorpayPaymentForOrder` ([L504-L514](file:///d:/FEDONIX/fazcco/src/features/payments/service.ts#L504-L514)) and `processRazorpayWebhook` ([L674-L685](file:///d:/FEDONIX/fazcco/src/features/payments/service.ts#L674-L685)) call `recordPaymentInvestigationNote()` ([L164-L177](file:///d:/FEDONIX/fazcco/src/features/payments/service.ts#L164-L177)), which writes a note into `order_status_history`, and then throw `ConflictError`.
- **Findings / Gaps:**
  1. **Mismatched `providerPaymentId` & observed values are not persisted in `verifyRazorpayPaymentForOrder`:** `recordPaymentInvestigationNote` only writes `mismatchReason` (e.g., `"Payment amount does not match the order total."`), without recording the Razorpay `providerPaymentId`, observed `amount`, or observed `currency`. On browser `verify`, no `payment_events` row exists either, so the evidence is lost.
  2. **Customer-visible location (`order_status_history`):** `hydrateOrderDetail()` ([src/features/orders/service.ts:144-149](file:///d:/FEDONIX/fazcco/src/features/orders/service.ts#L144-L149)) exposes `order_status_history` to customers on `/account/orders/[id]`. Internal mismatch investigation records should live in an admin-restricted table (`audit_logs` or a dedicated investigation record), not customer-facing `order_status_history`.
- **Required Fix:** Persist mismatch evidence (`providerPaymentId`, `observedAmountPaise`, `observedCurrency`, `observedProviderOrderId`, `reason`) to `audit_logs` (or an admin-only investigation table) and keep `order_status_history` free of internal investigation details.

---

### 2. Razorpay Payment States — **PASS (Minor Hardening Recommended)**

- **Verified:**
  - **Captured:** Only `rzpPayment.status === "captured"` (verify, [L527-L541](file:///d:/FEDONIX/fazcco/src/features/payments/service.ts#L527-L541)) or `payment.captured` / `order.paid` (webhook, [L650](file:///d:/FEDONIX/fazcco/src/features/payments/service.ts#L650)) enters `recordCapturedPaymentAndFinalizeOrder` (`payments.status = "captured"`, `orders.paymentStatus = "paid"`).
  - **Authorized:** `recordAuthorizedPaymentInTx` ([L206-L256](file:///d:/FEDONIX/fazcco/src/features/payments/service.ts#L206-L256)) sets `payments.status = "authorized"` and `orders.paymentStatus = "authorized"` without committing inventory or confirming the order. `releaseExpiredReservations` ([src/features/inventory/service.ts:276](file:///d:/FEDONIX/fazcco/src/features/inventory/service.ts#L276)) preserves `paymentStatus = "authorized"` when cancelling expired orders.
  - **Refunded & Out-of-Order Protection:** `recordAuthorizedPaymentInTx` (`L219-L231`), `recordCapturedPaymentAndFinalizeOrder` (`L322-L343`), and `payment.failed` (`L719-L742`) all guard against downgrading `"captured"`, `"paid"`, or `"refunded"` states both in TypeScript and in SQL `notInArray` clauses.
- **Minor Hardening:** In `processRazorpayWebhook` (`L650`), verify `paymentEntity?.status === "captured"` when `paymentEntity?.status` is present on `payment.captured` / `order.paid` events.

---

### 3. Webhook Reliability — **PASS**

- **Atomic Lease Claiming:** `processRazorpayWebhook` ([L622-L644](file:///d:/FEDONIX/fazcco/src/features/payments/service.ts#L622-L644)) claims `payment_events` with `WHERE id = ? AND (status IN ('received', 'failed') OR (status = 'processing' AND locked_at <= leaseExpiredAt))` and checks `claimUpd.affectedRows !== 1`.
- **Duplicate & Failed Retries:** Returns `{ received: true, duplicate: true }` only when `existing.status === "processed"` (`L614-L616`). Failed attempts record `status = "failed"` and sanitized `lastError` (`L758-L767`) and rethrow so Razorpay retries.
- **Crash Recovery (Tx 1 → Tx 2):** If a crash occurs after Tx 1 commits (`captured`/`paid`) and before Tx 2 commits (`confirmed`/`payment_review`), `payment_events` remains `"processing"` (5-min lease) or `"failed"`; a retry re-runs Tx 1 idempotently and completes Tx 2.

---

### 4. Transaction Boundaries — **PASS**

- **Tx 1 ([L307-L346](file:///d:/FEDONIX/fazcco/src/features/payments/service.ts#L307-L346)) & Tx 2 ([L349-L479](file:///d:/FEDONIX/fazcco/src/features/payments/service.ts#L349-L479)):** Strictly separated `withTransaction` calls.
- **Failure Isolation:** `commitOrderReservationsInTx` throwing `ConflictError` in Tx 2 is caught (`L401-L436`), releases remaining expired reservations, and transitions `pending_payment` (or `cancelled`, `L440-L478`) to `payment_review` without rolling back Tx 1's captured payment.

---

### 5. Migration — **PASS (with Non-Blocking DDL Note)**

- **Alignment:** [drizzle/0001_lumpy_vance_astro.sql](file:///d:/FEDONIX/fazcco/drizzle/0001_lumpy_vance_astro.sql) matches [src/lib/db/schema/commerce.ts](file:///d:/FEDONIX/fazcco/src/lib/db/schema/commerce.ts) and [drizzle/meta/_journal.json](file:///d:/FEDONIX/fazcco/drizzle/meta/_journal.json) (`idx: 1`).
- **Backfill & Constraints:** Includes `UPDATE payment_events SET status = 'processed' WHERE processed_at IS NOT NULL;`, all required unique constraints (`uq_payment_refunds_idempotency_key`, `uq_payment_refunds_provider_refund_id`), foreign keys, and indexes (`idx_payment_events_status_locked`, `idx_payment_refunds_order_status`, `idx_payment_refunds_status_updated`).
- **DDL Note:** `MODIFY COLUMN status enum('pending_payment','payment_review',...)` inserts `'payment_review'` in the middle of the `ENUM` list rather than at the end; in MySQL/TiDB this may perform a table copy rather than an instant metadata alter, which is safe on small tables.

---

### 6. Tests — **NEEDS ATTENTION**

- **Actually Tested in [src/features/payments/service.test.ts](file:///d:/FEDONIX/fazcco/src/features/payments/service.test.ts) (11 tests):**
  - Signature helpers, pending order reuse, normal capture, `authorized`-only, expired reservation → `payment_review`, `cancelled` order late webhook → `payment_review`, amount/currency/orderId mismatches, out-of-order `payment.authorized`/`payment.failed` after `captured`, duplicate `processed` webhook, retry of `failed` webhook, duplicate `verify` idempotency.
- **Missing Tests (Not Currently Exercised):**
  1. **Expired `processing` lease recovery:** `payment_events` with `status = "processing"` and `lockedAt <= now - 5m` being reclaimed.
  2. **Concurrent webhook processing:** Two simultaneous `processRazorpayWebhook` calls where the second gets `claimUpd.affectedRows === 0` and throws `ConflictError`.
  3. **Crash recovery between Tx 1 and Tx 2:** Tx 1 commits (`captured`/`paid`), Tx 2 fails with transient error, and subsequent retry completes Tx 2 without duplicating capture.
  4. **Already-refunded payment protection:** `payment.failed`, `payment.authorized`, or `payment.captured` webhooks arriving when `payments.status === "refunded"` and `orders.paymentStatus === "refunded"`.
  5. **Mock SQL predicate fidelity:** `createStatefulPaymentDb` (`service.test.ts:138-163`) does not evaluate `notInArray`/`inArray` in `update().where()`, so SQL-level monotonic guards are not directly exercised in unit tests.

---

## Approval Decision

- **Is Stage 1 safe to approve and proceed to Stage 2?**
  - **Conditionally YES (for Stage 2 development), NOT yet for production:** The core two-phase durable capture architecture is solid, and the migration is safe. Before shipping to production, resolve the **mismatch-evidence storage gap** (Area 1: store `providerPaymentId` + observed amounts in an admin-only `audit_logs` entry rather than customer-visible `order_status_history`) and add the **4 missing regression tests** (Area 6) alongside Stage 2.
