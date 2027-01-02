-- 캐릭터 챗 프로필의 계정 정본. 로컬 프로필을 자동으로 계정에 귀속시키지 않는다.
-- 추가형·재실행 안전 migration. 앱 롤백 시 테이블을 보존하고 쓰기 경로만 이전 코드로 되돌린다.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '90s';

CREATE TABLE IF NOT EXISTS public.character_chat_profile (
  "ownerId" text NOT NULL REFERENCES public."user"(id) ON DELETE CASCADE,
  "profileId" text NOT NULL,
  document jsonb NOT NULL CHECK (jsonb_typeof(document) = 'object'),
  "createdAt" timestamptz NOT NULL DEFAULT clock_timestamp(),
  "updatedAt" timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY ("ownerId", "profileId")
);
REVOKE ALL ON TABLE public.character_chat_profile FROM PUBLIC;

COMMIT;
