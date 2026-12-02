/**
 * education.store.ts — 교육 기관용 반·과제 관리 저장소.
 *
 * 서비스는 이 인터페이스에만 의존한다. 기본 구현은 Drizzle/Postgres,
 * 테스트는 education.store.memory.ts의 인메모리 구현을 쓴다.
 *
 * 기관(ownerId)이 반을 개설하고, 반 구성원은 초대 코드로 들어온다.
 * 과제를 배포하면 반 학생마다 `assigned` 제출 행이 먼저 만들어지고,
 * 제출·채점·통과 순서로 상태가 바뀐다. 수업 계획은 반마다 1건이다.
 * 기관 일괄 이용권은 실결제가 아니라 장부 기록만 한다.
 */
import { randomUUID } from "node:crypto";

import { and, asc, desc, eq } from "drizzle-orm";

import { db } from "../../platform/database";
import {
  educationAssignments,
  educationCanvasConnections,
  educationCanvasFeedbackDeliveries,
  educationCanvasRubricMappings,
  educationClasses,
  educationClassInvites,
  educationClassMembers,
  educationGrades,
  educationInstitutions,
  educationLessonPlans,
  educationLicenseLedger,
  educationPortfolioExports,
  educationSubmissions,
} from "../../platform/database/schema/education.schema";
import { isAdminUser } from "../../server/app-config";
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
  EducationLessonPlanDocument,
  EducationLicenseStatus,
  EducationPortfolioExportKind,
  EducationPortfolioExportStatus,
  EducationRubricAxis,
  EducationRubricGrade,
  EducationRubricScoreMap,
  EducationSubmissionStatus,
} from "./education.policy";

/** 관리자 여부 확인 seam. 테스트는 이 인터페이스를 주입한다. */
export interface EducationAdminAccess {
  isAdmin(userId: string): Promise<boolean>;
}

export const dbEducationAdminAccess: EducationAdminAccess = {
  async isAdmin(userId) {
    return isAdminUser(userId);
  },
};

