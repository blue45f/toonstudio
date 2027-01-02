/**
 * education.store.memory.ts — 교육 기관용 반·과제 관리 테스트용 인메모리 저장소.
 *
 * 운영 코드에서는 education.store.ts의 Drizzle/Postgres 구현(dbEducationStore)을
 * 쓰고, 테스트는 이 파일의 인메모리 구현을 쓴다. 두 구현 모두
 * EducationStore 인터페이스를 만족한다.
 */
import { randomUUID } from "node:crypto";

import type {
  EducationAssignmentRecord,
  EducationCanvasConnectionRecord,
  EducationCanvasFeedbackDeliveryRecord,
  EducationCanvasRubricMappingRecord,
  EducationClassInviteRecord,
  EducationClassMemberRecord,
  EducationClassRecord,
  EducationGradeRecord,
  EducationInstitutionRecord,
  EducationLessonPlanRecord,
  EducationLicenseLedgerRecord,
  EducationPortfolioExportRecord,
  EducationStore,
  EducationSubmissionRecord,
  Stamped,
} from "./education.store";


/** 테스트용 인메모리 저장소. 운영 코드에서는 db 구현을 쓴다. */
export class InMemoryEducationStore implements EducationStore {
  private institutions = new Map<string, EducationInstitutionRecord>();
  private classes = new Map<string, EducationClassRecord>();
  private members = new Map<string, EducationClassMemberRecord>();
  private invites = new Map<string, EducationClassInviteRecord>();
  private plans = new Map<string, EducationLessonPlanRecord>();
  private assignments = new Map<string, EducationAssignmentRecord>();
  private submissions = new Map<string, EducationSubmissionRecord>();
  private grades = new Map<string, EducationGradeRecord>();
  private licenses = new Map<string, EducationLicenseLedgerRecord>();
  private canvasConnections = new Map<string, EducationCanvasConnectionRecord>();
  private canvasDeliveries = new Map<string, EducationCanvasFeedbackDeliveryRecord>();
  private portfolioExports = new Map<string, EducationPortfolioExportRecord>();
  private canvasRubricMappings = new Map<string, EducationCanvasRubricMappingRecord>();

  async createInstitution(record: Stamped<EducationInstitutionRecord>) {
    const now = new Date();
    const row = { ...record, createdAt: now, updatedAt: now };
    this.institutions.set(row.id, row);
    return row;
  }

  async getInstitution(id: string) {
    return this.institutions.get(id) ?? null;
  }

  async listInstitutionsByOwner(ownerId: string) {
    return [...this.institutions.values()]
      .filter((row) => row.ownerId === ownerId)
      .sort((a, b) => b.createdAt.valueOf() - a.createdAt.valueOf());
  }

  async updateInstitution(
    id: string,
    patch: Partial<EducationInstitutionRecord>,
  ) {
    const existing = this.institutions.get(id);
    if (!existing) return null;
    const updated = { ...existing, ...patch, updatedAt: new Date() };
    this.institutions.set(id, updated);
    return updated;
  }

  async createClass(record: Stamped<EducationClassRecord>) {
    const now = new Date();
    const row = { ...record, createdAt: now, updatedAt: now };
    this.classes.set(row.id, row);
    return row;
  }

  async getClass(id: string) {
    return this.classes.get(id) ?? null;
  }

  async listClassesByInstitution(institutionId: string) {
    return [...this.classes.values()]
      .filter((row) => row.institutionId === institutionId)
      .sort((a, b) => a.createdAt.valueOf() - b.createdAt.valueOf());
  }

  async findClassMember(classId: string, userId: string) {
    return [...this.members.values()].find(
      (row) => row.classId === classId && row.userId === userId,
    ) ?? null;
  }

  async listClassMembers(classId: string) {
    return [...this.members.values()]
      .filter((row) => row.classId === classId)
      .sort((a, b) => a.joinedAt.valueOf() - b.joinedAt.valueOf());
  }

  async getEnrollment(institutionId: string, ownerId: string) {
    const school = this.institutions.get(institutionId);
    if (school?.ownerId !== ownerId || school.status !== "active") return null;
    const members = [...this.members.values()].filter((member) => {
      const group = this.classes.get(member.classId);
      return group?.institutionId === institutionId && group.status === "active"
        && member.role === "student" && member.status === "active";
    });
    const recordedSeats = [...this.licenses.values()]
      .filter((entry) => entry.institutionId === institutionId && entry.status === "recorded")
      .reduce((sum, entry) => sum + entry.seats, 0);
    return { students: new Set(members.map((m) => m.userId)).size, memberships: members.length, recordedSeats };
  }

