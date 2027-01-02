/**
 * Studio project graph 저장소의 호환성 리포트 조회·생성·승인 연산.
 */
import { canonicalJson } from "@toonstudio/studio-project-model";
import {
  compatibilityReportSchema,
  createCompatibilityReport,
  type CompatibilityReport,
} from "@toonstudio/studio-format-gateway";

import { dbPool } from "../../../platform/database";
import type { CreateCompatibilityReport } from "../studio-project-graph.dto";
import {
  assertAccess, mapPostgresError, StudioBlobNotReadyError,
  StudioIdempotencyConflictError, StudioProjectForbiddenError, StudioProjectNotFoundError, toIso,
} from "../studio-project-graph.records";
import {
  assertGenericWorkSessionArtifact, loadProjectAccess,
} from "../studio-project-graph.access-queries";

export async function listCompatibilityReports(
  actorUserId: string,
  projectId: string,
): Promise<readonly CompatibilityReport[]> {
  const client = await dbPool.connect();
  try {
    const accessResult = await loadProjectAccess(client, actorUserId, projectId);
    if (!accessResult) throw new StudioProjectNotFoundError("project");
    assertAccess(accessResult.access, "view");
    const result = await client.query<{
      id: string;
      artifactId: string | null;
      sourceFormat: CompatibilityReport["source"]["sourceFormat"];
      sourceFileName: string;
      sourceHash: string;
      sourceSize: string | number;
      sourceMediaType: string;
      grade: CompatibilityReport["grade"];
      summary: CompatibilityReport["summary"];
      items: CompatibilityReport["items"];
      requiresApproval: boolean;
      approvedBy: string | null;
      approvedAt: Date | null;
      createdAt: Date;
    }>(
      `SELECT report.id,
              report."artifactId" AS "artifactId",
              report."sourceFormat" AS "sourceFormat",
              report."sourceFileName" AS "sourceFileName",
              report."sourceHash" AS "sourceHash",
              report."sourceSize" AS "sourceSize",
              blob."mediaType" AS "sourceMediaType",
              report.grade,
              report.summary,
              report.items,
              report."requiresApproval" AS "requiresApproval",
              report."approvedBy" AS "approvedBy",
              report."approvedAt" AS "approvedAt",
              report."createdAt" AS "createdAt"
       FROM studio_compatibility_report report
       JOIN studio_blob blob ON blob.hash = report."sourceHash"
       WHERE report."projectId" = $1
       ORDER BY report."createdAt" DESC, report.id`,
      [projectId],
    );
    return Object.freeze(result.rows.map((row) => compatibilityReportSchema.parse({
      id: row.id,
      ...(row.artifactId ? { artifactId: row.artifactId } : {}),
      source: {
        sourceFileName: row.sourceFileName,
        sourceFormat: row.sourceFormat,
        sourceHash: row.sourceHash,
        sourceSize: Number(row.sourceSize),
        sourceBlob: {
          id: `source-${row.sourceHash.slice(0, 32)}`,
          sha256: row.sourceHash,
          size: Number(row.sourceSize),
          mediaType: row.sourceMediaType,
          role: "source",
        },
        immutable: true,
        importedAt: toIso(row.createdAt),
      },
      grade: row.grade,
      summary: row.summary,
      items: row.items,
      requiresApproval: row.requiresApproval,
      ...(row.approvedBy && row.approvedAt
        ? { approvedBy: row.approvedBy, approvedAt: toIso(row.approvedAt) }
        : {}),
      createdAt: toIso(row.createdAt),
    })));
  } finally {
    client.release();
  }
}


