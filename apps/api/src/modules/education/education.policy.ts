// education.policy.ts — 교육 기관용 반·과제 관리 정책(순수 함수).
//
// 웹의 클래스룸 평가 기준표(`apps/web/src/domains/learn/classroom-critique-*`)와
// 같은 5축 루브릭을 쓴다. 축별 1–5점, 합계 25점 만점, 등급 경계는 웹과 동일하다
// (S ≥ 23, A ≥ 19, B ≥ 15, 그 외 C). 서버는 점수를 엄격히 검증하고
//(범위 밖·비정수·누락 축은 거부) 웹은 표시용으로 같은 경계를 재사용한다.
//
// 초대 코드는 평문으로 저장하지 않고 SHA-256 해시만 저장한다
// (community-cafe 초대 토큰과 같은 방식). 코드는 생성 응답에서 한 번만 보인다.

import { createHash, randomInt } from "node:crypto";

import type {
  EducationAssignmentStatus,
  EducationCanvasConnectionStatus,
  EducationCanvasFeedbackDeliveryStatus,
  EducationClassMemberStatus,
  EducationClassroomTemplateId,
  EducationClassRole,
  EducationClassStatus,
  EducationInstitutionKind,
  EducationInstitutionStatus,
  EducationLessonPlanAssignment,
  EducationLessonPlanDocument,
  EducationLessonPlanWeek,
  EducationLicenseStatus,
  EducationPortfolioExportKind,
  EducationPortfolioExportStatus,
  EducationRubricAxis,
  EducationRubricGrade,
  EducationRubricScoreMap,
  EducationSubmissionStatus,
} from "../../platform/database/schema/education.schema";

export type {
  EducationAssignmentStatus,
  EducationCanvasConnectionStatus,
  EducationCanvasFeedbackDeliveryStatus,
  EducationClassMemberStatus,
  EducationClassroomTemplateId,
  EducationClassRole,
  EducationClassStatus,
  EducationInstitutionKind,
  EducationInstitutionStatus,
  EducationLessonPlanAssignment,
  EducationLessonPlanDocument,
  EducationLessonPlanWeek,
  EducationLicenseStatus,
  EducationPortfolioExportKind,
  EducationPortfolioExportStatus,
  EducationRubricAxis,
  EducationRubricGrade,
  EducationRubricScoreMap,
  EducationSubmissionStatus,
};

/** 기관 종류 — 웹 교육 허브(EducationHubPage)의 분류와 같다. */
export const EDUCATION_INSTITUTION_KINDS: readonly EducationInstitutionKind[] =
  ["university", "academy", "public", "online"];

/** 반 구성원 역할. 기관 소유자는 별도로 기관 행의 ownerId로 가린다. */
export const EDUCATION_CLASS_ROLES: readonly EducationClassRole[] = [
  "instructor",
  "student",
];

/** 과제 제출 상태 — 웹 ClassroomSubmissionStatus와 같다. */
export const EDUCATION_SUBMISSION_STATUSES: readonly EducationSubmissionStatus[] =
  ["assigned", "submitted", "critiqued", "revised", "passed"];

/** 5축 루브릭 축 — 웹 FIVE_AXIS_RUBRIC_SPECS와 같은 식별자다. */
export const EDUCATION_RUBRIC_AXES: readonly EducationRubricAxis[] = [
  "direction-composition",
  "perspective-anatomy",
  "lineart-pressure",
  "balloon-readability",
  "finish-polish",
];

/** 등급 경계 — 웹 scoreToRubricGrade와 동일하다. */
export const EDUCATION_RUBRIC_GRADE_S_MIN = 23;
export const EDUCATION_RUBRIC_GRADE_A_MIN = 19;
export const EDUCATION_RUBRIC_GRADE_B_MIN = 15;
export const EDUCATION_RUBRIC_AXIS_MIN = 1;
export const EDUCATION_RUBRIC_AXIS_MAX = 5;
export const EDUCATION_RUBRIC_MAX_TOTAL = 25;

