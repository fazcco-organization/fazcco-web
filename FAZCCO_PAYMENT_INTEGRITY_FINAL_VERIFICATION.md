# FAZCCO — Payment Integrity Final Read-Only Verification

**Project:** `d:\FEDONIX\fazcco`  
**Audit Mode:** Strictly Read-Only (no code, schema, migration, or env changes)  
**Regression Test Run:** `pnpm exec vitest run src/features/orders/payment-integrity.test.ts src/features/orders/cod.test.ts src/features/orders/admin-service.test.ts src/features/payments/service.test.ts src/features/payments/reconcile-daily.test.ts src/features/coupons/service.test.ts` — **6 files passed, 47 tests passed**

---

## Scenario Verification Matrix

### 1. Paid confirmed order cancellation restores stock once — **PASS**
- **Code Evidence:**
  - `src/features/orders/admin-service.ts:721-723`: `transitionAdminOrderStatus()` locks the `orders` row with `.for("update")` inside `withTransaction(...)`.
  - `src/features/orders/admin-service.ts:764-775`: When `order.status` is in `["confirmed", "processing", "packed"]`, `input.toStatus === "cancelled"`, and `order.paymentStatus === "paid"`, it calls `restockCommittedOrderReservationsInTx(...)`.
  - `src/features/inventory/service.ts:132-160`: `restockCommittedOrderReservationsInTx()` queries `inventory_reservations` where `status = "committed"`, conditionally updates `WHERE id = ? AND status = "committed"`, and only increments `inventory.on_hand` when `affectedRows === 1`.
  - `src/features/orders/admin-service.ts:785-792`: Updates `orders.status = "cancelled"` with `WHERE id = ? AND status = ?` (`affectedRows !== 1` throws `ConflictError`).
- **Test Evidence:** `src/features/orders/payment-integrity.test.ts` (`"restocks committed inventory and releases coupon once on paid confirmed cancellation"` + `"processing"` + `"packed"`): verifies `inventoryOnHand` increments once (`10 -> 12`), reservation becomes `"released"`, and repeated cancellation throws `ConflictError` without double-restocking.

### 2. Subsequent successful Razorpay refund does not restore stock again — **PASS**
- **Code Evidence:**
  - `src/features/payments/service.ts:703-715`: `applyVerifiedRefundOutcome()` acquires `FOR UPDATE` on `orders` and calls `restockCommittedOrderReservationsInTx()` when `order.status` is `"cancelled"`.
  - Because Scenario 1 already transitioned `inventory_reservations.status` from `"committed"` to `"released"`, `restockCommittedOrderReservationsInTx()` finds zero `"committed"` rows (`src/features/inventory/service.ts:135-146`) and performs zero `inventory.on_hand` updates.
- **Test Evidence:** `src/features/orders/payment-integrity.test.ts` (`"does not double-restock when a cancelled paid order is subsequently refunded"`): verifies `inventoryOnHand` remains `12` and `movements` has length `1` after cancelling and subsequently refunding.

### 3. Repeated refund webhook does not restore stock again — **PASS**
- **Code Evidence:**
  - `src/features/payments/service.ts:678-680`: Inside `withTransaction`, `applyVerifiedRefundOutcome()` reads `payment_refunds` and returns immediately if `!ref || ref.status === "processed"`.
  - `src/features/payments/service.ts:696`: Conditional update `WHERE id = ? AND status NOT IN ('processed')` ensures only one execution transitions the refund row to `"processed"`.
  - `src/features/payments/service.ts:921-972`: Webhook ingestion also deduplicates via `uq_payment_events_provider_event` and a 5-minute `lockedAt` lease.
- **Test Evidence:** `src/features/orders/payment-integrity.test.ts` (`"restores stock and coupon once on pre-shipment refund and ignores repeated webhooks"`): second call returns `"processed"` as a no-op with `inventoryOnHand` remaining `12` and `couponUsedCount` remaining `0`.

