import {
  check,
  index,
  integer,
  jsonb,
  pgTable,
  real,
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

/** LTI 1.3 플랫폼(Tool Provider) 등록 상태. */
export type EducationLtiPlatformStatus = "active" | "disabled";

/** LTI 런치 메시지 종류. */
export type EducationLtiMessageType = "resource-link" | "deep-linking";

/** Canvas LMS 연결 상태. */
export type EducationCanvasConnectionStatus = "active" | "disabled";

/** Canvas 피드백 전송 기록 상태. */
export type EducationCanvasFeedbackDeliveryStatus = "sent" | "failed";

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
 * LTI 1.3 플랫폼(Tool Provider) 등록.
 *
 * 기관 소유자가 LMS(Canvas·Moodle 등)를 플랫폼으로 등록한다. 한 플랫폼은
 * (issuer, clientId, deploymentId) 한 쌍으로 식별한다. 인증 엔드포인트·
 * JWKS 주소는 플랫폼이 제공하는 값 그대로 저장하고, 런치 검증 때
 * 플랫폼 JWKS로 id_token 서명을 확인한다.
 */
export const educationLtiPlatforms = pgTable(
  "education_lti_platform",
  {
    id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
    institutionId: text("institutionId")
      .notNull()
      .references(() => educationInstitutions.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    issuer: text("issuer").notNull(),
    clientId: text("clientId").notNull(),
    authLoginUrl: text("authLoginUrl").notNull(),
    authTokenUrl: text("authTokenUrl").notNull(),
    keySetUrl: text("keySetUrl").notNull(),
    deploymentId: text("deploymentId").notNull(),
    status: text("status").$type<EducationLtiPlatformStatus>().notNull().default("active"),
    learnerAgeAttestedAt: timestamp("learnerAgeAttestedAt", { mode: "date", withTimezone: true }),
    learnerAgeAttestedBy: text("learnerAgeAttestedBy").references(() => users.id, {
      onDelete: "set null",
    }),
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
    uniqueIndex("uq_education_lti_platform_issuer_client_deployment").on(
      table.issuer,
      table.clientId,
      table.deploymentId,
    ),
    index("idx_education_lti_platform_institution").on(table.institutionId),
    check(
      "education_lti_platform_status_check",
      sql`${table.status} in ('active', 'disabled')`,
    ),
  ],
);

/**
 * LMS 강좌(context) → ToonStudio 반 연결.
 *
 * 런치의 `context.id`가 LMS 강좌 식별자다. 강사 런치에서 연결이 없으면
 * 반을 새로 만들고 연결하고, 학생 런치는 연결된 반이 있어야 들어간다.
 */
export const educationLtiContexts = pgTable(
  "education_lti_context",
  {
    id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
    platformId: text("platformId")
      .notNull()
      .references(() => educationLtiPlatforms.id, { onDelete: "cascade" }),
    contextId: text("contextId").notNull(),
    classId: text("classId")
      .notNull()
      .references(() => educationClasses.id, { onDelete: "cascade" }),
    title: text("title").notNull().default(""),
    createdAt: timestamp("createdAt", { mode: "date", withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updatedAt", { mode: "date", withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("uq_education_lti_context_platform_context").on(
      table.platformId,
      table.contextId,
    ),
    index("idx_education_lti_context_class").on(table.classId),
  ],
);

/**
 * LMS 리소스 링크(resource link) → ToonStudio 과제 연결.
 *
 * 런치의 `resource_link.id`가 LMS 과제 링크 식별자다. 딥 링킹으로
 * 기존 과제를 고르거나 강사 런치에서 새로 만들 때 연결한다.
 * lineitemUrl은 런치의 AGS 클레임에서 받은 성적 제출 주소다.
 */
export const educationLtiResourceLinks = pgTable(
  "education_lti_resource_link",
  {
    id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
    platformId: text("platformId")
      .notNull()
      .references(() => educationLtiPlatforms.id, { onDelete: "cascade" }),
    resourceLinkId: text("resourceLinkId").notNull(),
    assignmentId: text("assignmentId")
      .notNull()
      .references(() => educationAssignments.id, { onDelete: "cascade" }),
    title: text("title").notNull().default(""),
    lineitemUrl: text("lineitemUrl"),
    createdAt: timestamp("createdAt", { mode: "date", withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updatedAt", { mode: "date", withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("uq_education_lti_resource_link_platform_link").on(
      table.platformId,
      table.resourceLinkId,
    ),
    index("idx_education_lti_resource_link_assignment").on(table.assignmentId),
  ],
);

/**
 * 검증된 LTI 런치 기록 (감사·AGS 조회용).
 *
 * id_token 원문은 저장하지 않는다. AGS 점수 제출 때는 이 기록에서
 * 해당 학생·과제의 최신 런치(lineitemUrl·역할)를 찾는다.
 */
export const educationLtiLaunches = pgTable(
  "education_lti_launch",
  {
    id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
    platformId: text("platformId")
      .notNull()
      .references(() => educationLtiPlatforms.id, { onDelete: "cascade" }),
    deploymentId: text("deploymentId").notNull(),
    messageType: text("messageType").$type<EducationLtiMessageType>().notNull(),
    userId: text("userId")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    ltiSub: text("ltiSub").notNull(),
    contextId: text("contextId"),
    resourceLinkId: text("resourceLinkId"),
    roles: jsonb("roles").$type<string[]>().notNull().default([]),
    lineitemUrl: text("lineitemUrl"),
    targetLinkUri: text("targetLinkUri"),
    deepLinkReturnUrl: text("deepLinkReturnUrl"),
    deepLinkData: text("deepLinkData"),
    createdAt: timestamp("createdAt", { mode: "date", withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("idx_education_lti_launch_platform_user").on(
      table.platformId,
      table.userId,
      table.createdAt,
    ),
    index("idx_education_lti_launch_resource_link").on(
      table.platformId,
      table.resourceLinkId,
      table.createdAt,
    ),
    check(
      "education_lti_launch_message_type_check",
      sql`${table.messageType} in ('resource-link', 'deep-linking')`,
    ),
  ],
);

/** 기관별 Canvas LMS 연결 (API 토큰은 AES-256-GCM 봉투 저장). */
export const educationCanvasConnections = pgTable(
  "education_canvas_connection",
  {
    id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
    institutionId: text("institutionId").notNull().references(() => educationInstitutions.id, { onDelete: "cascade" }),
    canvasBaseUrl: text("canvasBaseUrl").notNull(),
    apiTokenEncrypted: text("apiTokenEncrypted").notNull(),
    status: text("status").$type<EducationCanvasConnectionStatus>().notNull().default("active"),
    createdBy: text("createdBy").notNull().references(() => users.id, { onDelete: "cascade" }),
    createdAt: timestamp("createdAt", { mode: "date", withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updatedAt", { mode: "date", withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("uq_education_canvas_connection_institution").on(table.institutionId),
    index("idx_education_canvas_connection_institution").on(table.institutionId),
    check("education_canvas_connection_status_check", sql`${table.status} in ('active', 'disabled')`),
    check("education_canvas_connection_url_check", sql`${table.canvasBaseUrl} ~ '^https://[^/?#]+$'`),
  ],
);

/** Canvas 피드백 전송 기록 (채점+내용 해시별 성공 1건 부분 unique). */
export const educationCanvasFeedbackDeliveries = pgTable(
  "education_canvas_feedback_delivery",
  {
    id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
    gradeId: text("gradeId").notNull().references(() => educationGrades.id, { onDelete: "cascade" }),
    submissionId: text("submissionId").notNull().references(() => educationSubmissions.id, { onDelete: "cascade" }),
    canvasCourseId: text("canvasCourseId").notNull(),
    canvasAssignmentId: text("canvasAssignmentId").notNull(),
    canvasUserId: text("canvasUserId").notNull(),
    feedbackHash: text("feedbackHash").notNull(),
    status: text("status").$type<EducationCanvasFeedbackDeliveryStatus>().notNull().default("sent"),
    canvasCommentId: text("canvasCommentId"),
    errorMessage: text("errorMessage").notNull().default(""),
    attemptedAt: timestamp("attemptedAt", { mode: "date", withTimezone: true }).notNull().defaultNow(),
    sentAt: timestamp("sentAt", { mode: "date", withTimezone: true }),
    createdAt: timestamp("createdAt", { mode: "date", withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updatedAt", { mode: "date", withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("uq_education_canvas_delivery_sent_content").on(table.gradeId, table.feedbackHash).where(sql`${table.status} = 'sent'`),
    index("idx_education_canvas_delivery_submission").on(table.submissionId),
    index("idx_education_canvas_delivery_grade").on(table.gradeId),
    check("education_canvas_feedback_delivery_status_check", sql`${table.status} in ('sent', 'failed')`),
  ],
);

/** 포트폴리오 내보내기 작업 1건 (personal/class ZIP bytea, 24시간 기한). */
export const educationPortfolioExports = pgTable(
  "education_portfolio_export",
  {
    id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
    classId: text("classId").notNull().references(() => educationClasses.id, { onDelete: "cascade" }),
    studentId: text("studentId").references(() => users.id, { onDelete: "cascade" }),
    requestedBy: text("requestedBy").notNull().references(() => users.id, { onDelete: "cascade" }),
    kind: text("kind").$type<EducationPortfolioExportKind>().notNull(),
    assignmentIds: jsonb("assignmentIds").$type<readonly string[] | null>(),
    fromWeek: integer("fromWeek"),
    toWeek: integer("toWeek"),
    status: text("status").$type<EducationPortfolioExportStatus>().notNull().default("pending"),
    fileSha256: text("fileSha256"),
    fileSizeBytes: integer("fileSizeBytes"),
    fileBytes: bytea("fileBytes"),
    error: text("error").notNull().default(""),
    expiresAt: timestamp("expiresAt", { mode: "date", withTimezone: true }),
    createdAt: timestamp("createdAt", { mode: "date", withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updatedAt", { mode: "date", withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("idx_education_portfolio_export_class_created").on(table.classId, table.createdAt),
    index("idx_education_portfolio_export_requested_by").on(table.requestedBy),
    check("education_portfolio_export_kind_check", sql`${table.kind} in ('personal', 'class')`),
    check("education_portfolio_export_status_check", sql`${table.status} in ('pending', 'ready', 'failed', 'expired')`),
    check("education_portfolio_export_personal_student_check", sql`${table.kind} <> 'personal' or ${table.studentId} is not null`),
    check(
      "education_portfolio_export_week_check",
      sql`(${table.fromWeek} is null or (${table.fromWeek} >= 1 and ${table.fromWeek} <= 24)) and (${table.toWeek} is null or (${table.toWeek} >= 1 and ${table.toWeek} <= 24)) and (${table.fromWeek} is null or ${table.toWeek} is null or ${table.fromWeek} <= ${table.toWeek})`,
    ),
    check("education_portfolio_export_file_check", sql`${table.fileSizeBytes} is null or ${table.fileSizeBytes} >= 0`),
    check(
      "education_portfolio_export_ready_file_check",
      sql`${table.status} <> 'ready' or (${table.fileBytes} is not null and ${table.fileSha256} is not null and ${table.fileSizeBytes} is not null and ${table.expiresAt} is not null)`,
    ),
  ],
);

/**
 * Canvas 루브릭 기준 매핑.
 *
 * 기관의 Canvas 과제(course/assignment)마다 ToonStudio 5축 루브릭
 * 축을 Canvas 루브릭 기준(criterion) 식별자에 연결한다. 매핑이
 * 있으면 피드백 전송 때 코멘트와 함께 rubric_assessment(기준별
 * 점수)를 같은 Canvas API 호출로 보낸다. pointsPossible은 Canvas
 * 기준의 만점(기본값 5)으로, ToonStudio 1~5점 점수를 이 만점에
 * 비례해 환산한다. 매핑이 없으면 코멘트만 보낸다.
 */
export const educationCanvasRubricMappings = pgTable(
  "education_canvas_rubric_mapping",
  {
    id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
    institutionId: text("institutionId")
      .notNull()
      .references(() => educationInstitutions.id, { onDelete: "cascade" }),
    canvasCourseId: text("canvasCourseId").notNull(),
    canvasAssignmentId: text("canvasAssignmentId").notNull(),
    axis: text("axis").$type<EducationRubricAxis>().notNull(),
    criterionId: text("criterionId").notNull(),
    pointsPossible: real("pointsPossible").notNull().default(5),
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
    uniqueIndex("uq_education_canvas_rubric_mapping_axis").on(
      table.institutionId,
      table.canvasCourseId,
      table.canvasAssignmentId,
      table.axis,
    ),
    index("idx_education_canvas_rubric_mapping_assignment").on(
      table.institutionId,
      table.canvasCourseId,
      table.canvasAssignmentId,
    ),
    check(
      "education_canvas_rubric_mapping_axis_check",
      sql`${table.axis} in ('direction-composition', 'perspective-anatomy', 'lineart-pressure', 'balloon-readability', 'finish-polish')`,
    ),
    check(
      "education_canvas_rubric_mapping_criterion_check",
      sql`char_length(btrim(${table.criterionId})) between 1 and 128`,
    ),
    check(
      "education_canvas_rubric_mapping_points_check",
      sql`${table.pointsPossible} >= 0.5 and ${table.pointsPossible} <= 100`,
    ),
  ],
);
