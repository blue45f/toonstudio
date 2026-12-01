/**
 * Studio project graph 저장소의 기록 타입·오류·DB 를 쓰지 않는 도우미(해시·표시 이름·충돌 사본·접근 판정·Postgres 오류 변환).
 *
 * studio-project-graph.repository.ts 가 파일 크기 래칫(기록된 초과 파일은 늘 수 없음)을 다시 지키도록 저장소 파일에서 그대로 옮겼다.
 * 공개 이름은 저장소 파일이 다시 내보내므로 기존 import 경로를 그대로 쓴다.
 */
import { createHash } from "node:crypto";

import { canonicalJson } from "@toonstudio/studio-project-model";

import {
  resolveCreatorCollaborationAccess,
  type CreatorCollaborationAccess,
} from "../creator/creator-collaboration.policy";

export interface StudioProjectAccess extends CreatorCollaborationAccess {
  readonly owner: boolean;
  readonly role: "owner" | "admin" | "editor" | "commenter" | "viewer" | null;
}

export interface StudioProjectRecord {
  readonly id: string;
  readonly workId: string;
  readonly schemaVersion: 3;
  readonly authorityVersion: "legacy-v2" | "project-graph-v3";
  readonly ownerUserId: string;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly access: StudioProjectAccess;
  readonly artifacts: readonly StudioArtifactRecord[];
}

