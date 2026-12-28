# FAZCCO — Critical Payment Safety Implementation Plan (Final)

**Date:** 2026-12-28  
**Project:** `d:\FEDONIX\fazcco`  
**Status:** Design / Planning Only (No source code, database schema, or configuration modified)  
**Additional Infrastructure Cost:** ₹0/month  

---

## Change Summary (Latest Revision)

1. **Strict `authorized` vs `captured` Separation:** Only authoritative Razorpay `"captured"` payments transition `payments.status` to `"captured"` and `orders.paymentStatus` to `"paid"`. `"authorized"` payments remain recorded as `"authorized"` and are excluded from fulfillment, `payment_review` paid-order recovery, and refunds.
2. **Mandatory Payment & Amount Validation:** Added explicit 6-point verification (`providerPaymentId`, `providerOrderId`, `amountPaise`, `currency`, internal `orderId`, and `"captured"` status) before recording any capture; mismatches are rejected and flagged for investigation without confirming or marking paid.
3. **Strict Refund Eligibility:** Refunds are permitted **only** for verified `"captured"` payments with matching amount/order (`orders.paymentStatus === "paid"`), never for `"authorized"`, `"failed"`, or mismatched payments.
4. **Category-Specific Reconciliation:** Defined separate reconciliation rules for `authorized`, `captured`, `failed`, and `refund` states.
5. **Expanded State & Webhook Ordering Table:** Distinguished `authorized`, `captured`, `payment_review`, `confirmed`, `refund pending`, `refund uncertain`, `refunded`, and `failed`, including out-of-order webhook scenarios.

---

## 1. Current Failure Analysis

1. **Coupled Transaction Causes Captured Payment Loss (`verifyRazorpayPaymentForOrder` & `processRazorpayWebhook`):**
   - Payment capture and `commitOrderReservationsInTx()` execute inside one `withTransaction`. Expiry (`res.expiresAt <= now`) or prior cancellation (`order.status === "cancelled"`) throws `ConflictError` (`409`) and rolls back the captured payment.
2. **Webhook Retry Drop (`payment_events`):**
   - `payment_events` is inserted outside `withTransaction`. On rollback, `payment_events` remains committed with `processedAt = NULL`, causing all Razorpay retries to return `200 { received: true, duplicate: true }` without processing.
3. **`authorized` Treated Like `captured` (`payments/service.ts:193`):**
   - `verifyRazorpayPaymentForOrder` currently accepts `rzpPayment.status === "authorized"` as sufficient to mark `orders.paymentStatus = "paid"` and `orders.status = "confirmed"`.
4. **No Refund, Reconciliation, or Admin Recovery Path:**
   - No Razorpay refund API exists; `assertPhase34AdminTransition` blocks `"refunded"`.

---

## 2. Proposed Architecture

### Core Principle: Strict Verification + Decoupled Capture & Inventory Commit

1. **Mandatory 6-Point Payment Validation (Before Any Capture/Authorization Write):**
   - Verify HMAC signature (`verifyRazorpayCheckoutSignature` or `verifyRazorpayWebhookSignature`).
   - Verify all 6 invariants against the authoritative Razorpay payment entity and DB `orders` + `payments` rows:
     1. `providerPaymentId` (`rzpPayment.id`) is non-empty.
     2. `rzpPayment.order_id` matches `payments.providerOrderId` and `payments.orderId === order.id`.
     3. `rzpPayment.amount === order.totalPaise` (exact integer paise match).
     4. `rzpPayment.currency === order.currency` (`"INR"`).
     5. Payment belongs to the expected internal order.
     6. Status is genuinely `"captured"` (for capture) or `"authorized"` (for authorization).
   - **On Mismatch:** Abort capture/confirmation immediately. Record `payment_events.status = "failed"` with sanitized `lastError = "PAYMENT_MISMATCH_INVESTIGATION"` and append an `order_status_history` investigation note (`actorType: "system"`). Never set `payments.status = "captured"`, `orders.paymentStatus = "paid"`, or `orders.status = "confirmed"`.

