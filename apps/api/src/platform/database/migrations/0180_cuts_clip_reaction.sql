-- 컷츠 조회·좋아요의 서버 정본. 클립 자체는 아직 로컬 전용이라 clipId에
-- FK를 걸지 않고 길이·문자셋만 검증한다. 조회·좋아요 모두 회원당 한 번만
-- 세며, 상태 설정형 요청이라 큐 재전송에도 멱등하다.
-- 추가형·재실행 안전 migration. 앱 롤백 시 테이블을 보존한다.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '90s';

CREATE TABLE IF NOT EXISTS public.cuts_clip_like (
  "clipId" text NOT NULL CHECK ("clipId" ~ '^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$'),
  "userId" text NOT NULL REFERENCES public."user"(id) ON DELETE CASCADE,
  "createdAt" timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY ("clipId", "userId")
);
CREATE INDEX IF NOT EXISTS idx_cuts_clip_like_user
  ON public.cuts_clip_like ("userId", "createdAt");
REVOKE ALL ON TABLE public.cuts_clip_like FROM PUBLIC;

CREATE TABLE IF NOT EXISTS public.cuts_clip_view (
  "clipId" text NOT NULL CHECK ("clipId" ~ '^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$'),
  "userId" text NOT NULL REFERENCES public."user"(id) ON DELETE CASCADE,
  "createdAt" timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY ("clipId", "userId")
);
CREATE INDEX IF NOT EXISTS idx_cuts_clip_view_user
  ON public.cuts_clip_view ("userId", "createdAt");
REVOKE ALL ON TABLE public.cuts_clip_view FROM PUBLIC;

COMMIT;
