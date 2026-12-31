CREATE TABLE `recurring_occurrences` (
	`rule_id` text NOT NULL,
	`due_date` text NOT NULL,
	`entity_id` text NOT NULL,
	`status` text NOT NULL,
	`entry_id` text,
	`problem` text,
	PRIMARY KEY(`rule_id`, `due_date`),
	FOREIGN KEY (`entity_id`,`rule_id`) REFERENCES `recurring_rules`(`entity_id`,`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`entity_id`,`entry_id`) REFERENCES `journal_entries`(`entity_id`,`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "recurring_occurrences_status" CHECK("recurring_occurrences"."status" IN ('waiting', 'created', 'skipped')),
	CONSTRAINT "recurring_occurrences_entry" CHECK(("recurring_occurrences"."status" = 'created') = ("recurring_occurrences"."entry_id" IS NOT NULL))
);
--> statement-breakpoint
CREATE INDEX `recurring_occurrences_entity` ON `recurring_occurrences` (`entity_id`,`status`);--> statement-breakpoint
CREATE INDEX `recurring_occurrences_entry` ON `recurring_occurrences` (`entry_id`);--> statement-breakpoint
CREATE TABLE `recurring_rules` (
	`id` text PRIMARY KEY NOT NULL,
	`entity_id` text NOT NULL,
	`template` text NOT NULL,
	`frequency` text NOT NULL,
	`interval_count` integer NOT NULL,
	`start_date` text NOT NULL,
	`end_date` text,
	`next_date` text,
	`auto_post` integer NOT NULL,
	`paused_at` text,
	`created_by` text NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`entity_id`) REFERENCES `entities`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "recurring_rules_frequency" CHECK("recurring_rules"."frequency" IN ('daily', 'weekly', 'monthly', 'yearly')),
	CONSTRAINT "recurring_rules_interval" CHECK("recurring_rules"."interval_count" > 0)
);
--> statement-breakpoint
CREATE INDEX `recurring_rules_due` ON `recurring_rules` (`next_date`) WHERE "recurring_rules"."paused_at" IS NULL;--> statement-breakpoint
CREATE UNIQUE INDEX `recurring_rules_entity_id` ON `recurring_rules` (`entity_id`,`id`);