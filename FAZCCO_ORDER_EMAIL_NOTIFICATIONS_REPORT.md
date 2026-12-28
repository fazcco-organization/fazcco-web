# FAZCCO — COD Cancellation Warning & Order Status Email Notifications Report

## 1. COD Cancellation Warning Correction

- **Inspected backend behavior**:
  - `transitionAdminOrderStatus` (`src/features/orders/admin-service.ts`) already calls `restockCommittedOrderReservationsInTx` (`src/features/inventory/service.ts`) and `releaseCouponUsageInTx` when cancelling a post-confirmation COD order (`order.status !== "pending_payment"` and `order.paymentStatus === "pending"` with a `cod` payment row).
  - Pre-confirmation `pending_payment` cancellations call `releaseOrderReservationsInTx` to release active reservations.
  - Paid post-confirmation cancellations (e.g. Razorpay orders with `paymentStatus === "paid"`) do not automatically restock committed inventory on status transition.
- **Updated admin UI** (`src/features/orders/components/admin-order-detail.tsx`):
  - Extracted `getOrderStatusTransitionDescription` to display accurate confirmation copy:
    - Confirmed/post-confirmation COD cancellation: `"Cancelling this confirmed COD order will automatically restore its committed inventory to stock."`
    - `pending_payment` cancellation: `"Cancelling this pending order will release its active inventory reservations."`
    - Other post-confirmation cancellations: `"Cancelling after confirmation will not automatically restock committed inventory."`
  - Existing restocking logic and confirmation dialog flow were preserved untouched.

## 2. Order Status Email Triggers & Lifecycle

Emails are sent **only** on genuine transitions into:
1. **`confirmed`** (`order_confirmed`) — triggered from:
   - COD order creation (`createPendingOrder` in `src/features/orders/service.ts`, excluding idempotent replays).
   - Razorpay payment capture/verification/webhook/reconciliation (`recordCapturedPaymentAndFinalizeOrder` in `src/features/payments/service.ts`, excluding already-processed replays).
   - Admin status transition (`transitionAdminOrderStatus` in `src/features/orders/admin-service.ts`).
   - Admin late-paid order recovery (`recoverLatePaidOrderWithStock` in `src/features/orders/admin-service.ts`, only when transitioning from `payment_review` to `confirmed`).
2. **`shipped`** (`order_shipped`) — triggered from `transitionAdminOrderStatus`.
3. **`delivered`** (`order_delivered`) — triggered from `transitionAdminOrderStatus`.

No emails are sent for `pending_payment`, `payment_review`, `processing`, `packed`, `out_for_delivery`, `cancelled`, `refunded`, or duplicate status updates.

## 3. Email Templates & Brand Design

Implemented in `src/features/notifications/order-email-templates.ts` with inline CSS, responsive tables, plain-text alternatives, HTML escaping, and no external fonts or remote assets beyond the store logo:
- **Brand & Logo**: Uses FAZCCO editorial palette (`#f8f4eb`, `#29271d`, `#3f4330`, `#f0e9db`, `#deded4`, `#a36c17`) and absolute URL `${NEXT_PUBLIC_SITE_URL}/images/fazcco-butterfly.png`.
- **Order Confirmed** (`Your FAZCCO Order is Confirmed! — {orderId}`): Greeting, order ID, order date (IST), payment method, INR total, COD payment reminder when payment method is COD, itemized summary, shipping address, `Track Your Order` button, and tracking ID (or `"Your tracking ID will be shared once your order is dispatched."` when unassigned).
- **Order Shipped** (`Your FAZCCO Order Has Been Shipped! — {orderId}`): Order ID, courier name and tracking ID when present, ETA only when explicitly provided (never fabricated), `Track Your Order` button, and order summary. Logs a safe warning if tracking ID or courier is missing at shipment.
- **Order Delivered** (`Your FAZCCO Order Has Been Delivered! — {orderId}`): Delivery confirmation, order ID, total, order summary, tracking/order details link, and thank-you message.

