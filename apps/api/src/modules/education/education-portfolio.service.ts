/**
 * education-portfolio.service.ts — 교육 포트폴리오 서버 내보내기 서비스.
 *
 * 학습자 본인의 포트폴리오(personal) 또는 반 전체 포트폴리오(class)를
 * 서버에서 ZIP으로 묶어 내보낸다. 제출물 원본 파일은 education 모듈에
 * 없으므로(제출물은 contentRef 텍스트 링크·설명만 있다) ZIP에는
 * 포트폴리오 요약 문서(JSON·마크다운)만 담는다.
 *
 * 요청은 비동기로 처리한다: POST가 pending 작업을 만들고 생성을
 * 백그라운드로 시작한다. ready가 되면 24시간 안에 내려받을 수 있고,
 * 기한이 지나면 expired가 된다. 내보내기 기록은 남는다.
 *
 * 권한: 자기 포트폴리오는 본인만 요청·조회·다운로드할 수 있고, 반 전체
 * 내보내기와 다른 학생의 개인 포트폴리오는 강사 또는 기관 소유자만
 * 할 수 있다. 학생은 남의 내보내기 기록을 볼 수 없다.
 */
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  GoneException,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
} from "@nestjs/common";

import { buildEducationPortfolioZip } from "./education-portfolio-zip";
import {
  EDUCATION_PORTFOLIO_EXPORT_MAX_ASSIGNMENTS,
  EDUCATION_PORTFOLIO_EXPORT_TTL_HOURS,
  EDUCATION_RUBRIC_AXES,
  educationSubmissionStatusLabel,
  type EducationRubricAxis,
  type EducationRubricGrade,
  type EducationRubricScoreMap,
} from "./education.policy";
import {
  EDUCATION_ADMIN_ACCESS,
  EDUCATION_STORE,
  EducationServiceBase,
  isRecord,
  requireUserId,
  type EducationPortfolioExportView,
} from "./education.service.base";
import {
  createEducationId,
  type EducationAdminAccess,
  type EducationAssignmentRecord,
  type EducationClassRecord,
  type EducationGradeRecord,
  type EducationPortfolioExportRecord,
  type EducationStore,
  type EducationSubmissionRecord,
} from "./education.store";

/** 5축 루브릭 축 이름 — 웹 classroom-critique-catalog와 같다. */
const RUBRIC_AXIS_LABELS: Record<EducationRubricAxis, string> = {
  "direction-composition": "연출 · 구성",
  "perspective-anatomy": "투시 · 인체",
  "lineart-pressure": "선화 · 필압",
  "balloon-readability": "말풍선 · 가독성",
  "finish-polish": "마감 · 완성도",
};

interface PortfolioAssignmentEntry {
  readonly id: string;
  readonly title: string;
  readonly week: number;
  readonly dueDate: string;
  readonly status: string;
  readonly statusLabel: string;
  readonly contentRef: string;
  readonly submittedAt: string | null;
  readonly grade: {
    readonly scores: EducationRubricScoreMap;
    readonly totalScore: number;
    readonly grade: EducationRubricGrade;
    readonly feedback: string;
    readonly gradedAt: string;
  } | null;
}

interface PortfolioStudentSummary {
  readonly studentId: string;
  readonly submitted: number;
  readonly critiqued: number;
  readonly passed: number;
  readonly averageTotalScore: number | null;
}

function toIso(value: Date): string {
  return value.toISOString();
}

function zipFileName(kind: string, createdAt: Date): string {
  const stamp = createdAt
    .toISOString()
    .replace(/[-:T.]/gu, "")
    .slice(0, 12);
  return `toonstudio-portfolio-${kind}-${stamp}.zip`;
}

@Injectable()
export class EducationPortfolioService extends EducationServiceBase {
  constructor(
    @Inject(EDUCATION_STORE) @Optional() store?: EducationStore,
    @Inject(EDUCATION_ADMIN_ACCESS) @Optional()
    adminAccess?: EducationAdminAccess,
  ) {
    super(store, adminAccess);
  }

