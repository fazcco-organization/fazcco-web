# FAZCCO — Admin Customers Management: Read-Only Audit

**Audit Date:** 2026-12-26  
**Scope:** Database schema, Drizzle migrations, backend services, authentication & RBAC, security & privacy, storefront/admin UI, and implementation roadmap for Admin Customers Management.  
**Status:** Read-only audit complete. No application source code, database schemas, or migrations were modified.

---

## Executive Summary

The FAZCCO codebase already has a **strong foundation** for both registered and guest customers at the schema, authentication, and order-tracking levels:

- **Registered customers** are stored in `users` (`src/lib/db/schema/identity.ts`) with `publicId`, `email`, `name`, `phone`, `passwordHash`, `emailVerifiedAt`, `isActive`, `createdAt`, and `updatedAt`, plus saved `addresses` and isolated `customer_sessions`.
- **Account deactivation is already enforced in customer auth:** `loginCustomer`, `getCustomerFromSessionToken`, and `requestPasswordReset` in `src/lib/auth/customer-auth.ts` all check `user.isActive`, and `revokeAllCustomerSessions(userId)` already exists.
- **Guest customers** do not have user accounts and are represented cleanly through `orders` (`userId = NULL`, `guestEmail`, `guestPhone`) and `order_addresses` (`kind = "shipping"`, `fullName`, `phone`, `email`, address fields).
- **No database migration is required** for the core Admin Customers Management module. All required tables, columns, and primary indexes already exist in `drizzle/0000_wandering_bushwacker.sql`.
- **Admin navigation & read permission** (`customers` in `src/features/admin/sections.ts` and `customers:read` in `src/lib/auth/permissions.ts`) already exist.

What is **missing** is the Admin Customers backend service, Zod query/mutation schemas, `/api/admin/customers` API routes, a dedicated write permission (`customers:write`) for account deactivation/reactivation, and the `/admin/customers` UI page and components.

---

## 1. Existing Customer Architecture

| Area | Status | Notes |
| --- | --- | --- |
| Registered Customer Schema (`users`, `addresses`, `customer_sessions`) | `PASS` | Defined in `src/lib/db/schema/identity.ts` and present in `drizzle/0000_wandering_bushwacker.sql`. |
| Guest Customer Representation (`orders`, `order_addresses`) | `PASS` | Guest checkout creates `orders` with `userId = NULL`, `guestEmail`, `guestPhone`, and `order_addresses` (`kind = 'shipping'`). |
| Customer Auth & `isActive` Enforcement | `PASS` | `src/lib/auth/customer-auth.ts` enforces `isActive` on login, session lookup, and password reset; `revokeAllCustomerSessions` exists. |
| Storefront Customer Self-Service (`/account*`) | `PASS` | `src/features/customers/service.ts` and `src/app/(storefront)/account/*` handle profile, addresses, and own order history. |
| Admin Navigation & `customers:read` Permission | `PASS` | `customers` section in `src/features/admin/sections.ts` and `customers:read` in `src/lib/auth/permissions.ts`. |
| Admin Order Customer Display | `PASS` | `src/features/orders/admin-service.ts` already joins `users` and `order_addresses` to classify `registered` vs `guest` orders. |
| Admin Customer Write Permission (`customers:write`) | `MISSING` | Only `customers:read` exists in `ADMIN_PERMISSIONS`; `order_fulfillment` has `customers:read` and must not gain deactivation rights. |
| Admin Customers Service (`admin-service.ts`) | `MISSING` | No admin listing, aggregation, profile detail, or status-toggle service exists in `src/features/customers/`. |
| Admin Customers API Routes (`/api/admin/customers*`) | `MISSING` | No admin customer endpoints exist under `src/app/api/admin/`. |
| Admin Customers UI (`/admin/customers`) | `MISSING` | `/admin/customers` currently renders the `src/app/admin/(protected)/[section]/page.tsx` placeholder ("Coming in Phase 3.2+"). |
| Search Performance on Unindexed Name/Phone Columns | `RISK` | `users.name`, `users.phone`, and `orders.guest_phone` are not indexed; `LIKE '%term%'` will scan tables as volume grows. |
| Guest Identity & Email Overlap | `RISK` | A registered customer's email may also appear on older `user_id IS NULL` guest orders; these must not be auto-merged or conflated. |

---

## 2. Registered Customer Data Model

Inspected in `src/lib/db/schema/identity.ts` and verified in `drizzle/0000_wandering_bushwacker.sql`:

