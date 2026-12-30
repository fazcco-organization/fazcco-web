# FAZCCO — Website Refinement, Business Details & CMS Audit

**Stage 1: Read-Only Discovery Report**  
**Project:** `d:\FEDONIX\fazcco`  
**Stack:** Next.js 16 App Router · TypeScript (strict) · Tailwind CSS v4 · Drizzle ORM (MySQL / TiDB Cloud) · Cloudinary · Brevo · Razorpay

---

## Executive Summary

FAZCCO has a solid, production-grade e-commerce core (catalog, variants, inventory reservations, cart, Razorpay + COD checkout, order tracking, customer accounts, RBAC admin auth, CSRF protection, audit logging, and Cloudinary media library). However, **public-facing content management and store settings are currently non-existent in the admin panel**:

1. **Business Information:** Confirmed FAZCCO details (`https://www.fazcco.com`, `info@fazcco.com`, `+91 9645117229`, Puthanathani Thirunnavaya Road, Chandanakkav, 676301, Kerala, India, and the Google Maps URL) are not yet wired into a centralized, admin-editable store profile. Today, `src/config/site.ts` reads contact fields from `NEXT_PUBLIC_*` environment variables, `scripts/seed/data/system.seed.ts` seeds a `store_profile` row in `site_settings` with `null` contact fields, and **no admin UI or API exists to edit `site_settings`**.
2. **CMS & Editorial Content:** Homepage sections, editorial imagery (`src/lib/editorial-images.ts`), navigation/footer links (`src/config/site.ts`), `/about` copy, `/contact` copy, `/products/[slug]` supplemental info (FAQs/ingredients/how-to-use), and all 4 legal policy pages (`src/content/legal.ts`) are hardcoded in source code.
3. **Existing Reusable Infrastructure:** The database already has `site_settings`, `media_assets`, `media_deletion_queue`, and `audit_logs`; RBAC already defines `"content:write"` and `"settings:write"` permissions; and `adminSections` in `src/features/admin/sections.ts` already reserves `/admin/content` and `/admin/settings` (currently rendering "Coming in Phase 3.2+" placeholders).

This report provides a complete, read-only audit and a phased, low-risk architecture to make nearly all public-facing content and business details admin-manageable without introducing paid services or breaking existing commerce flows.

---

## A. Complete Public Route Inventory

All storefront routes live under `src/app/(storefront)/` and share `StorefrontLayout` (`src/app/(storefront)/layout.tsx`), `SiteHeader`, `SiteFooter`, `BagDrawer`, and `DevFixtureBanner`.

| Route | File | Rendering Mode | Purpose |
|---|---|---|---|
| `/` | `src/app/(storefront)/page.tsx` | Default Server Component (static/cached unless dynamic) | Editorial homepage: hero, story, care, range, ingredients, routine, recommended products (`Shelf`), philosophy |
| `/about` | `src/app/(storefront)/about/page.tsx` | Default Server Component | Brand story and editorial image |
| `/contact` | `src/app/(storefront)/contact/page.tsx` | `force-dynamic` | Direct contact details, WhatsApp/self-service links, Brevo-backed `ContactForm` |
| `/products` | `src/app/(storefront)/products/page.tsx` | Server Component (reads `searchParams`) | Full product catalog with category filter pills & pagination (`CatalogView`) |
| `/categories/[slug]` | `src/app/(storefront)/categories/[slug]/page.tsx` | Server Component | Category-filtered catalog view |
| `/products/[slug]` | `src/app/(storefront)/products/[slug]/page.tsx` | Server Component | Product detail, gallery (`ProductGallery`), variant/qty/buy-now (`PurchasePanel`), `Product` + `BreadcrumbList` JSON-LD |
| `/search` | `src/app/(storefront)/search/page.tsx` | Server Component (reads `searchParams`) | Search input + `CatalogView` results |
| `/cart` | `src/app/(storefront)/cart/page.tsx` | Server Component wrapping `CartView` (`"use client"`) | Shopping bag review, quantity steppers, order summary |
| `/checkout` | `src/app/(storefront)/checkout/page.tsx` | `force-dynamic` | Guest/customer checkout (`CheckoutForm`): contact, India state/district address, coupon, Razorpay + COD |
| `/checkout/success` | `src/app/(storefront)/checkout/success/page.tsx` | `force-dynamic` | Server-verified order confirmation (`getCheckoutOrderOutcome`) |
| `/checkout/failed` | `src/app/(storefront)/checkout/failed/page.tsx` | `force-dynamic` | Payment failure state & retry guidance |
| `/checkout/pending` | `src/app/(storefront)/checkout/pending/page.tsx` | `force-dynamic` | Payment confirmation pending state |
| `/track-order` | `src/app/(storefront)/track-order/page.tsx` | Default Server Component | Public order lookup (`TrackOrderForm` -> `POST /api/orders/track`) + `OrderTimeline` legend |
| `/login` | `src/app/(storefront)/login/page.tsx` | `force-dynamic` | Customer sign-in (`LoginForm`) |
| `/register` | `src/app/(storefront)/register/page.tsx` | `force-dynamic` | Customer registration (`RegisterForm`) |
| `/forgot-password` | `src/app/(storefront)/forgot-password/page.tsx` | Default Server Component | Honest notice that automated reset email is unconfigured + support/guest links |
| `/reset-password` | `src/app/(storefront)/reset-password/page.tsx` | `force-dynamic` | Token-based password reset (`ResetPasswordForm`) |
| `/account` | `src/app/(storefront)/account/page.tsx` | `force-dynamic` | Customer profile overview, recent orders, default address (or `SignInRequired`) |
| `/account/orders` | `src/app/(storefront)/account/orders/page.tsx` | `force-dynamic` | Customer order history list |
| `/account/orders/[id]` | `src/app/(storefront)/account/orders/[id]/page.tsx` | `force-dynamic` | Order detail, items, tracking, `OrderTimeline`, status history |
| `/account/addresses` | `src/app/(storefront)/account/addresses/page.tsx` | `force-dynamic` | Saved addresses CRUD (`AddressesManager`) |
| `/privacy-policy` | `src/app/(storefront)/privacy-policy/page.tsx` | Default Server Component | Privacy policy (`LegalPage` + `src/content/legal.ts`) |
| `/terms` | `src/app/(storefront)/terms/page.tsx` | Default Server Component | Terms & conditions (`LegalPage` + `src/content/legal.ts`) |
| `/shipping-policy` | `src/app/(storefront)/shipping-policy/page.tsx` | Default Server Component | Shipping policy (`LegalPage` + `src/content/legal.ts`) |
| `/returns-refunds` | `src/app/(storefront)/returns-refunds/page.tsx` | Default Server Component | Returns & refunds policy (`LegalPage` + `src/content/legal.ts`) |
| `/robots.txt` | `src/app/robots.ts` | Metadata route | Crawl rules + sitemap pointer |
| `/sitemap.xml` | `src/app/sitemap.ts` | `force-dynamic` | Dynamic XML sitemap for static routes, categories, and active products |