/** 수업 계획 템플릿 — 웹 CLASSROOM_TEMPLATES와 같은 식별자다. */
export const EDUCATION_CLASSROOM_TEMPLATE_IDS = [
  "webtoon-foundation",
  "story-direction",
  "visual-production",
] as const;

/** 수업 계획 한계 — 웹 learning-classroom.ts의 파서 한계와 같다. */
export const EDUCATION_MAX_WEEKS = 24;
export const EDUCATION_MAX_PLAN_ASSIGNMENTS = 100;
export const EDUCATION_MAX_WEEK_ITEMS = 12;

/** 초대 코드 — 읽기 쉬운 문자만 쓰고 0/O, 1/I는 제외한다. */
export const EDUCATION_INVITE_CODE_LENGTH = 12;
export const EDUCATION_INVITE_CODE_ALPHABET =
  "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export const EDUCATION_INVITE_TTL_DAYS = 30;
export const EDUCATION_INVITE_DEFAULT_MAX_USES = 100;

/** 기관 일괄 이용권 장부 한계 (실결제가 아니라 장부 기록이다). */
export const EDUCATION_MAX_LICENSE_SEATS = 10_000;
export const EDUCATION_MAX_LICENSE_AMOUNT_KRW = 100_000_000;

/** 포트폴리오 내보내기 — 다운로드 기한(24시간)과 과제 선택 상한. */
export const EDUCATION_PORTFOLIO_EXPORT_TTL_HOURS = 24;
export const EDUCATION_PORTFOLIO_EXPORT_MAX_ASSIGNMENTS = 100;

export function educationInstitutionKindLabel(
  kind: EducationInstitutionKind,
): string {
  switch (kind) {
    case "university":
      return "대학·학과";
    case "academy":
      return "학원";
    case "public":
      return "공공기관";
    case "online":
      return "온라인 교육";
  }
}

export function educationClassRoleLabel(role: EducationClassRole): string {
  return role === "instructor" ? "강사" : "학생";
}

export function educationSubmissionStatusLabel(
  status: EducationSubmissionStatus,
): string {
  switch (status) {
    case "assigned":
      return "배포됨";
    case "submitted":
      return "제출됨";
    case "critiqued":
      return "피드백 완료";
    case "revised":
      return "수정 제출됨";
    case "passed":
      return "통과";
  }
}

function normalizeText(value: unknown, maxLength: number): string | null {
  if (typeof value !== "string") return null;
  const normalized = value.normalize("NFKC").trim();
  if (!normalized || normalized.length > maxLength) return null;
  return normalized;
}

/** 기관·반·수업 계획 이름 (1–80자). */
export function normalizeEducationName(value: unknown): string | null {
  return normalizeText(value, 80);
}

/** 과제 제목 (1–160자). */
export function normalizeEducationTitle(value: unknown): string | null {
  return normalizeText(value, 160);
}

/** 과제 안내·피드백·장부 메모 (최대 1200자, 빈 문자열 허용). */
export function normalizeEducationNotes(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const normalized = value.normalize("NFKC").trim();
  if (normalized.length > 1200) return null;
  return normalized;
}

export function isEducationInstitutionKind(
  value: unknown,
): value is EducationInstitutionKind {
  return (
    typeof value === "string" &&
    (EDUCATION_INSTITUTION_KINDS as readonly string[]).includes(value)
  );
}

export function isEducationClassRole(
  value: unknown,
): value is EducationClassRole {
  return (
    typeof value === "string" &&
    (EDUCATION_CLASS_ROLES as readonly string[]).includes(value)
  );
}

export function isEducationClassroomTemplateId(
  value: unknown,
): value is EducationClassroomTemplateId {
  return (
    typeof value === "string" &&
    (EDUCATION_CLASSROOM_TEMPLATE_IDS as readonly string[]).includes(value)
  );
}

/**
 * 초대 코드 1개를 만든다. 평문은 호출자에게만 한 번 보인다.
 * 문자마다 randomInt로 뽑아 알파벳 길이에 관계없이 편향이 없다
 * (이전의 `randomBytes % alphabet.length`는 현재 32자 알파벳에서는
 * 256이 32로 나눠떨어져 편향이 없었지만, 알파벳이 바뀌면 조용히
 * 편향이 생기는 구조라 편향 없는 방식으로 바꿨다).
 */
