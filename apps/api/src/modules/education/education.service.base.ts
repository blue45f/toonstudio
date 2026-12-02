/**
 * education.service.base.ts — 교육 기관용 반·과제 관리 서비스 공통 기반.
 *
 * 기관·반·과제·이용권 서비스가 공유하는 보기 변환, 권한 확인, 초대·제출
 * 보조 로직을 둔다. 실제 공개 메서드는 영역별 서비스 파일에 있다.
 * 기관 일괄 이용권은 실결제가 아니라 장부 기록만 한다 (사업자 등록 전).
 *
 * 권한: 기관 소유자(기관 행의 ownerId) · 반 강사 · 반 학생으로 나눈다.
 * 학생은 자기 제출만 보고, 채점·통과는 강사 또는 기관 소유자만 한다.
 */
import { ForbiddenException, NotFoundException } from "@nestjs/common";

import {
  educationClassRoleLabel,
  educationInstitutionKindLabel,
  educationSubmissionStatusLabel,
  type EducationClassRole,
  type EducationRubricGrade,
  type EducationRubricScoreMap,
  type EducationSubmissionStatus,
} from "./education.policy";
import {
  createEducationId,
  dbEducationAdminAccess,
  dbEducationStore,
  type EducationAdminAccess,
  type EducationAssignmentRecord,
  type EducationClassInviteRecord,
  type EducationClassMemberRecord,
  type EducationClassRecord,
  type EducationGradeRecord,
  type EducationInstitutionRecord,
  type EducationLessonPlanRecord,
  type EducationLicenseLedgerRecord,
  type EducationPortfolioExportRecord,
  type EducationStore,
  type EducationSubmissionRecord,
} from "./education.store";

export const EDUCATION_STORE = Symbol("EDUCATION_STORE");
export const EDUCATION_ADMIN_ACCESS = Symbol("EDUCATION_ADMIN_ACCESS");

