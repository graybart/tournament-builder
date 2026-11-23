CREATE TABLE "court_boards" (
	"court_id" integer PRIMARY KEY NOT NULL,
	"tournament_id" integer NOT NULL,
	"state" jsonb NOT NULL,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "courts" ADD COLUMN "board_key" text;--> statement-breakpoint
ALTER TABLE "court_boards" ADD CONSTRAINT "court_boards_court_id_courts_id_fk" FOREIGN KEY ("court_id") REFERENCES "public"."courts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "court_boards" ADD CONSTRAINT "court_boards_tournament_id_tournaments_id_fk" FOREIGN KEY ("tournament_id") REFERENCES "public"."tournaments"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "courts_board_key" ON "courts" USING btree ("board_key");