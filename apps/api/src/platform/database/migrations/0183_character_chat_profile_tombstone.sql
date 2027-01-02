-- 캐릭터 챗 프로필 삭제 tombstone. 구본 업로드로 삭제가 되살아나지 않게 막는다.
-- 추가형·재실행 안전 migration. 앱 롤백 시 테이블을 보존한다.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '90s';

CREATE TABLE IF NOT EXISTS public.character_chat_profile_tombstone (
  "ownerId" text NOT NULL REFERENCES public."user"(id) ON DELETE CASCADE,
  "profileId" text NOT NULL,
  "deletedAt" timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY ("ownerId", "profileId")
);
REVOKE ALL ON TABLE public.character_chat_profile_tombstone FROM PUBLIC;

COMMIT;
