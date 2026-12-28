ALTER TABLE `orders` ADD `courier_name` varchar(120);--> statement-breakpoint
ALTER TABLE `orders` ADD `tracking_id` varchar(120);--> statement-breakpoint
ALTER TABLE `orders` ADD `tracking_url` varchar(500);--> statement-breakpoint
ALTER TABLE `orders` ADD `estimated_delivery_date` varchar(32);