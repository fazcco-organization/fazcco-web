# FAZCCO — Post-Audit Fix 8: COD Payment Collection Status Consistency Report

## 1. COD Lifecycle Audit Findings

| Scenario | Pre-Fix Status | Evidence & Finding |
| --- | --- | --- |
| 1. COD Order Creation | **Compliant** | `createPendingOrder()` (`src/features/orders/service.ts:226-286`) creates COD orders with `orders.status = "confirmed"`, `orders.paymentStatus = "pending"`, and a `payments` row (`provider = "cod"`, `status = "pending"`). |
| 2. COD Confirmation, Packing, Shipping | **Compliant** | `transitionAdminOrderStatus()` (`src/features/orders/admin-service.ts:701-835`) only transitions `orders.status` and never marks `orders.paymentStatus` or `payments.status` as paid/captured. |
| 3. COD Delivery | **Compliant on non-auto-paid, Gap on explicit collection** | Transitioning to `"delivered"` leaves `paymentStatus = "pending"`, which is correct—however, no explicit admin action existed to confirm cash collection after delivery. |
| 4. COD Cancellation | **Compliant** | `transitionAdminOrderStatus()` (`src/features/orders/admin-service.ts:756-772`) restocks committed inventory and releases coupon usage for cancelled `pending` COD orders while keeping `paymentStatus = "pending"`. |
| 5. Razorpay Orders | **Compliant** | `initiateAdminOrderRefund()` rejects COD orders (`src/features/orders/admin-service.ts:1077-1078`); Razorpay capture/webhook/refund flows are independent and unchanged. |

---

## 2. Implementation: Explicit COD Cash-Collection Action

1. **Service (`src/features/orders/admin-service.ts`):**
   - Added `confirmAdminCodCashCollected(orderNumber, input, actor, db)`.
   - Locks `orders` with `SELECT ... FOR UPDATE` inside `withTransaction()`.
   - Verifies the order has a `payments` row with `provider = "cod"` (rejecting Razorpay/non-COD orders with `ConflictError`).
   - Rejects `cancelled`, `refunded`, and `pending_payment` orders.
   - **Idempotency:** If `orders.paymentStatus === "paid"` and `payments.status === "captured"`, returns current order detail immediately without inserting duplicate `payments`, `order_status_history`, or `audit_logs` rows.
   - Otherwise atomically updates `orders.paymentStatus = "paid"` (checking `affectedRows === 1` where `paymentStatus = "pending"`) and `payments.status = "captured"`, `capturedAt = now` (checking `affectedRows === 1`), and records `order_status_history` + `audit_logs` (`action: "order.cod_cash_collected"`).

2. **API Route (`src/app/api/admin/orders/[orderNumber]/cod-collected/route.ts`):**
   - Added `POST /api/admin/orders/[orderNumber]/cod-collected`.
   - Enforces `assertSameOrigin(req)`, `requireAdminPermission("orders:write")`, `enforceRateLimit({ scope: "admin_order_cod_collected", identifier: admin.publicId, maxRequests: 60, windowMs: 15 * 60_000 })`, and Zod body validation (`{ note?: string }`).

3. **Admin Order Detail UI (`src/features/orders/components/admin-order-detail.tsx`):**
   - Added `Confirm COD Cash Collected` button for authorized admins (`orders:write`) when `order.paymentStatus === "pending"`, `order.status` is not `cancelled`/`refunded`/`pending_payment`, and a `cod` payment row exists.

---

## 3. Verification & Test Results

- `src/features/orders/cod.test.ts` (5 existing tests): **Passed** (COD creation remains `pending`, idempotency, restock safety).
- `src/features/orders/cod-collection.test.ts` (4 new tests): **Passed**:
  - Confirmation, packing, shipping, and delivery alone leave `orders.paymentStatus = "pending"` and `payments.status = "pending"`.
  - Explicit `confirmAdminCodCashCollected()` marks `orders.paymentStatus = "paid"` and `payments.status = "captured"`, and is idempotent on repeat calls (no duplicate history/audit rows).
  - Cancelled COD orders and non-COD Razorpay orders are rejected with `ConflictError` and remain unchanged.
  - `POST /api/admin/orders/[orderNumber]/cod-collected` enforces `orders:write` RBAC permission.
- `pnpm typecheck` (`tsc --noEmit`): **Passed** (0 errors)
- `pnpm lint` (`eslint .`): **Passed** (0 errors)
- `pnpm test` (`vitest run --exclude src/tests/integration/**`): **Passed** — 84 test files passed (84), 413 tests passed (413)
- `pnpm build` (`next build`): **Passed** (59/59 static pages generated, exit code 0)

---

## 4. Remaining Limitations

- Customer-facing order tracking and order detail pages continue to display `paymentStatus` (`pending` until cash collection is explicitly confirmed by an admin, then `paid`).
- If an admin marks an order `delivered` before cash is reconciled, `paymentStatus` intentionally remains `pending` until `Confirm COD Cash Collected` is invoked.
