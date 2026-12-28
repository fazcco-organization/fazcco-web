# FAZCCO — Free-Tier Capacity, Resource Optimization & Scalability Audit

**Audit Date:** 2026-12-26  
**Scope:** Read-only architecture, infrastructure, capacity, and performance audit of `d:\FEDONIX\fazcco`  
**Target Traffic:** 1,000–2,000 monthly users (normal); ~4,000 monthly users (maximum planning target)  
**Mode:** Audit Only — no source code, database schemas, environment variables, or provider settings were modified.

---

## Executive Summary

FAZCCO is a well-structured Next.js 16 (App Router) + Drizzle ORM (`mysql2`) + TiDB Cloud + Cloudinary + Razorpay + Brevo e-commerce application. Several strong cost-saving decisions are already in place—most notably **`localStorage`-backed browsing carts** (zero DB/API calls until login or checkout), **lazy on-demand loading of Razorpay's checkout script**, **`next/font/google` self-hosted fonts**, and **conditional SQL inventory reservations** that avoid long-running locks.

However, the audit identified **critical compliance, caching, database scaling, and reliability gaps** that must be addressed before scaling toward 2,000–4,000 monthly users:

1. **CRITICAL — Vercel Hobby Commercial-Use Restriction:** Vercel's Hobby (free) plan prohibits commercial e-commerce use. While technical quotas (1M invocations, 100 GB bandwidth) have ample headroom for 4,000 users, running a live storefront with Razorpay on Hobby violates Vercel's terms and risks project suspension.
2. **CRITICAL — Home Page Frozen at Build Time & Missing ISR/Cache Invalidation:** `src/app/(storefront)/page.tsx` is statically prerendered at build time with no `revalidate` and zero `revalidatePath`/`revalidateTag` calls anywhere in `src/`, meaning admin product/price/stock updates never appear on `/` until redeploy. Conversely, `/products/[slug]`, `/products`, `/categories/[slug]`, `/sitemap.xml`, and `/contact` are uncached dynamic SSR on every request—and `/products/[slug]` and `/categories/[slug]` execute **duplicate DB queries** per request.
3. **CRITICAL — Cron Endpoints Incompatible with Vercel Cron (`POST` vs `GET`) & Unconfigured:** No `vercel.json` exists, and both `/api/jobs/release-reservations` and `/api/jobs/process-media-deletions` only export `POST`, whereas Vercel Cron sends `GET` requests.
4. **HIGH — Unbounded Admin Queries & Missing Indexes on TiDB:** `listAdminCustomers` loads all registered and guest customers into Node memory; `getAdminDashboardData` performs an unbounded full-table scan on `orders`; `orders`, `products`, `inventory`, and `coupons` lack composite indexes for their default `ORDER BY` and filter columns.
5. **HIGH — Connection Exhaustion Misclassified as `500` & Unbounded Pool Queue:** `src/lib/db/index.ts` omits `ER_CON_COUNT_ERROR` / `ER_USER_LIMIT_REACHED` from `CONNECTION_ERROR_CODES`, and `src/lib/db/config.ts` leaves `queueLimit` unset (`0` = unbounded) on `mysql2` pools.

---

## 1. Complete Infrastructure Inventory

| Service | Current Integration | Purpose | Resource Consumption Sources | Potential Failure Modes on Quota Exhaustion |
|---|---|---|---|---|
| **Vercel** | Next.js `16.5.3` App Router (`next.config.ts`, no `vercel.json`) | Storefront & admin hosting, SSR, API routes, Image Optimization (`/_next/image`) | Dynamic SSR pages (`/products`, `/products/[slug]`, `/categories/[slug]`, `/search`, `/sitemap.xml`, `/checkout`, `/contact`, `/account/**`, `/admin/**`), API routes, Image Optimization transforms & cache, Fast Data Transfer, Cron invocations | Project/feature paused or throttled until 30-day cycle resets (Hobby has no overage billing); **commercial-use policy violation** risks account/project lock |
| **TiDB Cloud** | `mysql2` (`^3.27.0`) + `drizzle-orm` (`^0.45.4`), TLSv1.2 (`src/lib/db/config.ts`, `src/lib/db/index.ts`) | Primary OLTP database (catalog, carts, orders, inventory, sessions, rate limits, audit logs, media metadata) | Request Units (RUs) from SSR queries, admin aggregations, `LIKE '%...%'` scans, `rate_limits` upserts, transactions; row storage; concurrent connections (`DB_POOL_SIZE=3` per serverless instance) | New connections immediately denied; existing connections throttled (`pingcap.com`); storefront degrades to `503` / unavailable banner; checkout, auth, and DB-backed rate limiting fail |
| **Cloudinary** | `cloudinary` (`^2.12.1`) server SDK + direct browser signed upload (`src/lib/cloudinary.ts`, `src/features/media/*`) | Product & editorial image storage and origin delivery (`res.cloudinary.com`) | Managed storage (originals + derived assets), CDN bandwidth (served to `/_next/image` or clients), transformations (currently 0 on Cloudinary URLs; resizing happens on Vercel `/_next/image`) | Warning emails followed by temporary account restrictions on prolonged overuse; media uploads and origin image fetches fail |
| **Brevo** | Direct REST `fetch` to `https://api.brevo.com/v3/smtp/email` (`src/app/api/contact/route.ts`) | Contact form email delivery (transactional order/reset emails deferred to Phase 4) | Daily email sends (`POST /api/contact`) | Brevo API returns non-2xx; `/api/contact` returns `502 EMAIL_DELIVERY_FAILED` and UI shows fallback support message |
| **Razorpay** | Server REST `fetch` (`src/lib/razorpay.ts`) + lazy-loaded `checkout.razorpay.com/v1/checkout.js` (`src/features/checkout/checkout-form.tsx`) | Online payment order creation, verification, and webhooks | Per-transaction fee (2% + GST) on captured payments; API calls during checkout | Rate limiting only under extreme burst (thousands of req/s); upstream 5xx returns `502` on order creation/verification |
| **WhatsApp** | Stubbed (`WHATSAPP_PROVIDER=disabled` in `.env.example`) | Future order notifications | None currently | N/A |

