/**
 * education-integrations.store.ts — 교육 Canvas 연동·루브릭 매핑·포트폴리오 내보내기 저장소.
 *
 * education.store.ts가 800줄 상한을 넘지 않도록 외부 연동·산출물 내보내기
 * Drizzle/Postgres 구현과 레코드 타입을 분리해 관리한다.
 */
import { and, asc, desc, eq } from "drizzle-orm";

import { db } from "../../platform/database";
import {
  educationCanvasConnections,
  educationCanvasFeedbackDeliveries,
  educationPortfolioExports,
} from "../../platform/database/schema/education.schema";
import { educationCanvasRubricMappings } from "../../platform/database/schema/education-canvas-rubric.schema";
import type {
  EducationCanvasConnectionStatus,
  EducationCanvasFeedbackDeliveryStatus,
  EducationPortfolioExportKind,
  EducationPortfolioExportStatus,
  EducationRubricAxis,
} from "./education.policy";

export type Stamped<T> = Omit<T, "createdAt" | "updatedAt"> & { id: string };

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

export interface EducationIntegrationStore {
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

export const dbEducationIntegrationStore: EducationIntegrationStore = {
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
    // 목록에서는 파일 본문(bytea)을 끌어오지 않는다. 본문은 단건 조회만 읽는다.
    const rows = await db
      .select({
        id: educationPortfolioExports.id,
        classId: educationPortfolioExports.classId,
        studentId: educationPortfolioExports.studentId,
        requestedBy: educationPortfolioExports.requestedBy,
        kind: educationPortfolioExports.kind,
        assignmentIds: educationPortfolioExports.assignmentIds,
        fromWeek: educationPortfolioExports.fromWeek,
        toWeek: educationPortfolioExports.toWeek,
        status: educationPortfolioExports.status,
        fileSha256: educationPortfolioExports.fileSha256,
        fileSizeBytes: educationPortfolioExports.fileSizeBytes,
        error: educationPortfolioExports.error,
        expiresAt: educationPortfolioExports.expiresAt,
        createdAt: educationPortfolioExports.createdAt,
        updatedAt: educationPortfolioExports.updatedAt,
      })
      .from(educationPortfolioExports)
      .where(eq(educationPortfolioExports.classId, classId))
      .orderBy(desc(educationPortfolioExports.createdAt))
      .limit(100);
    return rows.map((row) => ({ ...row, fileBytes: null }));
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
