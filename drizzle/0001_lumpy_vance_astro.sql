CREATE TABLE `payment_refunds` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`public_id` char(26) NOT NULL,
	`order_id` bigint unsigned NOT NULL,
	`payment_id` bigint unsigned NOT NULL,
	`provider` varchar(32) NOT NULL DEFAULT 'razorpay',
	`provider_refund_id` varchar(128),
	`idempotency_key` varchar(64) NOT NULL,
	`request_payload_json` text NOT NULL,
	`amount_paise` int unsigned NOT NULL,
	`currency` char(3) NOT NULL DEFAULT 'INR',
	`reason` varchar(255),
	`status` enum('pending','uncertain','processed','failed') NOT NULL DEFAULT 'pending',
	`failure_reason` varchar(255),
	`initiated_by_admin_id` bigint unsigned,
	`last_reconciled_at` datetime(3),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `payment_refunds_id` PRIMARY KEY(`id`),
	CONSTRAINT `payment_refunds_public_id_unique` UNIQUE(`public_id`),
	CONSTRAINT `uq_payment_refunds_idempotency_key` UNIQUE(`idempotency_key`),
	CONSTRAINT `uq_payment_refunds_provider_refund_id` UNIQUE(`provider_refund_id`)
);
--> statement-breakpoint
ALTER TABLE `order_status_history` MODIFY COLUMN `from_status` enum('pending_payment','payment_review','confirmed','processing','packed','shipped','out_for_delivery','delivered','cancelled','refunded');--> statement-breakpoint
ALTER TABLE `order_status_history` MODIFY COLUMN `to_status` enum('pending_payment','payment_review','confirmed','processing','packed','shipped','out_for_delivery','delivered','cancelled','refunded') NOT NULL;--> statement-breakpoint
ALTER TABLE `orders` MODIFY COLUMN `status` enum('pending_payment','payment_review','confirmed','processing','packed','shipped','out_for_delivery','delivered','cancelled','refunded') NOT NULL DEFAULT 'pending_payment';--> statement-breakpoint
ALTER TABLE `payment_events` ADD `status` enum('received','processing','processed','failed') DEFAULT 'received' NOT NULL;--> statement-breakpoint
ALTER TABLE `payment_events` ADD `attempts` int unsigned DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `payment_events` ADD `locked_at` datetime(3);--> statement-breakpoint
ALTER TABLE `payment_events` ADD `last_error` varchar(255);--> statement-breakpoint
ALTER TABLE `payments` ADD `captured_at` datetime(3);--> statement-breakpoint
ALTER TABLE `payment_refunds` ADD CONSTRAINT `payment_refunds_order_id_orders_id_fk` FOREIGN KEY (`order_id`) REFERENCES `orders`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `payment_refunds` ADD CONSTRAINT `payment_refunds_payment_id_payments_id_fk` FOREIGN KEY (`payment_id`) REFERENCES `payments`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `payment_refunds` ADD CONSTRAINT `payment_refunds_initiated_by_admin_id_admin_users_id_fk` FOREIGN KEY (`initiated_by_admin_id`) REFERENCES `admin_users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `idx_payment_refunds_order_status` ON `payment_refunds` (`order_id`,`status`);--> statement-breakpoint
CREATE INDEX `idx_payment_refunds_status_updated` ON `payment_refunds` (`status`,`updated_at`);--> statement-breakpoint
CREATE INDEX `idx_payment_events_status_locked` ON `payment_events` (`status`,`locked_at`);
--> statement-breakpoint
UPDATE `payment_events` SET `status` = 'processed' WHERE `processed_at` IS NOT NULL;