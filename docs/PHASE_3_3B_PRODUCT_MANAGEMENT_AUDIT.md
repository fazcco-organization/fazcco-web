# FAZCCO — Phase 3.3B.0: Product Management Discovery & Read-Only Audit

**Mode:** Strictly Read-Only  
**Target:** `D:\FEDONIX\fazcco` & TiDB Cloud (`fazcco-web-db`)  
**Status:** Complete — awaiting owner review and approval before implementing Phase 3.3B.

---

## 1. Existing Architecture Findings

- **Drizzle Schemas:**
  - `src/lib/db/schema/catalog.ts`: Defines `categories`, `products`, `productCategories`, `productVariants`, and `productImages`.
  - `src/lib/db/schema/inventory.ts`: Defines `inventory` (`onHand`, `reserved`, `lowStockThreshold`) and `inventoryMovements` (`delta`, `reason`, `referenceType`, `referenceId`, `actorAdminId`).
  - `src/lib/db/schema/media.ts`: Defines `mediaAssets` and `mediaDeletionQueue`.
- **Storefront Product Layer:**
  - `src/features/products/types.ts`: Defines `Product`, `ProductVariant`, `ProductImage`, `PackStyle`, `defaultVariant()`, and `effectivePrice()`. Note: *"a product always has at least one (default) variant."*
  - `src/features/products/repository.ts`: Storefront read queries (`listActiveProductsRepo`, `getActiveProductBySlugRepo`, `getFeaturedProductsRepo`, `getAuthoritativeVariantsByPublicIds`). Filters strictly on `products.status = "active"` and `productVariants.isActive = true`.
  - `src/features/products/queries.ts`: Single storefront entry point (`USE_DEV_FIXTURES` gated to non-production when DB is unconfigured).
  - `src/app/api/products/route.ts` & `[slug]/route.ts`: Public read-only endpoints.
  - `src/app/(storefront)/products/[slug]/page.tsx`: Renders `ProductGallery` (falls back to SVG `PackStyle` + `tint` when `images` is empty), `PurchasePanel`, `description`, and JSON-LD `Product` schema (using `effectivePrice(variant)` in `INR`).
- **Category Management (Phase 3.3A Reference Pattern):**
  - `src/features/categories/service.ts`, `categories-manager.tsx`, `src/app/admin/(protected)/categories/page.tsx`, and `src/app/api/admin/categories/**` establish the exact FAZCCO admin pattern: server-only service, Zod validation, `assertSameOrigin` CSRF, `requireAdminPermission`, `audit_logs`, and responsive table + mobile cards.
- **Cloudinary / Media Architecture:**
  - `next.config.ts` whitelists `res.cloudinary.com` for `next/image`.
  - `.env.example` reserves `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` for Phase 4.
  - **No Cloudinary SDK or upload/delete service exists yet** in `src/`.

---

## 2. Database Schema Findings (Live TiDB Inspection)

Inspected via read-only `SHOW CREATE TABLE` on `fazcco-web-db`:

- **`products`:**
  - Columns: `id` (PK), `public_id` (char 26, unique), `slug` (varchar 160, unique `uq_products_slug`), `name` (varchar 180), `step_label` (varchar 64, default `'Skincare'`), `description` (text, not null), `status` (`enum('draft','active','archived')`, default `'draft'`), `is_featured` (tinyint(1), default `0`), `pack_style` (varchar 32, default `'jar'`), `tint` (varchar 16, default `'#e5d6bb'`), `seo_title` (varchar 160, nullable), `seo_description` (varchar 320, nullable), `created_at`, `updated_at`.
  - Indexes: `idx_products_status_featured (status, is_featured)`, `idx_products_name (name)`.
  - **Important:** `products` has **no** `short_description`, `sku`, or `price` columns (`step_label` holds the routine step tag; SKU and price live on `product_variants`).
