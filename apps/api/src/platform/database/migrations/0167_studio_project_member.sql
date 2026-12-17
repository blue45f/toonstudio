-- 팀 공유 프로젝트 멤버. 프로젝트 문서(0165)의 이름공간은 소유자 계정과
-- 프로젝트 ID 쌍이므로, 멤버 행도 같은 쌍에 붙는다. 소유자 본인은 행으로
-- 복제하지 않는다. 역할은 편집·검토·게스트만 부여할 수 있고, 게스트는
-- 만료 시각을 둘 수 있다. 추가형·재실행 안전 migration이며 앱 롤백 시
-- 테이블과 멤버 행을 보존하고 권한 판정 경로만 되돌린다.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '90s';

CREATE TABLE IF NOT EXISTS public.studio_project_member (
  owner_id text NOT NULL REFERENCES public."user"(id) ON DELETE CASCADE,
  project_id text NOT NULL CHECK (char_length(project_id) BETWEEN 1 AND 160),
  user_id text NOT NULL REFERENCES public."user"(id) ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('editor', 'reviewer', 'guest')),
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'active', 'declined', 'revoked')),
  invited_by text REFERENCES public."user"(id) ON DELETE SET NULL,
  expires_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (owner_id, project_id, user_id),
  CHECK (owner_id <> user_id),
  CHECK (expires_at IS NULL OR role = 'guest')
);
CREATE INDEX IF NOT EXISTS studio_project_member_user_idx
  ON public.studio_project_member (user_id, status, updated_at DESC);
CREATE INDEX IF NOT EXISTS studio_project_member_project_idx
  ON public.studio_project_member (owner_id, project_id, status);

REVOKE ALL ON public.studio_project_member FROM PUBLIC;

COMMIT;
