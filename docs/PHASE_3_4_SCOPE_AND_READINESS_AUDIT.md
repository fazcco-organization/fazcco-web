# FAZCCO — Phase 3.4: Scope Discovery & Readiness Audit

**Date:** 2026-12-25  
**Audit Mode:** Strictly read-only inspection (no source code, schema, database, Cloudinary, configuration, or Git state modified).  
**Baseline Verification:** `pnpm typecheck` passed (0 errors); `pnpm test` passed (35 test files, 136 tests; integration tests excluded).

---

## 1. Roadmap Source and Exact Phase 3.4 Scope

### Roadmap Discovery
- **`docs/IMPLEMENTATION_ROADMAP.md`** defines **Phase 3** as a single top-level milestone:
  > *Full Admin Panel: admin login UI, RBAC enforcement across modules, live Dashboard queries, Products, Categories, Inventory, Orders, Customers, Shipping rules, Content/Pages, Coupons, Reports, Audit logs, CSRF Origin hardening*
- `docs/IMPLEMENTATION_ROADMAP.md` does **not** define numbered sub-phases (`3.1`–`3.4+`). Instead, sub-phase numbering was established incrementally through completed Phase 3 implementation reports:
  - **Phase 3.1:** Secure Admin Foundation (login UI, separate admin sessions, route protection, RBAC, audit helper)
  - **Phase 3.2:** Database-Backed Admin Dashboard (`/admin`, `/api/admin/dashboard`)
  - **Phase 3.3A:** Category Management (`/admin/categories`)
  - **Phase 3.3B:** Product Management (`/admin/products`, `/admin/products/new`, `/admin/products/[publicId]`)
  - **Phase 3.3C:** Inventory Management (`/admin/inventory`)
  - **Phase 3.3D:** Cloudinary Media Management (`/admin/media`)

### Identified Phase 3.4 Scope: **Admin Order Management**
No formal written specification for Phase 3.4 exists in `docs/` yet. Based on the remaining modules in `docs/IMPLEMENTATION_ROADMAP.md`, the ordering in `src/features/admin/sections.ts` (where `orders` is the first section), and `src/features/admin/dashboard-view.tsx` (where `/admin/orders` is the only Dashboard Quick Action and "View all orders" link still pointing to a placeholder), the next logical sub-phase is **Phase 3.4: Admin Order Management**.

#### Proposed Functional Requirements (Derived from `src/features/admin/sections.ts`)
1. **Order List & Search (`/admin/orders`):** Paginated, filterable, and searchable list of customer and guest orders (by order number, customer name/email, order status, payment status, date range).
2. **Order Detail View (`/admin/orders/[orderNumber]`):**
   - Authoritative order totals in integer paise (`subtotalPaise`, `discountPaise`, `shippingPaise`, `taxPaise`, `totalPaise`), currency (`INR`), and applied coupon snapshot.
   - Immutable `order_items` snapshots (product name, variant label, SKU, unit price, quantity, line total).
   - Immutable `order_addresses` shipping snapshot (full name, phone, email, address lines, city, district, state, pincode).
   - Payment summary (`paymentStatus`, `payments` records if present) and reservation expiry metadata.
   - Visual status timeline (`OrderTimeline`) and full `order_status_history` audit trail.
3. **Order Lifecycle & Status Transitions:**
   - Server-validated status updates using `ORDER_STATUS_TRANSITIONS` (`src/features/orders/status-machine.ts`).
   - Atomic inventory reservation release/commit handling on cancellation or confirmation.
   - Recording `order_status_history` (`actorType: "admin"`, `actorId: admin.publicId`) and `audit_logs` (`recordAdminAuditLog`).

#### Explicitly Excluded from Phase 3.4
- **Remaining Phase 3.5+ Admin Modules:** Customers (`/admin/customers`), Shipping rules (`/admin/shipping`), Coupons (`/admin/coupons`), Content/Pages (`/admin/content`), Reports (`/admin/reports`), Administrators (`/admin/administrators`), Store Settings (`/admin/settings`), and standalone Audit Logs viewer.
- **Phase 4 External Integrations:** Live Razorpay payment capture/refund APIs and webhooks, Brevo email sending, WhatsApp notifications, and Shiprocket shipment/AWB creation.
- **Phase 2 Storefront UI Wiring:** Wiring `src/features/checkout/checkout-form.tsx`, `BagProvider`, and customer account pages to backend APIs (currently still using `PendingForm`).

---

## 2. Current Implementation Status