- **`product_variants`:**
  - Columns: `id` (PK), `public_id` (char 26, unique), `product_id` (FK -> `products.id` `ON DELETE CASCADE`), `sku` (varchar 80, unique `uq_product_variants_sku`), `label` (varchar 80), `price_paise` (int unsigned), `sale_price_paise` (int unsigned, nullable), `sort_order` (int, default `0`), `is_active` (tinyint(1), default `1`), `created_at`, `updated_at`.
  - **Important:** Variants use a single flexible `label` (`"100 ml"`, `"50 g"`, `"Pack of 2"`, etc.) rather than separate `size`, `weight`, `pack_quantity`, and `colour` columns.
- **`product_categories`:**
  - Composite PK `(product_id, category_id)`, `is_primary` (tinyint(1), default `0`), FKs to `products.id` and `categories.id` (`ON DELETE CASCADE`).
- **`product_images`:**
  - `id`, `product_id` (FK -> `products.id` `ON DELETE CASCADE`), `asset_id` (FK -> `media_assets.id` `ON DELETE RESTRICT`), `sort_order` (int), `alt_text` (varchar 255, nullable). Unique `(product_id, asset_id)`.
- **`inventory`:**
  - `id`, `variant_id` (unique FK -> `product_variants.id` `ON DELETE CASCADE`), `on_hand` (int unsigned, default `0`), `reserved` (int unsigned, default `0`), `low_stock_threshold` (int unsigned, default `5`), `updated_at`.
- **`media_assets`:**
  - `id`, `public_id` (unique), `provider` (default `'cloudinary'`), `provider_public_id`, `secure_url`, `resource_type`, `format`, `width`, `height`, `bytes`, `alt_text`.

---

## 3. Current Live Database Counts

| Table | Record Count | Notes |
|---|---|---|
| `products` | `0` | Empty |
| `product_variants` | `0` | Empty |
| `product_categories` | `0` | Empty |
| `product_images` | `0` | Empty |
| `categories` | `2` | `Daily essentials` (`daily-essentials`, order `1`, active), `Treatments` (`treatments`, order `2`, active) |
| `inventory` | `0` | Empty |
| `inventory_movements` | `0` | Empty |
| `inventory_reservations` | `0` | Empty |
| `media_assets` | `0` | Empty |
| `media_deletion_queue` | `0` | Empty |

---

## 4. Existing Reusable Components and Services

- **UI Primitives:** `TextField`, `SelectField`, `TextAreaField`, `CheckboxField` (`src/components/ui/fields.tsx`), `Button` / `LinkButton` (`button.tsx`), `Badge` (`badge.tsx`), `Modal` / `ConfirmDialog` (`modal.tsx`), `Breadcrumbs` / `StatePanel` (`states.tsx`), `Pagination` (`pagination.tsx`), `SkeletonBlock` (`skeleton.tsx`).
- **Admin Infrastructure:** `AdminShell` (`admin-shell.tsx`), `recordAdminAuditLog` (`audit.ts`), `requireAdmin` / `requireAdminPermission` (`admin-auth.ts`), `assertSameOrigin` (`csrf.ts`), `handleApiError` / `parseJsonBody` (`http.ts`), `formatMoney` (`money.ts`), `slugifyCategory` (`schemas.ts` — can be generalized to `slugify`).
- **Domain Helpers:** `canAccessPermissions`, `listMediaPickerOptions` (`src/features/categories/service.ts`).

---

## 5. Gaps and Risks

