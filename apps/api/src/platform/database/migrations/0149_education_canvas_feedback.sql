-- 교육 Canvas 피드백 연동.
-- 기관 소유자가 Canvas LMS 연결(Canvas 도메인 + API 토큰)을 등록하면,
-- 강사가 채점한 피드백(5축 루브릭 점수·등급·코멘트)을 Canvas 과제
-- 제출(submission)에 코멘트로 전달할 수 있다. Canvas 과제·사용자
-- 식별자는 전송 요청에 담는다(LTI 런치에서 온 과제·제출은 Canvas
-- course/assignment/user 식별자를 갖고 있을 때만 전송한다).
-- API 토큰은 평문이 아니라 AES-256-GCM 봉투로 저장한다.
-- 추가형만: 신규 테이블 2개 + 인덱스.
-- 롤백: DROP TABLE IF EXISTS "education_canvas_feedback_delivery";
--   DROP TABLE IF EXISTS "education_canvas_connection";
--
-- 주의: 0147(SAML)·0148(LTI)은 아직 main에 합쳐지지 않았다. 이 파일
-- (0149)을 매니페스트에 등록하면 loadMigrationManifest()의 연속성
-- 검사가 0147·0148 누락으로 이 브랜치에서 실패한다. SAML PR, LTI PR이
-- 순서대로 합쳐진 뒤 리베이스하면 해소된다. 이 브랜치의 Canvas PR은
-- LTI PR보다 먼저 합치지 말 것. 리베이스 시 apiDatabaseFiles를
-- 210으로 올려야 한다(SAML·LTI·Canvas가 각각 208로 올렸다).

BEGIN;

SET LOCAL search_path = public, pg_catalog;

CREATE TABLE IF NOT EXISTS "education_canvas_connection" (
  "id" text PRIMARY KEY,
  "institutionId" text NOT NULL REFERENCES "education_institution"("id") ON DELETE CASCADE,
  "canvasBaseUrl" text NOT NULL,
  "apiTokenEncrypted" text NOT NULL,
  "status" text NOT NULL DEFAULT 'active',
  "createdBy" text NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "updatedAt" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "education_canvas_connection_status_check"
    CHECK ("status" in ('active', 'disabled')),
  CONSTRAINT "uq_education_canvas_connection_institution"
    UNIQUE ("institutionId")
);

CREATE INDEX IF NOT EXISTS "idx_education_canvas_connection_institution"
  ON "education_canvas_connection" ("institutionId");

CREATE TABLE IF NOT EXISTS "education_canvas_feedback_delivery" (
  "id" text PRIMARY KEY,
  "gradeId" text NOT NULL REFERENCES "education_grade"("id") ON DELETE CASCADE,
  "submissionId" text NOT NULL REFERENCES "education_submission"("id") ON DELETE CASCADE,
  "canvasCourseId" text NOT NULL,
  "canvasAssignmentId" text NOT NULL,
  "canvasUserId" text NOT NULL,
  "feedbackHash" text NOT NULL,
  "status" text NOT NULL DEFAULT 'sent',
  "canvasCommentId" text,
  "errorMessage" text NOT NULL DEFAULT '',
  "attemptedAt" timestamptz NOT NULL DEFAULT now(),
  "sentAt" timestamptz,
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "updatedAt" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "education_canvas_feedback_delivery_status_check"
    CHECK ("status" in ('sent', 'failed'))
);

CREATE UNIQUE INDEX IF NOT EXISTS "uq_education_canvas_delivery_sent_content"
  ON "education_canvas_feedback_delivery" ("gradeId", "feedbackHash")
  WHERE "status" = 'sent';

CREATE INDEX IF NOT EXISTS "idx_education_canvas_delivery_submission"
  ON "education_canvas_feedback_delivery" ("submissionId");

CREATE INDEX IF NOT EXISTS "idx_education_canvas_delivery_grade"
  ON "education_canvas_feedback_delivery" ("gradeId");

COMMIT;