  async requestExport(
    userId: string | undefined,
    classId: string,
    body: unknown,
  ): Promise<{ export: EducationPortfolioExportView }> {
    const actorId = requireUserId(userId);
    const classRow = await this.requireClass(classId);
    const { institution, member } = await this.requireClassAccess(
      actorId,
      classRow,
    );
    const isTeacher =
      institution.ownerId === actorId || member?.role === "instructor";
    if (!isRecord(body)) {
      throw new BadRequestException("내보내기 요청이 올바르지 않아요.");
    }
    const kind = body.kind;
    if (kind !== "personal" && kind !== "class") {
      throw new BadRequestException(
        "내보내기 종류는 personal 또는 class여야 해요.",
      );
    }
    let studentId: string | null = null;
    if (kind === "personal") {
      const requested = body.studentId;
      if (requested !== undefined && typeof requested !== "string") {
        throw new BadRequestException("학습자 식별자가 올바르지 않아요.");
      }
      studentId = requested ?? actorId;
      if (studentId !== actorId && !isTeacher) {
        throw new ForbiddenException(
          "다른 학습자의 포트폴리오는 내보낼 수 없어요.",
        );
      }
      const target = await this.store.findClassMember(classRow.id, studentId);
      if (!target || target.role !== "student" || target.status !== "active") {
        throw new BadRequestException("해당 학습자가 이 반에 없어요.");
      }
    } else if (body.studentId !== undefined) {
      throw new BadRequestException(
        "반 전체 내보내기에는 학습자를 지정하지 않아요.",
      );
    }
    if (!isTeacher && kind === "class") {
      throw new ForbiddenException(
        "반 전체 내보내기는 강사 또는 기관 관리자만 할 수 있어요.",
      );
    }
    const assignmentIds = this.parseAssignmentIds(body.assignmentIds);
    const { fromWeek, toWeek } = this.parseWeekRange(body);
    if (assignmentIds) {
      const assignments = await this.store.listAssignmentsByClass(classRow.id);
      const known = new Set(assignments.map((row) => row.id));
      if (assignmentIds.some((id) => !known.has(id))) {
        throw new BadRequestException("반에 없는 과제가 포함돼 있어요.");
      }
    }
    const job = await this.store.createPortfolioExport({
      id: createEducationId(),
      classId: classRow.id,
      studentId,
      requestedBy: actorId,
      kind,
      assignmentIds,
      fromWeek,
      toWeek,
      status: "pending",
      fileSha256: null,
      fileSizeBytes: null,
      fileBytes: null,
      error: "",
      expiresAt: null,
    });
    void this.generateExport(job.id).catch(() => undefined);
    return { export: this.toPortfolioExportView(job) };
  }

  /**
   * 내보내기 생성 단계(백그라운드). requestExport가 fire-and-forget으로
   * 부르고, 테스트는 이 메서드를 직접 기다릴 수 있다. pending이 아닌
   * 작업은 다시 만들지 않는다.
   */
  async generateExport(exportId: string): Promise<void> {
    const job = await this.store.getPortfolioExport(exportId);
    if (!job || job.status !== "pending") return;
    try {
      const classRow = await this.store.getClass(job.classId);
      if (!classRow) throw new Error("education_portfolio_export_class_missing");
      const institution = await this.store.getInstitution(
        classRow.institutionId,
      );
      if (!institution) {
        throw new Error("education_portfolio_export_institution_missing");
      }
      const assignments = await this.selectAssignments(job, classRow);
      const expiresAt = new Date(
        Date.now() + EDUCATION_PORTFOLIO_EXPORT_TTL_HOURS * 60 * 60 * 1000,
      );
      const entries =
        job.kind === "personal"
          ? await this.buildPersonalEntries(
              job,
              classRow,
              institution.name,
              assignments,
              expiresAt,
            )
          : await this.buildClassEntries(
              job,
              classRow,
              institution.name,
              assignments,
              expiresAt,
            );
      const result = buildEducationPortfolioZip(entries);
      await this.store.updatePortfolioExport(job.id, {
        status: "ready",
        fileSha256: result.sha256,
        fileSizeBytes: result.bytes.length,
        fileBytes: result.bytes,
        expiresAt,
      });
    } catch {
      await this.store
        .updatePortfolioExport(job.id, {
          status: "failed",
          error: "포트폴리오를 만드는 데 실패했어요. 다시 요청해 주세요.",
        })
        .catch(() => undefined);
    }
  }

  async getExport(
    userId: string | undefined,
    exportId: string,
  ): Promise<{ export: EducationPortfolioExportView }> {
    const actorId = requireUserId(userId);
    const job = await this.requireVisibleExport(actorId, exportId);
    const refreshed = await this.refreshExpired(job);
    return { export: this.toPortfolioExportView(refreshed) };
  }

