CREATE TABLE `estimate_lines` (
	`id` text PRIMARY KEY NOT NULL,
	`entity_id` text NOT NULL,
	`estimate_id` text NOT NULL,
	`position` integer NOT NULL,
	`description` text NOT NULL,
	`quantity` text NOT NULL,
	`unit_price` text NOT NULL,
	`account_id` text NOT NULL,
	`tax_rate_id` text,
	`net_minor` integer NOT NULL,
	`tax_minor` integer NOT NULL,
	FOREIGN KEY (`entity_id`,`estimate_id`) REFERENCES `estimates`(`entity_id`,`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`entity_id`,`account_id`) REFERENCES `accounts`(`entity_id`,`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`entity_id`,`tax_rate_id`) REFERENCES `tax_rates`(`entity_id`,`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `estimate_lines_position` ON `estimate_lines` (`estimate_id`,`position`);--> statement-breakpoint
CREATE TABLE `estimates` (
	`id` text PRIMARY KEY NOT NULL,
	`entity_id` text NOT NULL,
	`status` text DEFAULT 'open' NOT NULL,
	`number` text NOT NULL,
	`contact_id` text NOT NULL,
	`issue_date` text NOT NULL,
	`due_date` text NOT NULL,
	`currency` text NOT NULL,
	`tax_inclusive` integer NOT NULL,
	`subtotal_minor` integer NOT NULL,
	`tax_minor` integer NOT NULL,
	`total_minor` integer NOT NULL,
	`notes` text,
	`revision` integer DEFAULT 1 NOT NULL,
	`created_by` text NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`entity_id`) REFERENCES `entities`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`entity_id`,`contact_id`) REFERENCES `contacts`(`entity_id`,`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "estimates_status" CHECK("estimates"."status" IN ('open', 'accepted', 'declined')),
	CONSTRAINT "estimates_total" CHECK("estimates"."total_minor" = "estimates"."subtotal_minor" + "estimates"."tax_minor" AND "estimates"."total_minor" > 0),
	CONSTRAINT "estimates_due" CHECK("estimates"."due_date" >= "estimates"."issue_date")
);
--> statement-breakpoint
CREATE UNIQUE INDEX `estimates_number` ON `estimates` (`entity_id`,`number`);--> statement-breakpoint
CREATE INDEX `estimates_date` ON `estimates` (`entity_id`,`issue_date`,`id`);--> statement-breakpoint
CREATE UNIQUE INDEX `estimates_entity_id` ON `estimates` (`entity_id`,`id`);--> statement-breakpoint
ALTER TABLE `documents` ADD `estimate_id` text REFERENCES estimates(id);--> statement-breakpoint
CREATE UNIQUE INDEX `documents_estimate` ON `documents` (`estimate_id`) WHERE "documents"."status" <> 'void';