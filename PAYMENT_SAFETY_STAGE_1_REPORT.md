# FAZCCO — Payment Safety Stage 1 Implementation Report

**Date:** 2026-12-28  
**Scope:** Stage 1 — Database Migration & Durable Payment Capture  
**Production DB Status:** Migration SQL generated only; **not** executed against production.  

---

## 1. Migration Details

Generated via `pnpm db:generate` from [src/lib/db/schema/commerce.ts](file:///d:/FEDONIX/fazcco/src/lib/db/schema/commerce.ts):

- **Migration File:** [drizzle/0001_lumpy_vance_astro.sql](file:///d:/FEDONIX/fazcco/drizzle/0001_lumpy_vance_astro.sql)
- **Journal:** [drizzle/meta/_journal.json](file:///d:/FEDONIX/fazcco/drizzle/meta/_journal.json) (`idx: 1`, `0001_lumpy_vance_astro`)
- **Additive Changes:**
  1. `orders.status`, `order_status_history.from_status`, `order_status_history.to_status`: extended enum with `'payment_review'`.
  2. `payments`: added `captured_at datetime(3)`.
  3. `payment_events`: added `status enum('received','processing','processed','failed') NOT NULL DEFAULT 'received'`, `attempts int unsigned NOT NULL DEFAULT 0`, `locked_at datetime(3)`, `last_error varchar(255)`, index `idx_payment_events_status_locked (status, locked_at)`, and backfill `UPDATE payment_events SET status = 'processed' WHERE processed_at IS NOT NULL`.
  4. `payment_refunds` (new table): `id`, `public_id` (unique), `order_id` (FK `orders.id` restrict), `payment_id` (FK `payments.id` restrict), `provider`, `provider_refund_id` (unique `uq_payment_refunds_provider_refund_id`), `idempotency_key` (unique `uq_payment_refunds_idempotency_key`), `request_payload_json`, `amount_paise`, `currency`, `reason`, `status enum('pending','uncertain','processed','failed')`, `failure_reason`, `initiated_by_admin_id` (FK `admin_users.id` set null), `last_reconciled_at`, `created_at`, `updated_at`, plus indexes `idx_payment_refunds_order_status` and `idx_payment_refunds_status_updated`.

---

## 2. Files Changed

- [src/lib/db/schema/commerce.ts](file:///d:/FEDONIX/fazcco/src/lib/db/schema/commerce.ts) — Stage 1 schema additions (`payment_review`, `capturedAt`, `paymentEvents` state fields, `paymentRefunds` table).
- [drizzle/0001_lumpy_vance_astro.sql](file:///d:/FEDONIX/fazcco/drizzle/0001_lumpy_vance_astro.sql) & [drizzle/meta/0001_snapshot.json](file:///d:/FEDONIX/fazcco/drizzle/meta/0001_snapshot.json) & [drizzle/meta/_journal.json](file:///d:/FEDONIX/fazcco/drizzle/meta/_journal.json) — Generated migration and snapshot.
- [src/features/payments/service.ts](file:///d:/FEDONIX/fazcco/src/features/payments/service.ts) — 6-point payment validation, strict `authorized` vs `captured` separation, 2-phase durable capture (`recordCapturedPaymentAndFinalizeOrder`), `payment_events` lease-based claim/retry state machine, and sanitized `lastError`.
- [src/features/inventory/service.ts](file:///d:/FEDONIX/fazcco/src/features/inventory/service.ts) — Preserved `orders.paymentStatus = "authorized"` when cancelling an expired `pending_payment` order.
- [src/features/orders/status-machine.ts](file:///d:/FEDONIX/fazcco/src/features/orders/status-machine.ts) — Added `payment_review: ["confirmed", "refunded"]`.
- [src/features/orders/components/order-badges.tsx](file:///d:/FEDONIX/fazcco/src/features/orders/components/order-badges.tsx) — Styled `payment_review` badge as `"gold"`.
- [src/features/payments/service.test.ts](file:///d:/FEDONIX/fazcco/src/features/payments/service.test.ts) — Expanded to 11 unit tests covering all Stage 1 scenarios.

*(No Stage 2 admin refund endpoints, UI recovery actions, or reconciliation cron were implemented.)*

---

## 3. Transaction Boundaries

1. **6-Point Pre-Capture Validation (`validatePaymentMatch`):**
   - Verifies `providerPaymentId`, `providerOrderId === payment.providerOrderId`, `payment.orderId === order.id`, `amount === order.totalPaise`, `currency === order.currency`, and no conflicting `providerPaymentId` on an already-captured payment.
   - Mismatches are rejected (`ConflictError`) and recorded in `order_status_history` for investigation without marking `payments` as `"captured"` or `orders` as `"paid"`/`"confirmed"`.
2. **Tx 1 — Durable Payment Capture (`recordCapturedPaymentAndFinalizeOrder`):**
   - Runs in its own `withTransaction` when Razorpay status is `"captured"`.
   - Monotonically updates `payments` (`status = 'captured'`, `providerPaymentId`, `capturedAt`) and `orders` (`paymentStatus = 'paid'`), never downgrading `"captured"` / `"paid"` / `"refunded"`.
   - Commits independently of inventory reservation validity.
3. **Tx 2 — Inventory Commitment or `payment_review` Escalation:**
   - Runs in a separate `withTransaction`.
   - Calls `commitOrderReservationsInTx()` for `pending_payment` orders.
   - If `commitOrderReservationsInTx()` throws `ConflictError` (expired/missing reservation) or `order.status === "cancelled"`, transitions `orders.status` to `"payment_review"`, releases any remaining active expired reservations (`releaseOrderReservationsInTx`), and records `order_status_history`.
4. **Authorized-Only Payments (`recordAuthorizedPaymentInTx`):**
   - Records `payments.status = "authorized"` and `orders.paymentStatus = "authorized"` monotonically without committing inventory, confirming the order, or entering `payment_review`.
5. **Webhook State Machine (`processRazorpayWebhook`):**
   - Inserts `payment_events` (`status: "received"`), claims an atomic 5-minute lease (`status = "processing"`), marks `"processed"` on success, or marks `"failed"` with sanitized `lastError` on error so Razorpay retries are never silently dropped.

---

## 4. Payment State Transitions Implemented

| Event / Condition | `payments.status` | `orders.paymentStatus` | `orders.status` |
|---|---|---|---|
| Normal `captured` + valid reservation | `created`/`authorized` → `captured` | `pending`/`authorized` → `paid` | `pending_payment` → `confirmed` |
| Late `captured` + expired reservation / `cancelled` order | `*` → `captured` | `*` → `paid` | `pending_payment`/`cancelled` → `payment_review` |
| `authorized`-only payment | `created` → `authorized` | `pending` → `authorized` | `pending_payment` *(unchanged)* |
| Out-of-order `payment.authorized` / `payment.failed` after `captured` | `captured` *(preserved)* | `paid` *(preserved)* | `confirmed` / `payment_review` *(preserved)* |
| Amount / Currency / Order ID mismatch | Unchanged | Unchanged | Unchanged *(flagged in `order_status_history`)* |

---

## 5. Test, Build, Lint & Typecheck Results

- **Focused Stage 1 Tests (`src/features/payments/service.test.ts`, `status-machine.test.ts`, `admin-orders-ui.test.ts`):** 3 files, 19 tests passed.
- **Full Unit Test Suite (`pnpm test`):** 57 files, 263 tests passed.
- **TypeScript (`pnpm typecheck`):** Passed (exit code `0`).
- **ESLint (`pnpm lint`):** Passed with 0 errors and 0 warnings (after removing unused `ne` import).
- **Production Build (`pnpm build`):** Passed (exit code `0`, 53/53 static pages generated).

---

## 6. Manual Verification Steps (Before Stage 2 / Production Deploy)

1. Review [drizzle/0001_lumpy_vance_astro.sql](file:///d:/FEDONIX/fazcco/drizzle/0001_lumpy_vance_astro.sql) before running `pnpm db:migrate` against staging/production.
2. Confirm `payment.authorized`, `payment.captured`, `order.paid`, and `payment.failed` are enabled in the Razorpay Dashboard webhook configuration.
3. Verify existing orders with `payment_events.processed_at IS NOT NULL` receive `status = 'processed'` after migration.

---

## 7. Remaining Risks (Addressed in Stage 2)

1. **Admin Recovery & Refund UI/Endpoints:** Orders in `payment_review` are durably preserved and visible, but the admin Fulfill (`recover`), Refund (`refund` with `X-Refund-Idempotency`), and daily reconciliation cron (`/api/jobs/reconcile-payments`) are deferred to Stage 2.
2. **Payment Mismatch Visibility:** Mismatched payments are logged in `order_status_history` and `payment_events.last_error`; Stage 2 will surface `payment_review` and mismatch alerts prominently in `/admin/orders`.