1. **No `short_description` column:** `products` only has `step_label` (64 chars) and `description` (`text`).
2. **Every product needs at least 1 active variant:** `defaultVariant()` in `src/features/products/types.ts:40-44` throws if `variants.length === 0`, and `orders`/`carts`/`inventory` reference `variant_id`. Admin creation must enforce at least one variant (auto-creating a default variant if the user enters single-product SKU/price/label).
3. **Price & Tax:** Prices are stored in integer paise (`price_paise`, `sale_price_paise`). `getTaxConfig()` in `src/features/cart/service.ts` defaults to `{ mode: "inclusive", rateBps: 0 }` when no `tax_config` row exists in `site_settings`. Admin UI should clearly label prices as **INR (₹)** and not invent GST breakdown fields.
4. **Sale Price Validation:** Must validate `salePricePaise < pricePaise` when provided (and `> 0`).
5. **Cloudinary Not Active Until Phase 4:** `media_assets` currently has 0 rows and no upload endpoint exists. Phase 3.3B should wire `product_images` to existing `media_assets` (pick/order/alt-text/remove) and leave a clean Phase 4 upload hook, while `ProductGallery` continues to fall back to `packStyle` + `tint` cleanly.
6. **Deletion vs. Archival:** `order_items.product_id` and `variant_id` use `ON DELETE SET NULL` (preserving snapshots), while `inventory_reservations.variant_id` and `inventory_movements.variant_id` use **`ON DELETE RESTRICT`**. Therefore, products with orders, reservations, or stock movements **cannot** be hard-deleted and must use **`status = "archived"`**.
7. **Inventory Synchronization:** Creating a variant must also insert its `inventory` row (`onHand`, `reserved = 0`, `lowStockThreshold`), and any initial/adjusted stock change should record an `inventory_movements` row with `actorAdminId`.

---

## 6. Recommended Implementation Architecture

- **Service (`src/features/products/admin-service.ts`):**
  - `listAdminProducts({ q, status, categoryId, page, pageSize })` — paginated with primary category, variant count, min/max effective price, total available stock, and primary image.
  - `getAdminProductDetail(publicId)` — full product + assigned categories + variants (with inventory `onHand`, `reserved`, `lowStockThreshold`) + ordered `product_images`.
  - `createAdminProduct(input, actor)` — single `withTransaction`: insert `products`, insert `product_categories`, insert `product_variants` + `inventory` (+ initial `inventory_movements` if `onHand > 0`), insert `product_images`, and log `product.create` in `audit_logs`.
  - `updateAdminProduct(publicId, input, actor)` — transactional update preserving omitted fields, syncing categories/variants/images safely (refusing to delete a variant that has `inventory_reservations` or `inventory_movements`; deactivate `isActive = false` instead), and logging `product.update` / `product.status_change`.
  - `archiveAdminProduct(publicId, actor)` / safe delete (only if no variants have orders/reservations/movements; otherwise require `archived`).
- **API Routes:**
  - `GET /api/admin/products` (`products:read`), `POST /api/admin/products` (`products:write` + `assertSameOrigin`).
  - `GET /api/admin/products/[publicId]` (`products:read`), `PATCH /api/admin/products/[publicId]` (`products:write` + `assertSameOrigin`), `DELETE /api/admin/products/[publicId]` (`products:write` + `assertSameOrigin`).
  - `PATCH /api/admin/products/[publicId]/status` or handled via `PATCH`.

---

## 7. Proposed UI Workflow (Mobile-First)

- **`/admin/products` (Listing):** Search (name, slug, SKU), filters (`Status`: All/Draft/Active/Archived, `Category`), `New product` button, responsive table (`md+`) + cards (`< md`), showing thumbnail/pack-style swatch, name, slug, primary category, price range (INR), total available stock, status badge, featured badge, and quick `Edit` / `Archive` actions.
- **`/admin/products/new` & `/admin/products/[publicId]` (Dedicated Form Page — cleaner than a cramped modal for multi-section product editing):**
  1. **Basic Info:** Name, auto/manual Slug, Step label (`Cleanse`, `Tone`, `Treat`, etc.), Description, Pack style & Tint (for fallback visual), Status (`draft` / `active` / `archived`), `isFeatured` toggle.
  2. **Categories:** Multi-select checkboxes with radio/dropdown to mark one `isPrimary`.
  3. **Pricing & Variants:** Repeatable variant rows (`label`, `sku`, `priceInr` -> `pricePaise`, optional `salePriceInr` -> `salePricePaise`, `sortOrder`, `isActive`, and read-only/initial inventory summary: `onHand`, `reserved`, `available`, `lowStockThreshold`). Minimum 1 active variant enforced when status is `active`.
  4. **Images:** Ordered gallery list from `media_assets` (alt text, sort order, remove) with a clear Phase 4 Cloudinary upload placeholder note.
  5. **SEO:** Optional `seoTitle` & `seoDescription`.
  6. **Danger Zone:** `ConfirmDialog` for Archiving (or deleting unreferenced draft).

