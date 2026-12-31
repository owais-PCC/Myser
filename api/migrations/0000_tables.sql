CREATE TABLE `accounts` (
	`id` text PRIMARY KEY NOT NULL,
	`entity_id` text NOT NULL,
	`parent_id` text,
	`type` text NOT NULL,
	`subtype` text NOT NULL,
	`system_key` text,
	`code` text,
	`name` text NOT NULL,
	`currency` text NOT NULL,
	`color` text,
	`icon` text,
	`sort_order` integer DEFAULT 0 NOT NULL,
	`balance_confirmed_at` text,
	`archived_at` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`entity_id`) REFERENCES `entities`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`entity_id`,`parent_id`) REFERENCES `accounts`(`entity_id`,`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "accounts_type" CHECK("accounts"."type" IN ('asset', 'liability', 'equity', 'income', 'expense'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `accounts_entity_id` ON `accounts` (`entity_id`,`id`);--> statement-breakpoint
CREATE UNIQUE INDEX `accounts_system_key` ON `accounts` (`entity_id`,`system_key`,`currency`);--> statement-breakpoint
CREATE UNIQUE INDEX `accounts_code` ON `accounts` (`entity_id`,`code`);--> statement-breakpoint
CREATE TABLE `attachments` (
	`entry_id` text NOT NULL,
	`file_id` text NOT NULL,
	`entity_id` text NOT NULL,
	PRIMARY KEY(`entry_id`, `file_id`),
	FOREIGN KEY (`entity_id`,`file_id`) REFERENCES `files`(`entity_id`,`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`entity_id`,`entry_id`) REFERENCES `journal_entries`(`entity_id`,`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `attachments_file` ON `attachments` (`file_id`);--> statement-breakpoint
CREATE TABLE `audit_log` (
	`id` text PRIMARY KEY NOT NULL,
	`entity_id` text NOT NULL,
	`user_id` text NOT NULL,
	`action` text NOT NULL,
	`target_id` text NOT NULL,
	`before` text,
	`after` text,
	`created_at` text NOT NULL,
	FOREIGN KEY (`entity_id`) REFERENCES `entities`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `audit_log_target` ON `audit_log` (`entity_id`,`target_id`);--> statement-breakpoint
CREATE TABLE `auth_account` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`account_id` text NOT NULL,
	`provider_id` text NOT NULL,
	`access_token` text,
	`refresh_token` text,
	`id_token` text,
	`access_token_expires_at` integer,
	`refresh_token_expires_at` integer,
	`scope` text,
	`password` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `auth_user`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `auth_account_user` ON `auth_account` (`user_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `auth_account_provider` ON `auth_account` (`provider_id`,`account_id`);--> statement-breakpoint
CREATE TABLE `auth_session` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`token` text NOT NULL,
	`expires_at` integer NOT NULL,
	`ip_address` text,
	`user_agent` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `auth_user`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `auth_session_token_unique` ON `auth_session` (`token`);--> statement-breakpoint
CREATE INDEX `auth_session_user` ON `auth_session` (`user_id`);--> statement-breakpoint
CREATE TABLE `auth_user` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`email` text NOT NULL,
	`email_verified` integer DEFAULT false NOT NULL,
	`image` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `auth_user_email_unique` ON `auth_user` (`email`);--> statement-breakpoint
CREATE TABLE `auth_verification` (
	`id` text PRIMARY KEY NOT NULL,
	`identifier` text NOT NULL,
	`value` text NOT NULL,
	`expires_at` integer NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `auth_verification_identifier` ON `auth_verification` (`identifier`);--> statement-breakpoint
CREATE TABLE `contacts` (
	`id` text PRIMARY KEY NOT NULL,
	`entity_id` text NOT NULL,
	`name` text NOT NULL,
	`is_customer` integer DEFAULT false NOT NULL,
	`is_vendor` integer DEFAULT false NOT NULL,
	`email` text,
	`phone` text,
	`address` text,
	`tax_number` text,
	`payment_terms_days` integer,
	`notes` text,
	`archived_at` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`entity_id`) REFERENCES `entities`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `contacts_entity_id` ON `contacts` (`entity_id`,`id`);--> statement-breakpoint
CREATE TABLE `entities` (
	`id` text PRIMARY KEY NOT NULL,
	`kind` text NOT NULL,
	`name` text NOT NULL,
	`country` text NOT NULL,
	`base_currency` text NOT NULL,
	`timezone` text NOT NULL,
	`fiscal_year_start_month` integer DEFAULT 7 NOT NULL,
	`tax_registered` integer DEFAULT false NOT NULL,
	`tax_number` text,
	`locked_through` text,
	`status` text DEFAULT 'active' NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	CONSTRAINT "entities_kind" CHECK("entities"."kind" IN ('personal', 'business')),
	CONSTRAINT "entities_status" CHECK("entities"."status" IN ('active', 'purging')),
	CONSTRAINT "entities_fiscal_month" CHECK("entities"."fiscal_year_start_month" BETWEEN 1 AND 12)
);
--> statement-breakpoint
CREATE TABLE `entity_invites` (
	`id` text PRIMARY KEY NOT NULL,
	`entity_id` text NOT NULL,
	`email` text NOT NULL,
	`role` text NOT NULL,
	`token_hash` text NOT NULL,
	`invited_by` text NOT NULL,
	`expires_at` text NOT NULL,
	`accepted_at` text,
	`created_at` text NOT NULL,
	FOREIGN KEY (`entity_id`) REFERENCES `entities`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "entity_invites_role" CHECK("entity_invites"."role" IN ('admin', 'bookkeeper', 'viewer'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `entity_invites_token_hash_unique` ON `entity_invites` (`token_hash`);--> statement-breakpoint
CREATE INDEX `entity_invites_entity` ON `entity_invites` (`entity_id`);--> statement-breakpoint
CREATE TABLE `entity_members` (
	`entity_id` text NOT NULL,
	`user_id` text NOT NULL,
	`role` text NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	PRIMARY KEY(`entity_id`, `user_id`),
	FOREIGN KEY (`entity_id`) REFERENCES `entities`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "entity_members_role" CHECK("entity_members"."role" IN ('owner', 'admin', 'bookkeeper', 'viewer'))
);
--> statement-breakpoint
CREATE INDEX `entity_members_user` ON `entity_members` (`user_id`);--> statement-breakpoint
CREATE TABLE `entry_items` (
	`id` text PRIMARY KEY NOT NULL,
	`entity_id` text NOT NULL,
	`entry_id` text NOT NULL,
	`position` integer NOT NULL,
	`account_id` text NOT NULL,
	`name` text NOT NULL,
	`quantity` text DEFAULT '1' NOT NULL,
	`unit_price` text,
	`total_minor` integer NOT NULL,
	FOREIGN KEY (`entity_id`,`entry_id`) REFERENCES `journal_entries`(`entity_id`,`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`entity_id`,`account_id`) REFERENCES `accounts`(`entity_id`,`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `entry_items_position` ON `entry_items` (`entry_id`,`position`);--> statement-breakpoint
CREATE TABLE `files` (
	`id` text PRIMARY KEY NOT NULL,
	`entity_id` text NOT NULL,
	`r2_key` text NOT NULL,
	`file_name` text NOT NULL,
	`mime_type` text NOT NULL,
	`size_bytes` integer NOT NULL,
	`sha256` text NOT NULL,
	`created_by` text NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`entity_id`) REFERENCES `entities`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `files_r2_key_unique` ON `files` (`r2_key`);--> statement-breakpoint
CREATE INDEX `files_sha256` ON `files` (`entity_id`,`sha256`);--> statement-breakpoint
CREATE INDEX `files_created` ON `files` (`created_at`);--> statement-breakpoint
CREATE UNIQUE INDEX `files_entity_id` ON `files` (`entity_id`,`id`);--> statement-breakpoint
CREATE TABLE `journal_entries` (
	`id` text PRIMARY KEY NOT NULL,
	`entity_id` text NOT NULL,
	`entry_no` integer NOT NULL,
	`entry_date` text NOT NULL,
	`kind` text NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`payee` text,
	`contact_id` text,
	`description` text,
	`notes` text,
	`noted_tax_minor` integer,
	`reverses_entry_id` text,
	`replaces_entry_id` text,
	`created_by` text NOT NULL,
	`created_at` text NOT NULL,
	`posted_at` text,
	FOREIGN KEY (`entity_id`) REFERENCES `entities`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`entity_id`,`contact_id`) REFERENCES `contacts`(`entity_id`,`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`entity_id`,`reverses_entry_id`) REFERENCES `journal_entries`(`entity_id`,`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`entity_id`,`replaces_entry_id`) REFERENCES `journal_entries`(`entity_id`,`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "journal_entries_status" CHECK("journal_entries"."status" IN ('pending', 'posted')),
	CONSTRAINT "journal_entries_kind" CHECK("journal_entries"."kind" IN ('expense', 'income', 'transfer', 'opening', 'adjustment', 'invoice', 'bill', 'credit_note', 'vendor_credit', 'payment', 'reversal')),
	CONSTRAINT "journal_entries_reversal" CHECK(("journal_entries"."kind" = 'reversal') = ("journal_entries"."reverses_entry_id" IS NOT NULL))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `journal_entries_reverses` ON `journal_entries` (`reverses_entry_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `journal_entries_replaces` ON `journal_entries` (`replaces_entry_id`);--> statement-breakpoint
CREATE INDEX `journal_entries_date` ON `journal_entries` (`entity_id`,`entry_date`,`entry_no`);--> statement-breakpoint
CREATE UNIQUE INDEX `journal_entries_entity_id` ON `journal_entries` (`entity_id`,`id`);--> statement-breakpoint
CREATE UNIQUE INDEX `journal_entries_no` ON `journal_entries` (`entity_id`,`entry_no`);--> statement-breakpoint
CREATE TABLE `journal_lines` (
	`id` text PRIMARY KEY NOT NULL,
	`entity_id` text NOT NULL,
	`entry_id` text NOT NULL,
	`line_no` integer NOT NULL,
	`entry_date` text NOT NULL,
	`account_id` text NOT NULL,
	`amount_minor` integer NOT NULL,
	`base_minor` integer NOT NULL,
	`entered_minor` integer,
	`contact_id` text,
	`tax_rate_id` text,
	`tax_role` text,
	`description` text,
	FOREIGN KEY (`entity_id`,`entry_id`) REFERENCES `journal_entries`(`entity_id`,`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`entity_id`,`account_id`) REFERENCES `accounts`(`entity_id`,`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`entity_id`,`contact_id`) REFERENCES `contacts`(`entity_id`,`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`entity_id`,`tax_rate_id`) REFERENCES `tax_rates`(`entity_id`,`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "journal_lines_not_zero" CHECK("journal_lines"."amount_minor" <> 0 OR "journal_lines"."base_minor" <> 0),
	CONSTRAINT "journal_lines_whole" CHECK(typeof("journal_lines"."amount_minor") = 'integer' AND typeof("journal_lines"."base_minor") = 'integer'),
	CONSTRAINT "journal_lines_tax" CHECK(("journal_lines"."tax_rate_id" IS NULL) = ("journal_lines"."tax_role" IS NULL))
);
--> statement-breakpoint
CREATE INDEX `journal_lines_account` ON `journal_lines` (`entity_id`,`account_id`,`entry_date`,`amount_minor`,`base_minor`);--> statement-breakpoint
CREATE INDEX `journal_lines_contact` ON `journal_lines` (`entity_id`,`contact_id`,`account_id`) WHERE "journal_lines"."contact_id" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX `journal_lines_no` ON `journal_lines` (`entry_id`,`line_no`);--> statement-breakpoint
CREATE TABLE `operations` (
	`user_id` text NOT NULL,
	`op_id` text NOT NULL,
	`entity_id` text NOT NULL,
	`request_hash` text NOT NULL,
	`result_id` text NOT NULL,
	`created_at` text NOT NULL,
	PRIMARY KEY(`user_id`, `op_id`),
	FOREIGN KEY (`entity_id`) REFERENCES `entities`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `operations_entity` ON `operations` (`entity_id`);--> statement-breakpoint
CREATE TABLE `tax_rates` (
	`id` text PRIMARY KEY NOT NULL,
	`entity_id` text NOT NULL,
	`name` text NOT NULL,
	`rate_ppm` integer NOT NULL,
	`treatment` text NOT NULL,
	`archived_at` text,
	`created_at` text NOT NULL,
	FOREIGN KEY (`entity_id`) REFERENCES `entities`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "tax_rates_rate" CHECK("tax_rates"."rate_ppm" >= 0),
	CONSTRAINT "tax_rates_treatment" CHECK("tax_rates"."treatment" IN ('taxable', 'zero_rated', 'exempt'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `tax_rates_entity_id` ON `tax_rates` (`entity_id`,`id`);