---

## 2. Verified Free-Tier Limits & Unknown Limits

> **Methodology:** Official provider documentation was consulted for current free-tier limits. Where a provider does not publish a fixed numeric limit or where live account telemetry is unavailable in a read-only codebase audit, the limit or actual usage is explicitly marked **UNKNOWN**.

| Provider / Plan | Metric | Verified Free-Tier Limit | Actual Usage | Status |
|---|---|---|---|---|
| **Vercel Hobby** | Function Invocations | 1,000,000 / month | UNKNOWN (no Vercel telemetry access) | Verified Limit |
| **Vercel Hobby** | Active CPU / Provisioned Memory | 4 CPU-hours / 360 GB-hours per month | UNKNOWN | Verified Limit |
| **Vercel Hobby** | Function Max Duration | 300 seconds (5 min) | UNKNOWN | Verified Limit |
| **Vercel Hobby** | Fast Data Transfer (Visitor Bandwidth) | 100 GB / month | UNKNOWN | Verified Limit |
| **Vercel Hobby** | Fast Origin Transfer / CDN Requests | 10 GB / 1,000,000 requests per month | UNKNOWN | Verified Limit |
| **Vercel Hobby** | Image Optimization Transformations | 5,000 transformations / month | UNKNOWN | Verified Limit |
| **Vercel Hobby** | Image Cache Reads / Writes | 300,000 reads / 100,000 writes per month | UNKNOWN | Verified Limit |
| **Vercel Hobby** | Cron Jobs / Deployments | 100 cron jobs; 100 deployments / day | 0 configured (`vercel.json` absent) | Verified Limit |
| **Vercel Hobby** | Commercial Use | **Strictly prohibited** (personal/non-commercial only) | Production e-commerce app | **CRITICAL** |
| **TiDB Cloud Starter** | Request Units (RUs) | 50M RUs / month per instance (250M org total across up to 5 instances) | UNKNOWN | Verified Limit |
| **TiDB Cloud Starter** | Storage (OLTP / Columnar) | 5 GiB row-based + 5 GiB columnar per instance | UNKNOWN | Verified Limit |
| **TiDB Cloud Starter** | Max Concurrent Connections | **UNKNOWN** (not fixed in public Starter summary; varies by cluster capacity) | `DB_POOL_SIZE=3` per serverless instance | UNKNOWN Limit |
| **TiDB Cloud Starter** | Max Transaction Duration | 30 minutes | Short OLTP transactions | Verified Limit |
| **Cloudinary Free** | Monthly Credits (Pooled) | 25 credits / month (1 credit = 1,000 transformations OR 1 GB storage OR 1 GB image bandwidth) | UNKNOWN (`public/` has ~2.1 MB of editorial/client assets; 9 editorial `.webp` files in `EDITORIAL_IMAGES`) | Verified Limit |
| **Brevo Free** | Daily Email Sends | 300 emails / day (~9,000 / month, no daily rollover) | UNKNOWN (only `/api/contact` active) | Verified Limit |
| **Brevo Free** | Contact Storage / Branding | 100,000 contacts; "Sent with Brevo" branding included | 0 contacts synced | Verified Limit |
| **Razorpay Standard** | Monthly / Setup / AMC Fees | ₹0 fixed fee; 2% + GST per successful domestic transaction | Transaction-based | Verified Limit |
| **Razorpay Standard** | Exact API Rate Limit (req/s) | **UNKNOWN** (generous standard tier; custom limits for high-volume flash sales) | Low (checkout only) | UNKNOWN Limit |

---

## 3. Existing Resource Consumption Patterns

- **Cart & Browsing (`PASS`):** `BagProvider` (`src/features/cart/bag-context.tsx`) persists the guest bag in `localStorage`. Adding, updating, or removing items during browsing triggers **0** Vercel invocations and **0** TiDB queries.
- **Third-Party Scripts (`PASS`):** Razorpay's `checkout.js` is lazy-loaded inside `loadRazorpayScript()` (`src/features/checkout/checkout-form.tsx:30-46`) only when the customer initiates payment.
- **Auth & Header (`PASS`):** `SiteHeader` (`src/components/layout/site-header.tsx`) does not poll `/api/auth/me` on mount or navigation, and `src/app/(storefront)/layout.tsx` does not call `cookies()` or `headers()`.
- **Storefront SSR & Duplicate Queries (`CRITICAL` / `HIGH`):** Every view of `/products/[slug]` (`src/app/(storefront)/products/[slug]/page.tsx:16, 29`) calls `getProductBySlug(slug)` twice (once in `generateMetadata`, once in `ProductPage`). Every view of `/categories/[slug]` (`src/app/(storefront)/categories/[slug]/page.tsx:14, 26`) calls `listCategories()` twice.
- **Image Optimization (`MEDIUM`):** All product and editorial images use `next/image` without `unoptimized` and without a custom Cloudinary loader, routing all resizing/AVIF/WebP conversion through Vercel Image Optimization (`/_next/image`, 5,000 transformations/month limit) while pulling raw originals from `res.cloudinary.com`.
- **Rate Limiting (`MEDIUM`):** `checkRateLimit()` (`src/lib/auth/rate-limit.ts:22-59`) executes an `INSERT ... ON DUPLICATE KEY UPDATE` followed by a separate `SELECT` against TiDB `rate_limits` on login, registration, password reset, order tracking, and contact form submissions, with no cleanup job for expired rows.

