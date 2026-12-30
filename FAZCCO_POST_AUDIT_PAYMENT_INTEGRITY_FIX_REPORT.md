# FAZCCO — Post-Audit Fix 1: Payment, Cancellation & Refund Integrity Report

**Project:** `d:\FEDONIX\fazcco`  
**Status:** Complete & Verified  
**Scope:** Paid Razorpay order cancellation restocking & coupon release, pre-shipment refund restocking & coupon release, `delivered` order refund eligibility alignment (without auto-restock), and concurrency/idempotency protections.

---

## 1. Root Causes

1. **Paid Razorpay Cancellation:** `transitionAdminOrderStatus()` in `src/features/orders/admin-service.ts` only called `restockCommittedOrderReservationsInTx` and `releaseCouponUsageInTx` when `paymentStatus === "pending"` and `provider === "cod"`. Cancelling a paid Razorpay order in `confirmed`, `processing`, or `packed` left committed inventory deducted and coupon usage consumed.
2. **Coupon Release Guard on Paid Orders:** `releaseCouponUsageInTx()` in `src/features/coupons/service.ts` unconditionally returned `false` whenever `order.paymentStatus === "paid"`, which prevented intentional coupon release during explicit paid-order cancellation and verified refunds.
3. **Paid Order Refunds (`applyVerifiedRefundOutcome`):** `src/features/payments/service.ts` only released `active` reservations for `pending_payment` / `payment_review` orders and did not call `restockCommittedOrderReservationsInTx` or `releaseCouponUsageInTx` for pre-shipment `confirmed`, `processing`, `packed`, or `cancelled` orders.
4. **Delivered Order Refund Eligibility:** `ORDER_STATUS_TRANSITIONS` (`src/features/orders/status-machine.ts`) permitted `delivered -> refunded`, but `initiateAdminOrderRefund()` (`src/features/orders/admin-service.ts`) rejected `"delivered"` orders.

---

## 2. Files Changed

| File | Change |
|---|---|
| [service.ts](file:///d:/FEDONIX/fazcco/src/features/coupons/service.ts) | Added `opts: { allowPaid?: boolean } = {}` to `releaseCouponUsageInTx()` so unpaid cleanup keeps `paymentStatus === "paid"` protection while explicit paid-order cancellation/refund can release the coupon once |
| [admin-service.ts](file:///d:/FEDONIX/fazcco/src/features/orders/admin-service.ts) | Added `FOR UPDATE` row lock in `transitionAdminOrderStatus()`; added pre-shipment paid-order restock + coupon release (`confirmed`, `processing`, `packed` -> `cancelled`); added `"delivered"` to `initiateAdminOrderRefund()` eligible statuses |
| [service.ts](file:///d:/FEDONIX/fazcco/src/features/payments/service.ts) | Added `FOR UPDATE` lock on `orders` in `applyVerifiedRefundOutcome()`; added idempotent `restockCommittedOrderReservationsInTx` + `releaseCouponUsageInTx(..., { allowPaid: true })` for `confirmed`, `processing`, `packed`, and `cancelled` orders; preserved non-restock for `shipped`, `out_for_delivery`, and `delivered` orders |
| [payment-integrity.test.ts](file:///d:/FEDONIX/fazcco/src/features/orders/payment-integrity.test.ts) | Added 8 regression tests covering paid `confirmed`/`processing`/`packed` cancellation, repeated cancellation, repeated refund webhooks, cancel-then-refund non-duplication, `delivered` refund without auto-restock, COD cancellation, and failed refund safety |
| [reconcile-daily.test.ts](file:///d:/FEDONIX/fazcco/src/features/payments/reconcile-daily.test.ts) | Added `restockCommittedOrderReservationsInTx` mock export to existing inventory mock |

---

## 3. Transaction, Idempotency & Inventory Rules

- **Concurrency & Row Locking:** Both `transitionAdminOrderStatus()` and `applyVerifiedRefundOutcome()` acquire `FOR UPDATE` row locks on the `orders` row inside `withTransaction(...)`, serializing concurrent cancellation and refund operations.
- **Single-Restock Guarantee:** `restockCommittedOrderReservationsInTx()` atomically transitions `inventory_reservations.status` from `"committed"` to `"released"` using `WHERE id = ? AND status = 'committed'`. Any subsequent cancellation or refund webhook finds zero `"committed"` rows and performs zero `inventory.on_hand` increments.
- **Single-Coupon-Release Guarantee:** `releaseCouponUsageInTx()` deletes `coupon_usage` with `WHERE id = ? AND order_id = ?` and only decrements `coupons.used_count` (`GREATEST(used_count - 1, 0)`) when `affectedRows === 1`.
- **Pre-Shipment vs. Post-Shipment Rule:**
  - `pending_payment`, `payment_review`: releases `active` reservations and coupon usage.
  - `confirmed`, `processing`, `packed`, `cancelled`: restocks `committed` reservations (if not already restocked) and releases coupon usage (if not already released).
  - `shipped`, `out_for_delivery`, `delivered`: **never** automatically restocks inventory or releases coupon usage on refund.

---

## 4. Verification Results

All checks ran after the final edit and passed (zero live Razorpay calls or production data mutations):
- `pnpm typecheck`: **Passed**
- `pnpm lint`: **Passed**
- `pnpm test`: **77 test files passed, 385 tests passed** (including `payment-integrity.test.ts`, `payment-recovery.test.ts`, `cod.test.ts`, `payments/service.test.ts`, `reconcile-daily.test.ts`, and `coupons/service.test.ts`)
- `pnpm build`: **Passed**

---

## 5. Remaining Risks

- Orders recovered via `recoverLatePaidOrderWithStock()` (from `payment_review` to `confirmed`) deduct `inventory.on_hand` directly without creating `"committed"` `inventory_reservations` rows; if such a recovered order is later cancelled/refunded before shipment, it will not have `"committed"` reservation rows to auto-restock and would require manual inventory adjustment.