---

## 8. Required Permissions

Using existing `ADMIN_PERMISSIONS` (`src/lib/auth/permissions.ts`) — **no schema/seed changes needed**:
- **Listing & Detail (`GET`):** `products:read`
- **Create, Edit, Status/Archive, Variants, Categories Assignment:** `products:write`
- **Image Attachment (`product_images`):** `products:write` (consistent with Phase 3.1 audit)
- **Inventory Stock Adjustments:** `inventory:write` (initial stock on variant creation can be gated on `products:write` or `inventory:write`; ongoing adjustments belong to Phase 3.3C Inventory Management).

---

## 9. Validation Rules (Zod)

- `name`: 2–180 chars; `slug`: lowercase `^[a-z0-9]+(?:-[a-z0-9]+)*$`, max 160 chars, unique (`409` on duplicate).
- `stepLabel`: 1–64 chars; `description`: 10–10,000 chars; `status`: `draft | active | archived`.
- `packStyle`: `box | creamBox | sachet | jar | pump | dropper`; `tint`: `#` + 6 hex chars.
- `variants`: array `min(1)` (max 25):
  - `label`: 1–80 chars; `sku`: 2–80 chars (`^[A-Za-z0-9_-]+$`), unique (`409` on duplicate).
  - `pricePaise`: integer `> 0` (converted from INR input `Math.round(inr * 100)`).
  - `salePricePaise`: optional integer `> 0` and strictly `< pricePaise`.
- `categoryIds`: array of valid category `publicId`s (at least 1 required to publish as `active`).

---

## 10. Test Strategy

- **Unit Tests (Mocked DB, zero writes to TiDB):**
  - `admin-service.test.ts`: create with default/multiple variants + inventory + categories, duplicate slug/SKU `409`, `salePricePaise >= pricePaise` rejection, partial update preserving omitted fields, archival vs. `ON DELETE RESTRICT` protection.
  - `api/admin/products/route.test.ts`: `401` unauthenticated, `403` missing `products:read` / `products:write`, `403` CSRF failure, `400` Zod validation, `201`/`200` success.
  - `products-manager.test.ts`: empty state, table + mobile card rendering, read-only mode (`products:read` without `products:write`).
- **Verification Gate:** `pnpm typecheck`, `pnpm lint`, `pnpm test`, `pnpm build`.

---

## 11. Proposed Implementation Stages

1. **Stage 1:** Zod validation schemas + `src/features/products/admin-service.ts` + unit tests.
2. **Stage 2:** API routes (`/api/admin/products`, `/api/admin/products/[publicId]`) + API tests.
3. **Stage 3:** `/admin/products` listing UI + `/admin/products/new` & `/admin/products/[publicId]` form UI + UI tests.
4. **Stage 4:** Verification (`typecheck`, `lint`, `test`, `build`) + Chrome browser verification.

---

## 12. Decisions Requiring Owner Approval

Please confirm the following before Phase 3.3B implementation begins:

1. **Single `label` vs. structured variant attributes:** The existing `product_variants` table has a single `label` column (e.g. `"100 ml"`, `"50 g"`). Should Phase 3.3B use `label` as designed (no schema migration), or do you want a migration adding separate `size`/`weight`/`colour` columns? *(Recommended: keep `label`, no migration.)*
2. **No `short_description` column:** `products` has `step_label` (routine step tag) and `description` (`text`). Should we use `step_label` + `description` as-is (no migration), or add a `short_description` column? *(Recommended: use `step_label` + `description` as-is.)*
3. **Dedicated `/admin/products/new` & `/admin/products/[publicId]` pages vs. modal:** Given variants, categories, pricing, and SEO fields, dedicated pages work much better on mobile than a large modal. Approve dedicated pages? *(Recommended: yes.)*
4. **Initial stock on product creation:** Should creating a new variant allow setting an initial `onHand` quantity (recording an `inventory_movements` row with `reason: "initial_stock"`), or leave stock at `0` until Phase 3.3C Inventory Management? *(Recommended: allow optional initial `onHand >= 0` on creation.)*
