-- 권한 검사를 통과한 발급만 새 원장에 기록한다. 이전 수동 스키마의 인증 payload는
-- 확인되지 않은 자동 발급을 포함할 수 있어 공개 원장에 옮기지 않고 원본을 그대로 보존한다.
-- 기존 철회는 작품별 키의 새 원장으로 복사하고 공개 인증·철회의 외부 식별자는 바꾸지 않는다.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '90s';

CREATE TABLE IF NOT EXISTS public.ip_governance_issued_trust_seals (
  slug TEXT PRIMARY KEY,
  payload JSONB NOT NULL,
  superseded_seal_digest_hash TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.ip_governance_title_revocations (
  slug TEXT NOT NULL,
  seal_digest_hash TEXT NOT NULL,
  payload JSONB NOT NULL,
  revoked_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (slug, seal_digest_hash)
);

DO $ip_governance_legacy_revocations$
BEGIN
  IF to_regclass('public.ip_governance_revocations') IS NOT NULL THEN
    INSERT INTO public.ip_governance_title_revocations (slug, seal_digest_hash, payload, revoked_at)
    SELECT slug, seal_digest_hash, payload, revoked_at FROM public.ip_governance_revocations
    ON CONFLICT (slug, seal_digest_hash) DO NOTHING;
  END IF;
END
$ip_governance_legacy_revocations$;

ALTER TABLE public.ip_governance_issued_trust_seals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ip_governance_title_revocations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.ip_governance_issued_trust_seals, public.ip_governance_title_revocations FROM PUBLIC;
COMMIT;
