/**
 * education-canvas.service.ts — 교육 Canvas 피드백 연동 서비스.
 *
 * 기관 소유자가 Canvas 연결(Canvas 도메인 + API 토큰)을 등록하면,
 * 강사가 채점한 피드백(5축 루브릭 점수·등급·코멘트)을 Canvas 과제
 * 제출에 코멘트로 보낸다. Canvas 과정·과제·사용자 식별자는 전송
 * 요청에 담는다. LTI 런치에서 온 과제·제출은 Canvas 식별자를 갖고
 * 있을 때만 전송하고, 없으면 거부한다(식별자가 없는 제출은 Canvas와
 * 연결된 제출이 아니다). 같은 채점 내용의 전송 성공 기록이 있으면
 * 중복 전송을 거부한다. API 토큰은 평문이 아니라 AES-256-GCM 봉투로
 * 저장한다.
 */
import { createHash } from "node:crypto";
import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
  ServiceUnavailableException,
} from "@nestjs/common";

import {
  EducationCanvasError,
  formatCanvasFeedbackComment,
  isCanvasBaseUrl,
  isCanvasId,
  sendCanvasSubmissionComment,
} from "./education-canvas.client";
import {
  decryptEducationCanvasToken,
  encryptEducationCanvasToken,
  resolveEducationCanvasEncryptionKey,
} from "./education-canvas-crypto";
import {
  EDUCATION_RUBRIC_AXES,
  type EducationRubricScoreMap,
} from "./education.policy";
import {
  EDUCATION_ADMIN_ACCESS,
  EDUCATION_STORE,
  EducationServiceBase,
  isRecord,
  requireUserId,
} from "./education.service.base";
import {
  createEducationId,
  type EducationAdminAccess,
  type EducationCanvasFeedbackDeliveryRecord,
  type EducationGradeRecord,
  type EducationStore,
} from "./education.store";

/** Canvas fetch 주입 seam. 테스트는 이 토큰으로 가짜 fetch를 넣는다. */
export const EDUCATION_CANVAS_FETCH = Symbol("EDUCATION_CANVAS_FETCH");

export interface EducationCanvasConnectionView {
  readonly institutionId: string;
  readonly canvasBaseUrl: string;
  readonly status: string;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface EducationCanvasFeedbackDeliveryView {
  readonly id: string;
  readonly gradeId: string;
  readonly submissionId: string;
  readonly canvasCourseId: string;
  readonly canvasAssignmentId: string;
  readonly canvasUserId: string;
  readonly status: string;
  readonly canvasCommentId: string | null;
  readonly errorMessage: string;
  readonly attemptedAt: string;
  readonly sentAt: string | null;
  readonly createdAt: string;
}

/**
 * 채점 내용 해시. 같은 채점(점수·합계·등급·코멘트)은 같은 해시가 나와
 * 중복 전송을 가린다. 축 순서는 고정한다.
 */
export function hashCanvasFeedbackContent(input: {
  readonly scores: EducationRubricScoreMap;
  readonly totalScore: number;
  readonly grade: string;
  readonly feedback: string;
}): string {
  const canonical = {
    axes: EDUCATION_RUBRIC_AXES.map((axis) => [axis, input.scores[axis]]),
    totalScore: input.totalScore,
    grade: input.grade,
    feedback: input.feedback,
  };
  return createHash("sha256")
    .update(JSON.stringify(canonical), "utf8")
    .digest("hex");
}

function toIso(value: Date): string {
  return value.toISOString();
}

function toNullableIso(value: Date | null): string | null {
  return value ? value.toISOString() : null;
}

@Injectable()
export class EducationCanvasService extends EducationServiceBase {
  private readonly fetchImpl: typeof fetch;

  constructor(
    @Inject(EDUCATION_STORE) @Optional() store?: EducationStore,
    @Inject(EDUCATION_ADMIN_ACCESS) @Optional()
    adminAccess?: EducationAdminAccess,
    @Inject(EDUCATION_CANVAS_FETCH) @Optional()
    fetchImpl?: typeof fetch,
  ) {
    super(store, adminAccess);
    this.fetchImpl = fetchImpl ?? fetch;
  }

  async connectCanvas(
    userId: string | undefined,
    institutionId: string,
    body: unknown,
  ): Promise<{ connection: EducationCanvasConnectionView }> {
    const actorId = requireUserId(userId);
    const institution = await this.requireInstitution(institutionId);
    this.requireInstitutionOwner(actorId, institution);
    if (!isRecord(body)) {
      throw new BadRequestException("Canvas 연결 정보가 올바르지 않아요.");
    }
    const canvasBaseUrl = body.canvasBaseUrl;
    if (!isCanvasBaseUrl(canvasBaseUrl)) {
      throw new BadRequestException(
        "Canvas 주소는 https 호스트만 입력할 수 있어요. (예: https://school.instructure.com)",
      );
    }
    const apiToken = body.apiToken;
    if (
      typeof apiToken !== "string" ||
      !apiToken ||
      apiToken.length > 1024
    ) {
      throw new BadRequestException("Canvas API 토큰을 입력해 주세요.");
    }
    const key = this.requireEncryptionKey();
    const apiTokenEncrypted = encryptEducationCanvasToken(apiToken, key);
    const existing =
      await this.store.getCanvasConnectionByInstitution(institution.id);
    if (existing) {
      const updated = await this.store.updateCanvasConnection(existing.id, {
        canvasBaseUrl,
        apiTokenEncrypted,
        status: "active",
      });
      if (!updated) {
        throw new ConflictException("Canvas 연결 저장에 실패했어요.");
      }
      return { connection: this.toConnectionView(updated) };
    }
    const created = await this.store.createCanvasConnection({
      id: createEducationId(),
      institutionId: institution.id,
      canvasBaseUrl,
      apiTokenEncrypted,
      status: "active",
      createdBy: actorId,
    });
    return { connection: this.toConnectionView(created) };
  }

