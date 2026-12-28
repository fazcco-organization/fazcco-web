# FAZCCO — Shipping & Courier Tracking Implementation Report

## 1. Database Schema & Migration

- Updated `orders` table in `src/lib/db/schema/commerce.ts` with four nullable columns:
  - `courier_name` (`varchar(120)`)
  - `tracking_id` (`varchar(120)`)
  - `tracking_url` (`varchar(500)`)
  - `estimated_delivery_date` (`varchar(32)`)
- Generated Drizzle migration `drizzle/0003_legal_pepper_potts.sql` via `pnpm db:generate` (alongside `drizzle/meta/0003_snapshot.json` and `drizzle/meta/_journal.json`), compatible with TiDB / MySQL (`ALTER TABLE orders ADD ...`).

## 2. Admin Order Details & API

- **Validation** (`src/lib/validation/schemas.ts`):
  - Added `updateAdminOrderTrackingSchema`:
    - `courierName`: required trimmed string (1–120 chars).
    - `trackingId`: required trimmed string (1–120 chars).
    - `trackingUrl`: optional nullable `http://` or `https://` URL (max 500 chars), validated via `new URL(...)`.
    - `estimatedDeliveryDate`: optional nullable `YYYY-MM-DD` calendar date, validated for real calendar dates.
- **Backend Service** (`src/features/orders/admin-service.ts`):
  - Added `courierName`, `trackingId`, `trackingUrl`, and `estimatedDeliveryDate` to `AdminOrderDetailDto` and `getAdminOrderDetail`.
  - Added `updateAdminOrderTracking` with transactional persistence and `order.tracking_updated` audit logging (`recordAdminAuditLogInTx`).
  - Saving/updating tracking details never triggers or duplicates notification emails.
- **API Route** (`src/app/api/admin/orders/[orderNumber]/tracking/route.ts`):
  - `PATCH` endpoint protected by `assertSameOrigin`, `requireAdminPermission("orders:write")`, and `parseJsonBody(..., updateAdminOrderTrackingSchema)`.
- **Admin UI** (`src/features/orders/components/admin-order-detail.tsx`):
  - Added a **Shipping & Tracking Information** section with editable inputs for admins with `orders:write` and read-only display otherwise.
  - Added UI guard preventing `shipped` transition until `courierName` and `trackingId` are saved.

## 3. Shipped Transition Enforcement & Email Integration

- **Server-side enforcement** (`transitionAdminOrderStatus` in `src/features/orders/admin-service.ts`):
  - Transitioning an order to `shipped` requires both `courierName` and `trackingId` to be saved on the order; otherwise it fails with `ConflictError`.
- **Email Context & Template** (`src/features/notifications/order-emails.ts`, `src/features/notifications/order-email-templates.ts`):
  - `loadOrderEmailContext` reads `courierName`, `trackingId`, `trackingUrl`, and `estimatedDeliveryDate` from the `orders` row.
  - `renderOrderShippedEmail` includes Order ID, Courier name, Tracking ID in a high-contrast monospace copyable block, Estimated Delivery Date (only when supplied), FAZCCO internal tracking page link (`/track-order?order=...`), and external courier tracking link (when supplied).
  - Preserved existing `order_confirmed` and `order_delivered` behavior, outbox deduplication (`uq_notifications_channel_event_recipient`), and retry mechanism.

## 4. Public & Customer Order Tracking Pages

- Updated `toOrderSummary` in `src/features/orders/service.ts` to include `courierName`, `trackingId`, `trackingUrl`, and `estimatedDeliveryDate`.
- `trackGuestOrder` continues to require rate-limited verification (`orderNumber + email` or `trackingToken`) and masks private street address/phone details while returning available courier details.
- Updated `src/features/orders/track-order-form.tsx` and `src/app/(storefront)/account/orders/[id]/page.tsx` to display Courier, Tracking ID, Estimated Delivery (when present), and external courier tracking link (when present).

## 5. Verification Results

All checks ran after the final edit:
- `pnpm typecheck` (`tsc --noEmit`): **Passed** (exit code 0)
- `pnpm lint` (`eslint .`): **Passed** (exit code 0)
- `pnpm test` (`vitest run --exclude src/tests/integration/**`): **Passed** — **66 test files, 319 tests passed**, including `src/features/orders/tracking.test.ts` (5 tests), `src/features/orders/components/admin-orders-ui.test.ts` (7 tests), and `src/features/notifications/order-emails.test.ts` (9 tests).
- `pnpm build` (`next build`): **Passed** (exit code 0, including `/api/admin/orders/[orderNumber]/tracking`).

## 6. Deployment Note

- Run `pnpm db:migrate` against the target TiDB/MySQL database before deploying so the four new `orders` columns (`courier_name`, `tracking_id`, `tracking_url`, `estimated_delivery_date`) are applied.