---

## B. Page-by-Page Content Management Matrix

| Page / Surface | Hardcoded in Source | Stored in DB | Editable in Admin Today | Cloudinary Media Used | Missing CMS Capability |
|---|---|---|---|---|---|
| **Global Header & Nav** (`SiteHeader`, `src/config/site.ts`) | `navLinks` (5 links), mobile extra links, search/account labels | None | No | `BrandLogo` (local `/images/...`) | Announcement bar, configurable header nav items, ordering & visibility |
| **Global Footer** (`SiteFooter`, `src/config/site.ts`) | Tagline, 3 link columns (`footerLinks`), copyright | None | No | `BrandLogo` | Editable tagline, link columns, social/WhatsApp links, business contact snippet |
| **Home (`/`)** | All 8 section headings, body copy, CTAs, 3 ingredient pills, 4 routine tiles, recommended intro, visibility & order | Featured products (`products.isFeatured`) | Only featured product selection | 9 campaign images in `EDITORIAL_IMAGES` (`fazcco/homepage/*`) + product images | Section-level text, CTA, image picker (from `media_assets`), visibility toggle, section ordering, featured-collection title |
| **About (`/about`)** | Eyebrow, H1, 2 paragraphs, CTA | None | No | `EDITORIAL_IMAGES.open` | Editable page title, body blocks/markdown, hero/side image picker, SEO meta |
| **Contact (`/contact`)** | Intro copy, card titles, self-service links, form labels | `site_settings` (`store_profile` exists in seed, unused on page) | No | `Butterfly` SVG | Admin-editable `store_profile` (email, phone, WhatsApp, address, Google Maps URL, hours) + editable page intro |
| **Catalog (`/products`, `/categories/[slug]`)** | Page eyebrow, H1 (`Skincare essentials`), empty/error copy | Categories & products (`categories`, `products`, `product_variants`, `product_images`) | Yes (Products & Categories CRUD) | Category & product `media_assets` | Editable catalog banner/intro copy and category-level hero/editorial blurb |
| **Product Detail (`/products/[slug]`)** | Breadcrumb, `"Price shown is confirmed again at checkout."`, shipping/returns footer note | Product name, step, description, variants, images, SEO | Yes (Product edit form) | Product `media_assets` gallery | Optional structured product tabs/FAQs/ingredients/how-to-use (currently only single `description` text field) and global PDP trust/shipping note |
| **Search (`/search`)** | Eyebrow, H1, placeholder, prompt copy | Product search results | Indirectly (product names/descriptions) | Product `media_assets` | Editable search placeholder / popular search chips |
| **Legal Pages (4 routes)** | All sections & paragraphs in `src/content/legal.ts` | None | No | None | Admin-editable legal/static pages (`pages` table or structured CMS blocks) with last-updated date & SEO |
| **Order Emails** (`order-email-templates.ts`) | Email copy, support footer (`"Reply to this email or visit our website."`) | Order & customer data | No | `/images/fazcco-butterfly.png` | Dynamic injection of store name, support email, phone, website URL, address from `store_profile` |
| **SEO & Structured Data** | `siteConfig.tagline`, `description`, route-level `metadata` strings | Product & Category `seo_title`, `seo_description` | Products & Categories only | `EDITORIAL_IMAGES["hero-campaign"]` OG image | Global default OG/Twitter metadata, `Organization` / `LocalBusiness` JSON-LD using `store_profile`, per-page SEO fields |

