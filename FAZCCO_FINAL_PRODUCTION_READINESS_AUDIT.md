# FAZCCO — Final Production Readiness Audit

**Project:** `d:\FEDONIX\fazcco`  
**Audit Mode:** Strictly Read-Only (Post-Phases 1–5)  
**Stack:** Next.js 16.5.3 (App Router, Turbopack) · TypeScript (strict) · Tailwind CSS v4 · Drizzle ORM (MySQL / TiDB Cloud) · Cloudinary · Brevo · Razorpay · Vercel Hobby

---

## 1. Executive Summary

Following Phases 1–5, FAZCCO is a cohesive, well-structured e-commerce platform with strong foundational security, server-authoritative pricing and inventory reservations, durable two-phase Razorpay capture/webhook handling, and an admin-manageable CMS for store profile, static/legal pages, homepage sections, navigation, footer, and product supplementary content.

All automated checks (`pnpm typecheck`, `pnpm lint`, `pnpm test` with 76 test files / 377 tests, and `pnpm build` with 58 routes) pass with zero errors, and read-only browser QA across `1366×768`, `1440×900`, `768×1024`, and `390×844` shows zero horizontal overflow, zero broken images, clean keyboard focus/Escape behavior, and zero console errors.

However, a few **verified gaps** in refund/cancellation stock restoration, unpublished legal pages, sitemap pagination clamping, and unbounded admin queries should be addressed before opening public production traffic.

---

## 2. Overall Readiness: **CONDITIONAL GO**

**Verdict:** **CONDITIONAL GO**  
FAZCCO is **ready for controlled launch / staging sign-off** once the **High-Priority** items below are resolved:
1. Store owner reviews and explicitly publishes the 4 draft legal pages (`/privacy-policy`, `/terms`, `/shipping-policy`, `/returns-refunds`) in `/admin/content`.
2. Fix inventory restock & coupon release when cancelling or refunding **paid** Razorpay orders (`confirmed`/`processing`/`packed`), and allow refunding `delivered` orders (or align `ORDER_STATUS_TRANSITIONS` with `initiateAdminOrderRefund`).
3. Add `robots: { index: false }` on unpublished legal placeholders and fix `sitemap.ts` `pageSize` clamping (>48 products).
4. Add SQL-level pagination/aggregation to `listAdminCustomers` and scheduled cleanup for `rate_limits` to protect TiDB Cloud Starter & Vercel Hobby limits.

*(No Critical security vulnerabilities or data-loss bugs were found.)*

---

## 3. Architecture Review

- **App Router & Server/Client Boundaries:** Storefront pages (`(storefront)/*`) and admin pages (`admin/(protected)/*`) are Server Components by default; `"use client"` is scoped cleanly to interactive islands (`SiteHeader`, `BagDrawer`, `PurchasePanel`, `CheckoutForm`, `TrackOrderForm`, `CatalogSortSelect`, and admin managers).
- **Data Access & Fallbacks:** Storefront catalog reads flow through `src/features/products/queries.ts` (`import "server-only"`), distinguishing `ok`, `unavailable`, and `error` without silently falling back to dev fixtures in production (`areDevFixturesAllowed()` returns `false` when `NODE_ENV === "production"`). Store profile (`getStoreProfile`) and CMS (`getPublishedCmsPageBySlug`, `getHomeSections`, `getSiteNavigation`, `getSiteFooter`) use `unstable_cache` (`revalidate: 300`) with `revalidateTag` / `revalidatePath` invalidation and safe fallbacks if the DB is unavailable.
- **Error Handling:** `src/lib/http.ts:69-75` maps domain errors (`ValidationError`, `AuthenticationError`, `AuthorizationError`, `NotFoundError`, `ConflictError`, `DatabaseUnavailableError`) to clean HTTP codes and returns generic `INTERNAL_ERROR` on unexpected exceptions without leaking stack traces or DB credentials.

---

## 4. Customer Storefront Review

- **Verified Working:**
  - Homepage (`/`): 8 CMS-driven sections (`HomeSectionsRenderer`) with `priority` hero LCP image, `Shelf` carousel, and `StoreProfile` footer.
  - Catalog & Categories (`/products`, `/categories/[slug]`, `/search`): 5 sort options (`featured`, `newest`, `price_asc`, `price_desc`, `name_asc`), SQL-level price sorting, category filter pills, and category-preserving pagination.
  - Product Detail (`/products/[slug]`): Cloudinary gallery, variant selector, stock status (`In stock` / `Currently out of stock`), `aria-live` add-to-bag feedback, `Buy now`, and accessible `<details>/<summary>` supplementary accordions (hiding empty sections).
  - Cart & Checkout (`/cart`, `BagDrawer`, `/checkout`, `/checkout/{success,pending,failed}`): Guest `fazcco.bag.v1` localStorage + server cart sync, collapsible mobile Order Summary on `/checkout`, live server quote (`POST /api/checkout/quote`), Razorpay + COD flows.
  - Account & Tracking (`/account/**`, `/track-order`, `/contact`, `/about`, legal routes): Order tracking with live `OrderTimeline` and terminal-status notice; `/contact` with `getStoreProfile()` details and embedded Google Map; `/about` CMS-driven.
