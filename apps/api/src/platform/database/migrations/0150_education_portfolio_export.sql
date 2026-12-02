-- 교육 포트폴리오 서버 내보내기.
-- 학습자 본인의 포트폴리오(personal) 또는 반 전체 포트폴리오(class)를
-- 서버에서 ZIP으로 묶어 내보낸다. 요청은 비동기로 처리한다: pending으로
-- 만들고 생성 뒤 ready가 되면 24시간 안에 내려받을 수 있고, 기한이
-- 지나면 expired가 된다. 파일 본문은 ZIP 바이트 그대로 bytea에 두고,
-- 무결성은 fileSha256으로 확인한다.
-- 추가형만: 신규 테이블 1개 + 인덱스.
-- 롤백: DROP TABLE IF EXISTS "education_portfolio_export";
--
-- 주의: 0147(SAML)·0148(LTI)·0149(Canvas 피드백)은 아직 main에 합쳐지지
-- 않았다. 이 파일(0150)을 매니페스트에 등록하면 loadMigrationManifest()의
-- 연속성 검사가 0147·0148·0149 누락으로 이 브랜치에서 실패한다.
-- SAML PR, LTI PR, Canvas PR이 순서대로 합쳐진 뒤 리베이스하면 해소된다.
-- 이 브랜치의 포트폴리오 PR은 Canvas PR보다 먼저 합치지 말 것.
-- 리베이스 시 apiDatabaseFiles를 211로 올려야 한다(SAML·LTI·Canvas·
-- 포트폴리오가 각각 208로 올렸다).

BEGIN;

SET LOCAL search_path = public, pg_catalog;

CREATE TABLE IF NOT EXISTS "education_portfolio_export" (
  "id" text PRIMARY KEY,
  "classId" text NOT NULL REFERENCES "education_class"("id") ON DELETE CASCADE,
  "studentId" text REFERENCES "user"("id") ON DELETE CASCADE,
  "requestedBy" text NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
  "kind" text NOT NULL,
  "assignmentIds" jsonb,
  "fromWeek" integer,
  "toWeek" integer,
  "status" text NOT NULL DEFAULT 'pending',
  "fileSha256" text,
  "fileSizeBytes" integer,
  "fileBytes" bytea,
  "error" text NOT NULL DEFAULT '',
  "expiresAt" timestamptz,
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "updatedAt" timestamptz NOT NULL DEFAULT now(),
  CHECK ("kind" in ('personal', 'class')),
  CHECK ("status" in ('pending', 'ready', 'failed', 'expired')),
  CHECK ("kind" <> 'personal' or "studentId" is not null),
  CHECK (("fromWeek" is null or ("fromWeek" >= 1 and "fromWeek" <= 24)) and ("toWeek" is null or ("toWeek" >= 1 and "toWeek" <= 24)) and ("fromWeek" is null or "toWeek" is null or "fromWeek" <= "toWeek")),
  CHECK ("fileSizeBytes" is null or "fileSizeBytes" >= 0),
  CHECK ("status" <> 'ready' or ("fileBytes" is not null and "fileSha256" is not null and "fileSizeBytes" is not null and "expiresAt" is not null))
);

CREATE INDEX IF NOT EXISTS "idx_education_portfolio_export_class_created"
  ON "education_portfolio_export" ("classId", "createdAt");
CREATE INDEX IF NOT EXISTS "idx_education_portfolio_export_requested_by"
  ON "education_portfolio_export" ("requestedBy");

COMMIT;
