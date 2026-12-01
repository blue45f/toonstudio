import type { PoolClient } from "pg";
import { scopeContains, scopeRefSchema } from "@toonstudio/studio-project-model";

import type { CreateStudioConflictCopy } from "./studio-project-graph.dto";

/** 충돌 상세 조회에서 돌려주는 리비전 한 건. */
export interface StudioRevisionConflictDetailEntry {
  readonly revisionId: string;
  readonly kind: string;
  readonly createdBy: string | null;
  readonly createdByName: string;
  readonly createdAt: string;
  readonly message: string | null;
  readonly rootGraphHash: string;
}

/** 기준 리비전 이후 서버에 커밋된 연산 한 건. */
export interface StudioRevisionConflictChange {
  readonly commandType: string;
  readonly actorUserId: string | null;
  readonly actorName: string;
  readonly issuedAt: string;
  readonly sequence: number;
}

export interface StudioRevisionConflictDetail {
  readonly artifactId: string;
  readonly headRevisionId: string;
  readonly base: StudioRevisionConflictDetailEntry;
  readonly current: StudioRevisionConflictDetailEntry;
  readonly changesSinceBase: readonly StudioRevisionConflictChange[];
}

export interface StudioRevisionConflictCopyResponse {
  readonly artifactId: string;
  readonly revisionId: string;
  readonly headRevisionId: string;
  readonly conflictCopyId: string;
  readonly replayed: boolean;
}

/** 충돌한 쪽이 마주한 현재 헤드 리비전의 식별 정보. 작성자 표시 이름은 "user" 조인으로 채운다. */
export interface StudioRevisionConflictCurrent {
  readonly revisionId: string;
  readonly kind: string;
  readonly createdBy: string | null;
  readonly createdByName: string;
  readonly createdAt: string;
  readonly message: string | null;
}

/** 작성자 표시 이름이 비어 있거나 알 수 없으면 기본 표시 이름을 쓴다. */
export const STUDIO_UNKNOWN_AUTHOR_NAME = "창작자";

export function resolveStudioDisplayName(name: string | null | undefined): string {
  const trimmed = name?.trim() ?? "";
  return trimmed.length > 0 ? trimmed : STUDIO_UNKNOWN_AUTHOR_NAME;
}

const STUDIO_CONFLICT_COPY_COMMAND_SUFFIX = ":conflict-copy";
const STUDIO_OPERATION_COMMAND_ID_MAX = 160;

/**
 * 충돌 사본 연산의 commandId. 원본 명령 id 뒤에 충돌 사본 접미사를 붙여
 * 나중에 같은 명령을 다시 커밋해도 고유 제약을 침범하지 않게 한다.
 * id가 DB 상한(160자)을 넘으면 앞부분을 줄여 접미사를 보존한다.
 */
export function studioConflictCopyCommandId(commandId: string): string {
  const suffixed = `${commandId}${STUDIO_CONFLICT_COPY_COMMAND_SUFFIX}`;
  if (suffixed.length <= STUDIO_OPERATION_COMMAND_ID_MAX) return suffixed;
  return `${commandId.slice(0, STUDIO_OPERATION_COMMAND_ID_MAX - STUDIO_CONFLICT_COPY_COMMAND_SUFFIX.length)}${STUDIO_CONFLICT_COPY_COMMAND_SUFFIX}`;
}

const STUDIO_CONFLICT_COPY_MESSAGE_PREFIX = "[충돌 사본] ";
const STUDIO_REVISION_MESSAGE_MAX = 500;

/** 충돌 사본 리비전 메시지. 입력 메시지가 없으면 충돌 당시 헤드 id를 적는다. */
export function studioConflictCopyMessage(
  message: string | undefined,
  conflictedHeadRevisionId: string,
): string {
  return `${STUDIO_CONFLICT_COPY_MESSAGE_PREFIX}${message ?? conflictedHeadRevisionId}`
    .slice(0, STUDIO_REVISION_MESSAGE_MAX);
}

function toIso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

interface StudioRevisionConflictCurrentRow {
  id: string;
  kind: string;
  createdBy: string | null;
  createdByName: string | null;
  createdAt: Date;
  message: string | null;
}