### `users` (`src/lib/db/schema/identity.ts:4-18`)
| Column | Type / Constraints | Admin Exposure | Notes |
| --- | --- | --- | --- |
| `id` | `bigint unsigned` PK, auto-increment | Internal only | Used for joins (`orders.userId`, `addresses.userId`) |
| `public_id` | `char(26)` NOT NULL, UNIQUE | Safe (`publicId`) | ULID public identifier for API routes & URLs |
| `email` | `varchar(255)` NOT NULL, UNIQUE (`uq_users_email`) | Safe | Normalized lowercase email |
| `name` | `varchar(120)` NOT NULL | Safe | Customer display name |
| `phone` | `varchar(32)` NULL | Safe | Optional mobile number |
| `password_hash` | `varchar(255)` NOT NULL | **NEVER EXPOSE** | scrypt hash |
| `email_verified_at` | `datetime(3)` NULL | Safe (boolean/date) | Currently `null` on registration |
| `is_active` | `boolean` NOT NULL DEFAULT `true` | Safe | Supports deactivation/reactivation |
| `created_at` | `datetime(3)` NOT NULL | Safe | Registration timestamp |
| `updated_at` | `datetime(3)` NOT NULL | Safe | Last profile/status update |

- **Indexes:** `uq_users_email` (`email`), `idx_users_created_at` (`created_at`).
- **Soft deletion:** Not present as `deleted_at`; instead, `is_active` (`boolean`) is the canonical account status flag.

### `addresses` (`src/lib/db/schema/identity.ts:20-38`)
- Owned by registered users via `user_id` (`FK -> users.id`, `ON DELETE CASCADE`), indexed by `idx_addresses_user_id`.
- Fields: `public_id`, `label`, `full_name`, `phone`, `line1`, `line2`, `city`, `district`, `state_code` (`char(2)`), `pincode`, `is_default`, `created_at`, `updated_at`.
- Safe to display on the registered customer's admin detail view.

### Sensitive Auth Tables (Must Remain Inaccessible to Admin APIs)
- `customer_sessions` (`token_hash`, `ip_hash`, `user_agent`, `expires_at`, `revoked_at`)
- `password_resets` (`token_hash`, `expires_at`, `used_at`)
- `email_verifications` (`token_hash`, `expires_at`, `used_at`)

---

## 3. Guest Customer Data Model

Inspected in `src/lib/db/schema/commerce.ts` and `src/features/orders/service.ts`:

- **No separate guest table or `users` row:** Guest customers never create records in `users`. They exist solely through their `orders` where `orders.user_id IS NULL`.
- **Contact details on `orders` (`src/lib/db/schema/commerce.ts:100-138`):**
  - `guest_email` (`varchar(255)` NOT NULL) — normalized lowercase email from checkout (`shippingAddress.email`), indexed by `idx_orders_guest_email`.
  - `guest_phone` (`varchar(32)` NOT NULL) — phone from checkout (`shippingAddress.phone`).
  - `tracking_token_hash` (`char(64)` NOT NULL, UNIQUE) & `idempotency_key` (`varchar(128)` NULL, UNIQUE) — **must never be exposed** in admin APIs.
- **Name and delivery address on `order_addresses` (`src/lib/db/schema/commerce.ts:181-199`):**
  - Joined by `order_addresses.order_id = orders.id` and `order_addresses.kind = 'shipping'`.
  - Provides `full_name`, `phone`, `email`, `line1`, `line2`, `city`, `district`, `state_code`, `state_name`, `pincode`.
- **Guest identity grouping:** In admin customer views, guest customers can be grouped by normalized `orders.guest_email` (for rows with `orders.user_id IS NULL`), using the most recent order's `order_addresses.full_name` and `orders.guest_phone` as display contact details, and deriving `firstOrderAt` / `lastOrderAt`, `totalOrders`, and `lifetimeSpentPaise` from their guest orders.

---

## 4. Customer-Order Relationships

- **`orders.user_id`** (`src/lib/db/schema/commerce.ts:108`) is a nullable FK referencing `users.id` with `ON DELETE SET NULL`, indexed by `idx_orders_user_created` (`user_id`, `created_at`).
- **Registered orders:** `orders.user_id` is populated with `users.id`. Note that `orders.guest_email` and `orders.guest_phone` are *also* populated on registered orders from the checkout shipping form, so a registered customer's order history should be queried by `orders.user_id = users.id`.
- **Guest orders:** `orders.user_id IS NULL`, queried by `orders.guest_email = <normalizedEmail>` AND `orders.user_id IS NULL`.
- **Order snapshots:** `order_items` and `order_addresses` use `ON DELETE RESTRICT` referencing `orders.id`, and `orders` uses `ON DELETE SET NULL` referencing `users.id`. Deactivating a user (`users.is_active = false`) never alters or deletes historical orders, items, or addresses.
- **Revenue / lifetime spend definition:** Consistent with `src/features/admin/dashboard.ts:52`, paid non-cancelled/non-refunded spend is:
  `paymentStatus = 'paid' AND status NOT IN ('cancelled', 'refunded')`.
  Both total order count and paid lifetime spend (in integer paise) should be computed server-side in SQL.

