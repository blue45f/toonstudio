import { requireStudioAtomicKeyValueDatabase, type StudioAtomicKeyValueDatabase } from "../storage/studio-local-conditional-writes";
import { parseStoryWorkspaceDocument, STORY_BACKUP_MAX_BYTES, type StoryWorkspaceDocument } from "./story-workspace-document";

export const STORY_WORKSPACE_NAMESPACE = "studio-story-workspaces-v1";
export const STORY_WORKSPACE_RECOVERY_NAMESPACE = "studio-story-workspace-originals-v1";
export type StoryWorkspaceStoragePort = Pick<StudioAtomicKeyValueDatabase, "kvGet" | "kvCompareAndSet">;
export interface StoredStoryWorkspace {
  readonly raw: string;
  readonly revision: number;
  readonly document: StoryWorkspaceDocument;
}
export type StoryWorkspaceStorageErrorCode = "unavailable" | "corrupt" | "conflict" | "unverified" | "scope-changed" | "too-large";
export class StoryWorkspaceStorageError extends Error {
  constructor(
    readonly code: StoryWorkspaceStorageErrorCode, message: string,
    readonly originalRaw: string | null = null,
    readonly attempted: StoredStoryWorkspace | null = null,
  ) { super(message); this.name = "StoryWorkspaceStorageError"; }
}

function assertCurrent(isCurrent: () => boolean): void {
  if (!isCurrent()) throw new StoryWorkspaceStorageError("scope-changed", "계정이나 문서가 바뀌어 이전 저장 작업을 중지했습니다.");
}
function assertSize(raw: string): void {
  if (new TextEncoder().encode(raw).byteLength > STORY_BACKUP_MAX_BYTES) {
    throw new StoryWorkspaceStorageError("too-large", "자동 저장 용량 8MB를 넘었습니다. 현재 원고를 백업하고 분량을 나누어 주세요.");
  }
}
async function storage(override?: StoryWorkspaceStoragePort): Promise<StoryWorkspaceStoragePort> {
  if (override) return override;
  try {
    const { acquireStudioLocalDatabase } = await import("../studio-local-database-runtime");
    return requireStudioAtomicKeyValueDatabase(await acquireStudioLocalDatabase());
  } catch { throw new StoryWorkspaceStorageError("unavailable", "기기 저장소를 열지 못했습니다. 현재 편집을 백업한 뒤 다시 시도해 주세요."); }
}

/** 사용자의 재시도만 실패한 개방 세대를 해제한다. 정상 공유 DB나 화면 종료에는 적용하지 않는다. */
export async function retryStoryWorkspaceStorage(isCurrent: () => boolean): Promise<void> {
  assertCurrent(isCurrent);
  try {
    const { retryFailedStudioLocalDatabaseOpen } = await import("../studio-local-database-runtime");
    assertCurrent(isCurrent);
    await retryFailedStudioLocalDatabaseOpen();
  } catch (error) {
    assertCurrent(isCurrent);
    if (error instanceof StoryWorkspaceStorageError) throw error;
    throw new StoryWorkspaceStorageError("unavailable", "기기 저장소를 다시 열 준비를 하지 못했습니다. 현재 원고를 백업한 뒤 다시 시도해 주세요.");
  }
  assertCurrent(isCurrent);
}

export function parseStoredStoryWorkspace(raw: string): StoredStoryWorkspace {
  try {
    assertSize(raw);
    const value: unknown = JSON.parse(raw);
    if (!value || typeof value !== "object" || Array.isArray(value)
      || !("version" in value) || value.version !== 1 || !("revision" in value)
      || typeof value.revision !== "number" || !Number.isSafeInteger(value.revision) || value.revision < 1
      || !("document" in value) || Object.keys(value).some(key => !["version", "revision", "document"].includes(key))) {
      throw new Error("지원하지 않는 저장 형식입니다.");
    }
    return { raw, revision: value.revision, document: parseStoryWorkspaceDocument(JSON.stringify(value.document)) };
  } catch {
    throw new StoryWorkspaceStorageError("corrupt", "저장 원본을 읽지 못했습니다. 덮어쓰기를 중지했으며 현재 편집과 원본을 각각 다운로드할 수 있습니다.", raw);
  }
}

function prepare(document: StoryWorkspaceDocument, revision: number): StoredStoryWorkspace {
  if (!Number.isSafeInteger(revision) || revision < 1) throw new StoryWorkspaceStorageError("unavailable", "스토리 저장 버전의 한도를 넘었습니다.");
  const validated = parseStoryWorkspaceDocument(JSON.stringify(document));
  const raw = JSON.stringify({ version: 1, revision, document: validated });
  assertSize(raw);
  return { raw, revision, document: validated };
}

