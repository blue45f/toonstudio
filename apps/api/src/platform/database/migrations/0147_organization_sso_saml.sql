-- 조직 SSO에 SAML 2.0 제공자를 추가한다.
-- OIDC 제공자는 그대로 두고, 같은 organization_sso_provider 행에
-- kind(oidc|saml)를 더해 SAML IdP(Okta·OneLogin·ADFS 등)도 등록하게 한다.
-- issuer 컬럼은 SAML에서 IdP 엔티티 ID로 재사용한다(엔티티 ID가 곧 Issuer다).
-- client_id/client_secret은 OIDC 전용이라 SAML 행에서는 NULL을 허용한다.
-- 추가·완화형만: 컬럼 3개 추가, NOT NULL 완화 2개, CHECK 교체 1개.
-- issuer CHECK 교체는 기존 OIDC 행(https URL)에 영향을 주지 않는다.
-- 롤백: ALTER TABLE "organization_sso_provider"
--   DROP COLUMN "kind", DROP COLUMN "saml_sso_url",
--   DROP COLUMN "saml_certificate",
--   ALTER COLUMN "client_id" SET NOT NULL,
--   ALTER COLUMN "client_secret_ciphertext" SET NOT NULL,
--   DROP CONSTRAINT "organization_sso_provider_issuer_kind_check",
--   ADD CONSTRAINT "organization_sso_provider_issuer_check"
--     CHECK ("issuer" ~ '^https://[^/?#]+(/[^?#]*)?$');
--
-- 주의: 운영 마이그레이션 매니페스트(scripts/production-database-migrations.manifest)는
-- loadMigrationManifest()가 디렉토리와 정확히 일치하지 않으면 실패하므로
-- 0147을 매니페스트에 함께 등록한다. 0145·0146은 이미 등록돼 있다.

BEGIN;

SET LOCAL search_path = public, pg_catalog;

ALTER TABLE IF EXISTS "organization_sso_provider"
  ADD COLUMN IF NOT EXISTS "kind" text NOT NULL DEFAULT 'oidc',
  ADD COLUMN IF NOT EXISTS "saml_sso_url" text,
  ADD COLUMN IF NOT EXISTS "saml_certificate" text;

ALTER TABLE IF EXISTS "organization_sso_provider"
  ALTER COLUMN "client_id" DROP NOT NULL,
  ALTER COLUMN "client_secret_ciphertext" DROP NOT NULL;

-- issuer CHECK를 종류별 조건으로 교체한다. OIDC는 기존 https URL 규칙,
-- SAML은 공백·제어문자 없는 1~320자 엔티티 ID다.
ALTER TABLE IF EXISTS "organization_sso_provider"
  DROP CONSTRAINT IF EXISTS "organization_sso_provider_issuer_check";

ALTER TABLE IF EXISTS "organization_sso_provider"
  ADD CONSTRAINT "organization_sso_provider_kind_check"
    CHECK ("kind" in ('oidc', 'saml')),
  ADD CONSTRAINT "organization_sso_provider_issuer_kind_check"
    CHECK (
      ("kind" = 'oidc' and "issuer" ~ '^https://[^/?#]+(/[^?#]*)?$')
      or ("kind" = 'saml' and "issuer" ~ '^[^[:space:][:cntrl:]]{1,320}$')
    ),
  ADD CONSTRAINT "organization_sso_provider_oidc_fields_check"
    CHECK ("kind" <> 'oidc' or ("client_id" is not null and "client_secret_ciphertext" is not null)),
  ADD CONSTRAINT "organization_sso_provider_saml_fields_check"
    CHECK ("kind" <> 'saml' or ("saml_sso_url" is not null and "saml_certificate" is not null)),
  ADD CONSTRAINT "organization_sso_provider_saml_sso_url_check"
    CHECK ("saml_sso_url" is null or "saml_sso_url" ~ '^https://[^/?#]+(/[^?#]*)?(\?[^#]*)?$'),
  ADD CONSTRAINT "organization_sso_provider_saml_certificate_check"
    CHECK ("saml_certificate" is null
      or (char_length("saml_certificate") BETWEEN 1 AND 8192
        and "saml_certificate" ~ '^-----BEGIN CERTIFICATE-----'));

COMMIT;
