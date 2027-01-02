-- 기획 콘티 이미지 외부화의 프로젝트 이름공간 참조 원장.
-- 실제 바이트는 내용 주소 오브젝트 스토리지에 두고, 여기서는 소유자·
-- 프로젝트별 참조 행만 관리한다. 같은 digest라도 이름공간이 다르면
-- 행이 따로 있어, 한 프로젝트의 정리가 다른 프로젝트 참조를 끊지
-- 않는다. provider_id는 업로드 시점의 저장 제공자를 기록해 라우팅이
-- 바뀌어도 서명 읽기와 삭제가 원래 객체를 찾게 한다.
-- 추가형·재실행 안전 migration. 앱 롤백 시 테이블과 행을 보존한다.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '90s';
SET LOCAL search_path = public, pg_catalog;

CREATE TABLE IF NOT EXISTS public.studio_story_conti_image (
  owner_id text NOT NULL REFERENCES public."user"(id) ON DELETE CASCADE,
  project_id text NOT NULL CHECK (char_length(project_id) BETWEEN 1 AND 160),
  digest text NOT NULL CHECK (digest ~ '^sha256:[a-f0-9]{64}$'),
  content_type text NOT NULL
    CHECK (content_type IN ('image/png', 'image/jpeg', 'image/webp')),
  byte_length bigint NOT NULL CHECK (byte_length BETWEEN 1 AND 16777216),
  provider_id text
    CHECK (provider_id IS NULL
      OR provider_id IN ('supabase', 'cloudflare-r2', 'backblaze-b2')),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  last_referenced_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (owner_id, project_id, digest)
);
CREATE INDEX IF NOT EXISTS studio_story_conti_image_digest_idx
  ON public.studio_story_conti_image (digest);
CREATE INDEX IF NOT EXISTS studio_story_conti_image_sweep_idx
  ON public.studio_story_conti_image (last_referenced_at);

REVOKE ALL ON public.studio_story_conti_image FROM PUBLIC;

COMMIT;
