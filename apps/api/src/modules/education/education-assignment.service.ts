/**
 * education-assignment.service.ts — 교육 기관용 반·과제 관리 과제·채점 서비스.
 *
 * 과제 배포·제출·채점(기존 5축 루브릭 재사용)·통과를 맡는다.
 * 권한 확인과 보기 변환은 education.service.base.ts의 공통 기반을 쓴다.
 */
import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
} from "@nestjs/common";

import {
  gradeRubricScores,
  normalizeEducationNotes,
  normalizeEducationTitle,
  type EducationSubmissionStatus,
} from "./education.policy";
import {
  EDUCATION_ADMIN_ACCESS,
  EDUCATION_STORE,
  EducationServiceBase,
  isRecord,
  requireUserId,
  type EducationAssignmentView,
  type EducationSubmissionView,
} from "./education.service.base";
import {
  createEducationId,
  type EducationAdminAccess,
  type EducationGradeRecord,
  type EducationStore,
  type EducationSubmissionRecord,
} from "./education.store";

@Injectable()
export class EducationAssignmentService extends EducationServiceBase {
  constructor(
    @Inject(EDUCATION_STORE) @Optional() store?: EducationStore,
    @Inject(EDUCATION_ADMIN_ACCESS) @Optional()
    adminAccess?: EducationAdminAccess,
  ) {
    super(store, adminAccess);
  }

  async createAssignment(
    userId: string | undefined,
    classId: string,
    body: unknown,
  ): Promise<{ assignment: EducationAssignmentView }> {
    const actorId = requireUserId(userId);
    const classRow = await this.requireClass(classId);
    await this.requireClassInstructor(actorId, classRow);
    if (classRow.status !== "active") {
      throw new ConflictException("보관된 반에는 과제를 배포할 수 없어요.");
    }
    if (!isRecord(body)) {
      throw new BadRequestException("과제 정보가 올바르지 않아요.");
    }
    const title = normalizeEducationTitle(body.title);
    if (!title) {
      throw new BadRequestException("과제 제목이 비어 있거나 너무 길어요.");
    }
    if (
      typeof body.week !== "number" ||
      !Number.isInteger(body.week) ||
      body.week < 1 ||
      body.week > 24
    ) {
      throw new BadRequestException("과제 주차는 1–24주 사이여야 해요.");
    }
    const lessonId =
      typeof body.lessonId === "string" && body.lessonId
        ? body.lessonId.slice(0, 120)
        : null;
    const dueDate =
      typeof body.dueDate === "string" ? body.dueDate.slice(0, 20) : "";
    const notes = normalizeEducationNotes(body.notes ?? "");
    if (notes === null) {
      throw new BadRequestException("과제 안내가 너무 길어요.");
    }
    const row = await this.store.createAssignment({
      id: createEducationId(),
      classId: classRow.id,
      title,
      week: body.week,
      lessonId,
      dueDate,
      notes,
      status: "open",
      createdBy: actorId,
    });
    const studentIds = await this.activeStudentIds(classRow.id);
    await this.ensureAssignedSubmissions(row, studentIds);
    return { assignment: this.toAssignmentView(row) };
  }

  async listAssignments(
    userId: string | undefined,
    classId: string,
  ): Promise<{ items: readonly EducationAssignmentView[] }> {
    const actorId = requireUserId(userId);
    const classRow = await this.requireClass(classId);
    await this.requireClassAccess(actorId, classRow);
    const rows = await this.store.listAssignmentsByClass(classRow.id);
    return { items: rows.map((row) => this.toAssignmentView(row)) };
  }

