# FAZCCO — Phase 3.4: Admin Order Management — Implementation Plan

**Date:** 2026-12-25  
**Stage:** Stage 1 — Implementation Planning Only (Strictly Read-Only; zero code, schema, DB, Cloudinary, or Git changes).  
**Basis:** Verified against current repository source files, `docs/IMPLEMENTATION_ROADMAP.md`, `docs/PHASE_3_4_SCOPE_AND_READINESS_AUDIT.md`, and approved commercial/operational decisions.

---

## A. Final Scope and Exclusions

### Approved Fixed Requirements
1. **Scope:** Admin Order Management only (`/admin/orders` and `/admin/orders/[orderNumber]`).
2. **Payment Confirmation:** `pending_payment` → `confirmed` is permitted **only** when `orders.paymentStatus === "paid"`. No manual payment override, no COD/manual-payment workflow.
3. **Inventory Commitment:** On successful transition to `confirmed`, commit active reservations inside the **same** database transaction (`inventory.onHand -= qty`, `inventory.reserved -= qty`, `inventory_reservations.status = "committed"`), preserving `available = max(0, onHand - reserved)`.
4. **Post-Commit Restocking:** Never automatically restock `onHand` when an order is cancelled or refunded after stock commitment. No return-management workflow in Phase 3.4.
5. **Refunds:** `refunded` status transitions are deferred to Phase 4. No refund APIs, refund buttons, or manual `refunded` status recording.
6. **Internal Notes:** Use existing `order_status_history.note` only for notes attached to a status transition. No standalone internal notes, no new notes table, and no modification of `orders.customerNotes`.
7. **Customer Notifications:** Deferred to Phase 4. Do not enqueue `notifications` rows or integrate Brevo/WhatsApp.

### Included in Phase 3.4
- Paginated, filterable, searchable admin order list (`/admin/orders`, `GET /api/admin/orders`).
- Authoritative order detail inspection (`/admin/orders/[orderNumber]`, `GET /api/admin/orders/[orderNumber]`).
- Validated order status transitions (`PATCH /api/admin/orders/[orderNumber]/status`).
- Atomic inventory reservation commit on `confirmed` and reservation release on pre-commit `cancelled`.
- `order_status_history` and `audit_logs` recording with admin identity.

### Explicitly Excluded from Phase 3.4
- Customers (`/admin/customers`), Shipping rules (`/admin/shipping`), Coupons (`/admin/coupons`), Content (`/admin/content`), Reports (`/admin/reports`), Administrators (`/admin/administrators`), Store Settings (`/admin/settings`), and standalone Audit Logs viewer.
- Phase 4 integrations: Razorpay capture/refunds/webhooks, Brevo email, WhatsApp, Shiprocket.
- Phase 2 storefront checkout/account UI wiring.

---

## B. Current Architecture and Reuse Map