---

## 5. Existing APIs and Reusable Services

| Module / File | Reusable Capabilities | Status |
| --- | --- | --- |
| `src/lib/auth/customer-auth.ts` | `revokeAllCustomerSessions(userId, db)` to invalidate all active customer sessions on deactivation; `isActive` already checked on login/session/reset. | `PASS` |
| `src/lib/auth/admin-auth.ts` | `requireAdmin()`, `requireAdminPermission(perm)` for server pages and API routes. | `PASS` |
| `src/lib/auth/permissions.ts` & `permissions-client.ts` | `hasAdminPermission`, `assertAdminPermission`, `canAccessPermissions`, `DEFAULT_ROLE_PERMISSIONS`. | `PARTIAL` (needs `customers:write`) |
| `src/lib/auth/csrf.ts` | `assertSameOrigin(req)` for CSRF protection on `PATCH`. | `PASS` |
| `src/lib/http.ts` | `getRequestMeta(req)`, `parseJsonBody(req, schema)`, `handleApiError(err)`. | `PASS` |
| `src/features/admin/audit.ts` | `recordAdminAuditLogInTx(tx, ...)` for transactional audit logging on account status changes. | `PASS` |
| `src/features/orders/admin-service.ts` | `listAdminOrders` and `getAdminOrderDetail` patterns for pagination, `escapeLike`, `DatabaseUnavailableError` handling, and `/admin/orders/[orderNumber]` links. | `PASS` |
| `src/features/customers/service.ts` | Storefront self-service only (`updateCustomerProfile`, `listCustomerAddresses`, etc.). `listCustomerAddresses` is scoped to `userId` and can be reused or mirrored in admin detail. | `PARTIAL` |

---

## 6. Admin Permissions and Security

### Role-Based Access Control (RBAC)
Current state in `src/lib/auth/permissions.ts`:
- `super_admin`: all permissions.
- `store_manager`: includes `customers:read`.
- `order_fulfillment`: includes `customers:read`.

**Recommendation:**
1. Keep **`customers:read`** for read access (customer list, search, profile detail, addresses, order history). All three default roles (`super_admin`, `store_manager`, `order_fulfillment`) already have `customers:read` and can view customer details to support fulfillment and customer care.
2. Add **`customers:write`** to `ADMIN_PERMISSIONS` and grant it to **`super_admin`** and **`store_manager`** in `DEFAULT_ROLE_PERMISSIONS` (and seed it for `store_manager` in existing DBs), while **excluding** `order_fulfillment` from `customers:write`. Only `super_admin` and `store_manager` should be able to deactivate or reactivate customer accounts.

### Security & Privacy Controls
- **CSRF:** Call `assertSameOrigin(req)` on `PATCH /api/admin/customers/[id]/status` (or `PATCH /api/admin/customers/[id]`).
- **Validation:** Validate all query parameters (`q`, `type`, `status`, `sort`, `page`, `pageSize`), path identifiers (`publicId` ULID or normalized guest email token), and `PATCH` bodies (`isActive: boolean`, optional `reason`/`note`) with Zod schemas in `src/lib/validation/schemas.ts`.
- **Rate limiting:** Apply `enforceRateLimit` (e.g., `scope: "admin_customer_status"`, `30` requests / `15 min` per admin) on status-change mutations as defense-in-depth.
- **Audit logging:** Record `customer.deactivated` and `customer.reactivated` inside the same `withTransaction` block using `recordAdminAuditLogInTx` with `entityType: "customer"`, `entityId: customer.publicId`, and `metadata: { previousIsActive, nextIsActive, revokedSessions }` (never log passwords, hashes, or tokens).
- **Zero credential leakage:** Explicitly select safe columns only (`id`, `publicId`, `name`, `email`, `phone`, `isActive`, `emailVerifiedAt`, `createdAt`, `updatedAt`)—never `select().from(users)` without projection—and never query or return `passwordHash`, `customerSessions`, `passwordResets`, `emailVerifications`, `trackingTokenHash`, or `idempotencyKey`.

