-- 자기 목소리 복제의 계정 소유권·동의·공급자 결과·철회 원장. 녹음 원문은 보관하지 않는다.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '90s';
CREATE TABLE IF NOT EXISTS public.creator_custom_voice (
  id UUID PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES public."user"(id) ON DELETE CASCADE,
  key_hash TEXT NOT NULL CHECK (key_hash ~ '^[0-9a-f]{64}$'),
  request_hash TEXT NOT NULL CHECK (request_hash ~ '^[0-9a-f]{64}$'),
  sample_hash TEXT NOT NULL CHECK (sample_hash ~ '^[0-9a-f]{64}$'),
  name TEXT NOT NULL CHECK (char_length(name) BETWEEN 1 AND 80),
  consent_policy TEXT NOT NULL CHECK (consent_policy = 'own-voice-synthesis-consent'),
  consent_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  revoked_at TIMESTAMPTZ,
  state TEXT NOT NULL CHECK (state IN ('creating','ready','verification-required','ambiguous','delete-pending','deleted')),
  provider_voice_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (user_id, key_hash),
  CHECK (state NOT IN ('ready','verification-required') OR provider_voice_id IS NOT NULL),
  CHECK (revoked_at IS NULL OR state IN ('delete-pending','deleted'))
);
CREATE UNIQUE INDEX IF NOT EXISTS creator_custom_voice_active_sample
  ON public.creator_custom_voice (user_id, sample_hash) WHERE state <> 'deleted';
CREATE INDEX IF NOT EXISTS creator_custom_voice_user_updated
  ON public.creator_custom_voice (user_id, updated_at DESC);
REVOKE ALL ON TABLE public.creator_custom_voice FROM PUBLIC;
COMMIT;
