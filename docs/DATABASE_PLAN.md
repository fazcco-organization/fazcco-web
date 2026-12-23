# FAZCCO — Database Plan (Finalized in Phase 2)

Targets: **TiDB Cloud** and **Hostinger MySQL 8** (MySQL 8 dialect, InnoDB, `utf8mb4`).
Initial forward-only migration: `drizzle/0000_wandering_bushwacker.sql` (34 tables).

## Conventions

- **Primary keys:** `BIGINT UNSIGNED AUTO_INCREMENT` internal key (`id`) + `CHAR(26)` Crockford Base32 ULID (`public_id`, unique) exposed in URLs/APIs (never relies on contiguous `AUTO_INCREMENT` gaps on TiDB).
- **Money:** `INT UNSIGNED` paise (`price_paise`, `sale_price_paise`, `subtotal_paise`, `discount_paise`, `shipping_paise`, `tax_paise`, `total_paise`).
- **Timestamps:** `DATETIME(3)` UTC (`CURRENT_TIMESTAMP(3)`, `mysql2` pool configured with `timezone: "Z"`). Avoids `TIMESTAMP` 2038 limits.
- **Engine portability:** Zero TiDB-only features (`AUTO_RANDOM`, `TiFlash`) and zero MySQL-only `JSON` secondary index dependencies.
- **Deletion safety:** Commercial and ledger tables (`orders`, `order_items`, `order_addresses`, `order_status_history`, `payments`, `coupon_usage`, `inventory_reservations`, `inventory_movements`, `product_images.asset_id`) use `ON DELETE RESTRICT`. Owned ephemeral/child rows (`customer_sessions`, `admin_sessions`, `addresses`, `cart_items`, `role_permissions`, `password_resets`, `email_verifications`) use `ON DELETE CASCADE`.

## Implemented Tables (34 tables in `src/lib/db/schema/`)

### Identity & Access (`identity.ts`)
- `users`: customer accounts (`public_id`, unique `email`, `password_hash` via `scrypt`, `email_verified_at`, `is_active`).
- `addresses`: saved customer shipping addresses (`user_id` FK cascade, `state_code CHAR(2)`, `pincode`).
- `roles` & `role_permissions`: admin RBAC roles and unique `(role_id, permission)` grants.
- `admin_users`: separate admin accounts (`role_id` FK restrict, `is_active`, `last_login_at`).
- `customer_sessions` & `admin_sessions`: physically separate session tables storing SHA-256 `token_hash CHAR(64)`, `expires_at`, `revoked_at`, `ip_hash`, `user_agent`.
- `password_resets` & `email_verifications`: single-use SHA-256 hashed tokens with `expires_at` and `used_at`.

### Media Lifecycle (`media.ts`)
- `media_assets`: metadata-only references (`provider`, `provider_public_id` unique per provider, `secure_url`, `resource_type`, `format`, `width`, `height`, `bytes`, `alt_text`). Never stores binary data.
- `media_deletion_queue`: retryable remote deletion queue (`status`, `attempts`, `last_error`, `next_attempt_at`) for Phase 4 Cloudinary lifecycle.

### Catalog (`catalog.ts`)
- `categories`: slug unique, `parent_id`, `image_asset_id` (set null), `sort_order`, `is_active`, SEO fields.
- `products`: slug unique, `status` (`draft`/`active`/`archived`), `is_featured`, `step_label`, `pack_style`, `tint`, SEO fields.
- `product_categories`: composite PK `(product_id, category_id)` + index `(category_id, product_id)`.
- `product_variants`: unique `sku`, `label`, `price_paise`, nullable `sale_price_paise`, `sort_order`, `is_active`.
- `product_images`: unique `(product_id, asset_id)`, ordered by `(product_id, sort_order)`, `asset_id` FK restrict to prevent deleting referenced assets.

### Inventory (`inventory.ts` + `inventory_reservations` in `commerce.ts`)
- `inventory`: unique `variant_id`, `on_hand`, `reserved`, `low_stock_threshold`. Available stock is always `on_hand - reserved`.
- `inventory_reservations`: per-order stock locks (`variant_id`, `order_id`, `quantity`, `status`: `active`/`committed`/`released`/`expired`, `expires_at`, `released_at`).
- `inventory_movements`: append-only ledger (`variant_id`, signed `delta`, `reason`, `reference_type`, `reference_id`, `actor_admin_id`).

### Commerce (`commerce.ts`)
- `carts` & `cart_items`: supports both authenticated (`user_id` unique) and guest (`guest_token_hash` unique) carts; unique `(cart_id, variant_id)`.
- `coupons` & `coupon_usage`: unique `code`, `discount_type` (`percentage`/`fixed`), `discount_value`, `max_discount_paise`, `min_order_paise`, `usage_limit`, `per_user_limit`, `used_count`, start/expiry window; unique `coupon_usage.order_id`.
- `shipping_rules`: unique `state_code`, `charge_paise`, `free_over_paise`, `estimated_days_min/max`, `is_active`, `conditions_json`.
- `orders`: unique `order_number`, unique `tracking_token_hash`, unique `idempotency_key`, `status`, `payment_status`, totals in paise, `coupon_code_snapshot`, `shipping_rule_snapshot`, `tax_config_snapshot`, `reservation_expires_at`.
- `order_items`: immutable snapshots (`product_slug_snapshot`, `product_name_snapshot`, `variant_label_snapshot`, `sku_snapshot`, `unit_price_paise`, `quantity`, `line_total_paise`).
- `order_addresses`: immutable address snapshots unique per `(order_id, kind)`.
- `order_status_history`: full audit trail (`from_status`, `to_status`, `note`, `actor_type`, `actor_id`).
- `payments` & `payment_events`: prepared for Phase 4 Razorpay integration with unique `(provider, provider_event_id)` for webhook idempotency.

### Operations (`operations.ts`)
- `notifications`: unified outbox for Brevo email and WhatsApp notifications with unique `(channel, event_key, recipient)` and retry scheduling.
- `audit_logs`: actor/entity/action/metadata/ip_hash audit trail.
- `site_settings`: key-value JSON store (e.g. `tax_config`).
- `rate_limits`: portable MySQL fixed-window rate-limit buckets (`bucket_key`, `count`, `window_expires_at`) requiring no Redis.

## Migration & Setup

See [DATABASE_SETUP.md](./DATABASE_SETUP.md) for local MySQL, TiDB Cloud, Hostinger MySQL 8, backup, and test database instructions.
