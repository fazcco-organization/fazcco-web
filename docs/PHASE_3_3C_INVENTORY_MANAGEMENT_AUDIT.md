# FAZCCO — Phase 3.3C.0: Inventory Management Read-Only Audit

**Mode:** Strictly Read-Only  
**Target:** `D:\FEDONIX\fazcco` & TiDB Cloud (`fazcco-web-db`)  
**Status:** Complete — awaiting owner review and approval before implementing Phase 3.3C.

---

## 1. Existing Schema and Architecture

- **Schemas (`src/lib/db/schema/inventory.ts`):**
  - `inventory`: `id`, `variant_id` (unique FK -> `product_variants.id` `ON DELETE CASCADE`), `on_hand` (int unsigned, default `0`), `reserved` (int unsigned, default `0`), `low_stock_threshold` (int unsigned, default `5`), `updated_at`.
  - `inventory_movements`: `id`, `variant_id` (FK -> `product_variants.id` `ON DELETE RESTRICT`), `delta` (signed `int`), `reason` (`varchar(48)`), `reference_type` (`varchar(32)`), `reference_id` (`varchar(64)`), `note` (`varchar(255)`), `actor_admin_id` (FK -> `admin_users.id` `ON DELETE SET NULL`), `created_at` (indexed `(variant_id, created_at)`).
  - `inventory_reservations` (`src/lib/db/schema/commerce.ts`): `id`, `public_id`, `variant_id` (`ON DELETE RESTRICT`), `order_id` (`ON DELETE RESTRICT`), `quantity`, `status` (`enum('active','committed','released','expired')`), `expires_at`, `released_at`, `created_at`.
- **Services & Consumers:**
  - `src/features/inventory/service.ts`: Implements `reserveInventoryForOrder`, `releaseOrderReservationsInTx`, and `releaseExpiredReservations`.
  - `src/features/orders/service.ts`: Calls `reserveInventoryForOrder` inside `createPendingOrder` transaction.
  - `src/features/cart/service.ts` & `src/features/products/repository.ts`: Validate cart/checkout quantities against `available = Math.max(0, onHand - reserved)`.
  - `src/features/products/admin-service.ts` (Phase 3.3B): Initializes `inventory` (`onHand: 0, reserved: 0, lowStockThreshold: 5`) when creating variants and displays read-only stock summaries.
  - `src/features/admin/dashboard.ts` (Phase 3.2): Computes `activeProducts`, `totalUnitsAvailable`, `lowStockProducts`, and `outOfStockProducts`.

---

## 2. Live Database Counts (Read-Only TiDB Inspection)

| Table | Record Count | Notes |
|---|---:|---|
| `inventory` | `0` | Empty |
| `inventory_movements` | `0` | Empty |
| `inventory_reservations` | `0` | Empty |
| `product_variants` | `0` | Empty |
| `products` | `0` | Empty |

- **Schema & Constraints Verified:** `uq_inventory_variant_id`, `idx_inventory_movements_variant_created`, `idx_inventory_reservations_order_status`, `idx_inventory_reservations_status_expires`, `idx_inventory_reservations_variant_status`, and `ON DELETE RESTRICT` on `inventory_movements.variant_id` and `inventory_reservations.variant_id`.

---

## 3. Existing Inventory Workflows

- **Order Reservation (`reserveInventoryForOrder`):** Sorts lines by `variantId ASC` (deadlock prevention), atomically updates `reserved += qty` where `CAST(on_hand AS SIGNED) - CAST(reserved AS SIGNED) >= qty`, inserts `inventory_reservations` (`status = 'active'`), and logs `inventory_movements` (`reason: "order_reserved"`, `delta: -qty`).
- **Reservation Release (`releaseOrderReservationsInTx` & `releaseExpiredReservations`):** Idempotently transitions `active` reservations to `released` or `expired`, decrements `reserved = GREATEST(0, reserved - qty)`, and logs `inventory_movements` (`reason: "reservation_released"` or `"reservation_expired"`, `delta: +qty`).
- **Scheduled Cleanup:** `POST /api/jobs/release-reservations` runs `releaseExpiredReservations` using `CRON_SECRET`.