---

## 4. Vercel Optimization Findings

| ID | Severity | Finding | Files / Locations | Estimated Savings / Impact |
|---|---|---|---|---|
| **V-01** | **CRITICAL** | **Vercel Hobby Commercial-Use Policy Violation:** Vercel Hobby explicitly prohibits commercial e-commerce. Running FAZCCO on Hobby risks account/project suspension regardless of quota headroom. | Hosting plan (Vercel) | Prevents total site takedown; requires Vercel Pro or Hostinger Node deployment (`docs/ARCHITECTURE.md`) |
| **V-02** | **CRITICAL** | **Home Page Frozen at Build Time:** `src/app/(storefront)/page.tsx` calls `getFeaturedProducts(8)` directly via Drizzle with no `revalidate` and **0** `revalidatePath`/`revalidateTag` calls anywhere in `src/`. Admin edits to featured products, prices, or stock never reflect on `/` until redeploy. | `src/app/(storefront)/page.tsx:26`, `src/app/api/admin/products/**` | Restores catalog freshness while keeping `/` edge-cached (saves ~100% of `/` SSR invocations vs `force-dynamic`) |
| **V-03** | **CRITICAL** | **Cron Endpoints Only Export `POST` & `vercel.json` Missing:** Both scheduled jobs only export `POST`, whereas Vercel Cron sends `GET` requests. No `vercel.json` cron schedule is configured. | `src/app/api/jobs/release-reservations/route.ts:11`, `src/app/api/jobs/process-media-deletions/route.ts:11`, missing `vercel.json` | Prevents expired stock reservations from staying locked indefinitely and media deletions from stalling |
| **V-04** | **HIGH** | **Uncached Dynamic SSR on Product, Category & Sitemap Routes:** `/products/[slug]`, `/products`, `/categories/[slug]`, `/sitemap.xml` (`force-dynamic`), and `/contact` (`force-dynamic`) invoke a serverless function on every request and bot crawl. | `src/app/(storefront)/products/[slug]/page.tsx`, `src/app/(storefront)/products/page.tsx:14-15`, `src/app/(storefront)/categories/[slug]/page.tsx:25-26`, `src/app/sitemap.ts:5`, `src/app/(storefront)/contact/page.tsx:17` | Adding ISR (`revalidate = 300`–`3600`) + `generateStaticParams` + on-demand `revalidateTag` can cut storefront SSR invocations & TiDB RUs by **60–80%** |
| **V-05** | **HIGH** | **Duplicate DB Calls per PDP & Category Request:** `generateMetadata` and the page component independently call `getProductBySlug(slug)` and `listCategories()` without `React.cache()`. | `src/app/(storefront)/products/[slug]/page.tsx:16, 29`, `src/app/(storefront)/categories/[slug]/page.tsx:14, 26`, `src/features/products/queries.ts` | Halves DB queries (**50% reduction**) on every uncached PDP and category render |
| **V-06** | **MEDIUM** | **N+1 Sequential HTTP Calls on Cart Sync:** `syncBagWithServerCart()` fetches `GET /api/cart` and then sequentially awaits `POST /api/cart/items` or `PATCH /api/cart/items/[variantId]` in a `for` loop for each local item. | `src/features/cart/sync-cart.ts:26-80` | Batching into 1 bulk sync endpoint eliminates N-1 serverless invocations & N-1 DB round-trips per login |
| **V-07** | **MEDIUM** | **Missing `Cache-Control` on Public Catalog APIs:** `/api/products` and `/api/products/[slug]` omit CDN `Cache-Control` headers. | `src/app/api/products/route.ts:32`, `src/app/api/products/[slug]/route.ts:19` | Adding `s-maxage=60, stale-while-revalidate=300` offloads repeat API reads to Vercel Edge |
| **V-08** | **PASS** | **No Polling & Clean Layout:** No `setInterval` polling exists; `(storefront)/layout.tsx` does not call `cookies()` or `headers()`. | `src/app/(storefront)/layout.tsx`, `src/components/layout/site-header.tsx` | Keeps static pages static |

---

## 5. TiDB Cloud Optimization Findings