  async removeStudent(classId: string, memberId: string, studentId: string, joinedAt: string, actorId: string) {
    const group = this.classes.get(classId);
    if (!group || !this.canManageClass(classId, actorId) || studentId === actorId
      || this.institutions.get(group.institutionId)?.ownerId === studentId) return null;
    const target = this.members.get(memberId);
    if (target?.classId !== classId || target.role !== "student" || target.status !== "active"
      || target.userId !== studentId || target.joinedAt.toISOString() !== joinedAt) return null;
    return this.updateClassMember(memberId, { status: "removed" });
  }

  async listMembershipsByUser(userId: string) {
    return [...this.members.values()]
      .filter((row) => row.userId === userId && row.status === "active")
      .sort((a, b) => a.joinedAt.valueOf() - b.joinedAt.valueOf());
  }

  async createClassMember(record: Stamped<EducationClassMemberRecord>) {
    const now = new Date();
    const row = { ...record, createdAt: now, updatedAt: now };
    this.members.set(row.id, row);
    return row;
  }

  async updateClassMember(
    id: string,
    patch: Partial<EducationClassMemberRecord>,
  ) {
    const existing = this.members.get(id);
    if (!existing) return null;
    const now = new Date();
    const changed = (patch.role !== undefined && patch.role !== existing.role)
      || (patch.status !== undefined && patch.status !== existing.status);
    const joinedAt = new Date(Math.max(
      existing.joinedAt.getTime() + (changed ? 1 : 0),
      patch.joinedAt?.getTime() ?? existing.joinedAt.getTime(),
      changed ? now.getTime() : existing.joinedAt.getTime(),
    ));
    const updated = { ...existing, ...patch, joinedAt, updatedAt: now };
    this.members.set(id, updated);
    return updated;
  }

  private canManageClass(classId: string, actorId: string) {
    const group = this.classes.get(classId);
    if (group?.status !== "active") return false;
    const school = this.institutions.get(group.institutionId);
    return school?.status === "active" && (school.ownerId === actorId || [...this.members.values()].some((row) =>
      row.classId === classId && row.userId === actorId && row.status === "active" && row.role === "instructor"));
  }

  async createStudentInvites(records: Omit<EducationClassInviteRecord, "createdAt">[]) {
    if (records.some((row) => !this.canManageClass(row.classId, row.createdBy)
      || row.role !== "student" || row.maxUses !== 1)) return [];
    const rows = records.map((row) => ({ ...row, createdAt: new Date() }));
    for (const row of rows) this.invites.set(row.id, row);
    return rows;
  }

  async revokeInvite(classId: string, inviteId: string, actorId: string) {
    if (!this.canManageClass(classId, actorId)) return null;
    const current = this.invites.get(inviteId);
    if (!current || current.classId !== classId) return null;
    return this.updateInvite(inviteId, { revokedAt: current.revokedAt ?? new Date() });
  }

  async redeemInvite(invite: EducationClassInviteRecord, userId: string) {
    const current = this.invites.get(invite.id);
    const group = this.classes.get(invite.classId);
    if (!current || current.classId !== invite.classId || current.codeHash !== invite.codeHash
      || current.revokedAt || current.expiresAt.getTime() <= Date.now() || current.usedCount >= current.maxUses
      || group?.status !== "active" || this.institutions.get(group.institutionId)?.status !== "active") return null;
    const existing = [...this.members.values()].find((row) => row.classId === group.id && row.userId === userId);
    if (existing?.status === "active") return existing;
    this.invites.set(current.id, { ...current, usedCount: current.usedCount + 1 });
    return existing
      ? this.updateClassMember(existing.id, { role: current.role, status: "active" })
      : this.createClassMember({ id: randomUUID(), classId: group.id, userId, role: current.role, status: "active", joinedAt: new Date() });
  }

  async createInvite(
    record: Omit<EducationClassInviteRecord, "createdAt"> & { id: string },
  ) {
    const row = { ...record, createdAt: new Date() };
    this.invites.set(row.id, row);
    return row;
  }

  async findInviteByCodeHash(codeHash: string) {
    return [...this.invites.values()].find(
      (row) => row.codeHash === codeHash,
    ) ?? null;
  }

  async listInvitesByClass(classId: string) {
    return [...this.invites.values()]
      .filter((row) => row.classId === classId)
      .sort((a, b) => b.createdAt.valueOf() - a.createdAt.valueOf());
  }

  async updateInvite(
    id: string,
    patch: Partial<EducationClassInviteRecord>,
  ) {
    const existing = this.invites.get(id);
    if (!existing) return null;
    const updated = { ...existing, ...patch };
    this.invites.set(id, updated);
    return updated;
  }

