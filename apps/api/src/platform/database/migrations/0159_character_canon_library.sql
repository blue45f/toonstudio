-- 개인 캐릭터 자료실의 계정 정본. 기존 기기 자료를 자동으로 계정에 귀속시키지 않는다.
-- 추가형·재실행 안전 migration. 앱 롤백 시 테이블을 보존하고 쓰기 경로만 이전 코드로 되돌린다.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '90s';

CREATE TABLE IF NOT EXISTS public.character_canon_library (
  "ownerId" text PRIMARY KEY REFERENCES public."user"(id) ON DELETE CASCADE,
  revision integer NOT NULL CHECK (revision >= 1),
  document jsonb NOT NULL CHECK (jsonb_typeof(document) = 'object'),
  "createdAt" timestamptz NOT NULL DEFAULT clock_timestamp(),
  "updatedAt" timestamptz NOT NULL DEFAULT clock_timestamp()
);
REVOKE ALL ON TABLE public.character_canon_library FROM PUBLIC;

COMMIT;