  async submitAssignment(
    userId: string | undefined,
    assignmentId: string,
    body: unknown,
  ): Promise<{ submission: EducationSubmissionView }> {
    const actorId = requireUserId(userId);
    const assignment = await this.store.getAssignment(assignmentId);
    if (!assignment) {
      throw new NotFoundException("과제를 찾을 수 없어요.");
    }
    if (assignment.status !== "open") {
      throw new ConflictException("마감된 과제는 제출할 수 없어요.");
    }
    const classRow = await this.requireClass(assignment.classId);
    await this.requireStudentMember(actorId, classRow);
    if (!isRecord(body)) {
      throw new BadRequestException("제출 정보가 올바르지 않아요.");
    }
    const contentRef = normalizeEducationNotes(body.contentRef ?? "");
    if (contentRef === null || !contentRef) {
      throw new BadRequestException("제출물 위치(링크·설명)를 입력해 주세요.");
    }
    const existing = await this.store.findSubmission(assignment.id, actorId);
    const now = new Date();
    if (!existing) {
      const created = await this.store.createSubmission({
        id: createEducationId(),
        assignmentId: assignment.id,
        studentId: actorId,
        status: "submitted",
        contentRef,
        submittedAt: now,
      });
      return {
        submission: this.toSubmissionView(created, null),
      };
    }
    if (existing.status === "passed") {
      throw new ConflictException("이미 통과한 과제는 다시 제출할 수 없어요.");
    }
    const nextStatus: EducationSubmissionStatus =
      existing.status === "critiqued" || existing.status === "revised"
        ? "revised"
        : "submitted";
    const updated = await this.store.updateSubmission(existing.id, {
      status: nextStatus,
      contentRef,
      submittedAt: now,
    });
    if (!updated) {
      throw new ConflictException("제출에 실패했어요. 다시 시도해 주세요.");
    }
    const grade = await this.store.getGradeBySubmission(updated.id);
    return { submission: this.toSubmissionView(updated, grade) };
  }

  async listSubmissions(
    userId: string | undefined,
    assignmentId: string,
    pageInput?: { readonly limit?: unknown; readonly offset?: unknown },
  ): Promise<{
    items: readonly EducationSubmissionView[];
    limit: number;
    offset: number;
    hasMore: boolean;
  }> {
    const actorId = requireUserId(userId);
    const assignment = await this.store.getAssignment(assignmentId);
    if (!assignment) {
      throw new NotFoundException("과제를 찾을 수 없어요.");
    }
    const classRow = await this.requireClass(assignment.classId);
    const { institution, member } = await this.requireClassAccess(
      actorId,
      classRow,
    );
    const limit = clampPageValue(pageInput?.limit, 100, 1, 500);
    const offset = clampPageValue(pageInput?.offset, 0, 0, 100_000);
    const isTeacher =
      institution.ownerId === actorId || member?.role === "instructor";
    // 교사는 저장소에서 바로 나눠 읽는다. 학생은 자기 제출만 보이므로
    // 전체를 읽어 거른 뒤 나눈다(반 규모 상한 안에서 동작).
    const rows = isTeacher
      ? await this.store.listSubmissionsByAssignment(assignment.id, {
          limit: limit + 1,
          offset,
        })
      : await this.store.listSubmissionsByAssignment(assignment.id);
    const hasMore = isTeacher
      ? rows.length > limit
      : rows.filter((row) => row.studentId === actorId).length > offset + limit;
    const visible = (isTeacher
      ? rows.slice(0, limit)
      : rows.filter((row) => row.studentId === actorId).slice(offset, offset + limit));
    const grades = await this.store.getGradesBySubmissions(visible.map((row) => row.id));
    const gradeBySubmission = new Map(grades.map((grade) => [grade.submissionId, grade]));
    return {
      items: visible.map((row) => this.toSubmissionView(row, gradeBySubmission.get(row.id) ?? null)),
      limit,
      offset,
      hasMore,
    };
  }