2. **Authorized-Only Handling (Non-Paid State):**
   - When Razorpay reports `status === "authorized"` (via `verify` or `payment.authorized` webhook):
     - Monotonically record `payments.status = "authorized"` and `orders.paymentStatus = "authorized"` **only if** current status is `"created"` / `"pending"` (never downgrade `"captured"` or `"refunded"`).
     - Do **not** commit inventory, do **not** confirm the order, do **not** escalate to `payment_review`, and do **not** allow fulfillment or refund.
     - If the 20-minute reservation expires while `"authorized"`, `releaseExpiredReservations` may release the reservation (`orders.status = "cancelled"`), keeping `payments.status = "authorized"` / `orders.paymentStatus = "authorized"` outside the paid-order recovery workflow until Razorpay either captures (`payment.captured` → enters 2-phase capture) or voids/fails (`payment.failed` → `"failed"`).

3. **Tx 1 — Durable Payment Capture (`recordVerifiedCaptureInTx`):**
   - Runs **only** when all 6 validations pass and `rzpPayment.status === "captured"`.
   - Locks `orders` and `payments` (`FOR UPDATE`), monotonically sets `payments.status = "captured"`, `providerPaymentId`, `capturedAt`, and `orders.paymentStatus = "paid"`.

4. **Tx 2 — Inventory Commit or `payment_review` Escalation (`finalizeOrderAfterCaptureInTx`):**
   - Locks `orders` (`FOR UPDATE`).
   - If `order.status === "confirmed"` (or later fulfillment state) or `"refunded"`, returns idempotently.
   - If `order.status === "pending_payment"`, attempts `commitOrderReservationsInTx()`:
     - Success → `orders.status = "confirmed"`.
     - `ConflictError` (expired/missing reservation) → `orders.status = "payment_review"`, releases any still-active expired reservations (`releaseOrderReservationsInTx(..., "expired")`), logs `order_status_history`.
   - If `order.status === "cancelled"` → `orders.status = "payment_review"`, logs `order_status_history`.

---

## 3. Exact Affected Files

- **Schema & Migrations:** `src/lib/db/schema/commerce.ts`, `src/lib/db/schema/index.ts`, `drizzle/0001_*.sql`
- **Permissions:** `src/lib/auth/permissions.ts` (`"orders:refund"`)
- **Razorpay & Payments:** `src/lib/razorpay.ts`, `src/features/payments/service.ts`
- **Cron & Schedule:** `src/app/api/jobs/reconcile-payments/route.ts` *(new)*, `vercel.json` (`45 2 * * *`)
- **Orders & Admin UI:** `src/features/orders/status-machine.ts`, `src/features/orders/admin-service.ts`, `src/app/api/admin/orders/[orderNumber]/{recover,refund,reconcile}/route.ts` *(new)*, `src/features/orders/components/{order-badges,admin-order-detail}.tsx`, `src/features/checkout/payment-result.tsx`

---

## 4. Database Migration Requirements

1. **`orders`:** Extend `status` enum to include `"payment_review"`. (`orders.paymentStatus` already includes `"authorized"` in `PAYMENT_STATUS_VALUES`).
2. **`payments`:** Add `captured_at` (`utcDatetime("captured_at")`).
3. **`payment_events`:** Add `status` (`received | processing | processed | failed`), `attempts`, `locked_at`, `last_error` (`varchar(255)`), and `idx_payment_events_status_locked(status, locked_at)`. Backfill `processed_at IS NOT NULL` → `status = 'processed'`.
4. **`payment_refunds` (new table — full refunds only):** `id`, `public_id` (unique), `order_id` (FK), `payment_id` (FK), `provider`, `provider_refund_id` (unique), `idempotency_key` (unique `fzc_ref_<ULID>`), `request_payload_json`, `amount_paise`, `currency`, `reason`, `status` (`pending | uncertain | processed | failed`), `failure_reason`, `initiated_by_admin_id`, `last_reconciled_at`, `created_at`, `updated_at`.

