CREATE TABLE `bank_imports` (
	`id` text PRIMARY KEY NOT NULL,
	`entity_id` text NOT NULL,
	`account_id` text NOT NULL,
	`file_name` text NOT NULL,
	`layout` text,
	`created_by` text NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`entity_id`) REFERENCES `entities`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`entity_id`,`account_id`) REFERENCES `accounts`(`entity_id`,`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `bank_imports_account` ON `bank_imports` (`account_id`,`id`);--> statement-breakpoint
CREATE UNIQUE INDEX `bank_imports_entity_id` ON `bank_imports` (`entity_id`,`id`);--> statement-breakpoint
CREATE TABLE `bank_lines` (
	`id` text PRIMARY KEY NOT NULL,
	`entity_id` text NOT NULL,
	`import_id` text NOT NULL,
	`account_id` text NOT NULL,
	`date` text NOT NULL,
	`amount_minor` integer NOT NULL,
	`description` text NOT NULL,
	`payee_key` text NOT NULL,
	`fingerprint` text NOT NULL,
	`ignored` integer DEFAULT false NOT NULL,
	`entry_id` text,
	`added` integer DEFAULT false NOT NULL,
	FOREIGN KEY (`entity_id`,`import_id`) REFERENCES `bank_imports`(`entity_id`,`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`entity_id`,`account_id`) REFERENCES `accounts`(`entity_id`,`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`entity_id`,`entry_id`) REFERENCES `journal_entries`(`entity_id`,`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "bank_lines_amount" CHECK("bank_lines"."amount_minor" <> 0),
	CONSTRAINT "bank_lines_state" CHECK(NOT ("bank_lines"."ignored" AND "bank_lines"."entry_id" IS NOT NULL) AND ("bank_lines"."entry_id" IS NOT NULL OR NOT "bank_lines"."added"))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `bank_lines_fingerprint` ON `bank_lines` (`account_id`,`fingerprint`);--> statement-breakpoint
CREATE UNIQUE INDEX `bank_lines_entry` ON `bank_lines` (`entry_id`,`account_id`);--> statement-breakpoint
CREATE INDEX `bank_lines_date` ON `bank_lines` (`entity_id`,`account_id`,`date`,`id`);--> statement-breakpoint
CREATE INDEX `bank_lines_payee` ON `bank_lines` (`entity_id`,`payee_key`);--> statement-breakpoint
CREATE INDEX `bank_lines_import` ON `bank_lines` (`import_id`);