---

## 4. Missing Functionality

1. **No Admin Inventory Listing / Search / Low-Stock / Out-of-Stock UI or API:** `/admin/inventory` is still the Phase 3.1 placeholder page.
2. **No Admin Stock Adjustment Service or API:** No endpoint exists to increase, decrease, or set `on_hand` stock or update `low_stock_threshold` with `actor_admin_id` and `inventory_movements` logging.
3. **No Inventory Movement History Viewer:** No admin API/UI to inspect `inventory_movements` per variant or across the store.
4. **Order Commit / Deduction Helper:** `inventory_reservations` has `'committed'` in its enum, and Phase 4 payment capture / order fulfillment will need a helper that commits `active` reservations (`reserved -= qty`, `on_hand -= qty`, `status = 'committed'`). (Order fulfillment UI/transitions belong to Phase 3.3D/Phase 4, though the movement reason conventions should be documented now.)

---

## 5. Stock Calculation and Transaction Safety

- **Canonical Formula:** `available = Math.max(0, on_hand - reserved)` (SQL: `GREATEST(0, CAST(on_hand AS SIGNED) - CAST(reserved AS SIGNED))`).
- **Preventing Double Reduction:**
  1. Checkout **only** increments `reserved` (`on_hand` unchanged).
  2. Expiry/unpaid cancellation **only** decrements `reserved`.
  3. Payment capture / commit transitions `inventory_reservations.status` from `'active'` to `'committed'` (guarded by `WHERE status = 'active'`) and decrements **both** `reserved -= qty` and `on_hand -= qty` atomically, so available stock (`on_hand - reserved`) is not reduced twice.
- **Admin Manual Adjustment Safety:**
  - Manual adjustments operate **only** on `inventory.on_hand` (never `inventory.reserved`), inside `withTransaction`.
  - Conditional SQL guard on decreases/corrections: `WHERE variant_id = ? AND CAST(on_hand AS SIGNED) + delta >= CAST(reserved AS SIGNED)` (ensuring `on_hand` can never drop below `reserved` or become negative!).
  - Every adjustment inserts an `inventory_movements` row with `delta`, `reason` (`"initial_stock"`, `"manual_increase"`, `"manual_decrease"`, `"manual_correction"`), `referenceType: "admin_adjustment"`, `note`, and `actorAdminId: admin.id`, plus an `audit_logs` entry.
- **Low-Stock Threshold:** Already supported per variant via `inventory.low_stock_threshold` (default `5`) — **no schema migration required**.

---

## 6. Proposed UI (`/admin/inventory`)

Mobile-first, following FAZCCO's `paper` / `olive` / `ink` design system:
- **Overview Cards:** Tracked variants, Total on-hand units, Total reserved units, Total available units, Low-stock variants (`0 < available <= low_stock_threshold`), Out-of-stock variants (`available === 0`).
- **Toolbar:** Search by product name, variant label, or SKU; Stock status filter (`All`, `In Stock`, `Low Stock`, `Out of Stock`); Product status filter (`All`, `Active`, `Draft`, `Archived`).
- **Responsive Listing:** Desktop table (`md+`) + Mobile cards (`< md`) showing Product + Variant label, SKU, `On Hand`, `Reserved`, `Available`, `Low-stock threshold`, Status badge (`In stock` / `Low stock` / `Out of stock`), and `Adjust stock` / `History` actions (when `inventory:write`).
- **Stock Adjustment Modal (`Modal`):**
  - Shows current `On Hand`, `Reserved`, `Available`, and `Low-stock threshold`.
  - Adjustment mode: `Increase (+)` / `Decrease (-)` / `Set exact on-hand` (or delta) + `lowStockThreshold` update.
  - Required `reason` (`initial_stock`, `manual_increase`, `manual_decrease`, `manual_correction`) and required `note` (e.g. `"Received supplier batch #12"`).
  - Confirmation step (`ConfirmDialog` or explicit confirm) for stock decreases.