### Existing Files to Reuse Directly
| File | Exports / Primitives Reused | Purpose in Phase 3.4 |
|---|---|---|
| `src/lib/auth/admin-auth.ts` | `requireAdmin`, `requireAdminPermission` | Server-side auth & `orders:read` / `orders:write` RBAC. |
| `src/lib/auth/permissions.ts` | `hasAdminPermission`, `ADMIN_PERMISSIONS` | Already includes `orders:read` and `orders:write` (granted to `super_admin`, `store_manager`, `order_fulfillment`). |
| `src/lib/auth/csrf.ts` | `assertSameOrigin` | Origin/Referer/Fetch-Metadata CSRF check on `PATCH`. |
| `src/lib/http.ts` | `parseJsonBody`, `getRequestMeta`, `handleApiError` | JSON Zod parsing, IP/UA extraction, unified error responses (`401`, `403`, `404`, `409`, `422`, `503`). |
| `src/lib/db/index.ts` & `tx.ts` | `getDb`, `withTransaction`, `classifyDbError`, `FazccoDb`, `DbTransaction` | Lazy `mysql2` pool + bounded retry on MySQL deadlocks (`1213`, `1205`) and TiDB write conflicts (`8002`, `9007`). |
| `src/lib/db/schema/{commerce,inventory,identity,operations}.ts` | `orders`, `orderItems`, `orderAddresses`, `orderStatusHistory`, `payments`, `inventory`, `inventoryReservations`, `inventoryMovements`, `users`, `adminUsers`, `auditLogs` | All required tables already exist in `0000_wandering_bushwacker.sql`. |
| `src/features/orders/status-machine.ts` | `ORDER_STATUS_TRANSITIONS`, `canTransitionOrderStatus`, `assertOrderStatusTransition` | Base status graph; wrapped for Phase 3.4 payment/refund guards without altering existing exports. |
| `src/features/inventory/service.ts` | `releaseOrderReservationsInTx` | Reused for pre-commit `pending_payment` → `cancelled` stock release; extended with `commitOrderReservationsInTx`. |
| `src/features/admin/audit.ts` | `recordAdminAuditLog` | Writes admin order transitions to `audit_logs`. |
| `src/lib/money.ts` | `formatMoney` | Formats integer paise to INR display strings. |
| `src/components/shared/states.tsx` | `Breadcrumbs`, `StatePanel` | Breadcrumb navigation and empty/error panels. |
| `src/components/ui/{badge,button,fields,modal,pagination}.tsx` | `Badge`, `Button`, `LinkButton`, `TextField`, `SelectField`, `TextAreaField`, `ConfirmDialog`, `Pagination` | Editorial UI primitives (`#f8f4eb`, `#29271d`, `#3f4330`, `#a36c17`). |
| `src/features/orders/order-timeline.tsx` | `OrderTimeline`, `ORDER_STAGES` | Visual fulfillment timeline on order detail page. |

### Proposed New / Modified Files
- **Modified:**
  - `src/lib/validation/schemas.ts` — Add Zod schemas for order list query and status transition payload.
  - `src/features/inventory/service.ts` — Add `commitOrderReservationsInTx`.
  - `src/app/admin/(protected)/[section]/page.tsx` — Exclude `"orders"` from `generateStaticParams()`.
- **New:**
  - `src/features/orders/admin-service.ts` — Server-only admin order list, detail hydration, Phase 3.4 transition guard, and transactional status update service.
  - `src/app/api/admin/orders/route.ts` — `GET /api/admin/orders`.
  - `src/app/api/admin/orders/[orderNumber]/route.ts` — `GET /api/admin/orders/[orderNumber]`.
  - `src/app/api/admin/orders/[orderNumber]/status/route.ts` — `PATCH /api/admin/orders/[orderNumber]/status`.
  - `src/app/admin/(protected)/orders/page.tsx` — Protected `/admin/orders` page.
  - `src/app/admin/(protected)/orders/[orderNumber]/page.tsx` — Protected `/admin/orders/[orderNumber]` page.
  - `src/features/orders/components/admin-orders-manager.tsx` — Client filter/search/list controller for `/admin/orders`.
  - `src/features/orders/components/admin-order-detail.tsx` — Client status-transition control + confirmation dialog for `/admin/orders/[orderNumber]`.
  - Unit & API test files (`admin-service.test.ts`, `route.test.ts`, UI component tests).

---

## C. Order List Specification (`/admin/orders`)

### Query Parameters & Validation (`adminOrderListQuerySchema`)
- `q`: optional trimmed string, max 100 chars (matches `orderNumber`, `guestEmail`, `users.email`, `users.name`, `orderAddresses.fullName` via escaped `LIKE %term%`).
- `status`: optional enum `"all" | OrderStatus`, default `"all"`.
- `paymentStatus`: optional enum `"all" | PaymentStatus`, default `"all"`.
- `dateFrom`: optional `YYYY-MM-DD` string (converted to `00:00:00.000Z` UTC).
- `dateTo`: optional `YYYY-MM-DD` string (converted to `23:59:59.999Z` UTC; validated `dateFrom <= dateTo`).
- `sort`: optional `"created_desc" | "created_asc" | "total_desc" | "total_asc"`, default `"created_desc"`.
- `page`: coerced integer `>= 1`, default `1`.
- `pageSize`: coerced integer `1..100`, default `25`.

