-- 기존 리비전의 내용 또는 이력을 다시 쓰지 않고 이후 UPDATE/DELETE를 보호한다.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '90s';

CREATE FUNCTION public.enforce_creator_marketplace_draft_revision_immutable()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public
AS $draft_revision_immutable$
BEGIN
  IF TG_OP = 'DELETE' THEN
    -- 부모 삭제의 FK CASCADE는 부모 행이 이미 삭제된 뒤 실행된다.
    -- 부모가 살아 있는 개별 리비전의 직접 삭제는 언제나 거부한다.
    IF NOT EXISTS (
      SELECT 1 FROM public."creator_marketplace_draft" WHERE "id" = OLD."draftId"
    ) THEN
      RETURN OLD;
    END IF;
  ELSE
    -- 사용자 삭제의 FK SET NULL만 허용한다. 이력 자체의 모든 사실은 보존하며
    -- 사용자가 아직 존재하는 동안 임의로 작성자 연결을 지울 수 없다.
    IF OLD."changedBy" IS NOT NULL AND NEW."changedBy" IS NULL
      AND ROW(NEW."draftId", NEW."revision", NEW."canonicalPayload",
        NEW."payloadHash", NEW."changeReason", NEW."createdAt")
        IS NOT DISTINCT FROM ROW(OLD."draftId", OLD."revision", OLD."canonicalPayload",
          OLD."payloadHash", OLD."changeReason", OLD."createdAt")
      AND NOT EXISTS (
        SELECT 1 FROM public."user" WHERE "id" = OLD."changedBy"
      )
    THEN
      RETURN NEW;
    END IF;
  END IF;

  RAISE EXCEPTION 'marketplace draft revision is append-only while its parent exists'
    USING ERRCODE = '23514', CONSTRAINT = 'creator_marketplace_draft_revision_immutable';
END
$draft_revision_immutable$;
REVOKE ALL ON FUNCTION public.enforce_creator_marketplace_draft_revision_immutable() FROM PUBLIC;
CREATE TRIGGER creator_marketplace_draft_revision_immutable
BEFORE UPDATE OR DELETE ON public."creator_marketplace_draft_revision"
FOR EACH ROW EXECUTE FUNCTION public.enforce_creator_marketplace_draft_revision_immutable();

COMMIT;
