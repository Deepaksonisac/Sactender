ALTER TABLE expenses ADD COLUMN paid_to TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE payments ADD COLUMN received_from TEXT NOT NULL DEFAULT '';
