# FAZCCO — UX Phase Final Verification Report

**Mode:** Read-only code & browser verification (no source files modified; no emails, payments, or order mutations performed).

---

## Summary Status

| Area | Status | Notes |
| --- | --- | --- |
| 1. Shipping Slip Print Layout | **NEEDS ATTENTION** | CSS print grid, pagination chunking, COD/prepaid logic, and portal isolation verified in code & unit tests; interactive browser print-preview on `/admin/orders` was not performed (requires authenticated admin session). |
| 2. Bulk API Security | **PASS** | Same-origin CSRF, `orders:read` RBAC, Zod `1..100` validation, deduplication, historical snapshots, and zero sensitive fields verified. |
| 3. Inline Status Changes | **PASS** | Reuses `PATCH /api/admin/orders/[orderNumber]/status` and `transitionAdminOrderStatus()`, restricts options to `allowedNextStatuses`, prevents duplicate submissions, and preserves RBAC/CSRF/rate-limit/audit/inventory/coupon/notification logic. |
| 4. Typography & Mobile Footer | **PASS** | Verified in code and live browser across `1440×900`, `1366×768`, `768×1024`, and `390×844` with zero horizontal overflow and zero console errors. |

---

## 1. Shipping Slip Print Layout — **NEEDS ATTENTION**

### Code & Print CSS Verification
- **Portal & UI isolation**:
  - `src/features/orders/components/shipping-slips-print-sheet.tsx#L140-L165`: `ShippingSlipsPrintSheet` mounts `#shipping-slips-print-root` directly into `document.body` via `createPortal`, sets `data-printing-slips="true"` on `document.body`, calls `window.print()` inside `requestAnimationFrame`, and cleans up on `afterprint`.
  - `src/app/globals.css#L120-L142`: `@page { size: A4 portrait; margin: 8mm; }`. During `@media print`, `body[data-printing-slips="true"] > * { display: none !important; }` hides all application navigation, buttons, and checkboxes, while `body[data-printing-slips="true"] > #shipping-slips-print-root { display: block !important; }` shows only the print sheet.
- **6 slips per A4 sheet (2 columns × 3 rows)**:
  - `src/features/orders/components/shipping-slips-print-sheet.tsx#L10-L20`: `chunkShippingSlips(slips, 6)` splits slips into pages of 6 (1 slip → 1 page; 6 slips → 1 page; 7 slips → 6 on page 1, 7th on page 2).
  - `src/app/globals.css#L144-L166`: `.shipping-slip-page` uses `grid-template-columns: repeat(2, minmax(0, 1fr))`, `grid-template-rows: repeat(3, minmax(0, 1fr))`, `gap: 4mm`, `height: 279mm`, `break-after: page` (and `break-after: auto` on `:last-child`). `.shipping-slip-card` uses `break-inside: avoid; page-break-inside: avoid; overflow: hidden;`.
- **Content, long text, COD vs Prepaid**:
  - `src/features/orders/components/shipping-slips-print-sheet.tsx#L50-L65`: Customer name, `line1`/`line2`, and `city`/`district` use `[overflow-wrap:anywhere]`.
  - `src/features/orders/components/shipping-slips-print-sheet.tsx#L95-L115`: Renders `COD` badge + `Collect COD: <amount>` when `paymentMethod === "cod" && slip.codAmountPaise > 0`, and `PREPAID` badge + `Order Total: <amount>` otherwise.
  - `src/features/orders/admin-service.ts#L1663-L1689`: Every normalized order number is matched once in order, ensuring each selected order appears once.

### Browser Print-Preview Results
- **Not performed interactively**: `/admin/orders` is gated by server-side `requireAdmin()` (`src/app/admin/(protected)/layout.tsx#L7-L11`), redirecting unauthenticated browser requests to `/admin/login`. Without authenticating an admin session or creating/mutating test orders in the database, interactive browser print-preview for 1, 6, and 7 selected orders, long addresses, COD, and prepaid orders was **not** executed in Chrome.
- **Minor CSS edge case noted**: `.shipping-slip-card` sets `overflow: hidden` (`src/app/globals.css#L165`) to prevent a single slip from expanding past its 1/3 row height and breaking the 2×3 A4 grid. If an order has an unusually long address plus 3 long item names and long customer notes simultaneously, text beyond the fixed ~88mm card height could be clipped.

---

## 2. Bulk API Security — **PASS**

- **CSRF & Authentication / RBAC**:
  - `src/app/api/admin/orders/shipping-slips/route.ts#L15-L18`: Enforces `assertSameOrigin(req)` and `await requireAdminPermission("orders:read")` before parsing or querying.
- **Validation, Batch Size & Deduplication**:
  - `src/app/api/admin/orders/shipping-slips/route.ts#L7-L12`: `shippingSlipsRequestSchema` requires `orderNumbers` to be a non-empty string array (`min(1)`, `max(100)`, each `1..32` chars).
  - `src/features/orders/admin-service.ts#L1581-L1583`: Normalizes order numbers to uppercase and deduplicates via `new Set(...)`, capped at 100.