export function createEducationInviteCode(): string {
  const alphabet = EDUCATION_INVITE_CODE_ALPHABET;
  let code = "";
  for (let index = 0; index < EDUCATION_INVITE_CODE_LENGTH; index += 1) {
    code += alphabet[randomInt(0, alphabet.length)];
  }
  return code;
}

/** 초대 코드의 저장용 해시 (SHA-256 hex). */
export function hashEducationInviteCode(code: string): string {
  return createHash("sha256").update(code, "utf8").digest("hex");
}

export function educationInviteExpiresAt(from: Date): Date {
  return new Date(
    from.getTime() + EDUCATION_INVITE_TTL_DAYS * 24 * 60 * 60 * 1000,
  );
}

export interface EducationRubricEvaluation {
  readonly scores: EducationRubricScoreMap;
  readonly totalScore: number;
  readonly grade: EducationRubricGrade;
}

/**
 * 5축 점수를 검증하고 합계·등급을 계산한다.
 * 축이 하나라도 없거나 정수가 아니거나 1–5 밖이면 null을 반환한다
 * (서비스가 BadRequest로 바꾼다).
 */
export function gradeRubricScores(
  input: unknown,
): EducationRubricEvaluation | null {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return null;
  }
  const record = input as Record<string, unknown>;
  const scores = {} as Record<EducationRubricAxis, number>;
  let total = 0;
  for (const axis of EDUCATION_RUBRIC_AXES) {
    const value = record[axis];
    if (
      typeof value !== "number" ||
      !Number.isInteger(value) ||
      value < EDUCATION_RUBRIC_AXIS_MIN ||
      value > EDUCATION_RUBRIC_AXIS_MAX
    ) {
      return null;
    }
    scores[axis] = value;
    total += value;
  }
  const grade: EducationRubricGrade =
    total >= EDUCATION_RUBRIC_GRADE_S_MIN
      ? "S"
      : total >= EDUCATION_RUBRIC_GRADE_A_MIN
        ? "A"
        : total >= EDUCATION_RUBRIC_GRADE_B_MIN
          ? "B"
          : "C";
  return { scores, totalScore: total, grade };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isStringArray(
  value: unknown,
  maxItems: number,
  maxItemLength: number,
): value is readonly string[] {
  if (!Array.isArray(value) || value.length > maxItems) return false;
  return value.every(
    (item) =>
      typeof item === "string" &&
      item.length > 0 &&
      item.length <= maxItemLength,
  );
}

/**
 * 수업 계획 문서를 검증한다. 웹 파서(parseClassroomPlan)의 한계와 같은
 * 상한을 적용해 브라우저 로컬 계획을 그대로 받아올 수 있게 한다.
 * 실패하면 사람이 읽을 수 있는 이유를 돌려준다.
 */
