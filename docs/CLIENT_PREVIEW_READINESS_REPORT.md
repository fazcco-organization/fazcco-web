# FAZCCO — Client Preview Readiness Report

**Date:** 2026-12-25  
**Database:** TiDB Cloud (`fazcco-web-db`, shared client-preview database)  
**Verified Local Server:** `http://localhost:3005` (`next start -p 3005`)

---

## 1. Overall Readiness Verdict

**READY WITH CONFIGURATION PENDING (PASS FOR STOREFRONT & CATALOGUE; BLOCKED ON RAZORPAY TEST KEYS & MANUAL ADMIN LOGIN)**

- The TiDB Cloud database is populated with **6 active, featured products** backed by the **8 unique client-provided photographs** (already registered in `media_assets`), **2 active categories**, and **36 Indian state/UT shipping rules**.
- The storefront customer journey (Homepage → Category/Search → Product Detail & Gallery → Bag Drawer → Cart → Server-Quoted Checkout → Pending Order Creation `FZC-20261225-R2DE94` → Order Tracking) **PASSED** end-to-end in live browser testing with `0` console errors and `0` failed network requests.
- Razorpay server-side order creation, signature verification, and idempotent webhook processing are implemented and unit-tested (`5/5` mocked tests), but **live Razorpay test-mode transaction verification is BLOCKED** until `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`, and `NEXT_PUBLIC_RAZORPAY_KEY_ID` are added to `.env.local` / Vercel.
- Live **Admin browser verification is BLOCKED** on manual admin login at `/admin/login` (authentication was not bypassed and no credentials were guessed).

---

## 2. Product Catalogue Created

All 6 products were created idempotently via `createAdminProduct` (`src/features/products/admin-service.ts`) and stocked via `adjustInventoryStock` (`src/features/inventory/admin-service.ts`) with `status: "active"` and `isFeatured: true`:

| # | Product Name | Slug | Category | Step | SKU | Variant | Regular Price | Sale Price | Initial Stock | Low-Stock Threshold |
|---|---|---|---|---|---|---|---|---|---|---|
| 1 | Glutathione + Vitamin C Face Wash | `face-wash` | `daily-essentials` | Cleanse | `FZC-FW-100` | `100 ml` | ₹449 (`44900` paise) | ₹399 (`39900` paise) | 25 *(1 reserved by test order)* | 5 |
| 2 | Hydra Moisture Sunscreen SPF 50 PA++++ | `sunscreen-moisturizer` | `daily-essentials` | Day care | `FZC-SS-100` | `100 ml` | ₹649 (`64900` paise) | ₹579 (`57900` paise) | 20 | 5 |
| 3 | Rice Water Toner Face Mist | `rice-water-toner` | `daily-essentials` | Tone | `FZC-RWT-100` | `100 ml` | ₹499 (`49900` paise) | — | 18 | 5 |
| 4 | Beetroot Lip Balm | `beetroot-lip-balm` | `daily-essentials` | Lip care | `FZC-BLB-15` | `15 g` | ₹299 (`29900` paise) | — | 30 | 5 |
| 5 | Brightening & Revitalizing Face Serum | `face-serum` | `treatments` | Treat | `FZC-FS-30` | `30 ml` | ₹699 (`69900` paise) | ₹629 (`62900` paise) | 15 | 5 |
| 6 | Retinol Night Cream | `retinol-night-cream` | `treatments` | Night care | `FZC-RNC-50` | `50 g` | ₹799 (`79900` paise) | — | 4 *(demonstrates Low Stock)* | 5 |

---

## 3. Categories Created / Used

The 2 existing categories in `fazcco-web-db` were reused without duplication:

| Category | Slug | Public ID | Status |
|---|---|---|---|
| Daily essentials | `daily-essentials` | `01MAH7XSCSFMZEWND7G82KQ25K` | Active |
| Treatments | `treatments` | `01MAH7XSHS0TE8TJPSAH7EC6Y3` | Active |

---

## 4. Product-Image Mapping

All 9 files in `public/client-given-Images/` were visually inspected and SHA-256 hashed. The 8 unique images were already present in `media_assets` (Cloudinary), and were preserved unchanged:

