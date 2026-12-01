-- 마켓 판매자 월별 정산 장부.
-- 결제 완료된 마켓 주문(commerce_order, market-resource)의 판매액을
-- 월별로 집계해 플랫폼 수수료 20%를 뺀 장부 정산을 만든다.
-- 사업자 등록 전이라 실결제(현금 지급·PG 호출)는 없다. 지급 완료
-- 표시는 관리자가 지급 참조를 남기는 것으로만 기록한다.
-- 크레딧 결제로 산 판매는 정산 대상이 아니다. 크레딧 결제는 구매
-- 시점에 판매자 크레딧으로 이미 적립되기 때문이다.
-- 추가형만: 신규 테이블 2개 + 인덱스.
-- 롤백: DROP TABLE IF EXISTS "marketplace_seller_settlement_item";
--   DROP TABLE IF EXISTS "marketplace_seller_settlement";
--
-- 주의: 운영 마이그레이션 매니페스트(scripts/production-database-migrations.manifest)는
-- PR #3088이 0136~0141을 등록한 뒤에 0142를 함께 등록해야 한다.
-- main의 매니페스트는 0135에서 끊겨 있고 0136이 중복되어 있어,
-- 이 파일만으로는 매니페스트 검사가 통과하지 않는다(기존 드리프트).

BEGIN;

SET LOCAL search_path = public, pg_catalog;

CREATE TABLE IF NOT EXISTS "marketplace_seller_settlement" (
  "id" text PRIMARY KEY,
  "sellerId" text NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
  "period" text NOT NULL,
  "status" text NOT NULL DEFAULT 'pending',
  "previousStatus" text,
  "grossAmountKrw" integer NOT NULL,
  "platformFeeKrw" integer NOT NULL,
  "netAmountKrw" integer NOT NULL,
  "orderCount" integer NOT NULL,
  "feeRateNumerator" integer NOT NULL,
  "feeRateDenominator" integer NOT NULL,
  "currency" text NOT NULL DEFAULT 'KRW',
  "requestedAt" timestamptz,
  "approvedAt" timestamptz,
  "paidAt" timestamptz,
  "heldAt" timestamptz,
  "holdReason" text NOT NULL DEFAULT '',
  "payoutReference" text NOT NULL DEFAULT '',
  "adminNote" text NOT NULL DEFAULT '',
  "reviewedBy" text REFERENCES "user"("id") ON DELETE SET NULL,
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "updatedAt" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "marketplace_seller_settlement_period_check"
    CHECK ("period" ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  CONSTRAINT "marketplace_seller_settlement_status_check"
    CHECK ("status" in ('pending', 'requested', 'approved', 'paid', 'on_hold')),
  CONSTRAINT "marketplace_seller_settlement_previous_status_check"
    CHECK ("previousStatus" is null
      or "previousStatus" in ('pending', 'requested', 'approved', 'paid', 'on_hold')),
  CONSTRAINT "marketplace_seller_settlement_amounts_check"
    CHECK ("grossAmountKrw" >= 0 and "platformFeeKrw" >= 0
      and "netAmountKrw" >= 0
      and "netAmountKrw" = "grossAmountKrw" - "platformFeeKrw"),
  CONSTRAINT "marketplace_seller_settlement_order_count_check"
    CHECK ("orderCount" >= 0),
  CONSTRAINT "marketplace_seller_settlement_fee_rate_check"
    CHECK ("feeRateNumerator" >= 0 and "feeRateDenominator" > 0
      and "feeRateNumerator" <= "feeRateDenominator")
);

CREATE UNIQUE INDEX IF NOT EXISTS "uq_marketplace_seller_settlement_seller_period"
  ON "marketplace_seller_settlement" ("sellerId", "period");

CREATE INDEX IF NOT EXISTS "idx_marketplace_seller_settlement_seller_created"
  ON "marketplace_seller_settlement" ("sellerId", "createdAt");

CREATE INDEX IF NOT EXISTS "idx_marketplace_seller_settlement_status_period"
  ON "marketplace_seller_settlement" ("status", "period");

CREATE TABLE IF NOT EXISTS "marketplace_seller_settlement_item" (
  "id" text PRIMARY KEY,
  "settlementId" text NOT NULL REFERENCES "marketplace_seller_settlement"("id") ON DELETE CASCADE,
  "orderId" text REFERENCES "commerce_order"("id") ON DELETE SET NULL,
  "orderPublicId" text NOT NULL,
  "productId" text NOT NULL,
  "productName" text NOT NULL,
  "resourceId" text NOT NULL,
  "buyerId" text NOT NULL,
  "grossAmountKrw" integer NOT NULL,
  "platformFeeKrw" integer NOT NULL,
  "netAmountKrw" integer NOT NULL,
  "approvedAt" timestamptz,
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "marketplace_seller_settlement_item_amounts_check"
    CHECK ("grossAmountKrw" >= 0 and "platformFeeKrw" >= 0
      and "netAmountKrw" >= 0
      and "netAmountKrw" = "grossAmountKrw" - "platformFeeKrw")
);

CREATE UNIQUE INDEX IF NOT EXISTS "uq_marketplace_seller_settlement_item_order"
  ON "marketplace_seller_settlement_item" ("settlementId", "orderId");

CREATE INDEX IF NOT EXISTS "idx_marketplace_seller_settlement_item_settlement"
  ON "marketplace_seller_settlement_item" ("settlementId", "approvedAt");

COMMIT;
