CREATE TABLE business_rules (
  id INTEGER PRIMARY KEY,
  business_categories TEXT NOT NULL DEFAULT '',
  products_services TEXT NOT NULL DEFAULT '',
  operating_locations TEXT NOT NULL DEFAULT '',
  min_tender_value REAL NOT NULL DEFAULT 10000000,
  max_tender_value REAL NOT NULL DEFAULT 0,
  min_net_profit REAL NOT NULL DEFAULT 1500000,
  min_profit_margin REAL NOT NULL DEFAULT 15,
  target_profit_margin REAL NOT NULL DEFAULT 20,
  preferred_profit_margin REAL NOT NULL DEFAULT 25,
  target_annual_profit REAL NOT NULL DEFAULT 0,
  max_cost_overrun_pct REAL NOT NULL DEFAULT 10,
  max_risk_level TEXT NOT NULL DEFAULT 'Medium',
  max_project_duration_months REAL NOT NULL DEFAULT 0,
  max_payment_delay_days REAL NOT NULL DEFAULT 0,
  preferred_departments TEXT NOT NULL DEFAULT '',
  preferred_categories TEXT NOT NULL DEFAULT '',
  preferred_project_types TEXT NOT NULL DEFAULT '',
  preferred_payment_terms TEXT NOT NULL DEFAULT '',
  working_capital REAL NOT NULL DEFAULT 0,
  bg_limit REAL NOT NULL DEFAULT 0,
  emd_budget REAL NOT NULL DEFAULT 0,
  manpower_capacity TEXT NOT NULL DEFAULT '',
  category_rules TEXT NOT NULL DEFAULT '[]',
  department_minimums TEXT NOT NULL DEFAULT '',
  rules_config TEXT NOT NULL DEFAULT '[]'
);
--> statement-breakpoint
CREATE TABLE decision_overrides (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tender_id INTEGER NOT NULL,
  user_name TEXT NOT NULL DEFAULT '',
  user_role TEXT NOT NULL DEFAULT '',
  original_recommendation TEXT NOT NULL DEFAULT '',
  final_decision TEXT NOT NULL DEFAULT '',
  reason TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);
--> statement-breakpoint
ALTER TABLE orders ADD COLUMN tds_deducted REAL NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE orders ADD COLUMN output_gst REAL NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE orders ADD COLUMN recoverable_itc REAL NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE orders ADD COLUMN non_recoverable_gst REAL NOT NULL DEFAULT 0;
--> statement-breakpoint
INSERT INTO business_rules (id, business_categories, products_services, operating_locations, category_rules) VALUES (1, 'IP Video Surveillance, Access Control, Fire Detection & Suppression, Building Management, IT Networking & Wi-Fi, PAGA & PIDS', 'CCTV & Surveillance, Access Control, Fire Alarm Systems, Networking & IT Infrastructure, Automation Projects', 'Jaipur, Rajasthan, Pan-India', '[{"category":"CCTV & Surveillance","minValue":0,"minMargin":15},{"category":"Access Control","minValue":0,"minMargin":15},{"category":"Fire Alarm Systems","minValue":0,"minMargin":15},{"category":"Networking & IT Infrastructure","minValue":0,"minMargin":15},{"category":"Automation Projects","minValue":0,"minMargin":15}]');
