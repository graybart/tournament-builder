ALTER TABLE "bracket_seeds" ADD COLUMN "slot" jsonb;--> statement-breakpoint
ALTER TABLE "courts" ADD COLUMN "stream_url" text;--> statement-breakpoint
ALTER TABLE "divisions" ADD COLUMN "code" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "divisions" ADD COLUMN "court_ids" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "matches" ADD COLUMN "stream_url" text;--> statement-breakpoint
ALTER TABLE "tournaments" ADD COLUMN "about" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "tournaments" ADD COLUMN "logo_url" text DEFAULT '' NOT NULL;