---

## C. Hardcoded Content Inventory

1. **`src/config/site.ts`**:
   - `siteConfig.name` (`"FAZCCO"`), `siteConfig.tagline` (`"The Art of Everyday Skincare"`), `siteConfig.description` (`"Discover FAZCCO skincare, from daily cleansing to your evening ritual."`).
   - `navLinks` (`About us`, `Catalog`, `Skincare`, `Ingredients`, `Recommended`).
   - `footerLinks` (`shop`, `company`, `policies` columns).
2. **`src/lib/editorial-images.ts`**:
   - `EDITORIAL_IMAGES` hardcodes 9 Cloudinary URLs (`hero-campaign`, `cream-jar-campaign`, `serum-campaign`, `moisturizer-campaign`, `skincare-collection`, `skincare-routine`, `ingredients-campaign`, `recommended-campaign`, `promotional-banner`) + `open` alias. Changing any homepage or `/about` image currently requires a code edit.
3. **`src/app/(storefront)/page.tsx`**:
   - Hero H1 (`"FAZCCO"`).
   - `#story` H2, 2 paragraphs, CTA (`"Discover the ritual"`).
   - Care band H2 (`"Pure care by nature"`), paragraph, 2 image search links.
   - Range band H2 (`"All-in-one skincare routine"`), 2 paragraphs, CTA (`"View catalog"`).
   - `#ingredients` H2 (`"The anatomy of everyday care"`), paragraph, 3 floating badges (`Hyaluronic acid`, `Vitamin C`, `Niacinamide`), CTA (`"Explore the sheet mask"`).
   - `#routine` H2 (`"Gentle care. Real balance."`), H3 (`"A step-by-step skincare ritual"`), 4 routine tiles (`Cleanse`, `Tone`, `Moisturize`, `Night care`), paragraph, CTA.
   - `#collection` `Shelf` title (`"Recommended products"`), intro (`"A few essentials to get you started."`), empty/error strings.
   - Bottom philosophy band H2 & subtitle.
4. **`src/app/(storefront)/about/page.tsx`**:
   - Eyebrow (`"About FAZCCO"`), H1 (`"Formulated with intention"`), 2 paragraphs, CTA (`"Shop the collection"`).
5. **`src/app/(storefront)/contact/page.tsx`**:
   - Eyebrow, H1 (`"We'd love to hear from you"`), intro paragraph, `"Direct contact"`, `"Quick self-service"`, `"Send a note"` / `"Write to us"`.
6. **`src/content/legal.ts`**:
   - All 4 policy documents (`privacy-policy`, `terms`, `shipping-policy`, `returns-refunds`) — explicitly marked as template legal copy awaiting store-specific details.
7. **`src/components/layout/site-footer.tsx`**:
   - Tagline (`"Everyday skincare by FAZCCO."`) and copyright line.
8. **`src/app/(storefront)/products/page.tsx`, `search/page.tsx`, `cart/page.tsx`, `track-order/page.tsx`**:
   - Page eyebrows, H1s, search placeholder, empty-state copy, and `ORDER_STAGES` descriptions in `src/features/orders/order-timeline.tsx`.

---

## D. Official Business Information Replacement Inventory

Confirmed official FAZCCO details to centralize:
- **Website:** `https://www.fazcco.com`
- **Email:** `info@fazcco.com`
- **Customer Care:** `+91 9645117229`
- **Business Address:** `Puthanathani Thirunnavaya Road, Chandanakkav, 676301, Kerala, India`
- **Google Maps:** `https://maps.app.goo.gl/y3npFe5oULpC1cbE8`

### Current Locations & Required Updates