  async listExports(
    userId: string | undefined,
    classId: string,
  ): Promise<{ items: readonly EducationPortfolioExportView[] }> {
    const actorId = requireUserId(userId);
    const classRow = await this.requireClass(classId);
    const { institution, member } = await this.requireClassAccess(
      actorId,
      classRow,
    );
    const isTeacher =
      institution.ownerId === actorId || member?.role === "instructor";
    const rows = await this.store.listPortfolioExportsByClass(classRow.id);
    const visible = isTeacher
      ? rows
      : rows.filter(
          (row) =>
            row.requestedBy === actorId ||
            (row.kind === "personal" && row.studentId === actorId),
        );
    const views: EducationPortfolioExportView[] = [];
    for (const row of visible) {
      views.push(this.toPortfolioExportView(await this.refreshExpired(row)));
    }
    return { items: views };
  }

  async downloadExport(
    userId: string | undefined,
    exportId: string,
  ): Promise<{ fileName: string; bytes: Buffer; sha256: string }> {
    const actorId = requireUserId(userId);
    const job = await this.requireVisibleExport(actorId, exportId);
    const refreshed = await this.refreshExpired(job);
    if (refreshed.status === "pending") {
      throw new ConflictException("포트폴리오를 아직 만드는 중이에요.");
    }
    if (refreshed.status === "failed") {
      throw new ConflictException(
        refreshed.error || "포트폴리오를 만드는 데 실패했어요.",
      );
    }
    if (refreshed.status === "expired") {
      throw new GoneException(
        "다운로드 기한(24시간)이 지났어요. 다시 내보내기를 요청해 주세요.",
      );
    }
    if (!refreshed.fileBytes || !refreshed.fileSha256) {
      throw new ConflictException("내보내기 파일을 찾을 수 없어요.");
    }
    return {
      fileName: zipFileName(refreshed.kind, refreshed.createdAt),
      bytes: Buffer.from(refreshed.fileBytes),
      sha256: refreshed.fileSha256,
    };
  }

  private parseAssignmentIds(
    value: unknown,
  ): readonly string[] | null {
    if (value === undefined || value === null) return null;
    if (
      !Array.isArray(value) ||
      value.length === 0 ||
      value.length > EDUCATION_PORTFOLIO_EXPORT_MAX_ASSIGNMENTS ||
      value.some(
        (item) =>
          typeof item !== "string" || !item || item.length > 120,
      )
    ) {
      throw new BadRequestException("과제 선택이 올바르지 않아요.");
    }
    return [...new Set(value as string[])];
  }

  private parseWeekRange(body: Record<string, unknown>): {
    fromWeek: number | null;
    toWeek: number | null;
  } {
    const parseWeek = (value: unknown): number | null => {
      if (value === undefined || value === null) return null;
      if (
        typeof value !== "number" ||
        !Number.isInteger(value) ||
        value < 1 ||
        value > 24
      ) {
        throw new BadRequestException("주차는 1–24주 사이여야 해요.");
      }
      return value;
    };
    const fromWeek = parseWeek(body.fromWeek);
    const toWeek = parseWeek(body.toWeek);
    if (fromWeek !== null && toWeek !== null && fromWeek > toWeek) {
      throw new BadRequestException("시작 주차가 끝 주차보다 늦어요.");
    }
    return { fromWeek, toWeek };
  }

  private async selectAssignments(
    job: EducationPortfolioExportRecord,
    classRow: EducationClassRecord,
  ): Promise<EducationAssignmentRecord[]> {
    const rows = await this.store.listAssignmentsByClass(classRow.id);
    return rows.filter((row) => {
      if (job.assignmentIds && !job.assignmentIds.includes(row.id)) {
        return false;
      }
      if (job.fromWeek !== null && row.week < job.fromWeek) return false;
      if (job.toWeek !== null && row.week > job.toWeek) return false;
      return true;
    });
  }

  private async collectStudentEntries(
    classRow: EducationClassRecord,
    studentId: string,
    assignments: readonly EducationAssignmentRecord[],
  ): Promise<PortfolioAssignmentEntry[]> {
    const submissions = await Promise.all(
      assignments.map((assignment) => this.store.findSubmission(assignment.id, studentId)),
    );
    const grades = await this.store.getGradesBySubmissions(
      submissions.flatMap((submission) => (submission ? [submission.id] : [])),
    );
    const gradeBySubmission = new Map(grades.map((grade) => [grade.submissionId, grade]));
    return assignments.map((assignment, index) => {
      const submission = submissions[index] ?? null;
      return this.toPortfolioAssignmentEntry(
        assignment,
        submission,
        submission ? gradeBySubmission.get(submission.id) ?? null : null,
      );
    });
  }