| Local File | SHA-256 Prefix | Packaging Details Observed | Duplicate? | Mapped Product (`slug`) | `media_assets.publicId` (Sort Order) |
|---|---|---|---|---|---|
| `IMG_3105.JPG.jpeg` | `6F5863CB...` | FAZCCO Glutathione + Vitamin C Face Wash (bottle + box, `100ml/3.38 fl. oz`, All Skin Types) | No | `face-wash` | `01MAPF757HBV6XKDMXN9QHNF77` (0 - Primary) |
| `IMG_3104.JPG.jpeg` | `A8B33866...` | FAZCCO Glutathione + Vitamin C Face Wash (box, Dermatologically Tested, Sulphate/Paraben/Cruelty Free) | No | `face-wash` | `01MAPF75296H24DPJ623WKM5M7` (1) |
| `IMG_3108.JPG.jpeg` | `6B2AB407...` | FAZCCO Glutathione + Vitamin C Face Wash (Benefits: Brighten Skin, Deep Cleanses, Fights Dullness) | No | `face-wash` | `01MAPF75VEBT2R6WB5VPCXDVC1` (2) |
| `IMG_3112.JPG.jpeg` | `6B2AB407...` | Exact byte-for-byte duplicate of `IMG_3108.JPG.jpeg` | **Yes** (of `IMG_3108`) | Not linked (deduplicated) | — |
| `IMG_3106.JPG.jpeg` | `4C39D6B4...` | FAZCCO Hydra Moisture Sunscreen (`SPF 50 PA++++`, Broad Spectrum UVA & UVB, `100ml/3.38 fl. oz`) | No | `sunscreen-moisturizer` | `01MAPF75CDMR79RWN11Y0VE6VG` (0 - Primary) |
| `IMG_3107.JPG.jpeg` | `9694F152...` | FAZCCO Rice Water Toner Face Mist (Rice Water, Aloe Vera, Cucumber, `100ml/3.38 fl. oz`) | No | `rice-water-toner` | `01MAPF75N1K42G08QTKHER7YNS` (0 - Primary) |
| `IMG_3109.JPG.jpeg` | `F5ED750E...` | FAZCCO Beetroot Lip Balm (jar + box, `15GM`, Deep Moisturization, Natural Care) | No | `beetroot-lip-balm` | `01MAPF761VHF8VN3TZHTN03Z2V` (0 - Primary) |
| `IMG_3110.JPG.jpeg` | `8A2C1397...` | FAZCCO Face Serum (Brightening • Revitalizing • Anti-Aging, `30 ml / 1.0 fl. oz.`) | No | `face-serum` | `01MAPF766B7K575EKXFHXBWA1N` (0 - Primary) |
| `IMG_3111.JPG.jpeg` | `1532780E...` | FAZCCO Retinol Night Cream (jar + box, `50 gm / 1.7 fl. oz.`, Youthful Skin) | No | `retinol-night-cream` | `01MAPF76ENG3H0BET1K2XH2KWK` (0 - Primary) |

---

## 5. Preview-Only & Provisional Data

Before final production handover, the store owner must review and replace/confirm:

1. **Product SKUs (`FZC-*`)**: Provisional SKUs (`FZC-FW-100`, `FZC-SS-100`, `FZC-RWT-100`, `FZC-BLB-15`, `FZC-FS-30`, `FZC-RNC-50`).
2. **Prices & Sale Prices**: Provisional preview prices (₹299–₹799) and sale prices (₹399, ₹579, ₹629).
3. **Initial Stock & Low-Stock Thresholds**: Provisional stock counts (4–30 units; `retinol-night-cream` set to `4` with threshold `5` to demonstrate low-stock alerts).
4. **Shipping Rules (`shipping_rules`)**: All 36 Indian states/UTs seeded with provisional flat rate `₹49` (`4900` paise), free shipping over `₹999` (`99900` paise), estimated `3–7` days.
5. **Tax Configuration**: Currently defaults to GST-inclusive `0` bps (`src/features/cart/service.ts` fallback); confirm GST rules before launch.
6. **Preview Test Order**: `FZC-20261225-R2DE94` (`preview-test@fazcco.example`, `pending_payment`, `₹448`) created during browser verification.

---

## 6. Existing Features Reused

- Product & category catalogue queries (`src/features/products/queries.ts`, `repository.ts`) and admin product/inventory services (`src/features/products/admin-service.ts`, `src/features/inventory/admin-service.ts`).
- Authoritative checkout quote, coupon validation, state shipping calculation, and transactional order/reservation creation (`src/features/cart/service.ts`, `src/features/shipping/service.ts`, `src/features/orders/service.ts`, `src/features/inventory/service.ts`).
- Phase 3.4 admin order management (`src/features/orders/admin-service.ts`, `/admin/orders`, `/admin/orders/[orderNumber]`).
- Existing Cloudinary `media_assets` records (`id` 1–8).