- **Verified Gaps:**
  - Legal pages (`/privacy-policy`, `/terms`, `/shipping-policy`, `/returns-refunds`) are currently **Drafts** (`isPublished: false`) and display the `"currently being finalized"` notice until published by an admin.
  - Customer self-service order cancellation is not implemented (intentional/by design for current scope; cancellations are admin-managed).

---

## 5. Admin Panel Review

- **Verified Working:**
  - Implemented modules: Dashboard (`/admin`), Orders (`/admin/orders`, `[orderNumber]`), Products (`/admin/products`, `new`, `[publicId]`), Categories (`/admin/categories`), Inventory (`/admin/inventory`), Shipping (`/admin/shipping`), Coupons (`/admin/coupons`), Media Library (`/admin/media`), Customers (`/admin/customers`, `[id]`), Store Settings (`/admin/settings`), Content Management (`/admin/content` with Homepage, Navigation, Footer, Pages & Legal tabs).
  - Every module enforces server-side RBAC (`requireAdmin()` / `requireAdminPermission()`), uses `ConfirmDialog` for destructive actions (archive, delete, publish/unpublish, refund, status changes), and provides loading, empty, and error states.
- **Remaining Placeholders (`src/app/admin/(protected)/[section]/page.tsx:12-27`):**
  - `reports` (`reports:read`) and `administrators` (`admins:manage`) intentionally render `"Coming in Phase 3.2+"` scope cards with RBAC enforced.

---

## 6. Security Review

