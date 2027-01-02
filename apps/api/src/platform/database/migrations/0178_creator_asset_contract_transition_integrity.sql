-- 공유 Artifact Set 및 License Snapshot 계약의 확정 전이만 강화한다.
-- 이미 봉인되거나 승인된 역사적 증거는 수정·삭제·추정하지 않는다.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '90s';

CREATE FUNCTION public.enforce_creator_asset_single_source_on_seal()
RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER
SET search_path = pg_catalog, public
AS $single_source_seal$
DECLARE
  original_count bigint;
  matching_count bigint;
BEGIN
  IF NEW."state" = 'sealed' AND OLD."state" IS DISTINCT FROM 'sealed' THEN
    -- 0040의 부모 행 잠금이 artifact 갱신과 봉인을 직렬화한다.
    SELECT count(*), count(*) FILTER (WHERE "objectDigest" = NEW."sourceDigest")
      INTO original_count, matching_count
    FROM public."creator_asset_artifact"
    WHERE "artifactSetId" = NEW."id" AND "role" = 'source-original';
    IF original_count <> 1 OR matching_count <> 1 THEN
      RAISE EXCEPTION 'sealed artifact set requires exactly one original matching its source digest'
        USING ERRCODE = '23514', CONSTRAINT = 'creator_asset_artifact_set_single_source';
    END IF;
  END IF;
  RETURN NEW;
END
$single_source_seal$;
CREATE TRIGGER creator_asset_artifact_set_single_source
BEFORE UPDATE ON public."creator_asset_artifact_set"
FOR EACH ROW EXECUTE FUNCTION public.enforce_creator_asset_single_source_on_seal();

CREATE FUNCTION public.enforce_creator_asset_license_approval_capabilities()
RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER
SET search_path = pg_catalog, public
AS $license_approval_capabilities$
DECLARE
  capability_count bigint;
  valid_capabilities boolean;
BEGIN
  IF NEW."reviewState" = 'approved' AND OLD."reviewState" IS DISTINCT FROM 'approved' THEN
    -- CreatorAssetLicenseCapabilitiesSchema의 strict boolean 13개와 정확히 일치해야 한다.
    IF jsonb_typeof(NEW."capabilities") IS DISTINCT FROM 'object' THEN
      RAISE EXCEPTION 'approved license requires the complete boolean capability contract'
        USING ERRCODE = '23514', CONSTRAINT = 'creator_asset_license_approval_capabilities';
    END IF;
    SELECT count(*), coalesce(bool_and(
      key = ANY(ARRAY[
        'commercialWebtoonUse', 'commercialPrintUse', 'videoUse', 'advertisingUse',
        'derivativesAllowed', 'renderedOutputAllowed', 'sourceRedistributionAllowed',
        'teamUseAllowed', 'organizationUseAllowed', 'attributionRequired',
        'shareAlikeRequired', 'aiTrainingAllowed', 'existingWorkSurvives'
      ]::text[]) AND jsonb_typeof(value) = 'boolean'
    ), false) INTO capability_count, valid_capabilities
    FROM jsonb_each(NEW."capabilities");
    IF capability_count <> 13 OR NOT valid_capabilities THEN
      RAISE EXCEPTION 'approved license requires the complete boolean capability contract'
        USING ERRCODE = '23514', CONSTRAINT = 'creator_asset_license_approval_capabilities';
    END IF;
  END IF;
  RETURN NEW;
END
$license_approval_capabilities$;
CREATE TRIGGER creator_asset_license_approval_capabilities
BEFORE UPDATE ON public."creator_asset_license_snapshot"
FOR EACH ROW EXECUTE FUNCTION public.enforce_creator_asset_license_approval_capabilities();

COMMIT;