export interface EducationInstitutionView {
  readonly id: string;
  readonly name: string;
  readonly kind: string;
  readonly kindLabel: string;
  readonly region: string;
  readonly contactEmail: string;
  readonly ownerId: string;
  readonly status: string;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface EducationClassView {
  readonly id: string;
  readonly institutionId: string;
  readonly name: string;
  readonly templateId: string;
  readonly description: string;
  readonly status: string;
  readonly createdBy: string;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface EducationClassMemberView {
  readonly id: string;
  readonly classId: string;
  readonly userId: string;
  readonly role: EducationClassRole;
  readonly roleLabel: string;
  readonly status: string;
  readonly joinedAt: string;
}

export interface EducationClassInviteView {
  readonly id: string;
  readonly classId: string;
  readonly role: EducationClassRole;
  readonly roleLabel: string;
  readonly expiresAt: string;
  readonly maxUses: number;
  readonly usedCount: number;
  readonly revokedAt: string | null;
  readonly createdAt: string;
}

export interface EducationClassInviteCreated {
  readonly invite: EducationClassInviteView;
  /** 초대 코드 평문. 생성 응답에서만 보이고 다시 조회할 수 없다. */
  readonly code: string;
}

export interface EducationLessonPlanView {
  readonly id: string;
  readonly classId: string;
  readonly ownerId: string;
  readonly name: string;
  readonly templateId: string;
  readonly document: unknown;
  readonly revision: number;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface EducationAssignmentView {
  readonly id: string;
  readonly classId: string;
  readonly title: string;
  readonly week: number;
  readonly lessonId: string | null;
  readonly dueDate: string;
  readonly notes: string;
  readonly status: string;
  readonly createdBy: string;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface EducationGradeView {
  readonly id: string;
  readonly submissionId: string;
  readonly graderId: string;
  readonly scores: EducationRubricScoreMap;
  readonly totalScore: number;
  readonly grade: EducationRubricGrade;
  readonly feedback: string;
  readonly gradedAt: string;
}

export interface EducationSubmissionView {
  readonly id: string;
  readonly assignmentId: string;
  readonly studentId: string;
  readonly status: EducationSubmissionStatus;
  readonly statusLabel: string;
  readonly contentRef: string;
  readonly submittedAt: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly grade: EducationGradeView | null;
}

/** 내가 구성원으로 속한 반 (기관이 달라도 모두 모은다). */
export interface EducationMyClassView {
  readonly class: EducationClassView;
  readonly institutionName: string;
  readonly role: EducationClassRole;
}

export interface EducationLicenseView {
  readonly id: string;
  readonly institutionId: string;
  readonly seats: number;
  readonly amountKrw: number;
  readonly currency: string;
  readonly status: string;
  readonly note: string;
  readonly recordedBy: string;
  readonly recordedAt: string;
  readonly createdAt: string;
  readonly updatedAt: string;
}

/** 포트폴리오 내보내기 작업 보기. 파일 본문(fileBytes)은 절대 내보내지 않는다. */
export interface EducationPortfolioExportView {
  readonly id: string;
  readonly classId: string;
  readonly studentId: string | null;
  readonly requestedBy: string;
  readonly kind: string;
  readonly assignmentIds: readonly string[] | null;
  readonly fromWeek: number | null;
  readonly toWeek: number | null;
  readonly status: string;
  readonly fileSha256: string | null;
  readonly fileSizeBytes: number | null;
  readonly error: string;
  readonly expiresAt: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function requireUserId(userId: string | undefined): string {
  if (!userId) throw new ForbiddenException("로그인이 필요해요.");
  return userId;
}

function toIso(value: Date): string {
  return value.toISOString();
}

function toNullableIso(value: Date | null): string | null {
  return value ? value.toISOString() : null;
}

export abstract class EducationServiceBase {
  protected readonly store: EducationStore;
  protected readonly adminAccess: EducationAdminAccess;

  constructor(store?: EducationStore, adminAccess?: EducationAdminAccess) {
    this.store = store ?? dbEducationStore;
    this.adminAccess = adminAccess ?? dbEducationAdminAccess;
  }

  protected toInstitutionView(
    row: EducationInstitutionRecord,
  ): EducationInstitutionView {
    return {
      id: row.id,
      name: row.name,
      kind: row.kind,
      kindLabel: educationInstitutionKindLabel(row.kind),
      region: row.region,
      contactEmail: row.contactEmail,
      ownerId: row.ownerId,
      status: row.status,
      createdAt: toIso(row.createdAt),
      updatedAt: toIso(row.updatedAt),
    };
  }

  protected toClassView(row: EducationClassRecord): EducationClassView {
    return {
      id: row.id,
      institutionId: row.institutionId,
      name: row.name,
      templateId: row.templateId,
      description: row.description,
      status: row.status,
      createdBy: row.createdBy,
      createdAt: toIso(row.createdAt),
      updatedAt: toIso(row.updatedAt),
    };
  }

  protected toMemberView(row: EducationClassMemberRecord): EducationClassMemberView {
    return {
      id: row.id,
      classId: row.classId,
      userId: row.userId,
      role: row.role,
      roleLabel: educationClassRoleLabel(row.role),
      status: row.status,
      joinedAt: toIso(row.joinedAt),
    };
  }

  protected toInviteView(row: EducationClassInviteRecord): EducationClassInviteView {
    return {
      id: row.id,
      classId: row.classId,
      role: row.role,
      roleLabel: educationClassRoleLabel(row.role),
      expiresAt: toIso(row.expiresAt),
      maxUses: row.maxUses,
      usedCount: row.usedCount,
      revokedAt: toNullableIso(row.revokedAt),
      createdAt: toIso(row.createdAt),
    };
  }

  protected toLessonPlanView(row: EducationLessonPlanRecord): EducationLessonPlanView {
    return {
      id: row.id,
      classId: row.classId,
      ownerId: row.ownerId,
      name: row.name,
      templateId: row.templateId,
      document: row.document,
      revision: row.revision,
      createdAt: toIso(row.createdAt),
      updatedAt: toIso(row.updatedAt),
    };
  }

  protected toAssignmentView(row: EducationAssignmentRecord): EducationAssignmentView {
    return {
      id: row.id,
      classId: row.classId,
      title: row.title,
      week: row.week,
      lessonId: row.lessonId,
      dueDate: row.dueDate,
      notes: row.notes,
      status: row.status,
      createdBy: row.createdBy,
      createdAt: toIso(row.createdAt),
      updatedAt: toIso(row.updatedAt),
    };
  }

  protected toGradeView(row: EducationGradeRecord): EducationGradeView {
    return {
      id: row.id,
      submissionId: row.submissionId,
      graderId: row.graderId,
      scores: row.scores,
      totalScore: row.totalScore,
      grade: row.grade,
      feedback: row.feedback,
      gradedAt: toIso(row.gradedAt),
    };
  }

  protected toSubmissionView(
    row: EducationSubmissionRecord,
    grade: EducationGradeRecord | null,
  ): EducationSubmissionView {
    return {
      id: row.id,
      assignmentId: row.assignmentId,
      studentId: row.studentId,
      status: row.status,
      statusLabel: educationSubmissionStatusLabel(row.status),
      contentRef: row.contentRef,
      submittedAt: toNullableIso(row.submittedAt),
      createdAt: toIso(row.createdAt),
      updatedAt: toIso(row.updatedAt),
      grade: grade ? this.toGradeView(grade) : null,
    };
  }

  protected toLicenseView(row: EducationLicenseLedgerRecord): EducationLicenseView {
    return {
      id: row.id,
      institutionId: row.institutionId,
      seats: row.seats,
      amountKrw: row.amountKrw,
      currency: row.currency,
      status: row.status,
      note: row.note,
      recordedBy: row.recordedBy,
      recordedAt: toIso(row.recordedAt),
      createdAt: toIso(row.createdAt),
      updatedAt: toIso(row.updatedAt),
    };
  }

  protected toPortfolioExportView(
    row: EducationPortfolioExportRecord,
  ): EducationPortfolioExportView {
    return {
      id: row.id,
      classId: row.classId,
      studentId: row.studentId,
      requestedBy: row.requestedBy,
      kind: row.kind,
      assignmentIds: row.assignmentIds,
      fromWeek: row.fromWeek,
      toWeek: row.toWeek,
      status: row.status,
      fileSha256: row.fileSha256,
      fileSizeBytes: row.fileSizeBytes,
      error: row.error,
      expiresAt: toNullableIso(row.expiresAt),
      createdAt: toIso(row.createdAt),
      updatedAt: toIso(row.updatedAt),
    };
  }

  protected async requireInstitution(
    institutionId: string,
  ): Promise<EducationInstitutionRecord> {
    const row = await this.store.getInstitution(institutionId);
    if (!row) throw new NotFoundException("교육 기관을 찾을 수 없어요.");
    return row;
  }

  protected requireInstitutionOwner(
    actorId: string,
    institution: EducationInstitutionRecord,
  ): void {
    if (institution.ownerId !== actorId) {
      throw new ForbiddenException("기관 관리자만 할 수 있어요.");
    }
  }

  protected async requireClass(classId: string): Promise<EducationClassRecord> {
    const row = await this.store.getClass(classId);
    if (!row) throw new NotFoundException("반을 찾을 수 없어요.");
    return row;
  }

  protected async requireClassMember(
    actorId: string,
    classRow: EducationClassRecord,
  ): Promise<EducationClassMemberRecord | null> {
    const member = await this.store.findClassMember(classRow.id, actorId);
    if (!member || member.status !== "active") return null;
    return member;
  }

  /** 반 구성원 또는 기관 소유자만 반 내용을 볼 수 있다. */
  protected async requireClassAccess(
    actorId: string,
    classRow: EducationClassRecord,
  ): Promise<{
    institution: EducationInstitutionRecord;
    member: EducationClassMemberRecord | null;
  }> {
    const institution = await this.requireInstitution(classRow.institutionId);
    if (institution.ownerId === actorId) {
      return { institution, member: null };
    }
    const member = await this.requireClassMember(actorId, classRow);
    if (!member) {
      throw new ForbiddenException("이 반의 구성원만 볼 수 있어요.");
    }
    return { institution, member };
  }

  /** 강사 또는 기관 소유자만 과제·초대·채점을 관리할 수 있다. */
  protected async requireClassInstructor(
    actorId: string,
    classRow: EducationClassRecord,
  ): Promise<{
    institution: EducationInstitutionRecord;
    member: EducationClassMemberRecord | null;
  }> {
    const { institution, member } = await this.requireClassAccess(
      actorId,
      classRow,
    );
    if (institution.ownerId === actorId) return { institution, member };
    if (member?.role === "instructor") return { institution, member };
    throw new ForbiddenException("강사 또는 기관 관리자만 할 수 있어요.");
  }

  protected async requireStudentMember(
    actorId: string,
    classRow: EducationClassRecord,
  ): Promise<EducationClassMemberRecord> {
    const member = await this.requireClassMember(actorId, classRow);
    if (!member || member.role !== "student") {
      throw new ForbiddenException("이 반의 학생만 제출할 수 있어요.");
    }
    return member;
  }

  /** 과제 배포·새 학생 합류 시 해당 학생의 `assigned` 제출 행을 만든다. */
  protected async ensureAssignedSubmissions(
    assignment: EducationAssignmentRecord,
    studentIds: readonly string[],
  ): Promise<void> {
    for (const studentId of studentIds) {
      const existing = await this.store.findSubmission(
        assignment.id,
        studentId,
      );
      if (existing) continue;
      await this.store.createSubmission({
        id: createEducationId(),
        assignmentId: assignment.id,
        studentId,
        status: "assigned",
        contentRef: "",
        submittedAt: null,
      });
    }
  }

  protected async activeStudentIds(classId: string): Promise<string[]> {
    const members = await this.store.listClassMembers(classId);
    return members
      .filter((member) => member.role === "student" && member.status === "active")
      .map((member) => member.userId);
  }

}