---

## 7. Missing Functionality

1. **Permission:** `customers:write` in `src/lib/auth/permissions.ts` for account deactivation/reactivation.
2. **Validation schemas:** `adminCustomerListQuerySchema`, `adminCustomerIdentifierSchema`, and `patchAdminCustomerStatusSchema` in `src/lib/validation/schemas.ts`.
3. **Admin backend service (`src/features/customers/admin-service.ts`):**
   - `listAdminCustomers(query)`: Unified paginated listing of registered customers (`users`) and guest customers (`orders` where `user_id IS NULL` grouped by `guest_email`), supporting:
     - `type` filter: `"all" | "registered" | "guest"`
     - `status` filter: `"all" | "active" | "inactive"` (guests are always `"guest"` / N/A for account status, or excluded when filtering specifically by `"active"` / `"inactive"`)
     - `q` search across name, email, and phone
     - `sort`: `"created_desc" | "created_asc" | "spent_desc" | "orders_desc"`
     - Pagination (`page`, `pageSize`, `total`, `totalPages`)
     - Aggregated `totalOrders` and `lifetimeSpentPaise` (integer paise)
   - `getAdminCustomerDetail(identifier)`: Returns profile details, classification (`registered` vs `guest`), `isActive` (for registered), `createdAt` (registration date for registered; first order date for guest), `totalOrders`, `lifetimeSpentPaise`, `savedAddresses` (for registered), `recentShippingAddresses` (deduplicated from `order_addresses` for guests/registered), and `orders` list (linked to `/admin/orders/[orderNumber]`).
   - `setAdminCustomerStatus(publicId, isActive, actor)`: Transactional toggle of `users.isActive`, calling `revokeAllCustomerSessions(user.id, tx)` when deactivating, and `recordAdminAuditLogInTx(...)`. Rejects guest identifiers cleanly.
4. **Admin API routes:**
   - `GET /api/admin/customers` (`customers:read`)
   - `GET /api/admin/customers/[id]` (`customers:read`)
   - `PATCH /api/admin/customers/[id]` (`customers:write`)
5. **Admin UI:**
   - `src/app/admin/(protected)/customers/page.tsx` (Server Component)
   - `src/app/admin/(protected)/customers/[id]/page.tsx` (or detail modal; dedicated route matches `/admin/orders/[orderNumber]` and allows deep-linking and clean browser back navigation)
   - `src/features/customers/components/admin-customers-manager.tsx` (Client Component matching `AdminOrdersManager` / `AdminCouponsManager` design tokens: `bg-paper`, `border-ink/20`, `Badge`, `SelectField`, `TextField`, `Button`, `ConfirmDialog`, `StatePanel`)
   - `src/features/customers/components/admin-customer-detail.tsx`
   - Update `src/app/admin/(protected)/[section]/page.tsx` to exclude `"customers"` from `generateStaticParams()`.

---

## 8. Exact Files to Create or Modify

### Files to Create
- `src/features/customers/admin-service.ts` — Admin customer list, detail, and status-toggle service.
- `src/features/customers/admin-service.test.ts` — Unit tests for registered/guest aggregation, filtering, pagination, status toggle, session revocation, and zero-leakage DTOs.
- `src/app/api/admin/customers/route.ts` — `GET` paginated customer list.
- `src/app/api/admin/customers/[id]/route.ts` — `GET` customer detail and `PATCH` account status (registered only).
- `src/app/admin/(protected)/customers/page.tsx` — Server page for `/admin/customers`.
- `src/app/admin/(protected)/customers/[id]/page.tsx` — Server page for `/admin/customers/[id]`.
- `src/features/customers/components/admin-customers-manager.tsx` — Responsive table/cards, search, type/status/sort filters, pagination.
- `src/features/customers/components/admin-customer-detail.tsx` — Customer profile, metrics, addresses, order history, and deactivate/reactivate `ConfirmDialog` (gated by `customers:write`).

### Files to Modify
- `src/lib/auth/permissions.ts` — Add `"customers:write"` to `ADMIN_PERMISSIONS` and `DEFAULT_ROLE_PERMISSIONS.store_manager`.
- `src/lib/validation/schemas.ts` — Add `adminCustomerListQuerySchema`, `patchAdminCustomerStatusSchema`, and identifier schema.
- `src/app/admin/(protected)/[section]/page.tsx` — Exclude `"customers"` from `generateStaticParams()`.
- `docs/ARCHITECTURE.md` / `docs/ROADMAP.md` (if tracking module completion per `AGENTS.md`).

