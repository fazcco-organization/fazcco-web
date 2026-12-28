# FAZCCO — Payment Safety Stage 2 Implementation Report

**Date:** 2026-12-28  
**Scope:** Stage 2 — Administrative Payment Recovery & Full Refund Workflow  
**Stage 3 / Reconciliation Cron Status:** Not started (as instructed)  

---

## 1. Implemented Functionality

### Admin Payment Investigation & Recovery UI
- [src/features/orders/admin-service.ts](file:///d:/FEDONIX/fazcco/src/features/orders/admin-service.ts): Extended `AdminOrderDetailDto` and `getAdminOrderDetail()` to load:
  - `refunds` (`payment_refunds` records with `publicId`, `providerRefundId`, `amountPaise`, `status`, `reason`, `failureReason`).
  - `paymentEvents` (`payment_events` webhook status, attempt count, and sanitized `lastError`).
  - `investigationLogs` (admin-only `audit_logs` entries for `payment.mismatch_detected`, `order.late_payment_recovered`, `order.refund_initiated`, `order.refund_uncertain`, `order.refund_processed`, `order.payment_reconciled`).
  - `itemAvailability` (live `inventory` `onHand`, `reserved`, and `available` per SKU).
- [src/features/orders/components/admin-order-detail.tsx](file:///d:/FEDONIX/fazcco/src/features/orders/components/admin-order-detail.tsx) & [src/app/admin/(protected)/orders/[orderNumber]/page.tsx](file:///d:/FEDONIX/fazcco/src/app/admin/(protected)/orders/[orderNumber]/page.tsx): Added the **Payment Recovery & Refunds** panel and **Gateway Events & Investigation** section, gated by `canWrite` and `canRefund`.

### Fulfillment Recovery (`recoverLatePaidOrderWithStock`)
- Acquires `FOR UPDATE` row locks on `orders` and `payment_refunds`.
- Idempotent when order is already `confirmed` + `paid` (never decrements inventory twice).
- Requires `order.status === "payment_review"` and `order.paymentStatus === "paid"` plus a verified `"captured"` payment matching `order.totalPaise`.
- Blocks (`409 ConflictError`) if any `payment_refunds` row is `pending`, `uncertain`, or `processed`.
- Atomically decrements `inventory.onHand` (`WHERE on_hand - reserved >= qty`, sorted by `variantId ASC`), logs `inventory_movements`, transitions `payment_review -> confirmed`, and records `order_status_history` + `audit_logs`. Preserves `payment_review` on `InsufficientStockError`.

### Full Refund Workflow (`initiateAdminOrderRefund`) & Razorpay Client
- [src/lib/razorpay.ts](file:///d:/FEDONIX/fazcco/src/lib/razorpay.ts):
  - Added `AbortSignal.timeout(15_000)` to all Razorpay `fetch` calls.
  - Added `createRazorpayRefund()` using **`X-Refund-Idempotency`** header, `fetchRazorpayRefund()`, `fetchRazorpayPaymentRefunds()`, and `fetchRazorpayOrderPayments()`.
  - Distinguishes `RazorpayUncertainError` (timeout / network / 5xx / 409) from `RazorpayRefundRejectedError` (confirmed 4xx rejection).
- Full-refund-only (`amountPaise === order.totalPaise === payment.amountPaise`); client-supplied amounts are never accepted.
- Rejects (`409`) refunds for `authorized`-only, `failed`, `created`, or mismatched payments.
- Persists `payment_refunds` (`status = "pending"`, `idempotencyKey = "fzc_ref_<ULID>"`, `requestPayloadJson`) **before** calling Razorpay.
- Reuses exact `idempotencyKey` and `requestPayloadJson` on `pending`/`uncertain` retries (reconciling via `fetchRazorpayPaymentRefunds` first for `uncertain` rows). Only a confirmed `failed` attempt permits creating a new refund key.
- Only a verified `status === "processed"` refund marks `payments.status = "refunded"` and `orders.paymentStatus = "refunded"` / `orders.status = "refunded"`.
- [src/features/payments/service.ts](file:///d:/FEDONIX/fazcco/src/features/payments/service.ts): Added `applyVerifiedRefundOutcome()`, `reconcileOrderPaymentAndRefunds()`, and idempotent `refund.processed` / `refund.failed` webhook handling.

---

## 2. Database Changes & Migration Details

- **No new migration required in Stage 2:** All required tables and columns (`orders.status = 'payment_review'`, `payment_refunds`, `uq_payment_refunds_idempotency_key`, `uq_payment_refunds_provider_refund_id`, `payment_events` state columns) were already created in Stage 1 ([drizzle/0001_lumpy_vance_astro.sql](file:///d:/FEDONIX/fazcco/drizzle/0001_lumpy_vance_astro.sql)).
- Migration has **not** been applied to production.

---

## 3. API Routes & Permission Changes

- **Permissions ([src/lib/auth/permissions.ts](file:///d:/FEDONIX/fazcco/src/lib/auth/permissions.ts)):**
  - Added `"orders:refund"` to `ADMIN_PERMISSIONS`.
  - Granted to `super_admin` and `store_manager`; **excluded** from `order_fulfillment`.
- **New Admin API Routes (all enforce `assertSameOrigin`, RBAC, Zod validation, `enforceRateLimit`, and audit logging):**
  - `POST /api/admin/orders/[orderNumber]/recover` ([route.ts](file:///d:/FEDONIX/fazcco/src/app/api/admin/orders/%5BorderNumber%5D/recover/route.ts)) — Requires `orders:write`, rate-limited (`20/min`).
  - `POST /api/admin/orders/[orderNumber]/refund` ([route.ts](file:///d:/FEDONIX/fazcco/src/app/api/admin/orders/%5BorderNumber%5D/refund/route.ts)) — Requires `orders:refund`, rate-limited (`10/min`), returns `202` when refund outcome is `uncertain`.
  - `POST /api/admin/orders/[orderNumber]/reconcile` ([route.ts](file:///d:/FEDONIX/fazcco/src/app/api/admin/orders/%5BorderNumber%5D/reconcile/route.ts)) — Requires `orders:write`, rate-limited (`20/min`).
- **Generic Status Route Protection:** `PATCH /api/admin/orders/[orderNumber]/status` continues blocking direct `"refunded"` transitions (`assertPhase34AdminTransition`) and manually marking orders `"paid"`.

---

## 4. Concurrency & Failure Handling

- **Fulfill vs. Refund Mutual Exclusion:** Both `recoverLatePaidOrderWithStock()` and `initiateAdminOrderRefund()` lock `orders` and `payment_refunds` with `FOR UPDATE`. Additionally, `initiateAdminOrderRefund()` accepts `expectedStatus` (passed by `AdminOrderDetail` as `order.status`), so a concurrent Fulfill (`payment_review -> confirmed`) causes the competing Refund to fail cleanly with `409 ConflictError`, and an in-flight `pending`/`uncertain`/`processed` refund blocks Fulfill with `409 ConflictError`.
- **Customer Isolation:** `investigationLogs`, `paymentEvents`, and `paymentRefunds` are only exposed in `getAdminOrderDetail()`, never in customer-facing `/api/orders/*`, `/api/account/*`, or `hydrateOrderDetail()`.

---

## 5. Tests & Verification Results

- **Focused Stage 2 Tests (`src/features/orders/payment-recovery.test.ts`, `src/app/api/admin/orders/recovery-routes.test.ts`, `src/features/payments/service.test.ts`):**
  - **3 test files passed, 23 tests passed** (covering fulfillment recovery, idempotency, insufficient stock preservation, authorized/failed/mismatched refund rejection, `X-Refund-Idempotency` reuse on `uncertain` timeouts, `pending`/`failed` state preservation, concurrent Fulfill vs. Refund mutual exclusion, `orders:refund` RBAC, CSRF, and `refund.processed` / `refund.failed` webhooks).
- **Full Unit Test Suite (`pnpm test`):** **59 files, 275 tests passed**.
- **TypeScript (`pnpm typecheck`):** Passed (exit code `0`).
- **ESLint (`pnpm lint`):** Passed (exit code `0`, 0 errors, 0 warnings).
- **Production Build (`pnpm build`):** Passed (exit code `0`, 53/53 static pages generated, all 3 new admin routes compiled).

---

## 6. Remaining Risks & Limitations

1. **Daily Reconciliation Cron Deferred (Stage 3):** On-demand reconciliation (`/reconcile`) and webhook handlers (`refund.processed` / `refund.failed`) are active, but the scheduled `/api/jobs/reconcile-payments` cron job is intentionally deferred to Stage 3.
2. **Database Migration Pending:** `drizzle/0001_lumpy_vance_astro.sql` must be applied via `pnpm db:migrate` before deploying Stage 2 to staging/production.

---

## 7. Readiness for Independent Audit

**YES — Stage 2 is complete, verified, and ready for independent audit.**