---

## 7. New Functionality Implemented

1. **Razorpay Server Integration (`src/lib/razorpay.ts`, `src/features/payments/service.ts`)**:
   - Server-side Razorpay order creation in integer paise (`INR`), reusing existing active `payments` rows.
   - Constant-time HMAC-SHA256 checkout signature verification + server-to-server `GET /v1/payments/:id` amount/currency/order verification.
   - Atomic `pending_payment` → `confirmed` order transition + `commitOrderReservationsInTx` inventory commit.
   - Idempotent webhook processor (`payment.captured`, `order.paid`, `payment.failed`) backed by `payment_events` unique constraint.
   - `CommitOrderReservationsInput.actorAdminId` widened to `number | null` in `src/features/inventory/service.ts` so webhook/payment commits do not require an admin user ID.
2. **Razorpay API Routes**:
   - `POST /api/payments/razorpay/order` (`src/app/api/payments/razorpay/order/route.ts`)
   - `POST /api/payments/razorpay/verify` (`src/app/api/payments/razorpay/verify/route.ts`)
   - `POST /api/payments/razorpay/webhook` (`src/app/api/payments/razorpay/webhook/route.ts`)
3. **Storefront Checkout, Outcome Pages & Order Tracking**:
   - `src/features/checkout/checkout-form.tsx` & `src/app/(storefront)/checkout/page.tsx`: Live server quote (`/api/checkout/quote`), coupon apply/remove, order creation (`/api/orders` with `Idempotency-Key`), and Razorpay Checkout modal integration (with graceful pending-order fallback when Razorpay keys are unset).
   - `src/features/cart/bag-parts.tsx`: Updated `OrderSummary` to display server-calculated discount, shipping, tax, and total.
   - `src/app/(storefront)/checkout/{success,failed,pending}/page.tsx`: Derive outcome strictly from server-side `getCheckoutOrderOutcome`.
   - `src/features/orders/track-order-form.tsx` & `src/app/(storefront)/track-order/page.tsx`: Wired to `POST /api/orders/track`.

---

## 8. Razorpay Implementation Status

- **Code & Unit Tests:** **PASS** (`src/lib/razorpay.ts`, `src/features/payments/service.ts`, `src/features/payments/service.test.ts` — 5/5 tests passed).
- **Live Test-Mode Transaction:** **BLOCKED** (Razorpay test credentials are not configured in `.env.local`).

---

## 9. Exact Razorpay Environment Variable Names Required

Configure these in **Vercel** (Preview/Production) and `.env.local` (Test Mode keys only for preview):

- `RAZORPAY_KEY_ID` (Server-only Test Key ID, e.g. `rzp_test_...`)
- `RAZORPAY_KEY_SECRET` (Server-only Test Key Secret)
- `RAZORPAY_WEBHOOK_SECRET` (Server-only Webhook Secret for `/api/payments/razorpay/webhook`)
- `NEXT_PUBLIC_RAZORPAY_KEY_ID` (Public Test Key ID, matching `RAZORPAY_KEY_ID`)

---

## 10. Razorpay Test Transaction Verification

- **Status:** **BLOCKED** — `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`, and `NEXT_PUBLIC_RAZORPAY_KEY_ID` are currently empty in `.env.local`.
- **Fallback Verified:** Checkout order creation without Razorpay keys was verified end-to-end (`FZC-20261225-R2DE94` created in `pending_payment` / `pending` with stock reserved).

---

## 11. Storefront Browser Verification (`http://localhost:3005`)

| Check | Status | Notes |
|---|---|---|
| Homepage (`/`) | **PASS** | All 6 products rendered with Cloudinary client images (`200 OK`); 0 console errors. |
| Category & Search (`/products`, `/search?q=serum`) | **PASS** | `Daily essentials` (4), `Treatments` (2), search `serum` (1). |
| Product Detail & Gallery (`/products/face-wash`) | **PASS** | 3-image gallery switching, add to bag, drawer quantity stepper. |
| Cart (`/cart`) | **PASS** | Line totals (`₹399`) and subtotal verified. |
| Checkout (`/checkout` → `/checkout/pending`) | **PASS** | Server quote (`₹399 + ₹49 shipping = ₹448`), created `FZC-20261225-R2DE94`. |
| Order Tracking (`/track-order`) | **PASS** | Verified `FZC-20261225-R2DE94` with `preview-test@fazcco.example`. |
| Console & Network | **PASS** | 0 console errors, 0 failed API/asset requests. |

