ALTER TABLE orders ADD COLUMN delivery_date TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE orders ADD COLUMN warranty_end_date TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE bids ADD COLUMN result_date TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE payments ADD COLUMN mode TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE expenses ADD COLUMN mode TEXT NOT NULL DEFAULT '';