### 4. Concurrent cancellation/refund operations cannot double-restock — **PASS**
- **Code Evidence:**
  - Both `transitionAdminOrderStatus()` (`src/features/orders/admin-service.ts:721`) and `applyVerifiedRefundOutcome()` (`src/features/payments/service.ts:703`) lock the `orders` row with `.for("update")` inside `withTransaction(...)`, serializing concurrent transactions.
  - `initiateAdminOrderRefund()` (`src/features/orders/admin-service.ts:1011-1015`) also locks `orders` with `.for("update")` and rejects already-refunded or mismatched `expectedStatus` orders.
  - Even if two code paths reached `restockCommittedOrderReservationsInTx()` sequentially after lock release, the conditional `WHERE id = ? AND status = "committed"` update (`src/features/inventory/service.ts:144-149`) guarantees at most one restock.
- **Test Evidence:** Verified via transaction locking inspection + `payment-integrity.test.ts` sequential/repeated cancellation & cancel-then-refund tests + `payment-recovery.test.ts` (`10` tests).

### 5. Coupon usage is released exactly once across cancellation and refund — **PASS**
- **Code Evidence:**
  - `src/features/coupons/service.ts:177-218`: `releaseCouponUsageInTx(tx, orderId, { allowPaid })` checks `order.paymentStatus === "paid" && !opts.allowPaid` (protecting unpaid cleanup paths), queries `coupon_usage`, executes `DELETE FROM coupon_usage WHERE id = ? AND order_id = ?`, and only decrements `coupons.used_count` (`GREATEST(0, used_count - 1)`) when `delResult.affectedRows === 1`.
  - Both `transitionAdminOrderStatus()` (`admin-service.ts:774`) and `applyVerifiedRefundOutcome()` (`payments/service.ts:709,717`) pass `{ allowPaid: true }` only for pre-shipment/cancelled states.
- **Test Evidence:** `src/features/coupons/service.test.ts` (5 tests) + `src/features/orders/payment-integrity.test.ts` verify `couponUsedCount` decrements `1 -> 0` once and never goes negative on repeated calls.

### 6. Failed or uncertain refunds do not cause incorrect inventory changes — **PASS**
- **Code Evidence:**
  - `src/features/payments/service.ts:676,735+`: Stock release/restock and `orders.paymentStatus = "refunded"` occur **strictly** inside the `if (rzpStatus === "processed")` branch.
  - Failed (`rzpStatus === "failed"`) and pending/uncertain outcomes never touch `inventory`, `inventory_reservations`, `coupon_usage`, or `orders.paymentStatus`.
- **Test Evidence:** `src/features/orders/payment-integrity.test.ts` (`"preserves safe paid state when refund fails"`): `order.status` stays `"confirmed"`, `order.paymentStatus` stays `"paid"`, `payment.status` stays `"captured"`, `inventoryOnHand` stays `10`, `couponUsedCount` stays `1`.

### 7. Shipped and delivered refunds never automatically restock products — **PASS**
- **Code Evidence:**
  - `src/features/orders/admin-service.ts:1030`: `initiateAdminOrderRefund()` allows `"delivered"` (aligned with `ORDER_STATUS_TRANSITIONS`), while `"shipped"` and `"out_for_delivery"` remain blocked from direct refund.
  - `src/features/payments/service.ts:707-719`: `applyVerifiedRefundOutcome()` only releases/restocks inventory for `["pending_payment", "payment_review", "confirmed", "processing", "packed", "cancelled"]`. For `delivered` (and `shipped`/`out_for_delivery`), neither `restockCommittedOrderReservationsInTx` nor `releaseCouponUsageInTx` is called.
- **Test Evidence:** `src/features/orders/payment-integrity.test.ts` (`"allows refunding delivered orders without automatically restocking inventory"`): `order.status` becomes `"refunded"`, `inventoryOnHand` stays `10`, `reservation.status` stays `"committed"`, `couponUsedCount` stays `1`, and `movements` is `[]`.

### 8. Existing COD cancellation behavior remains correct — **PASS**
- **Code Evidence:**
  - `src/features/orders/admin-service.ts:750-763`: When `order.status !== "pending_payment"`, `input.toStatus === "cancelled"`, and `order.paymentStatus === "pending"`, it verifies a `provider = "cod"` payment row exists, calls `restockCommittedOrderReservationsInTx(...)`, and calls `releaseCouponUsageInTx(tx, order.id)`.
- **Test Evidence:** `src/features/orders/payment-integrity.test.ts` (`"preserves existing COD cancellation behavior"`) + `src/features/orders/cod.test.ts` (5 tests) + `src/features/orders/admin-service.test.ts` (10 tests).
