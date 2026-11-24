ALTER TABLE "courts" ADD COLUMN "score_url" text;--> statement-breakpoint
UPDATE "tournaments" t SET "settings" = t."settings"
  || jsonb_build_object('streamLinks', EXISTS (SELECT 1 FROM "courts" c WHERE c."tournament_id" = t."id" AND c."stream_url" IS NOT NULL)
    OR EXISTS (SELECT 1 FROM "matches" m JOIN "stages" s ON s."id" = m."stage_id" JOIN "divisions" d ON d."id" = s."division_id" WHERE d."tournament_id" = t."id" AND m."stream_url" IS NOT NULL))
  || jsonb_build_object('liveScoreboards', EXISTS (SELECT 1 FROM "courts" c WHERE c."tournament_id" = t."id" AND c."board_key" IS NOT NULL));