export async function createCompatibilityReportRecord(
  actorUserId: string,
  projectId: string,
  input: CreateCompatibilityReport,
): Promise<CompatibilityReport> {
  if (input.artifactId) assertGenericWorkSessionArtifact(input.artifactId);
  const client = await dbPool.connect();
  try {
    await client.query("BEGIN");
    const accessResult = await loadProjectAccess(client, actorUserId, projectId, true);
    if (!accessResult) throw new StudioProjectNotFoundError("project");
    assertAccess(accessResult.access, "edit");

    if (input.artifactId) {
      const artifact = await client.query<{ id: string }>(
        `SELECT id FROM studio_artifact
         WHERE id = $1 AND "projectId" = $2`,
        [input.artifactId, projectId],
      );
      if (!artifact.rows[0]) throw new StudioProjectNotFoundError("artifact");
    }
    const blob = await client.query<{
      size: string | number;
      mediaType: string;
      malwareStatus: string;
      formatStatus: string;
    }>(
      `SELECT size, "mediaType", "malwareStatus", "formatStatus"
       FROM studio_blob WHERE hash = $1`,
      [input.source.hash],
    );
    const sourceBlob = blob.rows[0];
    if (
      !sourceBlob
      || Number(sourceBlob.size) !== input.source.size
      || sourceBlob.malwareStatus !== "clean"
      || !["valid", "unsupported"].includes(sourceBlob.formatStatus)
    ) {
      throw new StudioBlobNotReadyError([input.source.hash]);
    }
    const report = createCompatibilityReport({
      id: input.id,
      artifactId: input.artifactId,
      source: {
        sourceFileName: input.source.fileName,
        sourceFormat: input.source.format,
        sourceHash: input.source.hash,
        sourceSize: input.source.size,
        sourceBlob: {
          id: `source-${input.source.hash.slice(0, 32)}`,
          sha256: input.source.hash,
          size: input.source.size,
          mediaType: sourceBlob.mediaType,
          role: "source",
        },
        immutable: true,
        importedAt: input.createdAt,
      },
      items: input.items,
      createdAt: input.createdAt,
    } as never);

    const existing = await client.query<{
      projectId: string;
      artifactId: string | null;
      sourceHash: string;
      grade: string;
      summary: CompatibilityReport["summary"];
      items: CompatibilityReport["items"];
      requiresApproval: boolean;
      approvedBy: string | null;
      approvedAt: Date | null;
      createdAt: Date;
    }>(
      `SELECT "projectId", "artifactId", "sourceHash", grade, summary, items,
              "requiresApproval", "approvedBy", "approvedAt", "createdAt"
       FROM studio_compatibility_report WHERE id = $1`,
      [input.id],
    );
    if (existing.rows[0]) {
      const row = existing.rows[0];
      if (
        row.projectId !== projectId
        || row.artifactId !== (input.artifactId ?? null)
        || row.sourceHash !== input.source.hash
        || canonicalJson(row.items) !== canonicalJson(input.items)
      ) {
        throw new StudioIdempotencyConflictError();
      }
      await client.query("COMMIT");
      return {
        ...report,
        grade: row.grade as CompatibilityReport["grade"],
        summary: row.summary,
        items: row.items,
        requiresApproval: row.requiresApproval,
        approvedBy: row.approvedBy ?? undefined,
        approvedAt: row.approvedAt ? toIso(row.approvedAt) : undefined,
        createdAt: toIso(row.createdAt),
      } as CompatibilityReport;
    }
    await client.query(
      `INSERT INTO studio_compatibility_report (
         id, "projectId", "artifactId", "sourceFormat", "sourceFileName",
         "sourceHash", "sourceSize", grade, summary, items,
         "requiresApproval", "createdAt"
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, $10::jsonb, $11, $12)`,
      [
        report.id,
        projectId,
        report.artifactId ?? null,
        report.source.sourceFormat,
        report.source.sourceFileName,
        report.source.sourceHash,
        report.source.sourceSize,
        report.grade,
        JSON.stringify(report.summary),
        JSON.stringify(report.items),
        report.requiresApproval,
        report.createdAt,
      ],
    );
    await client.query("COMMIT");
    return report;
  } catch (error) {
    await client.query("ROLLBACK");
    if (
      error instanceof StudioProjectNotFoundError
      || error instanceof StudioProjectForbiddenError
      || error instanceof StudioBlobNotReadyError
      || error instanceof StudioIdempotencyConflictError
    ) {
      throw error;
    }
    mapPostgresError(error);
  } finally {
    client.release();
  }
}


export async function approveCompatibilityReport(
  actorUserId: string,
  reportId: string,
): Promise<{
  readonly id: string;
  readonly approvedBy: string | null;
  readonly approvedAt: string | null;
}> {
  const client = await dbPool.connect();
  try {
    await client.query("BEGIN");
    const report = await client.query<{
      id: string;
      projectId: string;
      requiresApproval: boolean;
      approvedBy: string | null;
      approvedAt: Date | null;
    }>(
      `SELECT id, "projectId", "requiresApproval", "approvedBy", "approvedAt"
       FROM studio_compatibility_report
       WHERE id = $1
       FOR UPDATE`,
      [reportId],
    );
    const current = report.rows[0];
    if (!current) throw new StudioProjectNotFoundError("report");
    const accessResult = await loadProjectAccess(
      client,
      actorUserId,
      current.projectId,
    );
    if (!accessResult) throw new StudioProjectNotFoundError("project");
    assertAccess(accessResult.access, "edit");
    if (!current.requiresApproval || current.approvedBy !== null) {
      await client.query("COMMIT");
      return {
        id: current.id,
        approvedBy: current.approvedBy,
        approvedAt: current.approvedAt ? toIso(current.approvedAt) : null,
      };
    }
    const updated = await client.query<{
      approvedBy: string;
      approvedAt: Date;
    }>(
      `UPDATE studio_compatibility_report
       SET "approvedBy" = $2, "approvedAt" = now()
       WHERE id = $1
       RETURNING "approvedBy", "approvedAt"`,
      [reportId, actorUserId],
    );
    await client.query("COMMIT");
    return {
      id: reportId,
      approvedBy: updated.rows[0]!.approvedBy,
      approvedAt: toIso(updated.rows[0]!.approvedAt),
    };
  } catch (error) {
    await client.query("ROLLBACK");
    if (
      error instanceof StudioProjectNotFoundError
      || error instanceof StudioProjectForbiddenError
    ) {
      throw error;
    }
    mapPostgresError(error);
  } finally {
    client.release();
  }
}
