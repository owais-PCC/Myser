CREATE TABLE `allocations` (
	`source_entry_id` text NOT NULL,
	`document_id` text NOT NULL,
	`entity_id` text NOT NULL,
	`amount_minor` integer NOT NULL,
	PRIMARY KEY(`source_entry_id`, `document_id`),
	FOREIGN KEY (`entity_id`,`source_entry_id`) REFERENCES `journal_entries`(`entity_id`,`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`entity_id`,`document_id`) REFERENCES `documents`(`entity_id`,`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "allocations_amount" CHECK("allocations"."amount_minor" > 0)
);
--> statement-breakpoint
CREATE INDEX `allocations_document` ON `allocations` (`document_id`);--> statement-breakpoint
CREATE TABLE `document_lines` (
	`id` text PRIMARY KEY NOT NULL,
	`entity_id` text NOT NULL,
	`document_id` text NOT NULL,
	`position` integer NOT NULL,
	`description` text NOT NULL,
	`quantity` text NOT NULL,
	`unit_price` text NOT NULL,
	`account_id` text NOT NULL,
	`tax_rate_id` text,
	`net_minor` integer NOT NULL,
	`tax_minor` integer NOT NULL,
	FOREIGN KEY (`entity_id`,`document_id`) REFERENCES `documents`(`entity_id`,`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`entity_id`,`account_id`) REFERENCES `accounts`(`entity_id`,`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`entity_id`,`tax_rate_id`) REFERENCES `tax_rates`(`entity_id`,`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `document_lines_position` ON `document_lines` (`document_id`,`position`);--> statement-breakpoint
CREATE TABLE `documents` (
	`id` text PRIMARY KEY NOT NULL,
	`entity_id` text NOT NULL,
	`type` text NOT NULL,
	`status` text DEFAULT 'draft' NOT NULL,
	`number` text,
	`contact_id` text NOT NULL,
	`issue_date` text NOT NULL,
	`due_date` text NOT NULL,
	`currency` text NOT NULL,
	`tax_inclusive` integer NOT NULL,
	`subtotal_minor` integer NOT NULL,
	`tax_minor` integer NOT NULL,
	`total_minor` integer NOT NULL,
	`notes` text,
	`entry_id` text,
	`revision` integer DEFAULT 1 NOT NULL,
	`created_by` text NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`entity_id`) REFERENCES `entities`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`entity_id`,`contact_id`) REFERENCES `contacts`(`entity_id`,`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`entity_id`,`entry_id`) REFERENCES `journal_entries`(`entity_id`,`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "documents_type" CHECK("documents"."type" IN ('invoice', 'bill', 'credit_note', 'vendor_credit')),
	CONSTRAINT "documents_status" CHECK("documents"."status" IN ('draft', 'issued', 'void')),
	CONSTRAINT "documents_total" CHECK("documents"."total_minor" = "documents"."subtotal_minor" + "documents"."tax_minor"),
	CONSTRAINT "documents_due" CHECK("documents"."due_date" >= "documents"."issue_date"),
	CONSTRAINT "documents_issued" CHECK("documents"."status" = 'draft' OR ("documents"."entry_id" IS NOT NULL AND "documents"."total_minor" > 0 AND ("documents"."number" IS NOT NULL OR "documents"."type" IN ('bill', 'vendor_credit'))))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `documents_entry` ON `documents` (`entry_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `documents_sales_number` ON `documents` (`entity_id`,`type`,`number`) WHERE "documents"."type" IN ('invoice', 'credit_note');--> statement-breakpoint
CREATE UNIQUE INDEX `documents_vendor_number` ON `documents` (`entity_id`,`type`,`contact_id`,`number`) WHERE "documents"."type" IN ('bill', 'vendor_credit') AND "documents"."status" <> 'void';--> statement-breakpoint
CREATE INDEX `documents_date` ON `documents` (`entity_id`,`type`,`issue_date`,`id`);--> statement-breakpoint
CREATE UNIQUE INDEX `documents_entity_id` ON `documents` (`entity_id`,`id`);--> statement-breakpoint
ALTER TABLE `entities` ADD `invoice_details` text;