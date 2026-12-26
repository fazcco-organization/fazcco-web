# FAZCCO — Admin Coupons Management: Read-Only Audit

**Audit Date:** 2026-12-26  
**Scope:** Database schema, backend services, API routes, storefront/admin UI, checkout integration, and security/architecture for the Admin Coupons Management module.  
**Status:** Read-only audit complete. No application code or database schemas were modified.

---

## Executive Summary

The FAZCCO codebase already has a **solid, production-oriented foundation** for coupons at the database, checkout, and RBAC levels:
- `coupons` and `coupon_usage` tables are already defined in Drizzle (`src/lib/db/schema/commerce.ts`) and present in the initial SQL migration (`drizzle/0000_wandering_bushwacker.sql`). **No database migration is required** for the core Admin Coupons Management module.
- Storefront coupon validation, integer-paise discount calculation, atomic `used_count` claiming, and checkout UI (`src/features/coupons/service.ts`, `src/features/cart/service.ts`, `src/features/orders/service.ts`, `src/features/checkout/checkout-form.tsx`) are already implemented.
- Admin RBAC permission (`coupons:write`) and navigation entry (`coupons` in `src/features/admin/sections.ts`) already exist.

What is **missing** is the Admin CRUD layer: admin service, Zod validation schemas, `/api/admin/coupons` routes, `/admin/coupons` page, and the admin UI manager component. Additionally, several **lifecycle and concurrency risks** were identified around releasing coupon usage on expired/cancelled unpaid orders and rate-limiting coupon validation endpoints.

---

## 1. Existing Coupon Architecture

| Area | Status | Notes |
| --- | --- | --- |
| Database Schema (`coupons`, `coupon_usage`) | `PASS` | Full schema and indexes already exist in `src/lib/db/schema/commerce.ts` and `drizzle/0000_wandering_bushwacker.sql`. |
| Checkout Validation & Paise Calculation | `PASS` | `evaluateCouponRule` and `validateCouponForCheckout` in `src/features/coupons/service.ts` compute server-authoritative discounts in integer paise. |
| Atomic Usage Claiming on Order Creation | `PASS` | `claimCouponUsageInTx` atomically increments `used_count` inside `createPendingOrder` transaction. |
| Storefront Checkout Coupon UI | `PASS` | `src/features/checkout/checkout-form.tsx` supports applying/removing coupons and handles server validation errors. |
| Admin RBAC & Navigation Wiring | `PASS` | `coupons:write` permission in `src/lib/auth/permissions.ts` and `coupons` section in `src/features/admin/sections.ts`. |
| Coupon Release on Unpaid Order Expiry/Cancel | `RISK` | Expired reservations, failed payments, and cancelled `pending_payment` orders do not release `coupon_usage` or decrement `coupons.usedCount`. |
| Guest `perUserLimit` Pre-Order Check & Race | `PARTIAL` | `perUserLimit` is checked by `guestEmail` at `POST /api/orders`, but not at `POST /api/checkout/quote` or `POST /api/cart/coupon`, and lacks an atomic lock/check inside `claimCouponUsageInTx`. |
| Coupon Endpoint Rate Limiting | `RISK` | `POST /api/cart/coupon` and `POST /api/checkout/quote` lack `enforceRateLimit`, allowing coupon code enumeration. |
| Admin Coupons Backend Service & APIs | `MISSING` | No `src/features/coupons/admin-service.ts` or `/api/admin/coupons` routes exist. |
| Admin Coupons UI Page & Manager | `MISSING` | `/admin/coupons` currently falls through to the `[section]/page.tsx` "Coming in Phase 3.2+" placeholder. |
| Product / Category Coupon Restrictions | `MISSING` | Not supported in schema or service (out of scope for minimal CRUD unless explicitly requested). |

---

## 2. Database Tables and Fields

Inspected in `src/lib/db/schema/commerce.ts` and verified in `drizzle/0000_wandering_bushwacker.sql`:

### `coupons` (`src/lib/db/schema/commerce.ts:41-63`)
| Column | Type / Constraints | Notes |
| --- | --- | --- |
| `id` | `bigint unsigned` PK, auto-increment | Internal primary key |
| `public_id` | `char(26)` NOT NULL, UNIQUE | ULID public identifier |
| `code` | `varchar(64)` NOT NULL, UNIQUE (`uq_coupons_code`) | Uppercase coupon code |
| `description` | `varchar(255)` NULL | Admin/internal description |
| `discount_type` | `enum('percentage', 'fixed')` NOT NULL | Discount calculation mode |
| `discount_value` | `int unsigned` NOT NULL | `1..100` for `percentage`, or integer paise for `fixed` |
| `max_discount_paise` | `int unsigned` NULL | Optional cap for percentage discounts |
| `min_order_paise` | `int unsigned` NOT NULL DEFAULT `0` | Minimum subtotal in paise |
| `usage_limit` | `int unsigned` NULL | Global max redemptions (`NULL` = unlimited) |
| `per_user_limit` | `int unsigned` NULL | Per-customer max redemptions (`NULL` = unlimited) |
| `used_count` | `int unsigned` NOT NULL DEFAULT `0` | Atomic redemption counter |
| `starts_at` | `datetime(3)` NULL | Optional UTC activation timestamp |
| `expires_at` | `datetime(3)` NULL | Optional UTC expiry timestamp |
| `is_active` | `boolean` NOT NULL DEFAULT `true` | Active/inactive toggle |
| `created_at` | `datetime(3)` NOT NULL | Default `CURRENT_TIMESTAMP(3)` |
| `updated_at` | `datetime(3)` NOT NULL | Auto-updated |

- **Indexes:** `uq_coupons_code` on `(code)`, `idx_coupons_active_dates` on `(is_active, starts_at, expires_at)`.

### `coupon_usage` (`src/lib/db/schema/commerce.ts:140-159`)
| Column | Type / Constraints | Notes |
| --- | --- | --- |
| `id` | `bigint unsigned` PK, auto-increment | Primary key |
| `coupon_id` | `bigint unsigned` NOT NULL, FK -> `coupons.id` (`ON DELETE RESTRICT`) | Prevents hard-deleting used coupons |
| `order_id` | `bigint unsigned` NOT NULL, FK -> `orders.id` (`ON DELETE RESTRICT`), UNIQUE (`uq_coupon_usage_order_id`) | 1 coupon usage per order |
| `user_id` | `bigint unsigned` NULL, FK -> `users.id` (`ON DELETE SET NULL`) | Registered customer ID |
| `guest_email` | `varchar(255)` NOT NULL | Normalized lowercase email (used for guest `perUserLimit`) |
| `discount_paise` | `int unsigned` NOT NULL | Discount applied in paise |
| `created_at` | `datetime(3)` NOT NULL | Default `CURRENT_TIMESTAMP(3)` |

- **Indexes:** `uq_coupon_usage_order_id` on `(order_id)`, `idx_coupon_usage_coupon_user` on `(coupon_id, user_id)`, `idx_coupon_usage_coupon_email` on `(coupon_id, guest_email)`.

### Related Columns in Other Tables
- `carts.coupon_code` (`varchar(64)` NULL) in `src/lib/db/schema/commerce.ts:13`
- `orders.discount_paise` (`int unsigned` NOT NULL DEFAULT `0`), `orders.coupon_id` (`FK -> coupons.id`, `ON DELETE SET NULL`), `orders.coupon_code_snapshot` (`varchar(64)` NULL) in `src/lib/db/schema/commerce.ts:117-122`

### Migrations & Seed Data
- **Migration:** `drizzle/0000_wandering_bushwacker.sql` already includes `coupons`, `coupon_usage`, `carts.coupon_code`, and `orders.coupon_id` / `orders.coupon_code_snapshot` / `orders.discount_paise`.
- **Seed Data:** `scripts/seed/run.ts:15` explicitly states it does not seed coupons.

---

## 3. Existing API Endpoints

### Storefront Endpoints (Existing)
| Endpoint | File | Status | Behavior |
| --- | --- | --- | --- |
| `POST /api/cart/coupon` | `src/app/api/cart/coupon/route.ts` | `PASS` | CSRF-checked, Zod-validated (`applyCouponSchema`), validates coupon via `validateCouponForCheckout` (with `userId` if signed in), stores normalized code on `carts.coupon_code`. |
| `POST /api/checkout/quote` | `src/app/api/checkout/quote/route.ts` | `PASS` | CSRF-checked, Zod-validated (`checkoutQuoteSchema`), calls `computeCheckoutQuote` which validates coupon and computes `discountPaise`, `shippingPaise`, `taxPaise`, and `totalPaise`. |
| `POST /api/orders` | `src/app/api/orders/route.ts` | `PASS` | CSRF-checked, Zod-validated (`createOrderSchema`), calls `createPendingOrder` which re-validates coupon and claims usage atomically. |

