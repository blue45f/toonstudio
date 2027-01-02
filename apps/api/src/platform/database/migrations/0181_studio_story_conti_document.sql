-- 기획 콘티 문서의 프로젝트 단위 서버 저장. 기존 기획 문서 테이블과 같은
-- 모양으로, 문서 규칙은 공유 계약(studio-story-conti-persistence)이 API
-- 경계에서 검사하고 여기서는 리비전 낙관적 동시성과 소유자 분리만 보장한다.
-- 추가형·재실행 안전 migration. 앱 롤백 시 테이블과 문서를 보존한다.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '90s';

CREATE TABLE IF NOT EXISTS public.studio_story_conti_document (
  owner_id text NOT NULL REFERENCES public."user"(id) ON DELETE CASCADE,
  project_id text NOT NULL CHECK (char_length(project_id) BETWEEN 1 AND 160),
  revision integer NOT NULL CHECK (revision >= 1),
  document jsonb NOT NULL CHECK (jsonb_typeof(document) = 'object'),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (owner_id, project_id)
);
CREATE INDEX IF NOT EXISTS studio_story_conti_document_recent_idx
  ON public.studio_story_conti_document (owner_id, updated_at DESC);

REVOKE ALL ON public.studio_story_conti_document FROM PUBLIC;

COMMIT;
