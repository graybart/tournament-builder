CREATE TABLE "hub_sessions" (
	"tournament_id" integer PRIMARY KEY NOT NULL,
	"client_id" text,
	"account_id" integer,
	"name" text DEFAULT '' NOT NULL,
	"username" text DEFAULT '' NOT NULL,
	"started_at" timestamp with time zone,
	"last_seen_at" timestamp with time zone,
	"kicked_client_id" text,
	"kicked_by" text,
	"info" jsonb
);
--> statement-breakpoint
ALTER TABLE "hub_sessions" ADD CONSTRAINT "hub_sessions_tournament_id_tournaments_id_fk" FOREIGN KEY ("tournament_id") REFERENCES "public"."tournaments"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hub_sessions" ADD CONSTRAINT "hub_sessions_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE set null ON UPDATE no action;