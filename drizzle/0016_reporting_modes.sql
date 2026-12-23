ALTER TYPE "public"."account_role" ADD VALUE 'hub';--> statement-breakpoint
ALTER TABLE "tournaments" ADD COLUMN "report_password_sealed" text;--> statement-breakpoint
ALTER TABLE "tournaments" ADD COLUMN "qr_password_sealed" text;