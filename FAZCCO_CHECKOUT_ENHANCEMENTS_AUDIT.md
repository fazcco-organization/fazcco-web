# FAZCCO — Quick Checkout Enhancements Audit

**Scope:** Pre-implementation audit for (1) Cash on Delivery (COD), (2) Buy Now on product details pages, and (3) State-dependent District dropdown.  
**Constraints respected:** No paid dependencies, no unnecessary DB migrations, no changes to `design-reference/`, preserve Razorpay safety and existing UI design system.

---

## Executive Summary

| Feature | Migration Needed? | Core Strategy |
|---|---|---|
| **1. Cash on Delivery (COD)** | **No** | Reuse `orders.paymentStatus = "pending"`, `orders.status = "confirmed"`, and `payments.provider = "cod"` with immediate `commitOrderReservationsInTx`. |
| **2. Buy Now** | **No** | Navigate to `/checkout?mode=buy-now&variant=<id>&qty=<n>`, hydrate item server-side in `checkout/page.tsx`, and bypass cart clearing on both client and server. |
| **3. State-dependent District** | **No** | Add static `INDIA_DISTRICTS_BY_STATE` dataset keyed by `INDIA_STATES` codes; replace free-text district input with controlled `<SelectField>` that resets on state change. |

---

## 1. Cash on Delivery (COD)

### Current Implementation Findings
- **Schema (`src/lib/db/schema/commerce.ts`)**:
  - `ORDER_STATUS_VALUES`: includes `"pending_payment"`, `"confirmed"`, `"processing"`, `"packed"`, `"shipped"`, `"out_for_delivery"`, `"delivered"`, `"cancelled"`, `"refunded"`.
  - `PAYMENT_STATUS_VALUES`: includes `"pending"`, `"authorized"`, `"paid"`, `"failed"`, `"refunded"`.
  - `payments` table: `provider` is `varchar(32)` (default `"razorpay"`), `providerOrderId` and `providerPaymentId` are nullable, and `status` enum includes `"pending"`.
- **Order Creation (`src/features/orders/service.ts`)**:
  - `createPendingOrder` always inserts `status: "pending_payment"` and `paymentStatus: "pending"`, reserves stock with `reservationExpiresAt`, and clears `input.cartOwner` if provided.
- **Inventory Reaper (`src/features/inventory/service.ts`)**:
  - `releaseExpiredReservations` (called by `/api/jobs/release-reservations` and lazily during checkout) cancels `pending_payment` orders whose `reservationExpiresAt <= now` and releases their `active` reservations.
  - **Critical finding:** If a COD order stayed in `pending_payment` with an `active` reservation, the reaper would cancel it after `ORDER_RESERVATION_TTL_MINUTES` (20 min). COD orders must therefore be created in `status: "confirmed"` with `paymentStatus: "pending"` and immediately call `commitOrderReservationsInTx` inside the creation transaction (with `reservationExpiresAt: null`).
- **Razorpay & Reconciliation Guards (`src/features/payments/service.ts`)**:
  - `createRazorpayOrderForAppOrder` rejects any order where `order.status !== "pending_payment"` and queries `payments.provider === "razorpay"`.
  - `reconcilePaymentsDaily` filters `eq(payments.provider, "razorpay")`.
  - `getCheckoutOrderOutcome` currently maps `paymentStatus === "paid"` to `"success"` and `"pending"` to `"pending"`. For COD (`status === "confirmed"`, `paymentStatus === "pending"`, `payments.provider === "cod"`), it must return `"success"` (or expose `paymentMethod: "cod"`) so `/checkout/success` renders the confirmation state instead of `"We're confirming your payment"`.
- **Admin Order Management (`src/features/orders/admin-service.ts`, `src/features/orders/components/admin-order-detail.tsx`)**:
  - `ORDER_STATUS_TRANSITIONS` already allows `confirmed -> processing -> packed -> shipped -> out_for_delivery -> delivered` (and `confirmed -> cancelled`).
  - `getAllowedAdminOrderTransitions` only restricts `pending_payment -> confirmed` when `paymentStatus !== "paid"`; once a COD order starts in `confirmed`, all downstream fulfillment transitions work out of the box.
  - `initiateAdminOrderRefund` checks `order.paymentStatus === "paid"` and looks for a Razorpay payment; adding an explicit guard rejecting non-`razorpay` payments prevents accidental Razorpay refund calls if a COD order is later marked paid.