| Area | Status | Notes |
|---|---|---|
| Phase 1 & Phase 2 Backend | ✅ Complete | 34-table Drizzle schema (`drizzle/0000_wandering_bushwacker.sql`), `scrypt` + SHA-256 sessions, CSRF `assertSameOrigin`, RBAC `permissions.ts`, MySQL rate limiter, storefront APIs. |
| Phase 3.1 — Admin Foundation | ✅ Complete | `/admin/login`, `/api/admin/auth/{login,logout,me}`, `src/app/admin/(protected)/layout.tsx`, `AdminShell`, `AdminNav`, `recordAdminAuditLog`. |
| Phase 3.2 — Admin Dashboard | ✅ Complete | `src/features/admin/dashboard.ts`, `dashboard-view.tsx`, `/api/admin/dashboard` (links directly to `/admin/orders`). |
| Phase 3.3A–D — Catalog, Inventory & Media | ✅ Complete | `/admin/categories`, `/admin/products`, `/admin/inventory`, `/admin/media` and corresponding `/api/admin/*` routes. |
| Order Status Machine | ✅ Implemented | `src/features/orders/status-machine.ts` (`ORDER_STATUS_TRANSITIONS`, `canTransitionOrderStatus`, `assertOrderStatusTransition`) + unit tests. |
| Customer & Guest Order Service | ✅ Implemented | `src/features/orders/service.ts` (`createPendingOrder`, `listCustomerOrders`, `getCustomerOrderByNumber`, `trackGuestOrder`). |
| Admin Orders UI & APIs | ⬜ Placeholder | `/admin/orders` renders `src/app/admin/(protected)/[section]/page.tsx` ("Coming in Phase 3.2+"). No `/api/admin/orders` routes or `src/features/orders/admin-service.ts` exist. |
| Inventory Commit on Fulfillment | ⬜ Missing | `src/features/inventory/service.ts` has `reserveInventoryForOrder` and `releaseOrderReservationsInTx`, but no `commitOrderReservationsInTx` to deduct `onHand` when reserved stock is committed. |

---

## 3. Dependency Assessment

### Satisfied Dependencies
- **Auth, RBAC & CSRF (`src/lib/auth/`):** `requireAdmin()`, `requireAdminPermission("orders:read" | "orders:write")`, and `assertSameOrigin()` are ready. `DEFAULT_ROLE_PERMISSIONS` already grants `orders:read` and `orders:write` to `super_admin`, `store_manager`, and `order_fulfillment`.
- **Audit Logging (`src/features/admin/audit.ts`):** `recordAdminAuditLog()` writes to `audit_logs`.
- **Database Schema (`src/lib/db/schema/commerce.ts`):** `orders`, `order_items`, `order_addresses`, `order_status_history`, `payments`, `payment_events`, `inventory_reservations`, `inventory_movements`, and `notifications` are already defined in `0000_wandering_bushwacker.sql`.
- **UI Primitives & Design System:** `Breadcrumbs`, `StatePanel`, `Badge`, `Button`, `Fields`, `Modal`, `ConfirmDialog`, `OrderTimeline`, and `formatMoney()` (INR paise formatting) are ready.

### Unmet / External Dependencies
- **Phase 4 Payment & Notification Providers:** Razorpay capture/refunds, Brevo email, WhatsApp, and Shiprocket are not implemented yet. Orders created via `POST /api/orders` remain in `status: "pending_payment"` / `paymentStatus: "pending"`.
- **Storefront Checkout Wiring:** `src/features/checkout/checkout-form.tsx` still uses `PendingForm`, so storefront UI checkouts do not yet create live orders (orders can only be created via `POST /api/orders`).

---

## 4. Database and Migration Impact

- **Core Order Management:** **No schema changes or migrations are required** to implement admin order listing, order detail inspection, status transitions, `order_status_history` logging, `audit_logs` recording, or reservation release/commit.
- **Potential Schema Gaps (Depending on Scope Decisions):**
  - **Internal Admin Notes:** `orders` has `customerNotes` (`customer_notes`), and `order_status_history` has `note` (`varchar(255)`) with a required `toStatus`. There is no dedicated `internal_notes` column or `order_notes` table.
  - **Shipment / Tracking References:** `orders` has no `tracking_number` or `courier_name` columns (shipment tracking is listed under the `shipping` section in `sections.ts` and deferred to Phase 4 Shiprocket or a dedicated `shipments` table).
- **Database Operational Constraints:**
  - Single shared TiDB Cloud database (`fazcco-web-db`); no separate dev/test DB exists.
  - All multi-table writes (order status update + `order_status_history` + `inventory` / `inventory_reservations` / `inventory_movements`) must use `withTransaction()` for TiDB optimistic write-conflict retries.
  - Never run `pnpm test:integration` against `fazcco-web-db`.

---

## 5. Security Assessment

1. **Authentication & RBAC Enforcement:**
   - Every `/admin/orders/**` Server Component page and `/api/admin/orders/**` route handler must enforce `requireAdmin()` and `requireAdminPermission("orders:read")` (reads) or `requireAdminPermission("orders:write")` (mutations).
2. **CSRF Protection:**
   - All state-changing `/api/admin/orders/**` routes (`PATCH`, `POST`) must call `assertSameOrigin(req)`.
