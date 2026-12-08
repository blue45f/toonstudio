-- 시나리오 원고는 계정과 프로젝트 ID를 함께 키로 사용한다. 기존 Studio 아티팩트 형식을 변경하지 않는다.
-- 추가형 migration이며 재실행해도 원고·리비전·실행 영수증을 보존한다.
-- 복구 시 이전 앱으로 되돌리더라도 테이블과 원고를 삭제하지 않는다.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '90s';

CREATE TABLE IF NOT EXISTS public.studio_scenario_project (
  user_id text NOT NULL REFERENCES public."user"(id) ON DELETE CASCADE,
  project_id text NOT NULL,
  revision bigint NOT NULL CHECK (revision >= 1),
  graph jsonb NOT NULL CHECK (jsonb_typeof(graph) = 'object'),
  graph_hash text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (user_id, project_id)
);
CREATE INDEX IF NOT EXISTS studio_scenario_project_recent_idx ON public.studio_scenario_project (user_id, updated_at DESC);
CREATE TABLE IF NOT EXISTS public.studio_scenario_dispatch (
  id text PRIMARY KEY,
  user_id text NOT NULL,
  project_id text NOT NULL,
  project_revision bigint NOT NULL,
  key_hash text NOT NULL,
  request_hash text NOT NULL,
  state text NOT NULL CHECK (state IN ('submitting', 'accepted', 'unknown')),
  prompt_id text,
  origin text,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (user_id, key_hash),
  FOREIGN KEY (user_id, project_id) REFERENCES public.studio_scenario_project(user_id, project_id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS studio_scenario_dispatch_recent_idx ON public.studio_scenario_dispatch (user_id, created_at DESC);
REVOKE ALL ON public.studio_scenario_project FROM PUBLIC;
REVOKE ALL ON public.studio_scenario_dispatch FROM PUBLIC;

COMMIT;