### Admin Endpoints (Missing)
| Endpoint | Status | Notes |
| --- | --- | --- |
| `GET /api/admin/coupons` | `MISSING` | List coupons with search, status filter (`all` / `active` / `inactive` / `expired` / `scheduled`), pagination. |
| `POST /api/admin/coupons` | `MISSING` | Create a new coupon. |
| `GET /api/admin/coupons/[publicId]` | `MISSING` | Fetch single coupon details + usage summary. |
| `PATCH /api/admin/coupons/[publicId]` | `MISSING` | Update coupon fields or toggle `isActive`. |
| `DELETE /api/admin/coupons/[publicId]` | `MISSING` | Delete unused coupon (must fail with `ConflictError` if `coupon_usage` / `usedCount > 0` exists due to `ON DELETE RESTRICT`). |

---

## 4. Existing Frontend Functionality

### Admin UI
- **Navigation & Permissions:** `src/features/admin/sections.ts:50-55` already registers `slug: "coupons"`, `label: "Coupons"`, `requiredAnyPermissions: ["coupons:write"]`. `src/features/admin/admin-nav.tsx` automatically shows it for `super_admin` and `store_manager`.
- **Current Route:** `/admin/coupons` is handled by `src/app/admin/(protected)/[section]/page.tsx`, which renders a "Coming in Phase 3.2+" placeholder.
- **Reusable UI Components & Reference Pattern:**
  - `src/app/admin/(protected)/shipping/page.tsx` and `src/features/shipping/components/admin-shipping-manager.tsx` provide the exact pattern for an admin management page (Server Component loading initial data + Client manager with search/filters, status badges, inline feedback banners, `Modal` for create/edit, and `ConfirmDialog` for destructive actions).
  - Reusable primitives in `src/components/ui/`: `Modal`, `ConfirmDialog` (`modal.tsx`), `Badge` (`badge.tsx`), `Button` (`button.tsx`), `TextField`, `SelectField`, `CheckboxField`, `TextAreaField` (`fields.tsx`), `Pagination` (`pagination.tsx`), and `StatePanel` / `Breadcrumbs` (`src/components/shared/states.tsx`).
  - Money formatting helper: `formatMoney` in `src/lib/money.ts`.

### Storefront UI
- **Checkout (`src/features/checkout/checkout-form.tsx`):** Provides coupon code input, Apply/Remove actions, live `/api/checkout/quote` recalculation, and automatic clearing/error display if a coupon becomes invalid.
- **Order Summary (`src/features/cart/bag-parts.tsx`):** Displays `Discount` row from quote totals.
- **Customer Order Detail (`src/app/(storefront)/account/orders/[id]/page.tsx`):** Displays `Discount (CODE)` when `discountPaise > 0`.

---

## 5. Checkout Integration Details

Inspected in `src/features/coupons/service.ts`, `src/features/cart/service.ts`, `src/features/orders/service.ts`, `src/features/inventory/service.ts`, `src/features/orders/admin-service.ts`, and `src/features/payments/service.ts`:

1. **Validation & Discount Calculation (`PASS`):**
   - `evaluateCouponRule` (`src/features/coupons/service.ts:28-72`) enforces `isActive`, `startsAt`, `expiresAt`, `usageLimit` (`usedCount >= usageLimit`), `perUserLimit`, and `minOrderPaise`.
   - Percentage discounts use `Math.floor((subtotalPaise * pct) / 100)` capped at `maxDiscountPaise` (if set), and all discounts are clamped to `[0, subtotalPaise]`.
   - Shipping (`calculateShipping`) and exclusive tax (`computeOrderTotals`) are computed on `subtotalPaise - discountPaise`.
2. **Order Creation Transaction (`PASS`):**
   - `createPendingOrder` (`src/features/orders/service.ts:169-316`) runs inside `withTransaction`: computes authoritative quote, inserts `orders` with `couponId` and `couponCodeSnapshot`, reserves inventory, calls `claimCouponUsageInTx`, and clears the cart.
   - `claimCouponUsageInTx` atomically updates `coupons.usedCount = usedCount + 1` with `WHERE id = ? AND (usage_limit IS NULL OR used_count < usage_limit)`, throwing `ValidationError` if exhausted.