---

## 9. Database Migration Assessment

**A database migration is NOT necessary.**

- `users.is_active`, `users.public_id`, `users.created_at`, `addresses`, `customer_sessions`, `orders.user_id`, `orders.guest_email`, `orders.guest_phone`, `order_addresses`, and `audit_logs` are already present in `src/lib/db/schema/` and `drizzle/0000_wandering_bushwacker.sql`.
- **Future optimization (optional, not required now):** If the customer base grows large enough that `LIKE '%q%'` on `users.name`, `users.phone`, or `orders.guest_phone` becomes slow, a future migration can add indexes on those columns.
- **Note on `role_permissions`:** If `store_manager` already exists in a live database's `roles`/`role_permissions` tables, an operational seed/upsert of `customers:write` for `store_manager` will be needed (whereas `super_admin` is evaluated directly in `hasAdminPermission` without requiring a `role_permissions` row).

---

## 10. Prioritized Implementation Roadmap

1. **Priority 1 — RBAC & Validation Foundation:**
   - Add `"customers:write"` to `src/lib/auth/permissions.ts`.
   - Add Zod schemas in `src/lib/validation/schemas.ts`.
2. **Priority 2 — Admin Customers Backend Service & Tests:**
   - Implement `src/features/customers/admin-service.ts` (`listAdminCustomers`, `getAdminCustomerDetail`, `setAdminCustomerStatus` with `revokeAllCustomerSessions` + `recordAdminAuditLogInTx`).
   - Write comprehensive unit tests in `src/features/customers/admin-service.test.ts` (including verifying no sensitive auth fields are returned and guest orders are never merged into user accounts).
3. **Priority 3 — Admin Customers API Routes:**
   - Implement `GET /api/admin/customers` (`customers:read`) and `GET` / `PATCH /api/admin/customers/[id]` (`customers:read` / `customers:write` + `assertSameOrigin` + `enforceRateLimit`).
4. **Priority 4 — Admin Customers UI:**
   - Build `src/app/admin/(protected)/customers/page.tsx`, `src/app/admin/(protected)/customers/[id]/page.tsx`, `AdminCustomersManager`, and `AdminCustomerDetail`.
   - Exclude `"customers"` from `src/app/admin/(protected)/[section]/page.tsx`.
   - Run `pnpm typecheck`, `pnpm lint`, `pnpm test`, and `pnpm build`.

---

## 11. Risks: Guest Customers, Historical Orders & Account Deactivation

1. **Guest vs. Registered Email Overlap (`RISK`):**
   - A customer may place a guest order (`user_id IS NULL`) using `a@example.com` and later register an account with `a@example.com`.
   - **Mitigation:** Never auto-link or merge `user_id IS NULL` orders into a registered user's stats or order list. Keep registered customers keyed by `users.id` (`orders.user_id = users.id`) and guest customers keyed by `orders.guest_email` where `orders.user_id IS NULL`.
2. **Guest Identifier Encoding in URLs (`PARTIAL`):**
   - Guest customers have no `publicId`. Using raw email addresses in `/admin/customers/[id]` URLs can break routing (`@`, `.`) or leak PII into browser/server path logs.
   - **Mitigation:** Use a deterministic, URL-safe identifier format such as `reg_<publicId>` for registered users and `gst_<base64url(normalizedEmail)>` for guests, validated server-side.
3. **Unified Pagination Across Two Sources (`PARTIAL`):**
   - Combining `users` and grouped `orders` (`WHERE user_id IS NULL`) in SQL requires a `UNION ALL` subquery (or CTE) with consistent column types and collation before `ORDER BY` + `LIMIT/OFFSET` + `COUNT(*)`.
   - **Mitigation:** Build a clean SQL `UNION ALL` derived table in `listAdminCustomers` (or separate count + paged union query) so total counts, sorting, and pagination remain exact without loading full tables into Node memory.
4. **Deactivation & Active Sessions / Historical Orders (`PASS` with discipline):**
   - Deactivating a user (`isActive = false`) must immediately revoke all active `customer_sessions` inside the same transaction so existing cookies stop working on the next request (`getCustomerFromSessionToken` checks both `revokedAt IS NULL` and `users.isActive`).
   - Historical `orders`, `order_items`, `order_addresses`, and `coupon_usage` remain untouched (`ON DELETE SET NULL` / `RESTRICT`), preserving accounting and fulfillment integrity.
5. **No Hard Delete (`PASS`):**
   - Never expose a delete endpoint for customers; deactivation (`isActive = false`) is reversible, auditable, and preserves order history.