  async getCanvasConnection(
    userId: string | undefined,
    institutionId: string,
  ): Promise<{ connection: EducationCanvasConnectionView | null }> {
    const actorId = requireUserId(userId);
    const institution = await this.requireInstitution(institutionId);
    await this.requireCanvasConnectionAccess(actorId, institution);
    const row =
      await this.store.getCanvasConnectionByInstitution(institution.id);
    return { connection: row ? this.toConnectionView(row) : null };
  }

  async disableCanvasConnection(
    userId: string | undefined,
    institutionId: string,
  ): Promise<{ connection: EducationCanvasConnectionView }> {
    const actorId = requireUserId(userId);
    const institution = await this.requireInstitution(institutionId);
    this.requireInstitutionOwner(actorId, institution);
    const existing =
      await this.store.getCanvasConnectionByInstitution(institution.id);
    if (!existing) {
      throw new NotFoundException("등록된 Canvas 연결이 없어요.");
    }
    const updated = await this.store.updateCanvasConnection(existing.id, {
      status: "disabled",
    });
    if (!updated) {
      throw new ConflictException("Canvas 연결 해제에 실패했어요.");
    }
    return { connection: this.toConnectionView(updated) };
  }

  async sendCanvasFeedback(
    userId: string | undefined,
    submissionId: string,
    body: unknown,
  ): Promise<{ delivery: EducationCanvasFeedbackDeliveryView }> {
    const actorId = requireUserId(userId);
    const submission = await this.store.getSubmission(submissionId);
    if (!submission) {
      throw new NotFoundException("제출을 찾을 수 없어요.");
    }
    const assignment = await this.store.getAssignment(submission.assignmentId);
    if (!assignment) {
      throw new NotFoundException("과제를 찾을 수 없어요.");
    }
    const classRow = await this.requireClass(assignment.classId);
    await this.requireClassInstructor(actorId, classRow);
    const grade = await this.store.getGradeBySubmission(submission.id);
    if (!grade) {
      throw new ConflictException("채점 기록이 없는 제출이에요.");
    }
    if (!isRecord(body)) {
      throw new BadRequestException("Canvas 전송 정보가 올바르지 않아요.");
    }
    const canvasCourseId = body.canvasCourseId;
    const canvasAssignmentId = body.canvasAssignmentId;
    const canvasUserId = body.canvasUserId;
    if (
      !isCanvasId(canvasCourseId) ||
      !isCanvasId(canvasAssignmentId) ||
      !isCanvasId(canvasUserId)
    ) {
      throw new BadRequestException(
        "Canvas 과정·과제·사용자 식별자가 없어요. LTI로 들어온 제출이 아니거나 식별자가 연결되지 않았어요.",
      );
    }
    const institution = await this.requireInstitution(classRow.institutionId);
    const connection =
      await this.store.getCanvasConnectionByInstitution(institution.id);
    if (!connection || connection.status !== "active") {
      throw new ConflictException(
        "Canvas 연동이 설정되지 않았어요. 기관 관리자가 Canvas 연결을 먼저 등록해 주세요.",
      );
    }
    const feedbackHash = hashCanvasFeedbackContent({
      scores: grade.scores,
      totalScore: grade.totalScore,
      grade: grade.grade,
      feedback: grade.feedback,
    });
    const duplicate = await this.store.findSentCanvasDelivery(
      grade.id,
      feedbackHash,
    );
    if (duplicate) {
      throw new ConflictException("이미 Canvas에 전송한 피드백이에요.");
    }
    const apiToken = decryptEducationCanvasToken(
      connection.apiTokenEncrypted,
      this.requireEncryptionKey(),
    );
    const textComment = formatCanvasFeedbackComment({
      scores: grade.scores,
      totalScore: grade.totalScore,
      grade: grade.grade,
      feedback: grade.feedback,
    });
    const attemptedAt = new Date();
    try {
      const result = await sendCanvasSubmissionComment(
        {
          baseUrl: connection.canvasBaseUrl,
          apiToken,
          courseId: canvasCourseId,
          assignmentId: canvasAssignmentId,
          userId: canvasUserId,
          textComment,
        },
        this.fetchImpl,
      );
      const delivered = await this.recordDelivery({
        grade,
        submissionId: submission.id,
        canvasCourseId,
        canvasAssignmentId,
        canvasUserId,
        feedbackHash,
        status: "sent",
        canvasCommentId: result.commentId,
        errorMessage: "",
        attemptedAt,
        sentAt: new Date(),
      });
      return { delivery: this.toDeliveryView(delivered) };
    } catch (error) {
      const message =
        error instanceof EducationCanvasError
          ? error.message
          : "Canvas 전송에 실패했어요.";
      await this.recordDelivery({
        grade,
        submissionId: submission.id,
        canvasCourseId,
        canvasAssignmentId,
        canvasUserId,
        feedbackHash,
        status: "failed",
        canvasCommentId: null,
        errorMessage: message.slice(0, 500),
        attemptedAt,
        sentAt: null,
      });
      if (error instanceof EducationCanvasError) {
        if (error.code === "canvas_unreachable") {
          throw new ServiceUnavailableException(error.message);
        }
        throw new BadRequestException(error.message);
      }
      throw error;
    }
  }

