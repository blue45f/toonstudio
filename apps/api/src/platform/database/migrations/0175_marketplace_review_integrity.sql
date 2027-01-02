-- 기존 0039 migration을 수정하지 않고 공개 상태의 사유와 승인된 초안의 내용 무결성을 보강한다.
-- 과거 사유가 없는 레코드는 임의 추정으로 변경하지 않는다.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '90s';

ALTER TABLE public."creator_marketplace_release_availability"
  DROP CONSTRAINT "creator_marketplace_release_availability_reason_check",
  ADD CONSTRAINT "creator_marketplace_release_availability_reason_check"
    CHECK (("state" = 'active' AND "reasonCode" IS NULL)
      OR ("state" <> 'active' AND "reasonCode" IS NOT NULL
        AND length("reasonCode") BETWEEN 1 AND 120)) NOT VALID;

-- 정상 레코드만 있는 환경에서는 즉시 검증한다. 불완전한 과거 증거가 있으면
-- 새 INSERT/UPDATE 보호는 유지하고 별도 감사 후 확인된 원래 사유로만 복구한다.
DO $availability_reason_validation$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public."creator_marketplace_release_availability"
    WHERE "state" <> 'active' AND "reasonCode" IS NULL
  ) THEN
    ALTER TABLE public."creator_marketplace_release_availability"
      VALIDATE CONSTRAINT "creator_marketplace_release_availability_reason_check";
  ELSE
    RAISE WARNING 'Existing marketplace availability reasons require evidence reconciliation before constraint validation';
  END IF;
END
$availability_reason_validation$;

CREATE FUNCTION public.enforce_creator_marketplace_draft_reviewed_content()
RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER
SET search_path = pg_catalog, public
AS $draft_reviewed_content$
BEGIN
  -- 승인된 내용은 발행 과정의 상태·리비전·시각과 독립적으로 보존한다.
  -- 수정 요청으로 돌아가는 전이는 기존 상태 머신이 제어하며, 수정 결과는 재심사한다.
  IF OLD."state" IN ('approved', 'publishing')
    AND NEW."state" IN ('approved', 'publishing', 'published')
    AND ROW(
      NEW."baseReleaseId", NEW."name", NEW."description", NEW."tags", NEW."accessModel",
      NEW."artifactSetId", NEW."licenseSnapshotId"
    ) IS DISTINCT FROM ROW(
      OLD."baseReleaseId", OLD."name", OLD."description", OLD."tags", OLD."accessModel",
      OLD."artifactSetId", OLD."licenseSnapshotId"
    )
  THEN
    RAISE EXCEPTION 'approved marketplace content must return to review before it changes'
      USING ERRCODE = '23514', CONSTRAINT = 'creator_marketplace_draft_reviewed_content_immutable';
  END IF;
  RETURN NEW;
END
$draft_reviewed_content$;
CREATE TRIGGER creator_marketplace_draft_reviewed_content
BEFORE UPDATE ON public."creator_marketplace_draft"
FOR EACH ROW EXECUTE FUNCTION public.enforce_creator_marketplace_draft_reviewed_content();

COMMIT;