### Exact Files to Change
- `src/lib/validation/schemas.ts` — Add `paymentMethod: z.enum(["razorpay", "cod"]).default("razorpay")` to `createOrderSchema`.
- `src/app/api/orders/route.ts` — Pass `body.paymentMethod` to `createPendingOrder`.
- `src/features/orders/service.ts` — Support `paymentMethod?: "razorpay" | "cod"` in `CreatePendingOrderInput`:
  - When `"cod"`: insert order with `status: "confirmed"`, `paymentStatus: "pending"`, `reservationExpiresAt: null`; insert `payments` row (`provider: "cod"`, `status: "pending"`, `amountPaise: quote.totals.totalPaise`); call `commitOrderReservationsInTx` in the same transaction; record initial `orderStatusHistory` (`toStatus: "confirmed"`, note `"COD order confirmed; payment due on delivery"`).
  - Return `paymentMethod` in `OrderSummaryDto` / `OrderDetailDto` (or derive from `payments`).
- `src/features/payments/service.ts` — Update `getCheckoutOrderOutcome` to check if the order is COD (`provider === "cod"` / `status === "confirmed"` with `paymentStatus === "pending"`) and return `paymentMethod` so `/checkout/success` renders confirmation.
- `src/features/orders/admin-service.ts` — Guard `initiateAdminOrderRefund` against non-Razorpay orders.
- `src/app/(storefront)/checkout/success/page.tsx` — Render COD-appropriate confirmation copy when `outcome.paymentMethod === "cod"` and `outcome.status === "confirmed"`.
- `src/features/checkout/checkout-form.tsx` — Add `Cash on Delivery (COD)` radio option in Section 4 (`Payment`). When `paymentMethod === "cod"`, submit `POST /api/orders` with `paymentMethod: "cod"` and redirect straight to `/checkout/success?order=...&token=...` without loading `checkout.js` or calling `/api/payments/razorpay/order`.

### Existing Implementation to Reuse
- `commitOrderReservationsInTx` (`src/features/inventory/service.ts`)
- `computeCheckoutQuote` & `computeOrderTotals` (`src/features/cart/service.ts`)
- `payments` table with `provider: "cod"`, `status: "pending"` (`src/lib/db/schema/commerce.ts`)
- `PaymentResult` (`src/features/checkout/payment-result.tsx`)
- `paymentStatusTone` & `orderStatusTone` (`src/features/orders/components/order-badges.tsx`)

### Migration Needed?
- **No.** All required enum values (`orders.status = "confirmed"`, `orders.paymentStatus = "pending"`, `payments.status = "pending"`) and `payments.provider` (`varchar(32)`) already exist.

### Risks & Dependencies
- **Idempotency key collision on payment-method switch:** `checkout-form.tsx` generates `idempotencyKeyRef` once on mount. If a Razorpay order fails/dismisses and the user switches to COD without refreshing, reusing the same key would replay the `pending_payment` Razorpay order. **Mitigation:** Regenerate `idempotencyKeyRef` when `paymentMethod` changes.
- **Admin cancellation of confirmed COD orders:** In `transitionAdminOrderStatus`, `confirmed -> cancelled` currently does not automatically restock `onHand` (only `pending_payment -> cancelled` releases reservations). This matches existing Phase 3.4 behavior for confirmed orders; admin can adjust inventory via Inventory Management if needed, or we can note it for follow-up.
- **Razorpay fallback:** When `razorpayConfigured === false`, COD works independently; Razorpay option remains intact.

---

## 2. Buy Now Button on Product Details Pages

### Current Implementation Findings
- **Product Details (`src/app/(storefront)/products/[slug]/page.tsx` & `src/features/products/components/purchase-panel.tsx`)**:
  - `PurchasePanel` manages `variantId` and `quantity` (`QuantityStepper`) and renders `Add to bag` (`bag.add(...)` + `bag.openDrawer()`).
