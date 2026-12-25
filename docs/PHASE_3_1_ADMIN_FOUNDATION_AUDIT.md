# FAZCCO — Phase 3.1: Admin Foundation Architecture Audit

**Audit Type:** Read-Only Architecture, Security, UI, Database & API Audit  
**Scope:** Admin authentication, session lifecycle, RBAC, route protection, admin shell UI, and Phase 3.1 implementation plan.  
**Status:** Complete — awaiting owner approval before any Phase 3.1 code changes.

---

## 1. Existing Authentication Architecture

Admin authentication is **completely isolated** from customer authentication at the database, cookie, and service layers:

- **Database separation (`src/lib/db/schema/identity.ts`):**
  - Admins authenticate against `admin_users` (lines 70–84) and `admin_sessions` (lines 113–128), linked to `roles` (lines 48–57) and `role_permissions` (lines 59–68).
  - Customers use `users` (lines 4–19) and `customer_sessions` (lines 95–111).
- **Password hashing & verification (`src/lib/auth/password.ts`):**
  - Uses Node.js built-in `crypto.scrypt` (`N = 16384`, `r = 8`, `p = 1`, `KEY_LEN = 64`, `SALT_BYTES = 16`, `MAX_MEM = 64 MiB`, lines 3–8).
  - `hashPassword` (lines 23–30) stores `scrypt$16384$8$1$<saltHex>$<derivedHex>`.
  - `verifyPassword` (lines 33–49) parses parameters and compares derived keys using `crypto.timingSafeEqual` (line 48).
  - `DUMMY_PASSWORD_HASH` (lines 52–53) is used when an admin email is missing or inactive to mitigate timing-based account enumeration.
- **Admin login service (`src/lib/auth/admin-auth.ts`):**
  - `loginAdmin` (lines 46–103) normalizes email, enforces MySQL-backed rate limits (`admin_login_ip`: 10 req/15 min; `admin_login_email`: 5 req/15 min, lines 52–53), queries `adminUsers` joined with `roles` (lines 55–68), rejects missing or inactive accounts after running `verifyPassword` against `DUMMY_PASSWORD_HASH` (lines 71–74), verifies the password hash (lines 76–79), loads role permissions and creates a session (lines 81–84), and updates `adminUsers.lastLoginAt` (line 86).
- **Cookie configuration (`src/lib/auth/cookies.ts` & `src/lib/env.ts`):**
  - `ADMIN_SESSION_COOKIE_NAME` defaults to `"fazcco_admin_session"` (`src/lib/env.ts:37`), separate from `"fazcco_session"` (`src/lib/env.ts:36`).
  - `cookieOptions` (`src/lib/auth/cookies.ts:5–13`) sets `httpOnly: true`, `secure: isProduction()`, `sameSite: "lax"`, `path: "/"`, and `maxAge` derived from `expiresAt`.
  - Helpers `getAdminSessionCookie`, `setAdminSessionCookie`, and `clearAdminSessionCookie` exist (`src/lib/auth/cookies.ts:30–42`).
- **Missing auth endpoints & UI:**
  - There is **no** `/admin/login` page (`src/app/admin/login/page.tsx` does not exist).
  - There are **no** admin auth API routes (`/api/admin/auth/login`, `/api/admin/auth/logout`, `/api/admin/auth/me` do not exist). Customer auth routes in `src/app/api/auth/*` only serve `customer_sessions`.
  - There is **no** `proxy.ts` or `middleware.ts` in the project root or `src/`.

---

## 2. Existing Session Lifecycle

