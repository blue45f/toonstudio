-- Studio AI 월 기본 크레딧·커뮤니티 활동 적립·1인 5% 월간 공용 GPU 풀 독점 방지 원장.
--
-- 1) studio_ai_monthly_credit_ledger:
--    사용자·UTC 월(YYYY-MM) 단위의 월 기본 크레딧, 커뮤니티 활동 적립 크레딧,
--    차감 크레딧, 공용 GPU 풀 사용 크레딧을 저장한다. 매 UTC 월이 바뀌면 새 행이 자동 시작된다.
-- 2) studio_ai_activity_reward_event:
--    커뮤니티 활동(post/comment/review/helpful-feedback) 적립 멱등성 키와 일일 어뷰징 상한을
--    검증하기 위한 불변 이벤트 원장이다.
-- 3) studio_ai_monthly_gpu_pool_usage:
--    월간 전체 공용 GPU 풀 누적 사용량(기본 15,000 크레딧 = ₩150,000, 1인 5% = 750 크레딧 = ₩7,500)을
--    원자적으로 추적한다.
--
-- 추가형 전용(Additive only): 기존 테이블·열·제약을 수정하거나 삭제하지 않는다.
-- 마이그레이션 적용 전 배포 환경에서도 API는 안전 인메모리 폴백으로 무중단 동작한다.

BEGIN;

SET LOCAL search_path = public, pg_catalog;

CREATE TABLE IF NOT EXISTS "studio_ai_monthly_credit_ledger" (
  "userId" text NOT NULL,
  "utcMonth" text NOT NULL,
  "planId" text NOT NULL DEFAULT 'free',
  "baseMonthlyCredits" integer NOT NULL DEFAULT 500,
  "activityEarnedCredits" integer NOT NULL DEFAULT 0,
  "usedCredits" integer NOT NULL DEFAULT 0,
  "gpuPoolUsedCredits" integer NOT NULL DEFAULT 0,
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "updatedAt" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "studio_ai_monthly_credit_ledger_pkey" PRIMARY KEY ("userId", "utcMonth"),
  CONSTRAINT "studio_ai_monthly_credit_ledger_month_check"
    CHECK ("utcMonth" ~ '^\d{4}-\d{2}$'),
  CONSTRAINT "studio_ai_monthly_credit_ledger_plan_check"
    CHECK ("planId" IN ('free', 'creator', 'pro', 'team')),
  CONSTRAINT "studio_ai_monthly_credit_ledger_base_check"
    CHECK ("baseMonthlyCredits" >= 0),
  CONSTRAINT "studio_ai_monthly_credit_ledger_activity_check"
    CHECK ("activityEarnedCredits" >= 0),
  CONSTRAINT "studio_ai_monthly_credit_ledger_used_check"
    CHECK ("usedCredits" >= 0),
  CONSTRAINT "studio_ai_monthly_credit_ledger_gpu_used_check"
    CHECK ("gpuPoolUsedCredits" >= 0)
);

CREATE INDEX IF NOT EXISTS "idx_studio_ai_monthly_credit_ledger_month"
  ON "studio_ai_monthly_credit_ledger" ("utcMonth", "gpuPoolUsedCredits" DESC);

CREATE TABLE IF NOT EXISTS "studio_ai_activity_reward_event" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL,
  "utcMonth" text NOT NULL,
  "utcDay" text NOT NULL,
  "action" text NOT NULL,
  "referenceId" text NOT NULL,
  "idempotencyKey" text NOT NULL,
  "creditsAwarded" integer NOT NULL,
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "studio_ai_activity_reward_event_month_check"
    CHECK ("utcMonth" ~ '^\d{4}-\d{2}$'),
  CONSTRAINT "studio_ai_activity_reward_event_day_check"
    CHECK ("utcDay" ~ '^\d{4}-\d{2}-\d{2}$'),
  CONSTRAINT "studio_ai_activity_reward_event_action_check"
    CHECK ("action" IN ('post', 'comment', 'review', 'helpful-feedback')),
  CONSTRAINT "studio_ai_activity_reward_event_credits_check"
    CHECK ("creditsAwarded" >= 0)
);

CREATE UNIQUE INDEX IF NOT EXISTS "uq_studio_ai_activity_reward_user_idempotency"
  ON "studio_ai_activity_reward_event" ("userId", "idempotencyKey");

CREATE UNIQUE INDEX IF NOT EXISTS "uq_studio_ai_activity_reward_user_action_ref"
  ON "studio_ai_activity_reward_event" ("userId", "action", "referenceId");

CREATE INDEX IF NOT EXISTS "idx_studio_ai_activity_reward_user_day"
  ON "studio_ai_activity_reward_event" ("userId", "utcDay", "action");

CREATE INDEX IF NOT EXISTS "idx_studio_ai_activity_reward_user_month"
  ON "studio_ai_activity_reward_event" ("userId", "utcMonth");

CREATE TABLE IF NOT EXISTS "studio_ai_monthly_gpu_pool_usage" (
  "utcMonth" text PRIMARY KEY,
  "poolCapCredits" integer NOT NULL DEFAULT 15000,
  "totalUsedCredits" integer NOT NULL DEFAULT 0,
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "updatedAt" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "studio_ai_monthly_gpu_pool_usage_month_check"
    CHECK ("utcMonth" ~ '^\d{4}-\d{2}$'),
  CONSTRAINT "studio_ai_monthly_gpu_pool_usage_cap_check"
    CHECK ("poolCapCredits" > 0),
  CONSTRAINT "studio_ai_monthly_gpu_pool_usage_used_check"
    CHECK ("totalUsedCredits" >= 0)
);

COMMIT;
