CREATE TYPE "public"."account_role" AS ENUM('owner', 'admin', 'event_admin', 'scorer');--> statement-breakpoint
CREATE TYPE "public"."report_status" AS ENUM('pending', 'applied', 'rejected');--> statement-breakpoint
CREATE TABLE "account_tournaments" (
	"account_id" integer NOT NULL,
	"tournament_id" integer NOT NULL,
	CONSTRAINT "account_tournaments_account_id_tournament_id_pk" PRIMARY KEY("account_id","tournament_id")
);
--> statement-breakpoint
CREATE TABLE "accounts" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "accounts_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"username" text NOT NULL,
	"name" text NOT NULL,
	"password_hash" text NOT NULL,
	"role" "account_role" NOT NULL,
	"tournament_id" integer,
	"disabled" boolean DEFAULT false NOT NULL,
	"session_version" integer DEFAULT 0 NOT NULL,
	"last_login_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "score_reports" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "score_reports_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"tournament_id" integer NOT NULL,
	"match_id" integer NOT NULL,
	"sets" jsonb NOT NULL,
	"reporter" text NOT NULL,
	"via" text NOT NULL,
	"account_id" integer,
	"status" "report_status" DEFAULT 'pending' NOT NULL,
	"decided_by" text,
	"decided_at" timestamp with time zone,
	"at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "matches" ADD COLUMN "report_token" text;--> statement-breakpoint
ALTER TABLE "tournaments" ADD COLUMN "report_password_hash" text;--> statement-breakpoint
ALTER TABLE "tournaments" ADD COLUMN "report_password_version" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "account_tournaments" ADD CONSTRAINT "account_tournaments_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "account_tournaments" ADD CONSTRAINT "account_tournaments_tournament_id_tournaments_id_fk" FOREIGN KEY ("tournament_id") REFERENCES "public"."tournaments"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "accounts" ADD CONSTRAINT "accounts_tournament_id_tournaments_id_fk" FOREIGN KEY ("tournament_id") REFERENCES "public"."tournaments"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "score_reports" ADD CONSTRAINT "score_reports_tournament_id_tournaments_id_fk" FOREIGN KEY ("tournament_id") REFERENCES "public"."tournaments"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "score_reports" ADD CONSTRAINT "score_reports_match_id_matches_id_fk" FOREIGN KEY ("match_id") REFERENCES "public"."matches"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "score_reports" ADD CONSTRAINT "score_reports_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "account_tournaments_tournament_id_index" ON "account_tournaments" USING btree ("tournament_id");--> statement-breakpoint
CREATE UNIQUE INDEX "accounts_username" ON "accounts" USING btree ("username");--> statement-breakpoint
CREATE INDEX "accounts_tournament_id_index" ON "accounts" USING btree ("tournament_id");--> statement-breakpoint
CREATE INDEX "score_reports_tournament_id_status_index" ON "score_reports" USING btree ("tournament_id","status");--> statement-breakpoint
CREATE INDEX "score_reports_match_id_index" ON "score_reports" USING btree ("match_id");--> statement-breakpoint
ALTER TABLE "matches" ADD CONSTRAINT "matches_reportToken_unique" UNIQUE("report_token");