| Stage | Implementation | Location |
|---|---|---|
| **Creation** | `createAdminSession` generates a 32-byte URL-safe opaque token (`generateOpaqueToken(32)`), hashes it with SHA-256 (`sha256Hex`), and inserts into `admin_sessions` with `expiresAt` (`ADMIN_SESSION_TTL_HOURS`, default 12h, range 1–72h), `ipHash`, and `userAgent`. | `src/lib/auth/admin-auth.ts:21–40`, `src/lib/auth/tokens.ts:4–17`, `src/lib/env.ts:39` |
| **Validation** | `getAdminFromSessionToken` hashes the cookie token with `sha256Hex` and queries `admin_sessions` joined to `admin_users` and `roles`, filtering `revokedAt IS NULL` and `expiresAt > now`, then checks `row.isActive`. | `src/lib/auth/admin-auth.ts:105–137` |
| **Guards** | `getCurrentAdmin` reads `fazcco_admin_session` cookie; `requireAdmin` throws `AuthenticationError` (401); `requireAdminPermission` calls `requireAdmin` then `assertAdminPermission` (403). | `src/lib/auth/admin-auth.ts:139–155` |
| **Expiration** | Enforced server-side via `gt(adminSessions.expiresAt, now)` in `getAdminFromSessionToken`. | `src/lib/auth/admin-auth.ts:121` |
| **Revocation** | `revokeAdminSession` sets `revokedAt = new Date()` for a single token; `revokeAllAdminSessions` revokes all active sessions for an `adminUserId`. `clearAdminSessionCookie` sets cookie `maxAge: 0`. | `src/lib/auth/admin-auth.ts:157–165`, `src/lib/auth/cookies.ts:39–42` |

---

## 3. Existing RBAC Architecture

- **Permission catalog (`src/lib/auth/permissions.ts:3–21`):**
  15 canonical permissions are defined in `ADMIN_PERMISSIONS`:
  `dashboard:read`, `orders:read`, `orders:write`, `products:read`, `products:write`, `categories:write`, `inventory:read`, `inventory:write`, `customers:read`, `shipping:write`, `coupons:write`, `content:write`, `reports:read`, `settings:write`, `admins:manage`.
- **System roles (`src/lib/auth/permissions.ts:23–41` & `scripts/seed/data/system.seed.ts:14–33`):**
  - `super_admin`: all 15 permissions (also bypassed to `true` in `hasAdminPermission` at `src/lib/auth/permissions.ts:52`).
  - `store_manager`: 13 permissions (everything except `settings:write` and `admins:manage`).
  - `order_fulfillment`: 5 permissions (`dashboard:read`, `orders:read`, `orders:write`, `inventory:read`, `customers:read`).
- **Enforcement helpers (`src/lib/auth/permissions.ts:51–61` & `src/lib/auth/admin-auth.ts:151–155`):**
  - `hasAdminPermission(admin, permission)` for conditional UI/logic checks.
  - `assertAdminPermission(admin, permission)` throws `AuthorizationError` (`403 FORBIDDEN`).
  - `requireAdminPermission(permission)` combines session validation + permission assertion.
- **Current gap:** None of these helpers are called anywhere in `src/app/admin/**` or any API route yet.

---

## 4. Security Audit Findings

