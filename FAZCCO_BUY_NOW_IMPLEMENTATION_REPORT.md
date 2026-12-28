# FAZCCO — Step 2: Buy Now Implementation Report

**Status:** Complete  
**Database migration:** None required  
**New dependencies:** None

---

## Files Changed

1. [src/features/products/components/purchase-panel.tsx](file:///d:/FEDONIX/fazcco/src/features/products/components/purchase-panel.tsx)
   - Added a `Buy now` button (`variant="outline"`) beside `Add to bag`.
   - Disabled when `!variant.inStock`.
   - Navigates via `useRouter().push(...)` to `/checkout?mode=buy-now&variant=${encodeURIComponent(variant.id)}&qty=${quantity}` without adding the product to `BagProvider`.
   - Preserved all existing `Add to bag` behavior.

2. [src/features/checkout/buy-now.ts](file:///d:/FEDONIX/fazcco/src/features/checkout/buy-now.ts) *(new)*
   - `parseBuyNowParams`: validates `mode === "buy-now"`, `variant` format, and integer `qty >= 1` (clamped to `MAX_LINE_QUANTITY`).
   - `resolveBuyNowItem`: resolves the variant server-side via `getAuthoritativeVariantsByPublicIds`, verifies `isActive`, `productStatus === "active"`, and `availableStock >= quantity`, and constructs a `BagLine`-compatible item using server-authoritative price, label, and product metadata.

3. [src/app/(storefront)/checkout/page.tsx](file:///d:/FEDONIX/fazcco/src/app/(storefront)/checkout/page.tsx)
   - Reads `searchParams` and runs `resolveBuyNowItem` server-side.
   - Renders an error `StatePanel` with links back to the product (when known) and `/products` if the variant or quantity is invalid/unavailable.
   - Passes `buyNowItem` to `<CheckoutForm>` when valid.

4. [src/features/cart/bag-parts.tsx](file:///d:/FEDONIX/fazcco/src/features/cart/bag-parts.tsx)
   - Added optional `lines?: BagLine[]` prop to `BagLines` and `OrderSummary` (defaulting to `useBag().lines`) so Buy Now orders render their own item count, subtotal, and line summary without touching `BagProvider`.

5. [src/features/checkout/checkout-form.tsx](file:///d:/FEDONIX/fazcco/src/features/checkout/checkout-form.tsx)
   - Accepts optional `buyNowItem?: BagLine | null`.
   - Uses `[buyNowItem]` exclusively for `/api/checkout/quote`, `POST /api/orders` (`checkoutMode: "buy_now"`), and `<OrderSummary>`.
   - Skips `<EmptyBag />` when `buyNowItem` is present, skips `bag.clear()` on order completion, and replaces `"Edit bag"` with `"Back to product"`.

6. [src/lib/validation/schemas.ts](file:///d:/FEDONIX/fazcco/src/lib/validation/schemas.ts) & [src/app/api/orders/route.ts](file:///d:/FEDONIX/fazcco/src/app/api/orders/route.ts)
   - Added `checkoutMode: z.enum(["bag", "buy_now"]).default("bag")` to `createOrderSchema` with `.superRefine` requiring non-empty `items` when `checkoutMode === "buy_now"`.
   - In `POST /api/orders`, `checkoutMode === "buy_now"` skips server-cart fallback and passes `cartOwner: undefined` to `createPendingOrder`, preserving the customer's server-side cart.

---

## Security & Cart-Preservation Behavior

- **Server-authoritative pricing & stock:** URL query parameters only supply `variant` and `qty`; `checkout/page.tsx`, `/api/checkout/quote`, and `POST /api/orders` all resolve prices, product metadata, and stock from the database.
- **Cart preservation:** `BagProvider` (`fazcco.bag.v1` in `localStorage`) is never modified or cleared during Buy Now, and `POST /api/orders` passes `cartOwner: undefined` so `clearCartInTx` is not invoked on the server `carts` table for either guest or registered customers.

---

## Tests & Verification

Added:
- [src/features/checkout/buy-now.test.ts](file:///d:/FEDONIX/fazcco/src/features/checkout/buy-now.test.ts) (5 tests): URL param validation, `MAX_LINE_QUANTITY` clamping, server-authoritative variant resolution, inactive/missing/out-of-stock/over-stock handling.
- [src/app/api/orders/route.test.ts](file:///d:/FEDONIX/fazcco/src/app/api/orders/route.test.ts) (4 tests): `buy_now` cart preservation (`cartOwner: undefined`) for registered and guest checkouts, empty-items rejection, and default `bag` mode preservation.

Command results after final edit:
- `pnpm typecheck` (`tsc --noEmit`): **Passed** (exit code 0)
- `pnpm lint` (`eslint .`): **Passed** (exit code 0)
- `pnpm test` (`vitest run --exclude src/tests/integration/**`): **Passed** — 63 test files, 298 tests passed.

---

## Remaining Limitations

- Integration tests requiring a live MySQL instance (`src/tests/integration/**`) were excluded by the standard `pnpm test` script; live DB + browser checkout flow will be verified alongside Step 3 (COD) before redeployment.