| Area | Current State | File(s) | Recommended Change |
|---|---|---|---|
| **Central Store Profile (DB)** | `site_settings` (`key: "store_profile"`) seeded with `supportEmail: null`, `supportPhone: null`, `businessAddress: null`, `gstin: null`; no `websiteUrl` or `googleMapsUrl` | `scripts/seed/data/system.seed.ts`, `src/lib/db/schema/operations.ts` | Extend `store_profile` JSON schema with `websiteUrl`, `whatsapp`, `googleMapsUrl`, `supportHours`, `instagramUrl`, etc.; seed/update official values; expose admin editor under `/admin/settings` |
| **Runtime Config (`siteConfig`)** | Reads `NEXT_PUBLIC_CONTACT_EMAIL`, `NEXT_PUBLIC_CONTACT_PHONE`, `NEXT_PUBLIC_CONTACT_WHATSAPP`, `NEXT_PUBLIC_BUSINESS_ADDRESS` from env; `url` comes from `NEXT_PUBLIC_SITE_URL` | `src/config/site.ts` | Keep `NEXT_PUBLIC_SITE_URL` for origin/CSRF/canonical security, but read contact/business display fields from a cached `getStoreProfile()` DB helper with env/confirmed defaults as fallback |
| **Contact Page** | Displays `"Pending store email configuration"` / phone / address when `NEXT_PUBLIC_*` env vars are unset; no Google Maps link | `src/app/(storefront)/contact/page.tsx` | Read from `getStoreProfile()`; render `info@fazcco.com`, `+91 9645117229`, formatted address, WhatsApp link, and clickable `"View on Google Maps"` link (`https://maps.app.goo.gl/y3npFe5oULpC1cbE8`) |
| **Header & Footer** | Footer has no contact info or map/social links | `src/components/layout/site-footer.tsx` | Optionally display compact support email, phone, and address/map link from `getStoreProfile()` in footer |
| **About Page** | No location or contact link | `src/app/(storefront)/about/page.tsx` | Keep editorial focus; optionally link to `/contact` or show Kerala origin |
| **Legal Pages** | Template copy in `src/content/legal.ts` lacks company email, phone, address, and jurisdiction | `src/content/legal.ts`, `src/features/pages/legal-page.tsx` | Move to CMS `pages` and/or interpolate `store_profile` placeholders (`{{supportEmail}}`, `{{businessAddress}}`, `{{supportPhone}}`, `{{websiteUrl}}`) |
| **Order Emails** | `order-email-templates.ts` has generic `"Need help with your order? Reply to this email or visit our website."` | `src/features/notifications/order-email-templates.ts`, `order-emails.ts` | Pass `storeProfile` into email templates to include `info@fazcco.com`, `+91 9645117229`, address, and `https://www.fazcco.com` |
| **SEO & Structured Data** | `src/app/layout.tsx` has `openGraph` without `twitter` card; `products/[slug]/page.tsx` has `Product` + `BreadcrumbList` JSON-LD; no `Organization`/`LocalBusiness` JSON-LD | `src/app/layout.tsx`, `src/app/(storefront)/layout.tsx`, `src/app/sitemap.ts` | Add `Organization` / `HealthAndBeautyBusiness` JSON-LD in storefront layout using `store_profile` (url, email, telephone, PostalAddress, hasMap); ensure `NEXT_PUBLIC_SITE_URL=https://www.fazcco.com` in production |
| **Checkout & Customer Support** | `checkout-form.tsx` passes `name: "FAZCCO"` to Razorpay; result pages link to `/track-order` and `/contact` | `src/features/checkout/checkout-form.tsx`, `src/app/(storefront)/checkout/{failed,pending}/page.tsx` | Surface dynamic support email/phone on `/checkout/failed` and `/checkout/pending` for immediate help |
| **Admin Settings** | `/admin/settings` renders `"Coming in Phase 3.2+"` placeholder | `src/app/admin/(protected)/[section]/page.tsx`, `src/features/admin/sections.ts` | Build dedicated `/admin/settings` page & `/api/admin/settings` API |

**Recommended Single Source of Truth:**  
Use `site_settings` (`key = "store_profile"`) in TiDB Cloud as the **authoritative, admin-manageable source of truth** for all business identity and contact details, served via a cached server helper `getStoreProfile()` (using `unstable_cache` with tag `"store-profile"`, invalidated via `revalidateTag("store-profile")` on admin save), with `NEXT_PUBLIC_SITE_URL` remaining the canonical origin env var for security/CSRF/sitemap.

---

## E. Existing Admin Capabilities & Missing Capabilities

### Existing Admin Capabilities (Already Built)
- **Auth & RBAC:** Separate `admin_users` / `admin_sessions` (`src/lib/auth/admin-auth.ts`), 17 granular permissions (`src/lib/auth/permissions.ts`), `super_admin` / `store_manager` / `order_fulfillment` roles, `assertSameOrigin` CSRF checks, rate limiting, and `audit_logs` (`src/features/admin/audit.ts`).
- **Dashboard (`/admin`):** `getAdminDashboardData()` & `AdminDashboardView`.
- **Orders (`/admin/orders`, `/admin/orders/[orderNumber]`):** Search, filter, status transitions, tracking updates, payment reconciliation, late-paid recovery, refunds.
- **Products (`/admin/products`, `new`, `[publicId]`):** Full CRUD, variants, SKUs, paise pricing, categories, featured flag, Cloudinary image gallery, `seo_title` / `seo_description`.
- **Categories (`/admin/categories`):** Full CRUD, drag/button reordering, `image_asset_id`, `is_active`, SEO fields.
- **Inventory (`/admin/inventory`):** Stock levels, low-stock thresholds, adjustments, movement history.
- **Shipping (`/admin/shipping`):** Indian state-wise shipping rules, free-over thresholds, active toggle.
- **Coupons (`/admin/coupons`):** Percentage/fixed discounts, min order, usage limits, expiry.
- **Media Library (`/admin/media` + `MediaPickerModal`):** Signed direct browser-to-Cloudinary upload (`fazcco/media`, 5 MB max, `jpg/jpeg/png/webp/avif`), `alt_text` editing, safe deletion with reference checks and `media_deletion_queue` retry.
- **Customers (`/admin/customers`, `/admin/customers/[id]`):** Customer lookup, order history, enable/disable account.