  async getLessonPlanByClass(classId: string) {
    return [...this.plans.values()].find((row) => row.classId === classId)
      ?? null;
  }

  async createLessonPlan(record: Stamped<EducationLessonPlanRecord>) {
    const now = new Date();
    const row = { ...record, createdAt: now, updatedAt: now };
    this.plans.set(row.id, row);
    return row;
  }

  async updateLessonPlan(
    id: string,
    patch: Partial<EducationLessonPlanRecord>,
  ) {
    const existing = this.plans.get(id);
    if (!existing) return null;
    const updated = { ...existing, ...patch, updatedAt: new Date() };
    this.plans.set(id, updated);
    return updated;
  }

  async createAssignment(record: Stamped<EducationAssignmentRecord>) {
    const now = new Date();
    const row = { ...record, createdAt: now, updatedAt: now };
    this.assignments.set(row.id, row);
    return row;
  }

  async getAssignment(id: string) {
    return this.assignments.get(id) ?? null;
  }

  async listAssignmentsByClass(classId: string) {
    return [...this.assignments.values()]
      .filter((row) => row.classId === classId)
      .sort(
        (a, b) =>
          a.week - b.week ||
          a.createdAt.valueOf() - b.createdAt.valueOf(),
      );
  }

  async updateAssignment(
    id: string,
    patch: Partial<EducationAssignmentRecord>,
  ) {
    const existing = this.assignments.get(id);
    if (!existing) return null;
    const updated = { ...existing, ...patch, updatedAt: new Date() };
    this.assignments.set(id, updated);
    return updated;
  }

  async findSubmission(assignmentId: string, studentId: string) {
    return [...this.submissions.values()].find(
      (row) => row.assignmentId === assignmentId && row.studentId === studentId,
    ) ?? null;
  }

  async getSubmission(id: string) {
    return this.submissions.get(id) ?? null;
  }

  async listSubmissionsByAssignment(
    assignmentId: string,
    page?: { readonly limit: number; readonly offset: number },
  ) {
    const rows = [...this.submissions.values()]
      .filter((row) => row.assignmentId === assignmentId)
      .sort((a, b) => a.createdAt.valueOf() - b.createdAt.valueOf() || a.id.localeCompare(b.id));
    return page ? rows.slice(page.offset, page.offset + page.limit) : rows;
  }

  async createSubmission(record: Stamped<EducationSubmissionRecord>) {
    const previous = [...this.submissions.values()].find((item) =>
      item.assignmentId === record.assignmentId && item.studentId === record.studentId);
    if (previous) {
      if (record.status === "assigned" && !record.contentRef) return previous;
      throw new Error("education_submission_create_failed");
    }
    const now = new Date();
    const row = { ...record, createdAt: now, updatedAt: now };
    this.submissions.set(row.id, row);
    return row;
  }

  async updateSubmission(
    id: string,
    patch: Partial<EducationSubmissionRecord>,
  ) {
    const existing = this.submissions.get(id);
    if (!existing) return null;
    const updated = { ...existing, ...patch, updatedAt: new Date() };
    this.submissions.set(id, updated);
    return updated;
  }

  async getGradeBySubmission(submissionId: string) {
    return [...this.grades.values()].find(
      (row) => row.submissionId === submissionId,
    ) ?? null;
  }

  async getGradesBySubmissions(submissionIds: readonly string[]) {
    const wanted = new Set(submissionIds);
    return [...this.grades.values()].filter((row) => wanted.has(row.submissionId));
  }

  async createGrade(record: Stamped<EducationGradeRecord>) {
    const now = new Date();
    const row = { ...record, createdAt: now, updatedAt: now };
    this.grades.set(row.id, row);
    return row;
  }

  async updateGrade(id: string, patch: Partial<EducationGradeRecord>) {
    const existing = this.grades.get(id);
    if (!existing) return null;
    const updated = { ...existing, ...patch, updatedAt: new Date() };
    this.grades.set(id, updated);
    return updated;
  }

  async createLicenseEntry(record: Stamped<EducationLicenseLedgerRecord>) {
    const now = new Date();
    const row = { ...record, createdAt: now, updatedAt: now };
    this.licenses.set(row.id, row);
    return row;
  }

  async listLicenseEntriesByInstitution(institutionId: string) {
    return [...this.licenses.values()]
      .filter((row) => row.institutionId === institutionId)
      .sort((a, b) => b.createdAt.valueOf() - a.createdAt.valueOf());
  }

  async listAllLicenseEntries(limit: number) {
    return [...this.licenses.values()]
      .sort((a, b) => b.createdAt.valueOf() - a.createdAt.valueOf())
      .slice(0, limit);
  }

