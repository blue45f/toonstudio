/**
 * Studio project graph 저장소의 충돌 사본 생성 트랜잭션 연산.
 */
import { scopeContains, scopeRefSchema } from "@toonstudio/studio-project-model";

import { dbPool } from "../../../platform/database";
import type { CreateStudioConflictCopy } from "../studio-project-graph.dto";
import {
  assertAccess, mapPostgresError, StudioBlobNotReadyError,
  StudioCompatibilityApprovalRequiredError, studioConflictCopyCommandId,
  studioConflictCopyMessage, StudioIdempotencyConflictError, studioIdempotencyKeyHash,
  StudioProjectForbiddenError, StudioProjectNotFoundError, StudioRepositoryInvariantError,
  studioRequestHash, StudioRevisionConflictError, type StudioRevisionConflictCopyResponse,
} from "../studio-project-graph.records";
import {
  assertGenericWorldArtifact, loadArtifactAccess, verifyBlobRefsReady,
} from "../studio-project-graph.access-queries";

/**
 * 충돌한 커밋 시도를 헤드를 움직이지 않는 사본으로 저장한다. 사본은 옛 기준에서
 * 갈라진 브랜치로 남고 listRevisions로 조회할 수 있다. commitRevision과 같은
 * 멱등 영수증·블롭 준비·범위 검사를 거치지만, 헤드 부모 규칙과 헤드 갱신은 적용하지 않는다.
 */
