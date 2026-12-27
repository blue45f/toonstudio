-- 분기형 멀티 시나리오 그래프 서버 저장(추가형·재실행 안전).
-- 기존 studio_scenario_project(노드/ComfyUI dispatch 용)와 완전히 분리한다.
-- 공개(public) 그래프는 전역 graph_id 유일 부분 인덱스로 비인증 독자 리더 조회를 모호성 없이 보장한다.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '90s';

CREATE TABLE IF NOT EXISTS public.studio_branching_graph (
  user_id text NOT NULL REFERENCES public."user"(id) ON DELETE CASCADE,
  graph_id text NOT NULL,
  work_id text,
  title text NOT NULL,
  revision bigint NOT NULL CHECK (revision >= 1),
  graph_version text NOT NULL,
  graph jsonb NOT NULL CHECK (jsonb_typeof(graph) = 'object'),
  graph_bytes integer NOT NULL CHECK (graph_bytes > 0 AND graph_bytes <= 1048576),
  visibility text NOT NULL DEFAULT 'private' CHECK (visibility IN ('private', 'unlisted', 'public')),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (user_id, graph_id)
);

CREATE INDEX IF NOT EXISTS studio_branching_graph_recent_idx
  ON public.studio_branching_graph (user_id, updated_at DESC);

CREATE INDEX IF NOT EXISTS studio_branching_graph_work_idx
  ON public.studio_branching_graph (user_id, work_id)
  WHERE work_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS studio_branching_graph_public_id_uidx
  ON public.studio_branching_graph (graph_id)
  WHERE visibility = 'public';

REVOKE ALL ON public.studio_branching_graph FROM PUBLIC;

COMMIT;