| ID | Severity | Finding | Files / Locations | Estimated Savings / Impact |
|---|---|---|---|---|
| **DB-01** | **HIGH** | **Unbounded In-Memory Customer Pagination & Guest Email Scan:** `listAdminCustomers` loads **all** registered users (`GROUP BY users.id`) and **all** guest customers (`GROUP BY orders.guest_email`) into Node memory, sorts in JS, and slices. `getAdminCustomerDetail` scans all `DISTINCT guest_email` rows in JS computing HMAC-SHA256. | `src/features/customers/admin-service.ts:221-315, 397-410` | Prevents OOM, function timeouts, and massive RU spikes as `users`/`orders` grow past 1,000+ rows |
| **DB-02** | **HIGH** | **Full-Table Scan on Admin Dashboard `orders` Aggregate:** `getAdminDashboardData()` runs an unbounded `COUNT(*)` + 7 `SUM(CASE WHEN ...)` expressions over the entire `orders` table, plus two separate 3-table joins (`products` + `product_variants` + `inventory`) where the second groups in SQL and counts `.length` in JS. | `src/features/admin/dashboard.ts:46-94` | Eliminates linear RU growth with order history; merging the two catalog queries saves 1 full 3-table join per dashboard load |
| **DB-03** | **HIGH** | **Missing Composite Indexes on High-Traffic Sort/Filter Columns:** `orders` lacks `(created_at, id)`, `payment_status`, `total_paise`, `(user_id, guest_email, created_at)`; `products` lacks `(status, is_featured, created_at)` and `(updated_at, id)`; `inventory` lacks `updated_at`; `coupons` lacks `(created_at, id)`; `coupon_usage` lacks `(coupon_id, created_at)`. | `src/lib/db/schema/commerce.ts`, `catalog.ts`, `inventory.ts`, `identity.ts` | Eliminates filesorts and full-index scans on storefront catalog, admin orders, and dashboard |
| **DB-04** | **HIGH** | **Connection Exhaustion Misclassified as `500` & Unbounded Pool Wait Queue:** `CONNECTION_ERROR_CODES` omits `ER_CON_COUNT_ERROR` (1040), `ER_USER_LIMIT_REACHED`, `POOL_CLOSED`, and `EAI_AGAIN`. `buildPoolOptions` leaves `queueLimit` unset (`0` = unbounded). | `src/lib/db/index.ts:52-69`, `src/lib/db/config.ts:95-112` | Returns clean `503` instead of `500` on connection exhaustion; bounded `queueLimit` fails fast instead of hanging until timeout |
| **DB-05** | **MEDIUM** | **Repeated Queries in Checkout & Cart Mutations:** `POST /api/orders` calls `getAuthoritativeCart`, then `createPendingOrder` calls `computeCheckoutQuote` (re-querying variants + images), `claimCouponUsageInTx` re-queries `coupons` (`FOR UPDATE`) and `COUNT(*) FROM coupon_usage`, `clearCartInTx` re-queries `carts`, and post-commit re-queries the order. `addCartItem` & `setCartCoupon` similarly re-query `carts` and `getAuthoritativeCart` multiple times. | `src/app/api/orders/route.ts:30`, `src/features/orders/service.ts:176-273`, `src/features/coupons/service.ts:125-146`, `src/features/cart/service.ts:183-262` | Eliminating redundant variant/image/cart lookups cuts checkout & cart mutation DB queries by **~30–40%** and shortens `coupons` `FOR UPDATE` lock duration |
| **DB-06** | **MEDIUM** | **Correlated Subquery & Per-Item Loops (N+1):** `getAuthoritativeCart` uses a correlated scalar subquery for `product_variants.public_id`; `mergeGuestCartIntoCustomerCart` loops per item; `releaseExpiredReservations` opens 1 transaction + 5–7 queries per expired order. | `src/features/cart/service.ts:156, 288-303`, `src/features/inventory/service.ts:248-277` | Replacing scalar subquery with `innerJoin` and batching cart merge/reservation expiry cuts RUs & round-trips significantly |
| **DB-07** | **MEDIUM** | **Unnecessary `COUNT(*)` & `SELECT *` Over-Fetching:** `listActiveProductsRepo` runs an extra `COUNT(*)` for `catalogueEmpty` on every call and fetches all category `productId`s into JS; `listAdminCoupons` & `listAdminInventory` run unfiltered full-table summaries on every page load; `listAdminOrders` `COUNT(*)` joins `users` & `order_addresses` even when `q` is empty; `products/repository.ts` uses `SELECT *` (fetching full `description` TEXT on grid cards). | `src/features/products/repository.ts:144-214`, `src/features/coupons/admin-service.ts:220-228`, `src/features/inventory/admin-service.ts:132-141`, `src/features/orders/admin-service.ts:189-194` | Reduces TiDB RU consumption and network payload per catalog/admin request |
| **DB-08** | **LOW** | **Non-Indexable `LIKE '%...%'` Searches & Unpruned Expired Rows:** Storefront/admin search uses leading-wildcard `LIKE`; `coupons/admin-service.ts:211-212` omits `escapeLike()`; `rate_limits`, `customer_sessions`, `admin_sessions`, `carts`, `password_resets` have no `expires_at` index or cleanup job. | `src/features/products/repository.ts:175-176`, `src/features/coupons/admin-service.ts:211-212`, `src/lib/db/schema/*` | Prevents slow table growth and `LIKE` wildcard injection |

---

## 6. Cloudinary Optimization Findings