### Query Strategy, Guest/Customer Display & Indexes
- **Query:** `orders` `LEFT JOIN users ON orders.userId = users.id` and `LEFT JOIN orderAddresses ON orderAddresses.orderId = orders.id AND orderAddresses.kind = 'shipping'`.
- **Guest vs. Registered Display:**
  - `customerType`: `"registered"` when `orders.userId !== null`, else `"guest"`.
  - `customerName`: `COALESCE(users.name, orderAddresses.fullName, 'Guest')`.
  - `customerEmail`: `COALESCE(users.email, orders.guestEmail)`.
- **Indexes:** Existing `uq_orders_order_number`, `idx_orders_status_created (status, created_at)`, `idx_orders_guest_email (guest_email)`, and `idx_orders_user_created (user_id, created_at)` cover primary lookups. `LIKE '%term%'` name/email searches and `paymentStatus`/`dateFrom..dateTo` filters operate without new indexes at current scale. **No schema migration required.**
- **PII / Secret Guard:** `orders.trackingTokenHash` and `orders.idempotencyKey` are **never** selected or returned.
- **UI States:** Loading skeleton/busy state, error `StatePanel` (`tone="error"`), empty `StatePanel` ("No orders match your filters" / "No orders yet"), responsive desktop `<table>` + mobile card stack (`md:hidden`), and pagination controls.

---

## D. Order Detail Specification (`/admin/orders/[orderNumber]`)

### Displayed Authoritative Data
1. **Header:** `orderNumber`, `createdAt`, `updatedAt`, `status` badge, `paymentStatus` badge, customer type (`Registered` / `Guest`).
2. **Monetary Breakdown (Integer Paise → `formatMoney`):** `subtotalPaise`, `discountPaise` (with `couponCodeSnapshot` if present), `shippingPaise`, `taxPaise`, `totalPaise`, `currency` (`INR`).
3. **Payment Summary:** `orders.paymentStatus` plus latest `payments` rows (`provider`, `providerOrderId`, `providerPaymentId`, `amountPaise`, `status`, `failureReason`, `createdAt`) when present; explicit note when no gateway payment record exists yet (pre-Phase 4).
4. **Immutable Snapshots (Read-Only):**
   - `order_items`: `productNameSnapshot`, `productSlugSnapshot`, `variantLabelSnapshot`, `skuSnapshot`, `unitPricePaise`, `quantity`, `lineTotalPaise`.
   - `order_addresses` (`kind = "shipping"`): `fullName`, `phone`, `email`, `line1`, `line2`, `city`, `district`, `stateName`, `stateCode`, `pincode`, plus `orders.customerNotes` (read-only).
5. **Reservation Summary:** `orders.reservationExpiresAt` and `inventory_reservations` rows (variant SKU/label, `quantity`, `status`, `expiresAt`, `releasedAt`).
6. **Timeline & Audit History:**
   - `OrderTimeline` mapped from current status (with explicit cancelled state display when `status === "cancelled"`).
   - Full `order_status_history` table/list ordered chronologically (`createdAt`, `fromStatus`, `toStatus`, `note`, `actorType`, and resolved admin name/email via batch `adminUsers` lookup when `actorType === "admin"`).
7. **Strict Immutability:** Zero edit controls for items, prices, totals, shipping address, or `customerNotes`.

---

## E. Status Transition and Payment Rules

Inspected `src/features/orders/status-machine.ts`:
`ORDER_STATUS_TRANSITIONS` currently defines transitions for all 9 `OrderStatus` values, including `"refunded"` targets from `confirmed`, `processing`, `delivered`, and `cancelled`.

### Phase 3.4 Transition Matrix (Enforced by `getAllowedAdminOrderTransitions` + `transitionAdminOrderStatus`)

