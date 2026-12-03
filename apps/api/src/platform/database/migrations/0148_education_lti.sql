-- 교육 LTI 1.3 연동 (Tool Provider).
-- 기관 소유자가 LMS(Canvas·Moodle 등)를 플랫폼으로 등록하고, LTI 런치로
-- 들어온 학습자를 반·과제에 연결한다. 5축 루브릭 채점 점수는 AGS로
-- LMS에 돌려보낼 수 있다. 런치 검증은 플랫폼 JWKS로 id_token 서명을
-- 확인하고, deployment_id가 등록된 플랫폼의 것만 허용한다.
-- 추가형만: 신규 테이블 4개 + 인덱스.
-- 롤백: DROP TABLE IF EXISTS "education_lti_launch";
--   DROP TABLE IF EXISTS "education_lti_resource_link";
--   DROP TABLE IF EXISTS "education_lti_context";
--   DROP TABLE IF EXISTS "education_lti_platform";
--
-- 주의: 0147(SAML)은 아직 main에 합쳐지지 않았다. 이 파일(0148)을
-- 매니페스트에 등록하면 loadMigrationManifest()의 연속성 검사가 0147
-- 누락으로 실패한다. SAML PR이 먼저 합쳐지거나 합친 뒤 리베이스하면
-- 해소된다. 이 브랜치의 LTI PR은 SAML PR보다 먼저 합치지 말 것.

BEGIN;

SET LOCAL search_path = public, pg_catalog;

CREATE TABLE IF NOT EXISTS "education_lti_platform" (
  "id" text PRIMARY KEY,
  "institutionId" text NOT NULL REFERENCES "education_institution"("id") ON DELETE CASCADE,
  "name" text NOT NULL,
  "issuer" text NOT NULL,
  "clientId" text NOT NULL,
  "authLoginUrl" text NOT NULL,
  "authTokenUrl" text NOT NULL,
  "keySetUrl" text NOT NULL,
  "deploymentId" text NOT NULL,
  "status" text NOT NULL DEFAULT 'active',
  "createdBy" text NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "updatedAt" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "education_lti_platform_status_check"
    CHECK ("status" in ('active', 'disabled')),
  CONSTRAINT "uq_education_lti_platform_issuer_client_deployment"
    UNIQUE ("issuer", "clientId", "deploymentId")
);

CREATE INDEX IF NOT EXISTS "idx_education_lti_platform_institution"
  ON "education_lti_platform" ("institutionId");

CREATE TABLE IF NOT EXISTS "education_lti_context" (
  "id" text PRIMARY KEY,
  "platformId" text NOT NULL REFERENCES "education_lti_platform"("id") ON DELETE CASCADE,
  "contextId" text NOT NULL,
  "classId" text NOT NULL REFERENCES "education_class"("id") ON DELETE CASCADE,
  "title" text NOT NULL DEFAULT '',
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "updatedAt" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "uq_education_lti_context_platform_context"
    UNIQUE ("platformId", "contextId")
);

CREATE INDEX IF NOT EXISTS "idx_education_lti_context_class"
  ON "education_lti_context" ("classId");

CREATE TABLE IF NOT EXISTS "education_lti_resource_link" (
  "id" text PRIMARY KEY,
  "platformId" text NOT NULL REFERENCES "education_lti_platform"("id") ON DELETE CASCADE,
  "resourceLinkId" text NOT NULL,
  "assignmentId" text NOT NULL REFERENCES "education_assignment"("id") ON DELETE CASCADE,
  "title" text NOT NULL DEFAULT '',
  "lineitemUrl" text,
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "updatedAt" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "uq_education_lti_resource_link_platform_link"
    UNIQUE ("platformId", "resourceLinkId")
);

CREATE INDEX IF NOT EXISTS "idx_education_lti_resource_link_assignment"
  ON "education_lti_resource_link" ("assignmentId");

CREATE TABLE IF NOT EXISTS "education_lti_launch" (
  "id" text PRIMARY KEY,
  "platformId" text NOT NULL REFERENCES "education_lti_platform"("id") ON DELETE CASCADE,
  "deploymentId" text NOT NULL,
  "messageType" text NOT NULL,
  "userId" text NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
  "ltiSub" text NOT NULL,
  "contextId" text,
  "resourceLinkId" text,
  "roles" jsonb NOT NULL DEFAULT '[]'::jsonb,
  "lineitemUrl" text,
  "targetLinkUri" text,
  "deepLinkReturnUrl" text,
  "deepLinkData" text,
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "education_lti_launch_message_type_check"
    CHECK ("messageType" in ('resource-link', 'deep-linking'))
);

CREATE INDEX IF NOT EXISTS "idx_education_lti_launch_platform_user"
  ON "education_lti_launch" ("platformId", "userId", "createdAt");

CREATE INDEX IF NOT EXISTS "idx_education_lti_launch_resource_link"
  ON "education_lti_launch" ("platformId", "resourceLinkId", "createdAt");

COMMIT;
