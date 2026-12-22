ALTER TABLE `boq_items` ADD COLUMN `category` text DEFAULT 'Main' NOT NULL;
--> statement-breakpoint
ALTER TABLE `boq_items` ADD COLUMN `sheet_name` text DEFAULT '' NOT NULL;
--> statement-breakpoint
ALTER TABLE `boq_items` ADD COLUMN `remarks` text DEFAULT '' NOT NULL;
--> statement-breakpoint
ALTER TABLE `costings` ADD COLUMN `civil` real DEFAULT 0 NOT NULL;
--> statement-breakpoint
ALTER TABLE `costings` ADD COLUMN `electrical` real DEFAULT 0 NOT NULL;
--> statement-breakpoint
ALTER TABLE `costings` ADD COLUMN `engineering` real DEFAULT 0 NOT NULL;
--> statement-breakpoint
ALTER TABLE `securities` ADD COLUMN `beneficiary` text DEFAULT '' NOT NULL;
--> statement-breakpoint
ALTER TABLE `securities` ADD COLUMN `bank_details` text DEFAULT '' NOT NULL;
--> statement-breakpoint
ALTER TABLE `documents` ADD COLUMN `mandatory` integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
ALTER TABLE `documents` ADD COLUMN `uploaded_by` text DEFAULT '' NOT NULL;
--> statement-breakpoint
ALTER TABLE `documents` ADD COLUMN `ai_status` text DEFAULT '' NOT NULL;
--> statement-breakpoint
ALTER TABLE `documents` ADD COLUMN `version` integer DEFAULT 1 NOT NULL;
--> statement-breakpoint
CREATE TABLE `tasks` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`tender_id` integer NOT NULL,
	`title` text NOT NULL,
	`department` text DEFAULT '' NOT NULL,
	`assignee` text DEFAULT '' NOT NULL,
	`priority` text DEFAULT 'Medium' NOT NULL,
	`start_date` text DEFAULT '' NOT NULL,
	`due_date` text DEFAULT '' NOT NULL,
	`status` text DEFAULT 'Pending' NOT NULL,
	`remarks` text DEFAULT '' NOT NULL,
	`approval_status` text DEFAULT 'Not Required' NOT NULL,
	`auto_generated` integer DEFAULT 0 NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `vendors` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text NOT NULL,
	`company` text DEFAULT '' NOT NULL,
	`contact_person` text DEFAULT '' NOT NULL,
	`phone` text DEFAULT '' NOT NULL,
	`email` text DEFAULT '' NOT NULL,
	`gstin` text DEFAULT '' NOT NULL,
	`kind` text DEFAULT 'Distributor' NOT NULL,
	`product_category` text DEFAULT '' NOT NULL,
	`brand` text DEFAULT '' NOT NULL,
	`make_model` text DEFAULT '' NOT NULL,
	`purchase_rate` real DEFAULT 0 NOT NULL,
	`quote_validity` text DEFAULT '' NOT NULL,
	`lead_time` text DEFAULT '' NOT NULL,
	`payment_terms` text DEFAULT '' NOT NULL,
	`warranty` text DEFAULT '' NOT NULL,
	`history` text DEFAULT '' NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `compliance_items` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`tender_id` integer NOT NULL,
	`category` text DEFAULT 'Other' NOT NULL,
	`parameter` text DEFAULT '' NOT NULL,
	`requirement` text DEFAULT '' NOT NULL,
	`offered` text DEFAULT '' NOT NULL,
	`status` text DEFAULT 'VERIFICATION REQUIRED' NOT NULL,
	`evidence` text DEFAULT '' NOT NULL,
	`page_ref` text DEFAULT '' NOT NULL,
	`remarks` text DEFAULT '' NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `milestones` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`order_id` integer NOT NULL,
	`name` text NOT NULL,
	`status` text DEFAULT 'Pending' NOT NULL,
	`due_date` text DEFAULT '' NOT NULL,
	`completed_date` text DEFAULT '' NOT NULL,
	`progress` integer DEFAULT 0 NOT NULL,
	`remarks` text DEFAULT '' NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `amc_records` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`order_id` integer NOT NULL,
	`kind` text DEFAULT 'AMC' NOT NULL,
	`period_label` text DEFAULT '' NOT NULL,
	`start_date` text DEFAULT '' NOT NULL,
	`end_date` text DEFAULT '' NOT NULL,
	`amount` real DEFAULT 0 NOT NULL,
	`expense` real DEFAULT 0 NOT NULL,
	`payment_pending` real DEFAULT 0 NOT NULL,
	`status` text DEFAULT 'Active' NOT NULL,
	`remarks` text DEFAULT '' NOT NULL,
	`created_at` integer NOT NULL
);