| Current Status | Target Status | Payment Prerequisite | Inventory Operation | History & Audit | Allowed in Phase 3.4? |
|---|---|---|---|---|---|
| `pending_payment` | `confirmed` | `paymentStatus === "paid"` required (reject `409` otherwise) | `commitOrderReservationsInTx` (`onHand -= qty`, `reserved -= qty`, reservation → `committed`) | `order_status_history` + `audit_logs` | **Yes** (only if `paid`) |
| `pending_payment` | `cancelled` | None | `releaseOrderReservationsInTx` (`reserved -= qty`, reservation → `released`) | `order_status_history` + `audit_logs` | **Yes** |
| `confirmed` | `processing` | None (already paid/confirmed) | None | `order_status_history` + `audit_logs` | **Yes** |
| `confirmed` | `cancelled` | None | **None** (no auto-restock after commit) | `order_status_history` + `audit_logs` | **Yes** |
| `processing` | `packed` | None | None | `order_status_history` + `audit_logs` | **Yes** |
| `processing` | `cancelled` | None | **None** (no auto-restock after commit) | `order_status_history` + `audit_logs` | **Yes** |
| `packed` | `shipped` | None | None | `order_status_history` + `audit_logs` | **Yes** |
| `packed` | `cancelled` | None | **None** (no auto-restock after commit) | `order_status_history` + `audit_logs` | **Yes** |
| `shipped` | `out_for_delivery` | None | None | `order_status_history` + `audit_logs` | **Yes** |
| `shipped` | `delivered` | None | None | `order_status_history` + `audit_logs` | **Yes** |
| `out_for_delivery` | `delivered` | None | None | `order_status_history` + `audit_logs` | **Yes** |
| `confirmed` / `processing` / `delivered` / `cancelled` | `refunded` | N/A | N/A | N/A | **No (Deferred to Phase 4)** |

### Handling `ORDER_STATUS_TRANSITIONS` Safely
- **Do not** remove `"refunded"` from `ORDER_STATUS_TRANSITIONS` in `src/features/orders/status-machine.ts` (preserves existing unit tests and Phase 4 compatibility).
- Instead, enforce Phase 3.4 rules in a dedicated helper (e.g. `assertPhase34AdminTransition(order, toStatus)` in `src/features/orders/admin-service.ts`):
  1. Call `assertOrderStatusTransition(order.status, toStatus)`.
  2. Reject `toStatus === "refunded"` with `ConflictError("Refund transitions are deferred until payment gateway integration.")`.
  3. If `order.status === "pending_payment"` and `toStatus === "confirmed"`, require `order.paymentStatus === "paid"`, else throw `ConflictError("Order cannot be confirmed until payment is marked paid.")`.

---

## F. Inventory Transaction Design (`commitOrderReservationsInTx`)

All steps execute inside `withTransaction()` (`src/lib/db/index.ts`) alongside the order status update:

1. **Order Lock / Atomic CAS First:**
   - Update `orders` conditionally:
     `UPDATE orders SET status = 'confirmed', updated_at = now WHERE id = order.id AND status = 'pending_payment' AND payment_status = 'paid'`
   - Check `affectedRows === 1`. If `0`, throw `ConflictError` (prevents concurrent/duplicate confirmation immediately and rolls back).
2. **Select All Reservations for Order Deterministically:**
   - Query **all** `inventory_reservations` where `orderId = order.id`, sorted by `variantId ASC, id ASC` (consistent lock order prevents deadlocks).
   - Fail closed with `ConflictError` if:
     - Any row has `status !== "active"` (rejects orders with already-`committed`, `released`, or `expired` rows).
     - Any row has `expiresAt <= now` (rejects expired active reservations).
     - More than one row exists for the same `variantId` (rejects duplicate reservation rows, since `createPendingOrder` creates exactly 1 row per `(order_id, variant_id)`).
     - The resulting `variantId -> quantity` map does not match the aggregated `order_items` `variantId -> quantity` map 1:1 (rejects missing reservations, quantity mismatches, or unexpected variants).
3. **Conditionally Transition Each Reservation to `committed`:**
   - `UPDATE inventory_reservations SET status = 'committed' WHERE id = res.id AND status = 'active'`
   - Check `affectedRows === 1` so no reservation can ever be committed twice.
4. **Atomically Decrement `onHand` and `reserved`:**
   - `UPDATE inventory SET on_hand = on_hand - res.quantity, reserved = reserved - res.quantity, updated_at = now WHERE variant_id = res.variantId AND on_hand >= res.quantity AND reserved >= res.quantity`
   - If `affectedRows !== 1`, throw `ConflictError("Inventory state changed concurrently; cannot commit reservation.")` so the entire `withTransaction()` rolls back cleanly.
   - Because both `onHand` and `reserved` decrease by `res.quantity`, `available = max(0, onHand - reserved)` remains invariant.