| ID | Severity | Finding | Files / Locations | Estimated Savings / Impact |
|---|---|---|---|---|
| **C-01** | **MEDIUM** | **Vercel Image Optimization Bottleneck vs. Cloudinary Delivery:** All `next/image` components (`Photo`, `ProductVisual`, `ProductGallery`, `MediaLibraryManager`, `MediaPickerModal`) proxy raw Cloudinary URLs through Vercel's `/_next/image` (capped at **5,000 transformations/month** on Hobby). Storing/fetching raw URLs without `f_auto,q_auto` also transfers larger origin bytes from Cloudinary to Vercel. | `next.config.ts:11-14`, `src/components/ui/photo.tsx:16`, `src/lib/editorial-images.ts`, `src/features/media/components/*` | Using a custom Cloudinary `loader` (or `f_auto,q_auto,w_<width>` with `unoptimized`) shifts transforms to Cloudinary's 25-credit pool (up to 25,000 transforms/month) or vice versa—choose one deliberately based on SKU count |
| **C-02** | **MEDIUM** | **No Client-Side Resizing/Compression Before Upload:** `uploadImageToCloudinaryAndRegister()` uploads raw files up to 5 MB (`MAX_MEDIA_BYTES`) and 20,000×20,000 px directly to Cloudinary, consuming storage credits unnecessarily. | `src/features/media/upload-client.ts:3, 55-134`, `src/lib/cloudinary.ts:6, 137-146` | Client-side canvas downscaling (e.g., max 1600–2000 px, WebP/JPEG 85%) can cut Cloudinary storage & origin bandwidth by **60–85%** |
| **C-03** | **LOW** | **Potential Orphaned Cloudinary Assets on Partial Upload Failure:** `createSignedUploadParams()` sets `unique_filename: true`, `overwrite: false`. If the direct upload to Cloudinary succeeds but `POST /api/admin/media` fails, the file remains orphaned in Cloudinary with no automated reconciliation sweep. | `src/features/media/upload-client.ts:125-131`, `src/lib/cloudinary.ts:68-90` | Prevents silent storage credit creep over time |
| **C-04** | **LOW** | **Duplicate Editorial & Raw Client Assets in `public/`:** `public/images/` (~1.4 MB, including `eye.webp` at 359 KB and `FAZCCO_logo_transparent.png` at 290 KB) and `public/client-given-Images/` (~0.9 MB) are committed in `public/` even though editorial images are served from Cloudinary (`EDITORIAL_IMAGES`). | `public/images/*`, `public/client-given-Images/*`, `src/lib/editorial-images.ts` | Removing unused `public/client-given-Images/` reduces deployment size and prevents accidental static serving |
| **C-05** | **PASS** | **Zero `<img>` Tags & Reliable Deletion Queue:** All raster images use `next/image` with `sizes` props; `mediaDeletionQueue` uses atomic lease-based claiming (`5` retries, exponential backoff, `invalidate: true`). | `src/features/media/service.ts:343-569`, `src/lib/cloudinary.ts:178-198` | Prevents broken deletes and ensures responsive sizing |

---

## 7. Brevo Optimization Findings

| ID | Severity | Finding | Files / Locations | Estimated Savings / Impact |
|---|---|---|---|---|
| **B-01** | **LOW** | **Single-Attempt Synchronous Contact Send (No Outbox/Retry):** `POST /api/contact` sends a single synchronous `fetch` (15s timeout) to Brevo. While safe from retry loops and double-clicks (`submittingRef`), a transient Brevo 5xx drops the message. | `src/app/api/contact/route.ts:48-97`, `src/features/contact/contact-form.tsx:22, 29, 60` | Acceptable on free tier; prevents retry storms |
| **B-02** | **LOW** | **Transactional Emails Not Yet Active (Phase 4):** `notifications` table exists in `src/lib/db/schema/operations.ts`, but order confirmations, shipping updates, and password reset emails (`/api/auth/forgot-password`) are not yet sent via Brevo. | `src/app/api/auth/forgot-password/route.ts:9`, `src/lib/auth/customer-auth.ts:183-204` | Currently 0 transactional email consumption; when Phase 4 is enabled, deduplication via `uq_notifications_channel_event_recipient` is already in place |
| **B-03** | **PASS** | **Rate-Limited & Graceful Error Handling:** `contact_form` is rate-limited to 5 req / 15 min per IP/email (`route.ts:14-21`) and degrades cleanly to `503`/`502` with a UI fallback banner. | `src/app/api/contact/route.ts:14-34`, `src/features/contact/contact-form.tsx:96-103` | Protects Brevo's 300/day quota from spam |

---

## 8. Next.js Application Performance Findings

| ID | Severity | Finding | Files / Locations | Estimated Savings / Impact |
|---|---|---|---|---|
| **N-01** | **MEDIUM** | **`BagProvider` Context Re-Render Fan-Out:** `BagProvider` memoizes `value` with `drawerOpen` and recreates action callbacks on every `state` or `drawerOpen` change, re-rendering every `useBag()` consumer (`SiteHeader`, `BagDrawer`, all `AddToBagButton`s, `PurchasePanel`) whenever the drawer opens/closes. | `src/features/cart/bag-context.tsx:111-125` | Splitting state vs. dispatch/drawer contexts eliminates unnecessary re-renders across product grids |
| **N-02** | **MEDIUM** | **Eager `BagDrawer` Bundle in Storefront Layout:** `BagDrawer` (importing `ProductVisual` and `QuantityStepper`) is bundled into the shared storefront layout even when the bag is empty or closed. | `src/app/(storefront)/layout.tsx`, `src/components/layout/bag-drawer.tsx` | Lazy-loading `BagDrawer` with `next/dynamic` reduces initial JS hydration on landing/catalog pages |
| **N-03** | **LOW** | **4 Google Font Families Loaded Root-Wide:** `DM_Sans`, `Playfair_Display`, `Bodoni_Moda`, and `Cinzel` are loaded in `src/app/layout.tsx:5-8` (`display: "swap"`). | `src/app/layout.tsx:5-8` | Moderate font payload (~100–200 KB); acceptable since self-hosted by Next.js, but audit unused weights |
| **N-04** | **PASS** | **Minimal Dependencies & Scoped Client Leaves:** `package.json` has only 7 runtime dependencies (`next`, `react`, `react-dom`, `drizzle-orm`, `mysql2`, `zod`, `cloudinary`, `server-only`) with no heavy UI/icon/state libraries. | `package.json:16-24` | Keeps client JS bundle lean |