3. **PII & Token Protection:**
   - **Never** expose `orders.trackingTokenHash` in any admin DTO, API response, or client component.
   - Customer PII (`guestEmail`, `guestPhone`, `order_addresses`) must only be returned to authenticated admins with `orders:read`.
4. **Server-Authoritative Integrity:**
   - Monetary fields (`subtotalPaise`, `discountPaise`, `shippingPaise`, `taxPaise`, `totalPaise`) and immutable `order_items` / `order_addresses` snapshots must remain strictly read-only in admin.
   - Status transitions must be validated via `assertOrderStatusTransition()` inside `withTransaction()` with an atomic conditional update (`WHERE id = ? AND status = ?`) to prevent concurrent double-transitions or duplicate stock releases.
   - Cancellation of orders with active `inventory_reservations` must call `releaseOrderReservationsInTx()` in the same transaction so reserved stock is never leaked.

---

## 6. Identified Risks and Unresolved Decisions

The following decisions should be resolved before implementation begins:

1. **Exact Phase 3.4 Scope (Orders Only vs. Orders + Customers):**
   - *Decision needed:* Should Phase 3.4 cover **Admin Order Management only** (`/admin/orders` and `/admin/orders/[orderNumber]`), leaving Customers (`/admin/customers`) for Phase 3.5? *(Recommended: Orders only, matching the focused scope of Phases 3.3A–D.)*
2. **Pre-Phase 4 Payment & Confirmation Gate:**
   - *Decision needed:* Before Razorpay (Phase 4) is integrated, all orders start as `pending_payment` / `pending`. Should admins be allowed to manually transition `pending_payment` → `confirmed` (e.g., for manual verification/COD), or should `pending_payment` → `confirmed` be restricted until payment is `paid`?
3. **Inventory Commit & Restock Semantics:**
   - *Decision needed:* Currently, `reserveInventoryForOrder` increments `inventory.reserved` without decrementing `inventory.onHand`. At which status transition (`confirmed`, `packed`, or `shipped`) should `commitOrderReservationsInTx` mark `inventory_reservations.status = 'committed'` and decrement both `onHand` and `reserved`? And if an order is cancelled or refunded *after* commit, should `onHand` be automatically restocked?
4. **Refunds Pre-Phase 4:**
   - *Decision needed:* `ORDER_STATUS_TRANSITIONS` allows transitions to `refunded`, but Razorpay refund execution is in Phase 4. Should `refunded` transitions be disabled/deferred until Phase 4, or allowed as a manual status record?
5. **Internal Notes & Customer Notifications:**
   - *Decision needed:* Should admin internal notes be stored in `order_status_history.note` (zero migration) or deferred? Should "Trigger customer notifications" (`sections.ts`) be deferred to Phase 4 (Brevo/WhatsApp) rather than enqueueing unprocessed `notifications` rows in Phase 3.4?

---

## 7. Recommended Implementation Stages

1. **Stage 1 — Decision Sign-Off:** Confirm the 5 unresolved scope, payment, inventory-commit, refund, and notes/notification decisions above.
2. **Stage 2 — Backend Services & Validation:**
   - Add Zod query/mutation schemas in `src/lib/validation/schemas.ts`.
   - Implement `commitOrderReservationsInTx` (and post-commit restock if approved) in `src/features/inventory/service.ts`.
   - Implement `src/features/orders/admin-service.ts` (paginated list/filter, order detail hydration without `trackingTokenHash`, transactional status transition + audit log + `order_status_history`).
3. **Stage 3 — Protected Admin APIs:**
   - `GET /api/admin/orders` (`orders:read`)
   - `GET /api/admin/orders/[orderNumber]` (`orders:read`)
   - `PATCH /api/admin/orders/[orderNumber]/status` (`orders:write` + `assertSameOrigin`)
4. **Stage 4 — Admin UI:**
   - Update `src/app/admin/(protected)/[section]/page.tsx` to exclude `"orders"` from `generateStaticParams()`.
   - Build `/admin/orders` (`src/app/admin/(protected)/orders/page.tsx`) and `/admin/orders/[orderNumber]` (`src/app/admin/(protected)/orders/[orderNumber]/page.tsx`) with editorial styling (`paper`/`ink`/`olive`/`gold`), responsive table/cards, `OrderTimeline`, and status transition controls.
5. **Stage 5 — Verification:**
   - Add mocked unit & API route tests (zero writes to TiDB).
   - Run `pnpm typecheck`, `pnpm lint`, `pnpm test`, `pnpm build`, and read-only browser verification.

---

## 8. Readiness Verdict

**Verdict: READY WITH DECISIONS**

The codebase, database schema, RBAC/CSRF security layer, `ORDER_STATUS_TRANSITIONS` state machine, and test baseline (`pnpm typecheck` and 136 unit tests passing) are ready for **Phase 3.4: Admin Order Management**, with **zero database migrations required** for core order management. Implementation should proceed once the 5 commercial and operational decisions in Section 6 are confirmed.