5. **Record Inventory Movement:**
   - Insert into `inventory_movements`: `{ variantId: res.variantId, delta: 0 /* see Open Decision #1 */, reason: "order_committed", referenceType: "order", referenceId: String(order.id), note, actorAdminId: admin.id }`.
   - Note: `src/features/inventory/admin-service.ts` already classifies `"order_committed"` under `ORDER_REASONS`.
6. **Partial Failure & TiDB Retries:**
   - `withTransaction()` wraps the entire unit of work (`orders` update + `commitOrderReservationsInTx` / `releaseOrderReservationsInTx` + `order_status_history` insert) and automatically retries on MySQL deadlocks (`1213`, `1205`) and TiDB write conflicts (`8002`, `9007`). Any thrown error rolls back all writes.
7. **Cancellation Behavior:**
   - **Pre-commit (`pending_payment` → `cancelled`):** Calls `releaseOrderReservationsInTx(tx, order.id, "released", note)` which transitions `active` → `released`, decrements `inventory.reserved`, and logs `reservation_released`.
   - **Post-commit (`confirmed`/`processing`/`packed` → `cancelled`):** Does **not** touch `inventory` or `inventory_reservations` (reservations are already `committed`; no automatic restock).

---

## G. API Design

| Endpoint | Auth & RBAC | CSRF | Validation | Success | Errors |
|---|---|---|---|---|---|
| `GET /api/admin/orders` | `requireAdminPermission("orders:read")` | N/A | `adminOrderListQuerySchema` | `200 { items, total, page, pageSize, totalPages }` | `401`, `403`, `422`, `503` |
| `GET /api/admin/orders/[orderNumber]` | `requireAdminPermission("orders:read")` | N/A | `orderNumber` param trim/upper | `200 { order }` | `401`, `403`, `404`, `503` |
| `PATCH /api/admin/orders/[orderNumber]/status` | `requireAdminPermission("orders:write")` | `assertSameOrigin(req)` | `updateAdminOrderStatusSchema` (`toStatus`, optional `note` max 255) | `200 { order }` | `401`, `403` (CSRF/RBAC), `404`, `409` (invalid/concurrent transition), `422`, `503` |

- **PII & Secret Controls:** Never return `trackingTokenHash` or `idempotencyKey`. Only return customer email/phone/address to authenticated admins with `orders:read`.
- **Transaction & Audit:** `PATCH` runs inside `withTransaction()` and calls `recordAdminAuditLog` with `action: "order.status_updated"`, `entityType: "order"`, `entityId: order.publicId`.

---

## H. Admin UI Implementation Design

- **Design Tokens:** Editorial surface (`bg-paper` `#f8f4eb`, `text-ink` `#29271d`, `bg-olive` `#3f4330`, `bg-gold/15` `#a36c17`), square borders (`border-ink/20`), `font-display` headings.
- **Reused Components:** `Breadcrumbs`, `StatePanel`, `Badge`, `Button`, `TextField`, `SelectField`, `TextAreaField`, `ConfirmDialog`, `OrderTimeline`, `formatMoney`.
- **`/admin/orders`:**
  - Filter bar (search input, order status select, payment status select, date range inputs, sort select, reset button).
  - Desktop table + mobile cards linking each row to `/admin/orders/[orderNumber]`.
  - Pagination controls, loading, empty, error, and `AdminUnauthorized` states.
- **`/admin/orders/[orderNumber]`:**
  - Read-only order summary, monetary breakdown, immutable items table, shipping address card, payment & reservation cards, `OrderTimeline`, and `order_status_history` list.
  - Status Transition Panel (rendered only when `hasAdminPermission(admin, "orders:write")`): dropdown showing **only** transitions allowed by `getAllowedAdminOrderTransitions(order)` (e.g., `confirmed` hidden/disabled with helper text if `paymentStatus !== "paid"`, `refunded` never shown), optional transition note (`maxLength={255}`), and `ConfirmDialog` before submitting `PATCH`.

---

## I. Security and Integrity Checklist