### Missing Admin Capabilities (Currently `[section]/page.tsx` Placeholders)
1. **Content Management (`/admin/content`):** No UI or API for homepage sections, editorial images, announcement bar, navigation/footer links, static pages (`/about`, `/contact`), or legal policy pages.
2. **Store Settings (`/admin/settings`):** No UI or API for `site_settings` (`store_profile`, `tax_config`, notification/integration status).
3. **Administrators (`/admin/administrators`):** No UI to manage `admin_users` / roles / active sessions (outside this CMS scope, though noted as a placeholder).
4. **Reports (`/admin/reports`):** Placeholder only (outside CMS scope).

---

## F. Recommended CMS Architecture

Reuse existing TiDB Cloud + Drizzle ORM + Cloudinary + `MediaPickerModal` + `site_settings` + `audit_logs`—**no external CMS or paid dependencies**:

1. **Structured Configuration in `site_settings` (Global & Navigation/Footer/Home Layout):**
   - `store_profile`: Business name, tagline, website URL, support email, customer care phone, WhatsApp, full address, Google Maps URL, support hours, social links, GSTIN.
   - `site_navigation`: Announcement bar (enabled, text, link, badge), header nav links (`label`, `href`, `isVisible`, `sortOrder`), footer tagline, footer link columns, copyright text.
   - `home_sections`: Ordered array of homepage section configs (`hero`, `story`, `care`, `range`, `ingredients`, `routine`, `recommended`, `philosophy`), each with `id`, `isVisible`, `sortOrder`, `eyebrow`, `heading`, `body` (paragraphs), `ctaLabel`, `ctaHref`, `imageAssetId` (FK-less reference to `media_assets.public_id` + resolved `secure_url`), and section-specific items (e.g., ingredient badges, 4 routine cards).
2. **Dedicated `cms_pages` Table (Static, Legal & Informational Pages):**
   - Stores `/about`, `/contact` (page-level copy), `/privacy-policy`, `/terms`, `/shipping-policy`, `/returns-refunds`, and future informational/skincare/FAQ pages (e.g. `/skincare-guide`, `/ingredients`, `/faq`).
   - Structured JSON sections (`title`, `eyebrow`, `intro`, `sections: [{ heading, body }]`, `heroAssetId`, `seoTitle`, `seoDescription`, `isPublished`, `updatedAt`) rather than raw arbitrary HTML, eliminating XSS risk while giving the client clean, structured editing.
3. **Optional Product Supplemental Content (`products` or `product_content_blocks`):**
   - Add optional structured fields or JSON column (`ingredients_summary`, `how_to_use`, `faqs_json`) on `products` (or in a `cms_blocks` table) so `/products/[slug]` can display rich skincare tabs/accordions without hardcoding.
4. **Media Lifecycle Integration:**
   - Reuse `MediaPickerModal` (`src/features/media/components/media-picker-modal.tsx`) for all CMS image slots (homepage sections, `/about`, announcement/SEO OG image).
   - Update `requestMediaAssetDeletion()` in `src/features/media/service.ts` to also check whether a `media_assets` record is referenced by `cms_pages` or `home_sections` before allowing deletion, preventing broken storefront images.
5. **Caching & Revalidation:**
   - Wrap DB reads (`getStoreProfile`, `getSiteNavigation`, `getHomeSections`, `getCmsPageBySlug`) in Next.js `unstable_cache` with granular cache tags (`cms:store-profile`, `cms:navigation`, `cms:home`, `cms:page:<slug>`).
   - Admin `PUT`/`PATCH` APIs call `revalidateTag(...)` and `revalidatePath(...)` immediately after committing to DB, giving instant storefront updates with near-zero DB overhead.
   - Safe fallback: if a `site_settings` key or `cms_pages` row is missing (e.g. before seeding), fall back cleanly to the existing confirmed defaults so the storefront never crashes.

---

## G. Proposed Admin Interface & Content Editing Workflow

