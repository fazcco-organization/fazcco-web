# FAZCCO — Post-Audit Fix 3: SQL-Level Admin Customer Pagination Report

**Project:** `d:\FEDONIX\fazcco`  
**Status:** Complete & Verified  
**Scope:** Refactored `listAdminCustomers()` in `src/features/customers/admin-service.ts` to perform filtering, sorting, counting, and `LIMIT`/`OFFSET` pagination in SQL rather than loading all registered users and guest orders into Node.js memory.

---

## 1. Root Cause & Implementation

- **Root Cause:** Previously, `listAdminCustomers()` loaded every row from `users` and every `GROUP BY orders.guestEmail` row from `orders` into Node.js memory, filtered guest rows in JS, sorted the combined array in JS, and sliced `items.slice(offset, offset + pageSize)`.
- **Implementation ([admin-service.ts](file:///d:/FEDONIX/fazcco/src/features/customers/admin-service.ts)):**
  - Replaced in-memory loading with parameterized SQL `UNION ALL` + `ORDER BY` + `LIMIT ? OFFSET ?` via `db.execute(sql\`...\`)`.
  - Computes `filteredRegCount` and `filteredGuestCount` in SQL in parallel before running the page query.
  - Only the `<= pageSize` rows returned by `LIMIT`/`OFFSET` are hydrated into DTOs and assigned opaque `reg_*` / `gst_*` HMAC IDs.
  - Zero schema migrations and zero new dependencies were required.

---

## 2. SQL Queries & Pagination Strategy

1. **Unfiltered Summary Counts:** Parallel `COUNT(*)` on `users` and `COUNT(DISTINCT guest_email)` on `orders WHERE user_id IS NULL`.
2. **Filtered Total Count:**
   - Registered count: `SELECT COUNT(*) AS count FROM users WHERE <status + LIKE search>`
   - Guest count: `SELECT COUNT(*) AS count FROM (SELECT guest_email FROM orders LEFT JOIN order_addresses ... WHERE user_id IS NULL GROUP BY guest_email HAVING <LIKE search>) AS filtered_guests` (or reuses `guestCustomers` when `searchTerm` is empty).
   - Early return (`items: []`) if `total === 0` or impossible filter (`type === "guest" && status !== "all"`).
3. **Paginated Query:**
   - Combines active branches (`regBranchSql`, `guestBranchSql`) with `UNION ALL` inside a derived table `customers_page`.
   - Applies deterministic sorting with stable secondary tie-breakers:
     - `created_asc`: `dateAt ASC, email ASC, customerType ASC`
     - `spent_desc`: `lifetimeSpentPaise DESC, totalOrders DESC, dateAt DESC, email ASC, customerType ASC`
     - `orders_desc`: `totalOrders DESC, lifetimeSpentPaise DESC, dateAt DESC, email ASC, customerType ASC`
     - `created_desc`: `dateAt DESC, email ASC, customerType ASC`
   - Clamps `safePage = Math.min(page, totalPages)` and applies `LIMIT ${pageSize} OFFSET ${offset}`.

---

## 3. Guest / Registered Separation

- `UNION ALL` (never `UNION`) preserves registered (`users`) and guest (`orders WHERE user_id IS NULL`) records as separate rows even when they share the exact same email address.
- `customerType` (`"registered"` vs `"guest"`) is part of the deterministic tie-breaker in `ORDER BY`, and opaque HMAC guest IDs (`gst_<hmac>`) continue to be generated via `computeGuestCustomerId()` without exposing raw guest emails in URLs or IDs.
- Existing `getAdminCustomerDetail()`, `setAdminCustomerStatus()`, `revokeAllCustomerSessions()`, and RBAC (`customers:read` / `customers:write`) remain unchanged.

---

## 4. Tests & Verification Results

- Updated [admin-service.test.ts](file:///d:/FEDONIX/fazcco/src/features/customers/admin-service.test.ts) with SQL-chunk inspection and `db.execute` simulation covering:
  - `UNION ALL` + `LIMIT`/`OFFSET` parameter verification
  - Matching email separation (`asha@example.com` as both registered and guest)
  - Search (`q`) across name/email/phone, type & status filtering, impossible filter (`type: "guest", status: "active"`), out-of-range page clamping, and empty results
  - Deterministic sorting (`spent_desc`, `orders_desc`)
- Automated checks run after the final edit:
  - `pnpm typecheck`: **Passed**
  - `pnpm lint`: **Passed**
  - `pnpm test`: **78 test files passed, 388 tests passed** (including `admin-service.test.ts` and `customers-routes.test.ts`)
  - `pnpm build`: **Passed** (58 routes)

---

## 5. Remaining Limitations

- Guest search (`HAVING` on `GROUP_CONCAT` of `order_addresses.full_name` and `orders.guest_phone`) still requires scanning `orders WHERE user_id IS NULL` when a search term `q` is entered, though it returns only matching guest keys / `pageSize` rows to Node.js rather than the entire dataset.
