/**
 * Studio project graph 저장소의 리비전 커밋 및 복구 트랜잭션 연산.
 */
import { canonicalJson, scopeContains, scopeRefSchema } from "@toonstudio/studio-project-model";

import { dbPool } from "../../../platform/database";
import type {
  CommitStudioRevision,
  RestoreStudioRevision,
} from "../studio-project-graph.dto";
import {
  assertAccess, mapPostgresError, sha256, StudioBlobNotReadyError,
  StudioCompatibilityApprovalRequiredError, StudioIdempotencyConflictError,
  studioIdempotencyKeyHash, StudioProjectForbiddenError, StudioProjectNotFoundError,
  StudioRepositoryInvariantError, studioRequestHash, StudioRevisionConflictError,
  type StudioRevisionCommitResponse,
} from "../studio-project-graph.records";
import {
  assertGenericWorldArtifact, loadArtifactAccess, loadHeadRevisionConflictCurrent,
  verifyBlobRefsReady,
} from "../studio-project-graph.access-queries";

export async function commitRevision(
  actorUserId: string,
  artifactId: string,
  expectedHeadRevisionId: string,
  idempotencyKey: string,
  input: CommitStudioRevision,
): Promise<StudioRevisionCommitResponse> {
  assertGenericWorldArtifact(artifactId);
  const client = await dbPool.connect();
  const keyHash = studioIdempotencyKeyHash(idempotencyKey);
  const requestHash = studioRequestHash({
    artifactId,
    expectedHeadRevisionId,
    input,
  });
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
      response: StudioRevisionCommitResponse;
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

    if (accessResult.row.headRevisionId !== expectedHeadRevisionId) {
      const current = await loadHeadRevisionConflictCurrent(
        client,
        artifactId,
        accessResult.row.headRevisionId,
      );
      throw new StudioRevisionConflictError(accessResult.row.headRevisionId, current);
    }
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
    if (
      input.kind !== "approved"
      && !input.parentIds.includes(expectedHeadRevisionId)
    ) {
      throw new StudioRepositoryInvariantError(
        "head_parent_missing",
        "new revision must derive from the expected artifact head",
      );
    }
    if (input.kind === "approved") {
      const parentReview = await client.query<{ baseRevisionId: string | null }>(
        `SELECT parent."parentRevisionId" AS "baseRevisionId"
         FROM studio_revision_parent parent
         JOIN studio_revision review ON review.id = parent."revisionId"
         WHERE review.id = $1
           AND review."artifactId" = $2
           AND review.kind = 'review-snapshot'
         ORDER BY parent.ordinal
         LIMIT 1`,
        [input.parentIds[0] ?? "", artifactId],
      );
      if (parentReview.rows[0]?.baseRevisionId !== expectedHeadRevisionId) {
        throw new StudioRepositoryInvariantError(
          "approval_snapshot_stale",
          "approved revision must derive from a review snapshot of the current head",
        );
      }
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
    const operationFirst = input.operationRange?.first ?? sequence;
    const operationLast = input.operationRange?.last ?? sequence;

    await client.query(
      `INSERT INTO studio_revision (
         id, "artifactId", kind, "rootGraphHash", "operationFirst", "operationLast",
         "createdBy", "deviceId", "createdAt", message,
         "compatibilityReportId", "provenanceManifestId"
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
      [
        input.revisionId,
        artifactId,
        input.kind,
        input.rootGraphHash,
        operationFirst,
        operationLast,
        actorUserId,
        input.deviceId,
        input.createdAt,
        input.message ?? null,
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
        input.command.id,
        expectedHeadRevisionId,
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
    const advancesHead = input.kind !== "review-snapshot" && input.kind !== "release";
    const nextHeadRevisionId = advancesHead
      ? input.revisionId
      : expectedHeadRevisionId;
    const nextApprovedRevisionId = input.kind === "approved"
      ? input.revisionId
      : accessResult.row.approvedRevisionId;

    await client.query(
      `UPDATE studio_artifact
       SET "headRevisionId" = $2,
           "approvedRevisionId" = $3,
           "updatedAt" = GREATEST("createdAt", "updatedAt", clock_timestamp())
       WHERE id = $1`,
      [artifactId, nextHeadRevisionId, nextApprovedRevisionId],
    );
    await client.query(
      `UPDATE studio_project_graph SET "updatedAt" = GREATEST("createdAt", "updatedAt", clock_timestamp()) WHERE id = $1`,
      [accessResult.row.projectId],
    );

    const response: StudioRevisionCommitResponse = {
      artifactId,
      revisionId: input.revisionId,
      headRevisionId: nextHeadRevisionId,
      approvedRevisionId: nextApprovedRevisionId,
      sequence,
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

export async function restoreRevision(
  actorUserId: string,
  artifactId: string,
  targetRevisionId: string,
  expectedHeadRevisionId: string,
  idempotencyKey: string,
  input: RestoreStudioRevision,
): Promise<StudioRevisionCommitResponse> {
  assertGenericWorldArtifact(artifactId);
  const client = await dbPool.connect();
  const keyHash = studioIdempotencyKeyHash(idempotencyKey);
  const requestHash = studioRequestHash({
    artifactId,
    targetRevisionId,
    expectedHeadRevisionId,
    input,
  });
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
      response: StudioRevisionCommitResponse;
    }>(
      `SELECT "requestHash", response
       FROM studio_mutation_receipt
       WHERE "artifactId" = $1
         AND "actorUserId" = $2
         AND "idempotencyKeyHash" = $3`,
      [artifactId, actorUserId, keyHash],
    );
    if (receipt.rows[0]) {
      if (receipt.rows[0].requestHash !== requestHash) {
        throw new StudioIdempotencyConflictError();
      }
      await client.query("COMMIT");
      return { ...receipt.rows[0].response, replayed: true };
    }
    if (accessResult.row.headRevisionId !== expectedHeadRevisionId) {
      const current = await loadHeadRevisionConflictCurrent(
        client,
        artifactId,
        accessResult.row.headRevisionId,
      );
      throw new StudioRevisionConflictError(accessResult.row.headRevisionId, current);
    }
    if (targetRevisionId === expectedHeadRevisionId) {
      throw new StudioRepositoryInvariantError(
        "restore_target_is_head",
        "the selected revision is already the artifact head",
      );
    }

    const targetResult = await client.query<{
      id: string;
      kind: string;
      rootGraphHash: string;
      compatibilityReportId: string | null;
      provenanceManifestId: string | null;
    }>(
      `SELECT id, kind, "rootGraphHash", "compatibilityReportId",
              "provenanceManifestId"
       FROM studio_revision
       WHERE id = $1 AND "artifactId" = $2`,
      [targetRevisionId, artifactId],
    );
    const target = targetResult.rows[0];
    if (!target) throw new StudioProjectNotFoundError("revision");
    if (target.kind === "release") {
      throw new StudioRepositoryInvariantError(
        "release_restore_requires_source_revision",
        "release revisions are immutable delivery records; restore their source revision instead",
      );
    }

    const sequenceResult = await client.query<{ next: string | number }>(
      `SELECT COALESCE(MAX(sequence), 0) + 1 AS next
       FROM studio_operation WHERE "artifactId" = $1`,
      [artifactId],
    );
    const sequence = Number(sequenceResult.rows[0]?.next ?? 1);
    await client.query(
      `INSERT INTO studio_revision (
         id, "artifactId", kind, "rootGraphHash", "operationFirst", "operationLast",
         "createdBy", "deviceId", "createdAt", message,
         "compatibilityReportId", "provenanceManifestId"
       ) VALUES ($1, $2, 'checkpoint', $3, $4, $4, $5, $6, $7, $8, $9, $10)`,
      [
        input.revisionId,
        artifactId,
        target.rootGraphHash,
        sequence,
        actorUserId,
        input.deviceId,
        input.createdAt,
        input.message ?? `Restore ${targetRevisionId}`,
        target.compatibilityReportId,
        target.provenanceManifestId,
      ],
    );
    await client.query(
      `INSERT INTO studio_revision_parent (
         "revisionId", "parentRevisionId", ordinal
       ) VALUES ($1, $2, 0)`,
      [input.revisionId, targetRevisionId],
    );
    await client.query(
      `INSERT INTO studio_revision_blob (
         "revisionId", "blobHash", role, ordinal
       )
       SELECT $1, "blobHash", role, ordinal
       FROM studio_revision_blob
       WHERE "revisionId" = $2`,
      [input.revisionId, targetRevisionId],
    );

    const payload = { targetRevisionId };
    const operationRecord = {
      commandId: input.commandId,
      type: "revision.restore",
      idempotencyKeyHash: keyHash,
      deterministicSeed: 0,
      payload,
      patches: [],
      inversePatches: [],
      invalidations: ["document", "viewport", "thumbnail", "export"],
    };
    await client.query(
      `INSERT INTO studio_operation (
         "artifactId", sequence, "commandId", "baseRevisionId", "resultRevisionId",
         "actorUserId", "deviceId", "commandType", scope, "payloadHash",
         operation, "issuedAt"
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, 'revision.restore', $8::jsonb,
                 $9, $10::jsonb, $11)`,
      [
        artifactId,
        sequence,
        input.commandId,
        expectedHeadRevisionId,
        input.revisionId,
        actorUserId,
        input.deviceId,
        JSON.stringify(accessResult.row.projectScope),
        sha256(canonicalJson(payload)),
        JSON.stringify(operationRecord),
        input.createdAt,
      ],
    );
    await client.query(
      `UPDATE studio_artifact
       SET "headRevisionId" = $2,
           "updatedAt" = GREATEST("createdAt", "updatedAt", clock_timestamp())
       WHERE id = $1`,
      [artifactId, input.revisionId],
    );
    await client.query(
      `UPDATE studio_project_graph SET "updatedAt" = GREATEST("createdAt", "updatedAt", clock_timestamp()) WHERE id = $1`,
      [accessResult.row.projectId],
    );

    const response: StudioRevisionCommitResponse = {
      artifactId,
      revisionId: input.revisionId,
      headRevisionId: input.revisionId,
      approvedRevisionId: accessResult.row.approvedRevisionId,
      sequence,
      replayed: false,
    };
    await client.query(
      `INSERT INTO studio_mutation_receipt (
         "artifactId", "actorUserId", "idempotencyKeyHash", "requestHash",
         "resultRevisionId", response
       ) VALUES ($1, $2, $3, $4, $5, $6::jsonb)`,
      [
        artifactId,
        actorUserId,
        keyHash,
        requestHash,
        input.revisionId,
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
      || error instanceof StudioRevisionConflictError
      || error instanceof StudioIdempotencyConflictError
      || error instanceof StudioRepositoryInvariantError
    ) {
      throw error;
    }
    mapPostgresError(error);
  } finally {
    client.release();
  }
}

