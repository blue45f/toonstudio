/**
 * Studio project graph 저장소의 트랜잭션 클라이언트 조회 도우미(프로젝트·아티팩트 접근, blob 준비, 충돌 리비전 상세, 전용 아티팩트 가드).
 *
 * studio-project-graph.repository.ts 가 파일 크기 래칫(기록된 초과 파일은 늘 수 없음)을 다시 지키도록 저장소 파일에서 그대로 옮겼다.
 * 공개 이름은 저장소 파일이 다시 내보내므로 기존 import 경로를 그대로 쓴다.
 */
import { STUDIO_WORLD_ARTIFACT_PREFIX } from "@toonstudio/studio-project-model/world-publication";
import { STUDIO_WORK_SESSION_ARTIFACT_PREFIX } from "@toonstudio/studio-project-model/work-session";
import type { PoolClient } from "pg";

import { lockStudioReviewPreviewStorage } from "./studio-review-preview-storage";
import {
  projectAccess, resolveStudioDisplayName, StudioBlobNotReadyError, StudioRepositoryInvariantError, toIso,
  type ArtifactAccessRow, type ProjectAccessRow, type StudioProjectAccess, type StudioRevisionConflictCurrent,
  type StudioRevisionConflictDetailEntry,
} from "./studio-project-graph.records";

export async function loadProjectAccess(
  client: PoolClient,
  actorUserId: string,
  projectId: string,
  lock = false,
): Promise<{ row: ProjectAccessRow; access: StudioProjectAccess } | null> {
  // Graph는 work와 1:1이며 runtime에서 불변이다. 멤버 회수와 같은 work 행을 먼저 잠근다.
  const suffix = lock ? " FOR UPDATE OF work" : "";
  const result = await client.query<ProjectAccessRow>(
    `SELECT
       project.id AS "projectId",
       project."workId" AS "workId",
       work."userId" AS "ownerUserId",
       membership.role AS "membershipRole",
       membership.status AS "membershipStatus"
     FROM studio_project_graph project
     JOIN creator_work work ON work.id = project."workId"
     LEFT JOIN creator_work_collaborator membership
       ON membership."workId" = work.id AND membership."userId" = $2
     WHERE project.id = $1${suffix}`,
    [projectId, actorUserId],
  );
  const row = result.rows[0];
  return row ? { row, access: projectAccess(actorUserId, row) } : null;
}

export async function loadArtifactAccess(
  client: PoolClient,
  actorUserId: string,
  artifactId: string,
  lock = false,
): Promise<{ row: ArtifactAccessRow; access: StudioProjectAccess } | null> {
  assertGenericWorkSessionArtifact(artifactId);
  const suffix = lock ? " FOR UPDATE OF artifact" : "";
  const result = await client.query<ArtifactAccessRow>(
    `SELECT
       artifact.id AS "artifactId",
       artifact."projectId" AS "projectId",
       artifact."headRevisionId" AS "headRevisionId",
       artifact."approvedRevisionId" AS "approvedRevisionId",
       artifact.scope AS "projectScope",
       project."workId" AS "workId",
       work."userId" AS "ownerUserId",
       membership.role AS "membershipRole",
       membership.status AS "membershipStatus"
     FROM studio_artifact artifact
     JOIN studio_project_graph project ON project.id = artifact."projectId"
     JOIN creator_work work ON work.id = project."workId"
     LEFT JOIN creator_work_collaborator membership
       ON membership."workId" = work.id AND membership."userId" = $2
     WHERE artifact.id = $1${suffix}`,
    [artifactId, actorUserId],
  );
  const row = result.rows[0];
  return row ? { row, access: projectAccess(actorUserId, row) } : null;
}

interface StudioBlobReadinessRow {
  readonly hash: string;
  readonly malwareStatus: string;
  readonly formatStatus: string;
}

export function studioUnreadyBlobHashes(
  blobRefs: readonly { readonly sha256: string; readonly role: string }[],
  rows: readonly StudioBlobReadinessRow[],
): readonly string[] {
  const rolesByHash = new Map<string, Set<string>>();
  for (const blob of blobRefs) {
    const roles = rolesByHash.get(blob.sha256) ?? new Set<string>();
    roles.add(blob.role);
    rolesByHash.set(blob.sha256, roles);
  }
  const rowByHash = new Map(rows.map((row) => [row.hash, row] as const));
  const missing: string[] = [];
  for (const [hash, roles] of rolesByHash) {
    const row = rowByHash.get(hash);
    const clean = row?.malwareStatus === "clean";
    const formatReady = row?.formatStatus === "valid"
      || (row?.formatStatus === "unsupported" && [...roles].every((role) => role === "source"));
    if (!clean || !formatReady) missing.push(hash);
  }
  return Object.freeze(missing);
}

export async function verifyBlobRefsReady(
  client: PoolClient,
  blobRefs: readonly { readonly sha256: string; readonly role: string }[],
  workId: string,
): Promise<void> {
  for (const hash of [...new Set(blobRefs.filter((blob) => blob.role === "preview").map((blob) => blob.sha256))].sort()) {
    try { await lockStudioReviewPreviewStorage(client, workId, hash); }
    catch { throw new StudioBlobNotReadyError([hash]); }
  }
  const hashes = [...new Set(blobRefs.map((blob) => blob.sha256))];
  if (hashes.length === 0) return;
  const result = await client.query<StudioBlobReadinessRow>(
    `SELECT hash, "malwareStatus", "formatStatus"
     FROM studio_blob
     WHERE hash = ANY($1::text[])`,
    [hashes],
  );
  const missing = studioUnreadyBlobHashes(blobRefs, result.rows);
  if (missing.length > 0) throw new StudioBlobNotReadyError(missing);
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

/** Server-owned world assets must not be written through generic graph commands or restore. */
export function assertGenericWorldArtifact(artifactId: string): void {
  if (artifactId.startsWith(STUDIO_WORLD_ARTIFACT_PREFIX)) {
    throw new StudioRepositoryInvariantError("world_publication_endpoint_required", "World publication requires its dedicated authority endpoint");
  }
}

export function assertGenericWorkSessionArtifact(id: string): void {
  if (id.startsWith(STUDIO_WORK_SESSION_ARTIFACT_PREFIX)) throw new StudioRepositoryInvariantError("work_session_endpoint_required", "Work sessions require the dedicated authorized endpoint");
}