| # | Check | Severity | Finding & Evidence |
|---|---|---|---|
| 1 | Unauthenticated access to admin pages | **CRITICAL** | `src/app/admin/layout.tsx:12–22` only calls `notFound()` when `NODE_ENV === "production" && ADMIN_SHELL_PREVIEW !== "true"`. In `development`/`test`, or if `ADMIN_SHELL_PREVIEW=true` in production, any unauthenticated visitor can access `/admin` (`src/app/admin/page.tsx`) and `/admin/[section]` (`src/app/admin/[section]/page.tsx`). Neither `layout.tsx` nor any admin page calls `requireAdmin()` or `getCurrentAdmin()`, and no `proxy.ts`/`middleware.ts` exists. |
| 2 | Restricted pages/APIs accessible to unauthorized admins | **HIGH** | `src/app/admin/[section]/page.tsx:18–33` and `src/features/admin/admin-nav.tsx:11–48` do not check `ADMIN_PERMISSIONS`. No `/api/admin/*` routes exist yet. Once wired, every route and page must enforce `requireAdminPermission(...)`. |
| 3 | Server-side permission enforcement vs. UI-only | **PASSED** (Infra) / **HIGH** (Routes) | Server-side `requireAdminPermission` (`src/lib/auth/admin-auth.ts:151–155`) and `assertAdminPermission` (`src/lib/auth/permissions.ts:56–60`) are implemented and unit-tested (`src/lib/auth/permissions.test.ts`). However, no admin pages or API handlers invoke them yet. |
| 4 | Server-side session expiration | **PASSED** | `getAdminFromSessionToken` (`src/lib/auth/admin-auth.ts:121`) enforces `gt(adminSessions.expiresAt, now)` and `isNull(adminSessions.revokedAt)` in SQL. Verified in `src/tests/integration/backend.integration.test.ts:169–171`. |
| 5 | Logout revokes DB session & clears cookie | **HIGH** (Missing Route) | `revokeAdminSession` (`src/lib/auth/admin-auth.ts:157–161`) and `clearAdminSessionCookie` (`src/lib/auth/cookies.ts:39–42`) exist, but there is **no** `/api/admin/auth/logout` endpoint yet. |
| 6 | Inactive or deleted admin accounts rejected | **PASSED** | `loginAdmin` (`src/lib/auth/admin-auth.ts:71–74`) and `getAdminFromSessionToken` (`src/lib/auth/admin-auth.ts:124–125`) reject `isActive === false`. Hard-deleted `admin_users` cascade-delete `admin_sessions` (`src/lib/db/schema/identity.ts:119`). Note: deactivating an admin in Phase 3+ must also call `revokeAllAdminSessions`. |
| 7 | Login errors avoid email enumeration | **PASSED** | `loginAdmin` (`src/lib/auth/admin-auth.ts:71–79`) executes `verifyPassword(input.password, DUMMY_PASSWORD_HASH)` when `!row \|\| !row.isActive` and returns `"Invalid email or password."` for all failure modes. |
| 8 | Rate limiting on login & sensitive ops | **PASSED** (Login) / **MEDIUM** (Ops) | `loginAdmin` enforces `admin_login_ip` (10/15m) and `admin_login_email` (5/15m) via MySQL `rate_limits` (`src/lib/auth/rate-limit.ts`). Minor notes: `getRequestMeta` (`src/lib/http.ts:11–15`) trusts `x-forwarded-for`/`x-real-ip` (standard behind Vercel/Hostinger proxies), and `rate_limits` has no periodic cleanup job for expired rows. |
| 9 | CSRF protection on state-changing requests | **PASSED** (Infra) / **MEDIUM** (New Routes) | `assertSameOrigin` (`src/lib/auth/csrf.ts:51–84`) is tested (`src/lib/auth/csrf.test.ts`) and enforced on all existing mutating routes (e.g., `src/app/api/auth/login/route.ts:11`, `src/app/api/orders/route.ts:26`). All new `/api/admin/**` mutating routes must call `assertSameOrigin(req)`. |
| 10 | Secrets, tokens & hashes excluded from logs/client | **PASSED** | `cookies.ts` and `env.ts` are `"server-only"`; tokens are SHA-256 hashed before DB storage; `passwordHash` is omitted from `AuthenticatedAdmin`; `handleApiError` (`src/lib/http.ts:73–74`) logs only `err.message`. Login API must never return `session.rawToken` in JSON. |

---

## 5. Existing Admin UI Components & Reusable Primitives

### Existing Admin Shell
- **`src/app/admin/layout.tsx` (lines 12–22):** Uses `bg-linen`, `lg:flex`, `<AdminNav />`, and `<main id="main">`. Currently renders a preview-shell banner and lacks auth gating, sticky top header, and independent main-pane scrolling.
- **`src/features/admin/admin-nav.tsx` (lines 12–48):**
  - Desktop: `w-64 shrink-0 border-r border-ink/15 bg-paper` with `sticky top-0 max-h-dvh overflow-y-auto`.
  - Mobile: `lg:hidden` top bar with hamburger button (`size-11`, `aria-expanded`, `aria-controls="admin-mobile-nav"`) and absolute dropdown `<nav>`.
  - Gaps: Not permission-aware; mobile uses an inline dropdown instead of a slide-over drawer with backdrop/Escape handling; no active admin identity/logout control.
- **`src/features/admin/sections.ts`:** Defines 10 module slugs (`orders`, `products`, `categories`, `inventory`, `customers`, `shipping`, `coupons`, `content`, `reports`, `settings`) with labels, summaries, and planned scopes.
- **`src/app/admin/page.tsx` & `src/app/admin/[section]/page.tsx`:** Placeholder dashboard cards and section scope lists.

