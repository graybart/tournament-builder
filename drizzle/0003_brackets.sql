ALTER TABLE "bracket_seeds" ADD COLUMN "label" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "bracket_seeds" ADD COLUMN "note" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "matches" ADD COLUMN "work_source" jsonb;--> statement-breakpoint
ALTER TABLE "matches" ADD COLUMN "review_reason" text;