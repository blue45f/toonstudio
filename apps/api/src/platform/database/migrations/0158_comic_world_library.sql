-- 개인 세계관 자료실의 계정 정본. 캐릭터 자료실·회차별 바이블과 별도로 보관한다.
-- 추가형·재실행 안전 migration. 앱 롤백 시 데이터를 지우지 않고 이전 쓰기 경로를 유지한다.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '90s';

CREATE TABLE IF NOT EXISTS public.comic_world_library (
  "ownerId" text PRIMARY KEY REFERENCES public."user"(id) ON DELETE CASCADE,
  revision integer NOT NULL CHECK (revision >= 1),
  document jsonb NOT NULL CHECK (jsonb_typeof(document) = 'object'),
  "createdAt" timestamptz NOT NULL DEFAULT clock_timestamp(),
  "updatedAt" timestamptz NOT NULL DEFAULT clock_timestamp()
);
REVOKE ALL ON TABLE public.comic_world_library FROM PUBLIC;

COMMIT;