### Reusable UI Primitives (`src/components/*` & `src/features/auth/*`)
All follow FAZCCO's design tokens (`src/app/globals.css`: `paper`, `ink`, `olive`, `gold`, `linen`, `stone`, `error`, `success`, square corners, 44px+ touch targets, 2px `focus-visible` outlines):
- **Forms & Inputs (`src/components/ui/fields.tsx`):** `TextField`, `SelectField`, `TextAreaField`, `CheckboxField` (with `aria-invalid`, `aria-describedby`, error alerts).
- **Buttons & Badges (`src/components/ui/button.tsx`, `badge.tsx`):** `Button`, `LinkButton` (`solid`, `outline`, `quiet`, pill variants), `Badge` (`neutral`, `olive`, `stone`, `success`, `error`, `gold`).
- **Dialogs (`src/components/ui/modal.tsx`):** `Modal` (native `<dialog>` with backdrop `black/55`, Escape/backdrop close, `size-11` close button) and `ConfirmDialog`.
- **States, Navigation & Skeletons (`src/components/shared/states.tsx`, `ui/pagination.tsx`, `ui/skeleton.tsx`, `ui/icon.tsx`):** `StatePanel`, `Breadcrumbs`, `Pagination`, `SkeletonBlock`, `Icon`.
- **Auth Card (`src/features/auth/auth-card.tsx`):** Reusable centered card layout (`bg-linen` + `bg-paper`) suitable for `/admin/login`.
- **Missing UI primitives needed for Phase 3.1:** Sticky admin header bar, permission-aware sidebar + mobile drawer, `UnauthorizedState` (403) component, `src/app/admin/loading.tsx`, `src/app/admin/error.tsx`, `src/app/admin/not-found.tsx`, and a reusable responsive `DataTable` / card-list pattern for Phase 3.2+ modules.

---

## 6. Proposed Route and Permission Matrix

Using **only** the existing `ADMIN_PERMISSIONS` in `src/lib/auth/permissions.ts:3–19` (no schema or permission changes required):

| Module | Page Route(s) | API Route(s) (Phase 3.1 / 3.2+) | Required Permission(s) | Notes |
|---|---|---|---|---|
| **Admin Auth** | `/admin/login` | `POST /api/admin/auth/login`<br>`POST /api/admin/auth/logout`<br>`GET /api/admin/auth/me` | Public (login/me)<br>Authenticated admin (logout) | `/admin/login` must live outside the protected admin shell layout (or use a route group `(protected)`). |
| **Dashboard** | `/admin` | `GET /api/admin/dashboard` | `dashboard:read` | Live KPIs gated by `dashboard:read`. |
| **Orders** | `/admin/orders`, `/admin/orders/[orderNumber]` | `GET /api/admin/orders`, `PATCH /api/admin/orders/[orderNumber]` | Read: `orders:read`<br>Mutate: `orders:write` | Status transitions must use `assertOrderStatusTransition`. |
| **Products** | `/admin/products`, `/admin/products/[id]` | `GET /api/admin/products`, `POST/PATCH/DELETE /api/admin/products` | Read: `products:read`<br>Mutate: `products:write` | Includes variants & SEO metadata. |
| **Categories** | `/admin/categories` | `GET/POST/PATCH/DELETE /api/admin/categories` | Read: `products:read` or `categories:write`<br>Mutate: `categories:write` | `ADMIN_PERMISSIONS` has `categories:write` (no `categories:read`); allow read if admin has `categories:write` OR `products:read`. |
| **Inventory** | `/admin/inventory` | `GET /api/admin/inventory`, `POST /api/admin/inventory/adjust` | Read: `inventory:read`<br>Mutate: `inventory:write` | Adjustments write `inventory_movements` with `actorAdminId`. |
| **Shipping** | `/admin/shipping` | `GET/POST/PATCH /api/admin/shipping` | `shipping:write` | `ADMIN_PERMISSIONS` has `shipping:write` (no `shipping:read`); gate both view and mutations on `shipping:write`. |
| **Coupons** | `/admin/coupons` | `GET/POST/PATCH /api/admin/coupons` | `coupons:write` | `ADMIN_PERMISSIONS` has `coupons:write` (no `coupons:read`); gate both view and mutations on `coupons:write`. |
| **Media** | `/admin/media` (or embedded in Products/Categories/Content) | `GET/POST/DELETE /api/admin/media` | `products:write` or `content:write` | `ADMIN_PERMISSIONS` has no separate `media:*` permission; `products:write` / `content:write` covers media management without schema changes. |
| **Customers** | `/admin/customers`, `/admin/customers/[id]` | `GET /api/admin/customers` | `customers:read` | Read-only lookup + order history in Phase 3. |
| **Content** | `/admin/content` | `GET/PUT /api/admin/content` | `content:write` | Homepage banners, static pages, contact info. |
| **Reports** | `/admin/reports` | `GET /api/admin/reports` | `reports:read` | Sales, order, product, inventory reports. |
| **Admin Users** | `/admin/users` (or `/admin/settings/admins`) | `GET/POST/PATCH /api/admin/users` | `admins:manage` | Create/deactivate admins, assign roles, revoke sessions. |
| **Store Settings** | `/admin/settings` | `GET/PUT /api/admin/settings` | `settings:write` | `site_settings` (`store_profile`, `tax_config`, notifications). |