---

## 9. Estimated Workloads: 1,000 / 2,000 / 4,000 Monthly Users

### Explicit Workload Assumptions
- **Page views / user:** Low = `3` | Expected = `6` | High = `10` (~75% hit currently-dynamic routes `/products`, `/categories/[slug]`, `/products/[slug]`, `/search`, `/checkout`, `/contact`).
- **Uncached unique image loads / user:** Low = `8` | Expected = `16` | High = `28` (most repeat views served from browser/CDN cache).
- **API requests / user:** Low = `0.2` | Expected = `0.6` | High = `1.5` (browsing cart is `localStorage`; API calls occur on checkout quote, login/cart sync, order/payment, and contact).
- **Conversion & Orders / month:** Low = `1.5%` | Expected = `2.5%` | High = `4.0%`.
- **Admin + Cron baseline:** Admin ~1,500 (Low) / 3,000 (Expected) / 6,000 (High) invocations/month; Cron (if enabled at 15m reservation + 60m media) = ~3,600 invocations/month.

### Projected Monthly Resource Consumption (Current Architecture)

| Metric (Monthly) | 1,000 Users (Low / Exp / High) | 2,000 Users (Low / Exp / High) | 4,000 Users (Low / Exp / High) | Free-Tier Quota & Headroom |
|---|---|---|---|---|
| **Page Views** | 3,000 / 6,000 / 10,000 | 6,000 / 12,000 / 20,000 | 12,000 / 24,000 / 40,000 | N/A |
| **Vercel Function Invocations** *(SSR + API + Admin + Cron)* | ~7,550 / ~11,700 / ~18,600 | ~10,000 / ~16,800 / ~27,600 | ~14,900 / ~27,000 / ~45,600 | **1,000,000 / mo** (~4.6% at 4k High; bots/crawlers can multiply uncached SSR) |
| **Vercel Fast Data Transfer** *(est. ~1.5–2.5 MB/user)* | ~1.5 / ~2.0 / ~2.5 GB | ~3.0 / ~4.0 / ~5.0 GB | ~6.0 / ~8.0 / ~10.0 GB | **100 GB / mo** (~10% at 4k High) |
| **Vercel Image Transformations** *(unique `url × width × format`)* | ~250–600 | ~300–800 | ~400–1,200 *(scales with catalog SKUs, not users, if CDN-cached)* | **5,000 / mo** (Safe for <300 SKUs; **risk** if SKU count >400 or cache churns) |
| **Orders / Month** | 15 / 25 / 40 | 30 / 50 / 80 | 60 / 100 / 160 | Razorpay: ₹0 fixed (2% + GST/tx) |
| **Brevo Emails / Month** *(Current: Contact only; Est. w/ Phase 4: 3/order + resets)* | Current: ~10–30<br>Phase 4: ~60–150 | Current: ~20–60<br>Phase 4: ~110–300 | Current: ~40–120<br>Phase 4: ~220–600 | **300 / day** (~9,000 / mo) — Safe unless spam/loop |
| **Cloudinary Credits** *(Storage + Origin BW + 0 transforms)* | < 1–2 credits | < 1–3 credits | < 2–5 credits | **25 credits / mo** (Safe if images are <2 GB & Vercel caches `/_next/image`) |
| **TiDB Cloud RUs** | **UNKNOWN** (est. low–moderate; <5% of 50M) | **UNKNOWN** (est. moderate; <10% of 50M) | **UNKNOWN** (est. <20% of 50M; **risk** from unindexed scans & bot SSR) | **50M RUs / mo**; **Concurrent connection limit UNKNOWN** |

**Can 4,000 monthly users be supported on the current infrastructure?**  
- **Technically (quotas):** Likely **yes** for raw monthly volume if catalog size is modest (<200–300 SKUs) and traffic is evenly distributed, **except** for two risks: (1) **uncached SSR + bot crawlers** multiplying TiDB queries and connections during traffic spikes, and (2) **unbounded admin queries** degrading as orders/customers accumulate.  
- **Policy-wise:** **No** on Vercel Hobby due to the non-commercial restriction.

---

## 10. Critical Bottlenecks & Failure Risks

1. **Vercel Hobby Commercial-Use Policy (`CRITICAL`):** Non-technical account suspension risk.
2. **Stale Home Page + Uncached Dynamic Storefront (`CRITICAL`):** `/` never updates without redeploy; `/products/[slug]` runs 2x DB queries per request; `/sitemap.xml` runs `force-dynamic` on every bot hit.
3. **Unconfigured/Broken Cron Jobs (`CRITICAL`):** `POST`-only handlers + missing `vercel.json` mean expired reservations are never released automatically, locking sellable inventory.
4. **Concurrent DB Connection Spikes (`HIGH`):** Serverless scale-out (e.g., 15–20 concurrent Vercel instances × `DB_POOL_SIZE=3` = 45–60 TiDB connections) + unbounded `mysql2` `queueLimit` + missing `ER_CON_COUNT_ERROR` handling can trigger cascading `500` errors during traffic spikes.
5. **Unbounded Admin Queries (`HIGH`):** `listAdminCustomers` and `getAdminDashboardData` will progressively slow down and consume excessive RUs as orders/customers grow.