  private toPortfolioAssignmentEntry(
    assignment: EducationAssignmentRecord,
    submission: EducationSubmissionRecord | null,
    grade: EducationGradeRecord | null,
  ): PortfolioAssignmentEntry {
    return {
      id: assignment.id,
      title: assignment.title,
      week: assignment.week,
      dueDate: assignment.dueDate,
      status: submission?.status ?? "assigned",
      statusLabel: educationSubmissionStatusLabel(
        submission?.status ?? "assigned",
      ),
      contentRef: submission?.contentRef ?? "",
      submittedAt: submission?.submittedAt
        ? toIso(submission.submittedAt)
        : null,
      grade: grade
        ? {
            scores: grade.scores,
            totalScore: grade.totalScore,
            grade: grade.grade,
            feedback: grade.feedback,
            gradedAt: toIso(grade.gradedAt),
          }
        : null,
    };
  }

  private renderStudentMarkdown(
    title: string,
    studentId: string,
    entries: readonly PortfolioAssignmentEntry[],
  ): string {
    const lines: string[] = [
      `# ${title}`,
      "",
      `학습자: ${studentId}`,
      "",
    ];
    if (entries.length === 0) {
      lines.push("포함된 과제가 없어요.");
      return lines.join("\n");
    }
    const graded = entries.filter((entry) => entry.grade);
    const average =
      graded.length > 0
        ? (
            graded.reduce((sum, entry) => sum + (entry.grade?.totalScore ?? 0), 0) /
            graded.length
          ).toFixed(1)
        : null;
    lines.push(
      `과제 ${entries.length}건 · 채점 ${graded.length}건${
        average === null ? "" : ` · 평균 ${average}점 / 25점`
      }`,
      "",
    );
    for (const entry of entries) {
      lines.push(`## ${entry.week}주차 · ${entry.title}`);
      lines.push("");
      lines.push(`- 상태: ${entry.statusLabel}`);
      if (entry.dueDate) lines.push(`- 마감일: ${entry.dueDate}`);
      if (entry.contentRef) lines.push(`- 제출물: ${entry.contentRef}`);
      if (entry.submittedAt) {
        lines.push(`- 제출 시각: ${entry.submittedAt.slice(0, 10)}`);
      }
      if (entry.grade) {
        lines.push(
          `- 채점: ${entry.grade.totalScore}점 / 25점 · 등급 ${entry.grade.grade}`,
        );
        for (const axis of EDUCATION_RUBRIC_AXES) {
          lines.push(
            `  - ${RUBRIC_AXIS_LABELS[axis]}: ${entry.grade.scores[axis] ?? 0}점`,
          );
        }
        if (entry.grade.feedback) {
          lines.push(`- 피드백: ${entry.grade.feedback}`);
        }
      }
      lines.push("");
    }
    return lines.join("\n");
  }

  private async buildPersonalEntries(
    job: EducationPortfolioExportRecord,
    classRow: EducationClassRecord,
    institutionName: string,
    assignments: readonly EducationAssignmentRecord[],
    expiresAt: Date,
  ): Promise<readonly { path: string; bytes: Buffer }[]> {
    const studentId = job.studentId ?? job.requestedBy;
    const entries = await this.collectStudentEntries(
      classRow,
      studentId,
      assignments,
    );
    const generatedAt = new Date().toISOString();
    const document = {
      version: 1,
      kind: "personal",
      classId: classRow.id,
      className: classRow.name,
      institutionName,
      studentId,
      generatedAt,
      expiresAt: toIso(expiresAt),
      assignments: entries,
    };
    return [
      {
        path: "portfolio.json",
        bytes: Buffer.from(JSON.stringify(document, null, 2), "utf8"),
      },
      {
        path: "portfolio.md",
        bytes: Buffer.from(
          this.renderStudentMarkdown(
            `${classRow.name} 포트폴리오`,
            studentId,
            entries,
          ),
          "utf8",
        ),
      },
    ];
  }

