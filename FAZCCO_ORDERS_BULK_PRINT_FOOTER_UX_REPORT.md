# FAZCCO — Storefront Typography, Orders UX, Bulk Shipping Slips & Mobile Footer Polish Report

## 1. Typography Issues Found and Fixed

- **Global base & native form control inheritance (`src/app/globals.css`)**:
  - Added `font-family: var(--font-sans);` on `html` alongside `body`, and `font-family: inherit;` on `button, input, select, textarea, optgroup, dialog` in `@layer base` so native form controls (`<select>`, `<option>`, `<input>`, `<textarea>`, `<button>`) and top-layer `<dialog>` elements consistently inherit Manrope (`--font-sans`) instead of falling back to OS/browser defaults.
- **Modal top-layer inheritance (`src/components/ui/modal.tsx`)**:
  - Added `font-sans` to the `<dialog>` element so modal body text and controls inherit `--font-sans`.
- **Product packaging SVG fallback (`src/features/products/components/product-visual.tsx`)**:
  - Replaced hardcoded `fontFamily="Georgia,serif"` on the packaging label `<text>` elements with `className="font-display"` (Playfair Display) while preserving `className="font-brand"` (Cinzel) for the FAZCCO wordmark.
- **Admin section headings (`src/features/settings/components/store-profile-editor.tsx`, `src/features/products/components/admin-supplementary-fields.tsx`)**:
  - Replaced `font-display text-2xl` on admin-only section `<h2>` headings with `adminType.sectionHeading` (Manrope) to keep the admin console typography consistent.

## 2. Customer Orders UI Changes

- **Order preview hydration (`src/features/orders/order-preview.ts`, `src/features/orders/service.ts`)**:
  - Added `loadOrderItemPreviews()` to fetch representative first-item snapshots, line counts, total quantities, and first product images (via `productImages` + `mediaAssets` or `products.packStyle`/`tint`) in two bounded queries.
  - Updated `OrderSummaryDto` and `listCustomerOrders()` to include optional `previewItem`, `lineCount`, and `totalQuantity`.
- **Customer Orders list (`src/features/orders/components/customer-orders-list.tsx`, `src/app/(storefront)/account/orders/page.tsx`)**:
  - Added `OrderItemThumbnail` (`src/features/orders/components/order-item-thumbnail.tsx`) showing the ordered product's Cloudinary image (`next/image` with fixed dimensions and `object-cover`), `ProductVisual` SVG fallback, or a `package` icon fallback.
  - Displays product name, variant label, quantity, `+N more items` indicator for multi-item orders, order date, total amount, and order/payment status badges.
  - Removed the order number from the prominent visual heading position (retained on `/account/orders/[id]` and in route links).
  - Replaced the `"View details"` text button with an accessible eye icon (`Icon name="eye"`, `aria-label="View order details"`, `title="View order details"`).

## 3. Admin Orders Table Changes

- **Admin list hydration (`src/features/orders/admin-service.ts`)**:
  - Extended `AdminOrderSummaryDto` and `listAdminOrders()` with `previewItem`, `lineCount`, `totalQuantity`, `allowedNextStatuses`, and `hasTracking`.
- **Admin Orders UI (`src/features/orders/components/admin-orders-manager.tsx`, `src/app/admin/(protected)/orders/page.tsx`)**:
  - Added representative product thumbnail (`OrderItemThumbnail` `size="sm"`) and `+N more` indicator per row/card.
  - Made `orderNumber` visually secondary beneath customer name/email while keeping it clickable for detail navigation.
  - Replaced `"View order"` text with an eye icon (`aria-label="View order <orderNumber>"`, `title="View order details"`).

## 4. Inline Status Transition Safety

- **Backend reuse**: Inline status updates in `AdminOrdersManager` reuse `PATCH /api/admin/orders/[orderNumber]/status` (`transitionAdminOrderStatus()`), preserving RBAC (`orders:write`), same-origin CSRF checks, rate limiting, inventory reservation commit/restock, coupon release, audit logging, email notifications, and `affectedRows === 1` concurrency checks.
- **Allowed options only**: The inline `<select>` renders only the current status and `order.allowedNextStatuses` (computed by `getAllowedAdminOrderTransitions()`), styled with the existing `orderStatusTone()` palette.
- **Read-only & duplicate protection**: When `canWrite` is `false` or `allowedNextStatuses` is empty, a static `Badge` is rendered. In-flight transitions are tracked per order number (`updatingOrders` Set) to prevent duplicate submissions, and server errors (e.g., missing tracking details before `shipped`) are surfaced in a dismissible alert banner.

## 5. Bulk Selection Architecture

- **`useBulkSelection` (`src/components/shared/use-bulk-selection.ts`)**:
  - Reusable page-scoped selection hook supporting `toggleOne`, `toggleAllVisible`, `clearSelection`, `isSelected`, `allVisibleSelected`, and `someVisibleSelected` (for indeterminate header checkbox state).
  - Automatically reconciles selection when `visibleIds` changes (pagination, filtering, search) so unloaded/invisible orders never remain selected.
- **`BulkActionBar` (`src/components/shared/bulk-action-bar.tsx`)**:
  - Extensible contextual toolbar shown only when `selectedCount > 0`, displaying the selected count, `"Clear selection"`, and action slots (`"Print Shipping Slips"`).
  - Checkbox clicks stop propagation so row navigation and inline status controls are never triggered accidentally.

## 6. Shipping Slip Print Layout & Page Dimensions