---

## 11. Recommended Caching & Query Optimizations

1. **Per-Request & Cross-Request Caching (`V-02`, `V-04`, `V-05`, `V-07`):**
   - Wrap `getProductBySlug`, `listProducts`, `getFeaturedProducts`, and `listCategories` in `src/features/products/queries.ts` with `React.cache()` (eliminates duplicate `generateMetadata` + page queries) and `unstable_cache` / `use cache` with tags (`products`, `categories`).
   - Add `export const revalidate = 300` to `src/app/(storefront)/page.tsx` and `src/app/(storefront)/products/[slug]/page.tsx`, and `export const revalidate = 3600` to `src/app/sitemap.ts` and `src/app/(storefront)/contact/page.tsx` (removing `force-dynamic`).
   - Call `revalidateTag()` / `revalidatePath()` in `/api/admin/products/**`, `/api/admin/categories/**`, and `/api/admin/inventory/**`.
   - Add `Cache-Control: public, s-maxage=60, stale-while-revalidate=300` to `src/app/api/products/route.ts` and `src/app/api/products/[slug]/route.ts`.
2. **TiDB Schema & Query Fixes (`DB-01` – `DB-08`):**
   - Add composite indexes on `orders(created_at, id)`, `orders(payment_status)`, `orders(user_id, guest_email, created_at)`, `products(status, is_featured, created_at)`, `products(updated_at, id)`, `inventory(updated_at)`, `coupons(created_at, id)`, `coupon_usage(coupon_id, created_at)`, and `expires_at` on session/cart/rate-limit tables.
   - Refactor `listAdminCustomers` (`src/features/customers/admin-service.ts`) to paginate in SQL (`LIMIT`/`OFFSET` or keyset) instead of loading all users/guests into JS.
   - Merge the 2 catalog queries in `getAdminDashboardData` (`src/features/admin/dashboard.ts`) and bound/cache dashboard stats (e.g., 60s `unstable_cache`).
   - Replace the correlated subquery in `getAuthoritativeCart` (`src/features/cart/service.ts:156`) with `innerJoin`, and avoid re-querying variants/images inside `createPendingOrder` (`src/features/orders/service.ts`).
   - Add `AbortSignal.timeout(10_000)` to Razorpay `fetch` calls (`src/lib/razorpay.ts`), `queueLimit: 10` to `buildPoolOptions` (`src/lib/db/config.ts`), and `ER_CON_COUNT_ERROR` / `ER_USER_LIMIT_REACHED` / `POOL_CLOSED` / `EAI_AGAIN` to `CONNECTION_ERROR_CODES` (`src/lib/db/index.ts`).

---

## 12. Graceful Degradation Strategy

| Failure Scenario | Current Behavior | Required Graceful Degradation & Integrity Rule |
|---|---|---|
| **Database Unavailable** | Storefront catalog returns typed `"unavailable"` state (`src/features/products/queries.ts`); APIs return `503`; `getCheckoutOrderOutcome` masks DB error as `null`. | Keep `"unavailable"` storefront banner; fix `getCheckoutOrderOutcome` (`src/features/payments/service.ts:455-477`) to surface `503` instead of `null`; **never** fall back to `dev-fixtures` in production; halt checkout/orders safely. |
| **DB Connections Exhausted** | Unbounded `queueLimit`; `ER_CON_COUNT_ERROR` returns `500`. | Set `queueLimit: 10` in `src/lib/db/config.ts`; add `ER_CON_COUNT_ERROR` & `ER_USER_LIMIT_REACHED` to `CONNECTION_ERROR_CODES` (`src/lib/db/index.ts`) so callers receive `503` fast. |
| **Cloudinary Unavailable** | Uploads throw `500`/`502`; deletions queue in `media_deletion_queue` (`media/service.ts`). | Storefront falls back to `ProductVisual` SVG placeholder when product has no image; deletion queue retries with exponential backoff; admin uploads fail with clear retryable error. |
| **Brevo at Quota / Down** | `/api/contact` returns `502 EMAIL_DELIVERY_FAILED`; UI shows fallback support details. | Never block order creation or payment capture if a future Phase 4 notification email fails; enqueue to `notifications` outbox and retry asynchronously. |
| **Vercel Function Timeout** | Razorpay `fetch` has no timeout (`src/lib/razorpay.ts`); could hang until Vercel limit. | Add `AbortSignal.timeout(10_000)` to Razorpay `fetch` calls; rely on idempotency keys (`orders.idempotencyKey`) and webhooks (`payment_events`) so interrupted payments reconcile safely without double-charging or silent false success. |
| **Razorpay Failure** | Returns `502` on order creation/verify; order remains `pending_payment`. | **Never** mark an order paid without verified signature + captured amount; expired `pending_payment` reservations release via cron. |
| **Cron Runs Twice** | `releaseExpiredReservations` and `processMediaDeletionQueue` use conditional SQL updates (`WHERE status = 'active'`, `affectedRows === 1`). | Already idempotent (`PASS`); add `GET` handler (or `GET` + `POST`) and `vercel.json` schedule. |

---

## 13. Recommended Resource Budgets & Warning Thresholds