---

## 5. Final Payment, Order & Refund State Transition Table

| Scenario / Event | `payments.status` | `orders.paymentStatus` | `orders.status` | `payment_refunds.status` | Inventory Action |
|---|---|---|---|---|---|
| `payment.authorized` (normal) | `created` → `authorized` | `pending` → `authorized` | `pending_payment` *(unchanged)* | — | Reservation stays `active` until capture or expiry |
| `payment.authorized` after `captured` (out-of-order) | `captured` *(monotonic, no downgrade)* | `paid` *(no downgrade)* | `confirmed` / `payment_review` *(unchanged)* | — | Unchanged |
| `payment.captured` / `order.paid` (valid reservation) | `created`/`authorized` → `captured` | `pending`/`authorized` → `paid` | `pending_payment` → `confirmed` | — | `active` → `committed` |
| `payment.captured` after expiry / `cancelled` | `created`/`authorized`/`failed` → `captured` | `pending`/`authorized`/`failed` → `paid` | `pending_payment`/`cancelled` → `payment_review` | — | Active expired res → `expired`; no commit |
| Amount / Order / Currency mismatch | Unchanged *(not captured)* | Unchanged *(not paid)* | Unchanged *(flagged in history)* | — | Unchanged; refund & fulfill blocked |
| `payment.failed` (before capture) | `created`/`authorized` → `failed` | `pending`/`authorized` → `failed` | `pending_payment` *(TTL handles cancel)* | — | Unchanged |
| `payment.failed` after `captured` (out-of-order) | `captured` *(no downgrade)* | `paid` *(no downgrade)* | `confirmed` / `payment_review` *(unchanged)* | — | Unchanged |
| Admin Fulfill (`payment_review`) | `captured` | `paid` | `payment_review` → `confirmed` | Blocked if `pending`/`uncertain`/`processed` | Atomic `onHand -qty` (`WHERE on_hand - reserved >= qty`) |
| Admin Refund Initiated (API `pending`) | `captured` *(unchanged)* | `paid` *(unchanged)* | `payment_review` / `confirmed` / `cancelled` *(unchanged)* | `pending` | Unchanged |
| Refund API Timeout / 5xx / 409 | `captured` *(unchanged)* | `paid` *(unchanged)* | Unchanged | `uncertain` | Unchanged; Fulfill blocked |
| Refund Confirmed (`processed` / `refund.processed`) | `captured` → `refunded` | `paid` → `refunded` | `*` → `refunded` | `processed` | `released` if active; unchanged if committed |
| Refund Failed (4xx / `refund.failed`) | `captured` *(preserved)* | `paid` *(preserved)* | Unchanged | `failed` | Unchanged; admin may retry with new key |

---

## 6. Refund Safety & Idempotency (`X-Refund-Idempotency`)

1. **Strict Eligibility Guard:** `initiateAdminOrderRefund()` verifies inside `FOR UPDATE` transaction:
   - `payments.status === "captured"` and `payments.providerPaymentId` is non-empty.
   - `orders.paymentStatus === "paid"`.
   - `payments.amountPaise === order.totalPaise` and `payments.currency === order.currency` (full-refund-only enforced).
   - Rejects (`409 ConflictError`) any `"authorized"`, `"failed"`, `"created"`, or mismatched payment.
2. **Idempotency Header & Key:**
   - Uses **`X-Refund-Idempotency`** header with `fzc_ref_${publicId}` (34 chars, `[A-Za-z0-9_-]`, `>= 10` chars).
   - Persists `idempotencyKey` and `requestPayloadJson` before calling Razorpay; retries of the same attempt reuse the exact same header and byte-identical JSON body.
   - Timeouts/5xx/409 set `payment_refunds.status = "uncertain"` (never generating a new key) until reconciled. Only a confirmed `failed` refund allows creating a new `payment_refunds` row with a new key.

---

## 7. Reconciliation Strategy (Category-Specific, ₹0 Cost)

