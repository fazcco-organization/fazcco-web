# FAZCCO — Step 3: Cash on Delivery (COD) Implementation Report

**Status:** Complete  
**Database migration needed:** **No** (reuses existing `orders.status = "confirmed"`, `orders.paymentStatus = "pending"`, and `payments.provider = "cod"`, `payments.status = "pending"`)  
**New dependencies:** None

---

## Files Changed

1. [src/lib/validation/schemas.ts](file:///d:/FEDONIX/fazcco/src/lib/validation/schemas.ts)
   - Added `paymentMethod: z.enum(["razorpay", "cod"]).default("razorpay")` to `createOrderSchema`.

2. [src/app/api/orders/route.ts](file:///d:/FEDONIX/fazcco/src/app/api/orders/route.ts)
   - Passed `paymentMethod: body.paymentMethod` into `createPendingOrder`, preserving backward compatibility (`"razorpay"` default) and `checkoutMode: "bag" | "buy_now"` cart handling.

3. [src/features/orders/service.ts](file:///d:/FEDONIX/fazcco/src/features/orders/service.ts)
   - Extended `CreatePendingOrderInput` with `paymentMethod?: "razorpay" | "cod"`.
   - For `"cod"`: creates the order in `status: "confirmed"`, `paymentStatus: "pending"`, `reservationExpiresAt: null`; reserves and immediately commits inventory via `commitOrderReservationsInTx` inside the same transaction; inserts a `payments` record with `provider: "cod"`, `status: "pending"`, `amountPaise: quote.totals.totalPaise`; and records `orderStatusHistory` (`toStatus: "confirmed"`, note `"COD order confirmed; payment due on delivery"`).

4. [src/features/checkout/checkout-form.tsx](file:///d:/FEDONIX/fazcco/src/features/checkout/checkout-form.tsx)
   - Added the `Cash on Delivery (COD)` radio option alongside `Pay online (Razorpay)` with `"Pay in cash or UPI at your doorstep. Payment due on delivery."`.
   - Regenerates `idempotencyKeyRef` whenever the user switches payment methods.
   - When `paymentMethod === "cod"`, submits `POST /api/orders` with `paymentMethod: "cod"` and redirects directly to `/checkout/success?order=...&token=...` without calling `/api/payments/razorpay/order` or loading Razorpay `checkout.js`.
   - Preserves Buy Now cart isolation (`if (!isBuyNow) bag.clear()`).

5. [src/features/payments/service.ts](file:///d:/FEDONIX/fazcco/src/features/payments/service.ts) & [src/app/(storefront)/checkout/success/page.tsx](file:///d:/FEDONIX/fazcco/src/app/(storefront)/checkout/success/page.tsx)
   - Updated `getCheckoutOrderOutcome` to return `paymentMethod: "cod" | "razorpay"` derived from `payments.provider`.
   - Updated `/checkout/success` so confirmed COD orders render `"success"` with `"Cash on Delivery — Payment due on delivery."` instead of `"payment pending"`.

6. [src/features/inventory/service.ts](file:///d:/FEDONIX/fazcco/src/features/inventory/service.ts) & [src/features/orders/admin-service.ts](file:///d:/FEDONIX/fazcco/src/features/orders/admin-service.ts)
   - Added `restockCommittedOrderReservationsInTx` to idempotently transition `inventory_reservations` from `committed` to `released` (`affectedRows === 1`), restore `inventory.onHand`, and log an `order_cancelled_restock` movement.
   - Updated `transitionAdminOrderStatus` so cancelling a confirmed/processing/packed COD order (`paymentStatus === "pending"` with `payments.provider === "cod"`) invokes `restockCommittedOrderReservationsInTx` and `releaseCouponUsageInTx`, leaving Razorpay post-commit cancellation behavior unchanged.
   - Added an explicit `payment.provider !== "razorpay"` guard in `initiateAdminOrderRefund` so COD orders cannot be refunded through Razorpay.

---

## Architecture & Safety Details

- **COD Order Lifecycle:** `POST /api/orders` (`paymentMethod: "cod"`) → `orders` (`status: "confirmed"`, `paymentStatus: "pending"`, `reservationExpiresAt: null`) → `payments` (`provider: "cod"`, `status: "pending"`) → `/checkout/success` (displays confirmed COD order) → Admin fulfills (`processing` → `packed` → `shipped` → `out_for_delivery` → `delivered`) or cancels (`cancelled`, restoring committed stock).
- **Inventory Handling:** COD orders reserve and immediately commit stock (`onHand - qty`, `reserved - qty`, `inventory_reservations.status = "committed"`) inside the single order creation transaction. Because `orders.status` is `"confirmed"` and `reservationExpiresAt` is `null`, `releaseExpiredReservations` never expires or cancels COD orders.
- **Razorpay Isolation:** `createRazorpayOrderForAppOrder` rejects orders where `status !== "pending_payment"`, `reconcilePaymentsDaily` filters `payments.provider === "razorpay"`, and `initiateAdminOrderRefund` rejects non-Razorpay payments.
- **Idempotency Behavior:** Client-side `idempotencyKeyRef` is regenerated on payment method switch, and server-side `scopedIdempotencyKey` includes `:${paymentMethod}:` so switching between Razorpay and COD never replays an order created for the other method.

---

## Tests & Verification

Added / updated:
- [src/features/orders/cod.test.ts](file:///d:/FEDONIX/fazcco/src/features/orders/cod.test.ts) (5 tests): COD order/payment/history creation, idempotency key separation (`:cod:` vs `:razorpay:`), transaction rollback propagation, `getCheckoutOrderOutcome` COD resolution, and idempotent `restockCommittedOrderReservationsInTx` double-restock prevention.
- [src/app/api/orders/route.test.ts](file:///d:/FEDONIX/fazcco/src/app/api/orders/route.test.ts) (5 tests total): added `paymentMethod: "cod"` with `buy_now` mode.
- [src/features/orders/admin-service.test.ts](file:///d:/FEDONIX/fazcco/src/features/orders/admin-service.test.ts) (10 tests total): updated inventory service mock for `restockCommittedOrderReservationsInTx`.

Command results after final edit:
- `pnpm typecheck` (`tsc --noEmit`): **Passed** (exit code 0)
- `pnpm lint` (`eslint .`): **Passed** (exit code 0)
- `pnpm test` (`vitest run --exclude src/tests/integration/**`): **Passed** — 64 test files, 304 tests passed.

---

## Remaining Limitations

- Integration tests (`src/tests/integration/**`) requiring a live MySQL server were excluded by `pnpm test`.
- `pnpm build` and end-to-end browser verification against the running app remain to be executed before redeployment.