- **Strengths Verified:**
  - **Password Hashing (`src/lib/auth/password.ts:21-46`):** `crypto.scrypt` (`N=16384, r=8, p=1, keyLen=64`) + `timingSafeEqual` + `DUMMY_PASSWORD_HASH` timing-attack mitigation on missing/inactive customer & admin logins.
  - **Sessions & Cookies (`tokens.ts`, `cookies.ts`):** 256-bit random tokens stored as SHA-256 hex digests; `httpOnly: true`, `secure: isProduction()`, `sameSite: "lax"`. Separate customer and admin session tables.
  - **RBAC & Layout Guard (`admin/(protected)/layout.tsx:8-15`):** `force-dynamic`, unconditional `getCurrentAdmin()` redirect; `ADMIN_SHELL_PREVIEW` does not bypass auth.
  - **CSRF (`src/lib/auth/csrf.ts:48-84`):** `assertSameOrigin` enforced on all browser-facing mutating `/api/**` routes.
  - **IDOR Protection:** Customer account/order routes scope by `customer.id`; guest tracking requires `trackingToken` hash or `orderNumber + email`; payment endpoints use `loadAuthorizedOrder`.
  - **SQLi & SSRF:** All runtime queries use Drizzle parameterized builders; all outbound `fetch()` calls target hardcoded Brevo and Razorpay HTTPS origins with 15s timeouts.
  - **Security Headers (`next.config.ts:3-18`):** `poweredByHeader: false`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: SAMEORIGIN`, `Referrer-Policy`, `Permissions-Policy`.
- **Minor Security / Hardening Findings:**
  - **JSON-LD `<` Escaping (`src/app/(storefront)/layout.tsx:38-41`):** `JSON.stringify(organizationLd)` does not escape `<` as `\u003c` (unlike `products/[slug]/page.tsx:64`). Low risk (admin-only input), easy 1-line fix.
  - **Missing Rate Limits on Checkout/Order Mutation & Some Admin Mutations:** `POST /api/orders`, `POST /api/payments/razorpay/order`, `POST /api/payments/razorpay/verify`, and admin `products`/`categories`/`coupons`/`shipping`/`inventory/*/adjust`/`orders/*/status` do not call `enforceRateLimit`.

---

## 7. Payment and Order Lifecycle Review

- **Strengths Verified:**
  - Authoritative server-side amounts/currency from `orders`; `verifyRazorpayCheckoutSignature` + server-to-server `fetchRazorpayPayment` + `validatePaymentMatch` + `payment.mismatch_detected` audit logging.
  - Two-phase durable capture (`recordCapturedPaymentAndFinalizeOrder`): Tx 1 persists `captured`/`paid`, Tx 2 commits unexpired reservations or escalates to `payment_review` if expired.
  - Webhook verification reads raw body text (`await req.text()`), verifies HMAC-SHA256 (`timingSafeEqualStrings`), deduplicates via `uq_payment_events_provider_event`, uses 5-minute `lockedAt` leases, and never downgrades `captured`/`paid`/`refunded`.
  - Admin `recover` and `refund` use `FOR UPDATE` row locks, `X-Refund-Idempotency`, and `RazorpayUncertainError` (HTTP 202) reconciliation.
  - Email outbox (`order-emails.ts`) uses `uq_notifications_channel_event_recipient`, 5-minute claim leases, and exponential backoff.
- **Verified Gaps:**
  1. **Paid Razorpay Cancellation Does Not Restock Inventory (`src/features/orders/admin-service.ts:757-770`):** `transitionAdminOrderStatus` restocks committed inventory and releases coupon usage only for COD (`paymentStatus === "pending"`, `provider === "cod"`). Cancelling a paid Razorpay order in `confirmed`/`processing`/`packed` leaves committed stock deducted.
  2. **Refund of `confirmed`/`processing` Orders Does Not Restock or Release Coupon (`src/features/payments/service.ts:694-696`):** `applyVerifiedRefundOutcome` releases `active` reservations for `pending_payment`/`payment_review`, but does not call `restockCommittedOrderReservationsInTx` or `releaseCouponUsageInTx` for `confirmed`/`processing` orders.
  3. **Delivered Orders Blocked From Refund (`src/features/orders/admin-service.ts:1030` vs `status-machine.ts:4-15`):** `ORDER_STATUS_TRANSITIONS` allows `delivered -> refunded`, but `initiateAdminOrderRefund` restricts refunds to `["payment_review", "confirmed", "processing", "cancelled"]`.
  4. **COD Payment Collection Gap (`src/features/orders/admin-service.ts`):** No admin transition marks `orders.paymentStatus = "paid"` / `payments.status = "captured"` when a COD order is delivered/collected.
  5. **Concurrent Razorpay Order Creation (`src/features/payments/service.ts:93-146`):** `createRazorpayOrderForAppOrder` lacks a transaction/`FOR UPDATE` lock, so two simultaneous requests for the same unpaid order can create two upstream Razorpay orders.

---

## 8. Database Integrity Review

- **Migrations & Schema:** All 6 Drizzle migrations (`0000`–`0005`) align cleanly with `src/lib/db/schema/*` and `drizzle/meta/_journal.json`.
- **Connection Pooling (`src/lib/db/config.ts:34-91`):** Serverless-safe lazy singleton (`connectionLimit: 3` on Vercel, `maxIdle: 2`, `idleTimeout: 30_000`, TLSv1.2 `rejectUnauthorized: true` for `*.tidbcloud.com`).
- **Schema Observations:**
  - `categories.parentId` (`catalog.ts:13`) is indexed (`idx_categories_parent_id`) without a self-referential FK.
  - `carts.expiresAt` (`commerce.ts:14`) and `orders.reservationExpiresAt` (`commerce.ts:134`) are unindexed.
  - `rate_limits` (`operations.ts:62-67`) has `idx_rate_limits_expires`, but no scheduled cleanup deletes expired rows.

---

## 9. SEO Review

- **Verified Working:** `metadataBase`, title template `%s | FAZCCO`, `robots.txt` disallowing private/admin routes, `Organization` JSON-LD in `(storefront)/layout.tsx`, `Product` + `BreadcrumbList` JSON-LD in `products/[slug]/page.tsx`, and CMS `seoTitle`/`seoDescription` on `/about` and published legal pages.
- **Verified Gaps:**
  1. **Sitemap Truncation (`src/app/sitemap.ts:11`):** Passes `pageSize: 1000`, but `listActiveProductsRepo` clamps `pageSize` to `48`, silently omitting products #49+. Also hardcodes static legal paths without checking `cms_pages.isPublished`.
  2. **Unpublished Legal Pages Indexable (`src/features/pages/legal-page.tsx:10-26`):** `legalMetadata()` omits `robots: { index: false }` when a legal page is `not_published`, allowing search engines to index the placeholder notice.
  3. **Unused Product & Category SEO Fields (`src/features/products/types.ts`, `products/[slug]/page.tsx`, `categories/[slug]/page.tsx`):** `products.seoTitle`/`seoDescription` and `categories.seoTitle`/`seoDescription` exist in the DB and admin forms but are not mapped to storefront metadata.
  4. **Homepage Canonical & Org JSON-LD Region:** `src/app/(storefront)/page.tsx` has no explicit `alternates: { canonical: "/" }`; `(storefront)/layout.tsx:28-29` hardcodes `addressRegion: "Kerala"` and `postalCode: "676301"` in `PostalAddress`.

---

## 10. Performance and Free-Tier Sustainability

- **Runtime Dependencies:** Lean (`next`, `react`, `zod`, `cloudinary`, `drizzle-orm`, `mysql2`, `server-only`) — no bloated client bundles.
- **Cron Schedule (`vercel.json`):** 4 daily crons staggered cleanly (`02:00`, `02:30`, `02:45`, `03:15 UTC`) within Vercel Hobby limits, all bounded by `.limit(...)`.
- **Free-Tier Scaling Risks (TiDB Cloud Starter RU / Vercel Hobby):**
  - `listAdminCustomers` (`src/features/customers/admin-service.ts:242-329`) loads **all** registered users and guest orders into Node memory before sorting/slicing in JS.
  - `findCmsReferences` (`src/features/media/service.ts:84-87`) scans all `site_settings` and `cms_pages` rows on every `listMediaAssets` and media deletion request.
  - `src/app/sitemap.ts:5` uses `force-dynamic` with no caching (~7 TiDB queries per hit).
  - `src/features/products/queries.ts` does not use `unstable_cache`, so every storefront catalog/PDP hit queries TiDB directly.
  - `rate_limits` table grows unbounded without periodic expired-row cleanup.

---

## 11. Responsive and Accessibility Review

Verified read-only on `http://localhost:3000` across **`1366×768`**, **`1440×900`**, **`768×1024`**, and **`390×844`** (`/`, `/products`, `/contact`, `/admin`, `/admin/content`, `/admin/settings`):
- **Horizontal Overflow:** 0 occurrences across all tested routes and viewports.
- **Broken Images:** 0 occurrences; all Cloudinary product and campaign images render cleanly.
- **Keyboard & Focus:** `Tab` navigation traverses `Skip to content`, header links, and controls with visible focus outlines; `Escape` dismisses both the storefront `Your bag` drawer and admin `Homepage Preview` modal and restores trigger focus.
- **Console Errors:** 0 errors observed.

---

## 12. Automated Test Results

All checks ran after Phase 5 completion with **zero** modifications:
- `pnpm typecheck` (`tsc --noEmit`): **Passed**
- `pnpm lint` (`eslint .`): **Passed**
- `pnpm test` (`vitest run --exclude src/tests/integration/**`): **76 test files passed, 377 tests passed**
- `pnpm build` (`next build`): **Passed** (58 routes compiled)

---

## 13. Critical Issues

**None.** No critical security, authentication bypass, payment-spoofing, or data-corruption issues were found.

---

## 14. High-Priority Issues

1. **Unpublished Legal Pages (Operational / Compliance)**
   - **Severity:** High *(Verified)*
   - **Affected:** `cms_pages` (`privacy-policy`, `terms`, `shipping-policy`, `returns-refunds`), `src/features/pages/legal-page.tsx`
   - **Evidence:** All 4 legal pages are seeded as Drafts (`isPublished: false`) until reviewed by the owner; `legalMetadata()` also lacks `robots: { index: false }` while unpublished.
   - **Impact:** Visitors see a finalization placeholder, and search engines can index unpublished placeholder pages.
   - **Recommendation:** Add `robots: { index: false }` when `status !== "ok"` in `legalMetadata()`, and have the store owner review and publish all 4 legal pages in `/admin/content` prior to launch.

2. **Paid Razorpay Cancellation & Refund Stock/Coupon Restoration**
   - **Severity:** High *(Verified)*
   - **Affected:** `src/features/orders/admin-service.ts:757-770,1030`, `src/features/payments/service.ts:694-696`
   - **Evidence:** `transitionAdminOrderStatus` only restocks committed inventory on COD cancellation; `applyVerifiedRefundOutcome` does not call `restockCommittedOrderReservationsInTx` or `releaseCouponUsageInTx` for `confirmed`/`processing` orders; `initiateAdminOrderRefund` blocks `delivered` orders despite `ORDER_STATUS_TRANSITIONS` allowing `delivered -> refunded`.
   - **Impact:** Inventory counts drift downward and coupon usage counts remain consumed after cancelling or refunding paid orders; delivered orders cannot be refunded through the admin UI.
   - **Recommendation:** Restock committed reservations and release coupon usage on paid order cancellation/refund (pre-shipment), and align `initiateAdminOrderRefund` with `ORDER_STATUS_TRANSITIONS` for `delivered` orders.

3. **Unbounded Customer Query in Admin (`listAdminCustomers`)**
   - **Severity:** High *(Verified Risk for TiDB/Vercel)*
   - **Affected:** `src/features/customers/admin-service.ts:242-329`
   - **Evidence:** Fetches all registered `users` and all guest `orders` into Node memory, then sorts and slices in JS.
   - **Impact:** As customer and order volume grows, this endpoint will consume excessive TiDB Request Units and risk Vercel serverless memory/timeout limits.
   - **Recommendation:** Replace JS sorting/slicing with SQL `LIMIT`/`OFFSET` and SQL-side filtering/aggregation.

---

## 15. Medium- and Low-Priority Issues

1. **Medium — Sitemap Product Cap & Static Legal Paths (`src/app/sitemap.ts:5,7,11`):** `pageSize: 1000` is clamped to `48` by `listActiveProductsRepo`, silently omitting products #49+; `force-dynamic` runs ~7 TiDB queries per hit; unpublished legal slugs are included. *Fix:* Paginate or add an unbounded slug-only sitemap query, filter by published `cms_pages`, and cache with `revalidate: 3600`.
2. **Medium — `rate_limits` Table Cleanup Missing (`src/lib/auth/rate-limit.ts`):** Expired rows are never purged. *Fix:* Add a bounded `DELETE FROM rate_limits WHERE window_expires_at < NOW() LIMIT 500` step to an existing daily cron job.
3. **Medium — Missing Rate Limits on Order/Payment Creation & Verification (`src/app/api/orders/route.ts`, `src/app/api/payments/razorpay/{order,verify}/route.ts`):** Endpoints are CSRF-protected and auth/token-checked, but lack `enforceRateLimit`. *Fix:* Add per-IP/user rate limits.
4. **Medium — Concurrent Razorpay Order Creation (`src/features/payments/service.ts:93-146`):** Without a transaction/`FOR UPDATE` lock on `orders`, two simultaneous requests can create two upstream Razorpay orders. *Fix:* Wrap in a transaction with row lock on the `orders` row.
5. **Medium — COD Payment Settlement Status (`src/features/orders/admin-service.ts`):** No admin action marks COD `orders.paymentStatus = "paid"` upon delivery/collection. *Fix:* Add an explicit COD payment-collected action or transition hook.
6. **Low — JSON-LD `<` Escaping (`src/app/(storefront)/layout.tsx:38-41`):** Add `.replace(/</g, "\\u003c")` to `JSON.stringify(organizationLd)`.
7. **Low — Unused Product & Category `seoTitle`/`seoDescription` (`src/features/products/types.ts`, `products/[slug]/page.tsx`, `categories/[slug]/page.tsx`):** Map `seoTitle`/`seoDescription` into storefront metadata.
8. **Low — `findCmsReferences` Full-Table Scan (`src/features/media/service.ts:84-87`):** Acceptable at current small CMS scale, but consider caching or querying only on `media` detail/delete rather than every `listMediaAssets` page load.
9. **Low — Unimplemented Admin Placeholders (`reports`, `administrators`):** Already RBAC-gated and clearly labeled `"Coming in Phase 3.2+"`; keep hidden or complete post-launch as needed.

---

## 16. Recommended Fix Order

1. **Before Public Launch (Blockers / High):**
   - Review and publish the 4 legal pages in `/admin/content`, and add `robots: { index: false }` for unpublished legal pages in `legalMetadata()`.
   - Fix paid-order cancellation/refund inventory restock & coupon release, and allow `delivered` order refunds in `initiateAdminOrderRefund`.
   - Escape `<` as `\u003c` in `(storefront)/layout.tsx` Organization JSON-LD.
2. **Immediately Post-Launch / Pre-Scale (Medium):**
   - Refactor `listAdminCustomers` to SQL `LIMIT`/`OFFSET` pagination.
   - Add `rate_limits` expired-row cleanup to a daily cron.
   - Fix `sitemap.ts` >48-product cap, filter unpublished CMS slugs, and cache sitemap output.
   - Add `enforceRateLimit` to `POST /api/orders` and `POST /api/payments/razorpay/{order,verify}`, and lock `orders` row during `createRazorpayOrderForAppOrder`.
3. **Quality-of-Life (Low):**
   - Add COD payment-collected action (`paymentStatus = "paid"`).
   - Wire `seoTitle`/`seoDescription` to product and category `generateMetadata()`.