  async updateLicenseEntry(
    id: string,
    patch: Partial<EducationLicenseLedgerRecord>,
  ) {
    const existing = this.licenses.get(id);
    if (!existing) return null;
    const updated = { ...existing, ...patch, updatedAt: new Date() };
    this.licenses.set(id, updated);
    return updated;
  }

  async getCanvasConnectionByInstitution(institutionId: string) {
    return (
      [...this.canvasConnections.values()].find(
        (row) => row.institutionId === institutionId,
      ) ?? null
    );
  }

  async createCanvasConnection(
    record: Stamped<EducationCanvasConnectionRecord>,
  ) {
    const now = new Date();
    const row = { ...record, createdAt: now, updatedAt: now };
    this.canvasConnections.set(row.id, row);
    return row;
  }

  async updateCanvasConnection(
    id: string,
    patch: Partial<EducationCanvasConnectionRecord>,
  ) {
    const existing = this.canvasConnections.get(id);
    if (!existing) return null;
    const updated = { ...existing, ...patch, updatedAt: new Date() };
    this.canvasConnections.set(id, updated);
    return updated;
  }

  async findSentCanvasDelivery(gradeId: string, feedbackHash: string) {
    return (
      [...this.canvasDeliveries.values()].find(
        (row) =>
          row.gradeId === gradeId &&
          row.feedbackHash === feedbackHash &&
          row.status === "sent",
      ) ?? null
    );
  }

  async createCanvasDelivery(
    record: Stamped<EducationCanvasFeedbackDeliveryRecord>,
  ) {
    const now = new Date();
    const row = { ...record, createdAt: now, updatedAt: now };
    this.canvasDeliveries.set(row.id, row);
    return row;
  }

  async listCanvasDeliveriesBySubmission(submissionId: string) {
    return [...this.canvasDeliveries.values()]
      .filter((row) => row.submissionId === submissionId)
      .sort((a, b) => b.createdAt.valueOf() - a.createdAt.valueOf());
  }

  async createPortfolioExport(
    record: Stamped<EducationPortfolioExportRecord>,
  ) {
    const now = new Date();
    const row = { ...record, createdAt: now, updatedAt: now };
    this.portfolioExports.set(row.id, row);
    return row;
  }

  async getPortfolioExport(id: string) {
    return this.portfolioExports.get(id) ?? null;
  }

  async listPortfolioExportsByClass(classId: string) {
    return [...this.portfolioExports.values()]
      .filter((row) => row.classId === classId)
      .sort((a, b) => b.createdAt.valueOf() - a.createdAt.valueOf());
  }

  async updatePortfolioExport(
    id: string,
    patch: Partial<EducationPortfolioExportRecord>,
  ) {
    const existing = this.portfolioExports.get(id);
    if (!existing) return null;
    const updated = { ...existing, ...patch, updatedAt: new Date() };
    this.portfolioExports.set(id, updated);
    return updated;
  }

  async upsertCanvasRubricMapping(
    record: Stamped<EducationCanvasRubricMappingRecord>,
  ) {
    const existing = [...this.canvasRubricMappings.values()].find(
      (row) =>
        row.institutionId === record.institutionId &&
        row.canvasCourseId === record.canvasCourseId &&
        row.canvasAssignmentId === record.canvasAssignmentId &&
        row.axis === record.axis,
    );
    if (existing) {
      const updated = {
        ...existing,
        criterionId: record.criterionId,
        pointsPossible: record.pointsPossible,
        updatedAt: new Date(),
      };
      this.canvasRubricMappings.set(existing.id, updated);
      return updated;
    }
    const now = new Date();
    const row = { ...record, createdAt: now, updatedAt: now };
    this.canvasRubricMappings.set(row.id, row);
    return row;
  }

  async listCanvasRubricMappings(
    institutionId: string,
    canvasCourseId: string,
    canvasAssignmentId: string,
  ) {
    return [...this.canvasRubricMappings.values()]
      .filter(
        (row) =>
          row.institutionId === institutionId &&
          row.canvasCourseId === canvasCourseId &&
          row.canvasAssignmentId === canvasAssignmentId,
      )
      .sort((a, b) => (a.axis < b.axis ? -1 : a.axis > b.axis ? 1 : 0));
  }

  async getCanvasRubricMapping(id: string) {
    return this.canvasRubricMappings.get(id) ?? null;
  }

  async deleteCanvasRubricMapping(id: string) {
    const existing = this.canvasRubricMappings.get(id);
    if (!existing) return null;
    this.canvasRubricMappings.delete(id);
    return existing;
  }
}