## 4. Tracking URL Implementation & Tracking ID Availability

- Uses the real public tracking route `/track-order` (`${NEXT_PUBLIC_SITE_URL}/track-order?order=${encodeURIComponent(orderNumber)}`).
- Updated `src/app/(storefront)/track-order/page.tsx` and `src/features/orders/track-order-form.tsx` to prefill the `orderNumber` field from `?order=` while still requiring the customer's email via `POST /api/orders/track` (which masks street address/phone and works for both guest and registered customers without exposing private data or secrets).
- Because the `orders` schema does not currently store courier tracking IDs or courier ETAs, confirmation emails state that the tracking ID will be shared once dispatched, and shipment emails omit unavailable courier/ETA fields and log safely instead of fabricating values.

## 5. Brevo Integration, Outbox, Duplicate Prevention & Retries

- **Shared Brevo Client** (`src/lib/email/brevo.ts` + `isOrderEmailConfigured` in `src/lib/env.ts`): Reuses the existing Brevo v3 REST API (`https://api.brevo.com/v3/smtp/email`) with `BREVO_API_KEY`, `BREVO_SENDER_EMAIL`, `BREVO_SENDER_NAME`, and `NEXT_PUBLIC_SITE_URL`. Never logs API keys or full customer addresses.
- **Durable Outbox** (`src/features/notifications/order-emails.ts`): Uses the existing `notifications` table (`src/lib/db/schema/operations.ts`) — **no database schema migration was required**.
- **Duplicate & Concurrency Safety**:
  - Unique index `uq_notifications_channel_event_recipient` on `(channel, event_key, recipient)` with `eventKey = "order_status:{orderNumber}:{toStatus}"` prevents duplicate enqueues on retries or duplicate status updates.
  - Atomic conditional `UPDATE notifications SET attempts = attempts + 1, nextAttemptAt = <lease> ... WHERE id = ? AND status IN ('pending', 'failed') AND nextAttemptAt <= now AND attempts = ?` prevents concurrent workers from sending duplicate emails.
- **Non-blocking Failure Handling & Retries**:
  - `notifyOrderStatusTransitionSafe` executes after the order/payment transaction commits and catches all errors so Brevo/outbox failures never roll back orders or status updates.
  - Failed deliveries record `status = "failed"`, safe `lastError`, and exponential backoff `nextAttemptAt` (up to `MAX_NOTIFICATION_ATTEMPTS = 5`).
  - Added cron endpoint `src/app/api/jobs/process-notifications/route.ts` (protected by `assertCronAuthorized` and `runCronJobExclusive`) and registered `/api/jobs/process-notifications` in `vercel.json`.

## 6. Verification Results

All checks ran after the final edit:
- `pnpm typecheck` (`tsc --noEmit`): **Passed** (exit code 0)
- `pnpm lint` (`eslint .`): **Passed** (exit code 0)
- `pnpm test` (`vitest run --exclude src/tests/integration/**`): **Passed** — **65 test files, 314 tests passed** (including `src/features/notifications/order-emails.test.ts` (9 tests), `src/features/orders/components/admin-orders-ui.test.ts` (7 tests), `src/features/orders/cod.test.ts` (5 tests), `src/features/orders/admin-service.test.ts` (10 tests), `src/features/payments/service.test.ts` (15 tests)).
- `pnpm build` (`next build`): **Passed** (exit code 0, all routes including `/api/jobs/process-notifications` built cleanly).

## 7. Remaining Limitations

- The `orders` table does not yet have dedicated `courierName`, `trackingId`, or `estimatedDeliveryDate` columns or admin UI inputs for them; the email templates and notification service already accept those optional fields if added later.
- Automated tests mock Brevo `fetch` and database adapters; live end-to-end Brevo delivery should be verified in staging with valid `BREVO_API_KEY`, `BREVO_SENDER_EMAIL`, and `NEXT_PUBLIC_SITE_URL` (`https://...`) environment variables.
