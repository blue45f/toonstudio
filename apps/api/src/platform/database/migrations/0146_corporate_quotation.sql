-- 법인 고객용 견적서 장부.
-- 사업자 등록 전이라 실제 결제는 하지 않는다. 조직 소유자·관리자가
-- 팀 요금제·스튜디오 서비스·일괄 이용권 구매 전에 받는 견적서를
-- 초안→발행→수락(또는 취소) 흐름으로 장부에만 기록한다. 수락된
-- 견적서는 팀 요금제 청구나 법인 결제로 전환할 수 있는 연결 고리
-- (전환 대상 종류·식별자)를 남긴다.
-- 추가형만: 신규 테이블 2개 + 인덱스.
-- 롤백: DROP TABLE IF EXISTS "corporate_quotation_item";
--   DROP TABLE IF EXISTS "corporate_quotation";
--
-- 주의: 운영 마이그레이션 매니페스트(scripts/production-database-migrations.manifest)는
-- 0144까지만 등록돼 있다. 0146은 매니페스트에 등록하지 않고
-- 0136~0145와 함께 갱신해야 한다. 0145는 세금계산서·법인결제
-- 브랜치에서 사용 중이다.

BEGIN;

SET LOCAL search_path = public, pg_catalog;

CREATE TABLE IF NOT EXISTS "corporate_quotation" (
  "id" text PRIMARY KEY,
  "organizationId" text NOT NULL REFERENCES "production_organization"("id") ON DELETE CASCADE,
  "documentNumber" text NOT NULL,
  "status" text NOT NULL DEFAULT 'draft',
  "totalAmountKrw" integer NOT NULL,
  "supplyAmountKrw" integer NOT NULL,
  "vatAmountKrw" integer NOT NULL,
  "currency" text NOT NULL DEFAULT 'KRW',
  "companyName" text NOT NULL,
  "businessNumber" text NOT NULL,
  "representativeName" text NOT NULL,
  "address" text NOT NULL,
  "businessType" text NOT NULL DEFAULT '',
  "businessCategory" text NOT NULL DEFAULT '',
  "memo" text NOT NULL DEFAULT '',
  "validUntil" timestamptz NOT NULL,
  "issuedBy" text REFERENCES "user"("id") ON DELETE SET NULL,
  "issuedAt" timestamptz,
  "acceptedBy" text REFERENCES "user"("id") ON DELETE SET NULL,
  "acceptedAt" timestamptz,
  "convertedToType" text,
  "convertedToId" text,
  "convertedBy" text REFERENCES "user"("id") ON DELETE SET NULL,
  "convertedAt" timestamptz,
  "cancelledAt" timestamptz,
  "cancelReason" text NOT NULL DEFAULT '',
  "reviewedBy" text REFERENCES "user"("id") ON DELETE SET NULL,
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "updatedAt" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "corporate_quotation_status_check"
    CHECK ("status" in ('draft', 'issued', 'accepted', 'cancelled')),
  CONSTRAINT "corporate_quotation_amounts_check"
    CHECK ("supplyAmountKrw" >= 0 and "vatAmountKrw" >= 0
      and "totalAmountKrw" > 0
      and "totalAmountKrw" = "supplyAmountKrw" + "vatAmountKrw"),
  CONSTRAINT "corporate_quotation_business_number_check"
    CHECK ("businessNumber" ~ '^\d{10}$'),
  CONSTRAINT "corporate_quotation_conversion_check"
    CHECK (("convertedToType" is null and "convertedToId" is null)
      or ("convertedToType" in ('team_subscription_charge', 'corporate_payment')
        and "convertedToId" is not null))
);

CREATE UNIQUE INDEX IF NOT EXISTS "uq_corporate_quotation_document_number"
  ON "corporate_quotation" ("documentNumber");

CREATE INDEX IF NOT EXISTS "idx_corporate_quotation_org_created"
  ON "corporate_quotation" ("organizationId", "createdAt");

CREATE INDEX IF NOT EXISTS "idx_corporate_quotation_status_created"
  ON "corporate_quotation" ("status", "createdAt");

CREATE INDEX IF NOT EXISTS "idx_corporate_quotation_org_valid"
  ON "corporate_quotation" ("organizationId", "validUntil");

CREATE TABLE IF NOT EXISTS "corporate_quotation_item" (
  "id" text PRIMARY KEY,
  "quotationId" text NOT NULL REFERENCES "corporate_quotation"("id") ON DELETE CASCADE,
  "kind" text NOT NULL,
  "description" text NOT NULL,
  "quantity" integer NOT NULL,
  "unitPriceKrw" integer NOT NULL,
  "amountKrw" integer NOT NULL,
  "sortOrder" integer NOT NULL DEFAULT 0,
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "updatedAt" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "corporate_quotation_item_kind_check"
    CHECK ("kind" in ('team_subscription', 'studio_service', 'institution_license', 'other')),
  CONSTRAINT "corporate_quotation_item_quantity_check"
    CHECK ("quantity" >= 1 and "quantity" <= 10000),
  CONSTRAINT "corporate_quotation_item_amount_check"
    CHECK ("unitPriceKrw" > 0 and "amountKrw" > 0
      and "amountKrw" = "quantity" * "unitPriceKrw")
);

CREATE INDEX IF NOT EXISTS "idx_corporate_quotation_item_quotation"
  ON "corporate_quotation_item" ("quotationId", "sortOrder");

COMMIT;