---

## 7. Database and API Audit

- **Sufficient Schema (`src/lib/db/schema/*`):** All 34 tables are migrated and sufficient for Phase 3.1:
  - Auth & RBAC: `admin_users`, `admin_sessions`, `roles`, `role_permissions`, `rate_limits`, `audit_logs`.
  - Storefront/Operations: `orders`, `order_items`, `order_addresses`, `order_status_history`, `payments`, `products`, `product_variants`, `product_images`, `categories`, `product_categories`, `inventory`, `inventory_movements`, `inventory_reservations`, `shipping_rules`, `coupons`, `coupon_usage`, `users`, `media_assets`, `media_deletion_queue`, `site_settings`, `notifications`.
  - **No schema changes or migrations are needed for Phase 3.1.**
- **Reusable Existing Services:**
  - Auth & RBAC: `loginAdmin`, `getCurrentAdmin`, `requireAdmin`, `requireAdminPermission`, `revokeAdminSession`, `revokeAllAdminSessions` (`src/lib/auth/admin-auth.ts`), `assertSameOrigin` (`src/lib/auth/csrf.ts`), `getAdminSessionCookie`, `setAdminSessionCookie`, `clearAdminSessionCookie` (`src/lib/auth/cookies.ts`).
  - Domain helpers: `assertOrderStatusTransition` (`src/features/orders/status-machine.ts`), `getTaxConfig` (`src/features/cart/service.ts`), `evaluateShippingRule` (`src/features/shipping/service.ts`), `evaluateCouponRule` (`src/features/coupons/service.ts`).
- **Missing APIs for Phase 3.1:**
  - `POST /api/admin/auth/login` (validates `loginSchema`, enforces `assertSameOrigin`, calls `loginAdmin`, sets `HttpOnly` cookie, writes `audit_logs` entry, returns sanitized admin profile).
  - `POST /api/admin/auth/logout` (enforces `assertSameOrigin`, revokes DB session via `revokeAdminSession`, clears cookie).
  - `GET /api/admin/auth/me` (returns current admin profile + `permissions` or `{ admin: null }` / `401`).
  - `GET /api/admin/dashboard` (or server-side query in `src/features/admin/dashboard.ts` for `/admin` SSR, gated by `dashboard:read`).

---

## 8. Exact Implementation Sequence (Phase 3.1)

1. **Stage 1 — Admin Auth APIs & Audit Helper:**
   - Add `POST /api/admin/auth/login`, `POST /api/admin/auth/logout`, `GET /api/admin/auth/me` with `assertSameOrigin`, `parseJsonBody`, `handleApiError`, and `audit_logs` recording.
2. **Stage 2 — Route Protection & Layout Split:**
   - Move protected admin pages into `src/app/admin/(protected)/` (or use a route-group layout) so `/admin/login` is public while `/admin` and `/admin/*` enforce `getCurrentAdmin()` + redirect to `/admin/login` in the server layout, and remove the `ADMIN_SHELL_PREVIEW` bypass.
   - Add `requireAdminPermission(...)` checks to `/admin/page.tsx` and `/admin/[section]/page.tsx` (rendering a clean `403` Unauthorized state when authenticated without permission).
