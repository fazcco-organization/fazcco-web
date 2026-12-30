CREATE TABLE `cms_pages` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`public_id` char(26) NOT NULL,
	`slug` varchar(120) NOT NULL,
	`kind` enum('editorial','legal','guide') NOT NULL DEFAULT 'editorial',
	`eyebrow` varchar(120),
	`title` varchar(180) NOT NULL,
	`intro` text,
	`sections_json` text NOT NULL,
	`seo_title` varchar(160),
	`seo_description` varchar(320),
	`is_published` boolean NOT NULL DEFAULT false,
	`published_at` datetime(3),
	`is_system` boolean NOT NULL DEFAULT false,
	`created_by_admin_id` bigint unsigned,
	`updated_by_admin_id` bigint unsigned,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `cms_pages_id` PRIMARY KEY(`id`),
	CONSTRAINT `cms_pages_public_id_unique` UNIQUE(`public_id`),
	CONSTRAINT `uq_cms_pages_slug` UNIQUE(`slug`)
);
--> statement-breakpoint
ALTER TABLE `cms_pages` ADD CONSTRAINT `cms_pages_created_by_admin_id_admin_users_id_fk` FOREIGN KEY (`created_by_admin_id`) REFERENCES `admin_users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `cms_pages` ADD CONSTRAINT `cms_pages_updated_by_admin_id_admin_users_id_fk` FOREIGN KEY (`updated_by_admin_id`) REFERENCES `admin_users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `idx_cms_pages_published_slug` ON `cms_pages` (`is_published`,`slug`);--> statement-breakpoint
CREATE INDEX `idx_cms_pages_kind` ON `cms_pages` (`kind`);