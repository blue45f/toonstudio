import {
  check,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";

import { users } from "./auth.schema";
import { bytea } from "./common.schema";

/** 기관 종류 — 웹 교육 허브(EducationHubPage)의 분류와 같다. */
export type EducationInstitutionKind =
  | "university"
  | "academy"
  | "public"
  | "online";

export type EducationInstitutionStatus = "active" | "suspended";

/** 반 구성원 역할. 기관 소유자는 별도로 기관 행의 ownerId로 가린다. */
export type EducationClassRole = "instructor" | "student";

export type EducationClassStatus = "active" | "archived";

export type EducationClassMemberStatus = "active" | "removed";

/** 과제 제출 상태 — 웹 ClassroomSubmissionStatus와 같다. */
export type EducationSubmissionStatus =
  | "assigned"
  | "submitted"
  | "critiqued"
  | "revised"
  | "passed";

export type EducationAssignmentStatus = "open" | "closed";

export type EducationLicenseStatus = "recorded" | "voided";

/** 5축 루브릭 축 — 웹 FIVE_AXIS_RUBRIC_SPECS와 같은 식별자다. */
export type EducationRubricAxis =
  | "direction-composition"
  | "perspective-anatomy"
  | "lineart-pressure"
  | "balloon-readability"
  | "finish-polish";

export type EducationRubricGrade = "S" | "A" | "B" | "C";

export type EducationRubricScoreMap = Readonly<
  Record<EducationRubricAxis, number>
>;

/** 수업 계획 템플릿 — 웹 CLASSROOM_TEMPLATES와 같은 식별자다. */
export type EducationClassroomTemplateId =
  | "webtoon-foundation"
  | "story-direction"
  | "visual-production";

/** 서버에 저장하는 수업 계획 문서 (웹 ClassroomPlan v1과 같은 모양). */
export interface EducationLessonPlanWeek {
  readonly week: number;
  readonly title: string;
  readonly summary: string;
  readonly lessonIds: readonly string[];
  readonly resourceIds: readonly string[];
}

export interface EducationLessonPlanAssignment {
  readonly id: string;
  readonly title: string;
  readonly week: number;
  readonly lessonId: string | null;
  readonly dueDate: string;
  readonly notes: string;
  readonly completed: boolean;
}

export interface EducationLessonPlanDocument {
  readonly version: 1;
  readonly name: string;
  readonly templateId: EducationClassroomTemplateId;
  readonly weeks: readonly EducationLessonPlanWeek[];
  readonly assignments: readonly EducationLessonPlanAssignment[];
  readonly updatedAt: string;
}

/**
 * 교육 기관 계정.
 *
 * 학과·학원이 기관 계정을 만들고 반을 개설하는 단위다. 소유자(ownerId)가
 * 기관 관리자이며, 반 단위 구성원은 education_class_member로 관리한다.
 * 기관 일괄 이용권은 실결제가 아니라 education_license_ledger 장부 기록이다
 * (사업자 등록 전).
 */
export const educationInstitutions = pgTable(
  "education_institution",
  {
    id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
    name: text("name").notNull(),
    kind: text("kind").$type<EducationInstitutionKind>().notNull(),
    region: text("region").notNull().default(""),
    contactEmail: text("contactEmail").notNull().default(""),
    ownerId: text("ownerId")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    status: text("status").$type<EducationInstitutionStatus>().notNull().default("active"),
    createdAt: timestamp("createdAt", { mode: "date", withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updatedAt", { mode: "date", withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("idx_education_institution_owner_created").on(
      table.ownerId,
      table.createdAt,
    ),
    check(
      "education_institution_kind_check",
      sql`${table.kind} in ('university', 'academy', 'public', 'online')`,
    ),
    check(
      "education_institution_status_check",
      sql`${table.status} in ('active', 'suspended')`,
    ),
  ],
);

/**
 * 기관이 개설한 반.
 *
 * 반은 강사·학생 구성원을 갖고 과제·수업 계획을 공유하는 단위다.
 * templateId는 웹 클래스룸 템플릿(webtoon-foundation 등)과 같은 식별자다.
 */
export const educationClasses = pgTable(
  "education_class",
  {
    id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
    institutionId: text("institutionId")
      .notNull()
      .references(() => educationInstitutions.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    templateId: text("templateId").$type<EducationClassroomTemplateId>().notNull(),
    description: text("description").notNull().default(""),
    status: text("status").$type<EducationClassStatus>().notNull().default("active"),
    createdBy: text("createdBy")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    createdAt: timestamp("createdAt", { mode: "date", withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updatedAt", { mode: "date", withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("idx_education_class_institution_created").on(
      table.institutionId,
      table.createdAt,
    ),
    check(
      "education_class_status_check",
      sql`${table.status} in ('active', 'archived')`,
    ),
    check(
      "education_class_template_check",
      sql`${table.templateId} in ('webtoon-foundation', 'story-direction', 'visual-production')`,
    ),
  ],
);

/** 반 구성원 1명. 한 사용자는 한 반에 한 역할만 갖는다. */
export const educationClassMembers = pgTable(
  "education_class_member",
  {
    id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
    classId: text("classId")
      .notNull()
      .references(() => educationClasses.id, { onDelete: "cascade" }),
    userId: text("userId")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    role: text("role").$type<EducationClassRole>().notNull(),
    status: text("status").$type<EducationClassMemberStatus>().notNull().default("active"),
    joinedAt: timestamp("joinedAt", { mode: "date", withTimezone: true })
      .notNull()
      .defaultNow(),
    createdAt: timestamp("createdAt", { mode: "date", withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updatedAt", { mode: "date", withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("uq_education_class_member_class_user").on(
      table.classId,
      table.userId,
    ),
    index("idx_education_class_member_class").on(table.classId),
    check(
      "education_class_member_role_check",
      sql`${table.role} in ('instructor', 'student')`,
    ),
    check(
      "education_class_member_status_check",
      sql`${table.status} in ('active', 'removed')`,
    ),
  ],
);

/**
 * 반 초대 코드.
 *
 * 메일 발송이 없어 초대 코드를 만들어 강사·학생에게 직접 전달하는 방식이다.
 * 평문 코드는 저장하지 않고 SHA-256 해시만 저장하며, 코드는 생성 응답에서
 * 한 번만 보인다. 사용 횟수·만료·취소를 코드 해시 행으로 관리한다.
 */
export const educationClassInvites = pgTable(
  "education_class_invite",
  {
    id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
    classId: text("classId")
      .notNull()
      .references(() => educationClasses.id, { onDelete: "cascade" }),
    role: text("role").$type<EducationClassRole>().notNull(),
    codeHash: text("codeHash").notNull(),
    createdBy: text("createdBy")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    expiresAt: timestamp("expiresAt", { mode: "date", withTimezone: true }).notNull(),
    maxUses: integer("maxUses").notNull(),
    usedCount: integer("usedCount").notNull().default(0),
    revokedAt: timestamp("revokedAt", { mode: "date", withTimezone: true }),
    createdAt: timestamp("createdAt", { mode: "date", withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("uq_education_class_invite_code_hash").on(table.codeHash),
    index("idx_education_class_invite_class").on(table.classId),
    check(
      "education_class_invite_role_check",
      sql`${table.role} in ('instructor', 'student')`,
    ),
    check(
      "education_class_invite_uses_check",
      sql`${table.maxUses} > 0 and ${table.usedCount} >= 0 and ${table.usedCount} <= ${table.maxUses}`,
    ),
  ],
);

/**
 * 반 공유 수업 계획.
 *
 * 브라우저 로컬에만 있던 클래스룸 계획(ClassroomPlan v1)을 반 단위로
 * 서버에 저장한 것이다. 반마다 1건이며, revision이 저장할 때마다 1씩 오른다.
 * 로컬 계획은 오프라인 사본으로 남고, 서버 계획이 반의 공유 정본이다.
 */
export const educationLessonPlans = pgTable(
  "education_lesson_plan",
  {
    id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
    classId: text("classId")
      .notNull()
      .references(() => educationClasses.id, { onDelete: "cascade" }),
    ownerId: text("ownerId")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    templateId: text("templateId").$type<EducationClassroomTemplateId>().notNull(),
    document: jsonb("document").$type<EducationLessonPlanDocument>().notNull(),
    revision: integer("revision").notNull().default(1),
    createdAt: timestamp("createdAt", { mode: "date", withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updatedAt", { mode: "date", withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("uq_education_lesson_plan_class").on(table.classId),
    check(
      "education_lesson_plan_revision_check",
      sql`${table.revision} >= 1`,
    ),
    check(
      "education_lesson_plan_template_check",
      sql`${table.templateId} in ('webtoon-foundation', 'story-direction', 'visual-production')`,
    ),
  ],
);

/** 반에 배포한 과제 1건. */
export const educationAssignments = pgTable(
  "education_assignment",
  {
    id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
    classId: text("classId")
      .notNull()
      .references(() => educationClasses.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    week: integer("week").notNull(),
    lessonId: text("lessonId"),
    dueDate: text("dueDate").notNull().default(""),
    notes: text("notes").notNull().default(""),
    status: text("status").$type<EducationAssignmentStatus>().notNull().default("open"),
    createdBy: text("createdBy")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    createdAt: timestamp("createdAt", { mode: "date", withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updatedAt", { mode: "date", withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("idx_education_assignment_class_created").on(
      table.classId,
      table.createdAt,
    ),
    check(
      "education_assignment_week_check",
      sql`${table.week} >= 1 and ${table.week} <= 24`,
    ),
    check(
      "education_assignment_status_check",
      sql`${table.status} in ('open', 'closed')`,
    ),
  ],
);

/**
 * 과제 제출 1건 (학생 1명당 과제 1건).
 *
 * 과제를 배포하면 반 학생마다 `assigned` 행이 먼저 만들어지고,
 * 제출하면 `submitted`, 채점하면 `critiqued`, 피드백 뒤 다시 제출하면
 * `revised`, 강사가 통과 처리하면 `passed`가 된다.
 * contentRef는 제출물 위치(스튜디오 작품 링크·외부 URL·설명)를 적는 텍스트다.
 */
export const educationSubmissions = pgTable(
  "education_submission",
  {
    id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
    assignmentId: text("assignmentId")
      .notNull()
      .references(() => educationAssignments.id, { onDelete: "cascade" }),
    studentId: text("studentId")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    status: text("status").$type<EducationSubmissionStatus>().notNull().default("assigned"),
    contentRef: text("contentRef").notNull().default(""),
    submittedAt: timestamp("submittedAt", { mode: "date", withTimezone: true }),
    createdAt: timestamp("createdAt", { mode: "date", withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updatedAt", { mode: "date", withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("uq_education_submission_assignment_student").on(
      table.assignmentId,
      table.studentId,
    ),
    index("idx_education_submission_assignment").on(table.assignmentId),
    check(
      "education_submission_status_check",
      sql`${table.status} in ('assigned', 'submitted', 'critiqued', 'revised', 'passed')`,
    ),
  ],
);

/** 제출 1건에 대한 채점 (5축 루브릭). 제출마다 최신 1건만 둔다. */
export const educationGrades = pgTable(
  "education_grade",
  {
    id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
    submissionId: text("submissionId")
      .notNull()
      .references(() => educationSubmissions.id, { onDelete: "cascade" }),
    graderId: text("graderId")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    scores: jsonb("scores").$type<EducationRubricScoreMap>().notNull(),
    totalScore: integer("totalScore").notNull(),
    grade: text("grade").$type<EducationRubricGrade>().notNull(),
    feedback: text("feedback").notNull().default(""),
    gradedAt: timestamp("gradedAt", { mode: "date", withTimezone: true })
      .notNull()
      .defaultNow(),
    createdAt: timestamp("createdAt", { mode: "date", withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updatedAt", { mode: "date", withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("uq_education_grade_submission").on(table.submissionId),
    check(
      "education_grade_total_check",
      sql`${table.totalScore} >= 5 and ${table.totalScore} <= 25`,
    ),
    check(
      "education_grade_value_check",
      sql`${table.grade} in ('S', 'A', 'B', 'C')`,
    ),
  ],
);

export type EducationPortfolioExportKind = "personal" | "class";

export type EducationPortfolioExportStatus =
  | "pending"
  | "ready"
  | "failed"
  | "expired";

/**
 * 기관 일괄 이용권 장부.
 *
 * 사업자 등록 전이라 실제 결제(PG 호출·현금 수납)는 없다. 기관이
 * 좌석 수·금액을 약정하면 장부에만 기록하고, 실결제 연동은 후속 과제다.
 * status가 `voided`면 정정·취소된 기록이다.
 */
export const educationLicenseLedger = pgTable(
  "education_license_ledger",
  {
    id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
    institutionId: text("institutionId")
      .notNull()
      .references(() => educationInstitutions.id, { onDelete: "cascade" }),
    seats: integer("seats").notNull(),
    amountKrw: integer("amountKrw").notNull(),
    currency: text("currency").notNull().default("KRW"),
    status: text("status").$type<EducationLicenseStatus>().notNull().default("recorded"),
    note: text("note").notNull().default(""),
    recordedBy: text("recordedBy")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    recordedAt: timestamp("recordedAt", { mode: "date", withTimezone: true })
      .notNull()
      .defaultNow(),
    createdAt: timestamp("createdAt", { mode: "date", withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updatedAt", { mode: "date", withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("idx_education_license_ledger_institution").on(table.institutionId),
    check(
      "education_license_ledger_seats_check",
      sql`${table.seats} >= 1 and ${table.seats} <= 10000`,
    ),
    check(
      "education_license_ledger_amount_check",
      sql`${table.amountKrw} >= 0 and ${table.amountKrw} <= 100000000`,
    ),
    check(
      "education_license_ledger_status_check",
      sql`${table.status} in ('recorded', 'voided')`,
    ),
  ],
);

/**
 * 포트폴리오 내보내기 작업 1건.
 *
 * 학습자 본인의 포트폴리오(`personal`, studentId 필수) 또는 반 전체
 * 포트폴리오(`class`, studentId 없음)를 ZIP으로 묶어 내보낸다.
 * 요청은 비동기로 처리한다: `pending`으로 만들고 생성 뒤 `ready`가
 * 되면 24시간 안에 내려받을 수 있고, 기한이 지나면 `expired`가 된다.
 * 생성에 실패하면 `failed`와 오류 이유를 남긴다. 파일 본문은 ZIP
 * 바이트 그대로 bytea에 두고, 무결성은 fileSha256으로 확인한다.
 */
export const educationPortfolioExports = pgTable(
  "education_portfolio_export",
  {
    id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
    classId: text("classId")
      .notNull()
      .references(() => educationClasses.id, { onDelete: "cascade" }),
    studentId: text("studentId").references(() => users.id, {
      onDelete: "cascade",
    }),
    requestedBy: text("requestedBy")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    kind: text("kind").$type<EducationPortfolioExportKind>().notNull(),
    assignmentIds: jsonb("assignmentIds").$type<readonly string[] | null>(),
    fromWeek: integer("fromWeek"),
    toWeek: integer("toWeek"),
    status: text("status")
      .$type<EducationPortfolioExportStatus>()
      .notNull()
      .default("pending"),
    fileSha256: text("fileSha256"),
    fileSizeBytes: integer("fileSizeBytes"),
    fileBytes: bytea("fileBytes"),
    error: text("error").notNull().default(""),
    expiresAt: timestamp("expiresAt", { mode: "date", withTimezone: true }),
    createdAt: timestamp("createdAt", { mode: "date", withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updatedAt", { mode: "date", withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("idx_education_portfolio_export_class_created").on(
      table.classId,
      table.createdAt,
    ),
    index("idx_education_portfolio_export_requested_by").on(
      table.requestedBy,
    ),
    check(
      "education_portfolio_export_kind_check",
      sql`${table.kind} in ('personal', 'class')`,
    ),
    check(
      "education_portfolio_export_status_check",
      sql`${table.status} in ('pending', 'ready', 'failed', 'expired')`,
    ),
    check(
      "education_portfolio_export_personal_student_check",
      sql`${table.kind} <> 'personal' or ${table.studentId} is not null`,
    ),
    check(
      "education_portfolio_export_week_check",
      sql`(${table.fromWeek} is null or (${table.fromWeek} >= 1 and ${table.fromWeek} <= 24)) and (${table.toWeek} is null or (${table.toWeek} >= 1 and ${table.toWeek} <= 24)) and (${table.fromWeek} is null or ${table.toWeek} is null or ${table.fromWeek} <= ${table.toWeek})`,
    ),
    check(
      "education_portfolio_export_file_check",
      sql`${table.fileSizeBytes} is null or ${table.fileSizeBytes} >= 0`,
    ),
    check(
      "education_portfolio_export_ready_file_check",
      sql`${table.status} <> 'ready' or (${table.fileBytes} is not null and ${table.fileSha256} is not null and ${table.fileSizeBytes} is not null and ${table.expiresAt} is not null)`,
    ),
  ],
);
