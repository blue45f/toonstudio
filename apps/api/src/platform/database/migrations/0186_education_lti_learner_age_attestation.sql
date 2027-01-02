-- LTI 학습자 연령 기관 확인. 베타는 만 14세 이상만 가입하므로, 기관이
-- 학습자 전원 14세 이상을 확인한 플랫폼에서만 런치로 새 계정을 만든다.
-- 기존 플랫폼은 미확인(NULL)으로 남아 새 계정 생성이 막힌다.
-- 추가형·재실행 안전 migration.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '90s';
SET LOCAL search_path = public, pg_catalog;

ALTER TABLE public.education_lti_platform
  ADD COLUMN IF NOT EXISTS "learnerAgeAttestedAt" timestamptz,
  ADD COLUMN IF NOT EXISTS "learnerAgeAttestedBy" text
    REFERENCES public."user"(id) ON DELETE SET NULL;

COMMIT;
