/**
 * Studio project graph 저장소의 프로젝트·아티팩트 생성/조회, 리비전·충돌 조회, 블롭 등록 연산.
 */
import { STUDIO_WORK_SESSION_ARTIFACT_PREFIX } from "@toonstudio/studio-project-model/work-session";

import { dbPool } from "../../../platform/database";
import { authorizeStudioReviewCaptureBootstrap } from "../studio-review-capture-purpose";
import type { StudioReviewPreviewCapture } from "../studio-review-preview-producer.contract";
import type {
  CreateStudioArtifact,
  CreateStudioProjectGraph,
  RegisterStudioBlob,
} from "../studio-project-graph.dto";
import {
  assertAccess, mapPostgresError, projectAccess, resolveStudioDisplayName, StudioBlobNotReadyError,
  StudioIdempotencyConflictError, studioIdempotencyKeyHash, StudioProjectForbiddenError,
  StudioProjectIdentityConflictError, StudioProjectNotFoundError, StudioRepositoryInvariantError,
  studioRequestHash, toIso, type StudioProjectRecord, type StudioRevisionConflictChange,
  type StudioRevisionConflictDetail, type StudioRevisionRecord,
} from "../studio-project-graph.records";
import {
  assertGenericWorkSessionArtifact, assertGenericWorldArtifact, loadArtifactAccess,
  loadProjectAccess, loadRevisionConflictEntry, verifyBlobRefsReady,
} from "../studio-project-graph.access-queries";

export interface StudioProjectCreateResponse {
  readonly projectId: string;
  readonly artifactId: string;
  readonly revisionId: string;
  readonly replayed: boolean;
}

export class StudioBlobMetadataConflictError extends Error {
  constructor(readonly hash: string) {
    super("studio_blob_metadata_conflict");
    this.name = "StudioBlobMetadataConflictError";
  }
}