- **Movement History Drawer / Modal:** Displays chronological `inventory_movements` (`createdAt`, `delta`, `reason`, `note`, `actorAdminName`, `referenceType`/`referenceId`).

---

## 7. Permissions

Using existing `ADMIN_PERMISSIONS` (`src/lib/auth/permissions.ts`):
- **`inventory:read`** (Super Admin, Store Manager, Order Fulfillment): View `/admin/inventory`, overview KPIs, variant stock levels, and movement history (`GET /api/admin/inventory`, `GET /api/admin/inventory/[variantPublicId]/movements`).
- **`inventory:write`** (Super Admin, Store Manager — denied for Order Fulfillment): Adjust stock and update `low_stock_threshold` (`POST /api/admin/inventory/[variantPublicId]/adjust`, `PATCH /api/admin/inventory/[variantPublicId]/threshold`).
- All mutations enforce `assertSameOrigin(req)`, Zod validation, required `reason`/`note`, and `actorAdminId` + `audit_logs` recording.

---

## 8. Validation Requirements (Zod)

- `adminInventoryListQuerySchema`: `{ q?, stockStatus: "all" | "in_stock" | "low_stock" | "out_of_stock", productStatus: "all" | "active" | "draft" | "archived", page, pageSize }`.
- `adjustInventorySchema`:
  - `mode`: `"increase" | "decrease" | "set"`
  - `quantity`: integer `>= 0` (must be `>= 1` for `increase`/`decrease`; `<= 1_000_000`)
  - `reason`: `"initial_stock" | "manual_increase" | "manual_decrease" | "manual_correction"`
  - `note`: trimmed string `3..255` chars (required for every manual adjustment!)
  - `lowStockThreshold`: optional integer `0..10000`
- `updateThresholdSchema`: `{ lowStockThreshold: integer 0..10000 }`.

---

## 9. Test Strategy

- **Unit Tests (Mocked DB/Auth — zero writes to TiDB):**
  - `inventory-admin.test.ts`: overview aggregation, stock status filtering, `increase`/`decrease`/`set` adjustments, blocking decrease below `reserved` (`ConflictError`), `inventory_movements` + `audit_logs` recording, threshold update.
  - `api/admin/inventory/route.test.ts`: `401` unauthenticated, `403` missing `inventory:read` / `inventory:write`, `403` CSRF, `400` missing note/invalid quantity, `409` decrease below reserved, `200` success.
  - `admin-inventory-manager.test.ts`: empty state, stock badges, read-only mode (`inventory:read` without `inventory:write`).
- **Verification Gate:** `pnpm typecheck`, `pnpm lint`, `pnpm test`, `pnpm build`.

---

## 10. Proposed Implementation Stages

1. **Stage 1:** Zod validation schemas + `src/features/inventory/admin-service.ts` + unit tests.
2. **Stage 2:** Protected API routes (`/api/admin/inventory`, `/api/admin/inventory/[variantPublicId]/adjust`, `/api/admin/inventory/[variantPublicId]/movements`) + API tests.
3. **Stage 3:** `/admin/inventory` page + responsive `AdminInventoryManager` UI (adjustment modal, decrease confirmation, movement history modal) + UI tests.
4. **Stage 4:** `typecheck`, `lint`, `test`, `build`, and read-only DB integrity review.

---

## 11. Decisions Requiring Approval

Please confirm before Phase 3.3C implementation begins:

1. **Per-variant `low_stock_threshold`:** Use the existing `inventory.low_stock_threshold` column (no migration needed). Approve? *(Recommended: yes.)*
2. **Adjustment modes:** Support `Increase (+)`, `Decrease (-)`, and `Set exact on-hand` (with a `ConfirmDialog` for decreases and a required `note` for all adjustments), while blocking any adjustment that would set `on_hand < reserved`. Approve? *(Recommended: yes.)*
3. **Movement history scope:** Show movement history per variant in a modal/drawer on `/admin/inventory` (plus an optional recent-movements tab if desired). Approve? *(Recommended: per-variant history modal on `/admin/inventory`.)*