Both **lazy reconciliation** (on `AdminOrderDetail` load, pre-Fulfill/pre-Refund guard, manual `/reconcile`) and the **daily cron** (`GET/POST /api/jobs/reconcile-payments` at `45 2 * * *`, `limit: 20` per category) apply distinct rules per state:

1. **Authorized Payments (`payments.status === "authorized"`):**
   - Query `fetchRazorpayPayment` / `fetchRazorpayOrderPayments`.
   - If Razorpay reports `"captured"` (and 6-point validation passes) → run Tx 1 + Tx 2.
   - If Razorpay reports `"failed"` or `"refunded"` (auto-voided) → set `payments.status = "failed"`, `orders.paymentStatus = "failed"` (never `"paid"`).
   - If still `"authorized"` → keep `"authorized"`; **never** treat as `"captured"` or `"paid"`.
2. **Captured Payments (`payments.status === "captured"` with `orders.status IN ('pending_payment', 'cancelled')`):**
   - Run Tx 2 (`commitOrderReservationsInTx` → `"confirmed"`, or escalate to `"payment_review"`).
3. **Failed Payments (`payments.status === "failed"`):**
   - Remain `"failed"` unless Razorpay API/webhook provides a valid `"captured"` payment for the same `providerOrderId` passing 6-point validation.
4. **Refunded / Pending / Uncertain Refunds (`payment_refunds.status IN ('pending', 'uncertain')`):**
   - Query `fetchRazorpayRefund` / `fetchRazorpayPaymentRefunds`. Reconcile `"processed"` → mark `payments`/`orders` `"refunded"`, or `"failed"` → preserve `"captured"`/`"paid"` for retry.
5. **Stuck/Failed Webhooks (`payment_events`):**
   - Re-claim `failed` (`attempts < 5`) or expired `processing` (`locked_at <= now - 5m`) events using stored `payloadJson` and sanitized `lastError`.

---

## 8. Concurrency & Test Plan

- **Admin Concurrency:** `recoverLatePaidOrderWithStock()` and `initiateAdminOrderRefund()` lock `orders` and `payment_refunds` with `FOR UPDATE`. Any `pending`, `uncertain`, or `processed` refund blocks fulfillment (`409`).
- **Tests (Mocked DB & Razorpay `fetch`, zero real transactions):**
  1. `authorized` payment stays `"authorized"` (not `"paid"`, cannot be fulfilled or refunded); `payment.captured` later upgrades it to `"captured"`/`"paid"`.
  2. Out-of-order `payment.authorized` after `payment.captured` (and `payment.failed` after `payment.captured`) does not downgrade `"captured"`/`"paid"`.
  3. Amount/order/currency mismatch is rejected and flagged without confirming or marking paid.
  4. Late `captured` payment escalates to `"payment_review"` without losing `payments.status = "captured"`.
  5. Refund rejected (`409`) for `"authorized"`, `"failed"`, or mismatched payments; `"pending"`/`"uncertain"` refunds keep `orders.paymentStatus = "paid"` until `"processed"`.
  6. `X-Refund-Idempotency` reuse on timeout/retry, `uncertain` reconciliation, `failed` retry with new key, and concurrent Fulfill vs. Refund `FOR UPDATE` mutual exclusion.
  7. Webhook lease recovery (`failed` and expired `processing`) + sanitized `lastError`.

---

## 9. Unresolved Risks

1. **Razorpay Auto-Capture vs. Manual Capture Settings:** Assumes Razorpay account uses `payment_capture: 1` (already set in `src/lib/razorpay.ts:55`); if manual capture is ever enabled, `"authorized"` orders will wait in `"pending_payment"`/`"cancelled"` until captured in Razorpay Dashboard.
2. **Razorpay Dashboard Webhook Events:** Must enable `payment.authorized`, `payment.captured`, `order.paid`, `payment.failed`, `refund.processed`, and `refund.failed`.
3. **Partial Refunds:** Explicitly unsupported in this phase; full-refund-only is enforced.