3. **Stage 3 — Admin Login Page:**
   - Build `src/app/admin/login/page.tsx` + client form using `AuthCard`, `TextField`, `Button`, inline error alert, redirect if already signed in.
4. **Stage 4 — Responsive Admin Shell, Header, Breadcrumbs & States:**
   - Upgrade `AdminNav` to filter navigation items by `admin.permissions` (`hasAdminPermission`), add accessible mobile drawer with backdrop/Escape handling, add sticky admin header (admin name, role badge, sign-out button, storefront link), independent scrollable main content area, `Breadcrumbs`, `loading.tsx`, `error.tsx`, `not-found.tsx`, and reusable `UnauthorizedPanel` / `DataTable` shell.
5. **Stage 5 — Live Dashboard Overview (Read-Only KPIs):**
   - Implement `src/features/admin/dashboard.ts` querying `orders`, `products`, `inventory`, and `users` for real KPIs (orders count, paid revenue in paise, order status breakdown, low-stock count) gated by `dashboard:read`.

---

## 9. Files Expected to Be Created or Modified

### Created
- `src/app/api/admin/auth/login/route.ts`
- `src/app/api/admin/auth/logout/route.ts`
- `src/app/api/admin/auth/me/route.ts`
- `src/app/admin/login/page.tsx`
- `src/features/admin/admin-login-form.tsx`
- `src/features/admin/admin-shell.tsx` (sticky header + fixed sidebar + mobile drawer + scrollable main)
- `src/features/admin/dashboard.ts` (live read-only KPI queries)
- `src/features/admin/audit.ts` (helper to insert into `audit_logs`)
- `src/app/admin/(protected)/layout.tsx`
- `src/app/admin/(protected)/loading.tsx`
- `src/app/admin/(protected)/error.tsx`
- `src/app/admin/(protected)/not-found.tsx`
- `src/components/shared/data-table.tsx` (responsive table/card shell for Phase 3.2+)

### Modified
- `src/app/admin/layout.tsx` (root admin metadata/wrapper without `ADMIN_SHELL_PREVIEW` bypass)
- `src/app/admin/(protected)/page.tsx` (moved from `src/app/admin/page.tsx`, wired to `requireAdminPermission("dashboard:read")` + live dashboard queries)
- `src/app/admin/(protected)/[section]/page.tsx` (moved from `src/app/admin/[section]/page.tsx`, wired to section permission guard)
- `src/features/admin/admin-nav.tsx` (permission-aware nav + accessible mobile drawer)
- `src/features/admin/sections.ts` (attach `requiredPermission` and `readPermission` metadata to each section, plus `media` / `users` routing alignment)

---

## 10. Tests Required per Implementation Stage

- **Stage 1 (Auth APIs):** Unit/handler tests (mocked DB) verifying:
  - `POST /api/admin/auth/login` enforces `assertSameOrigin`, validates body, sets `fazcco_admin_session` `HttpOnly` cookie, never returns `rawToken` in JSON, returns generic `401` on invalid credentials.
  - `POST /api/admin/auth/logout` enforces `assertSameOrigin`, revokes session, clears cookie.
  - `GET /api/admin/auth/me` returns `401` or `{ admin: null }` when unauthenticated, and sanitized admin + permissions when authenticated.
- **Stage 2 (Route & RBAC Guards):** Unit tests verifying:
  - Unauthenticated requests to protected admin layout/routes redirect to `/admin/login` (never render admin shell).
  - Authenticated admin missing a section's permission receives `AuthorizationError` / `403` Unauthorized UI.
- **Stage 3–4 (UI & Navigation):** Unit tests for permission-filtered `adminSections` helper (ensuring `order_fulfillment` only sees `Dashboard`, `Orders`, `Inventory`, `Customers`; `store_manager` does not see `Settings`/`Admin Users`; `super_admin` sees all).
- **Stage 5 (Dashboard):** Unit test for KPI aggregation/formatting (paise to INR display via `formatPaise`).
- **Verification Gate (after implementation):** `pnpm typecheck`, `pnpm lint`, `pnpm test`, `pnpm build` (excluding `pnpm test:integration` against the shared TiDB database).
