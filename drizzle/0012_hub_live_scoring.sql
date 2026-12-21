CREATE TABLE "court_alerts" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "court_alerts_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"tournament_id" integer NOT NULL,
	"court_id" integer,
	"match_id" integer,
	"kind" text NOT NULL,
	"key" text NOT NULL,
	"message" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"resolved_at" timestamp with time zone,
	"dismissed_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "court_score_events" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "court_score_events_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"tournament_id" integer NOT NULL,
	"court_id" integer NOT NULL,
	"match_id" integer,
	"key" text NOT NULL,
	"home" integer NOT NULL,
	"away" integer NOT NULL,
	"set" integer,
	"hs" integer,
	"as" integer,
	"at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "court_boards" ADD COLUMN "match_id" integer;--> statement-breakpoint
ALTER TABLE "court_boards" ADD COLUMN "match_pinned" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "court_boards" ADD COLUMN "home_is_a" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "court_boards" ADD COLUMN "boot" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "court_boards" ADD COLUMN "reboot_id" text;--> statement-breakpoint
ALTER TABLE "court_boards" ADD COLUMN "raw" jsonb;--> statement-breakpoint
ALTER TABLE "court_boards" ADD COLUMN "rssi" integer;--> statement-breakpoint
ALTER TABLE "court_boards" ADD COLUMN "hops" integer;--> statement-breakpoint
ALTER TABLE "court_boards" ADD COLUMN "derived" jsonb;--> statement-breakpoint
ALTER TABLE "courts" ADD COLUMN "hub_court" integer;--> statement-breakpoint
ALTER TABLE "court_alerts" ADD CONSTRAINT "court_alerts_tournament_id_tournaments_id_fk" FOREIGN KEY ("tournament_id") REFERENCES "public"."tournaments"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "court_alerts" ADD CONSTRAINT "court_alerts_court_id_courts_id_fk" FOREIGN KEY ("court_id") REFERENCES "public"."courts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "court_alerts" ADD CONSTRAINT "court_alerts_match_id_matches_id_fk" FOREIGN KEY ("match_id") REFERENCES "public"."matches"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "court_score_events" ADD CONSTRAINT "court_score_events_tournament_id_tournaments_id_fk" FOREIGN KEY ("tournament_id") REFERENCES "public"."tournaments"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "court_score_events" ADD CONSTRAINT "court_score_events_court_id_courts_id_fk" FOREIGN KEY ("court_id") REFERENCES "public"."courts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "court_score_events" ADD CONSTRAINT "court_score_events_match_id_matches_id_fk" FOREIGN KEY ("match_id") REFERENCES "public"."matches"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "court_alerts_key" ON "court_alerts" USING btree ("tournament_id","key");--> statement-breakpoint
CREATE INDEX "court_alerts_tournament_id_index" ON "court_alerts" USING btree ("tournament_id");--> statement-breakpoint
CREATE UNIQUE INDEX "court_score_events_key" ON "court_score_events" USING btree ("court_id","key");--> statement-breakpoint
CREATE INDEX "court_score_events_match_id_index" ON "court_score_events" USING btree ("match_id");--> statement-breakpoint
CREATE INDEX "court_score_events_tournament_id_index" ON "court_score_events" USING btree ("tournament_id");--> statement-breakpoint
ALTER TABLE "court_boards" ADD CONSTRAINT "court_boards_match_id_matches_id_fk" FOREIGN KEY ("match_id") REFERENCES "public"."matches"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "courts_hub_court" ON "courts" USING btree ("tournament_id","hub_court");