# FAZCCO — Phase 3.3C Implementation Report: Inventory Management

**Status:** Complete (awaiting owner review before Chrome browser verification)  
**Scope:** Concurrency-safe stock adjustments (`increase`, `decrease`, `set`), per-variant `low_stock_threshold` editing, overview metrics, movement history modal, RBAC-protected APIs, and unit tests.

---

## 1. Architecture and Files Changed

### Created
- `src/features/inventory/admin-service.ts` — `computeAvailableStock`, `classifyStockStatus`, `listAdminInventory`, `adjustInventoryStock`, `updateInventoryThreshold`, `listVariantMovements`.
- `src/app/api/admin/inventory/route.ts` — `GET /api/admin/inventory`
- `src/app/api/admin/inventory/[variantPublicId]/adjust/route.ts` — `POST /api/admin/inventory/[variantPublicId]/adjust`
- `src/app/api/admin/inventory/[variantPublicId]/threshold/route.ts` — `PATCH /api/admin/inventory/[variantPublicId]/threshold`
- `src/app/api/admin/inventory/[variantPublicId]/movements/route.ts` — `GET /api/admin/inventory/[variantPublicId]/movements`
- `src/features/inventory/components/admin-inventory-manager.tsx` — Responsive `/admin/inventory` UI (6 KPI cards, search/filter/sort, desktop table + mobile cards, Adjust Stock modal with `ConfirmDialog` for `decrease`/`set`, Threshold modal, Movement History modal with `All`/`Manual`/`Order` filter & pagination).
- `src/app/admin/(protected)/inventory/page.tsx` — Server-rendered `/admin/inventory` page with RBAC & DB-unavailable handling.
- `src/features/inventory/admin-service.test.ts` — 5 unit tests for calculations, adjustment modes, `on_hand < reserved` prevention, concurrency conflicts, thresholds, and movements.
- `src/app/api/admin/inventory/route.test.ts` — 3 test suites covering API auth, RBAC, CSRF, Zod validation, and `409` conflicts.
- `src/features/inventory/components/admin-inventory-manager.test.ts` — 3 UI render tests.

### Modified
- `src/lib/validation/schemas.ts` — Added `adminInventoryListQuerySchema`, `INVENTORY_ADJUSTMENT_REASONS`, `adjustInventorySchema`, `updateInventoryThresholdSchema`, and `inventoryMovementsQuerySchema`.
- `src/app/admin/(protected)/[section]/page.tsx` — Excluded `"inventory"` from `[section]` static params.
- **Unchanged:** `src/features/inventory/service.ts` (`reserveInventoryForOrder`, `releaseOrderReservationsInTx`, `releaseExpiredReservations`) was intentionally untouched.

---

## 2. API Endpoints & Permissions

| Endpoint | Method | Permission | CSRF | Purpose |
|---|---|---|---|---|
| `/api/admin/inventory` | `GET` | `inventory:read` | N/A | Overview KPIs + filtered/sorted/paginated variant inventory list. |
| `/api/admin/inventory/[variantPublicId]/adjust` | `POST` | `inventory:write` | `assertSameOrigin` | Manual `increase`, `decrease`, or `set` adjustment with required `reason` & `note`. |
| `/api/admin/inventory/[variantPublicId]/threshold` | `PATCH` | `inventory:write` | `assertSameOrigin` | Update per-variant `low_stock_threshold` (`0..10000`). |
| `/api/admin/inventory/[variantPublicId]/movements` | `GET` | `inventory:read` | N/A | Paginated `inventory_movements` filtered by `reasonGroup` (`all`, `manual`, `orders`). |

---

## 3. Adjustment Transaction Strategy & Concurrency Safeguards

Inside `adjustInventoryStock` (`withTransaction`):
1. Reads current `on_hand` and `reserved` for the variant.
2. Computes `delta` (`+qty` for `increase`, `-qty` for `decrease`, `qty - onHand` for `set`) and rejects `delta === 0` (`400`) or `onHand + delta < reserved` (`409`).
3. Executes a **conditional atomic SQL update**:
   ```sql
   UPDATE inventory
   SET on_hand = CAST(on_hand AS SIGNED) + delta, updated_at = now
   WHERE variant_id = ?
     AND on_hand = current.onHand
     AND reserved = current.reserved
     AND CAST(on_hand AS SIGNED) + delta >= CAST(reserved AS SIGNED)
   ```
   If `affectedRows !== 1`, a concurrent reservation or adjustment occurred; the transaction rolls back and returns **HTTP 409 Conflict** without overwriting newer quantities.
4. `reserved` is **never** modified by manual adjustments.
5. Inserts `inventory_movements` (`actorAdminId`, `delta`, `reason`, `referenceType: "admin_adjustment"`, `note`) and records `inventory.adjust` in `audit_logs`.

---

## 4. Automated Test, Typecheck, Lint & Build Results

Added 11 new unit tests across 3 test files (mocked DB/auth — zero writes to TiDB):
- `src/features/inventory/admin-service.test.ts` (5 tests)
- `src/app/api/admin/inventory/route.test.ts` (3 tests)
- `src/features/inventory/components/admin-inventory-manager.test.ts` (3 tests)

**Command Results:**
- `pnpm typecheck`: **Passed** (0 errors)
- `pnpm lint`: **Passed** (0 errors, 0 warnings)
- `pnpm test`: **Passed** (31 test files, **110 / 110 tests passed**; `src/tests/integration/**` excluded)
- `pnpm build`: **Passed** (`next build` succeeded cleanly)

---

## 5. Database Impact & Remaining Limitations

- **Database Impact:** Zero schema migrations, zero seed changes, and zero rows modified in TiDB (`fazcco-web-db`).
- **Movement Snapshot Limitation:** `inventory_movements` stores `delta` rather than `previous_on_hand` / `resulting_on_hand` columns (per no-migration constraint), so the history modal displays signed `delta`, `reason`, `category` (`Manual` vs `Order`), `actorAdminName`, `referenceType`/`referenceId`, and `note`.
- **Browser Verification:** Not yet executed (stopped as requested pending your review).
