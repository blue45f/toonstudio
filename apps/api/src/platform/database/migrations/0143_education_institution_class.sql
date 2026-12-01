-- 교육 기관용 반·과제 관리.
-- 기관 계정, 반, 반 구성원·초대 코드, 반 공유 수업 계획, 과제·제출·채점,
-- 기관 일괄 이용권 장부를 만든다.
-- 수업 계획은 지금까지 브라우저 로컬에만 있었고, 과제 제출·채점 서버가
-- 없었다. 반마다 수업 계획 1건을 서버에 저장하고, 과제 배포 시 반 학생
-- 마다 `assigned` 제출 행을 먼저 만든다. 채점은 웹 클래스룸과 같은
-- 5축 루브릭(축별 1–5점, 합계 25점, S ≥ 23·A ≥ 19·B ≥ 15)을 쓴다.
-- 기관 일괄 이용권은 사업자 등록 전이라 실결제(PG 호출·현금 수납)가
-- 아니라 장부 기록만 한다. 실결제 연동은 후속 과제다.
-- 추가형만: 신규 테이블 9개 + 인덱스.
-- 롤백: DROP TABLE IF EXISTS "education_license_ledger";
--   DROP TABLE IF EXISTS "education_grade";
--   DROP TABLE IF EXISTS "education_submission";
--   DROP TABLE IF EXISTS "education_assignment";
--   DROP TABLE IF EXISTS "education_lesson_plan";
--   DROP TABLE IF EXISTS "education_class_invite";
--   DROP TABLE IF EXISTS "education_class_member";
--   DROP TABLE IF EXISTS "education_class";
--   DROP TABLE IF EXISTS "education_institution";
--
-- 주의: 운영 마이그레이션 매니페스트(scripts/production-database-migrations.manifest)는
-- 0141까지만 등록돼 있고 0142도 미등록 상태다. 이 파일(0143)은 매니페스트에
-- 등록하지 않는다. PR #3088 머지 뒤 0136~0142와 함께 갱신해야 한다.

BEGIN;

SET LOCAL search_path = public, pg_catalog;

CREATE TABLE IF NOT EXISTS "education_institution" (
  "id" text PRIMARY KEY,
  "name" text NOT NULL,
  "kind" text NOT NULL,
  "region" text NOT NULL DEFAULT '',
  "contactEmail" text NOT NULL DEFAULT '',
  "ownerId" text NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
  "status" text NOT NULL DEFAULT 'active',
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "updatedAt" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "education_institution_kind_check"
    CHECK ("kind" in ('university', 'academy', 'public', 'online')),
  CONSTRAINT "education_institution_status_check"
    CHECK ("status" in ('active', 'suspended'))
);

CREATE INDEX IF NOT EXISTS "idx_education_institution_owner_created"
  ON "education_institution" ("ownerId", "createdAt");

CREATE TABLE IF NOT EXISTS "education_class" (
  "id" text PRIMARY KEY,
  "institutionId" text NOT NULL REFERENCES "education_institution"("id") ON DELETE CASCADE,
  "name" text NOT NULL,
  "templateId" text NOT NULL,
  "description" text NOT NULL DEFAULT '',
  "status" text NOT NULL DEFAULT 'active',
  "createdBy" text NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "updatedAt" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "education_class_status_check"
    CHECK ("status" in ('active', 'archived')),
  CONSTRAINT "education_class_template_check"
    CHECK ("templateId" in ('webtoon-foundation', 'story-direction', 'visual-production'))
);

CREATE INDEX IF NOT EXISTS "idx_education_class_institution_created"
  ON "education_class" ("institutionId", "createdAt");

CREATE TABLE IF NOT EXISTS "education_class_member" (
  "id" text PRIMARY KEY,
  "classId" text NOT NULL REFERENCES "education_class"("id") ON DELETE CASCADE,
  "userId" text NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
  "role" text NOT NULL,
  "status" text NOT NULL DEFAULT 'active',
  "joinedAt" timestamptz NOT NULL DEFAULT now(),
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "updatedAt" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "education_class_member_role_check"
    CHECK ("role" in ('instructor', 'student')),
  CONSTRAINT "education_class_member_status_check"
    CHECK ("status" in ('active', 'removed'))
);

CREATE UNIQUE INDEX IF NOT EXISTS "uq_education_class_member_class_user"
  ON "education_class_member" ("classId", "userId");

CREATE INDEX IF NOT EXISTS "idx_education_class_member_class"
  ON "education_class_member" ("classId");

CREATE TABLE IF NOT EXISTS "education_class_invite" (
  "id" text PRIMARY KEY,
  "classId" text NOT NULL REFERENCES "education_class"("id") ON DELETE CASCADE,
  "role" text NOT NULL,
  "codeHash" text NOT NULL,
  "createdBy" text NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
  "expiresAt" timestamptz NOT NULL,
  "maxUses" integer NOT NULL,
  "usedCount" integer NOT NULL DEFAULT 0,
  "revokedAt" timestamptz,
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "education_class_invite_role_check"
    CHECK ("role" in ('instructor', 'student')),
  CONSTRAINT "education_class_invite_uses_check"
    CHECK ("maxUses" > 0 and "usedCount" >= 0 and "usedCount" <= "maxUses")
);

