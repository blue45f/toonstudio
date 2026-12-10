-- 후기 위치와 별도의 불변 감사 원장. 평점/숨김 상태는 수정하지 않는다.
CREATE TABLE IF NOT EXISTS public.creator_marketplace_review_curation (
  "reviewId" text PRIMARY KEY REFERENCES public.review("id") ON DELETE CASCADE,
  "placement" text NOT NULL,
  "revision" integer NOT NULL,
  "reason" text NOT NULL,
  "updatedBy" text NOT NULL,
  "updatedAt" timestamptz(3) NOT NULL DEFAULT now(),
  CONSTRAINT market_review_curation_placement_check CHECK ("placement" IN ('featured','normal','deprioritized')),
  CONSTRAINT market_review_curation_revision_check CHECK ("revision" >= 1),
  CONSTRAINT market_review_curation_reason_check CHECK (char_length("reason") BETWEEN 1 AND 1000 AND "reason" !~ '^[[:space:]]*$'),
  CONSTRAINT market_review_curation_actor_check CHECK (char_length("updatedBy") BETWEEN 1 AND 200)
);

-- 후기나 처리자 삭제가 당시 결정을 지우지 않도록 의도적으로 FK가 없다.
CREATE TABLE IF NOT EXISTS public.creator_marketplace_review_curation_audit (
  "id" text PRIMARY KEY,
  "reviewId" text NOT NULL,
  "titleId" text NOT NULL,
  "previousPlacement" text NOT NULL,
  "placement" text NOT NULL,
  "previousRevision" integer NOT NULL,
  "revision" integer NOT NULL,
  "actorId" text NOT NULL,
  "reason" text NOT NULL,
  "createdAt" timestamptz(3) NOT NULL DEFAULT now(),
  CONSTRAINT market_review_curation_audit_revision_unique UNIQUE ("reviewId", "revision"),
  CONSTRAINT market_review_curation_audit_placement_check CHECK ("placement" IN ('featured','normal','deprioritized') AND "previousPlacement" IN ('featured','normal','deprioritized')),
  CONSTRAINT market_review_curation_audit_revision_check CHECK ("previousRevision" >= 0 AND "previousRevision" < 2147483647 AND "revision" = "previousRevision" + 1),
  CONSTRAINT market_review_curation_audit_initial_check CHECK ("previousRevision" <> 0 OR "previousPlacement" = 'normal'),
  CONSTRAINT market_review_curation_audit_scope_check CHECK (char_length("reviewId") BETWEEN 1 AND 200 AND "titleId" LIKE 'toonspectrum:market-package:%'),
  CONSTRAINT market_review_curation_audit_reason_check CHECK (char_length("reason") BETWEEN 1 AND 1000 AND "reason" !~ '^[[:space:]]*$'),
  CONSTRAINT market_review_curation_audit_actor_check CHECK (char_length("actorId") BETWEEN 1 AND 200)
);
CREATE INDEX IF NOT EXISTS idx_market_review_curation_audit_actor_created
  ON public.creator_marketplace_review_curation_audit ("actorId", "createdAt");

CREATE OR REPLACE FUNCTION public.market_review_curation_audit_immutable_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, public AS $curation_guard$
BEGIN
  RAISE EXCEPTION 'marketplace review curation audit is append-only' USING ERRCODE = '55000';
END
$curation_guard$;

DO $curation_trigger$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_trigger
    WHERE tgrelid = 'public.creator_marketplace_review_curation_audit'::regclass
      AND tgname = 'market_review_curation_audit_immutable'
  ) THEN
    CREATE TRIGGER market_review_curation_audit_immutable
      BEFORE UPDATE OR DELETE OR TRUNCATE ON public.creator_marketplace_review_curation_audit
      FOR EACH STATEMENT EXECUTE FUNCTION public.market_review_curation_audit_immutable_guard();
  END IF;
END
$curation_trigger$;

-- API에서 실제 관리자 권한을 검사한다. 공개 응답에 사유/처리자/이력을 제공하지 않는다.
ALTER TABLE public.creator_marketplace_review_curation ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.creator_marketplace_review_curation_audit ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.creator_marketplace_review_curation, public.creator_marketplace_review_curation_audit FROM PUBLIC;
REVOKE ALL ON FUNCTION public.market_review_curation_audit_immutable_guard() FROM PUBLIC;
DO $curation_acl$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON TABLE public.creator_marketplace_review_curation, public.creator_marketplace_review_curation_audit FROM anon;
    REVOKE ALL ON FUNCTION public.market_review_curation_audit_immutable_guard() FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON TABLE public.creator_marketplace_review_curation, public.creator_marketplace_review_curation_audit FROM authenticated;
    REVOKE ALL ON FUNCTION public.market_review_curation_audit_immutable_guard() FROM authenticated;
  END IF;
END
$curation_acl$;
