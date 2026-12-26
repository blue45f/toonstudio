-- 3D 생성 저장소의 정식 배포 스키마. 이전 보조 스키마 SQL과 동일한 테이블·제약을 보존한다.
-- 작업 최초 사용 경로는 읽기 전용 스키마 확인만 수행하므로 신규 DB에도 배포 전에 준비한다.
-- 재실행은 기존 데이터와 인덱스를 유지한다. 앱 복구 시에도 저장소는 삭제하지 않는다.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '90s';

CREATE TABLE IF NOT EXISTS public.studio_3d_generation_jobs (
  job_id text PRIMARY KEY,
  user_id text NOT NULL,
  idempotency_key_hash text NOT NULL,
  generation integer NOT NULL,
  state text NOT NULL,
  created_at_ms bigint NOT NULL,
  updated_at_ms bigint NOT NULL,
  record_json jsonb NOT NULL,
  UNIQUE (user_id, idempotency_key_hash)
);
CREATE INDEX IF NOT EXISTS studio_3d_generation_jobs_user_created_idx
  ON public.studio_3d_generation_jobs (user_id, created_at_ms DESC);

CREATE TABLE IF NOT EXISTS public.studio_3d_generation_artifacts (
  revision_id text PRIMARY KEY,
  source_job_id text NOT NULL REFERENCES public.studio_3d_generation_jobs(job_id) ON DELETE RESTRICT,
  content_hash_sha256 text NOT NULL,
  byte_length bigint NOT NULL,
  mime_type text NOT NULL,
  object_key text NOT NULL,
  revision_json jsonb NOT NULL,
  artifact_bytes bytea NOT NULL,
  created_at_ms bigint NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS studio_3d_generation_artifacts_hash_idx
  ON public.studio_3d_generation_artifacts (content_hash_sha256);

CREATE TABLE IF NOT EXISTS public.studio_3d_generation_provider_identities (
  job_id text PRIMARY KEY,
  sealed_identity text NOT NULL,
  updated_at_ms bigint NOT NULL
);

REVOKE ALL ON TABLE public.studio_3d_generation_jobs,
  public.studio_3d_generation_artifacts, public.studio_3d_generation_provider_identities FROM PUBLIC;

COMMIT;
