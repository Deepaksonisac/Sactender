ALTER TABLE boq_items ADD COLUMN gst_rate REAL NOT NULL DEFAULT 18;
--> statement-breakpoint
ALTER TABLE costings ADD COLUMN site_name TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE costings ADD COLUMN travel_stay REAL NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE costings ADD COLUMN testing_commissioning REAL NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE costings ADD COLUMN advance_pct REAL NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE costings ADD COLUMN override_reason TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE business_rules ADD COLUMN default_transport_pct REAL NOT NULL DEFAULT 2;
--> statement-breakpoint
ALTER TABLE business_rules ADD COLUMN default_installation_pct REAL NOT NULL DEFAULT 5;
--> statement-breakpoint
ALTER TABLE business_rules ADD COLUMN default_labour_pct REAL NOT NULL DEFAULT 3;
--> statement-breakpoint
ALTER TABLE business_rules ADD COLUMN default_other_pct REAL NOT NULL DEFAULT 2;
--> statement-breakpoint
ALTER TABLE business_rules ADD COLUMN default_contingency_pct REAL NOT NULL DEFAULT 3;
--> statement-breakpoint
CREATE TABLE site_costs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tender_id INTEGER NOT NULL,
  name TEXT NOT NULL DEFAULT '',
  amount REAL NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