export async function createProject(
  actorUserId: string,
  input: CreateStudioProjectGraph,
  idempotencyKey: string, capture?: StudioReviewPreviewCapture,
): Promise<StudioProjectCreateResponse> {
  assertGenericWorldArtifact(input.artifact.id); assertGenericWorkSessionArtifact(input.artifact.id);
  const client = await dbPool.connect();
  const keyHash = studioIdempotencyKeyHash(idempotencyKey);
  const requestHash = studioRequestHash(input);
  try {
    await client.query("BEGIN");
    if (capture) await authorizeStudioReviewCaptureBootstrap(client, actorUserId, capture, input.projectId, input);
    const receipt = await client.query<{
      requestHash: string;
      response: StudioProjectCreateResponse;
    }>(
      `SELECT "requestHash", response
       FROM studio_mutation_receipt
       WHERE "artifactId" = $1 AND "actorUserId" = $2 AND "idempotencyKeyHash" = $3`,
      [input.artifact.id, actorUserId, keyHash],
    );
    if (receipt.rows[0]) {
      if (receipt.rows[0].requestHash !== requestHash) {
        throw new StudioIdempotencyConflictError();
      }
      await client.query("COMMIT");
      return { ...receipt.rows[0].response, replayed: true };
    }

    const workResult = await client.query<{
      projectId: string;
      workId: string;
      ownerUserId: string;
      membershipRole: string | null;
      membershipStatus: string | null;
    }>(
      `SELECT
         $2::text AS "projectId",
         work.id AS "workId",
         work."userId" AS "ownerUserId",
         membership.role AS "membershipRole",
         membership.status AS "membershipStatus"
       FROM creator_work work
       LEFT JOIN creator_work_collaborator membership
         ON membership."workId" = work.id AND membership."userId" = $3
       WHERE work.id = $1
       FOR UPDATE OF work`,
      [input.workId, input.projectId, actorUserId],
    );
    const work = workResult.rows[0];
    if (!work) throw new StudioProjectNotFoundError("work");
    if (!capture) assertAccess(projectAccess(actorUserId, work), "manage");
    await verifyBlobRefsReady(client, input.initialRevision.blobRefs, input.workId);
    await client.query(
      `INSERT INTO studio_project_graph (
         id, "workId", "schemaVersion", "authorityVersion", "ownerUserId"
       ) VALUES ($1, $2, 3, 'project-graph-v3', $3)`,
      [input.projectId, input.workId, work.ownerUserId],
    );
    await client.query(
      `INSERT INTO studio_artifact (
         id, "projectId", kind, title, scope, "headRevisionId", "ownerWorkspaceId",
         "createdAt", "updatedAt"
       ) VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7, $8, $8)`,
      [
        input.artifact.id,
        input.projectId,
        input.artifact.kind,
        input.artifact.title,
        JSON.stringify(input.artifact.scope),
        input.initialRevision.id,
        input.workspaceId,
        input.initialRevision.createdAt,
      ],
    );
    await client.query(
      `INSERT INTO studio_revision (
         id, "artifactId", kind, "rootGraphHash", "createdBy", "deviceId",
         "createdAt", message
       ) VALUES ($1, $2, 'checkpoint', $3, $4, $5, $6, $7)`,
      [
        input.initialRevision.id,
        input.artifact.id,
        input.initialRevision.rootGraphHash,
        actorUserId,
        input.initialRevision.deviceId,
        input.initialRevision.createdAt,
        input.initialRevision.message ?? null,
      ],
    );
    for (const blob of input.initialRevision.blobRefs) {
      await client.query(
        `INSERT INTO studio_revision_blob ("revisionId", "blobHash", role, ordinal)
         VALUES ($1, $2, $3, $4)`,
        [input.initialRevision.id, blob.sha256, blob.role, blob.ordinal],
      );
    }

    const response: StudioProjectCreateResponse = {
      projectId: input.projectId,
      artifactId: input.artifact.id,
      revisionId: input.initialRevision.id,
      replayed: false,
    };
    await client.query(
      `INSERT INTO studio_mutation_receipt (
         "artifactId", "actorUserId", "idempotencyKeyHash", "requestHash",
         "resultRevisionId", response
       ) VALUES ($1, $2, $3, $4, $5, $6::jsonb)`,
      [
        input.artifact.id,
        actorUserId,
        keyHash,
        requestHash,
        input.initialRevision.id,
        JSON.stringify(response),
      ],
    );
    await client.query("COMMIT");
    return response;
  } catch (error) {
    await client.query("ROLLBACK");
    if (
      error instanceof StudioProjectNotFoundError
      || error instanceof StudioProjectForbiddenError
      || error instanceof StudioIdempotencyConflictError
      || error instanceof StudioBlobNotReadyError
    ) {
      throw error;
    }
    mapPostgresError(error);
  } finally {
    client.release();
  }
}