- **Bag & Checkout (`src/features/cart/bag-context.tsx`, `src/features/checkout/checkout-form.tsx`, `src/app/api/orders/route.ts`)**:
  - `BagProvider` persists `BAG_STORAGE_KEY` (`"fazcco.bag.v1"`) in `localStorage`.
  - `CheckoutForm` reads `bag.lines` for quote and order creation, and calls `bag.clear()` upon order completion.
  - **Critical finding:** `POST /api/orders` resolves `owner` from cookies/session and passes `cartOwner` to `createPendingOrder`, which runs `clearCartInTx(input.cartOwner, tx)` and wipes the user's server-side `carts` row. A Buy Now checkout must **not** clear either `localStorage` or the server-side `carts` table.

### Exact Files to Change
- `src/features/products/components/purchase-panel.tsx` — Add a `Buy now` button beside `Add to bag` (using `useRouter().push(...)`), disabled when `!variant.inStock`. Navigates to `/checkout?mode=buy-now&variant=${encodeURIComponent(variant.id)}&qty=${quantity}`.
- `src/app/(storefront)/checkout/page.tsx` — Read `searchParams` (`mode`, `variant`, `qty`). When `mode === "buy-now"` and `variant` is valid, resolve the authoritative variant server-side (via `getAuthoritativeVariantsByPublicIds` from `src/features/products/repository.ts`), clamp `qty` to `1..MAX_LINE_QUANTITY`, and pass `buyNowItem` (display snapshot matching `BagLine` shape) to `<CheckoutForm>`.
- `src/features/checkout/checkout-form.tsx` — Accept optional `buyNowItem?: BagLine | null`:
  - Use `[buyNowItem]` instead of `bag.lines` for `/api/checkout/quote`, `/api/orders`, and `<OrderSummary>`.
  - Do not show `<EmptyBag />` when `buyNowItem` is present.
  - Send `checkoutMode: "buy_now"` in `POST /api/orders`.
  - Do **not** call `bag.clear()` on success when `buyNowItem` is active.
  - Replace `"Edit bag"` link with `"Back to product"` linking to `/products/${buyNowItem.productSlug}`.
- `src/features/cart/bag-parts.tsx` — Allow `BagLines` and `OrderSummary` to accept optional `lines?: BagLine[]` prop (defaulting to `useBag().lines`) so the order summary displays the Buy Now item cleanly without touching `BagProvider` state.
- `src/lib/validation/schemas.ts` — Add `checkoutMode: z.enum(["bag", "buy_now"]).default("bag")` to `createOrderSchema`.
- `src/app/api/orders/route.ts` — When `body.checkoutMode === "buy_now"`, require `body.items` to be non-empty and pass `cartOwner: undefined` to `createPendingOrder` so the customer's existing server cart is preserved.

### Existing Implementation to Reuse
- `getAuthoritativeVariantsByPublicIds` (`src/features/products/repository.ts`)
- `computeCheckoutQuote` (`src/features/cart/service.ts`)
- `BagLine`, `BagLines`, `OrderSummary` (`src/features/cart/bag-context.tsx`, `src/features/cart/bag-parts.tsx`)
- `MAX_LINE_QUANTITY` (`src/config/site.ts`)

### Migration Needed?
- **No.**

### Risks & Dependencies
- **Invalid/Out-of-stock URL params:** If a user bookmarks or tampers with `/checkout?mode=buy-now&variant=bad&qty=999`, `checkout/page.tsx` must gracefully handle missing/inactive variants (e.g., show an error banner or fallback) and `computeCheckoutQuote` + `reserveInventoryForOrder` will enforce live stock and server pricing.
- **Client price tampering:** Ignored completely; `checkout/page.tsx` reads prices from DB and `/api/checkout/quote` + `/api/orders` recompute everything from `variantId` and `quantity`.

---

## 3. State-Dependent District Dropdown

### Current Implementation Findings
- **State Data (`src/config/india-states.ts`)**:
  - Contains `INDIA_STATES` (36 ISO 3166-2:IN `[code, name]` entries). No district dataset exists anywhere in the repository.
- **Shipping Rules (`src/features/shipping/service.ts`, `src/lib/db/schema/commerce.ts`)**:
  - `ManualStateShippingProvider` calculates shipping solely from `shipping_rules` by `stateCode`. `conditionsJson` exists on `shipping_rules` but is unused (`null`); no Bengaluru-specific shipping logic exists in code.