3. **Unpaid Order Expiration / Cancellation / Payment Failure (`RISK`):**
   - `releaseExpiredReservations` (`src/features/inventory/service.ts:235-278`) transitions expired `pending_payment` orders to `cancelled` / `paymentStatus: "failed"` and releases stock, **but does not release `coupon_usage` or decrement `coupons.usedCount`**.
   - `updateAdminOrderStatus` (`src/features/orders/admin-service.ts:504-512`) cancels `pending_payment` orders and releases stock, **but does not release `coupon_usage` or decrement `coupons.usedCount`**.
   - `processRazorpayWebhook` (`src/features/payments/service.ts:405-443`) marks `paymentStatus: "failed"` on `payment.failed`, **but does not release coupon usage**.
4. **Checkout Invalid Coupon Behavior (`PASS`):**
   - If a coupon becomes inactive, expired, or exhausted between quote and `POST /api/orders`, `createPendingOrder` rejects with `400 ValidationError` and rolls back the transaction without reserving stock or creating an order.

---

## 6. Security and Validation Findings

| Control | Status | Details |
| --- | --- | --- |
| **RBAC Permissions** | `PASS` | `coupons:write` is defined in `src/lib/auth/permissions.ts:14` and granted to `super_admin` and `store_manager` (`order_fulfillment` is excluded). Admin routes must call `await requireAdminPermission("coupons:write")`. |
| **CSRF Protection** | `PASS` | `assertSameOrigin(req)` (`src/lib/auth/csrf.ts`) validates `Origin`, `Referer`, and `Sec-Fetch-Site` on all non-safe HTTP methods. Must be called on `POST`, `PATCH`, `DELETE` admin coupon routes. |
| **Zod Validation** | `PARTIAL` | `applyCouponSchema`, `checkoutQuoteSchema`, and `createOrderSchema` exist in `src/lib/validation/schemas.ts`. Admin create/update/query Zod schemas are missing and must enforce `discountValue` bounds (`1..100` for `percentage`, `>= 1` paise for `fixed`), `startsAt < expiresAt`, and uppercase code normalization. |
| **Rate Limiting** | `RISK` | `POST /api/cart/coupon` and `POST /api/checkout/quote` do not call `enforceRateLimit` (`src/lib/auth/rate-limit.ts`), exposing coupon codes to brute-force probing. |
| **Transaction Boundaries & Audit Logging** | `PASS` | `withTransaction` (`src/lib/db/tx.ts`) and `recordAdminAuditLogInTx` (`src/features/admin/audit.ts`) are established patterns (e.g. `shipping/admin-service.ts`) and should be used for all admin coupon mutations. |
| **Server-Authoritative Pricing** | `PASS` | Client never supplies discount amounts; server always computes `discountPaise` from DB `coupons` rules. |
| **Per-User Limit Concurrency** | `RISK` | `validateCouponForCheckout` checks `perUserLimit` outside `claimCouponUsageInTx` without locking, allowing concurrent guest/user checkouts with different idempotency keys to exceed `perUserLimit`. |

---

## 7. Missing Functionality

1. **Admin Coupon Service (`src/features/coupons/admin-service.ts`):**
   - Paginated list with search (`code`, `description`) and status filter (`all`, `active`, `inactive`, `scheduled`, `expired`), plus summary counts.
   - Get single coupon by `publicId`.
   - Create coupon (duplicate `code` -> `ConflictError`, `ulid()` for `publicId`, `recordAdminAuditLogInTx`).
   - Update coupon (`PATCH` with partial fields, duplicate `code` check, date/value consistency validation, `recordAdminAuditLogInTx`).
   - Delete coupon (`DELETE` only when `usedCount === 0` and no `coupon_usage` rows exist; otherwise throw `ConflictError` instructing admin to deactivate instead).
2. **Admin Validation Schemas (`src/lib/validation/schemas.ts`):**
   - `adminCouponListQuerySchema`, `createAdminCouponSchema`, `patchAdminCouponSchema`, `couponPublicIdSchema`.
3. **Admin API Routes:**
   - `src/app/api/admin/coupons/route.ts` (`GET`, `POST`)
   - `src/app/api/admin/coupons/[publicId]/route.ts` (`GET`, `PATCH`, `DELETE`)
4. **Admin Frontend Page & Component:**
   - `src/app/admin/(protected)/coupons/page.tsx`
   - `src/features/coupons/components/admin-coupons-manager.tsx`
   - Remove `s.slug !== "coupons"` exclusion from `src/app/admin/(protected)/[section]/page.tsx`.