export async function readStoryWorkspace(
  key: string, isCurrent: () => boolean, override?: StoryWorkspaceStoragePort,
): Promise<StoredStoryWorkspace | null> {
  assertCurrent(isCurrent);
  const database = await storage(override);
  assertCurrent(isCurrent);
  let raw: string | null;
  try { raw = await database.kvGet(STORY_WORKSPACE_NAMESPACE, key); }
  catch { assertCurrent(isCurrent); throw new StoryWorkspaceStorageError("unavailable", "기기 저장 원본을 읽지 못했습니다. 현재 편집은 그대로 유지됩니다."); }
  assertCurrent(isCurrent);
  return raw === null ? null : parseStoredStoryWorkspace(raw);
}

/** 실패한 응답도 실제 기록을 읽어 판정한다. 확인 없는 재전송이나 get/set 대체는 하지 않는다. */
async function commit(
  key: string, expectedRaw: string | null, next: StoredStoryWorkspace,
  isCurrent: () => boolean, database: StoryWorkspaceStoragePort,
): Promise<StoredStoryWorkspace> {
  assertCurrent(isCurrent);
  try { await database.kvCompareAndSet(STORY_WORKSPACE_NAMESPACE, key, expectedRaw, next.raw); }
  catch { /* 응답 유실과 실제 실패는 아래 readback으로 구분한다. */ }
  assertCurrent(isCurrent);
  let observed: string | null;
  try { observed = await database.kvGet(STORY_WORKSPACE_NAMESPACE, key); }
  catch {
    assertCurrent(isCurrent);
    throw new StoryWorkspaceStorageError("unverified", "저장 완료를 확인하지 못했습니다. 현재 편집을 보존했습니다. 다시 확인하기 전에는 저장 성공으로 표시하지 않습니다.", expectedRaw, next);
  }
  assertCurrent(isCurrent);
  if (observed === next.raw) return next;
  if (observed !== expectedRaw) {
    throw new StoryWorkspaceStorageError("conflict", "다른 탭에서 이 스토리의 저장 내용이 바뀌었습니다. 현재 편집을 백업한 뒤 저장본을 다시 열어 주세요.", observed, next);
  }
  throw new StoryWorkspaceStorageError("unverified", "스토리 저장을 확인하지 못했습니다. 현재 편집을 백업하거나 다시 저장해 주세요.", observed, next);
}

export async function saveStoryWorkspace(
  key: string, document: StoryWorkspaceDocument, expected: StoredStoryWorkspace | null,
  isCurrent: () => boolean, override?: StoryWorkspaceStoragePort,
): Promise<StoredStoryWorkspace> {
  assertCurrent(isCurrent);
  const next = prepare(document, (expected?.revision ?? 0) + 1);
  const database = await storage(override);
  assertCurrent(isCurrent);
  return commit(key, expected?.raw ?? null, next, isCurrent, database);
}

/** 손상 원본은 한 별도 슬롯에 보관한다. 기존 보관본이나 다른 탭의 본문은 바꾸지 않는다. */
export async function repairStoryWorkspace(
  key: string, document: StoryWorkspaceDocument, originalRaw: string,
  isCurrent: () => boolean, override?: StoryWorkspaceStoragePort,
): Promise<StoredStoryWorkspace> {
  assertCurrent(isCurrent);
  assertSize(originalRaw);
  const next = prepare(document, 1);
  const database = await storage(override);
  assertCurrent(isCurrent);
  try { await database.kvCompareAndSet(STORY_WORKSPACE_RECOVERY_NAMESPACE, key, null, originalRaw); }
  catch { /* 보관 응답이 유실돼도 같은 원본인지 읽어서 확인한다. */ }
  assertCurrent(isCurrent);
  let archived: string | null;
  try { archived = await database.kvGet(STORY_WORKSPACE_RECOVERY_NAMESPACE, key); }
  catch { throw new StoryWorkspaceStorageError("unavailable", "기존 원본을 별도로 보관했는지 확인하지 못해 본문 교체를 중지했습니다.", originalRaw); }
  assertCurrent(isCurrent);
  if (archived !== originalRaw) throw new StoryWorkspaceStorageError("unavailable", "별도 보관함에 다른 원본이 있어 교체하지 않았습니다. 현재 편집과 기존 원본을 다운로드해 주세요.", originalRaw);
  return commit(key, originalRaw, next, isCurrent, database);
}
