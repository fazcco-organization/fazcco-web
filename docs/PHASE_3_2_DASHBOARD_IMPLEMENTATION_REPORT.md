# FAZCCO — Phase 3.2 Implementation Report: Database-Backed Admin Dashboard

**Status:** Complete  
**Scope:** Server-side aggregate dashboard queries, RBAC-protected `/api/admin/dashboard` endpoint, INR-formatted dashboard UI with inventory overview, recent orders, quick actions, empty/loading/error states, and unit tests.

---

## 1. Metric & Database Query Definitions

All queries live in `src/features/admin/dashboard.ts` (`getAdminDashboardData`) and execute in parallel via `Promise.all` using SQL aggregates (zero full-table scans, zero N+1 queries).

### Order & Revenue Metrics (`orders` table)
- **Total orders:** `COUNT(*)`
- **Total revenue (paise):** `COALESCE(SUM(CASE WHEN payment_status = 'paid' AND status NOT IN ('cancelled', 'refunded') THEN total_paise ELSE 0 END), 0)`
  - Uses authoritative `orders.total_paise` (integer paise), requires `payment_status = 'paid'`, and excludes `cancelled` and `refunded` orders so unpaid or reversed orders are never counted.
- **Pending orders:** `status IN ('pending_payment', 'confirmed')`
- **Processing orders:** `status IN ('processing', 'packed')`
- **Shipped orders:** `status IN ('shipped', 'out_for_delivery')`
- **Delivered orders:** `status = 'delivered'`
- **Cancelled orders:** `status = 'cancelled'`
- **Pending payments:** `payment_status = 'pending' AND status NOT IN ('cancelled', 'refunded')` (excludes expired/cancelled orders whose reservation was released).

### Inventory Overview (`products`, `product_variants`, `inventory`)
- **Active products:** `COUNT(DISTINCT products.id)` where `products.status = 'active'`
- **Available units:** `COALESCE(SUM(CASE WHEN product_variants.is_active = true THEN GREATEST(0, COALESCE(inventory.on_hand, 0) - COALESCE(inventory.reserved, 0)) ELSE 0 END), 0)` (matches `repository.ts` available-stock semantics)
- **Low-stock products:** `COUNT(DISTINCT products.id)` for active products with at least one active variant where `0 < available <= COALESCE(inventory.low_stock_threshold, 5)`
- **Out-of-stock products:** Count of active products grouped by `products.id` with `HAVING COALESCE(MAX(available), 0) = 0`

### Recent Orders (`orders` left-joined to `users` and `order_addresses`)
- Top 8 orders sorted by `orders.created_at DESC, orders.id DESC`.
- Selects only `orderNumber`, `createdAt`, `customerDisplayName` (`COALESCE(users.name, order_addresses.full_name, 'Guest')`), `totalPaise`, `paymentStatus`, and `status` — omitting `guestEmail`, `guestPhone`, street addresses, and `trackingTokenHash`.

---

## 2. Files Created and Modified

### Created
- `src/features/admin/dashboard.ts` — `getAdminDashboardData` server-only aggregate service with `DatabaseUnavailableError` handling
- `src/features/admin/dashboard-view.tsx` — Dashboard presentation component (8 order/revenue cards, 4 inventory cards, responsive recent orders table + mobile cards, permission-filtered quick actions, empty states, INR formatting via `formatMoney`)
- `src/app/api/admin/dashboard/route.ts` — `GET /api/admin/dashboard` protected by `requireAdminPermission("dashboard:read")`
- `src/features/admin/dashboard.test.ts` — Unit tests for empty DB, aggregations, display name fallback, and DB unavailability
- `src/features/admin/dashboard-view.test.ts` — Server-render tests for empty states, INR formatting, desktop table + mobile cards, and quick actions
- `src/app/api/admin/dashboard/route.test.ts` — API tests for `401`, `403`, `503`, and `200` responses

### Modified
- `src/app/admin/(protected)/page.tsx` — Wired to `getAdminDashboardData()` with `requireAdmin()`, `dashboard:read` RBAC check, and explicit `Database unavailable` state panel
- `src/app/admin/(protected)/loading.tsx` — Updated skeleton layout to match the 8-card, 4-card, and recent-orders dashboard structure

---

## 3. Tests Added and Results

Added 9 new unit tests across 3 test files (mocked DB / auth / link — zero writes to TiDB):
- `src/features/admin/dashboard.test.ts` (3 tests)
- `src/features/admin/dashboard-view.test.ts` (2 tests)
- `src/app/api/admin/dashboard/route.test.ts` (4 tests)

**Full Unit Suite (`pnpm test`):** 22 test files passed, **73 / 73 tests passed** (`src/tests/integration/**` excluded).

---

## 4. Typecheck, Lint, and Build Results

- `pnpm typecheck`: **Passed** (0 errors)
- `pnpm lint`: **Passed** (0 errors, 0 warnings)
- `pnpm test`: **Passed** (22 files, 73 tests)
- `pnpm build`: **Passed** (`next build` succeeded cleanly; `/admin` and `/api/admin/dashboard` built as dynamic routes)

---

## 5. Remaining Issues

- **Live populated-data visual check:** The TiDB Cloud database currently has 0 products, 0 inventory rows, and 0 orders, so the live UI displays genuine zero values and empty states (`"No orders yet"`, `"No active products in the catalogue yet."`). Populated metric/table rendering is verified via unit tests and will be exercised with live records in Phase 3.3+ (Catalog/Orders management).
- **Quick Actions:** Links to `/admin/orders`, `/admin/products`, `/admin/categories`, and `/admin/inventory` are permission-filtered; no "Add product" CTA is shown until product creation is implemented in Phase 3.3+.
