-- 팀 구독 요금제 ID(tierId) 추가. 0136은 이미 PR #3068에 참조돼 있어 직접 고치지 않고
-- 후속 추가형 마이그레이션으로 컬럼만 덧붙인다. 사업자 등록 전이라 실제 결제는
-- 하지 않고, 유료 모드에서는 티어 한도만 적용하고 월 이용료는 장부로 기록한다.
-- 되돌리려면 운영자 승인 후 아래 수동 롤백을 별도로 실행한다.
--   ALTER TABLE "team_subscription" DROP COLUMN IF EXISTS "tierId";

BEGIN;

SET LOCAL search_path = public, pg_catalog;

ALTER TABLE "team_subscription"
  ADD COLUMN IF NOT EXISTS "tierId" text;

COMMIT;