export function validateLessonPlanDocument(
  input: unknown,
): { ok: true; document: EducationLessonPlanDocument } | { ok: false; reason: string } {
  if (!isRecord(input)) {
    return { ok: false, reason: "수업 계획 문서가 아니에요." };
  }
  if (input.version !== 1) {
    return { ok: false, reason: "지원하지 않는 수업 계획 버전이에요." };
  }
  const name = normalizeEducationName(input.name);
  if (!name) {
    return { ok: false, reason: "수업 계획 이름이 비어 있거나 너무 길어요." };
  }
  if (!isEducationClassroomTemplateId(input.templateId)) {
    return { ok: false, reason: "알 수 없는 수업 템플릿이에요." };
  }
  if (
    typeof input.updatedAt !== "string" ||
    Number.isNaN(Date.parse(input.updatedAt))
  ) {
    return { ok: false, reason: "수업 계획 갱신 시각이 올바르지 않아요." };
  }
  if (
    !Array.isArray(input.weeks) ||
    input.weeks.length === 0 ||
    input.weeks.length > EDUCATION_MAX_WEEKS
  ) {
    return {
      ok: false,
      reason: `수업 계획은 1–${EDUCATION_MAX_WEEKS}주까지 구성할 수 있어요.`,
    };
  }
  const weeks: EducationLessonPlanWeek[] = [];
  for (let index = 0; index < input.weeks.length; index += 1) {
    const raw = input.weeks[index];
    if (!isRecord(raw)) {
      return { ok: false, reason: `${index + 1}주차 내용이 올바르지 않아요.` };
    }
    if (raw.week !== index + 1) {
      return { ok: false, reason: "주차 번호가 순서대로 이어지지 않아요." };
    }
    const title = normalizeText(raw.title, 160);
    if (!title) {
      return {
        ok: false,
        reason: `${index + 1}주차 제목이 비어 있거나 너무 길어요.`,
      };
    }
    const summary = normalizeText(raw.summary, 1200);
    if (summary === null) {
      return {
        ok: false,
        reason: `${index + 1}주차 설명이 너무 길어요.`,
      };
    }
    if (!isStringArray(raw.lessonIds, EDUCATION_MAX_WEEK_ITEMS, 120)) {
      return {
        ok: false,
        reason: `${index + 1}주차 강좌 연결이 올바르지 않아요.`,
      };
    }
    if (!isStringArray(raw.resourceIds, EDUCATION_MAX_WEEK_ITEMS, 120)) {
      return {
        ok: false,
        reason: `${index + 1}주차 자료 연결이 올바르지 않아요.`,
      };
    }
    weeks.push({
      week: index + 1,
      title,
      summary,
      lessonIds: raw.lessonIds,
      resourceIds: raw.resourceIds,
    });
  }
  if (
    !Array.isArray(input.assignments) ||
    input.assignments.length > EDUCATION_MAX_PLAN_ASSIGNMENTS
  ) {
    return {
      ok: false,
      reason: `수업 계획 과제는 최대 ${EDUCATION_MAX_PLAN_ASSIGNMENTS}개까지 저장할 수 있어요.`,
    };
  }
  const assignments: EducationLessonPlanAssignment[] = [];
  for (const raw of input.assignments) {
    if (!isRecord(raw)) {
      return { ok: false, reason: "과제 항목이 올바르지 않아요." };
    }
    if (typeof raw.id !== "string" || !raw.id || raw.id.length > 120) {
      return { ok: false, reason: "과제 식별자가 올바르지 않아요." };
    }
    const title = normalizeEducationTitle(raw.title);
    if (!title) {
      return { ok: false, reason: "과제 제목이 비어 있거나 너무 길어요." };
    }
    if (
      typeof raw.week !== "number" ||
      !Number.isInteger(raw.week) ||
      raw.week < 1 ||
      raw.week > weeks.length
    ) {
      return { ok: false, reason: "과제 주차가 수업 계획 범위를 벗어났어요." };
    }
    if (
      raw.lessonId !== null &&
      (typeof raw.lessonId !== "string" || raw.lessonId.length > 120)
    ) {
      return { ok: false, reason: "과제 연결 강좌가 올바르지 않아요." };
    }
    if (typeof raw.dueDate !== "string" || raw.dueDate.length > 20) {
      return { ok: false, reason: "과제 마감일이 올바르지 않아요." };
    }
    const notes = normalizeEducationNotes(raw.notes);
    if (notes === null) {
      return { ok: false, reason: "과제 안내가 너무 길어요." };
    }
    if (typeof raw.completed !== "boolean") {
      return { ok: false, reason: "과제 완료 표시가 올바르지 않아요." };
    }
    assignments.push({
      id: raw.id,
      title,
      week: raw.week,
      lessonId: raw.lessonId,
      dueDate: raw.dueDate,
      notes,
      completed: raw.completed,
    });
  }
  return {
    ok: true,
    document: {
      version: 1,
      name,
      templateId: input.templateId,
      weeks,
      assignments,
      updatedAt: input.updatedAt,
    },
  };
}