- [x] Server-side `requireAdmin()` + `orders:read` / `orders:write` on every page and API route.
- [x] `assertSameOrigin(req)` on `PATCH /api/admin/orders/[orderNumber]/status`.
- [x] Zero `trackingTokenHash` or `idempotencyKey` exposure in API/UI.
- [x] Immutable `order_items`, `order_addresses`, and monetary snapshots (no edit endpoints).
- [x] Parameterized Drizzle ORM queries only.
- [x] Zod validation on all query params and JSON bodies.
- [x] Atomic conditional `UPDATE` (`WHERE id = ? AND status = ?`) + `withTransaction()` for status and inventory updates.
- [x] No client-supplied prices, payment statuses, or stock deltas trusted.
- [x] `order_status_history` and `audit_logs` recorded on every transition.

---

## J. Testing and Verification Plan (Zero Shared TiDB Writes)

Mocked unit and API tests (excluded from `src/tests/integration/**`):
1. `src/features/orders/admin-service.test.ts`:
   - List filtering (status, paymentStatus, date range, search), sorting, pagination, guest vs. registered customer mapping.
   - Detail hydration: verifies `trackingTokenHash` is excluded and admin actor names resolve.
   - Transitions: `pending_payment` → `confirmed` rejected when `paymentStatus !== "paid"`; succeeds when `paid` and calls `commitOrderReservationsInTx`.
   - `pending_payment` → `cancelled` calls `releaseOrderReservationsInTx`.
   - Post-commit `confirmed`/`processing`/`packed` → `cancelled` does **not** restock.
   - `refunded` rejected in Phase 3.4.
   - Concurrent/duplicate transition (`affectedRows === 0`) throws `ConflictError` and rolls back.
2. `src/features/inventory/service.test.ts` (or `commit` tests):
   - `commitOrderReservationsInTx` commits `active` rows in `variantId` order, decrements `onHand` & `reserved`, inserts `order_committed` movement, throws `ConflictError` on insufficient `onHand`/`reserved`, expired `active` rows, non-`active` (`committed`/`released`/`expired`) rows on `order_id`, duplicate rows for the same `variantId`, or unexpected `variantId`s not in `order_items`.
3. `src/app/api/admin/orders/route.test.ts`:
   - `401` unauthenticated, `403` missing `orders:read` / `orders:write`, `403` CSRF mismatch, `422` invalid query/body, `409` invalid/concurrent transition, `200` success.
4. `src/features/orders/components/admin-orders-manager.test.ts`:
   - Renders empty, populated, and restricted-write states; offers only valid Phase 3.4 transitions.

**Final Verification Commands:** `pnpm typecheck`, `pnpm lint`, `pnpm test`, `pnpm build` (never `pnpm test:integration`).

---

## K. Proposed Implementation Sequence

1. **Stage 1 — Inventory Commit & Validation Schemas:**
   - Files: `src/features/inventory/service.ts`, `src/lib/validation/schemas.ts`.
   - Output: `commitOrderReservationsInTx` + Zod schemas + unit tests.
   - Acceptance: Atomic `onHand`/`reserved` commit verified with rollback tests.
2. **Stage 2 — Admin Order Service:**
   - Files: `src/features/orders/admin-service.ts`.
   - Output: `listAdminOrders`, `getAdminOrderDetail`, `getAllowedAdminOrderTransitions`, `transitionAdminOrderStatus` + unit tests.
   - Acceptance: All payment, transition, inventory, history, and audit rules pass unit tests.
3. **Stage 3 — Protected Admin Order APIs:**
   - Files: `src/app/api/admin/orders/route.ts`, `src/app/api/admin/orders/[orderNumber]/route.ts`, `src/app/api/admin/orders/[orderNumber]/status/route.ts`.
   - Output: RBAC + CSRF + Zod + `handleApiError` routes + API tests.
4. **Stage 4 — Admin Orders UI:**
   - Files: `src/app/admin/(protected)/[section]/page.tsx`, `src/app/admin/(protected)/orders/page.tsx`, `src/app/admin/(protected)/orders/[orderNumber]/page.tsx`, `src/features/orders/components/admin-orders-manager.tsx`, `src/features/orders/components/admin-order-detail.tsx`.
   - Output: Responsive list & detail UIs with `ConfirmDialog` + UI tests.
5. **Stage 5 — Verification:**
   - Run `pnpm typecheck`, `pnpm lint`, `pnpm test`, `pnpm build`, and read-only browser verification.

