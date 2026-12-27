-- 작업방 BYOK(자체 AI 키) 정책 및 LoRA GPU 6중 가드 원장의 추가형 PostgreSQL 17 스키마.
-- 정본 계약:
--   - public.studio_byok_workspace_policy: crates/toonstudio-core-api StoredByokPolicy
--     평문 API 키 컬럼을 두지 않고 마스킹 힌트(masked_key_hint)만 저장하며 플랫폼 토큰 차감은 0원으로 고정한다.
--   - public.studio_lora_guard_job_seq: LoraGuardLedger.sequence 단조 증가 작업 시퀀스
--   - public.studio_lora_guard_daily_spend / studio_lora_guard_monthly_spend: 전역 일·월 지출 원장
--   - public.studio_lora_guard_user_daily_queue: 사용자별 일일 무료 표준 GPU 큐 카운터
--   - public.studio_lora_guard_idempotency_receipt: 중복 과금 방지 멱등성 영수증 캐시(sequence_no FIFO)
-- 재실행 안전(IF NOT EXISTS) 및 순수 추가형 DDL만 포함한다.
-- 앱 롤백 시에도 원장 데이터를 보존한다.

BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '90s';

CREATE TABLE IF NOT EXISTS public.studio_byok_workspace_policy (
  workspace_id text PRIMARY KEY REFERENCES public.production_team_workspace(id) ON DELETE CASCADE,
  owner_user_id text NOT NULL REFERENCES public."user"(id) ON DELETE RESTRICT,
  enabled boolean NOT NULL DEFAULT false,
  provider text NOT NULL DEFAULT 'local',
  masked_key_hint text,
  platform_token_charge_krw integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT studio_byok_workspace_policy_workspace_id_check CHECK (
    char_length(btrim(workspace_id)) BETWEEN 1 AND 128
    AND workspace_id = btrim(workspace_id)
    AND workspace_id !~ U&'[\0001-\001F\007F-\009F]'
  ),
  CONSTRAINT studio_byok_workspace_policy_provider_check CHECK (
    provider IN ('openai', 'anthropic', 'gemini', 'local')
  ),
  CONSTRAINT studio_byok_workspace_policy_masked_key_hint_check CHECK (
    masked_key_hint IS NULL
    OR masked_key_hint ~ '^\*{4}-[A-Za-z0-9]{4}$'
  ),
  CONSTRAINT studio_byok_workspace_policy_disabled_hint_check CHECK (
    enabled OR masked_key_hint IS NULL
  ),
  CONSTRAINT studio_byok_workspace_policy_token_charge_check CHECK (
    platform_token_charge_krw = 0
  )
);
CREATE INDEX IF NOT EXISTS studio_byok_workspace_policy_owner_idx
  ON public.studio_byok_workspace_policy (owner_user_id, updated_at DESC);

CREATE SEQUENCE IF NOT EXISTS public.studio_lora_guard_job_seq
  AS bigint
  START WITH 1
  INCREMENT BY 1
  NO MAXVALUE
  NO CYCLE;

CREATE TABLE IF NOT EXISTS public.studio_lora_guard_daily_spend (
  utc_day text PRIMARY KEY,
  spent_usd_cents bigint NOT NULL DEFAULT 0,
  spent_krw bigint NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT studio_lora_guard_daily_spend_utc_day_check CHECK (
    utc_day ~ '^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$'
  ),
  CONSTRAINT studio_lora_guard_daily_spend_usd_cents_check CHECK (spent_usd_cents >= 0),
  CONSTRAINT studio_lora_guard_daily_spend_krw_check CHECK (spent_krw >= 0)
);

CREATE TABLE IF NOT EXISTS public.studio_lora_guard_monthly_spend (
  utc_month text PRIMARY KEY,
  spent_usd_cents bigint NOT NULL DEFAULT 0,
  spent_krw bigint NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT studio_lora_guard_monthly_spend_utc_month_check CHECK (
    utc_month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'
  ),
  CONSTRAINT studio_lora_guard_monthly_spend_usd_cents_check CHECK (spent_usd_cents >= 0),
  CONSTRAINT studio_lora_guard_monthly_spend_krw_check CHECK (spent_krw >= 0)
);

CREATE TABLE IF NOT EXISTS public.studio_lora_guard_user_daily_queue (
  user_id text NOT NULL REFERENCES public."user"(id) ON DELETE CASCADE,
  utc_day text NOT NULL,
  used_count integer NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (user_id, utc_day),
  CONSTRAINT studio_lora_guard_user_daily_queue_utc_day_check CHECK (
    utc_day ~ '^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$'
  ),
  CONSTRAINT studio_lora_guard_user_daily_queue_used_count_check CHECK (used_count >= 0)
);
CREATE INDEX IF NOT EXISTS studio_lora_guard_user_daily_queue_day_idx
  ON public.studio_lora_guard_user_daily_queue (utc_day);

CREATE TABLE IF NOT EXISTS public.studio_lora_guard_idempotency_receipt (
  user_id text NOT NULL REFERENCES public."user"(id) ON DELETE CASCADE,
  idempotency_key text NOT NULL,
  payload_fingerprint text NOT NULL,
  job_id text NOT NULL UNIQUE,
  workload_kind text NOT NULL,
  receipt jsonb NOT NULL,
  sequence_no bigint NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (user_id, idempotency_key),
  CONSTRAINT studio_lora_guard_idempotency_key_check CHECK (
    idempotency_key ~ '^[A-Za-z0-9_.:-]{8,128}$'
  ),
  CONSTRAINT studio_lora_guard_idempotency_fingerprint_check CHECK (
    payload_fingerprint ~ '^[0-9a-f]{64}$'
  ),
  CONSTRAINT studio_lora_guard_idempotency_job_id_check CHECK (
    job_id ~ '^[A-Za-z0-9_.:-]{1,128}$'
  ),
  CONSTRAINT studio_lora_guard_idempotency_workload_kind_check CHECK (
    workload_kind IN ('lora_training', 'lora_inference', 'standard_gpu_queue')
  ),
  CONSTRAINT studio_lora_guard_idempotency_receipt_object_check CHECK (
    jsonb_typeof(receipt) = 'object'
  ),
  CONSTRAINT studio_lora_guard_idempotency_sequence_no_check CHECK (sequence_no >= 1)
);
CREATE INDEX IF NOT EXISTS studio_lora_guard_idempotency_receipt_created_idx
  ON public.studio_lora_guard_idempotency_receipt (created_at);

REVOKE ALL ON TABLE
  public.studio_byok_workspace_policy,
  public.studio_lora_guard_daily_spend,
  public.studio_lora_guard_monthly_spend,
  public.studio_lora_guard_user_daily_queue,
  public.studio_lora_guard_idempotency_receipt
FROM PUBLIC;

REVOKE ALL ON SEQUENCE public.studio_lora_guard_job_seq FROM PUBLIC;

COMMIT;