| Provider | Metric | Monthly / Daily Budget | Warning Threshold (70%) | Critical Threshold (85%) | Action When Approaching Limit | Free-Tier Monitoring Method |
|---|---|---|---|---|---|---|
| **Vercel** | Function Invocations | 1,000,000 / mo | 700,000 / mo | 850,000 / mo | Increase ISR `revalidate` TTLs; block/rate-limit abusive bot user-agents | Vercel Dashboard -> Usage |
| **Vercel** | Fast Data Transfer | 100 GB / mo | 70 GB / mo | 85 GB / mo | Increase CDN `s-maxage`; audit large assets | Vercel Dashboard -> Usage |
| **Vercel** | Image Transformations | 5,000 / mo | 3,500 / mo | 4,250 / mo | Switch `next/image` to custom Cloudinary loader or `unoptimized` with pre-sized `f_auto,q_auto` URLs | Vercel Dashboard -> Usage |
| **TiDB Cloud** | Request Units (RUs) | 50,000,000 / mo | 35,000,000 / mo | 42,500,000 / mo | Increase ISR/API caching; disable non-essential admin polling/exports | TiDB Cloud Console -> Cluster Monitoring |
| **TiDB Cloud** | Storage | 5 GiB | 3.5 GiB | 4.25 GiB | Prune expired `rate_limits`, `sessions`, `carts`, `audit_logs` | TiDB Cloud Console -> Storage |
| **Cloudinary** | Credits (Pooled) | 25 credits / mo | 17.5 credits | 21 credits | Purge unused media assets; enforce client-side resize before upload | Cloudinary Console -> Dashboard |
| **Brevo** | Daily Emails | 300 / day | 210 / day | 255 / day | Prioritize order/payment receipts over marketing/contact alerts; queue non-urgent emails | Brevo Dashboard -> Statistics / SMTP Logs |

---

## 14. Prioritized Implementation Roadmap

| Priority | Action Item | Target Files / Areas | Expected Impact |
|---|---|---|---|
| **P0 (Immediate)** | **Resolve Vercel Hobby Commercial-Use Compliance:** Upgrade to Vercel Pro or deploy to Hostinger Node (`next start`) as planned in `docs/ARCHITECTURE.md`. | Hosting configuration | Eliminates account suspension risk |
| **P0 (Immediate)** | **Fix Cron Methods & Schedule:** Export `GET` (or `GET` + `POST`) on job routes and add `vercel.json` (or external/Hostinger cron) for `/api/jobs/release-reservations` (every 15m) & `/api/jobs/process-media-deletions` (hourly). | `src/app/api/jobs/*/route.ts`, `vercel.json` | Prevents stuck inventory reservations & orphaned Cloudinary deletes |
| **P1 (High)** | **Enable ISR, `React.cache()`, & On-Demand Revalidation:** Add `revalidate` to `/`, `/products/[slug]`, `/sitemap.xml`, `/contact`; wrap `queries.ts` in `React.cache()` + `unstable_cache`; trigger `revalidateTag` from admin mutations; add `Cache-Control` to `/api/products*`. | `src/app/(storefront)/page.tsx`, `products/[slug]/page.tsx`, `sitemap.ts`, `contact/page.tsx`, `src/features/products/queries.ts`, `src/app/api/products/**`, `src/app/api/admin/**` | Fixes stale home page; cuts storefront SSR invocations & TiDB RUs by **60–80%**; halves PDP DB queries |
| **P1 (High)** | **Harden DB Pool & Connection Error Classification:** Add `queueLimit: 10` to `buildPoolOptions`; add `ER_CON_COUNT_ERROR`, `ER_USER_LIMIT_REACHED`, `POOL_CLOSED`, `EAI_AGAIN` to `CONNECTION_ERROR_CODES`; add `AbortSignal.timeout(10_000)` to Razorpay `fetch`; surface `503` in `getCheckoutOrderOutcome`. | `src/lib/db/config.ts`, `src/lib/db/index.ts`, `src/lib/razorpay.ts`, `src/features/payments/service.ts` | Prevents `500` errors & hanging functions during DB/Razorpay spikes |
| **P2 (Medium)** | **Add Missing DB Indexes & Fix Unbounded Admin Queries:** Add composite indexes to `orders`, `products`, `inventory`, `coupons`, `coupon_usage`; paginate `listAdminCustomers` in SQL; merge `getAdminDashboardData` catalog queries; add `escapeLike()` to `coupons/admin-service.ts`. | `src/lib/db/schema/*`, `src/features/customers/admin-service.ts`, `src/features/admin/dashboard.ts`, `src/features/coupons/admin-service.ts` | Keeps admin & dashboard queries fast as data grows past 1,000+ orders |
| **P2 (Medium)** | **Eliminate Checkout/Cart Query Redundancy & N+1 Sync:** Replace correlated subquery in `getAuthoritativeCart` with `innerJoin`; reuse validated variant data in `createPendingOrder`; batch `syncBagWithServerCart` into one API call. | `src/features/cart/service.ts`, `src/features/cart/sync-cart.ts`, `src/features/orders/service.ts` | **30–40%** fewer DB queries per checkout/cart mutation; shorter lock duration |
| **P3 (Low)** | **Optimize Client & Media Overhead:** Add client-side image downscaling before Cloudinary upload; remove unused `public/client-given-Images/`; split `BagProvider` contexts & lazy-load `BagDrawer`; add expired-row cleanup for `rate_limits` & sessions. | `src/features/media/upload-client.ts`, `public/client-given-Images/`, `src/features/cart/bag-context.tsx`, `src/components/layout/bag-drawer.tsx` | Reduces Cloudinary storage/bandwidth & improves storefront hydration |
