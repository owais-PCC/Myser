CREATE TABLE `admin_log` (
	`id` text PRIMARY KEY NOT NULL,
	`admin_id` text NOT NULL,
	`user_id` text,
	`action` text NOT NULL,
	`details` text,
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `admin_log_user` ON `admin_log` (`user_id`);--> statement-breakpoint
CREATE TABLE `pay_methods` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`details` text NOT NULL,
	`currency` text NOT NULL,
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `plan_payments` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`plan` text NOT NULL,
	`period` text NOT NULL,
	`amount_minor` integer NOT NULL,
	`currency` text NOT NULL,
	`method` text,
	`reference` text,
	`status` text DEFAULT 'waiting' NOT NULL,
	`paid_until` text,
	`handled_by` text,
	`handled_at` text,
	`request_key` text NOT NULL,
	`created_at` text NOT NULL,
	CONSTRAINT "plan_payments_status_known" CHECK("plan_payments"."status" IN ('waiting', 'received', 'declined', 'refunded', 'withdrawn'))
);
--> statement-breakpoint
CREATE INDEX `plan_payments_user` ON `plan_payments` (`user_id`);--> statement-breakpoint
CREATE INDEX `plan_payments_status` ON `plan_payments` (`status`,`created_at`);--> statement-breakpoint
CREATE UNIQUE INDEX `plan_payments_waiting` ON `plan_payments` (`user_id`) WHERE "plan_payments"."status" = 'waiting';--> statement-breakpoint
CREATE UNIQUE INDEX `plan_payments_key` ON `plan_payments` (`user_id`,`request_key`);--> statement-breakpoint
CREATE TABLE `user_plans` (
	`user_id` text PRIMARY KEY NOT NULL,
	`super_user` integer DEFAULT false NOT NULL,
	`trial_ends_at` text,
	`plan` text,
	`paid_until` text,
	`updated_at` text NOT NULL,
	CONSTRAINT "user_plans_plan" CHECK("user_plans"."plan" IN ('home', 'solo', 'business')),
	CONSTRAINT "user_plans_paid" CHECK("user_plans"."paid_until" IS NULL OR "user_plans"."plan" IS NOT NULL)
);
--> statement-breakpoint
-- Whoever already owns books gets the free month from today.
INSERT INTO `user_plans` (`user_id`, `trial_ends_at`, `updated_at`)
SELECT DISTINCT `user_id`, strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '+31 days'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now') FROM `entity_members` WHERE `role` = 'owner';
