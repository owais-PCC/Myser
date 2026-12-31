CREATE TABLE `budgets` (
	`id` text PRIMARY KEY NOT NULL,
	`entity_id` text NOT NULL,
	`account_id` text,
	`from_month` text NOT NULL,
	`amount_minor` integer,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`entity_id`) REFERENCES `entities`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`entity_id`,`account_id`) REFERENCES `accounts`(`entity_id`,`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "budgets_amount" CHECK("budgets"."amount_minor" >= 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `budgets_overall` ON `budgets` (`entity_id`,`from_month`) WHERE "budgets"."account_id" IS NULL;--> statement-breakpoint
CREATE UNIQUE INDEX `budgets_account` ON `budgets` (`entity_id`,`account_id`,`from_month`) WHERE "budgets"."account_id" IS NOT NULL;