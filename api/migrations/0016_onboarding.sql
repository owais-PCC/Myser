CREATE TABLE `mail_recipients` (
	`address_hash` text PRIMARY KEY NOT NULL,
	`first_at` text NOT NULL
);
--> statement-breakpoint
ALTER TABLE `entities` ADD `setup_closed` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `entity_invites` ADD `sees` text DEFAULT 'all' NOT NULL;--> statement-breakpoint
ALTER TABLE `entity_members` ADD `sees` text DEFAULT 'all' NOT NULL;--> statement-breakpoint
ALTER TABLE `journal_entries` ADD `private` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `user_plans` ADD `trial_plan` text;--> statement-breakpoint
-- Books that exist already are past setting up.
UPDATE `entities` SET `setup_closed` = 1;
