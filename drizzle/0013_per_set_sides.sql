ALTER TABLE "matches" ADD COLUMN "home_sides" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "court_boards" DROP COLUMN "home_is_a";