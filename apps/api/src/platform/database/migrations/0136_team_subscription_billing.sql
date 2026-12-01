-- 팀 요금제 정기결제(빌링키 구독) 테이블.
-- 조직(production_organization) 1개당 구독 1개, 과금 1회당 영수증 행 1개다.
-- 추가형만 적용한다. 자동 rollback으로 테이블이나 운영 데이터를 삭제하지 않는다.
-- 되돌리려면 운영자 승인 후 아래 수동 롤백을 별도로 실행한다.
--   DROP TABLE IF EXISTS "team_subscription_charge";
--   DROP TABLE IF EXISTS "team_subscription";
-- 빌링키(team_subscription.billingKey)는 서버에서만 보관하고 API 응답에 포함하지 않는다.

BEGIN;

SET LOCAL search_path = public, pg_catalog;

CREATE TABLE IF NOT EXISTS "team_subscription" (
  "organizationId" text PRIMARY KEY REFERENCES "production_organization"("id") ON DELETE CASCADE,
  "customerKey" text NOT NULL,
  "billingKey" text,
  "status" text NOT NULL DEFAULT 'active',
  "seatCount" integer NOT NULL CHECK ("seatCount" BETWEEN 1 AND 100),
  "monthlyAmountKrw" integer NOT NULL CHECK ("monthlyAmountKrw" >= 0),
  "failedAttempts" integer NOT NULL DEFAULT 0 CHECK ("failedAttempts" >= 0),
  "nextBillingAt" timestamp with time zone,
  "nextRetryAt" timestamp with time zone,
  "lastChargeAt" timestamp with time zone,
  "cancelledAt" timestamp with time zone,
  "createdAt" timestamp with time zone NOT NULL DEFAULT now(),
  "updatedAt" timestamp with time zone NOT NULL DEFAULT now(),
  CHECK ("status" IN ('active', 'past_due', 'suspended', 'cancelled'))
);

CREATE INDEX IF NOT EXISTS "idx_team_subscription_status_next_billing"
  ON "team_subscription" ("status", "nextBillingAt");
CREATE INDEX IF NOT EXISTS "idx_team_subscription_status_next_retry"
  ON "team_subscription" ("status", "nextRetryAt");

CREATE TABLE IF NOT EXISTS "team_subscription_charge" (
  "id" text PRIMARY KEY,
  "organizationId" text NOT NULL REFERENCES "production_organization"("id") ON DELETE CASCADE,
  "orderId" text NOT NULL,
  "orderName" text NOT NULL,
  "amount" integer NOT NULL CHECK ("amount" >= 0),
  "currency" text NOT NULL DEFAULT 'KRW',
  "status" text NOT NULL DEFAULT 'READY',
  "paymentKey" text,
  "method" text NOT NULL DEFAULT '',
  "receiptUrl" text NOT NULL DEFAULT '',
  "failureCode" text NOT NULL DEFAULT '',
  "cancelReason" text NOT NULL DEFAULT '',
  "cancelIdempotencyKey" text,
  "approvedAt" timestamp with time zone,
  "refundedAt" timestamp with time zone,
  "createdAt" timestamp with time zone NOT NULL DEFAULT now(),
  "updatedAt" timestamp with time zone NOT NULL DEFAULT now(),
  CHECK ("status" IN ('READY', 'DONE', 'FAILED', 'REFUNDED'))
);

CREATE UNIQUE INDEX IF NOT EXISTS "uq_team_subscription_charge_order_id"
  ON "team_subscription_charge" ("orderId");
CREATE UNIQUE INDEX IF NOT EXISTS "uq_team_subscription_charge_payment_key"
  ON "team_subscription_charge" ("paymentKey");
CREATE INDEX IF NOT EXISTS "idx_team_subscription_charge_org_created"
  ON "team_subscription_charge" ("organizationId", "createdAt");

COMMIT;