### 1. `/admin/settings` (Permission: `settings:write`)
- **Store Profile Tab:** Form for Brand Name, Tagline, Website URL, Support Email, Customer Care Phone, WhatsApp Number, Street/City/PIN/State/Country Address, Google Maps URL, Support Hours, Social Links, GSTIN. Includes live preview of how it appears on Contact/Footer.
- **Tax & Checkout Tab:** View/edit `tax_config` (`mode`: inclusive/exclusive, `rateBps`), preserving existing `src/features/cart/service.ts` contract.
- **Integrations Status Tab (Read-Only):** Shows configured/unconfigured status of Brevo, Razorpay, Cloudinary, and `NEXT_PUBLIC_SITE_URL` (no secrets exposed).

### 2. `/admin/content` (Permission: `content:write`)
Organized with clean tabs matching `AdminShell` design tokens (`paper`, `olive`, `ink`, `Playfair` + `Manrope`):
- **Tab 1 — Homepage Builder:**
  - List of homepage sections in `sortOrder` with Up/Down reorder buttons and **Visible / Hidden** toggle.
  - Clicking a section opens an inline/drawer editor: Eyebrow, Heading, Body copy, CTA label/link, **Image Picker** (opens existing `MediaPickerModal`), and section-specific sub-items (e.g., 3 Ingredient Pills, 4 Routine Tiles, Recommended Shelf heading & max count).
  - `"Preview Homepage"` link (`target="_blank"`).
- **Tab 2 — Header, Announcement & Footer:**
  - Toggleable **Announcement Bar** (text + optional link).
  - **Header Navigation** list (add/remove/reorder/toggle visibility of nav links).
  - **Footer** tagline, copyright notice, and link columns.
- **Tab 3 — Pages & Legal:**
  - Lists seeded pages: `About FAZCCO`, `Contact Us`, `Privacy Policy`, `Terms & Conditions`, `Shipping Policy`, `Returns & Refunds` (plus ability to add new informational/FAQ pages).
  - Editor supports Eyebrow, Title, Intro, Hero Image (`MediaPickerModal`), Repeatable Content Sections (`heading` + `body` textarea), SEO Title, SEO Description, and Published toggle.

---

## H. UX Improvements for Every Non-Homepage Page

| Route | Current UX / UI Observation | Recommended Improvement |
|---|---|---|
| **`/about`** | Single short split section; no link to contact or store location | Add optional philosophy/values strip, link to `/contact` with official Kerala address & map link, and CMS-driven imagery |
| **`/contact`** | Shows `"Pending store ... configuration"` placeholders; no Google Maps link | Populate official `info@fazcco.com`, `+91 9645117229`, Puthanathani address, and `"Open in Google Maps"` button; add support hours |
| **`/products`** | Clean 2/4-col grid; no sort selector (price low-high, newest) | Add lightweight sort dropdown (`Featured`, `Price: Low to High`, `Price: High to Low`, `Newest`) via URL query param |
| **`/categories/[slug]`** | Clicking category pills or pagination navigates to `/products` (`basePath="/products"`) instead of staying in category context | Keep pagination on `/categories/[slug]` when browsing within a category, while "All skincare" links to `/products` |
| **`/products/[slug]`** | Only `description` text; no structured skincare details; `"Price shown is confirmed again at checkout."` is plain | Add collapsible/tabbed **Key Ingredients**, **How to Use**, and **FAQs** (when populated in admin), plus clear delivery/return summary from `store_profile` / policies |
| **`/search`** | Header search icon navigates away to `/search` | Add optional quick-search bar or instant focus on `/search` + popular/suggested search pills (CMS-editable) |
| **`/cart`** | Good 2-col layout; no free-shipping progress hint or estimated delivery note | Add subtle policy note linking to `/shipping-policy` and clear empty-state category shortcuts |
| **`/checkout`** | Solid 4-step fieldset + Razorpay/COD; long form on mobile | Add collapsible mobile Order Summary at top of `/checkout` so mobile shoppers don't have to scroll past all 4 fieldsets to verify total |
| **`/checkout/{success,failed,pending}`** | Clean server-verified states | Display `store_profile` support email & phone on `/failed` and `/pending` for immediate assistance |
| **`/track-order`** | `OrderTimeline` on right column is static and doesn't reflect the looked-up order's current stage | Highlight the active/completed stages on `OrderTimeline` once `TrackOrderForm` returns the order's `status` |
| **`/account/**`** | Clean `AccountShell` tabs and `SignInRequired` fallback | Add `"Reorder"` or direct link to product page from `/account/orders/[id]` line items |
| **`/login`, `/register`, `/forgot-password`, `/reset-password`** | Honest, accessible forms | On `/forgot-password`, surface `info@fazcco.com` and `+91 9645117229` directly alongside the `/contact` link |
| **Legal Pages (4 routes)** | Template copy with dev banner when fixtures enabled | Replace template copy with real FAZCCO-specific policies, add `"Last updated"` date, and table-of-contents jump links on mobile |

---

## I. Visual Refinement Recommendations