  async gradeSubmission(
    userId: string | undefined,
    submissionId: string,
    body: unknown,
  ): Promise<{ submission: EducationSubmissionView }> {
    const actorId = requireUserId(userId);
    const submissions = await this.requireSubmissionById(submissionId);
    const assignment = await this.store.getAssignment(
      submissions.assignmentId,
    );
    if (!assignment) {
      throw new NotFoundException("과제를 찾을 수 없어요.");
    }
    const classRow = await this.requireClass(assignment.classId);
    await this.requireClassInstructor(actorId, classRow);
    if (submissions.status === "assigned") {
      throw new ConflictException("아직 제출되지 않은 과제는 채점할 수 없어요.");
    }
    if (submissions.status === "passed") {
      throw new ConflictException("이미 통과한 제출은 다시 채점할 수 없어요.");
    }
    if (!isRecord(body)) {
      throw new BadRequestException("채점 정보가 올바르지 않아요.");
    }
    const evaluation = gradeRubricScores(body.scores);
    if (!evaluation) {
      throw new BadRequestException(
        "5축 점수는 각 1–5점 정수로 모두 입력해야 해요.",
      );
    }
    const feedback = normalizeEducationNotes(body.feedback ?? "");
    if (feedback === null) {
      throw new BadRequestException("피드백이 너무 길어요.");
    }
    const now = new Date();
    const existingGrade = await this.store.getGradeBySubmission(
      submissions.id,
    );
    let grade: EducationGradeRecord;
    if (existingGrade) {
      const updated = await this.store.updateGrade(existingGrade.id, {
        graderId: actorId,
        scores: evaluation.scores,
        totalScore: evaluation.totalScore,
        grade: evaluation.grade,
        feedback,
        gradedAt: now,
      });
      if (!updated) {
        throw new ConflictException("채점에 실패했어요. 다시 시도해 주세요.");
      }
      grade = updated;
    } else {
      grade = await this.store.createGrade({
        id: createEducationId(),
        submissionId: submissions.id,
        graderId: actorId,
        scores: evaluation.scores,
        totalScore: evaluation.totalScore,
        grade: evaluation.grade,
        feedback,
        gradedAt: now,
      });
    }
    const updatedSubmission = await this.store.updateSubmission(
      submissions.id,
      { status: "critiqued" },
    );
    if (!updatedSubmission) {
      throw new ConflictException("채점에 실패했어요. 다시 시도해 주세요.");
    }
    return { submission: this.toSubmissionView(updatedSubmission, grade) };
  }

  async markSubmissionPassed(
    userId: string | undefined,
    submissionId: string,
  ): Promise<{ submission: EducationSubmissionView }> {
    const actorId = requireUserId(userId);
    const submission = await this.requireSubmissionById(submissionId);
    const assignment = await this.store.getAssignment(
      submission.assignmentId,
    );
    if (!assignment) {
      throw new NotFoundException("과제를 찾을 수 없어요.");
    }
    const classRow = await this.requireClass(assignment.classId);
    await this.requireClassInstructor(actorId, classRow);
    if (submission.status === "passed") {
      throw new ConflictException("이미 통과 처리된 제출이에요.");
    }
    if (submission.status !== "critiqued" && submission.status !== "revised") {
      throw new ConflictException("채점된 제출만 통과 처리할 수 있어요.");
    }
    const grade = await this.store.getGradeBySubmission(submission.id);
    if (!grade) {
      throw new ConflictException("채점 기록이 없는 제출이에요.");
    }
    const updated = await this.store.updateSubmission(submission.id, {
      status: "passed",
    });
    if (!updated) {
      throw new ConflictException("통과 처리에 실패했어요. 다시 시도해 주세요.");
    }
    return { submission: this.toSubmissionView(updated, grade) };
  }

  private async requireSubmissionById(
    submissionId: string,
  ): Promise<EducationSubmissionRecord> {
    const row = await this.store.getSubmission(submissionId);
    if (!row) throw new NotFoundException("제출을 찾을 수 없어요.");
    return row;
  }

}


function clampPageValue(value: unknown, fallback: number, min: number, max: number): number {
  const parsed = typeof value === "string" ? Number(value) : typeof value === "number" ? value : NaN;
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, Math.floor(parsed)));
}
