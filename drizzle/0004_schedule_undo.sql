CREATE TABLE "schedule_snapshots" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "schedule_snapshots_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"tournament_id" integer NOT NULL,
	"actor" text NOT NULL,
	"label" text NOT NULL,
	"data" jsonb NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "matches" ADD COLUMN "planned_court_id" integer;--> statement-breakpoint
ALTER TABLE "matches" ADD COLUMN "planned_queue_order" integer;--> statement-breakpoint
ALTER TABLE "schedule_snapshots" ADD CONSTRAINT "schedule_snapshots_tournament_id_tournaments_id_fk" FOREIGN KEY ("tournament_id") REFERENCES "public"."tournaments"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "schedule_snapshots_tournament_id_index" ON "schedule_snapshots" USING btree ("tournament_id");--> statement-breakpoint
-- Existing schedules: treat the current placement as the computed one.
UPDATE "matches" SET "planned_court_id" = "court_id", "planned_queue_order" = "queue_order";