- **API & Service (`src/app/api/admin/orders/shipping-slips/route.ts`, `src/features/orders/admin-service.ts`)**:
  - Added `POST /api/admin/orders/shipping-slips` (same-origin + `orders:read` RBAC) calling `getAdminShippingSlips()`, which reads historical `orderAddresses` (`kind = "shipping"`) and `orderItems` snapshots and derives `paymentMethod` (`cod` vs `prepaid`) and `codAmountPaise` without exposing emails, `trackingTokenHash`, or payment gateway secrets.
- **Print Layout (`src/features/orders/components/shipping-slips-print-sheet.tsx`, `src/app/globals.css`)**:
  - Renders `#shipping-slips-print-root` via `createPortal(..., document.body)` with `data-printing-slips="true"` on `document.body` during printing so app chrome is hidden in `@media print`.
  - `@page { size: A4 portrait; margin: 8mm; }` with `.shipping-slip-page` set to a `2 × 3` CSS Grid (`height: 279mm`), placing up to **6 equal slips per A4 sheet** with `break-after: page` between sheets and `break-inside: avoid` per slip.
  - Triggers `window.print()` so the admin can print or save as PDF via the browser print dialog.

## 7. Mobile Footer Changes

- **Responsive Footer (`src/components/layout/site-footer-view.tsx`, `src/components/layout/site-footer.tsx`)**:
  - **Mobile (`md:hidden`)**: Clean white background (`bg-white text-ink`), compact `BrandLogo`, CMS `footerConfig.description`, `"Chat on WhatsApp"` CTA using `formatWhatsappHref(profile.whatsapp ?? profile.supportPhone)` (`https://wa.me/...`), collapsible native `<details>` accordions for CMS link groups (`Shop`, `Company`, `Policies`) and `Customer Care` with thin `divide-ink/15` separators, bottom copyright, and `pb-16` clearance for `ScrollToTop`.
  - **Desktop (`hidden md:block`)**: Preserves the existing `bg-mist text-olive` multi-column desktop grid layout.

## 8. Files Changed

- `src/app/globals.css`
- `src/components/ui/icon.tsx`
- `src/components/ui/modal.tsx`
- `src/components/layout/site-footer.tsx`
- `src/components/layout/site-footer-view.tsx` (new)
- `src/components/layout/site-footer-view.test.ts` (new)
- `src/components/shared/use-bulk-selection.ts` (new)
- `src/components/shared/use-bulk-selection.test.ts` (new)
- `src/components/shared/bulk-action-bar.tsx` (new)
- `src/features/products/components/product-visual.tsx`
- `src/features/products/components/admin-supplementary-fields.tsx`
- `src/features/settings/components/store-profile-editor.tsx`
- `src/features/orders/order-preview.ts` (new)
- `src/features/orders/service.ts`
- `src/features/orders/admin-service.ts`
- `src/features/orders/admin-service.test.ts`
- `src/features/orders/components/order-item-thumbnail.tsx` (new)
- `src/features/orders/components/customer-orders-list.tsx` (new)
- `src/features/orders/components/customer-orders-ui.test.ts` (new)
- `src/features/orders/components/admin-orders-manager.tsx`
- `src/features/orders/components/admin-orders-ui.test.ts`
- `src/features/orders/components/shipping-slips-print-sheet.tsx` (new)
- `src/features/orders/components/shipping-slips-print-sheet.test.ts` (new)
- `src/app/(storefront)/account/orders/page.tsx`
- `src/app/admin/(protected)/orders/page.tsx`
- `src/app/api/admin/orders/shipping-slips/route.ts` (new)
- `src/app/api/admin/orders/shipping-slips/route.test.ts` (new)

## 9. Tests and Results

- `pnpm typecheck` (`tsc --noEmit`): **Passed** (exit code 0).
- `pnpm lint` (`eslint .`): **Passed** (exit code 0, 0 errors, 0 warnings).
- `pnpm test` (`vitest run --exclude src/tests/integration/**`): **Passed** — **89 test files passed, 422 tests passed**.
- `pnpm build` (`next build`): **Passed** (exit code 0, all 60 static pages and dynamic routes built).

## 10. Browser QA Results

Verified on `http://localhost:3000` across `1440×900`, `1366×768`, `768×1024`, and `390×844` with zero console/runtime errors:
- **`/` and `/products`**: Zero horizontal overflow across all 4 viewports; `Manrope` applied to body/controls/`#catalog-sort` `<select>`, `Playfair Display` applied to product/catalog headings, `Cinzel` applied to FAZCCO wordmark.
- **Mobile Footer (`390×844`)**: White background, FAZCCO logo, description, `"CHAT ON WHATSAPP"` CTA (`https://wa.me/919645117229?...`), expandable `<details>` accordions (`SHOP`, `COMPANY`, `POLICIES`, `CUSTOMER CARE`), readable copyright, and `Back to top` button clear of footer text.
- **Desktop Footer (`1440×900`)**: 4-column desktop grid on `mist` background preserved.
- **`/account/orders` & `/admin/login`**: Verified clean typography rendering and zero console errors.

## 11. Intentionally Deferred Behavior

- Interactive browser print-preview dialog capture for authenticated `/admin/orders` (1, 6, and 7 slips) was not automated in the unauthenticated browser session; A4 `2 × 3` grid pagination, COD/prepaid rendering, and historical address snapshots are verified by `shipping-slips-print-sheet.test.ts`, `route.test.ts`, and `globals.css` `@media print` rules.
- Full-page customer order list pagination/filtering was not added because `listCustomerOrders` currently renders the customer's full order list without pagination.