export async function createArtifact(
  actorUserId: string,
  projectId: string,
  input: CreateStudioArtifact,
  idempotencyKey: string, capture?: StudioReviewPreviewCapture,
): Promise<StudioProjectCreateResponse> {
  assertGenericWorldArtifact(input.artifact.id); assertGenericWorkSessionArtifact(input.artifact.id);
  const client = await dbPool.connect();
  const keyHash = studioIdempotencyKeyHash(idempotencyKey), requestHash = studioRequestHash({ projectId, input });
  try {
    await client.query("BEGIN");
    if (capture) await authorizeStudioReviewCaptureBootstrap(client, actorUserId, capture, projectId, input);
    const accessResult = await loadProjectAccess(
      client,
      actorUserId,
      projectId,
      true,
    );
    if (!accessResult) throw new StudioProjectNotFoundError("project");
    if (capture ? accessResult.row.workId !== capture.workId : !accessResult.access.edit) throw new StudioProjectForbiddenError("edit");
    if (input.artifact.scope.projectId !== projectId) {
      throw new StudioRepositoryInvariantError(
        "scope_project_mismatch",
        "artifact scope does not belong to the target project",
      );
    }

    const receipt = await client.query<{
      requestHash: string;
      response: StudioProjectCreateResponse;
    }>(
      `SELECT "requestHash", response
       FROM studio_mutation_receipt
       WHERE "artifactId" = $1
         AND "actorUserId" = $2
         AND "idempotencyKeyHash" = $3`,
      [input.artifact.id, actorUserId, keyHash],
    );
    if (receipt.rows[0]) {
      if (receipt.rows[0].requestHash !== requestHash) {
        throw new StudioIdempotencyConflictError();
      }
      await client.query("COMMIT");
      return { ...receipt.rows[0].response, replayed: true };
    }

    await verifyBlobRefsReady(client, input.initialRevision.blobRefs, accessResult.row.workId);
    await client.query(
      `INSERT INTO studio_artifact (
         id, "projectId", kind, title, scope, "headRevisionId",
         "ownerWorkspaceId", "createdAt", "updatedAt"
       ) VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7, $8, $8)`,
      [
        input.artifact.id,
        projectId,
        input.artifact.kind,
        input.artifact.title,
        JSON.stringify(input.artifact.scope),
        input.initialRevision.id,
        input.workspaceId,
        input.initialRevision.createdAt,
      ],
    );
    await client.query(
      `INSERT INTO studio_revision (
         id, "artifactId", kind, "rootGraphHash", "createdBy",
         "deviceId", "createdAt", message
       ) VALUES ($1, $2, 'checkpoint', $3, $4, $5, $6, $7)`,
      [
        input.initialRevision.id,
        input.artifact.id,
        input.initialRevision.rootGraphHash,
        actorUserId,
        input.initialRevision.deviceId,
        input.initialRevision.createdAt,
        input.initialRevision.message ?? null,
      ],
    );
    for (const blob of input.initialRevision.blobRefs) {
      await client.query(
        `INSERT INTO studio_revision_blob (
           "revisionId", "blobHash", role, ordinal
         ) VALUES ($1, $2, $3, $4)`,
        [input.initialRevision.id, blob.sha256, blob.role, blob.ordinal],
      );
    }

    const response: StudioProjectCreateResponse = {
      projectId,
      artifactId: input.artifact.id,
      revisionId: input.initialRevision.id,
      replayed: false,
    };
    await client.query(
      `INSERT INTO studio_mutation_receipt (
         "artifactId", "actorUserId", "idempotencyKeyHash",
         "requestHash", "resultRevisionId", response
       ) VALUES ($1, $2, $3, $4, $5, $6::jsonb)`,
      [
        input.artifact.id,
        actorUserId,
        keyHash,
        requestHash,
        input.initialRevision.id,
        JSON.stringify(response),
      ],
    );
    await client.query("COMMIT");
    return response;
  } catch (error) {
    await client.query("ROLLBACK");
    if (
      error instanceof StudioProjectNotFoundError
      || error instanceof StudioProjectForbiddenError
      || error instanceof StudioProjectIdentityConflictError
      || error instanceof StudioIdempotencyConflictError
      || error instanceof StudioBlobNotReadyError
      || error instanceof StudioRepositoryInvariantError
    ) {
      throw error;
    }
    mapPostgresError(error);
  } finally {
    client.release();
  }
}


export async function getProject(
  actorUserId: string,
  projectId: string,
): Promise<StudioProjectRecord> {
  const client = await dbPool.connect();
  try {
    const accessResult = await loadProjectAccess(client, actorUserId, projectId);
    if (!accessResult) throw new StudioProjectNotFoundError("project");
    assertAccess(accessResult.access, "view");
    const projectResult = await client.query<{
      id: string;
      workId: string;
      schemaVersion: number;
      authorityVersion: "legacy-v2" | "project-graph-v3";
      ownerUserId: string;
      createdAt: Date;
      updatedAt: Date;
    }>(
      `SELECT id, "workId", "schemaVersion", "authorityVersion", "ownerUserId",
              "createdAt", "updatedAt"
       FROM studio_project_graph WHERE id = $1`,
      [projectId],
    );
    const project = projectResult.rows[0];
    if (!project) throw new StudioProjectNotFoundError("project");
    const artifactResult = await client.query<{
      id: string;
      projectId: string;
      kind: string;
      title: string;
      scope: Record<string, unknown>;
      headRevisionId: string;
      approvedRevisionId: string | null;
      ownerWorkspaceId: string;
      createdAt: Date;
      updatedAt: Date;
    }>(
      `SELECT id, "projectId", kind, title, scope, "headRevisionId",
              "approvedRevisionId", "ownerWorkspaceId", "createdAt", "updatedAt"
       FROM studio_artifact
       WHERE "projectId" = $1
       ORDER BY "updatedAt" DESC, id`,
      [projectId],
    );
    return {
      ...project,
      schemaVersion: 3,
      createdAt: toIso(project.createdAt),
      updatedAt: toIso(project.updatedAt),
      access: accessResult.access,
      artifacts: artifactResult.rows.filter((artifact) => !artifact.id.startsWith(STUDIO_WORK_SESSION_ARTIFACT_PREFIX)).map((artifact) => ({
        ...artifact,
        createdAt: toIso(artifact.createdAt),
        updatedAt: toIso(artifact.updatedAt),
      })),
    };
  } finally {
    client.release();
  }
}