/** 409 응답에 실을 현재 헤드 리비전 상세를 읽는다. 헤드 행이 없으면 undefined를 돌려준다. */
export async function loadHeadRevisionConflictCurrent(
  client: PoolClient,
  artifactId: string,
  headRevisionId: string,
): Promise<StudioRevisionConflictCurrent | undefined> {
  const result = await client.query<StudioRevisionConflictCurrentRow>(
    `SELECT revision.id, revision.kind, revision."createdBy" AS "createdBy",
            author.name AS "createdByName", revision."createdAt" AS "createdAt",
            revision.message
     FROM studio_revision revision
     LEFT JOIN "user" author ON author.id = revision."createdBy"
     WHERE revision.id = $1 AND revision."artifactId" = $2`,
    [headRevisionId, artifactId],
  );
  const row = result.rows[0];
  if (!row) return undefined;
  return {
    revisionId: row.id,
    kind: row.kind,
    createdBy: row.createdBy,
    createdByName: resolveStudioDisplayName(row.createdByName),
    createdAt: toIso(row.createdAt),
    message: row.message,
  };
}

interface StudioRevisionConflictEntryRow {
  id: string;
  artifactId: string;
  kind: string;
  parentIds: string[];
  rootGraphHash: string;
  operationFirst: string | number | null;
  operationLast: string | number | null;
  createdBy: string | null;
  createdByName: string | null;
  deviceId: string;
  createdAt: Date;
  message: string | null;
}

