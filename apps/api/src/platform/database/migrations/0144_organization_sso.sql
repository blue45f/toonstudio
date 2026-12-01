-- 조직 SSO(OIDC) 제공자 설정.
-- 구글 워크스페이스·Entra ID 같은 OIDC IdP를 조직에 등록해 사내 계정으로
-- 로그인하게 한다. v1은 OIDC만 지원하고 SAML은 별도 항목이다.
-- client_secret은 평문이 아니라 AES-256-GCM 봉투(v1)로 암호화해 저장한다.
-- IdP subject 연결은 기존 account 행(provider `sso:<제공자 id>`)을 재사용한다.
-- 추가형만: 신규 테이블 1개 + 인덱스.
-- 롤백: DROP TABLE IF EXISTS "organization_sso_provider";
--
-- 주의: 운영 마이그레이션 매니페스트(scripts/production-database-migrations.manifest)는
-- 0142(마켓 정산)·0143(교육 기관)과 함께 등록해야 한다. 0142도 아직 매니페스트에
-- 없어 매니페스트 검사는 이미 깨져 있는 상태(기존 드리프트)다.
-- 이 파일만으로는 매니페스트 검사가 통과하지 않는다.

BEGIN;

CREATE TABLE IF NOT EXISTS "organization_sso_provider" (
  "id" text PRIMARY KEY,
  "organization_id" text NOT NULL REFERENCES "production_organization"("id") ON DELETE CASCADE,
  "display_name" text NOT NULL,
  "issuer" text NOT NULL,
  "client_id" text NOT NULL,
  "client_secret_ciphertext" text NOT NULL,
  "allowed_domains" text[] NOT NULL DEFAULT '{}'::text[],
  "auto_provision" boolean NOT NULL DEFAULT false,
  "require_sso" boolean NOT NULL DEFAULT false,
  "enabled" boolean NOT NULL DEFAULT true,
  "created_by" text NOT NULL REFERENCES "user"("id"),
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "organization_sso_provider_display_name_check" CHECK (char_length(btrim("display_name")) BETWEEN 1 AND 80),
  CONSTRAINT "organization_sso_provider_issuer_check" CHECK ("issuer" ~ '^https://[^/?#]+(/[^?#]*)?$'),
  CONSTRAINT "organization_sso_provider_client_id_check" CHECK (char_length("client_id") BETWEEN 1 AND 320),
  CONSTRAINT "organization_sso_provider_ciphertext_check" CHECK (char_length("client_secret_ciphertext") BETWEEN 1 AND 8000),
  CONSTRAINT "organization_sso_provider_domains_check" CHECK (cardinality("allowed_domains") BETWEEN 1 AND 10)
);

CREATE UNIQUE INDEX IF NOT EXISTS "organization_sso_provider_org_issuer"
  ON "organization_sso_provider" ("organization_id", "issuer");
CREATE INDEX IF NOT EXISTS "organization_sso_provider_org"
  ON "organization_sso_provider" ("organization_id", "created_at");

COMMIT;