1. **Preserve Brand Identity Strictly:** Keep the official FAZCCO butterfly SVG (`BrandLogo` / `Butterfly`), **Cinzel** (`--font-brand`) wordmark, **Playfair Display** (`--font-display`), **Bodoni Moda** (`--font-editorial`), **Manrope** (`--font-sans`), and warm palette (`paper #f8f4eb`, `ink #29271d`, `olive #3f4330`, `gold #a36c17`, `linen #f0e9db`, `mist #deded4`).
2. **Typography Consistency:** `docs/DESIGN_SYSTEM.md` still references DM Sans from the original Figma export, whereas `src/app/layout.tsx` and `src/app/globals.css` use **Manrope** (`--font-manrope`). Update `docs/DESIGN_SYSTEM.md` to reflect Manrope and Cinzel accurately.
3. **Announcement Bar Styling:** If enabled in CMS, render a slim, dismissible or static `bg-olive text-paper text-xs tracking-wide` strip above `SiteHeader` on inner pages (and gracefully integrated above/inside the hero on `/`) without breaking the home header's `absolute` glassmorphic placement.
4. **Product Detail & Legal Readability:** Use subtle `border-ink/15` accordion dividers on `/products/[slug]` and legal pages to keep vertical rhythm airy and editorial.
5. **Accessibility:** Ensure all CMS-managed images require `alt` text (falling back to `media_assets.alt_text`), and ensure any CMS-added announcement/CTA links maintain `min-h-11` (44px) touch targets and `focus-visible` outlines.

---

## J. Database Changes & Migration Requirements

### Reusable Existing Tables (No Changes Needed)
- `site_settings` (`src/lib/db/schema/operations.ts`): Already supports arbitrary JSON keys (`store_profile`, `tax_config`) with `updated_by_admin_id` FK and `updated_at`. Ideal for `store_profile`, `site_navigation`, and `home_sections`.
- `media_assets` & `media_deletion_queue` (`src/lib/db/schema/media.ts`): Ready to store/reference all CMS editorial images.
- `audit_logs` (`src/lib/db/schema/operations.ts`): Ready to log all CMS & settings mutations.

### Minimal Required Schema Additions (Forward-Only Drizzle Migration)
1. **New table `cms_pages`** (e.g. in `src/lib/db/schema/content.ts`, exported from `index.ts`):
   - `id`: `pk()`
   - `public_id`: `publicId()`
   - `slug`: `varchar(120)` unique (`about`, `contact`, `privacy-policy`, `terms`, `shipping-policy`, `returns-refunds`, etc.)
   - `kind`: `enum("editorial", "legal", "guide")`
   - `eyebrow`: `varchar(120)` nullable
   - `title`: `varchar(180)` notNull
   - `intro`: `text` nullable
   - `sections_json`: `text` notNull (JSON array of `{ id, heading, body }`)
   - `hero_asset_id`: `fkId("hero_asset_id")` nullable (FK -> `media_assets.id`, `onDelete: "set null"`)
   - `seo_title`: `varchar(160)` nullable
   - `seo_description`: `varchar(320)` nullable
   - `is_published`: `boolean` default `true`
   - `is_system`: `boolean` default `false` (protects core routes like `privacy-policy` from accidental deletion)
   - `updated_by_admin_id`: `fkId("updated_by_admin_id")` nullable (FK -> `admin_users.id`, `onDelete: "set null"`)
   - `created_at`, `updated_at`
2. **Optional product enhancement (`products` table):**
   - `ingredients_text`: `text` nullable
   - `how_to_use`: `text` nullable
   - `faqs_json`: `text` nullable (JSON array of `{ question, answer }`)

*(Generated via `pnpm db:generate` -> forward-only SQL in `drizzle/`, applied via `pnpm db:migrate`, plus idempotent seed updates in `scripts/seed/`.)*

---

## K. Security, Permissions & Audit Considerations

1. **RBAC Enforcement:**
   - `/admin/settings` UI and `/api/admin/settings/**` endpoints must require `settings:write` (`super_admin` only by default in `DEFAULT_ROLE_PERMISSIONS`).
   - `/admin/content` UI and `/api/admin/content/**` endpoints must require `content:write` (`super_admin` and `store_manager`).
2. **CSRF & Rate Limiting:** All mutating admin routes must call `assertSameOrigin(req)` and `requireAdminPermission(...)`, matching existing `/api/admin/**` conventions.
3. **XSS Prevention:** Storefront CMS content must be stored as structured plain text / validated JSON sections (or safe markdown subset rendered as React elements)—**never** `dangerouslySetInnerHTML` with unsanitized admin input. Validate all CTA URLs to allow only relative paths (`/products`, `/#routine`) or `https://` URLs (blocking `javascript:`/`data:` schemes).
4. **Audit Logging:** Every update to `site_settings`, `cms_pages`, `home_sections`, or `site_navigation` must call `recordAdminAuditLog` / `recordAdminAuditLogInTx` with `entityType`, `entityId`, and changed keys/summary.
5. **Media Deletion Safety:** Extend `requestMediaAssetDeletion()` in `src/features/media/service.ts` to block deletion of any `media_assets` row referenced by `cms_pages.hero_asset_id` or `home_sections` JSON, avoiding broken images on the live storefront.