CREATE UNIQUE INDEX IF NOT EXISTS "uq_education_class_invite_code_hash"
  ON "education_class_invite" ("codeHash");

CREATE INDEX IF NOT EXISTS "idx_education_class_invite_class"
  ON "education_class_invite" ("classId");

CREATE TABLE IF NOT EXISTS "education_lesson_plan" (
  "id" text PRIMARY KEY,
  "classId" text NOT NULL REFERENCES "education_class"("id") ON DELETE CASCADE,
  "ownerId" text NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
  "name" text NOT NULL,
  "templateId" text NOT NULL,
  "document" jsonb NOT NULL,
  "revision" integer NOT NULL DEFAULT 1,
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "updatedAt" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "education_lesson_plan_revision_check"
    CHECK ("revision" >= 1),
  CONSTRAINT "education_lesson_plan_template_check"
    CHECK ("templateId" in ('webtoon-foundation', 'story-direction', 'visual-production'))
);

CREATE UNIQUE INDEX IF NOT EXISTS "uq_education_lesson_plan_class"
  ON "education_lesson_plan" ("classId");

CREATE TABLE IF NOT EXISTS "education_assignment" (
  "id" text PRIMARY KEY,
  "classId" text NOT NULL REFERENCES "education_class"("id") ON DELETE CASCADE,
  "title" text NOT NULL,
  "week" integer NOT NULL,
  "lessonId" text,
  "dueDate" text NOT NULL DEFAULT '',
  "notes" text NOT NULL DEFAULT '',
  "status" text NOT NULL DEFAULT 'open',
  "createdBy" text NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "updatedAt" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "education_assignment_week_check"
    CHECK ("week" >= 1 and "week" <= 24),
  CONSTRAINT "education_assignment_status_check"
    CHECK ("status" in ('open', 'closed'))
);

CREATE INDEX IF NOT EXISTS "idx_education_assignment_class_created"
  ON "education_assignment" ("classId", "createdAt");

CREATE TABLE IF NOT EXISTS "education_submission" (
  "id" text PRIMARY KEY,
  "assignmentId" text NOT NULL REFERENCES "education_assignment"("id") ON DELETE CASCADE,
  "studentId" text NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
  "status" text NOT NULL DEFAULT 'assigned',
  "contentRef" text NOT NULL DEFAULT '',
  "submittedAt" timestamptz,
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "updatedAt" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "education_submission_status_check"
    CHECK ("status" in ('assigned', 'submitted', 'critiqued', 'revised', 'passed'))
);

CREATE UNIQUE INDEX IF NOT EXISTS "uq_education_submission_assignment_student"
  ON "education_submission" ("assignmentId", "studentId");

CREATE INDEX IF NOT EXISTS "idx_education_submission_assignment"
  ON "education_submission" ("assignmentId");

CREATE TABLE IF NOT EXISTS "education_grade" (
  "id" text PRIMARY KEY,
  "submissionId" text NOT NULL REFERENCES "education_submission"("id") ON DELETE CASCADE,
  "graderId" text NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
  "scores" jsonb NOT NULL,
  "totalScore" integer NOT NULL,
  "grade" text NOT NULL,
  "feedback" text NOT NULL DEFAULT '',
  "gradedAt" timestamptz NOT NULL DEFAULT now(),
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "updatedAt" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "education_grade_total_check"
    CHECK ("totalScore" >= 5 and "totalScore" <= 25),
  CONSTRAINT "education_grade_value_check"
    CHECK ("grade" in ('S', 'A', 'B', 'C'))
);

CREATE UNIQUE INDEX IF NOT EXISTS "uq_education_grade_submission"
  ON "education_grade" ("submissionId");

CREATE TABLE IF NOT EXISTS "education_license_ledger" (
  "id" text PRIMARY KEY,
  "institutionId" text NOT NULL REFERENCES "education_institution"("id") ON DELETE CASCADE,
  "seats" integer NOT NULL,
  "amountKrw" integer NOT NULL,
  "currency" text NOT NULL DEFAULT 'KRW',
  "status" text NOT NULL DEFAULT 'recorded',
  "note" text NOT NULL DEFAULT '',
  "recordedBy" text NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
  "recordedAt" timestamptz NOT NULL DEFAULT now(),
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "updatedAt" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "education_license_ledger_seats_check"
    CHECK ("seats" >= 1 and "seats" <= 10000),
  CONSTRAINT "education_license_ledger_amount_check"
    CHECK ("amountKrw" >= 0 and "amountKrw" <= 100000000),
  CONSTRAINT "education_license_ledger_status_check"
    CHECK ("status" in ('recorded', 'voided'))
);

CREATE INDEX IF NOT EXISTS "idx_education_license_ledger_institution"
  ON "education_license_ledger" ("institutionId");

COMMIT;