---

## 12. Admin Browser Verification

- **Status:** **BLOCKED (Manual Login Required)** — Navigating to `http://localhost:3005/admin` redirected to `/admin/login`. No credentials were guessed or bypassed.
- **Note:** Automated unit/API/UI tests for Admin Dashboard, Categories, Products, Inventory, Media, and Orders (`180/180` total unit tests) all **PASS**.

---

## 13. Responsive Testing

| Viewport | Routes Tested | Status | Notes |
|---|---|---|---|
| Desktop (`1440×900`) | `/`, `/products`, `/checkout` | **PASS** | Clean layout, no horizontal overflow in visual screenshots. |
| Tablet (`768×1024`) | `/`, `/products`, `/checkout` | **PASS** | Clean responsive grid, no horizontal overflow. |
| Mobile (`390×844`) | `/`, `/products`, `/checkout` | **PASS** | Clean single-column stack, no horizontal overflow. |

---

## 14. Unit Tests, Typecheck, Lint, and Build Results

| Check | Command | Result | Scope |
|---|---|---|---|
| Unit Test Suite | `pnpm test` | **PASS** | 41 files, 180 / 180 tests passed (integration suite excluded). |
| TypeScript | `pnpm typecheck` | **PASS** | 0 errors. |
| ESLint | `pnpm lint` | **PASS** | 0 errors, 0 warnings. |
| Production Build | `pnpm build` | **PASS** | 57 static routes + dynamic storefront, admin, and Razorpay API routes. |
| Integration Tests | `pnpm test:integration` | **NOT TESTED** | Excluded per shared TiDB Cloud safety rules. |

---

## 15. Database Records Created or Changed

- **`products` & `product_variants` & `product_categories` & `product_images` & `inventory` & `inventory_movements`:** 6 active products, 6 variants, 8 product-image links, 6 inventory records + `initial_stock` movements, and 6 `audit_logs` entries.
- **`shipping_rules`:** 36 rows inserted (all `INDIA_STATES`, provisional `4900` paise / free over `99900` paise).
- **`orders`, `order_items`, `order_addresses`, `order_status_history`, `inventory_reservations`:** 1 preview test order `FZC-20261225-R2DE94` (`pending_payment`, `₹448`).

---

## 16. Branding & Hero Typography Findings (Separate Refinement)

- **Original Packaging Wordmark (`IMG_3104`–`IMG_3111`):** Uppercase **`FAZCCO`** in a clean, bold geometric sans-serif with slightly flared/sculpted terminals, paired with a **solid gold symmetrical butterfly mark** centered directly above `FAZCCO`. Product titles use serif/sans hierarchy (e.g. gold serif `"Glutathione + Vitamin C"` / `"Beetroot"` / `"FACE SERUM"` paired with clean sans `"FACE WASH"` / `"NIGHT CREAM"`).
- **Current Hero Banner (`src/app/(storefront)/page.tsx` & `src/app/layout.tsx`):** Uses lowercase **`fazcco`** rendered in `Bodoni Moda` (`--font-bodoni`) stretched via SVG `textLength="1160"`, and places the butterfly mark separately in the lower philosophy section rather than paired with the hero wordmark.
- **Recommended Next Step:** Keep the current hero intact for preview stability; for final brand polish, obtain the official vector wordmark + butterfly lockup SVG from the client/designer rather than approximating it with a system/Google font.

---

## 17. Known Limitations & Remaining User Actions Before Client Sharing

1. **Add Razorpay Test Keys to Vercel & `.env.local`:** Set `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`, and `NEXT_PUBLIC_RAZORPAY_KEY_ID`, then configure the Razorpay Test Webhook URL to `https://<your-domain>/api/payments/razorpay/webhook` (`payment.captured`, `order.paid`, `payment.failed`).
2. **Verify 1 End-to-End Razorpay Test Payment:** Run one test-mode checkout after adding the keys to confirm `pending_payment` → `confirmed` + `paid` and inventory commit.
3. **Complete Admin Browser Walkthrough:** Sign in at `/admin/login` and verify `/admin/orders/FZC-20261225-R2DE94` and `/admin/inventory` (Retinol Night Cream low-stock indicator).
4. **Review Provisional Data:** Confirm final SKUs, prices, stock quantities, and state shipping rates before production handover.