- **Checkout Form (`src/features/checkout/checkout-form.tsx`)**:
  - State uses `<SelectField id="state" ... value={stateCode} onChange={(e) => setStateCode(e.target.value)}>`.
  - District is currently an uncontrolled `<TextField id="district" name="district" label="District" required autoComplete="off" />`.
- **Saved Addresses (`src/features/customers/addresses-manager.tsx`)**:
  - Also has `stateCode` (`<SelectField>`) and `district` (`<TextField>`).
- **Validation (`src/lib/validation/schemas.ts`)**:
  - `shippingAddressSchema` and `customerAddressSchema` validate `stateCode` against `INDIA_STATES` and `district` as `z.string().trim().min(2).max(100)`.

### Exact Files to Change
- `src/config/india-districts.ts` *(new file)* — Static `INDIA_DISTRICTS_BY_STATE: Record<IndiaStateCode, readonly string[]>` covering all 36 codes in `INDIA_STATES`, plus helper `getDistrictsForState(stateCode: string): readonly string[]`.
- `src/features/checkout/checkout-form.tsx` —
  - Add controlled `district` state (`const [district, setDistrict] = useState("")`).
  - Clear `district` (`setDistrict("")`) whenever `stateCode` changes.
  - Replace `<TextField id="district" ... />` with `<SelectField id="district" name="district" label="District" required disabled={!stateCode} value={district} onChange={(e) => setDistrict(e.target.value)}>`.
  - Use controlled `district` in `handleSubmit`.
- `src/lib/validation/schemas.ts` — Add `.superRefine` on `shippingAddressSchema` (and `customerAddressSchema` if updated) to verify `district` is a valid district for `stateCode` (case-insensitive or exact match against `getDistrictsForState(stateCode)`).
- *(Optional / Recommended consistency)* `src/features/customers/addresses-manager.tsx` — Apply the same `SelectField` + reset-on-state-change pattern so saved customer addresses stay consistent with checkout validation.

### Existing Implementation to Reuse
- `INDIA_STATES` (`src/config/india-states.ts`)
- `SelectField` (`src/components/ui/fields.tsx`)
- `shippingAddressSchema` (`src/lib/validation/schemas.ts`)

### Migration Needed?
- **No.** `order_addresses.district` and `customer_addresses.district` are already `varchar(100) NOT NULL`.

### Risks & Dependencies
- **Existing test fixtures:** Existing unit/integration tests use `"Ernakulam"` (for `KL`) and `"Kolkata"` (for `WB`) — ensure the district dataset includes standard official district names for all 36 states/UTs so existing tests continue to pass without modification.
- **Pre-existing saved addresses:** If `customerAddressSchema` enforces strict district matching and a user edits an old address with a non-matching district string, `addresses-manager.tsx` should handle it cleanly (e.g., resetting or prompting re-selection).

---

## Recommended Implementation Order

1. **State-dependent District dropdown** (~10 min)
   - Lowest risk, self-contained (`src/config/india-districts.ts`, `schemas.ts`, `checkout-form.tsx`).
2. **Buy Now on Product Details** (~15 min)
   - Adds `Buy now` to `PurchasePanel`, server-side `buyNowItem` lookup in `checkout/page.tsx`, `checkoutMode: "buy_now"` in `createOrderSchema` + `/api/orders`, and `BagLines`/`OrderSummary` support in `CheckoutForm`.
3. **Cash on Delivery (COD)** (~20 min)
   - Adds `paymentMethod: "cod" | "razorpay"` across `createOrderSchema`, `/api/orders`, `createPendingOrder` (immediate `confirmed` + `commitOrderReservationsInTx` + `payments` row with `provider: "cod"`), `getCheckoutOrderOutcome` + `/checkout/success`, `initiateAdminOrderRefund` guard, and `CheckoutForm` payment radio.
4. **Verification** (~15 min)
   - Run `pnpm typecheck`, `pnpm lint`, `pnpm test`, `pnpm build`, plus targeted unit tests for COD order creation, Buy Now cart preservation, and state-district validation.