---

## L. Implementation Roadmap (Small, Testable Phases)

- **Phase 1 — Official Business Info & Store Settings API/UI:**
  - Extend `store_profile` schema + seed official FAZCCO details (`https://www.fazcco.com`, `info@fazcco.com`, `+91 9645117229`, Kerala address, Google Maps link).
  - Build `getStoreProfile()` cached reader (`unstable_cache` + `revalidateTag`).
  - Build `/api/admin/settings` (`GET`/`PATCH`, `settings:write`) and `/admin/settings` UI.
  - Wire `ContactPage`, `SiteFooter`, `order-email-templates.ts`, `/checkout/{failed,pending}`, `/forgot-password`, and `Organization` JSON-LD to `getStoreProfile()`.
- **Phase 2 — `cms_pages` Schema, Migration & Legal/Static Pages:**
  - Add `cms_pages` table + Drizzle migration + idempotent seed for `/about`, `/contact` intro, and the 4 legal pages.
  - Build `/api/admin/content/pages` CRUD + `revalidateTag`/`revalidatePath`.
  - Update `/about`, `/privacy-policy`, `/terms`, `/shipping-policy`, `/returns-refunds` to read from `cms_pages` with safe fallback.
- **Phase 3 — Homepage Sections & Navigation/Footer CMS:**
  - Define Zod schemas for `home_sections` and `site_navigation` in `site_settings`, seeded with current homepage copy and `EDITORIAL_IMAGES` defaults.
  - Build `/admin/content` tabs (Homepage Builder, Navigation & Footer, Pages & Legal) integrating `MediaPickerModal`.
  - Update `src/app/(storefront)/page.tsx`, `SiteHeader`, and `SiteFooter` to render CMS data with visibility/ordering support.
- **Phase 4 — Media Reference Protection & Product Supplemental Content:**
  - Guard `requestMediaAssetDeletion()` against CMS image references.
  - Add optional `ingredients_text`, `how_to_use`, `faqs_json` to `products` + `AdminProductForm` + `/products/[slug]` UI.
- **Phase 5 — Non-Homepage UX Polish & Verification:**
  - Catalog sorting (`/products`), `/categories/[slug]` pagination fix, `/checkout` mobile summary, `/track-order` live `OrderTimeline` highlighting.
  - Full `pnpm typecheck`, `pnpm lint`, `pnpm test`, `pnpm build`, and browser verification across mobile/desktop viewports.

---

## M. Priority Classification

| Priority | Items |
|---|---|
| **Critical** | Centralize official FAZCCO business details (`store_profile`), update Contact page, Order Emails, `Organization` JSON-LD, and build `/admin/settings` |
| **High** | `cms_pages` migration + admin editor for Legal pages, `/about`, and `/contact` copy; Homepage sections & `MediaPickerModal` CMS in `/admin/content`; `revalidateTag` caching; media deletion reference guard |
| **Medium** | Navigation & Footer CMS (`site_navigation`, announcement bar); Product supplemental fields (ingredients, how-to-use, FAQs); UX fixes on `/track-order`, `/checkout` mobile summary, `/products` sort, `/categories/[slug]` pagination |
| **Optional** | Additional informational/guide pages (e.g., `/faq`, `/ingredients` dedicated page); popular search chips on `/search`; `docs/DESIGN_SYSTEM.md` font-name alignment |

---

## N. Potential Risks & Regression Areas

1. **Homepage LCP & Visual Layout Regression:** Replacing static `EDITORIAL_IMAGES` with DB-fetched URLs must preserve `priority` on the hero image, exact aspect ratios (`aspect-[8/5]`, etc.), and fallback behavior if an admin clears an image or DB is temporarily unreachable.
2. **Cache Staleness:** Forgetting `revalidateTag` / `revalidatePath` in admin `PATCH`/`PUT` handlers would leave the storefront showing old prices/copy/contact info. Every CMS write endpoint must invalidate its corresponding cache tags.
3. **Orphaned Cloudinary Assets:** If an admin swaps a homepage banner in `home_sections`, the old `media_assets` record remains safely in the Media Library; conversely, deleting a `media_assets` item used on `/` or `/about` would break images unless `requestMediaAssetDeletion()` checks CMS references.
4. **Checkout & Order Email Isolation:** Changes to `site_settings` (`store_profile`) or `order-email-templates.ts` must never alter `tax_config` calculation defaults (`{ mode: "inclusive", rateBps: 0 }`) or break Razorpay/COD order creation.
5. **Production Build Without DB:** `src/app/(storefront)/page.tsx` and legal pages may be pre-rendered during `next build` when DB is unavailable or `isDatabaseConfigured()` is false; all CMS readers must gracefully fall back to confirmed default data when DB is unconfigured.
