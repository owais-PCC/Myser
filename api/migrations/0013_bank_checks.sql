CREATE TABLE `bank_checks` (
	`id` text PRIMARY KEY NOT NULL,
	`entity_id` text NOT NULL,
	`account_id` text NOT NULL,
	`date` text NOT NULL,
	`balance_minor` integer NOT NULL,
	`waiting` text NOT NULL,
	`waiting_minor` integer NOT NULL,
	`created_by` text NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`entity_id`) REFERENCES `entities`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`entity_id`,`account_id`) REFERENCES `accounts`(`entity_id`,`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `bank_checks_day` ON `bank_checks` (`account_id`,`date`);--> statement-breakpoint
ALTER TABLE `bank_imports` ADD `closing_date` text;--> statement-breakpoint
ALTER TABLE `bank_imports` ADD `closing_minor` integer;