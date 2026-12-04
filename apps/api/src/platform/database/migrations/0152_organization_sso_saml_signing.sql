-- 조직 SSO SAML SP AuthnRequest 서명용 컬럼을 추가한다.
-- 서명은 기본적으로 꺼져 있다(기존 미서명 제공자가 그대로 동작한다).
-- 서명을 켜려면 SP 서명 개인키(암호화 저장)와 서명 인증서를 함께 등록한다.
-- 추가형만: 컬럼 4개 추가, CHECK 2개 추가.
-- 2개 CHECK 제약은 0057과 같은 DO 블록 가드로 추가한다(2026-12-04).
-- 제약이 이미 있으면 건너뛰고 없으면 추가하므로, 이미 적용된 DB에
-- 0152를 다시 실행해도 'already exists' 충돌 없이 넘어간다. 새로
-- 적용하는 DB에서는 기존과 동일하게 2개 제약이 모두 만들어진다.
-- 롤백: ALTER TABLE "organization_sso_provider"
--   DROP COLUMN "saml_sign_authn_request",
--   DROP COLUMN "saml_signature_algorithm",
--   DROP COLUMN "saml_signing_private_key_ciphertext",
--   DROP COLUMN "saml_signing_certificate",
--   DROP CONSTRAINT "organization_sso_provider_saml_signature_algorithm_check",
--   DROP CONSTRAINT "organization_sso_provider_saml_signing_check";
--
-- 주의: 운영 마이그레이션 매니페스트(scripts/production-database-migrations.manifest)는
-- loadMigrationManifest()가 디렉토리와 정확히 일치하지 않으면 실패하므로
-- 0152를 매니페스트에 함께 등록한다. 0145~0151은 이미 등록돼 있다.
-- 0148(LTI)·0149(Canvas)·0150(포트폴리오)·0151(루브릭)은 미병합 브랜치에만
-- 있어 이 브랜치에서는 매니페스트 연속성이 깨진다(SAML 0147 병합 후
-- LTI→Canvas→포트폴리오→루브릭 순으로 병합·리베이스하면 해소된다).

BEGIN;

SET LOCAL search_path = public, pg_catalog;

ALTER TABLE IF EXISTS "organization_sso_provider"
  ADD COLUMN IF NOT EXISTS "saml_sign_authn_request" boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "saml_signature_algorithm" text NOT NULL DEFAULT 'rsa-sha256',
  ADD COLUMN IF NOT EXISTS "saml_signing_private_key_ciphertext" text,
  ADD COLUMN IF NOT EXISTS "saml_signing_certificate" text;

-- 2개 CHECK 제약을 DO 블록 가드로 추가한다. 각 제약은 pg_constraint에
-- 없을 때만 추가하므로 부분 적용된 상태에서도 남은 제약만 채워진다.
DO $organization_sso_provider_saml_signing_constraints$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint
    WHERE conname = 'organization_sso_provider_saml_signature_algorithm_check'
      AND conrelid = 'public.organization_sso_provider'::regclass) THEN
    ALTER TABLE "organization_sso_provider"
      ADD CONSTRAINT "organization_sso_provider_saml_signature_algorithm_check"
        CHECK ("saml_signature_algorithm" in ('rsa-sha256', 'rsa-sha1'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint
    WHERE conname = 'organization_sso_provider_saml_signing_check'
      AND conrelid = 'public.organization_sso_provider'::regclass) THEN
    ALTER TABLE "organization_sso_provider"
      ADD CONSTRAINT "organization_sso_provider_saml_signing_check"
        CHECK (
          "saml_sign_authn_request" = false
          or ("saml_signing_private_key_ciphertext" is not null and "saml_signing_certificate" is not null)
        );
  END IF;
END
$organization_sso_provider_saml_signing_constraints$;

COMMIT;
