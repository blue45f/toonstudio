-- 교육 Canvas 루브릭 평가(rubric_assessment) 매핑.
-- 기관의 Canvas 과제(course/assignment)마다 ToonStudio 5축 루브릭
-- 축을 Canvas 루브릭 기준(criterion) 식별자에 연결한다. 매핑이
-- 있으면 피드백 전송 때 코멘트와 같은 Canvas API 호출로 기준별
-- 점수(rubric_assessment)를 함께 보낸다. pointsPossible은 Canvas
-- 기준의 만점(기본값 5)으로, ToonStudio 1~5점 점수를 이 만점에
-- 비례해 환산한다. 매핑이 없으면 코멘트만 보낸다.
-- 추가형만: 신규 테이블 1개 + 인덱스.
-- 롤백: DROP TABLE IF EXISTS "education_canvas_rubric_mapping";
--
-- 주의: 0147(SAML)·0148(LTI)·0150(포트폴리오)은 아직 main에
-- 합쳐지지 않았다. 이 파일(0151)을 매니페스트에 등록하면
-- loadMigrationManifest()의 연속성 검사가 0147·0148·0150 누락으로
-- 이 브랜치에서 실패한다. SAML·LTI·Canvas·포트폴리오 PR이 순서대로
-- 합쳐진 뒤 리베이스하면 해소된다. 이 브랜치의 rubric_assessment
-- PR은 포트폴리오 PR보다 먼저 합치지 말 것. 이 브랜치는
-- apiDatabaseFiles를 209로 올린다(Canvas 베이스 208 + 마이그레이션
-- 1개). SAML·LTI·Canvas·포트폴리오 병합 후 리베이스 시에는 212로
-- 올려야 한다.

BEGIN;

SET LOCAL search_path = public, pg_catalog;

CREATE TABLE IF NOT EXISTS "education_canvas_rubric_mapping" (
  "id" text PRIMARY KEY,
  "institutionId" text NOT NULL REFERENCES "education_institution"("id") ON DELETE CASCADE,
  "canvasCourseId" text NOT NULL,
  "canvasAssignmentId" text NOT NULL,
  "axis" text NOT NULL,
  "criterionId" text NOT NULL,
  "pointsPossible" real NOT NULL DEFAULT 5,
  "createdBy" text NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "updatedAt" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "education_canvas_rubric_mapping_axis_check"
    CHECK ("axis" in ('direction-composition', 'perspective-anatomy', 'lineart-pressure', 'balloon-readability', 'finish-polish')),
  CONSTRAINT "education_canvas_rubric_mapping_criterion_check"
    CHECK (char_length(btrim("criterionId")) between 1 and 128),
  CONSTRAINT "education_canvas_rubric_mapping_points_check"
    CHECK ("pointsPossible" >= 0.5 and "pointsPossible" <= 100),
  CONSTRAINT "uq_education_canvas_rubric_mapping_axis"
    UNIQUE ("institutionId", "canvasCourseId", "canvasAssignmentId", "axis")
);

CREATE INDEX IF NOT EXISTS "idx_education_canvas_rubric_mapping_assignment"
  ON "education_canvas_rubric_mapping" ("institutionId", "canvasCourseId", "canvasAssignmentId");

COMMIT;
