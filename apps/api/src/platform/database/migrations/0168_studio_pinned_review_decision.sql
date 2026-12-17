-- 게스트 승인 링크의 승인·수정 요청 결정 기록. 고정 공유본에 붙는
-- 불변 기록이며, 결정 당시 버전 지문을 함께 남겨 어느 버전을 승인했는지
-- 나중에 확인할 수 있게 한다. 추가형·재실행 안전 migration.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '90s';

CREATE TABLE IF NOT EXISTS public.studio_pinned_review_decision (
  "shareId" text NOT NULL REFERENCES public.studio_pinned_review_share(id) ON DELETE CASCADE,
  id text NOT NULL,
  "requestHash" text NOT NULL,
  content jsonb NOT NULL,
  "revisionFingerprint" text NOT NULL,
  "createdAt" timestamptz NOT NULL,
  CONSTRAINT studio_pinned_review_decision_pkey PRIMARY KEY ("shareId", id),
  CONSTRAINT studio_pinned_review_decision_hash CHECK ("requestHash" ~ '^[0-9a-f]{64}$' AND "revisionFingerprint" ~ '^[0-9a-f]{64}$'),
  CONSTRAINT studio_pinned_review_decision_payload CHECK (jsonb_typeof(content) = 'object' AND octet_length(content::text) <= 24000)
);
CREATE INDEX IF NOT EXISTS idx_studio_pinned_review_decision_time
  ON public.studio_pinned_review_decision ("shareId", "createdAt");

CREATE OR REPLACE FUNCTION public.studio_pinned_review_decision_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'pinned review decision is immutable'; END $$;
DROP TRIGGER IF EXISTS studio_pinned_review_decision_immutable_update ON public.studio_pinned_review_decision;
CREATE TRIGGER studio_pinned_review_decision_immutable_update BEFORE UPDATE ON public.studio_pinned_review_decision
  FOR EACH ROW EXECUTE FUNCTION public.studio_pinned_review_decision_immutable();

REVOKE ALL ON public.studio_pinned_review_decision FROM PUBLIC;

COMMIT;