export interface StudioArtifactRecord {
  readonly id: string;
  readonly projectId: string;
  readonly kind: string;
  readonly title: string;
  readonly scope: Record<string, unknown>;
  readonly headRevisionId: string;
  readonly approvedRevisionId: string | null;
  readonly ownerWorkspaceId: string;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface StudioRevisionRecord {
  readonly id: string;
  readonly artifactId: string;
  readonly kind: string;
  readonly parentIds: readonly string[];
  readonly rootGraphHash: string;
  readonly operationFirst: number | null;
  readonly operationLast: number | null;
  readonly createdBy: string | null;
  readonly deviceId: string;
  readonly createdAt: string;
  readonly message: string | null;
  readonly compatibilityReportId: string | null;
  readonly provenanceManifestId: string | null;
  readonly blobRefs: readonly {
    sha256: string;
    role: string;
    ordinal: number;
  }[];
}

export interface StudioExternalFileBindingRecord {
  readonly id: string;
  readonly artifactId: string;
  readonly provider: "local-file" | "filesystem-handle" | "google-drive" | "dropbox" | "onedrive";
  readonly providerAccountId: string | null;
  readonly remoteFileId: string;
  readonly displayPath: string;
  readonly syncMode: "import-only" | "export-only" | "bidirectional" | "backup-mirror";
  readonly remoteVersion: string | null;
  readonly remoteEtag: string | null;
  readonly contentHash: string | null;
  readonly lastSyncedRevisionId: string | null;
  readonly lastSyncedAt: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface StudioRevisionCommitResponse {
  readonly artifactId: string;
  readonly revisionId: string;
  readonly headRevisionId: string;
  readonly approvedRevisionId: string | null;
  readonly sequence: number;
  readonly replayed: boolean;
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

export class StudioProjectNotFoundError extends Error {
  constructor(readonly target: "work" | "project" | "artifact" | "revision" | "review" | "comment" | "report" | "binding") {
    super(`studio_${target}_not_found`);
    this.name = "StudioProjectNotFoundError";
  }
}

export class StudioProjectForbiddenError extends Error {
  constructor(readonly operation: "view" | "comment" | "edit" | "manage") {
    super(`studio_${operation}_forbidden`);
    this.name = "StudioProjectForbiddenError";
  }
}

export class StudioProjectIdentityConflictError extends Error {
  constructor(readonly code: "project_exists" | "work_already_linked" | "artifact_exists" | "revision_exists" | "binding_exists") {
    super(code);
    this.name = "StudioProjectIdentityConflictError";
  }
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

export class StudioRevisionConflictError extends Error {
  constructor(
    readonly currentRevisionId: string,
    readonly current?: StudioRevisionConflictCurrent,
  ) {
    super("studio_revision_conflict");
    this.name = "StudioRevisionConflictError";
  }
}

export class StudioIdempotencyConflictError extends Error {
  constructor() {
    super("studio_idempotency_conflict");
    this.name = "StudioIdempotencyConflictError";
  }
}

export class StudioBlobNotReadyError extends Error {
  constructor(readonly hashes: readonly string[]) {
    super("studio_blob_not_ready");
    this.name = "StudioBlobNotReadyError";
  }
}

export class StudioCompatibilityApprovalRequiredError extends Error {
  constructor(readonly reportId: string) {
    super("studio_compatibility_approval_required");
    this.name = "StudioCompatibilityApprovalRequiredError";
  }
}

export class StudioRepositoryInvariantError extends Error {
  constructor(readonly causeCode: string, message: string) {
    super(message);
    this.name = "StudioRepositoryInvariantError";
  }
}

export interface ProjectAccessRow {
  projectId: string;
  workId: string;
  ownerUserId: string;
  membershipRole: string | null;
  membershipStatus: string | null;
}

export interface ArtifactAccessRow extends ProjectAccessRow {
  artifactId: string;
  headRevisionId: string;
  approvedRevisionId: string | null;
  projectScope: Record<string, unknown>;
}

export function sha256(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

export function studioRequestHash(value: unknown): string {
  return sha256(canonicalJson(value));
}

export function studioIdempotencyKeyHash(value: string): string {
  return sha256(value);
}

export function toIso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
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

export function projectAccess(
  actorUserId: string,
  row: ProjectAccessRow,
): StudioProjectAccess {
  const owner = actorUserId === row.ownerUserId;
  const role = owner
    ? "owner" as const
    : row.membershipRole === "admin"
      || row.membershipRole === "editor"
      || row.membershipRole === "commenter"
      || row.membershipRole === "viewer"
      ? row.membershipRole
      : null;
  const resolved = resolveCreatorCollaborationAccess({
    actorUserId,
    ownerUserId: row.ownerUserId,
    membership: role && role !== "owner"
      ? {
          userId: actorUserId,
          role,
          status: row.membershipStatus,
        }
      : null,
  });
  return Object.freeze({ ...resolved, owner, role });
}

export function assertAccess(
  access: StudioProjectAccess,
  operation: "view" | "comment" | "edit" | "manage",
): void {
  const allowed = operation === "view"
    ? access.view
    : operation === "comment"
      ? access.comment
      : operation === "edit"
        ? access.edit
        : access.manageMembers;
  if (!allowed) throw new StudioProjectForbiddenError(operation);
}

export function mapPostgresError(error: unknown): never {
  const code = typeof error === "object" && error !== null && "code" in error
    ? String((error as { code?: unknown }).code ?? "")
    : "";
  const constraint = typeof error === "object" && error !== null && "constraint" in error
    ? String((error as { constraint?: unknown }).constraint ?? "")
    : "";
  if (code === "23505") {
    if (constraint === "studio_review_comment_pkey") throw new StudioIdempotencyConflictError();
    if (constraint.includes("work_unique")) {
      throw new StudioProjectIdentityConflictError("work_already_linked");
    }
    if (constraint.includes("project_graph_pkey")) {
      throw new StudioProjectIdentityConflictError("project_exists");
    }
    if (constraint.includes("artifact_pkey")) {
      throw new StudioProjectIdentityConflictError("artifact_exists");
    }
    if (constraint.includes("revision_pkey")) {
      throw new StudioProjectIdentityConflictError("revision_exists");
    }
  }
  if (code === "23514" || code === "23503" || code === "55000") {
    throw new StudioRepositoryInvariantError(
      code,
      error instanceof Error ? error.message : "Studio repository invariant failed",
    );
  }
  throw error;
}
