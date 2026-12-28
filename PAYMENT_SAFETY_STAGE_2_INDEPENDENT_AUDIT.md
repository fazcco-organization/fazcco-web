# FAZCCO — Payment Safety Stage 2 Independent Security, Financial-Integrity & Reliability Audit

**Date:** 2026-12-28  
**Scope:** Strict read-only audit of Stage 2 (Administrative Payment Recovery & Full Refund Workflow)  
**Verdict:** **CONDITIONALLY APPROVED — specific corrections required before production**  

---

## Audit 1 — Refund Idempotency: **NEEDS ATTENTION**

- **Verified:**
  - `createRazorpayRefund()` ([src/lib/razorpay.ts:131-162](file:///d:/FEDONIX/fazcco/src/lib/razorpay.ts#L131-L162)) sends the exact `X-Refund-Idempotency` header (`L144`) and byte-identical `payloadJson` (`L147`).
  - `initiateAdminOrderRefund()` ([src/features/orders/admin-service.ts:887-1099](file:///d:/FEDONIX/fazcco/src/features/orders/admin-service.ts#L887-L1099)) persists `payment_refunds` (`status = "pending"`, `idempotencyKey = "fzc_ref_<ULID>"`, `requestPayloadJson`) inside `withTransaction` (`L959-L1000`) **before** calling Razorpay.
  - Timeouts, network errors, 5xx, and 409 map to `RazorpayUncertainError` ([src/lib/razorpay.ts:148-154](file:///d:/FEDONIX/fazcco/src/lib/razorpay.ts#L148-L154)), setting `payment_refunds.status = "uncertain"` (`admin-service.ts:1066-1072`) without generating a new key.
  - Uncertain retries check `fetchRazorpayPaymentRefunds()` first (`L1039-L1042`), and only if not found call `createRazorpayRefund()` with the exact same `idempotencyKey` and `payloadJson` (`L1044-L1050`).
  - A new key is generated only when previous attempts are `"failed"` (`L943, L960-L961`).
- **Concrete Failure Scenario (Concurrent Refund Requests):**
  - If two admins click "Issue full refund" simultaneously, Tx A inserts `payment_refunds` (`status = "pending"`, `providerRefundId = null`), commits Tx A, and starts `createRazorpayRefund`. Tx B then enters the `FOR UPDATE` block, sees `inFlight` (`status = "pending"`, `L943-L958`), and **also** calls `createRazorpayRefund` concurrently. If Razorpay returns `409 Conflict` to Tx B, `createRazorpayRefund` throws `RazorpayUncertainError`, causing Tx B to overwrite `payment_refunds.status` to `"uncertain"` (`L1066-L1072`) even while Tx A is about to succeed.
- **Required Corrective Action:**
  - When `inFlight.status === "pending"` and `!inFlight.providerRefundId`, reject the concurrent second request with `409 ConflictError("A refund request is already in progress for this order.")` rather than making a concurrent `createRazorpayRefund` call.

---

## Audit 2 — Fulfillment & Refund Mutual Exclusion: **PASS**

- **Verified:**
  - Both `recoverLatePaidOrderWithStock()` ([src/features/orders/admin-service.ts:734-739](file:///d:/FEDONIX/fazcco/src/features/orders/admin-service.ts#L734-L739)) and `initiateAdminOrderRefund()` ([L896-L901](file:///d:/FEDONIX/fazcco/src/features/orders/admin-service.ts#L896-L901)) lock the `orders` row with `.for("update")` and lock `payment_refunds` (`L759-L766`, `L934-L938`).
  - `pending`, `uncertain`, and `processed` refunds block fulfillment (`L767-L770`).
  - `expectedStatus` optimistic check (`L920-L924`, passed by [admin-order-detail.tsx:180](file:///d:/FEDONIX/fazcco/src/features/orders/components/admin-order-detail.tsx#L180)) ensures a concurrent `payment_review -> confirmed` transition blocks a racing refund (`409 ConflictError`).
  - Repeated `recoverLatePaidOrderWithStock()` calls are idempotent (`L744-L747`), and `InsufficientStockError` (`L813`) rolls back `tx`, preserving `payment_review`.

---

## Audit 3 — Razorpay Refund Webhooks: **PASS (Minor Hardening Recommended)**

- **Verified:**
  - Webhook HMAC signature is enforced (`processRazorpayWebhook`, [src/features/payments/service.ts:818](file:///d:/FEDONIX/fazcco/src/features/payments/service.ts#L818)).
  - Duplicate `processed` events return `{ received: true, duplicate: true }` (`L848`).
  - `applyVerifiedRefundOutcome()` ([L658-L746](file:///d:/FEDONIX/fazcco/src/features/payments/service.ts#L658-L746)) enforces `ref.status === "processed"` (`L666`), `notInArray(paymentRefunds.status, ["processed"])` (`L681`), `eq(payments.status, "captured")` (`L685`), and `inArray(paymentRefunds.status, ["pending", "uncertain"])` (`L726, L739`), preventing out-of-order `refund.failed` events from overwriting `"processed"`.
  - Webhook failures mark `payment_events.status = "failed"` for retry recovery.
- **Minor Hardening:** In `processRazorpayWebhook` (`L1065-L1085`), verify `refundEntity.payment_id` matches the linked `payments.providerPaymentId` before calling `applyVerifiedRefundOutcome`.

---

## Audit 4 — Uncertain Refund Reconciliation: **PASS**

- **Verified:**
  - `reconcileOrderPaymentAndRefunds()` ([src/features/payments/service.ts:751-855](file:///d:/FEDONIX/fazcco/src/features/payments/service.ts#L751-L855)) checks `fetchRazorpayRefund()` when `providerRefundId` is present, or `fetchRazorpayPaymentRefunds()` matching `notes?.refundPublicId === ref.publicId` (`L779-L784`) when `providerRefundId` is `NULL` after a timeout.
  - Matching by unique ULID `notes.refundPublicId` prevents mis-matching across multiple refund attempts on the same payment.
  - Also reconciles `authorized` / `created` payments via `fetchRazorpayOrderPayments()` without ever treating `authorized` as `captured`.

---

## Audit 5 — Inventory & Payment Integrity: **PASS**

- **Verified:**
  - Recovery (`admin-service.ts:750-757`) and refunds (`L911-L931`) require a verified `"captured"` payment with `paymentStatus === "paid"` and exact `amountPaise === order.totalPaise` and `currency === order.currency`.
  - `adminOrderRefundSchema` ([src/lib/validation/schemas.ts:504-510](file:///d:/FEDONIX/fazcco/src/lib/validation/schemas.ts#L504-L510)) accepts no client amount.
  - `inventory.onHand` decrements are atomic (`admin-service.ts:798-810`), ordered by `variantId ASC`, with `inventory_movements` in the same `tx`.
  - Guest orders remain fully supported.

---

## Audit 6 — Admin Security: **PASS**

- **Verified:**
  - `"orders:refund"` ([src/lib/auth/permissions.ts:6, 20, 34](file:///d:/FEDONIX/fazcco/src/lib/auth/permissions.ts#L6-L35)) is granted only to `super_admin` and `store_manager`, and excluded from `order_fulfillment`.
  - `/recover`, `/refund`, and `/reconcile` routes enforce `assertSameOrigin`, `requireAdminPermission`, `enforceRateLimit`, and Zod validation.
  - `refunds`, `paymentEvents`, and `investigationLogs` are exposed only via `getAdminOrderDetail()`, never in customer-facing APIs.
  - `PATCH /api/admin/orders/[orderNumber]/status` continues to block direct `"refunded"` and manual `"paid"` changes.

---

## Audit 7 — Test Quality: **NEEDS ATTENTION**

- **Existing Coverage (23 tests across 3 files):**
  - [src/features/orders/payment-recovery.test.ts](file:///d:/FEDONIX/fazcco/src/features/orders/payment-recovery.test.ts): Fulfillment recovery, idempotency, insufficient stock, rejection of `authorized`/`failed`/mismatched refunds, `X-Refund-Idempotency` reuse on timeout, `pending`/`failed` preservation, concurrent Fulfill vs. Refund.
  - [src/app/api/admin/orders/recovery-routes.test.ts](file:///d:/FEDONIX/fazcco/src/app/api/admin/orders/recovery-routes.test.ts): `orders:refund` RBAC, CSRF, `202` uncertain status, validation.
  - [src/features/payments/service.test.ts](file:///d:/FEDONIX/fazcco/src/features/payments/service.test.ts): `refund.processed` and `refund.failed` webhooks.
- **Missing Tests:**
  1. **Timeout where Razorpay actually succeeded (`uncertain` resolved via `fetchRazorpayPaymentRefunds`):** `payment-recovery.test.ts:386` mocked `[]`, so the positive match path (reconciling without a second `createRazorpayRefund` call) is not tested.
  2. **Concurrent duplicate `initiateAdminOrderRefund` calls:** No test runs two simultaneous refund requests to verify in-flight `"pending"` rejection.
  3. **DB failure after Razorpay `200 processed`:** No test simulates `applyVerifiedRefundOutcome` failing after provider success, followed by `/reconcile` or webhook recovery.
  4. **Out-of-order `refund.failed` after `refund.processed`:** Not tested (and mock `paymentRefunds` update in `service.test.ts` does not enforce `inArray(status, ["pending", "uncertain"])`).
  5. **Refund `amount`/`currency` mismatch** in `applyVerifiedRefundOutcome` (`payments/service.ts:668-670`).
  6. **Real DB `FOR UPDATE` integration tests** (unit mocks serialize promises in JS rather than testing TiDB/MySQL row locks).

---

## Audit 8 — Database & Migration Compatibility: **PASS**

- **Verified:** Stage 2 uses Stage 1's [drizzle/0001_lumpy_vance_astro.sql](file:///d:/FEDONIX/fazcco/drizzle/0001_lumpy_vance_astro.sql) (`payment_refunds`, `uq_payment_refunds_idempotency_key`, `uq_payment_refunds_provider_refund_id`, `idx_payment_refunds_order_status`, `idx_payment_refunds_status_updated`, `orders.status = 'payment_review'`) with no schema drift or additional migrations needed.

---

## Final Conclusion

**CONDITIONALLY APPROVED — specific corrections required:**

1. Reject concurrent second `initiateAdminOrderRefund` calls with `409 ConflictError` when an existing `payment_refunds` row is `"pending"` (`!isUncertain && !providerRefundId`) so a concurrent caller cannot overwrite `"pending"` to `"uncertain"`.
2. Verify `refundEntity.payment_id === payment.providerPaymentId` in `refund.processed` / `refund.failed` webhook handling.
3. Add the 5 missing unit tests (positive `uncertain` reconciliation via `fetchRazorpayPaymentRefunds`, concurrent duplicate refund requests, DB failure after provider refund success, out-of-order `refund.failed` after `refund.processed`, and refund amount/currency mismatch).
