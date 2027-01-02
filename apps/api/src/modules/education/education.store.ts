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

import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";

import { db } from "../../platform/database";
import {
  educationAssignments,
  educationClasses,
  educationClassInvites,
  educationClassMembers,
  educationGrades,
  educationInstitutions,
  educationLessonPlans,
  educationLicenseLedger,
  educationSubmissions,
} from "../../platform/database/schema/education.schema";
import { isAdminUser } from "../../server/app-config";
import type {
  EducationAssignmentStatus,
  EducationClassMemberStatus,
  EducationClassroomTemplateId,
  EducationClassRole,
  EducationClassStatus,
  EducationInstitutionKind,
  EducationInstitutionStatus,
  EducationLessonPlanDocument,
  EducationLicenseStatus,
  EducationRubricGrade,
  EducationRubricScoreMap,
  EducationSubmissionStatus,
} from "./education.policy";
import {
  dbEducationIntegrationStore,
  type EducationCanvasConnectionRecord,
  type EducationCanvasFeedbackDeliveryRecord,
  type EducationCanvasRubricMappingRecord,
  type EducationIntegrationStore,
  type EducationPortfolioExportRecord,
  type Stamped,
} from "./education-integrations.store";

export type {
  EducationCanvasConnectionRecord,
  EducationCanvasFeedbackDeliveryRecord,
  EducationCanvasRubricMappingRecord,
  EducationIntegrationStore,
  EducationPortfolioExportRecord,
  Stamped,
};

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

export interface EducationEnrollment {
  readonly students: number;
  readonly memberships: number;
  readonly recordedSeats: number;
}

export interface EducationStore extends EducationIntegrationStore {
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
  getEnrollment(institutionId: string, ownerId: string): Promise<EducationEnrollment | null>;
  removeStudent(classId: string, memberId: string, studentId: string, joinedAt: string, actorId: string): Promise<EducationClassMemberRecord | null>;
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

  createStudentInvites(records: Omit<EducationClassInviteRecord, "createdAt">[]): Promise<EducationClassInviteRecord[]>;
  redeemInvite(invite: EducationClassInviteRecord, userId: string): Promise<EducationClassMemberRecord | null>;
  revokeInvite(classId: string, inviteId: string, actorId: string): Promise<EducationClassInviteRecord | null>;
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
    page?: { readonly limit: number; readonly offset: number },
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
  getGradesBySubmissions(
    submissionIds: readonly string[],
  ): Promise<EducationGradeRecord[]>;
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
}

type EducationTransaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

