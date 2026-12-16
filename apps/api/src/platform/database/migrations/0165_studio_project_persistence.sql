-- 기획·생성 문서의 프로젝트 단위 서버 저장. 구조 지도, 장면 카드, 단계 파이프라인,
-- 후보 결정, 정체성 앵커 바이블을 계정과 프로젝트 ID를 함께 키로 둔다.
-- 문서 모양과 규칙은 공유 계약(studio-planning-persistence, studio-creation-persistence)이
-- API 경계에서 검사하고, 여기서는 리비전 낙관적 동시성과 소유자 분리만 보장한다.
-- 추가형·재실행 안전 migration. 앱 롤백 시 테이블과 문서를 보존하고 쓰기 경로만 되돌린다.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '90s';

CREATE TABLE IF NOT EXISTS public.studio_story_structure_map (
  owner_id text NOT NULL REFERENCES public."user"(id) ON DELETE CASCADE,
  project_id text NOT NULL CHECK (char_length(project_id) BETWEEN 1 AND 160),
  revision integer NOT NULL CHECK (revision >= 1),
  document jsonb NOT NULL CHECK (jsonb_typeof(document) = 'object'),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (owner_id, project_id)
);
CREATE INDEX IF NOT EXISTS studio_story_structure_map_recent_idx
  ON public.studio_story_structure_map (owner_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS public.studio_scene_card_document (
  owner_id text NOT NULL REFERENCES public."user"(id) ON DELETE CASCADE,
  project_id text NOT NULL CHECK (char_length(project_id) BETWEEN 1 AND 160),
  revision integer NOT NULL CHECK (revision >= 1),
  document jsonb NOT NULL CHECK (jsonb_typeof(document) = 'object'),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (owner_id, project_id)
);
CREATE INDEX IF NOT EXISTS studio_scene_card_document_recent_idx
  ON public.studio_scene_card_document (owner_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS public.studio_story_stage_pipeline (
  owner_id text NOT NULL REFERENCES public."user"(id) ON DELETE CASCADE,
  project_id text NOT NULL CHECK (char_length(project_id) BETWEEN 1 AND 160),
  revision integer NOT NULL CHECK (revision >= 1),
  document jsonb NOT NULL CHECK (jsonb_typeof(document) = 'object'),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (owner_id, project_id)
);
CREATE INDEX IF NOT EXISTS studio_story_stage_pipeline_recent_idx
  ON public.studio_story_stage_pipeline (owner_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS public.studio_candidate_decision_document (
  owner_id text NOT NULL REFERENCES public."user"(id) ON DELETE CASCADE,
  project_id text NOT NULL CHECK (char_length(project_id) BETWEEN 1 AND 160),
  revision integer NOT NULL CHECK (revision >= 1),
  document jsonb NOT NULL CHECK (jsonb_typeof(document) = 'object'),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (owner_id, project_id)
);
CREATE INDEX IF NOT EXISTS studio_candidate_decision_document_recent_idx
  ON public.studio_candidate_decision_document (owner_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS public.studio_identity_anchor_bible (
  owner_id text NOT NULL REFERENCES public."user"(id) ON DELETE CASCADE,
  project_id text NOT NULL CHECK (char_length(project_id) BETWEEN 1 AND 160),
  revision integer NOT NULL CHECK (revision >= 1),
  document jsonb NOT NULL CHECK (jsonb_typeof(document) = 'object'),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (owner_id, project_id)
);
CREATE INDEX IF NOT EXISTS studio_identity_anchor_bible_recent_idx
  ON public.studio_identity_anchor_bible (owner_id, updated_at DESC);

REVOKE ALL ON public.studio_story_structure_map FROM PUBLIC;
REVOKE ALL ON public.studio_scene_card_document FROM PUBLIC;
REVOKE ALL ON public.studio_story_stage_pipeline FROM PUBLIC;
REVOKE ALL ON public.studio_candidate_decision_document FROM PUBLIC;
REVOKE ALL ON public.studio_identity_anchor_bible FROM PUBLIC;

COMMIT;
