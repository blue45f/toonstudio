import type { PoolClient } from "pg";

import { StudioProjectNotFoundError, type StudioRevisionConflictCurrent } from "./studio-project-graph-errors";

/**
 * 충돌 상세 조회와 충돌 사본 저장이 쓰는 저장소 의존성. 저장소 모듈과의 순환 참조를 피하려고
 * 연결·권한·블롭 준비·오류 매핑을 명시적으로 넘겨받는다.
 */
export interface StudioConflictRepositoryDependencies<TAccess> {
  readonly connect: () => Promise<PoolClient>;
  readonly loadArtifactAccess: (
    client: PoolClient,
    actorUserId: string,
    artifactId: string,
    lock?: boolean,
  ) => Promise<{ readonly row: StudioConflictArtifactAccessRow; readonly access: TAccess } | null>;
  readonly assertAccess: (access: TAccess, operation: "view" | "edit") => void;
  readonly verifyBlobRefsReady: (
    client: PoolClient,
    blobRefs: readonly { readonly sha256: string; readonly role: string }[],
    workId: string,
  ) => Promise<void>;
  readonly mapPostgresError: (error: unknown) => never;
  readonly assertGenericWorldArtifact: (artifactId: string) => void;
  readonly studioRequestHash: (value: unknown) => string;
  readonly studioIdempotencyKeyHash: (value: string) => string;
}

export interface StudioConflictArtifactAccessRow {
  readonly projectId: string;
  readonly workId: string;
  readonly headRevisionId: string;
  readonly projectScope: unknown;
}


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
async function loadRevisionConflictEntry(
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

/** 기준 리비전과 충돌 당시 헤드 리비전, 그 사이에 커밋된 연산 목록을 읽는다. */
export async function getStudioRevisionConflict<TAccess>(
  deps: StudioConflictRepositoryDependencies<TAccess>,
  actorUserId: string,
  artifactId: string,
  baseRevisionId: string,
  currentRevisionId: string,
): Promise<StudioRevisionConflictDetail> {
  const client = await deps.connect();
  try {
    const accessResult = await deps.loadArtifactAccess(client, actorUserId, artifactId);
    if (!accessResult) throw new StudioProjectNotFoundError("artifact");
    deps.assertAccess(accessResult.access, "view");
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