async function canManageClass(tx: EducationTransaction, classId: string, actorId: string, studentId?: string): Promise<boolean> {
  const [institution] = await tx.select({ owner: educationInstitutions.ownerId }).from(educationClasses)
    .innerJoin(educationInstitutions, eq(educationInstitutions.id, educationClasses.institutionId))
    .where(and(eq(educationClasses.id, classId), eq(educationClasses.status, "active"),
      eq(educationInstitutions.status, "active"))).for("share");
  if (!institution || institution.owner === studentId) return false;
  if (institution.owner === actorId) return true;
  const [teacher] = await tx.select({ id: educationClassMembers.id }).from(educationClassMembers)
    .where(and(eq(educationClassMembers.classId, classId), eq(educationClassMembers.userId, actorId),
      eq(educationClassMembers.role, "instructor"), eq(educationClassMembers.status, "active"))).for("share");
  return Boolean(teacher);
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
  async getEnrollment(institutionId, ownerId) {
    // 한 시점의 장부와 수강 인원을 비교한다. 반 두 곳에 속한 학생은 기관에서 한 명이다.
    const [summary] = await db.select({
      students: sql`count(distinct ${educationClassMembers.userId})`.mapWith(Number),
      memberships: sql`count(${educationClassMembers.id})`.mapWith(Number),
      recordedSeats: sql`(select coalesce(sum(${educationLicenseLedger.seats}), 0)
        from ${educationLicenseLedger} where ${educationLicenseLedger.institutionId} = ${institutionId}
        and ${educationLicenseLedger.status} = 'recorded')`.mapWith(Number),
    }).from(educationInstitutions)
      .leftJoin(educationClasses, and(eq(educationClasses.institutionId, educationInstitutions.id),
        eq(educationClasses.status, "active")))
      .leftJoin(educationClassMembers, and(eq(educationClassMembers.classId, educationClasses.id),
        eq(educationClassMembers.status, "active"), eq(educationClassMembers.role, "student")))
      .where(and(eq(educationInstitutions.id, institutionId), eq(educationInstitutions.ownerId, ownerId),
        eq(educationInstitutions.status, "active"))).groupBy(educationInstitutions.id);
    return summary ?? null;
  },
  async removeStudent(classId, memberId, studentId, joinedAt, actorId) {
    if (studentId === actorId) return null;
    return db.transaction(async (tx) => {
      if (!await canManageClass(tx, classId, actorId, studentId)) return null;
      // API 시각은 밀리초다. 이전 참여 세대로 접수된 요청은 재가입 행에 적용하지 않는다.
      const [row] = await tx.update(educationClassMembers).set({
        status: "removed",
        joinedAt: sql`greatest(clock_timestamp(), ${educationClassMembers.joinedAt} + interval '1 millisecond')`,
        updatedAt: new Date(),
      }).where(and(eq(educationClassMembers.classId, classId), eq(educationClassMembers.id, memberId),
        eq(educationClassMembers.userId, studentId), eq(educationClassMembers.status, "active"),
        eq(educationClassMembers.role, "student"),
        sql`date_trunc('milliseconds', ${educationClassMembers.joinedAt}) = ${joinedAt}::timestamptz`)).returning();
      return row ?? null;
    });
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
    // 초대·LTI가 읽은 회원이 오래됐어도 DB의 현재 행을 기준으로 동의 세대를 전진시킨다.
    // 1ms를 더해 Date로 읽는 호출부에서도 전환이 구분되고, 원래 DB 마이크로초는 그대로 남는다.
    const nextRole = patch.role === undefined ? educationClassMembers.role : sql`${patch.role}`;
    const nextStatus = patch.status === undefined ? educationClassMembers.status : sql`${patch.status}`;
    const requestedJoinedAt = patch.joinedAt === undefined
      ? educationClassMembers.joinedAt : sql`${patch.joinedAt.toISOString()}::timestamptz`;
    const joinedAt = sql`case
      when ${educationClassMembers.role} is distinct from ${nextRole}
        or ${educationClassMembers.status} is distinct from ${nextStatus}
      then greatest(clock_timestamp(), ${educationClassMembers.joinedAt} + interval '1 millisecond', ${requestedJoinedAt})
      else greatest(${educationClassMembers.joinedAt}, ${requestedJoinedAt})
    end`;
    const [row] = await db
      .update(educationClassMembers)
      .set({ ...patch, joinedAt, updatedAt: new Date() })
      .where(eq(educationClassMembers.id, id))
      .returning();
    return row ?? null;
  },

  async createStudentInvites(records) {
    const first = records[0];
    if (!first || records.some((item) => item.createdBy !== first.createdBy || item.classId !== first.classId
      || item.role !== "student" || item.maxUses !== 1)) return [];
    return db.transaction(async (tx) => {
      if (!await canManageClass(tx, first.classId, first.createdBy)) return [];
      const now = new Date();
      return tx.insert(educationClassInvites).values(records.map((row) => ({ ...row, createdAt: now }))).returning();
    });
  },
  async revokeInvite(classId, inviteId, actorId) {
    return db.transaction(async (tx) => {
      if (!await canManageClass(tx, classId, actorId)) return null;
      const [row] = await tx.update(educationClassInvites)
        .set({ revokedAt: sql`coalesce(${educationClassInvites.revokedAt}, clock_timestamp())` })
        .where(and(eq(educationClassInvites.classId, classId), eq(educationClassInvites.id, inviteId))).returning();
      return row ?? null;
    });
  },
  async redeemInvite(invite, userId) {
    return db.transaction(async (tx) => {
      const [group] = await tx.select({ id: educationClasses.id }).from(educationClasses)
        .innerJoin(educationInstitutions, eq(educationInstitutions.id, educationClasses.institutionId))
        .where(and(eq(educationClasses.id, invite.classId), eq(educationClasses.status, "active"),
          eq(educationInstitutions.status, "active"))).for("share");
      if (!group) return null;
      const [current] = await tx.select().from(educationClassInvites)
        .where(and(eq(educationClassInvites.id, invite.id), eq(educationClassInvites.classId, group.id),
          eq(educationClassInvites.codeHash, invite.codeHash))).for("update");
      if (!current || current.revokedAt || current.usedCount >= current.maxUses || current.expiresAt.getTime() <= Date.now()) return null;
      // 두 코드로 같은 회원이 동시에 들어와도 한 트랜잭션만 신규 참여를 기록한다.
      const now = new Date();
      const [joined] = await tx.insert(educationClassMembers).values({
        id: createEducationId(), classId: group.id, userId, role: current.role, status: "active",
        joinedAt: now, createdAt: now, updatedAt: now,
      }).onConflictDoUpdate({
        target: [educationClassMembers.classId, educationClassMembers.userId],
        set: { role: current.role, status: "active", updatedAt: now,
          joinedAt: sql`greatest(clock_timestamp(), ${educationClassMembers.joinedAt} + interval '1 millisecond')` },
        setWhere: eq(educationClassMembers.status, "removed"),
      }).returning();
      if (!joined) {
        const [existing] = await tx.select().from(educationClassMembers)
          .where(and(eq(educationClassMembers.classId, group.id), eq(educationClassMembers.userId, userId),
            eq(educationClassMembers.status, "active")));
        return existing ?? null;
      }
      await tx.update(educationClassInvites).set({ usedCount: current.usedCount + 1 })
        .where(eq(educationClassInvites.id, current.id));
      return joined;
    });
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
  async listSubmissionsByAssignment(assignmentId, page) {
    const query = db
      .select()
      .from(educationSubmissions)
      .where(eq(educationSubmissions.assignmentId, assignmentId))
      .orderBy(asc(educationSubmissions.createdAt), asc(educationSubmissions.id));
    return page ? query.limit(page.limit).offset(page.offset) : query;
  },
  async createSubmission(record) {
    const now = new Date();
    const [row] = await db
      .insert(educationSubmissions)
      .values({ ...record, createdAt: now, updatedAt: now })
      .onConflictDoNothing({ target: [educationSubmissions.assignmentId, educationSubmissions.studentId] })
      .returning();
    // 교사가 배포하거나 학생이 중복 가입할 때 생성하는 빈 배정만 재사용한다.
    // 실제 원고가 저장되지 않았으면 기존 행을 성공 응답으로 돌려주지 않는다.
    const submission = row ?? (record.status === "assigned" && !record.contentRef
      ? await dbEducationStore.findSubmission(record.assignmentId, record.studentId) : null);
    if (!submission) throw new Error("education_submission_create_failed");
    return submission;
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
  async getGradesBySubmissions(submissionIds) {
    if (!submissionIds.length) return [];
    return db
      .select()
      .from(educationGrades)
      .where(inArray(educationGrades.submissionId, [...submissionIds]));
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

  ...dbEducationIntegrationStore,
};

export function createEducationId(): string {
  return randomUUID();
}
