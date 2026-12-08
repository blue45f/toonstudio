-- 공개 참여 응답과 철회 자격을 저장한다. 이메일/IP를 인덱스나 별도 식별자로 복제하지 않는다.
-- 재실행은 기존 응답을 보존한다. 앱 롤백 때 테이블은 남기고 공개 접수만 닫는다.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '90s';

CREATE TABLE IF NOT EXISTS public.community_participation (
  id uuid PRIMARY KEY,
  payload jsonb,
  request_hash text NOT NULL CHECK (request_hash ~ '^[0-9a-f]{64}$'),
  withdrawal_hash text NOT NULL CHECK (withdrawal_hash ~ '^[0-9a-f]{64}$'),
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  erased_at timestamptz,
  CONSTRAINT community_participation_payload_shape CHECK (
    (erased_at IS NULL AND payload IS NOT NULL AND jsonb_typeof(payload) = 'object')
    OR (erased_at IS NOT NULL AND payload IS NULL)
  ),
  CONSTRAINT community_participation_retention_order CHECK (expires_at > created_at)
);

CREATE INDEX IF NOT EXISTS community_participation_active_created_idx
  ON public.community_participation (created_at DESC, id DESC) WHERE erased_at IS NULL;
CREATE INDEX IF NOT EXISTS community_participation_expiry_idx
  ON public.community_participation (expires_at) WHERE erased_at IS NULL;

REVOKE ALL ON public.community_participation FROM PUBLIC;
COMMIT;
