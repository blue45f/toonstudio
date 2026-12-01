-- Studio AI usage ledger: record free-pool image generation.
-- POST /studio-ai/images lets a signed-in user without a personal image key
-- generate one image through the reviewed free pool (Cloudflare Workers AI
-- FLUX.1-schnell, or FLUX.2 klein 4B with character references). The API counts
-- today's image rows per user and service-wide to enforce the daily image
-- limits, and refuses to open the route until this task value is accepted here
-- (fail-closed).
-- Additive only: the task check gains one value and a lookup index is added.
-- No column, default or existing value changes.

BEGIN;

SET LOCAL search_path = public, pg_catalog;

ALTER TABLE "studio_ai_usage_ledger"
  DROP CONSTRAINT IF EXISTS "studio_ai_usage_task_check";

ALTER TABLE "studio_ai_usage_ledger"
  ADD CONSTRAINT "studio_ai_usage_task_check"
  CHECK ("task" IN ('assistant', 'composition', 'scenario', 'translation', 'dialogue', 'palette', 'image'))
  NOT VALID;

ALTER TABLE "studio_ai_usage_ledger"
  VALIDATE CONSTRAINT "studio_ai_usage_task_check";

CREATE INDEX IF NOT EXISTS "idx_studio_ai_usage_task_started"
  ON "studio_ai_usage_ledger" ("task", "startedAt");

COMMIT;