export async function getProjectByWork(
  actorUserId: string,
  workId: string,
): Promise<StudioProjectRecord> {
  const result = await dbPool.query<{ id: string }>(
    `SELECT id FROM studio_project_graph WHERE "workId" = $1`,
    [workId],
  );
  const project = result.rows[0];
  if (!project) throw new StudioProjectNotFoundError("project");
  return getProject(actorUserId, project.id);
}


export async function listRevisions(
  actorUserId: string,
  artifactId: string,
): Promise<readonly StudioRevisionRecord[]> {
  const client = await dbPool.connect();
  try {
    const accessResult = await loadArtifactAccess(client, actorUserId, artifactId);
    if (!accessResult) throw new StudioProjectNotFoundError("artifact");
    assertAccess(accessResult.access, "view");
    const result = await client.query<{
      id: string;
      artifactId: string;
      kind: string;
      parentIds: string[];
      rootGraphHash: string;
      operationFirst: string | number | null;
      operationLast: string | number | null;
      createdBy: string | null;
      deviceId: string;
      createdAt: Date;
      message: string | null;
      compatibilityReportId: string | null;
      provenanceManifestId: string | null;
      blobRefs: { sha256: string; role: string; ordinal: number }[];
    }>(
      `SELECT
         revision.id,
         revision."artifactId" AS "artifactId",
         revision.kind,
         COALESCE((
           SELECT jsonb_agg(parent."parentRevisionId" ORDER BY parent.ordinal)
           FROM studio_revision_parent parent
           WHERE parent."revisionId" = revision.id
         ), '[]'::jsonb) AS "parentIds",
         revision."rootGraphHash" AS "rootGraphHash",
         revision."operationFirst" AS "operationFirst",
         revision."operationLast" AS "operationLast",
         revision."createdBy" AS "createdBy",
         revision."deviceId" AS "deviceId",
         revision."createdAt" AS "createdAt",
         revision.message,
         revision."compatibilityReportId" AS "compatibilityReportId",
         revision."provenanceManifestId" AS "provenanceManifestId",
         COALESCE((
           SELECT jsonb_agg(jsonb_build_object(
             'sha256', relation."blobHash",
             'role', relation.role,
             'ordinal', relation.ordinal
           ) ORDER BY relation.role, relation.ordinal)
           FROM studio_revision_blob relation
           WHERE relation."revisionId" = revision.id
         ), '[]'::jsonb) AS "blobRefs"
       FROM studio_revision revision
       WHERE revision."artifactId" = $1
       ORDER BY revision."createdAt" DESC, revision.id`,
      [artifactId],
    );
    return result.rows.map((revision) => ({
      ...revision,
      operationFirst: revision.operationFirst === null
        ? null
        : Number(revision.operationFirst),
      operationLast: revision.operationLast === null
        ? null
        : Number(revision.operationLast),
      createdAt: toIso(revision.createdAt),
    }));
  } finally {
    client.release();
  }
}


