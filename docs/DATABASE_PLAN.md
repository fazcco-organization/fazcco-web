# FAZCCO — Database Plan (draft, finalised in Phase 2)

Targets: TiDB Cloud and Hostinger MySQL (MySQL 8 dialect). Engine InnoDB, `utf8mb4`.

Conventions
- Primary keys: `BIGINT UNSIGNED AUTO_INCREMENT` internal + `public_id CHAR(26)` ULID exposed in URLs (TiDB auto-inc is non-contiguous; never rely on ordering gaps).
- Money: `INT UNSIGNED` paise. Timestamps: `DATETIME(3)` UTC.
- Foreign keys declared; avoid cascading deletes on commercial records.
- No features specific to one engine (no TiFlash, no generated-column tricks, no `JSON` indexing).

## Tables (initial set — only what the requirements need)

**Identity**: `users` (customers), `admin_users`, `roles`, `role_permissions`, `sessions` (token hash, user kind, expiry), `password_resets`, `email_verifications`, `addresses`.

**Catalog**: `categories` (parent optional, sort, active, seo, `image_asset_id`), `products` (slug, name, description, status, featured, seo, `pack_style`, `tint`), `product_variants` (sku, size label, price, sale_price, active), `product_categories`, `media_assets` (cloudinary `public_id` unique, secure_url, resource_type, format, width, height, bytes), `product_images` (product_id, asset_id, sort), `banners` (asset_id), `pages` (static pages), `site_settings` (key/value).

**Stock**: `inventory` (variant_id, on_hand, reserved, low_stock_threshold), `inventory_movements` (delta, reason, ref).

**Commerce**: `carts`, `cart_items`, `coupons`, `coupon_usage`, `orders` (number, status, totals in paise, coupon snapshot, `payment_status`, guest email/phone), `order_items` (name/sku/price snapshots), `order_addresses` (snapshot), `order_status_history`, `order_notes`, `payments`, `payment_events` (unique `(provider, provider_event_id)`), `refunds`.

**Shipping**: `shipping_rules` (state, charge, free_over, active, conditions), `shipments`, `shipment_tracking_events`.

**Operations**: `notifications` (outbox; channel, event_key, status, attempts, provider_ref; unique `(channel, event_key, recipient)`), `email_logs`/`whatsapp_logs` folded into `notifications` + provider response (avoid duplicate tables), `media_deletion_queue`, `audit_logs`, `rate_limits`, `usage_counters`.

Deferred until requested: `wishlists`, `reviews`.

## Required indexes (examples)
`products(status, featured)`, `products(slug)` unique, `product_categories(category_id, product_id)`, `orders(user_id, created_at)`, `orders(status, created_at)`, `orders(number)` unique, `payments(provider_order_id)` unique, `inventory(variant_id)` unique, `media_assets(public_id)` unique, `notifications(status, next_attempt_at)`.

## Migration policy
Forward-only SQL migrations via drizzle-kit, run explicitly (`pnpm db:migrate`) after the owner confirms the target. No reset/drop commands in scripts. Development uses a local or throwaway MySQL, never production.

## State-vs-error handling
Repositories return typed results distinguishing `unavailable` (connection), `error` (query) and empty; UI maps each to a distinct state.
