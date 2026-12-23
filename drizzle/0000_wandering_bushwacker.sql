CREATE TABLE `addresses` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`public_id` char(26) NOT NULL,
	`user_id` bigint unsigned NOT NULL,
	`label` varchar(64),
	`full_name` varchar(120) NOT NULL,
	`phone` varchar(32) NOT NULL,
	`line1` varchar(255) NOT NULL,
	`line2` varchar(255),
	`city` varchar(100) NOT NULL,
	`district` varchar(100) NOT NULL,
	`state_code` char(2) NOT NULL,
	`pincode` varchar(10) NOT NULL,
	`is_default` boolean NOT NULL DEFAULT false,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `addresses_id` PRIMARY KEY(`id`),
	CONSTRAINT `addresses_public_id_unique` UNIQUE(`public_id`)
);
--> statement-breakpoint
CREATE TABLE `admin_sessions` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`token_hash` char(64) NOT NULL,
	`admin_user_id` bigint unsigned NOT NULL,
	`expires_at` datetime(3) NOT NULL,
	`revoked_at` datetime(3),
	`ip_hash` char(64),
	`user_agent` varchar(255),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `admin_sessions_id` PRIMARY KEY(`id`),
	CONSTRAINT `uq_admin_sessions_token_hash` UNIQUE(`token_hash`)
);
--> statement-breakpoint
CREATE TABLE `admin_users` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`public_id` char(26) NOT NULL,
	`email` varchar(255) NOT NULL,
	`name` varchar(120) NOT NULL,
	`password_hash` varchar(255) NOT NULL,
	`role_id` bigint unsigned NOT NULL,
	`is_active` boolean NOT NULL DEFAULT true,
	`last_login_at` datetime(3),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `admin_users_id` PRIMARY KEY(`id`),
	CONSTRAINT `admin_users_public_id_unique` UNIQUE(`public_id`),
	CONSTRAINT `uq_admin_users_email` UNIQUE(`email`)
);
--> statement-breakpoint
CREATE TABLE `customer_sessions` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`token_hash` char(64) NOT NULL,
	`user_id` bigint unsigned NOT NULL,
	`expires_at` datetime(3) NOT NULL,
	`revoked_at` datetime(3),
	`ip_hash` char(64),
	`user_agent` varchar(255),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `customer_sessions_id` PRIMARY KEY(`id`),
	CONSTRAINT `uq_customer_sessions_token_hash` UNIQUE(`token_hash`)
);
--> statement-breakpoint
CREATE TABLE `email_verifications` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`user_id` bigint unsigned NOT NULL,
	`token_hash` char(64) NOT NULL,
	`expires_at` datetime(3) NOT NULL,
	`used_at` datetime(3),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `email_verifications_id` PRIMARY KEY(`id`),
	CONSTRAINT `uq_email_verifications_token_hash` UNIQUE(`token_hash`)
);
--> statement-breakpoint
CREATE TABLE `password_resets` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`user_id` bigint unsigned NOT NULL,
	`token_hash` char(64) NOT NULL,
	`expires_at` datetime(3) NOT NULL,
	`used_at` datetime(3),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `password_resets_id` PRIMARY KEY(`id`),
	CONSTRAINT `uq_password_resets_token_hash` UNIQUE(`token_hash`)
);
--> statement-breakpoint
CREATE TABLE `role_permissions` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`role_id` bigint unsigned NOT NULL,
	`permission` varchar(64) NOT NULL,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `role_permissions_id` PRIMARY KEY(`id`),
	CONSTRAINT `uq_role_permissions_role_perm` UNIQUE(`role_id`,`permission`)
);
--> statement-breakpoint
CREATE TABLE `roles` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`slug` varchar(64) NOT NULL,
	`name` varchar(100) NOT NULL,
	`description` varchar(255),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `roles_id` PRIMARY KEY(`id`),
	CONSTRAINT `uq_roles_slug` UNIQUE(`slug`)
);
--> statement-breakpoint
CREATE TABLE `users` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`public_id` char(26) NOT NULL,
	`email` varchar(255) NOT NULL,
	`name` varchar(120) NOT NULL,
	`phone` varchar(32),
	`password_hash` varchar(255) NOT NULL,
	`email_verified_at` datetime(3),
	`is_active` boolean NOT NULL DEFAULT true,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `users_id` PRIMARY KEY(`id`),
	CONSTRAINT `users_public_id_unique` UNIQUE(`public_id`),
	CONSTRAINT `uq_users_email` UNIQUE(`email`)
);
--> statement-breakpoint
CREATE TABLE `media_assets` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`public_id` char(26) NOT NULL,
	`provider` varchar(32) NOT NULL DEFAULT 'cloudinary',
	`provider_public_id` varchar(255) NOT NULL,
	`secure_url` varchar(512) NOT NULL,
	`resource_type` varchar(32) NOT NULL DEFAULT 'image',
	`format` varchar(16),
	`width` int unsigned,
	`height` int unsigned,
	`bytes` int unsigned,
	`alt_text` varchar(255),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `media_assets_id` PRIMARY KEY(`id`),
	CONSTRAINT `media_assets_public_id_unique` UNIQUE(`public_id`),
	CONSTRAINT `uq_media_assets_provider_public_id` UNIQUE(`provider`,`provider_public_id`)
);
--> statement-breakpoint
CREATE TABLE `media_deletion_queue` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`provider` varchar(32) NOT NULL DEFAULT 'cloudinary',
	`provider_public_id` varchar(255) NOT NULL,
	`resource_type` varchar(32) NOT NULL DEFAULT 'image',
	`status` enum('pending','processing','deleted','failed') NOT NULL DEFAULT 'pending',
	`attempts` int unsigned NOT NULL DEFAULT 0,
	`last_error` text,
	`next_attempt_at` datetime(3) NOT NULL,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `media_deletion_queue_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `categories` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`public_id` char(26) NOT NULL,
	`slug` varchar(120) NOT NULL,
	`name` varchar(120) NOT NULL,
	`description` text,
	`parent_id` bigint unsigned,
	`image_asset_id` bigint unsigned,
	`sort_order` int NOT NULL DEFAULT 0,
	`is_active` boolean NOT NULL DEFAULT true,
	`seo_title` varchar(160),
	`seo_description` varchar(320),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `categories_id` PRIMARY KEY(`id`),
	CONSTRAINT `categories_public_id_unique` UNIQUE(`public_id`),
	CONSTRAINT `uq_categories_slug` UNIQUE(`slug`)
);
--> statement-breakpoint
CREATE TABLE `product_categories` (
	`product_id` bigint unsigned NOT NULL,
	`category_id` bigint unsigned NOT NULL,
	`is_primary` boolean NOT NULL DEFAULT false,
	CONSTRAINT `pk_product_categories` PRIMARY KEY(`product_id`,`category_id`)
);
--> statement-breakpoint
CREATE TABLE `product_images` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`product_id` bigint unsigned NOT NULL,
	`asset_id` bigint unsigned NOT NULL,
	`sort_order` int NOT NULL DEFAULT 0,
	`alt_text` varchar(255),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `product_images_id` PRIMARY KEY(`id`),
	CONSTRAINT `uq_product_images_product_asset` UNIQUE(`product_id`,`asset_id`)
);
--> statement-breakpoint
CREATE TABLE `product_variants` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`public_id` char(26) NOT NULL,
	`product_id` bigint unsigned NOT NULL,
	`sku` varchar(80) NOT NULL,
	`label` varchar(80) NOT NULL,
	`price_paise` int unsigned NOT NULL,
	`sale_price_paise` int unsigned,
	`sort_order` int NOT NULL DEFAULT 0,
	`is_active` boolean NOT NULL DEFAULT true,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `product_variants_id` PRIMARY KEY(`id`),
	CONSTRAINT `product_variants_public_id_unique` UNIQUE(`public_id`),
	CONSTRAINT `uq_product_variants_sku` UNIQUE(`sku`)
);
--> statement-breakpoint
CREATE TABLE `products` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`public_id` char(26) NOT NULL,
	`slug` varchar(160) NOT NULL,
	`name` varchar(180) NOT NULL,
	`step_label` varchar(64) NOT NULL DEFAULT 'Skincare',
	`description` text NOT NULL,
	`status` enum('draft','active','archived') NOT NULL DEFAULT 'draft',
	`is_featured` boolean NOT NULL DEFAULT false,
	`pack_style` varchar(32) NOT NULL DEFAULT 'jar',
	`tint` varchar(16) NOT NULL DEFAULT '#e5d6bb',
	`seo_title` varchar(160),
	`seo_description` varchar(320),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `products_id` PRIMARY KEY(`id`),
	CONSTRAINT `products_public_id_unique` UNIQUE(`public_id`),
	CONSTRAINT `uq_products_slug` UNIQUE(`slug`)
);
--> statement-breakpoint
CREATE TABLE `inventory` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`variant_id` bigint unsigned NOT NULL,
	`on_hand` int unsigned NOT NULL DEFAULT 0,
	`reserved` int unsigned NOT NULL DEFAULT 0,
	`low_stock_threshold` int unsigned NOT NULL DEFAULT 5,
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `inventory_id` PRIMARY KEY(`id`),
	CONSTRAINT `uq_inventory_variant_id` UNIQUE(`variant_id`)
);
--> statement-breakpoint
CREATE TABLE `inventory_movements` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`variant_id` bigint unsigned NOT NULL,
	`delta` int NOT NULL,
	`reason` varchar(48) NOT NULL,
	`reference_type` varchar(32),
	`reference_id` varchar(64),
	`note` varchar(255),
	`actor_admin_id` bigint unsigned,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `inventory_movements_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `cart_items` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`cart_id` bigint unsigned NOT NULL,
	`variant_id` bigint unsigned NOT NULL,
	`quantity` int unsigned NOT NULL,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `cart_items_id` PRIMARY KEY(`id`),
	CONSTRAINT `uq_cart_items_cart_variant` UNIQUE(`cart_id`,`variant_id`)
);
--> statement-breakpoint
CREATE TABLE `carts` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`public_id` char(26) NOT NULL,
	`user_id` bigint unsigned,
	`guest_token_hash` char(64),
	`coupon_code` varchar(64),
	`expires_at` datetime(3),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `carts_id` PRIMARY KEY(`id`),
	CONSTRAINT `carts_public_id_unique` UNIQUE(`public_id`),
	CONSTRAINT `uq_carts_user_id` UNIQUE(`user_id`),
	CONSTRAINT `uq_carts_guest_token_hash` UNIQUE(`guest_token_hash`)
);
--> statement-breakpoint
CREATE TABLE `coupon_usage` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`coupon_id` bigint unsigned NOT NULL,
	`order_id` bigint unsigned NOT NULL,
	`user_id` bigint unsigned,
	`guest_email` varchar(255) NOT NULL,
	`discount_paise` int unsigned NOT NULL,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `coupon_usage_id` PRIMARY KEY(`id`),
	CONSTRAINT `uq_coupon_usage_order_id` UNIQUE(`order_id`)
);
--> statement-breakpoint
CREATE TABLE `coupons` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`public_id` char(26) NOT NULL,
	`code` varchar(64) NOT NULL,
	`description` varchar(255),
	`discount_type` enum('percentage','fixed') NOT NULL,
	`discount_value` int unsigned NOT NULL,
	`max_discount_paise` int unsigned,
	`min_order_paise` int unsigned NOT NULL DEFAULT 0,
	`usage_limit` int unsigned,
	`per_user_limit` int unsigned,
	`used_count` int unsigned NOT NULL DEFAULT 0,
	`starts_at` datetime(3),
	`expires_at` datetime(3),
	`is_active` boolean NOT NULL DEFAULT true,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `coupons_id` PRIMARY KEY(`id`),
	CONSTRAINT `coupons_public_id_unique` UNIQUE(`public_id`),
	CONSTRAINT `uq_coupons_code` UNIQUE(`code`)
);
--> statement-breakpoint
CREATE TABLE `inventory_reservations` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`public_id` char(26) NOT NULL,
	`variant_id` bigint unsigned NOT NULL,
	`order_id` bigint unsigned NOT NULL,
	`quantity` int unsigned NOT NULL,
	`status` enum('active','committed','released','expired') NOT NULL DEFAULT 'active',
	`expires_at` datetime(3) NOT NULL,
	`released_at` datetime(3),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `inventory_reservations_id` PRIMARY KEY(`id`),
	CONSTRAINT `inventory_reservations_public_id_unique` UNIQUE(`public_id`)
);
--> statement-breakpoint
CREATE TABLE `order_addresses` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`order_id` bigint unsigned NOT NULL,
	`kind` enum('shipping','billing') NOT NULL DEFAULT 'shipping',
	`full_name` varchar(120) NOT NULL,
	`phone` varchar(32) NOT NULL,
	`email` varchar(255) NOT NULL,
	`line1` varchar(255) NOT NULL,
	`line2` varchar(255),
	`city` varchar(100) NOT NULL,
	`district` varchar(100) NOT NULL,
	`state_code` char(2) NOT NULL,
	`state_name` varchar(80) NOT NULL,
	`pincode` varchar(10) NOT NULL,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `order_addresses_id` PRIMARY KEY(`id`),
	CONSTRAINT `uq_order_addresses_order_kind` UNIQUE(`order_id`,`kind`)
);
--> statement-breakpoint
CREATE TABLE `order_items` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`order_id` bigint unsigned NOT NULL,
	`product_id` bigint unsigned,
	`variant_id` bigint unsigned,
	`product_slug_snapshot` varchar(160) NOT NULL,
	`product_name_snapshot` varchar(180) NOT NULL,
	`variant_label_snapshot` varchar(80) NOT NULL,
	`sku_snapshot` varchar(80) NOT NULL,
	`unit_price_paise` int unsigned NOT NULL,
	`quantity` int unsigned NOT NULL,
	`line_total_paise` int unsigned NOT NULL,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `order_items_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `order_status_history` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`order_id` bigint unsigned NOT NULL,
	`from_status` enum('pending_payment','confirmed','processing','packed','shipped','out_for_delivery','delivered','cancelled','refunded'),
	`to_status` enum('pending_payment','confirmed','processing','packed','shipped','out_for_delivery','delivered','cancelled','refunded') NOT NULL,
	`note` varchar(255),
	`actor_type` enum('system','customer','admin','webhook') NOT NULL DEFAULT 'system',
	`actor_id` varchar(64),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `order_status_history_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `orders` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`public_id` char(26) NOT NULL,
	`order_number` varchar(32) NOT NULL,
	`tracking_token_hash` char(64) NOT NULL,
	`idempotency_key` varchar(128),
	`user_id` bigint unsigned,
	`guest_email` varchar(255) NOT NULL,
	`guest_phone` varchar(32) NOT NULL,
	`status` enum('pending_payment','confirmed','processing','packed','shipped','out_for_delivery','delivered','cancelled','refunded') NOT NULL DEFAULT 'pending_payment',
	`payment_status` enum('pending','authorized','paid','failed','refunded') NOT NULL DEFAULT 'pending',
	`currency` char(3) NOT NULL DEFAULT 'INR',
	`subtotal_paise` int unsigned NOT NULL,
	`discount_paise` int unsigned NOT NULL DEFAULT 0,
	`shipping_paise` int unsigned NOT NULL DEFAULT 0,
	`tax_paise` int unsigned NOT NULL DEFAULT 0,
	`total_paise` int unsigned NOT NULL,
	`coupon_id` bigint unsigned,
	`coupon_code_snapshot` varchar(64),
	`shipping_rule_snapshot` text,
	`tax_config_snapshot` text,
	`customer_notes` varchar(500),
	`reservation_expires_at` datetime(3),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `orders_id` PRIMARY KEY(`id`),
	CONSTRAINT `orders_public_id_unique` UNIQUE(`public_id`),
	CONSTRAINT `uq_orders_order_number` UNIQUE(`order_number`),
	CONSTRAINT `uq_orders_tracking_token_hash` UNIQUE(`tracking_token_hash`),
	CONSTRAINT `uq_orders_idempotency_key` UNIQUE(`idempotency_key`)
);
--> statement-breakpoint
CREATE TABLE `payment_events` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`provider` varchar(32) NOT NULL,
	`provider_event_id` varchar(128) NOT NULL,
	`event_type` varchar(64) NOT NULL,
	`payment_id` bigint unsigned,
	`order_id` bigint unsigned,
	`payload_json` text NOT NULL,
	`processed_at` datetime(3),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `payment_events_id` PRIMARY KEY(`id`),
	CONSTRAINT `uq_payment_events_provider_event` UNIQUE(`provider`,`provider_event_id`)
);
--> statement-breakpoint
CREATE TABLE `payments` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`public_id` char(26) NOT NULL,
	`order_id` bigint unsigned NOT NULL,
	`provider` varchar(32) NOT NULL DEFAULT 'razorpay',
	`provider_order_id` varchar(128),
	`provider_payment_id` varchar(128),
	`amount_paise` int unsigned NOT NULL,
	`currency` char(3) NOT NULL DEFAULT 'INR',
	`status` enum('created','pending','authorized','captured','failed','refunded') NOT NULL DEFAULT 'created',
	`failure_reason` varchar(255),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `payments_id` PRIMARY KEY(`id`),
	CONSTRAINT `payments_public_id_unique` UNIQUE(`public_id`),
	CONSTRAINT `uq_payments_provider_order_id` UNIQUE(`provider_order_id`),
	CONSTRAINT `uq_payments_provider_payment_id` UNIQUE(`provider_payment_id`)
);
--> statement-breakpoint
CREATE TABLE `shipping_rules` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`public_id` char(26) NOT NULL,
	`state_code` char(2) NOT NULL,
	`state_name` varchar(80) NOT NULL,
	`charge_paise` int unsigned NOT NULL,
	`free_over_paise` int unsigned,
	`estimated_days_min` int unsigned,
	`estimated_days_max` int unsigned,
	`is_active` boolean NOT NULL DEFAULT true,
	`conditions_json` text,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `shipping_rules_id` PRIMARY KEY(`id`),
	CONSTRAINT `shipping_rules_public_id_unique` UNIQUE(`public_id`),
	CONSTRAINT `uq_shipping_rules_state_code` UNIQUE(`state_code`)
);
--> statement-breakpoint
CREATE TABLE `audit_logs` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`actor_type` enum('admin','customer','system') NOT NULL,
	`actor_id` varchar(64),
	`action` varchar(80) NOT NULL,
	`entity_type` varchar(64) NOT NULL,
	`entity_id` varchar(64),
	`metadata_json` text,
	`ip_hash` char(64),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `audit_logs_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `notifications` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`public_id` char(26) NOT NULL,
	`channel` enum('email','whatsapp') NOT NULL,
	`event_key` varchar(128) NOT NULL,
	`recipient` varchar(255) NOT NULL,
	`template_name` varchar(80) NOT NULL,
	`payload_json` text NOT NULL,
	`status` enum('pending','sent','failed') NOT NULL DEFAULT 'pending',
	`attempts` int unsigned NOT NULL DEFAULT 0,
	`provider_ref` varchar(128),
	`last_error` text,
	`next_attempt_at` datetime(3) NOT NULL,
	`sent_at` datetime(3),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `notifications_id` PRIMARY KEY(`id`),
	CONSTRAINT `notifications_public_id_unique` UNIQUE(`public_id`),
	CONSTRAINT `uq_notifications_channel_event_recipient` UNIQUE(`channel`,`event_key`,`recipient`)
);
--> statement-breakpoint
CREATE TABLE `rate_limits` (
	`bucket_key` varchar(128) NOT NULL,
	`count` int unsigned NOT NULL DEFAULT 1,
	`window_expires_at` datetime(3) NOT NULL,
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `rate_limits_bucket_key` PRIMARY KEY(`bucket_key`)
);
--> statement-breakpoint
CREATE TABLE `site_settings` (
	`key` varchar(80) NOT NULL,
	`value_json` text NOT NULL,
	`updated_by_admin_id` bigint unsigned,
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `site_settings_key` PRIMARY KEY(`key`)
);
--> statement-breakpoint
ALTER TABLE `addresses` ADD CONSTRAINT `addresses_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `admin_sessions` ADD CONSTRAINT `admin_sessions_admin_user_id_admin_users_id_fk` FOREIGN KEY (`admin_user_id`) REFERENCES `admin_users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `admin_users` ADD CONSTRAINT `admin_users_role_id_roles_id_fk` FOREIGN KEY (`role_id`) REFERENCES `roles`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `customer_sessions` ADD CONSTRAINT `customer_sessions_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `email_verifications` ADD CONSTRAINT `email_verifications_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `password_resets` ADD CONSTRAINT `password_resets_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `role_permissions` ADD CONSTRAINT `role_permissions_role_id_roles_id_fk` FOREIGN KEY (`role_id`) REFERENCES `roles`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `categories` ADD CONSTRAINT `categories_image_asset_id_media_assets_id_fk` FOREIGN KEY (`image_asset_id`) REFERENCES `media_assets`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `product_categories` ADD CONSTRAINT `product_categories_product_id_products_id_fk` FOREIGN KEY (`product_id`) REFERENCES `products`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `product_categories` ADD CONSTRAINT `product_categories_category_id_categories_id_fk` FOREIGN KEY (`category_id`) REFERENCES `categories`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `product_images` ADD CONSTRAINT `product_images_product_id_products_id_fk` FOREIGN KEY (`product_id`) REFERENCES `products`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `product_images` ADD CONSTRAINT `product_images_asset_id_media_assets_id_fk` FOREIGN KEY (`asset_id`) REFERENCES `media_assets`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `product_variants` ADD CONSTRAINT `product_variants_product_id_products_id_fk` FOREIGN KEY (`product_id`) REFERENCES `products`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `inventory` ADD CONSTRAINT `inventory_variant_id_product_variants_id_fk` FOREIGN KEY (`variant_id`) REFERENCES `product_variants`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `inventory_movements` ADD CONSTRAINT `inventory_movements_variant_id_product_variants_id_fk` FOREIGN KEY (`variant_id`) REFERENCES `product_variants`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `inventory_movements` ADD CONSTRAINT `inventory_movements_actor_admin_id_admin_users_id_fk` FOREIGN KEY (`actor_admin_id`) REFERENCES `admin_users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `cart_items` ADD CONSTRAINT `cart_items_cart_id_carts_id_fk` FOREIGN KEY (`cart_id`) REFERENCES `carts`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `cart_items` ADD CONSTRAINT `cart_items_variant_id_product_variants_id_fk` FOREIGN KEY (`variant_id`) REFERENCES `product_variants`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `carts` ADD CONSTRAINT `carts_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `coupon_usage` ADD CONSTRAINT `coupon_usage_coupon_id_coupons_id_fk` FOREIGN KEY (`coupon_id`) REFERENCES `coupons`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `coupon_usage` ADD CONSTRAINT `coupon_usage_order_id_orders_id_fk` FOREIGN KEY (`order_id`) REFERENCES `orders`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `coupon_usage` ADD CONSTRAINT `coupon_usage_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `inventory_reservations` ADD CONSTRAINT `inventory_reservations_variant_id_product_variants_id_fk` FOREIGN KEY (`variant_id`) REFERENCES `product_variants`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `inventory_reservations` ADD CONSTRAINT `inventory_reservations_order_id_orders_id_fk` FOREIGN KEY (`order_id`) REFERENCES `orders`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `order_addresses` ADD CONSTRAINT `order_addresses_order_id_orders_id_fk` FOREIGN KEY (`order_id`) REFERENCES `orders`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `order_items` ADD CONSTRAINT `order_items_order_id_orders_id_fk` FOREIGN KEY (`order_id`) REFERENCES `orders`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `order_items` ADD CONSTRAINT `order_items_product_id_products_id_fk` FOREIGN KEY (`product_id`) REFERENCES `products`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `order_items` ADD CONSTRAINT `order_items_variant_id_product_variants_id_fk` FOREIGN KEY (`variant_id`) REFERENCES `product_variants`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `order_status_history` ADD CONSTRAINT `order_status_history_order_id_orders_id_fk` FOREIGN KEY (`order_id`) REFERENCES `orders`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `orders` ADD CONSTRAINT `orders_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `orders` ADD CONSTRAINT `orders_coupon_id_coupons_id_fk` FOREIGN KEY (`coupon_id`) REFERENCES `coupons`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `payment_events` ADD CONSTRAINT `payment_events_payment_id_payments_id_fk` FOREIGN KEY (`payment_id`) REFERENCES `payments`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `payment_events` ADD CONSTRAINT `payment_events_order_id_orders_id_fk` FOREIGN KEY (`order_id`) REFERENCES `orders`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `payments` ADD CONSTRAINT `payments_order_id_orders_id_fk` FOREIGN KEY (`order_id`) REFERENCES `orders`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `site_settings` ADD CONSTRAINT `site_settings_updated_by_admin_id_admin_users_id_fk` FOREIGN KEY (`updated_by_admin_id`) REFERENCES `admin_users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `idx_addresses_user_id` ON `addresses` (`user_id`);--> statement-breakpoint
CREATE INDEX `idx_admin_sessions_admin_expires` ON `admin_sessions` (`admin_user_id`,`expires_at`);--> statement-breakpoint
CREATE INDEX `idx_admin_users_role_id` ON `admin_users` (`role_id`);--> statement-breakpoint
CREATE INDEX `idx_customer_sessions_user_expires` ON `customer_sessions` (`user_id`,`expires_at`);--> statement-breakpoint
CREATE INDEX `idx_email_verifications_user_id` ON `email_verifications` (`user_id`);--> statement-breakpoint
CREATE INDEX `idx_password_resets_user_id` ON `password_resets` (`user_id`);--> statement-breakpoint
CREATE INDEX `idx_users_created_at` ON `users` (`created_at`);--> statement-breakpoint
CREATE INDEX `idx_media_deletion_queue_status_next` ON `media_deletion_queue` (`status`,`next_attempt_at`);--> statement-breakpoint
CREATE INDEX `idx_media_deletion_queue_provider_id` ON `media_deletion_queue` (`provider_public_id`);--> statement-breakpoint
CREATE INDEX `idx_categories_active_sort` ON `categories` (`is_active`,`sort_order`);--> statement-breakpoint
CREATE INDEX `idx_categories_parent_id` ON `categories` (`parent_id`);--> statement-breakpoint
CREATE INDEX `idx_product_categories_cat_prod` ON `product_categories` (`category_id`,`product_id`);--> statement-breakpoint
CREATE INDEX `idx_product_images_product_sort` ON `product_images` (`product_id`,`sort_order`);--> statement-breakpoint
CREATE INDEX `idx_product_images_asset_id` ON `product_images` (`asset_id`);--> statement-breakpoint
CREATE INDEX `idx_product_variants_product_active` ON `product_variants` (`product_id`,`is_active`,`sort_order`);--> statement-breakpoint
CREATE INDEX `idx_products_status_featured` ON `products` (`status`,`is_featured`);--> statement-breakpoint
CREATE INDEX `idx_products_name` ON `products` (`name`);--> statement-breakpoint
CREATE INDEX `idx_inventory_movements_variant_created` ON `inventory_movements` (`variant_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `idx_coupon_usage_coupon_user` ON `coupon_usage` (`coupon_id`,`user_id`);--> statement-breakpoint
CREATE INDEX `idx_coupon_usage_coupon_email` ON `coupon_usage` (`coupon_id`,`guest_email`);--> statement-breakpoint
CREATE INDEX `idx_coupons_active_dates` ON `coupons` (`is_active`,`starts_at`,`expires_at`);--> statement-breakpoint
CREATE INDEX `idx_inventory_reservations_order_status` ON `inventory_reservations` (`order_id`,`status`);--> statement-breakpoint
CREATE INDEX `idx_inventory_reservations_status_expires` ON `inventory_reservations` (`status`,`expires_at`);--> statement-breakpoint
CREATE INDEX `idx_inventory_reservations_variant_status` ON `inventory_reservations` (`variant_id`,`status`);--> statement-breakpoint
CREATE INDEX `idx_order_items_order_id` ON `order_items` (`order_id`);--> statement-breakpoint
CREATE INDEX `idx_order_status_history_order_created` ON `order_status_history` (`order_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `idx_orders_user_created` ON `orders` (`user_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `idx_orders_status_created` ON `orders` (`status`,`created_at`);--> statement-breakpoint
CREATE INDEX `idx_orders_guest_email` ON `orders` (`guest_email`);--> statement-breakpoint
CREATE INDEX `idx_payment_events_order_id` ON `payment_events` (`order_id`);--> statement-breakpoint
CREATE INDEX `idx_payments_order_id` ON `payments` (`order_id`);--> statement-breakpoint
CREATE INDEX `idx_shipping_rules_active` ON `shipping_rules` (`is_active`);--> statement-breakpoint
CREATE INDEX `idx_audit_logs_entity` ON `audit_logs` (`entity_type`,`entity_id`);--> statement-breakpoint
CREATE INDEX `idx_audit_logs_actor_created` ON `audit_logs` (`actor_type`,`actor_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `idx_notifications_status_next_attempt` ON `notifications` (`status`,`next_attempt_at`);--> statement-breakpoint
CREATE INDEX `idx_rate_limits_expires` ON `rate_limits` (`window_expires_at`);