export interface EducationInstitutionRecord {
  readonly id: string;
  readonly name: string;
  readonly kind: EducationInstitutionKind;
  readonly region: string;
  readonly contactEmail: string;
  readonly ownerId: string;
  readonly status: EducationInstitutionStatus;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export interface EducationClassRecord {
  readonly id: string;
  readonly institutionId: string;
  readonly name: string;
  readonly templateId: EducationClassroomTemplateId;
  readonly description: string;
  readonly status: EducationClassStatus;
  readonly createdBy: string;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export interface EducationClassMemberRecord {
  readonly id: string;
  readonly classId: string;
  readonly userId: string;
  readonly role: EducationClassRole;
  readonly status: EducationClassMemberStatus;
  readonly joinedAt: Date;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export interface EducationClassInviteRecord {
  readonly id: string;
  readonly classId: string;
  readonly role: EducationClassRole;
  readonly codeHash: string;
  readonly createdBy: string;
  readonly expiresAt: Date;
  readonly maxUses: number;
  readonly usedCount: number;
  readonly revokedAt: Date | null;
  readonly createdAt: Date;
}

export interface EducationLessonPlanRecord {
  readonly id: string;
  readonly classId: string;
  readonly ownerId: string;
  readonly name: string;
  readonly templateId: EducationClassroomTemplateId;
  readonly document: EducationLessonPlanDocument;
  readonly revision: number;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export interface EducationAssignmentRecord {
  readonly id: string;
  readonly classId: string;
  readonly title: string;
  readonly week: number;
  readonly lessonId: string | null;
  readonly dueDate: string;
  readonly notes: string;
  readonly status: EducationAssignmentStatus;
  readonly createdBy: string;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export interface EducationSubmissionRecord {
  readonly id: string;
  readonly assignmentId: string;
  readonly studentId: string;
  readonly status: EducationSubmissionStatus;
  readonly contentRef: string;
  readonly submittedAt: Date | null;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export interface EducationGradeRecord {
  readonly id: string;
  readonly submissionId: string;
  readonly graderId: string;
  readonly scores: EducationRubricScoreMap;
  readonly totalScore: number;
  readonly grade: EducationRubricGrade;
  readonly feedback: string;
  readonly gradedAt: Date;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export interface EducationLicenseLedgerRecord {
  readonly id: string;
  readonly institutionId: string;
  readonly seats: number;
  readonly amountKrw: number;
  readonly currency: string;
  readonly status: EducationLicenseStatus;
  readonly note: string;
  readonly recordedBy: string;
  readonly recordedAt: Date;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export interface EducationCanvasConnectionRecord {
  readonly id: string;
  readonly institutionId: string;
  readonly canvasBaseUrl: string;
  readonly apiTokenEncrypted: string;
  readonly status: EducationCanvasConnectionStatus;
  readonly createdBy: string;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export interface EducationCanvasFeedbackDeliveryRecord {
  readonly id: string;
  readonly gradeId: string;
  readonly submissionId: string;
  readonly canvasCourseId: string;
  readonly canvasAssignmentId: string;
  readonly canvasUserId: string;
  readonly feedbackHash: string;
  readonly status: EducationCanvasFeedbackDeliveryStatus;
  readonly canvasCommentId: string | null;
  readonly errorMessage: string;
  readonly attemptedAt: Date;
  readonly sentAt: Date | null;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export interface EducationPortfolioExportRecord {
  readonly id: string;
  readonly classId: string;
  readonly studentId: string | null;
  readonly requestedBy: string;
  readonly kind: EducationPortfolioExportKind;
  readonly assignmentIds: readonly string[] | null;
  readonly fromWeek: number | null;
  readonly toWeek: number | null;
  readonly status: EducationPortfolioExportStatus;
  readonly fileSha256: string | null;
  readonly fileSizeBytes: number | null;
  readonly fileBytes: Uint8Array | null;
  readonly error: string;
  readonly expiresAt: Date | null;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

/** Canvas 루브릭 기준 매핑 1행 — 기관의 Canvas 과제마다 5축 중 한 축을 연결한다. */
export interface EducationCanvasRubricMappingRecord {
  readonly id: string;
  readonly institutionId: string;
  readonly canvasCourseId: string;
  readonly canvasAssignmentId: string;
  readonly axis: EducationRubricAxis;
  readonly criterionId: string;
  readonly pointsPossible: number;
  readonly createdBy: string;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export type Stamped<T> = Omit<T, "createdAt" | "updatedAt"> & { id: string };

export interface EducationStore {
  createInstitution(
    record: Stamped<EducationInstitutionRecord>,
  ): Promise<EducationInstitutionRecord>;
  getInstitution(id: string): Promise<EducationInstitutionRecord | null>;
  listInstitutionsByOwner(
    ownerId: string,
  ): Promise<EducationInstitutionRecord[]>;
  updateInstitution(
    id: string,
    patch: Partial<EducationInstitutionRecord>,
  ): Promise<EducationInstitutionRecord | null>;

  createClass(
    record: Stamped<EducationClassRecord>,
  ): Promise<EducationClassRecord>;
  getClass(id: string): Promise<EducationClassRecord | null>;
  listClassesByInstitution(
    institutionId: string,
  ): Promise<EducationClassRecord[]>;

  findClassMember(
    classId: string,
    userId: string,
  ): Promise<EducationClassMemberRecord | null>;
  listClassMembers(classId: string): Promise<EducationClassMemberRecord[]>;
  listMembershipsByUser(
    userId: string,
  ): Promise<EducationClassMemberRecord[]>;
  createClassMember(
    record: Stamped<EducationClassMemberRecord>,
  ): Promise<EducationClassMemberRecord>;
  updateClassMember(
    id: string,
    patch: Partial<EducationClassMemberRecord>,
  ): Promise<EducationClassMemberRecord | null>;

  createInvite(
    record: Omit<EducationClassInviteRecord, "createdAt"> & { id: string },
  ): Promise<EducationClassInviteRecord>;
  findInviteByCodeHash(
    codeHash: string,
  ): Promise<EducationClassInviteRecord | null>;
  listInvitesByClass(classId: string): Promise<EducationClassInviteRecord[]>;
  updateInvite(
    id: string,
    patch: Partial<EducationClassInviteRecord>,
  ): Promise<EducationClassInviteRecord | null>;

  getLessonPlanByClass(
    classId: string,
  ): Promise<EducationLessonPlanRecord | null>;
  createLessonPlan(
    record: Stamped<EducationLessonPlanRecord>,
  ): Promise<EducationLessonPlanRecord>;
  updateLessonPlan(
    id: string,
    patch: Partial<EducationLessonPlanRecord>,
  ): Promise<EducationLessonPlanRecord | null>;

  createAssignment(
    record: Stamped<EducationAssignmentRecord>,
  ): Promise<EducationAssignmentRecord>;
  getAssignment(id: string): Promise<EducationAssignmentRecord | null>;
  listAssignmentsByClass(
    classId: string,
  ): Promise<EducationAssignmentRecord[]>;
  updateAssignment(
    id: string,
    patch: Partial<EducationAssignmentRecord>,
  ): Promise<EducationAssignmentRecord | null>;

  findSubmission(
    assignmentId: string,
    studentId: string,
  ): Promise<EducationSubmissionRecord | null>;
  getSubmission(id: string): Promise<EducationSubmissionRecord | null>;
  listSubmissionsByAssignment(
    assignmentId: string,
  ): Promise<EducationSubmissionRecord[]>;
  createSubmission(
    record: Stamped<EducationSubmissionRecord>,
  ): Promise<EducationSubmissionRecord>;
  updateSubmission(
    id: string,
    patch: Partial<EducationSubmissionRecord>,
  ): Promise<EducationSubmissionRecord | null>;

  getGradeBySubmission(
    submissionId: string,
  ): Promise<EducationGradeRecord | null>;
  createGrade(
    record: Stamped<EducationGradeRecord>,
  ): Promise<EducationGradeRecord>;
  updateGrade(
    id: string,
    patch: Partial<EducationGradeRecord>,
  ): Promise<EducationGradeRecord | null>;

  createLicenseEntry(
    record: Stamped<EducationLicenseLedgerRecord>,
  ): Promise<EducationLicenseLedgerRecord>;
  listLicenseEntriesByInstitution(
    institutionId: string,
  ): Promise<EducationLicenseLedgerRecord[]>;
  listAllLicenseEntries(limit: number): Promise<EducationLicenseLedgerRecord[]>;
  updateLicenseEntry(
    id: string,
    patch: Partial<EducationLicenseLedgerRecord>,
  ): Promise<EducationLicenseLedgerRecord | null>;

  getCanvasConnectionByInstitution(
    institutionId: string,
  ): Promise<EducationCanvasConnectionRecord | null>;
  createCanvasConnection(
    record: Stamped<EducationCanvasConnectionRecord>,
  ): Promise<EducationCanvasConnectionRecord>;
  updateCanvasConnection(
    id: string,
    patch: Partial<EducationCanvasConnectionRecord>,
  ): Promise<EducationCanvasConnectionRecord | null>;

  findSentCanvasDelivery(
    gradeId: string,
    feedbackHash: string,
  ): Promise<EducationCanvasFeedbackDeliveryRecord | null>;
  createCanvasDelivery(
    record: Stamped<EducationCanvasFeedbackDeliveryRecord>,
  ): Promise<EducationCanvasFeedbackDeliveryRecord>;
  listCanvasDeliveriesBySubmission(
    submissionId: string,
  ): Promise<EducationCanvasFeedbackDeliveryRecord[]>;

  createPortfolioExport(
    record: Stamped<EducationPortfolioExportRecord>,
  ): Promise<EducationPortfolioExportRecord>;
  getPortfolioExport(
    id: string,
  ): Promise<EducationPortfolioExportRecord | null>;
  listPortfolioExportsByClass(
    classId: string,
  ): Promise<EducationPortfolioExportRecord[]>;
  updatePortfolioExport(
    id: string,
    patch: Partial<EducationPortfolioExportRecord>,
  ): Promise<EducationPortfolioExportRecord | null>;

  upsertCanvasRubricMapping(
    record: Stamped<EducationCanvasRubricMappingRecord>,
  ): Promise<EducationCanvasRubricMappingRecord>;
  listCanvasRubricMappings(
    institutionId: string,
    canvasCourseId: string,
    canvasAssignmentId: string,
  ): Promise<EducationCanvasRubricMappingRecord[]>;
  getCanvasRubricMapping(
    id: string,
  ): Promise<EducationCanvasRubricMappingRecord | null>;
  deleteCanvasRubricMapping(
    id: string,
  ): Promise<EducationCanvasRubricMappingRecord | null>;
}

export const dbEducationStore: EducationStore = {
  async createInstitution(record) {
    const now = new Date();
    const [row] = await db
      .insert(educationInstitutions)
      .values({ ...record, createdAt: now, updatedAt: now })
      .returning();
    if (!row) throw new Error("education_institution_create_failed");
    return row;
  },
  async getInstitution(id) {
    const [row] = await db
      .select()
      .from(educationInstitutions)
      .where(eq(educationInstitutions.id, id))
      .limit(1);
    return row ?? null;
  },
  async listInstitutionsByOwner(ownerId) {
    return db
      .select()
      .from(educationInstitutions)
      .where(eq(educationInstitutions.ownerId, ownerId))
      .orderBy(desc(educationInstitutions.createdAt));
  },
  async updateInstitution(id, patch) {
    const [row] = await db
      .update(educationInstitutions)
      .set({ ...patch, updatedAt: new Date() })
      .where(eq(educationInstitutions.id, id))
      .returning();
    return row ?? null;
  },

  async createClass(record) {
    const now = new Date();
    const [row] = await db
      .insert(educationClasses)
      .values({ ...record, createdAt: now, updatedAt: now })
      .returning();
    if (!row) throw new Error("education_class_create_failed");
    return row;
  },
  async getClass(id) {
    const [row] = await db
      .select()
      .from(educationClasses)
      .where(eq(educationClasses.id, id))
      .limit(1);
    return row ?? null;
  },
  async listClassesByInstitution(institutionId) {
    return db
      .select()
      .from(educationClasses)
      .where(eq(educationClasses.institutionId, institutionId))
      .orderBy(asc(educationClasses.createdAt));
  },

  async findClassMember(classId, userId) {
    const [row] = await db
      .select()
      .from(educationClassMembers)
      .where(
        and(
          eq(educationClassMembers.classId, classId),
          eq(educationClassMembers.userId, userId),
        ),
      )
      .limit(1);
    return row ?? null;
  },
  async listClassMembers(classId) {
    return db
      .select()
      .from(educationClassMembers)
      .where(eq(educationClassMembers.classId, classId))
      .orderBy(asc(educationClassMembers.joinedAt));
  },
  async listMembershipsByUser(userId) {
    return db
      .select()
      .from(educationClassMembers)
      .where(
        and(
          eq(educationClassMembers.userId, userId),
          eq(educationClassMembers.status, "active"),
        ),
      )
      .orderBy(asc(educationClassMembers.joinedAt));
  },
  async createClassMember(record) {
    const now = new Date();
    const [row] = await db
      .insert(educationClassMembers)
      .values({ ...record, createdAt: now, updatedAt: now })
      .returning();
    if (!row) throw new Error("education_class_member_create_failed");
    return row;
  },
  async updateClassMember(id, patch) {
    const [row] = await db
      .update(educationClassMembers)
      .set({ ...patch, updatedAt: new Date() })
      .where(eq(educationClassMembers.id, id))
      .returning();
    return row ?? null;
  },

  async createInvite(record) {
    const [row] = await db
      .insert(educationClassInvites)
      .values({ ...record, createdAt: new Date() })
      .returning();
    if (!row) throw new Error("education_class_invite_create_failed");
    return row;
  },
  async findInviteByCodeHash(codeHash) {
    const [row] = await db
      .select()
      .from(educationClassInvites)
      .where(eq(educationClassInvites.codeHash, codeHash))
      .limit(1);
    return row ?? null;
  },
  async listInvitesByClass(classId) {
    return db
      .select()
      .from(educationClassInvites)
      .where(eq(educationClassInvites.classId, classId))
      .orderBy(desc(educationClassInvites.createdAt));
  },
  async updateInvite(id, patch) {
    const [row] = await db
      .update(educationClassInvites)
      .set({ ...patch })
      .where(eq(educationClassInvites.id, id))
      .returning();
    return row ?? null;
  },

  async getLessonPlanByClass(classId) {
    const [row] = await db
      .select()
      .from(educationLessonPlans)
      .where(eq(educationLessonPlans.classId, classId))
      .limit(1);
    return row ?? null;
  },
  async createLessonPlan(record) {
    const now = new Date();
    const [row] = await db
      .insert(educationLessonPlans)
      .values({ ...record, createdAt: now, updatedAt: now })
      .returning();
    if (!row) throw new Error("education_lesson_plan_create_failed");
    return row;
  },
  async updateLessonPlan(id, patch) {
    const [row] = await db
      .update(educationLessonPlans)
      .set({ ...patch, updatedAt: new Date() })
      .where(eq(educationLessonPlans.id, id))
      .returning();
    return row ?? null;
  },

  async createAssignment(record) {
    const now = new Date();
    const [row] = await db
      .insert(educationAssignments)
      .values({ ...record, createdAt: now, updatedAt: now })
      .returning();
    if (!row) throw new Error("education_assignment_create_failed");
    return row;
  },
  async getAssignment(id) {
    const [row] = await db
      .select()
      .from(educationAssignments)
      .where(eq(educationAssignments.id, id))
      .limit(1);
    return row ?? null;
  },
  async listAssignmentsByClass(classId) {
    return db
      .select()
      .from(educationAssignments)
      .where(eq(educationAssignments.classId, classId))
      .orderBy(asc(educationAssignments.week), asc(educationAssignments.createdAt));
  },
  async updateAssignment(id, patch) {
    const [row] = await db
      .update(educationAssignments)
      .set({ ...patch, updatedAt: new Date() })
      .where(eq(educationAssignments.id, id))
      .returning();
    return row ?? null;
  },

  async findSubmission(assignmentId, studentId) {
    const [row] = await db
      .select()
      .from(educationSubmissions)
      .where(
        and(
          eq(educationSubmissions.assignmentId, assignmentId),
          eq(educationSubmissions.studentId, studentId),
        ),
      )
      .limit(1);
    return row ?? null;
  },
  async getSubmission(id) {
    const [row] = await db
      .select()
      .from(educationSubmissions)
      .where(eq(educationSubmissions.id, id))
      .limit(1);
    return row ?? null;
  },
  async listSubmissionsByAssignment(assignmentId) {
    return db
      .select()
      .from(educationSubmissions)
      .where(eq(educationSubmissions.assignmentId, assignmentId))
      .orderBy(asc(educationSubmissions.createdAt));
  },
  async createSubmission(record) {
    const now = new Date();
    const [row] = await db
      .insert(educationSubmissions)
      .values({ ...record, createdAt: now, updatedAt: now })
      .returning();
    if (!row) throw new Error("education_submission_create_failed");
    return row;
  },
  async updateSubmission(id, patch) {
    const [row] = await db
      .update(educationSubmissions)
      .set({ ...patch, updatedAt: new Date() })
      .where(eq(educationSubmissions.id, id))
      .returning();
    return row ?? null;
  },

  async getGradeBySubmission(submissionId) {
    const [row] = await db
      .select()
      .from(educationGrades)
      .where(eq(educationGrades.submissionId, submissionId))
      .limit(1);
    return row ?? null;
  },
  async createGrade(record) {
    const now = new Date();
    const [row] = await db
      .insert(educationGrades)
      .values({ ...record, createdAt: now, updatedAt: now })
      .returning();
    if (!row) throw new Error("education_grade_create_failed");
    return row;
  },
  async updateGrade(id, patch) {
    const [row] = await db
      .update(educationGrades)
      .set({ ...patch, updatedAt: new Date() })
      .where(eq(educationGrades.id, id))
      .returning();
    return row ?? null;
  },

  async createLicenseEntry(record) {
    const now = new Date();
    const [row] = await db
      .insert(educationLicenseLedger)
      .values({ ...record, createdAt: now, updatedAt: now })
      .returning();
    if (!row) throw new Error("education_license_entry_create_failed");
    return row;
  },
  async listLicenseEntriesByInstitution(institutionId) {
    return db
      .select()
      .from(educationLicenseLedger)
      .where(eq(educationLicenseLedger.institutionId, institutionId))
      .orderBy(desc(educationLicenseLedger.createdAt));
  },
  async listAllLicenseEntries(limit) {
    return db
      .select()
      .from(educationLicenseLedger)
      .orderBy(desc(educationLicenseLedger.createdAt))
      .limit(limit);
  },
  async updateLicenseEntry(id, patch) {
    const [row] = await db
      .update(educationLicenseLedger)
      .set({ ...patch, updatedAt: new Date() })
      .where(eq(educationLicenseLedger.id, id))
      .returning();
    return row ?? null;
  },

  async getCanvasConnectionByInstitution(institutionId) {
    const [row] = await db
      .select()
      .from(educationCanvasConnections)
      .where(eq(educationCanvasConnections.institutionId, institutionId))
      .limit(1);
    return row ?? null;
  },
  async createCanvasConnection(record) {
    const now = new Date();
    const [row] = await db
      .insert(educationCanvasConnections)
      .values({ ...record, createdAt: now, updatedAt: now })
      .returning();
    if (!row) throw new Error("education_canvas_connection_create_failed");
    return row;
  },
  async updateCanvasConnection(id, patch) {
    const [row] = await db
      .update(educationCanvasConnections)
      .set({ ...patch, updatedAt: new Date() })
      .where(eq(educationCanvasConnections.id, id))
      .returning();
    return row ?? null;
  },

  async findSentCanvasDelivery(gradeId, feedbackHash) {
    const [row] = await db
      .select()
      .from(educationCanvasFeedbackDeliveries)
      .where(
        and(
          eq(educationCanvasFeedbackDeliveries.gradeId, gradeId),
          eq(educationCanvasFeedbackDeliveries.feedbackHash, feedbackHash),
          eq(educationCanvasFeedbackDeliveries.status, "sent"),
        ),
      )
      .limit(1);
    return row ?? null;
  },
  async createCanvasDelivery(record) {
    const now = new Date();
    const [row] = await db
      .insert(educationCanvasFeedbackDeliveries)
      .values({ ...record, createdAt: now, updatedAt: now })
      .returning();
    if (!row) throw new Error("education_canvas_delivery_create_failed");
    return row;
  },
  async listCanvasDeliveriesBySubmission(submissionId) {
    return db
      .select()
      .from(educationCanvasFeedbackDeliveries)
      .where(eq(educationCanvasFeedbackDeliveries.submissionId, submissionId))
      .orderBy(desc(educationCanvasFeedbackDeliveries.createdAt));
  },

  async createPortfolioExport(record) {
    const now = new Date();
    const [row] = await db
      .insert(educationPortfolioExports)
      .values({ ...record, createdAt: now, updatedAt: now })
      .returning();
    if (!row) throw new Error("education_portfolio_export_create_failed");
    return row;
  },
  async getPortfolioExport(id) {
    const [row] = await db
      .select()
      .from(educationPortfolioExports)
      .where(eq(educationPortfolioExports.id, id))
      .limit(1);
    return row ?? null;
  },
  async listPortfolioExportsByClass(classId) {
    return db
      .select()
      .from(educationPortfolioExports)
      .where(eq(educationPortfolioExports.classId, classId))
      .orderBy(desc(educationPortfolioExports.createdAt));
  },
  async updatePortfolioExport(id, patch) {
    const [row] = await db
      .update(educationPortfolioExports)
      .set({ ...patch, updatedAt: new Date() })
      .where(eq(educationPortfolioExports.id, id))
      .returning();
    return row ?? null;
  },

  async upsertCanvasRubricMapping(record) {
    const now = new Date();
    const [row] = await db
      .insert(educationCanvasRubricMappings)
      .values({ ...record, createdAt: now, updatedAt: now })
      .onConflictDoUpdate({
        target: [
          educationCanvasRubricMappings.institutionId,
          educationCanvasRubricMappings.canvasCourseId,
          educationCanvasRubricMappings.canvasAssignmentId,
          educationCanvasRubricMappings.axis,
        ],
        set: {
          criterionId: record.criterionId,
          pointsPossible: record.pointsPossible,
          updatedAt: now,
        },
      })
      .returning();
    if (!row) throw new Error("education_canvas_rubric_mapping_upsert_failed");
    return row;
  },
  async listCanvasRubricMappings(
    institutionId,
    canvasCourseId,
    canvasAssignmentId,
  ) {
    return db
      .select()
      .from(educationCanvasRubricMappings)
      .where(
        and(
          eq(educationCanvasRubricMappings.institutionId, institutionId),
          eq(educationCanvasRubricMappings.canvasCourseId, canvasCourseId),
          eq(educationCanvasRubricMappings.canvasAssignmentId, canvasAssignmentId),
        ),
      )
      .orderBy(asc(educationCanvasRubricMappings.axis));
  },
  async getCanvasRubricMapping(id) {
    const [row] = await db
      .select()
      .from(educationCanvasRubricMappings)
      .where(eq(educationCanvasRubricMappings.id, id))
      .limit(1);
    return row ?? null;
  },
  async deleteCanvasRubricMapping(id) {
    const [row] = await db
      .delete(educationCanvasRubricMappings)
      .where(eq(educationCanvasRubricMappings.id, id))
      .returning();
    return row ?? null;
  },
};

export function createEducationId(): string {
  return randomUUID();
}
