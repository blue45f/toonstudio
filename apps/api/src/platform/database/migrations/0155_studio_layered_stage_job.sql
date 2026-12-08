-- 영역·캐릭터 이미지 생성의 소유자 전용 결과 journal. 기존 테이블/결제 정책은 변경하지 않는다.
-- 요청 본문·원고·참조 이미지는 저장하지 않고 해시와 생성 결과만 재시도에 재사용한다.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '90s';

CREATE TABLE IF NOT EXISTS public.studio_layered_stage_job (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES public."user"(id) ON DELETE CASCADE,
  key_hash TEXT NOT NULL CHECK (key_hash ~ '^[0-9a-f]{64}$'),
  request_hash TEXT NOT NULL CHECK (request_hash ~ '^[0-9a-f]{64}$'),
  payload JSONB NOT NULL CHECK (jsonb_typeof(payload) = 'object'),
  claim_token TEXT,
  claim_until TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (user_id, key_hash),
  CHECK ((claim_token IS NULL) = (claim_until IS NULL))
);
CREATE INDEX IF NOT EXISTS studio_layered_stage_job_user_updated
  ON public.studio_layered_stage_job (user_id, updated_at DESC);
REVOKE ALL ON TABLE public.studio_layered_stage_job FROM PUBLIC;

COMMIT;
