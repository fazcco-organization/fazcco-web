# FAZCCO — Payment Safety Stage 2 Final Independent Audit

**Date:** 2026-12-28  
**Scope:** Strict read-only final independent audit of Payment Safety Stage 2 (including Stage 2 Corrective Pass)  
**Stage 3 Status:** Not started  
**Production Migrations:** Not applied  

---

## Audit 1 — Refund Claim/Lease Safety: **PASS (1 Non-Blocking Fencing Note)**

- **Inspected:** [src/lib/db/schema/commerce.ts:310-335](file:///d:/FEDONIX/fazcco/src/lib/db/schema/commerce.ts#L310-L335), [drizzle/0002_chilly_sunset_bain.sql](file:///d:/FEDONIX/fazcco/drizzle/0002_chilly_sunset_bain.sql), [src/features/orders/admin-service.ts:885-1155](file:///d:/FEDONIX/fazcco/src/features/orders/admin-service.ts#L885-L1155).
- **Verified:**
  1. **Atomic cross-instance claim:** New attempts insert `payment_refunds` with `status = "pending"` and `lockedAt = now` inside `withTransaction` holding `FOR UPDATE` on `orders`, `payments`, and `payment_refunds` (`admin-service.ts:896-1025`). Expired leases / `uncertain` rows use conditional `UPDATE ... WHERE id = ? AND status IN ('pending', 'uncertain') AND (locked_at IS NULL OR locked_at <= leaseExpiredAt)` checking `affectedRows === 1` (`L967-L995`).
  2. **Active lease protection:** While `lockedAt > now - 2 min`, competing requests return `{ order, refundStatus: inFlight.status }` (`L950-L964, L1043-L1048`) without calling Razorpay.
  3. **Expired lease reconciliation:** Expired `pending` leases and `uncertain` rows both set `isUncertain: true` (`L1005`), forcing `fetchRazorpayRefund` / `fetchRazorpayPaymentRefunds` reconciliation (`L1051-L1058`) before calling `createRazorpayRefund` with the **exact same** `X-Refund-Idempotency` key and `requestPayloadJson` (`L1060-L1065`).
  4. **Stale worker vs. `"processed"`:** If Worker 2 completes `"processed"`, a late Worker 1 cannot overwrite `"processed"` because `applyVerifiedRefundOutcome` checks `notInArray(paymentRefunds.status, ["processed"])` (`payments/service.ts:681`) and `admin-service.ts:1098, 1126` checks `inArray(paymentRefunds.status, ["pending", "uncertain"])`.
  5. **DB failure after provider success:** `lockedAt` is cleared in the `catch` cleanup (`admin-service.ts:1132-1135`) and `payment_refunds` remains `"pending"` with original `idempotencyKey` for reconciliation.
- **Minor Fencing Note (Non-Blocking):** If Worker 1's Razorpay call times out *after* Worker 2 has already claimed an expired lease (`lockedAt = T1`) and while Worker 2 is still in-flight, Worker 1's `uncertain` update (`L1095-L1098`) sets `lockedAt: null` without fencing on `eq(paymentRefunds.lockedAt, claimedAt)`. Even in this rare window, `isUncertain: true` + `X-Refund-Idempotency` prevents any duplicate Razorpay refund, though adding `eq(paymentRefunds.lockedAt, prepared.claimedAt)` in a future cleanup would fence stale lease-clearing completely.

---

## Audit 2 — Refund Webhook Integrity: **PASS**

- **Inspected:** [src/features/payments/service.ts:658-746, 818, 1056-1145](file:///d:/FEDONIX/fazcco/src/features/payments/service.ts#L1056-L1145).
- **Verified:**
  - HMAC signature verified via `verifyRazorpayWebhookSignature` (`L818`).
  - Lookup by `providerRefundId` with fallback to `notes.refundPublicId` (`L1061-L1072`).
  - `refundEntity.payment_id` validated against `payments.providerPaymentId` when supplied (`L1086-L1104`); mismatches write sanitized evidence to admin-only `audit_logs` (`refund_payment_id_mismatch`), leave all payment/refund/order state unchanged, and throw `ConflictError`. Omitted `payment_id` preserves compatibility (`L1113`).
  - `applyVerifiedRefundOutcome` validates `amount` and `currency` (`L668-L670`), ignores duplicate `processed` events (`L848`), and guards against out-of-order `refund.failed` regressing `"processed"` (`L681, L726`).

---

## Audit 3 — Uncertain Refund Recovery: **PASS**

- **Inspected:** `reconcileOrderPaymentAndRefunds()` ([src/features/payments/service.ts:751-855](file:///d:/FEDONIX/fazcco/src/features/payments/service.ts#L751-L855)) and `initiateAdminOrderRefund()` ([admin-service.ts:1051-1065](file:///d:/FEDONIX/fazcco/src/features/orders/admin-service.ts#L1051-L1065)).
- **Verified:**
  - Matches by `fetchRazorpayRefund(providerRefundId)` when ID is known, or `fetchRazorpayPaymentRefunds(providerPaymentId)` filtered by unique ULID `notes?.refundPublicId === ref.publicId` (`L779-L784`) when `providerRefundId` is `NULL`.
  - Multiple refund attempts on the same payment (e.g. after a confirmed `failed` attempt) have distinct `publicId` ULIDs, preventing mis-matching.
  - Missing provider refunds keep `"uncertain"` / update `lastReconciledAt` without creating a second refund key.

---

## Audit 4 — Fulfillment / Refund Mutual Exclusion: **PASS**

- **Inspected:** `recoverLatePaidOrderWithStock()` ([admin-service.ts:720-880](file:///d:/FEDONIX/fazcco/src/features/orders/admin-service.ts#L720-L880)) and `initiateAdminOrderRefund()` ([L885-L1155](file:///d:/FEDONIX/fazcco/src/features/orders/admin-service.ts#L885-L1155)).
- **Verified:**
  - Both lock `orders` (`.for("update")`) and `payment_refunds` (`.for("update")`) in the same order (`orders` → `payment_refunds`), preventing lock-order deadlocks.
  - `pending`, `uncertain`, and `processed` refunds block fulfillment (`L759-L770`).
  - `expectedStatus` optimistic check (`L920-L924`, sent by [admin-order-detail.tsx:180](file:///d:/FEDONIX/fazcco/src/features/orders/components/admin-order-detail.tsx#L180)) blocks a racing refund if `recoverLatePaidOrderWithStock` just transitioned `payment_review -> confirmed`.
  - `recoverLatePaidOrderWithStock` is idempotent on `confirmed + paid` (`L744-L747`), decrements `inventory.onHand` atomically (`L798-L810`), and preserves `payment_review` on `InsufficientStockError`.

---

## Audit 5 — Payment & Order State Integrity: **PASS**

- **Verified:**
  - Only `"captured"` payments (`paymentStatus === "paid"`, matching `totalPaise` and `currency`) can be recovered or refunded (`admin-service.ts:750-757, 911-931`).
  - `"authorized"` payments cannot be fulfilled or refunded (`L911-L915`).
  - `"refunded"` orders/payments cannot be fulfilled, re-refunded, or downgraded (`L749, L906, L940`).
  - `PATCH /api/admin/orders/[orderNumber]/status` blocks direct `"refunded"` and manual `"paid"` (`admin-service.ts:138-165`).
  - Guest orders (`userId: null`) remain fully compatible.

---

## Audit 6 — Admin Security: **PASS**

- **Verified:**
  - `"orders:refund"` ([src/lib/auth/permissions.ts:6, 20, 34](file:///d:/FEDONIX/fazcco/src/lib/auth/permissions.ts#L6-L35)) is restricted to `super_admin` and `store_manager`; `order_fulfillment` is excluded (`403` tested).
  - `/recover`, `/refund`, `/reconcile` enforce `assertSameOrigin`, `requireAdminPermission`, `enforceRateLimit`, and Zod schemas.
  - `investigationLogs`, `paymentEvents`, and `paymentRefunds` are restricted to `getAdminOrderDetail`; customer APIs have zero access.
  - No secrets or `Authorization` / `X-Refund-Idempotency` headers are exposed in responses or logs.

---

## Audit 7 — Migration Compatibility: **PASS**

- **Inspected:** [drizzle/0001_lumpy_vance_astro.sql](file:///d:/FEDONIX/fazcco/drizzle/0001_lumpy_vance_astro.sql), [drizzle/0002_chilly_sunset_bain.sql](file:///d:/FEDONIX/fazcco/drizzle/0002_chilly_sunset_bain.sql), [drizzle/meta/_journal.json](file:///d:/FEDONIX/fazcco/drizzle/meta/_journal.json).
- **Verified:**
  - Journal entries `0000` → `0001` → `0002` are strictly ordered.
  - `locked_at datetime(3)` is nullable with `NULL` default, preserving all existing `payment_refunds` rows (`WHERE locked_at IS NULL OR locked_at <= ...` treats `NULL` as safely claimable).
  - Unique constraints (`uq_payment_refunds_idempotency_key`, `uq_payment_refunds_provider_refund_id`) and indexes align with schema definitions. No migration has been applied to production.

---

## Audit 8 — Test Quality: **PASS (2 Minor Unit Gaps Noted)**

- **Verified Service-Level Coverage (27 focused tests across 3 files, 279/279 total unit tests passing):**
  - [src/features/orders/payment-recovery.test.ts](file:///d:/FEDONIX/fazcco/src/features/orders/payment-recovery.test.ts) (9 tests): Fulfillment recovery + idempotency, insufficient stock, `authorized`/`failed`/mismatched refund rejection, `X-Refund-Idempotency` reuse on timeout, positive `uncertain` reconciliation via `fetchRazorpayPaymentRefunds`, concurrent duplicate refund initiation (active lease rejection), DB failure after provider success + `/reconcile` recovery, `pending`/`failed` preservation, concurrent Fulfill vs. Refund.
  - [src/features/payments/service.test.ts](file:///d:/FEDONIX/fazcco/src/features/payments/service.test.ts) (15 tests): `refund.processed` / `refund.failed`, out-of-order `refund.failed` after `refund.processed`, refund amount/currency mismatch, refund `payment_id` mismatch + omitted `payment_id` compatibility.
  - [src/app/api/admin/orders/recovery-routes.test.ts](file:///d:/FEDONIX/fazcco/src/app/api/admin/orders/recovery-routes.test.ts) (3 tests): `orders:refund` RBAC, CSRF, `202` uncertain status, validation.
- **Remaining Minor Gaps (Non-Blocking):**
  1. No unit test specifically pre-populates an **expired** `pending` lease (`lockedAt <= now - 2 min`) to exercise lease takeover directly (though `uncertain` takeover uses the same conditional `UPDATE`).
  2. No unit test simulates the **slow-provider + stale-worker** race (`Worker 1` finishing after `Worker 2` already marked `"processed"`).
  3. Live MySQL/TiDB `FOR UPDATE` row locking is verified by schema/SQL inspection and remains untested against a live DB in the unit suite.

---

## Final Verdict

**APPROVED — Stage 2 ready for Stage 3 development.**
