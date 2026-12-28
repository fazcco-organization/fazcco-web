# FAZCCO — Payment Safety Stage 1 Corrective Report

**Date:** 2026-12-28  
**Scope:** Stage 1 Corrective Pass (Mismatch Evidence, Webhook Status Hardening, and 4 Missing Tests)  
**Stage 2 Status:** Not started (as instructed)  

---

## 1. Files Changed

- [src/features/payments/service.ts](file:///d:/FEDONIX/fazcco/src/features/payments/service.ts) — Replaced customer-facing `orderStatusHistory` mismatch notes with admin-restricted `auditLogs` mismatch evidence; added `paymentEntity.status === "captured"` check on `payment.captured` / `order.paid` webhooks when `status` is present.
- [src/features/payments/service.test.ts](file:///d:/FEDONIX/fazcco/src/features/payments/service.test.ts) — Upgraded `createStatefulPaymentDb` to enforce monotonic SQL guards (`payments`, `orders`) and `payment_events` lease predicates; added tests for mismatch evidence isolation, webhook `status` hardening, expired lease recovery, concurrent lease rejection, Tx 1 → Tx 2 crash recovery, and `refunded` state protection.

*(No new database migrations or dependencies were needed; existing `audit_logs` table in [src/lib/db/schema/operations.ts](file:///d:/FEDONIX/fazcco/src/lib/db/schema/operations.ts#L31-L46) already provides `actorType: "system"`, `entityType`/`entityId` indexing, and admin-only access.)*

---

## 2. Exact Implementation Details

### Scope 1 — Secure Payment Mismatch Evidence (`audit_logs`)
- `validatePaymentMatch()` now returns a structured `{ category: PaymentMismatchCategory; message: string }` (`missing_payment_id`, `provider_order_id_mismatch`, `internal_order_mismatch`, `amount_mismatch`, `currency_mismatch`, `conflicting_captured_payment`).
- `recordPaymentMismatchAudit()` inserts into `auditLogs`:
  - `actorType: "system"`, `actorId` (sanitized `providerEventId` for webhook, `null` for verify), `action: "payment.mismatch_detected"`, `entityType: "order"`, `entityId: order.publicId`.
  - `metadataJson` stores sanitized `source`, `mismatchCategory`, `internalOrderId`, `orderNumber`, `providerPaymentId`, `observedProviderOrderId`, `expectedProviderOrderId`, `observedAmountPaise`, `expectedAmountPaise`, `observedCurrency`, `expectedCurrency`, and `webhookEventType` (for webhooks).
  - `sanitizeShortToken()` strips control characters and any `rzp_*`, `whsec_*`, or `Bearer` patterns. Signatures, headers, secrets, and customer PII are never stored.
- **Customer Isolation Verified:** Zero references to `auditLogs` / `audit_logs` exist in `src/app/api/orders/**`, `src/app/api/account/**`, `src/app/api/payments/**`, or `src/features/orders/service.ts` (`hydrateOrderDetail`). Mismatched payments are never marked paid or fulfilled, and `order_status_history` is untouched.

### Scope 2 — Webhook Status Hardening
- In `processRazorpayWebhook()`, for `payment.captured` and `order.paid` events:
  - When `paymentEntity?.status` is present and trimmed/lowercased is not `"captured"`, throws `ConflictError` without calling `recordCapturedPaymentAndFinalizeOrder` (marking `payment_events.status = "failed"`).
  - When `paymentEntity?.status` is omitted, compatibility is preserved and capture proceeds after 6-point validation.

### Scope 3 — Missing Tests Added
1. **Expired `processing` lease recovery:** `payment_events` with `status: "processing"` and `lockedAt` 6 minutes old is reclaimed (`attempts: 2`) and processed to `"processed"`.
2. **Concurrent webhook claim rejection:** Active `processing` lease (1 minute old) fails lease claim (`affectedRows === 0`) and throws `ConflictError` without modifying order state.
3. **Crash after Tx 1 capture before Tx 2 inventory commit + recovery:** Simulates transient error in `commitOrderReservationsInTx` during Tx 2; verifies Tx 1 capture (`payments.status = "captured"`, `orders.paymentStatus = "paid"`) persists while `payment_events` is marked `"failed"`, and subsequent retry completes Tx 2 (`orders.status = "confirmed"`).
4. **Refunded state protection:** Out-of-order `payment.authorized`, `payment.failed`, and `payment.captured` webhooks do not downgrade `payments.status = "refunded"` or `orders.paymentStatus = "refunded"`.
5. **Plus mismatch evidence & webhook status hardening tests** covering both verify and webhook paths.

---

## 3. Verification Results

- **Focused Payment Tests (`pnpm vitest run src/features/payments/service.test.ts`):** 1 file, **13 tests passed**.
- **Full Unit Test Suite (`pnpm test`):** **57 files, 265 tests passed**.
- **TypeScript (`pnpm typecheck`):** Passed (exit code `0`).
- **ESLint (`pnpm lint`):** Passed (exit code `0`, 0 errors, 0 warnings).
- **Production Build (`pnpm build`):** Passed (exit code `0`, 53/53 static pages generated).

---

## 4. Remaining Limitations & Readiness for Stage 2

- **Remaining Limitations (Stage 2 scope):** Admin UI surfacing of `audit_logs` mismatch alerts, `payment_review` fulfillment (`recover`), idempotent Razorpay refunds (`X-Refund-Idempotency`), and the daily reconciliation cron (`/api/jobs/reconcile-payments`) are intentionally deferred to Stage 2.
- **Stage 2 Readiness:** **YES — Stage 1 is clean, verified, and ready for Stage 2.**