- **Historical Snapshots & Data Minimization**:
  - `src/features/orders/admin-service.ts#L1600-L1630`: Queries `orderAddresses` (`kind = "shipping"`) and `orderItems` (`productNameSnapshot`, `variantLabelSnapshot`, `quantity`). Never reads customer profile addresses.
  - `src/features/orders/admin-service.ts#L1546-L1570`, `#L1587-L1596`: `AdminShippingSlipDto` omits `email`, `trackingTokenHash`, `providerPaymentId`, `providerOrderId`, and internal audit/payment failure metadata.
- **Limitation noted**: `POST /api/admin/orders/shipping-slips` does not call `enforceRateLimit(...)` (unlike `PATCH /api/admin/orders/[orderNumber]/status`).

---

## 3. Inline Status Changes — **PASS**

- **Allowed Transitions Only**:
  - `src/features/orders/admin-service.ts#L204-L212`, `#L340-L343`: `listAdminOrders()` computes `allowedNextStatuses` using `getAllowedAdminOrderTransitions({ status, paymentStatus })`.
  - `src/features/orders/components/admin-orders-manager.tsx#L42-L81`: `OrderStatusControl` renders a `<select>` only when `canWrite && allowedNext.length > 0`, listing only the current status and `allowedNextStatuses`.
- **Reuses Existing Backend Service & Protections**:
  - `src/features/orders/components/admin-orders-manager.tsx#L264-L268`: Calls `PATCH /api/admin/orders/${encodeURIComponent(orderNumber)}/status`.
  - `src/app/api/admin/orders/[orderNumber]/status/route.ts#L11-L36`: Enforces `assertSameOrigin(req)`, `requireAdminPermission("orders:write")`, `enforceRateLimit({ scope: "admin_order_status", maxRequests: 60, windowMs: 15 * 60_000 })`, `updateAdminOrderStatusSchema`, and `transitionAdminOrderStatus()`.
  - `src/features/orders/admin-service.ts#L714-L865`: `transitionAdminOrderStatus()` preserves `FOR UPDATE` row locking, `assertPhase34AdminTransition()`, tracking requirement for `shipped`, inventory reservation commit/release/restock, coupon usage release, `order_status_history`, `audit_logs`, `affectedRows === 1` concurrency check, and `notifyOrderStatusTransitionSafe()`.
- **Duplicate Submission & Error Feedback**:
  - `src/features/orders/components/admin-orders-manager.tsx#L258-L299`: Guards with `if (updatingOrders.has(orderNumber)) return;`, disables the `<select>` while `busy`, updates the row on success, and renders errors (including 409 conflicts or missing tracking details) in a `role="alert"` banner without mutating the row's status.

---

## 4. Typography & Mobile Footer — **PASS**

- **Typography**:
  - `src/app/globals.css#L24-L42`: Base `html`/`body` use `var(--font-sans)` (Manrope) and `button, input, select, textarea, optgroup, dialog` inherit it.
  - `src/components/ui/modal.tsx#L39`: `<dialog>` includes `font-sans`.
  - `src/features/products/components/product-visual.tsx#L65`: Uses `className="font-display"` (Playfair Display) and `className="font-brand"` (Cinzel).
  - `src/features/settings/components/store-profile-editor.tsx#L221,#L268,#L340,#L389` & `src/features/products/components/admin-supplementary-fields.tsx#L44`: Admin section headings use `adminType.sectionHeading` (Manrope).
  - Verified in browser on `/`, `/products`, `/account/orders`, and `/admin/login`: `Manrope` on body/controls/`#catalog-sort`, `Playfair Display` on catalog/product headings, and `Cinzel` on the `FAZCCO` wordmark.
- **Mobile & Desktop Footer**:
  - `src/components/layout/site-footer-view.tsx#L69-L72`: WhatsApp CTA uses `formatWhatsappHref(profile.whatsapp ?? profile.supportPhone)` from `StoreProfile`.
  - `src/components/layout/site-footer-view.tsx#L74-L202`: Mobile (`md:hidden`) renders white background, `BrandLogo`, CMS description, `"Chat on WhatsApp"` CTA, collapsible `<details>` accordions for CMS-managed link groups and `Customer Care`, and `pb-16` clearance for `ScrollToTop`. Desktop (`hidden md:block`) preserves the `bg-mist text-olive` grid.
  - Verified in browser on `1440×900`, `1366×768`, `768×1024`, and `390×844` with zero horizontal overflow and zero console errors.

---

## Remaining Limitations

1. Interactive browser print-preview on `/admin/orders` (for 1, 6, and 7 slips, long addresses, COD, and prepaid orders) was not executed because `/admin/orders` requires an authenticated admin session.
2. `POST /api/admin/orders/shipping-slips` relies on `orders:read` RBAC, CSRF, and Zod `max(100)` rather than an explicit `enforceRateLimit()` call.
3. `.shipping-slip-card` uses `overflow: hidden` to guarantee the 2×3 A4 grid height; extreme text combinations on a single slip could clip rather than overflow onto a second page.
