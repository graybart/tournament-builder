CREATE TABLE "site_settings" (
	"id" integer PRIMARY KEY DEFAULT 1 NOT NULL,
	"settings" jsonb NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
DROP INDEX "one_active_tournament";--> statement-breakpoint
ALTER TABLE "matches" ADD COLUMN "minutes" integer;--> statement-breakpoint
CREATE INDEX "tournaments_active" ON "tournaments" USING btree ("is_active");--> statement-breakpoint
INSERT INTO "site_settings" ("id", "settings") SELECT 1, jsonb_build_object('defaultMatchMinutes', COALESCE((SELECT (settings->>'defaultMatchMinutes')::int FROM tournaments ORDER BY is_active DESC, id DESC LIMIT 1), 50), 'staleAfterMinutes', COALESCE((SELECT (settings->>'staleAfterMinutes')::int FROM tournaments ORDER BY is_active DESC, id DESC LIMIT 1), 3)) ON CONFLICT DO NOTHING;