---

## L. Open Technical Decisions

1. **`inventory_movements.delta` value for `reason: "order_committed"`:**
   - `reserveInventoryForOrder` already records `delta: -quantity` (reducing `available`), and `releaseOrderReservationsInTx` records `delta: +quantity`. When `commitOrderReservationsInTx` decrements both `onHand` and `reserved`, `available` (`onHand - reserved`) does **not** change.
   - *Options:* Record `delta: 0` (since `available` is unchanged; note records `onHand -qty / reserved -qty`) **or** record `delta: -quantity` (reflecting physical `onHand` deduction). Recommend `delta: 0` with explicit note so summing `delta` continues to reconcile `available` stock, or confirm preference before Stage 1.
2. **Order List Pagination Style:**
   - Follow `AdminInventoryManager` / `MediaLibraryManager` (client-side `fetch("/api/admin/orders?...")` with URL query sync) vs. pure Server Component `?page=` navigation with `Pagination`. Recommend URL-synced client manager (matching Inventory & Media).

---

## Final Technical Decisions and Transaction Safety

All previously open technical decisions are now resolved, and the transaction design is finalized below.

### 1. Inventory Movement Delta (`delta = 0` for `reason: "order_committed"`)
- **Verified Codebase Semantics:**
  - `reserveInventoryForOrder` (`src/features/inventory/service.ts`) inserts `reason: "order_reserved"` with `delta: -line.quantity` (decreasing `available`).
  - `releaseOrderReservationsInTx` (`src/features/inventory/service.ts`) inserts `reason: "reservation_released"` / `"reservation_expired"` with `delta: +res.quantity` (increasing `available`).
  - `adjustInventoryStock` (`src/features/inventory/admin-service.ts`) inserts `delta = nextOnHand - current.onHand` (changing `available` by `delta`).
  - `listVariantMovements` (`src/features/inventory/admin-service.ts`) already includes `"order_committed"` in `ORDER_REASONS` and displays `delta` without summing or assuming `delta !== 0`.
  - `AdminInventoryManager` (`src/features/inventory/components/admin-inventory-manager.tsx`) renders `m.delta >= 0 ? '+${m.delta}' : m.delta`, safely supporting `0`.
  - `hasVariantHistory` (`src/features/products/admin-service.ts`) only counts `inventoryMovements` rows.
- **Decision:** Use `delta = 0` for `reason: "order_committed"` with `referenceType: "order"`, `referenceId: String(order.id)`, and note: `"onHand -<qty>; reserved -<qty>; available unchanged"`. This preserves the `available`-stock meaning of `delta` across the entire ledger with zero conflicts.

### 2. URL-Synced Client-Side Pagination (`/admin/orders`)
- **Decision:** Use URL-synced client-side API fetching to `GET /api/admin/orders`, preserving the existing design system and pagination styling (`Pagination` pattern):
  - All list state (`q`, `status`, `paymentStatus`, `dateFrom`, `dateTo`, `sort`, `page`, `pageSize`) is represented in URL query parameters (`?q=...&status=...&page=...`).
  - Server page (`src/app/admin/(protected)/orders/page.tsx`) parses and normalizes initial `searchParams` via `adminOrderListQuerySchema` (falling back safely or rendering an explicit validation error state for invalid params) and passes initial data + initial filter state to `AdminOrdersManager`.
  - Client filter/page changes update URL query parameters (`router.replace` for debounced search typing; `router.push` for page/filter/sort changes) so refresh preserves state and browser Back/Forward (`popstate` / `searchParams`) restores previous filter/page states cleanly.
  - Text search (`q`) is debounced (~300ms) and in-flight requests use `AbortController` to prevent duplicate fetches and stale responses.

### 3. Reservation Expiry Behavior
- `releaseExpiredReservations()` (`src/features/inventory/service.ts`) is only invoked via `POST /api/jobs/release-reservations` (not automatically on every web request), so an expired reservation can still have `status = "active"` and `expiresAt <= now` in the database.
- **Rule:** Inside `commitOrderReservationsInTx`, every `active` reservation for the order must satisfy `res.expiresAt > now`. If **any** active reservation has `expiresAt <= now`, confirmation **must fail** with `ConflictError("Order reservation has expired and cannot be confirmed.")` (HTTP `409`).
- Phase 3.4 will **not** extend `expiresAt`, silently recreate reservations, or introduce a new reservation workflow.