/** 충돌 상세 조회용 리비전 한 건을 listRevisions와 같은 모양으로 읽는다. */
export async function loadRevisionConflictEntry(
  client: PoolClient,
  artifactId: string,
  revisionId: string,
): Promise<{
  entry: StudioRevisionConflictDetailEntry;
  operationFirst: number | null;
  operationLast: number | null;
} | null> {
  const result = await client.query<StudioRevisionConflictEntryRow>(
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
       author.name AS "createdByName",
       revision."deviceId" AS "deviceId",
       revision."createdAt" AS "createdAt",
       revision.message
     FROM studio_revision revision
     LEFT JOIN "user" author ON author.id = revision."createdBy"
     WHERE revision.id = $1 AND revision."artifactId" = $2`,
    [revisionId, artifactId],
  );
  const row = result.rows[0];
  if (!row) return null;
  return {
    entry: {
      revisionId: row.id,
      kind: row.kind,
      createdBy: row.createdBy,
      createdByName: resolveStudioDisplayName(row.createdByName),
      createdAt: toIso(row.createdAt),
      message: row.message,
      rootGraphHash: row.rootGraphHash,
    },
    operationFirst: row.operationFirst === null ? null : Number(row.operationFirst),
    operationLast: row.operationLast === null ? null : Number(row.operationLast),
  };
}

export interface StudioConflictArtifactAccess<TAccess> {
  readonly row: {
    readonly projectId: string;
    readonly workId: string;
    readonly headRevisionId: string;
    readonly projectScope: Record<string, unknown>;
  };
  readonly access: TAccess;
}

export interface StudioConflictRepositoryDeps<TAccess> {
  readonly connect: () => Promise<PoolClient>;
  readonly loadArtifactAccess: (
    client: PoolClient,
    actorUserId: string,
    artifactId: string,
    lock?: boolean,
  ) => Promise<StudioConflictArtifactAccess<TAccess> | null>;
  readonly assertAccess: (access: TAccess, operation: "view" | "edit") => void;
  readonly assertGenericWorldArtifact: (artifactId: string) => void;
  readonly idempotencyKeyHash: (value: string) => string;
  readonly requestHash: (value: unknown) => string;
  readonly verifyBlobRefsReady: (
    client: PoolClient,
    blobRefs: readonly { readonly sha256: string; readonly role: string }[],
    workId: string,
  ) => Promise<void>;
  readonly notFoundError: (target: "artifact" | "revision" | "report") => Error;
  readonly idempotencyConflictError: () => Error;
  readonly invariantError: (causeCode: string, message: string) => Error;
  readonly approvalRequiredError: (reportId: string) => Error;
  readonly isDomainError: (error: unknown) => boolean;
  readonly mapPostgresError: (error: unknown) => never;
}

export async function runGetRevisionConflict<TAccess>(
  deps: StudioConflictRepositoryDeps<TAccess>,
  actorUserId: string,
  artifactId: string,
  baseRevisionId: string,
  currentRevisionId: string,
): Promise<StudioRevisionConflictDetail> {
  const client = await deps.connect();
  try {
    const accessResult = await deps.loadArtifactAccess(client, actorUserId, artifactId);
    if (!accessResult) throw deps.notFoundError("artifact");
    deps.assertAccess(accessResult.access, "view");
    const base = await loadRevisionConflictEntry(client, artifactId, baseRevisionId);
    if (!base) throw deps.notFoundError("revision");
    const current = await loadRevisionConflictEntry(client, artifactId, currentRevisionId);
    if (!current) throw deps.notFoundError("revision");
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

export async function runCreateConflictCopy<TAccess>(
  deps: StudioConflictRepositoryDeps<TAccess>,
  actorUserId: string,
  artifactId: string,
  idempotencyKey: string,
  input: CreateStudioConflictCopy,
): Promise<StudioRevisionConflictCopyResponse> {
  deps.assertGenericWorldArtifact(artifactId);
  const client = await deps.connect();
  const keyHash = deps.idempotencyKeyHash(idempotencyKey);
  const requestHash = deps.requestHash({ artifactId, input });
  try {
    await client.query("BEGIN");
    const accessResult = await deps.loadArtifactAccess(client, actorUserId, artifactId, true);
    if (!accessResult) throw deps.notFoundError("artifact");
    deps.assertAccess(accessResult.access, "edit");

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
      if (receipt.rows[0].requestHash !== requestHash) throw deps.idempotencyConflictError();
      await client.query("COMMIT");
      return { ...receipt.rows[0].response, replayed: true };
    }

    const conflictedHead = await client.query<{ id: string }>(
      `SELECT id FROM studio_revision WHERE id = $1 AND "artifactId" = $2`,
      [input.conflictedHeadRevisionId, artifactId],
    );
    if (!conflictedHead.rows[0]) throw deps.notFoundError("revision");

    const artifactScope = scopeRefSchema.safeParse(accessResult.row.projectScope);
    if (!artifactScope.success) {
      throw deps.invariantError("artifact_scope_invalid", "stored artifact scope is invalid");
    }
    if (!scopeContains(artifactScope.data, input.command.scope)) {
      throw deps.invariantError(
        "scope_outside_artifact",
        "command scope must stay inside the artifact scope",
      );
    }

    await deps.verifyBlobRefsReady(client, input.blobRefs, accessResult.row.workId);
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
      if (!row) throw deps.notFoundError("report");
      if (
        row.projectId !== accessResult.row.projectId
        || (row.artifactId !== null && row.artifactId !== artifactId)
      ) {
        throw deps.invariantError(
          "compatibility_report_scope_mismatch",
          "compatibility report does not belong to the artifact",
        );
      }
      if (row.requiresApproval && row.approvedBy === null) {
        throw deps.approvalRequiredError(input.compatibilityReportId);
      }
    }

    const sequenceResult = await client.query<{ next: string | number }>(
      `SELECT COALESCE(MAX(sequence), 0) + 1 AS next
       FROM studio_operation WHERE "artifactId" = $1`,
      [artifactId],
    );
    const sequence = Number(sequenceResult.rows[0]?.next ?? 1);
    const message = studioConflictCopyMessage(input.message, input.conflictedHeadRevisionId);

    await client.query(
      `INSERT INTO studio_revision (
         id, "artifactId", kind, "rootGraphHash", "operationFirst", "operationLast",
         "createdBy", "deviceId", "createdAt", message,
         "compatibilityReportId", "provenanceManifestId"
       ) VALUES ($1, $2, $3, $4, $5, $5, $6, $7, $8, $9, $10, $11)`,
      [
        input.revisionId, artifactId, input.kind, input.rootGraphHash, sequence,
        actorUserId, input.deviceId, input.createdAt, message,
        input.compatibilityReportId ?? null, input.provenanceManifestId ?? null,
      ],
    );
    for (const [ordinal, parentId] of input.parentIds.entries()) {
      await client.query(
        `INSERT INTO studio_revision_parent ("revisionId", "parentRevisionId", ordinal)
         VALUES ($1, $2, $3)`,
        [input.revisionId, parentId, ordinal],
      );
    }
    for (const blob of input.blobRefs) {
      await client.query(
        `INSERT INTO studio_revision_blob ("revisionId", "blobHash", role, ordinal)
         VALUES ($1, $2, $3, $4)`,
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
        artifactId, sequence, studioConflictCopyCommandId(input.command.id),
        input.parentIds[0] ?? input.conflictedHeadRevisionId, input.revisionId,
        actorUserId, input.deviceId, input.command.type, JSON.stringify(input.command.scope),
        input.command.payloadHash, JSON.stringify(operationRecord), input.command.issuedAt,
      ],
    );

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
    if (deps.isDomainError(error)) throw error;
    deps.mapPostgresError(error);
  } finally {
    client.release();
  }
}
