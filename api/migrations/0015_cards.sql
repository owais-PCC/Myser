CREATE TABLE `card_plans` (
	`user_id` text PRIMARY KEY NOT NULL,
	`customer_id` text NOT NULL,
	`subscription_id` text,
	`status` text,
	`period` text,
	`currency` text,
	`renews` integer DEFAULT false NOT NULL,
	`next_at` text,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `card_plans_customer_id_unique` ON `card_plans` (`customer_id`);