export async function getRevisionConflict(
  actorUserId: string,
  artifactId: string,
  baseRevisionId: string,
  currentRevisionId: string,
): Promise<StudioRevisionConflictDetail> {
  const client = await dbPool.connect();
  try {
    const accessResult = await loadArtifactAccess(client, actorUserId, artifactId);
    if (!accessResult) throw new StudioProjectNotFoundError("artifact");
    assertAccess(accessResult.access, "view");
    const base = await loadRevisionConflictEntry(client, artifactId, baseRevisionId);
    if (!base) throw new StudioProjectNotFoundError("revision");
    const current = await loadRevisionConflictEntry(client, artifactId, currentRevisionId);
    if (!current) throw new StudioProjectNotFoundError("revision");
    // 두 리비전 중 하나라도 연산 범위가 없으면 이후 변경을 셀 수 없으므로 빈 목록을 돌려준다.
    let changesSinceBase: StudioRevisionConflictChange[] = [];
    if (base.operationLast !== null && current.operationLast !== null) {
      const changes = await client.query<{
        sequence: string | number;
        commandType: string;
        actorUserId: string | null;
        actorName: string | null;
        issuedAt: Date;
      }>(
        `SELECT operation.sequence,
                operation."commandType" AS "commandType",
                operation."actorUserId" AS "actorUserId",
                author.name AS "actorName",
                operation."issuedAt" AS "issuedAt"
         FROM studio_operation operation
         LEFT JOIN "user" author ON author.id = operation."actorUserId"
         WHERE operation."artifactId" = $1
           AND operation.sequence > $2
           AND operation.sequence <= $3
         ORDER BY operation.sequence ASC`,
        [artifactId, base.operationLast, current.operationLast],
      );
      changesSinceBase = changes.rows.map((row) => ({
        commandType: row.commandType,
        actorUserId: row.actorUserId,
        actorName: resolveStudioDisplayName(row.actorName),
        issuedAt: toIso(row.issuedAt),
        sequence: Number(row.sequence),
      }));
    }
    return {
      artifactId,
      headRevisionId: accessResult.row.headRevisionId,
      base: base.entry,
      current: current.entry,
      changesSinceBase,
    };
  } finally {
    client.release();
  }
}


export async function registerBlob(
  actorUserId: string,
  projectId: string,
  input: RegisterStudioBlob,
): Promise<{
  readonly hash: string;
  readonly malwareStatus: string;
  readonly formatStatus: string;
  readonly existing: boolean;
}> {
  const client = await dbPool.connect();
  try {
    const accessResult = await loadProjectAccess(client, actorUserId, projectId);
    if (!accessResult) throw new StudioProjectNotFoundError("project");
    assertAccess(accessResult.access, "edit");
    const existing = await client.query<{
      hash: string;
      size: string | number;
      mediaType: string;
      objectKey: string;
      malwareStatus: string;
      formatStatus: string;
    }>(
      `SELECT hash, size, "mediaType", "objectKey", "malwareStatus", "formatStatus"
       FROM studio_blob WHERE hash = $1`,
      [input.hash],
    );
    const row = existing.rows[0];
    if (row) {
      if (
        Number(row.size) !== input.size
        || row.mediaType !== input.mediaType
        || row.objectKey !== input.objectKey
      ) {
        throw new StudioBlobMetadataConflictError(input.hash);
      }
      return {
        hash: row.hash,
        malwareStatus: row.malwareStatus,
        formatStatus: row.formatStatus,
        existing: true,
      };
    }
    const inserted = await client.query<{
      hash: string;
      malwareStatus: string;
      formatStatus: string;
    }>(
      `INSERT INTO studio_blob (
         hash, size, "mediaType", "objectKey", "encryptionMetadata"
       ) VALUES ($1, $2, $3, $4, $5::jsonb)
       RETURNING hash, "malwareStatus", "formatStatus"`,
      [
        input.hash,
        input.size,
        input.mediaType,
        input.objectKey,
        JSON.stringify(input.encryptionMetadata ?? null),
      ],
    );
    return { ...inserted.rows[0]!, existing: false };
  } finally {
    client.release();
  }
}