  async listCanvasDeliveries(
    userId: string | undefined,
    submissionId: string,
  ): Promise<{ items: readonly EducationCanvasFeedbackDeliveryView[] }> {
    const actorId = requireUserId(userId);
    const submission = await this.store.getSubmission(submissionId);
    if (!submission) {
      throw new NotFoundException("제출을 찾을 수 없어요.");
    }
    const assignment = await this.store.getAssignment(submission.assignmentId);
    if (!assignment) {
      throw new NotFoundException("과제를 찾을 수 없어요.");
    }
    const classRow = await this.requireClass(assignment.classId);
    await this.requireClassInstructor(actorId, classRow);
    const rows =
      await this.store.listCanvasDeliveriesBySubmission(submission.id);
    return { items: rows.map((row) => this.toDeliveryView(row)) };
  }

  private requireEncryptionKey(): Buffer {
    const key = resolveEducationCanvasEncryptionKey();
    if (!key) {
      throw new ServiceUnavailableException(
        "Canvas 암호화 키(EDUCATION_CANVAS_ENCRYPTION_KEY)가 설정되지 않았어요.",
      );
    }
    return key;
  }

  /**
   * 기관 소유자 또는 해당 기관 반의 강사만 Canvas 연결 상태를 볼 수 있다.
   * 학생은 볼 수 없다.
   */
  private async requireCanvasConnectionAccess(
    actorId: string,
    institution: { id: string; ownerId: string },
  ): Promise<void> {
    if (institution.ownerId === actorId) return;
    const classes = await this.store.listClassesByInstitution(institution.id);
    for (const classRow of classes) {
      const member = await this.store.findClassMember(classRow.id, actorId);
      if (member && member.status === "active" && member.role === "instructor") {
        return;
      }
    }
    throw new NotFoundException("Canvas 연결을 찾을 수 없어요.");
  }

  private async recordDelivery(input: {
    grade: EducationGradeRecord;
    submissionId: string;
    canvasCourseId: string;
    canvasAssignmentId: string;
    canvasUserId: string;
    feedbackHash: string;
    status: "sent" | "failed";
    canvasCommentId: string | null;
    errorMessage: string;
    attemptedAt: Date;
    sentAt: Date | null;
  }): Promise<EducationCanvasFeedbackDeliveryRecord> {
    try {
      return await this.store.createCanvasDelivery({
        id: createEducationId(),
        gradeId: input.grade.id,
        submissionId: input.submissionId,
        canvasCourseId: input.canvasCourseId,
        canvasAssignmentId: input.canvasAssignmentId,
        canvasUserId: input.canvasUserId,
        feedbackHash: input.feedbackHash,
        status: input.status,
        canvasCommentId: input.canvasCommentId,
        errorMessage: input.errorMessage,
        attemptedAt: input.attemptedAt,
        sentAt: input.sentAt,
      });
    } catch (error) {
      if (
        error instanceof Error &&
        error.message.includes("uq_education_canvas_delivery_sent_content")
      ) {
        throw new ConflictException("이미 Canvas에 전송한 피드백이에요.");
      }
      throw error;
    }
  }

  private toConnectionView(row: {
    institutionId: string;
    canvasBaseUrl: string;
    status: string;
    createdAt: Date;
    updatedAt: Date;
  }): EducationCanvasConnectionView {
    return {
      institutionId: row.institutionId,
      canvasBaseUrl: row.canvasBaseUrl,
      status: row.status,
      createdAt: toIso(row.createdAt),
      updatedAt: toIso(row.updatedAt),
    };
  }

  private toDeliveryView(
    row: EducationCanvasFeedbackDeliveryRecord,
  ): EducationCanvasFeedbackDeliveryView {
    return {
      id: row.id,
      gradeId: row.gradeId,
      submissionId: row.submissionId,
      canvasCourseId: row.canvasCourseId,
      canvasAssignmentId: row.canvasAssignmentId,
      canvasUserId: row.canvasUserId,
      status: row.status,
      canvasCommentId: row.canvasCommentId,
      errorMessage: row.errorMessage,
      attemptedAt: toIso(row.attemptedAt),
      sentAt: toNullableIso(row.sentAt),
      createdAt: toIso(row.createdAt),
    };
  }
}