export async function createConflictCopy(
  actorUserId: string,
  artifactId: string,
  idempotencyKey: string,
  input: CreateStudioConflictCopy,
): Promise<StudioRevisionConflictCopyResponse> {
  assertGenericWorldArtifact(artifactId);
  const client = await dbPool.connect();
  const keyHash = studioIdempotencyKeyHash(idempotencyKey);
  const requestHash = studioRequestHash({ artifactId, input });
  try {
    await client.query("BEGIN");
    const accessResult = await loadArtifactAccess(
      client,
      actorUserId,
      artifactId,
      true,
    );
    if (!accessResult) throw new StudioProjectNotFoundError("artifact");
    assertAccess(accessResult.access, "edit");

    const receipt = await client.query<{
      requestHash: string;
      response: StudioRevisionConflictCopyResponse;
    }>(
      `SELECT "requestHash", response
       FROM studio_mutation_receipt
       WHERE "artifactId" = $1 AND "actorUserId" = $2 AND "idempotencyKeyHash" = $3`,
      [artifactId, actorUserId, keyHash],
    );
    if (receipt.rows[0]) {
      if (receipt.rows[0].requestHash !== requestHash) {
        throw new StudioIdempotencyConflictError();
      }
      await client.query("COMMIT");
      return { ...receipt.rows[0].response, replayed: true };
    }

    // 충돌 당시 헤드는 같은 아티팩트의 리비전이어야 한다.
    const conflictedHead = await client.query<{ id: string }>(
      `SELECT id FROM studio_revision WHERE id = $1 AND "artifactId" = $2`,
      [input.conflictedHeadRevisionId, artifactId],
    );
    if (!conflictedHead.rows[0]) throw new StudioProjectNotFoundError("revision");

    const artifactScope = scopeRefSchema.safeParse(accessResult.row.projectScope);
    if (!artifactScope.success) {
      throw new StudioRepositoryInvariantError(
        "artifact_scope_invalid",
        "stored artifact scope is invalid",
      );
    }
    if (!scopeContains(artifactScope.data, input.command.scope)) {
      throw new StudioRepositoryInvariantError(
        "scope_outside_artifact",
        "command scope must stay inside the artifact scope",
      );
    }

    await verifyBlobRefsReady(client, input.blobRefs, accessResult.row.workId);
    if (input.compatibilityReportId) {
      const report = await client.query<{
        projectId: string;
        artifactId: string | null;
        requiresApproval: boolean;
        approvedBy: string | null;
      }>(
        `SELECT "projectId", "artifactId", "requiresApproval", "approvedBy"
         FROM studio_compatibility_report WHERE id = $1`,
        [input.compatibilityReportId],
      );
      const row = report.rows[0];
      if (!row) throw new StudioProjectNotFoundError("report");
      if (
        row.projectId !== accessResult.row.projectId
        || (row.artifactId !== null && row.artifactId !== artifactId)
      ) {
        throw new StudioRepositoryInvariantError(
          "compatibility_report_scope_mismatch",
          "compatibility report does not belong to the artifact",
        );
      }
      if (row.requiresApproval && row.approvedBy === null) {
        throw new StudioCompatibilityApprovalRequiredError(
          input.compatibilityReportId,
        );
      }
    }

    const sequenceResult = await client.query<{ next: string | number }>(
      `SELECT COALESCE(MAX(sequence), 0) + 1 AS next
       FROM studio_operation WHERE "artifactId" = $1`,
      [artifactId],
    );
    const sequence = Number(sequenceResult.rows[0]?.next ?? 1);
    const message = studioConflictCopyMessage(
      input.message,
      input.conflictedHeadRevisionId,
    );

    await client.query(
      `INSERT INTO studio_revision (
         id, "artifactId", kind, "rootGraphHash", "operationFirst", "operationLast",
         "createdBy", "deviceId", "createdAt", message,
         "compatibilityReportId", "provenanceManifestId"
       ) VALUES ($1, $2, $3, $4, $5, $5, $6, $7, $8, $9, $10, $11)`,
      [
        input.revisionId,
        artifactId,
        input.kind,
        input.rootGraphHash,
        sequence,
        actorUserId,
        input.deviceId,
        input.createdAt,
        message,
        input.compatibilityReportId ?? null,
        input.provenanceManifestId ?? null,
      ],
    );
    for (const [ordinal, parentId] of input.parentIds.entries()) {
      await client.query(
        `INSERT INTO studio_revision_parent (
           "revisionId", "parentRevisionId", ordinal
         ) VALUES ($1, $2, $3)`,
        [input.revisionId, parentId, ordinal],
      );
    }
    for (const blob of input.blobRefs) {
      await client.query(
        `INSERT INTO studio_revision_blob (
           "revisionId", "blobHash", role, ordinal
         ) VALUES ($1, $2, $3, $4)`,
        [input.revisionId, blob.sha256, blob.role, blob.ordinal],
      );
    }

    const operationRecord = {
      commandId: input.command.id,
      type: input.command.type,
      idempotencyKeyHash: keyHash,
      deterministicSeed: input.command.deterministicSeed,
      payload: input.command.payload,
      patches: input.command.patches,
      inversePatches: input.command.inversePatches,
      invalidations: input.command.invalidations,
      conflictCopy: true,
      conflictedHeadRevisionId: input.conflictedHeadRevisionId,
    };
    await client.query(
      `INSERT INTO studio_operation (
         "artifactId", sequence, "commandId", "baseRevisionId", "resultRevisionId",
         "actorUserId", "deviceId", "commandType", scope, "payloadHash",
         operation, "issuedAt"
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, $10, $11::jsonb, $12)`,
      [
        artifactId,
        sequence,
        studioConflictCopyCommandId(input.command.id),
        input.parentIds[0] ?? input.conflictedHeadRevisionId,
        input.revisionId,
        actorUserId,
        input.deviceId,
        input.command.type,
        JSON.stringify(input.command.scope),
        input.command.payloadHash,
        JSON.stringify(operationRecord),
        input.command.issuedAt,
      ],
    );
    // 충돌 사본은 헤드를 움직이지 않는다. studio_artifact와
    // studio_project_graph의 updatedAt도 그대로 둔다.

    const response: StudioRevisionConflictCopyResponse = {
      artifactId,
      revisionId: input.revisionId,
      headRevisionId: accessResult.row.headRevisionId,
      conflictCopyId: input.revisionId,
      replayed: false,
    };
    await client.query(
      `INSERT INTO studio_mutation_receipt (
         "artifactId", "actorUserId", "idempotencyKeyHash", "requestHash",
         "resultRevisionId", response
       ) VALUES ($1, $2, $3, $4, $5, $6::jsonb)`,
      [artifactId, actorUserId, keyHash, requestHash, input.revisionId, JSON.stringify(response)],
    );
    await client.query("COMMIT");
    return response;
  } catch (error) {
    await client.query("ROLLBACK");
    if (
      error instanceof StudioProjectNotFoundError
      || error instanceof StudioProjectForbiddenError
      || error instanceof StudioRevisionConflictError
      || error instanceof StudioIdempotencyConflictError
      || error instanceof StudioBlobNotReadyError
      || error instanceof StudioCompatibilityApprovalRequiredError
      || error instanceof StudioRepositoryInvariantError
    ) {
      throw error;
    }
    mapPostgresError(error);
  } finally {
    client.release();
  }
}