  private async buildClassEntries(
    job: EducationPortfolioExportRecord,
    classRow: EducationClassRecord,
    institutionName: string,
    assignments: readonly EducationAssignmentRecord[],
    expiresAt: Date,
  ): Promise<readonly { path: string; bytes: Buffer }[]> {
    const studentIds = await this.activeStudentIds(classRow.id);
    const generatedAt = new Date().toISOString();
    const summaries: PortfolioStudentSummary[] = [];
    const files: { path: string; bytes: Buffer }[] = [];
    for (const studentId of studentIds) {
      const entries = await this.collectStudentEntries(
        classRow,
        studentId,
        assignments,
      );
      const graded = entries.filter((entry) => entry.grade);
      summaries.push({
        studentId,
        submitted: entries.filter(
          (entry) =>
            entry.status === "submitted" ||
            entry.status === "critiqued" ||
            entry.status === "revised" ||
            entry.status === "passed",
        ).length,
        critiqued: entries.filter(
          (entry) =>
            entry.status === "critiqued" ||
            entry.status === "revised" ||
            entry.status === "passed",
        ).length,
        passed: entries.filter((entry) => entry.status === "passed").length,
        averageTotalScore:
          graded.length > 0
            ? Math.round(
                (graded.reduce(
                  (sum, entry) => sum + (entry.grade?.totalScore ?? 0),
                  0,
                ) /
                  graded.length) *
                  10,
              ) / 10
            : null,
      });
      const document = {
        version: 1,
        kind: "personal",
        classId: classRow.id,
        className: classRow.name,
        institutionName,
        studentId,
        generatedAt,
        expiresAt: toIso(expiresAt),
        assignments: entries,
      };
      files.push({
        path: `students/${studentId}/portfolio.json`,
        bytes: Buffer.from(JSON.stringify(document, null, 2), "utf8"),
      });
      files.push({
        path: `students/${studentId}/portfolio.md`,
        bytes: Buffer.from(
          this.renderStudentMarkdown(
            `${classRow.name} 포트폴리오`,
            studentId,
            entries,
          ),
          "utf8",
        ),
      });
    }
    const manifest = {
      version: 1,
      kind: "class",
      classId: classRow.id,
      className: classRow.name,
      institutionName,
      generatedAt,
      expiresAt: toIso(expiresAt),
      students: studentIds,
      studentSummaries: summaries,
    };
    const readmeLines = [
      `# ${classRow.name} 반 포트폴리오`,
      "",
      `기관: ${institutionName}`,
      `학습자 ${studentIds.length}명 · 과제 ${assignments.length}건`,
      `생성: ${generatedAt.slice(0, 10)} · 다운로드 기한: 24시간`,
      "",
      "## 학습자별 요약",
      "",
    ];
    for (const summary of summaries) {
      readmeLines.push(
        `- ${summary.studentId}: 제출 ${summary.submitted}건 · 채점 ${summary.critiqued}건 · 통과 ${summary.passed}건${
          summary.averageTotalScore === null
            ? ""
            : ` · 평균 ${summary.averageTotalScore}점 / 25점`
        }`,
      );
    }
    return [
      {
        path: "manifest.json",
        bytes: Buffer.from(JSON.stringify(manifest, null, 2), "utf8"),
      },
      { path: "README.md", bytes: Buffer.from(readmeLines.join("\n"), "utf8") },
      ...files,
    ];
  }

  private async requireVisibleExport(
    actorId: string,
    exportId: string,
  ): Promise<EducationPortfolioExportRecord> {
    const job = await this.store.getPortfolioExport(exportId);
    if (!job) throw new NotFoundException("내보내기를 찾을 수 없어요.");
    const classRow = await this.requireClass(job.classId);
    const { institution, member } = await this.requireClassAccess(
      actorId,
      classRow,
    );
    const isTeacher =
      institution.ownerId === actorId || member?.role === "instructor";
    if (isTeacher) return job;
    if (
      job.requestedBy === actorId ||
      (job.kind === "personal" && job.studentId === actorId)
    ) {
      return job;
    }
    throw new ForbiddenException("이 내보내기는 볼 수 없어요.");
  }

  /** ready인데 기한이 지났으면 expired로 바꾸고 바꾼 행을 돌려준다. */
  private async refreshExpired(
    row: EducationPortfolioExportRecord,
  ): Promise<EducationPortfolioExportRecord> {
    if (
      row.status === "ready" &&
      row.expiresAt &&
      row.expiresAt.getTime() <= Date.now()
    ) {
      const updated = await this.store.updatePortfolioExport(row.id, {
        status: "expired",
      });
      return updated ?? row;
    }
    return row;
  }
}
