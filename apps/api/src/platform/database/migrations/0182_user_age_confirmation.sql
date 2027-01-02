-- 만 14세 이상 자기 확인 기록. 베타 가입 제한의 근거를 남긴다.
-- 법률 문구 확정 전 초안 정책이며, 기존 사용자는 소급 적용하지 않는다.
-- 추가형·재실행 안전 migration.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '90s';

ALTER TABLE public."user"
  ADD COLUMN IF NOT EXISTS age_confirmed_at timestamptz,
  ADD COLUMN IF NOT EXISTS age_policy_version text;

COMMIT;
