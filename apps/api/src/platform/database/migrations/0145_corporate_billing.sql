-- 법인 고객용 세금계산서·법인 결제 장부.
-- 사업자 등록 전이라 실결제(송금·카드 승인·PG 호출·국세청 전송)는
-- 없다. 세금계산서 발행·법인 결제(법인카드·계좌이체·후불) 확인·
-- 월별 법인 정산 보고서를 장부로만 기록한다.
-- 계좌번호 전체·카드번호는 저장하지 않는다 (은행명·예금주·뒤 4자리,
-- 승인 참조만 둔다).
-- 추가형만: 신규 테이블 2개 + 인덱스.
-- 롤백: DROP TABLE IF EXISTS "corporate_payment";
--   DROP TABLE IF EXISTS "corporate_tax_invoice";
--
-- 주의: 운영 마이그레이션 매니페스트(scripts/production-database-migrations.manifest)는
-- main에서 0135까지만 등록돼 있어 loadMigrationManifest()가 실패한다
-- (기존 드리프트). 0145는 매니페스트에 등록하지 않고 0136~0144와
-- 함께 갱신해야 한다.

BEGIN;

SET LOCAL search_path = public, pg_catalog;

CREATE TABLE IF NOT EXISTS "corporate_tax_invoice" (
  "id" text PRIMARY KEY,
  "organizationId" text NOT NULL REFERENCES "production_organization"("id") ON DELETE CASCADE,
  "documentNumber" text NOT NULL,
  "status" text NOT NULL DEFAULT 'issued',
  "sourceType" text NOT NULL,
  "sourceId" text NOT NULL,
  "period" text NOT NULL,
  "supplyAmountKrw" integer NOT NULL,
  "vatAmountKrw" integer NOT NULL,
  "totalAmountKrw" integer NOT NULL,
  "currency" text NOT NULL DEFAULT 'KRW',
  "companyName" text NOT NULL,
  "businessNumber" text NOT NULL,
  "representativeName" text NOT NULL,
  "address" text NOT NULL,
  "businessType" text NOT NULL DEFAULT '',
  "businessCategory" text NOT NULL DEFAULT '',
  "memo" text NOT NULL DEFAULT '',
  "issuedBy" text REFERENCES "user"("id") ON DELETE SET NULL,
  "issuedAt" timestamptz,
  "cancelledAt" timestamptz,
  "cancelReason" text NOT NULL DEFAULT '',
  "reviewedBy" text REFERENCES "user"("id") ON DELETE SET NULL,
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "updatedAt" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "corporate_tax_invoice_status_check"
    CHECK ("status" in ('issued', 'cancelled')),
  CONSTRAINT "corporate_tax_invoice_source_type_check"
    CHECK ("sourceType" in ('team_subscription_charge', 'corporate_payment')),
  CONSTRAINT "corporate_tax_invoice_amounts_check"
    CHECK ("supplyAmountKrw" >= 0 and "vatAmountKrw" >= 0
      and "totalAmountKrw" > 0
      and "totalAmountKrw" = "supplyAmountKrw" + "vatAmountKrw"),
  CONSTRAINT "corporate_tax_invoice_business_number_check"
    CHECK ("businessNumber" ~ '^\d{10}$'),
  CONSTRAINT "corporate_tax_invoice_period_check"
    CHECK ("period" ~ '^\d{4}-(0[1-9]|1[0-2])$')
);

CREATE UNIQUE INDEX IF NOT EXISTS "uq_corporate_tax_invoice_document_number"
  ON "corporate_tax_invoice" ("documentNumber");

CREATE UNIQUE INDEX IF NOT EXISTS "uq_corporate_tax_invoice_source"
  ON "corporate_tax_invoice" ("sourceType", "sourceId");

CREATE INDEX IF NOT EXISTS "idx_corporate_tax_invoice_org_created"
  ON "corporate_tax_invoice" ("organizationId", "createdAt");

CREATE INDEX IF NOT EXISTS "idx_corporate_tax_invoice_org_period"
  ON "corporate_tax_invoice" ("organizationId", "period");

CREATE INDEX IF NOT EXISTS "idx_corporate_tax_invoice_status_created"
  ON "corporate_tax_invoice" ("status", "createdAt");

CREATE TABLE IF NOT EXISTS "corporate_payment" (
  "id" text PRIMARY KEY,
  "organizationId" text NOT NULL REFERENCES "production_organization"("id") ON DELETE CASCADE,
  "method" text NOT NULL,
  "status" text NOT NULL DEFAULT 'pending',
  "amountKrw" integer NOT NULL,
  "currency" text NOT NULL DEFAULT 'KRW',
  "period" text NOT NULL,
  "dueAt" timestamptz,
  "reference" text NOT NULL DEFAULT '',
  "bankName" text NOT NULL DEFAULT '',
  "accountHolder" text NOT NULL DEFAULT '',
  "accountLast4" text NOT NULL DEFAULT '',
  "adminNote" text NOT NULL DEFAULT '',
  "createdBy" text REFERENCES "user"("id") ON DELETE SET NULL,
  "reviewedBy" text REFERENCES "user"("id") ON DELETE SET NULL,
  "confirmedAt" timestamptz,
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "updatedAt" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "corporate_payment_method_check"
    CHECK ("method" in ('card', 'bank_transfer', 'postpaid')),
  CONSTRAINT "corporate_payment_status_check"
    CHECK ("status" in ('pending', 'confirmed', 'failed', 'cancelled')),
  CONSTRAINT "corporate_payment_period_check"
    CHECK ("period" ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  CONSTRAINT "corporate_payment_amount_check"
    CHECK ("amountKrw" > 0),
  CONSTRAINT "corporate_payment_account_last4_check"
    CHECK ("accountLast4" = '' or "accountLast4" ~ '^\d{4}$'),
  CONSTRAINT "corporate_payment_postpaid_due_check"
    CHECK ("method" <> 'postpaid' or "dueAt" is not null)
);

CREATE INDEX IF NOT EXISTS "idx_corporate_payment_org_created"
  ON "corporate_payment" ("organizationId", "createdAt");

CREATE INDEX IF NOT EXISTS "idx_corporate_payment_status_period"
  ON "corporate_payment" ("status", "period");

CREATE INDEX IF NOT EXISTS "idx_corporate_payment_method_due"
  ON "corporate_payment" ("method", "dueAt");

COMMIT;