### 4. Reservation Completeness Validation
- Inside the confirmation transaction, load `order_items` for `order.id` and aggregate required quantities per `variantId`.
  - If `order_items` is empty or any item has `variantId === null`, abort with `ConflictError` (HTTP `409`).
- Load **all** `inventory_reservations` for `order.id` (all statuses, not just `status = "active"`) sorted by `variantId ASC, id ASC`.
  - Because `inventory_reservations` has no `UNIQUE(order_id, variant_id)` DB constraint and `createPendingOrder` creates exactly one `active` row per `(order_id, variant_id)` with no re-reservation workflow in the codebase, any non-`active` row (`committed`, `released`, `expired`) or duplicate row for the same `variantId` on a `pending_payment` order indicates an inconsistent state and **must** fail closed.
- Require:
  1. Every reservation row on `order.id` has `status === "active"` and `expiresAt > now`.
  2. Zero duplicate reservation rows per `variantId`.
  3. Exact 1:1 parity between the reservation `variantId -> quantity` map and the aggregated `order_items` `variantId -> quantity` map (no missing reservations, no unexpected variants, no quantity mismatch).
- If any check fails, throw `ConflictError("Order inventory reservations are missing, expired, or incomplete.")` so **nothing** is partially committed and the order remains `pending_payment`.

### 5. Payment Locking & Revalidation Inside the Transaction
- Never trust `order.status` or `order.paymentStatus` fetched prior to `withTransaction()`.
- Inside `withTransaction()`, re-read the authoritative `orders` row by `orderNumber` (`LIMIT 1`), validate `assertPhase34AdminTransition(order, toStatus)` (which enforces `order.paymentStatus === "paid"` for `pending_payment` → `confirmed` and rejects `refunded`), and then execute an **atomic conditional update**:
  - For `pending_payment` → `confirmed`: `UPDATE orders SET status = 'confirmed', updated_at = now WHERE id = ? AND status = 'pending_payment' AND payment_status = 'paid'`.
  - For all other valid transitions: `UPDATE orders SET status = ?, updated_at = now WHERE id = ? AND status = ?`.
- If `affectedRows !== 1`, throw `ConflictError("Order status or payment status changed concurrently. Refresh and try again.")` (HTTP `409`), rolling back the transaction.

### 6. Audit Transaction Atomicity (`src/features/admin/audit.ts`)
- **Inspected Gap:** `recordAdminAuditLog(input, db: FazccoDb = getDb())` currently types `db` as `FazccoDb` (not `DbExecutor`) and catches/swallows DB errors instead of throwing.
- **Resolution:** Widen `db: DbExecutor = getDb()` in `src/features/admin/audit.ts` and add `recordAdminAuditLogInTx(tx: DbTransaction, input: AdminAuditInput)` (which inserts into `auditLogs` without swallowing errors) so `orders`, `inventory_reservations`, `inventory`, `inventory_movements`, `order_status_history`, and `audit_logs` all commit or roll back together in the same `withTransaction()` call.

### 7. Idempotency & TiDB Transaction Retry Safety
- `withTransaction()` retries up to 3 times on MySQL deadlocks (`1213`, `1205`) and TiDB write conflicts (`8002`, `9007`).
- Because **all** state mutations use conditional `WHERE` guards (`orders.status = fromStatus`, `inventory_reservations.status = 'active'`, `inventory.on_hand >= qty AND inventory.reserved >= qty`) and throw on `affectedRows !== 1`, a rolled-back attempt leaves zero partial writes before retry, and two concurrent requests cannot both pass the conditional `orders` update or double-commit/double-release reservations.
- All errors map cleanly via `handleApiError`: `409` (`ConflictError` — invalid/concurrent transition, unpaid confirmation, expired/incomplete reservation), `422` (`ValidationError` — invalid query/body), `503` (`DatabaseUnavailableError` / connection errors).

### 8. Remaining Blockers
- **None.** Zero schema changes are required, all seven approved business decisions are preserved, and all technical safeguards are achievable within the existing Drizzle/TiDB architecture.