5. **Tests:**
   - Unit tests for `admin-service.ts` and route tests for `/api/admin/coupons`.

---

## 8. Exact Files That Need Modification or Creation

### New Files
- `src/features/coupons/admin-service.ts` — Admin coupon CRUD, filtering, conflict checks, and audit logging.
- `src/features/coupons/admin-service.test.ts` — Unit tests for admin coupon service & validation rules.
- `src/app/api/admin/coupons/route.ts` — `GET` (list) and `POST` (create) handlers.
- `src/app/api/admin/coupons/[publicId]/route.ts` — `GET`, `PATCH`, and `DELETE` handlers.
- `src/app/api/admin/coupons/route.test.ts` — Route tests (auth, RBAC, CSRF, Zod, CRUD).
- `src/app/admin/(protected)/coupons/page.tsx` — Protected admin page (Server Component).
- `src/features/coupons/components/admin-coupons-manager.tsx` — Client UI manager (table, filters, create/edit modal, toggle active, delete confirmation).

### Existing Files to Modify
- `src/lib/validation/schemas.ts` — Add admin coupon Zod schemas.
- `src/app/admin/(protected)/[section]/page.tsx` — Exclude `"coupons"` from `generateStaticParams` so `/admin/coupons` resolves to the new dedicated page.

### Optional Hardening Files (Phase 2 / Risk Mitigation)
- `src/features/coupons/service.ts` — Add `releaseCouponUsageInTx(tx, orderId)` helper and re-check `perUserLimit` inside `claimCouponUsageInTx`.
- `src/features/inventory/service.ts` — Call `releaseCouponUsageInTx` inside `releaseExpiredReservations`.
- `src/features/orders/admin-service.ts` — Call `releaseCouponUsageInTx` when cancelling `pending_payment` orders.
- `src/app/api/cart/coupon/route.ts` & `src/app/api/checkout/quote/route.ts` — Add `enforceRateLimit` for coupon probing protection.

---

## 9. Is Any Database Migration Genuinely Necessary?

**No.**  
`coupons` and `coupon_usage` already exist in `src/lib/db/schema/commerce.ts` and `drizzle/0000_wandering_bushwacker.sql` with all required columns (`public_id`, `code`, `description`, `discount_type`, `discount_value`, `max_discount_paise`, `min_order_paise`, `usage_limit`, `per_user_limit`, `used_count`, `starts_at`, `expires_at`, `is_active`, `created_at`, `updated_at`) and indexes.

A migration would only be needed in the future if product-level or category-level coupon restrictions were added.

---

## 10. Prioritized, Minimal Implementation Roadmap

1. **Priority 1 — Validation & Admin Service (`src/lib/validation/schemas.ts`, `src/features/coupons/admin-service.ts`):**
   - Add Zod schemas with cross-field validation (`percentage` 1..100, `fixed` >= 1 paise, `startsAt < expiresAt`, uppercase `code`).
   - Implement `listAdminCoupons`, `getAdminCouponByPublicId`, `createAdminCoupon`, `patchAdminCoupon`, and `deleteAdminCoupon` using `withTransaction` and `recordAdminAuditLogInTx`.
2. **Priority 2 — Admin API Routes (`src/app/api/admin/coupons/route.ts`, `src/app/api/admin/coupons/[publicId]/route.ts`):**
   - Enforce `assertSameOrigin(req)` on mutations, `requireAdminPermission("coupons:write")`, and `parseJsonBody`.
3. **Priority 3 — Admin UI (`src/app/admin/(protected)/coupons/page.tsx`, `src/features/coupons/components/admin-coupons-manager.tsx`, `[section]/page.tsx`):**
   - Follow the `shipping` admin pattern: Server Component initial load + Client table with search/status filter, create/edit modal (INR-to-paise conversion for fixed/min/max fields), quick active/inactive toggle, and delete confirmation for unused coupons.
4. **Priority 4 — Tests (`admin-service.test.ts`, `route.test.ts`):**
   - Verify RBAC (`403` without `coupons:write`), CSRF, duplicate code `409`, percentage/fixed bounds, delete restriction when `usedCount > 0`, and `pnpm typecheck && pnpm lint && pnpm test`.
5. **Priority 5 — Checkout & Lifecycle Hardening (Recommended Follow-up):**
   - Release `coupon_usage` and decrement `used_count` when `pending_payment` orders expire or are cancelled.
   - Add `enforceRateLimit` to `POST /api/cart/coupon` and `POST /api/checkout/quote`.
