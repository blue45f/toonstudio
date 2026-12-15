import { z } from "zod";

import { sha256HexPortable } from "@/shared/lib/sha256-portable";
import { createSecureRandomUuid } from "@/shared/lib/secure-random-id";
import type { StudioAtomicKeyValueDatabase, StudioEnumerableKeyValueDatabase } from "../storage/studio-local-conditional-writes";
import { captureStudioComicAuthScope, studioComicAuthScopeIsCurrent } from "./studio-comic-auth-scope";
import { parseStoryWorkspaceDocument, STORY_BACKUP_MAX_BYTES, type StoryWorkspaceDocument } from "./story-workspace-document";
import { readLegacyStoryWorkspaceKey } from "./story-workspace-legacy-reader";

export const STORY_WORKSPACE_NAMESPACE = "studio-story-workspaces-v12";
export const STORY_RECOVERY_NAMESPACE = "studio-story-workspace-recovery-v12";
type Database = Pick<StudioAtomicKeyValueDatabase, "kvGet" | "kvCompareAndSet"> & Pick<StudioEnumerableKeyValueDatabase, "kvList">;
type Guard = () => boolean;
const envelopeSchema = z.object({
  schemaVersion: z.literal(1), key: z.string().min(1), storageRevision: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
  commitId: z.string().uuid(), document: z.unknown(),
}).strict();
const archiveSchema = z.object({ schemaVersion: z.literal(1), key: z.string(), raw: z.string() }).strict();

export interface StoryStorageReceipt {
  readonly key: string;
  readonly raw: string | null;
  readonly storageRevision: number;
}
export interface StoryStorageSnapshot {
  readonly receipt: StoryStorageReceipt;
  readonly document: StoryWorkspaceDocument | null;
  readonly warning: string;
}
export interface StoryRecoveryEntry {
  readonly id: string;
  readonly raw: string;
  readonly document: StoryWorkspaceDocument | null;
}
export class StoryStorageConflictError extends Error {
  constructor(readonly snapshot: StoryStorageSnapshot) {
    super("다른 탭에서 이 스토리의 저장 내용이 바뀌었습니다. 두 원본을 보존한 뒤 저장할 내용을 선택해 주세요.");
  }
}
/** CAS 응답만으로 저장 완료를 가정하지 않는다. 다음 읽기가 확인할 정확한 전송본도 보존한다. */
export class StoryStorageUnverifiedError extends Error {
  constructor(readonly receipt: StoryStorageReceipt, readonly attempted: StoryStorageSnapshot, cause: unknown) {
    super(cause instanceof Error ? cause.message : String(cause), { cause });
    this.name = "StoryStorageUnverifiedError";
  }
}
function assertCurrent(guard: Guard): void {
  if (!guard()) throw new DOMException("계정·문서 또는 현재 편집이 바뀌어 이전 스토리 저장 요청을 중단했습니다.", "AbortError");
}
function scopedGuard(extra: Guard): Guard {
  const auth = captureStudioComicAuthScope();
  return () => studioComicAuthScopeIsCurrent(auth) && extra();
}
function validateKey(key: string): void {
  if (!key.startsWith("toonstudio:story-workspace:") || key.length > 8192 || key.includes("\u0000")) {
    throw new Error("스토리의 계정·문서 저장 범위가 올바르지 않습니다.");
  }
}
function parseEnvelope(raw: string, key: string, trustedLocalBinding = false) {
  if (new TextEncoder().encode(raw).byteLength > STORY_BACKUP_MAX_BYTES + 16384) throw new Error("스토리 저장본이 보관 한도를 넘습니다. 원본은 보존했습니다.");
  const parsed = envelopeSchema.parse(JSON.parse(raw));
  if (parsed.key !== key) throw new Error("스토리 저장본의 계정·문서 범위가 다릅니다.");
  return { ...parsed, document: parseStoryWorkspaceDocument(JSON.stringify(parsed.document), { trustedLocalBinding }) };
}
async function openDatabase(): Promise<Database> {
  const [{ acquireStudioLocalDatabase }, { requireStudioAtomicKeyValueDatabase, requireStudioEnumerableKeyValueDatabase }] = await Promise.all([
    import("../workspace/local-database-runtime"), import("../storage/studio-local-conditional-writes"),
  ]);
  const database = await acquireStudioLocalDatabase();
  const atomic = requireStudioAtomicKeyValueDatabase(database);
  const enumerable = requireStudioEnumerableKeyValueDatabase(database);
  return {
    kvGet: (namespace, key) => database.kvGet(namespace, key),
    kvCompareAndSet: (namespace, key, expected, next) => atomic.kvCompareAndSet(namespace, key, expected, next),
    kvList: (namespace, options) => enumerable.kvList(namespace, options),
  };
}

/** 기본 저장은 SQLite뿐이다. 이전 브라우저 초안은 사용자가 가져오기를 선택한 때에만 읽는다. */
export function createStoryWorkspaceStorage(options: {
  readonly openDatabase?: () => Promise<Database>;
  readonly readLegacy?: (key: string) => string | null;
} = {}) {
  const receipts = new WeakMap<StoryStorageReceipt, { database: Database; current: Guard }>();
  const unconfirmed = new WeakMap<StoryStorageReceipt, string>();
  const acquire = options.openDatabase ?? openDatabase;

  function issue(key: string, raw: string | null, database: Database, current: Guard): StoryStorageSnapshot {
    let document: StoryWorkspaceDocument | null = null;
    let revision = 0;
    let warning = "";
    if (raw !== null) {
      try { const parsed = parseEnvelope(raw, key, true); document = parsed.document; revision = parsed.storageRevision; }
      catch (cause) { warning = cause instanceof Error ? cause.message : String(cause); }
    }
    const receipt = Object.freeze({ key, raw, storageRevision: revision });
    receipts.set(receipt, { database, current });
    return { receipt, document, warning };
  }
  function authority(receipt: StoryStorageReceipt, extra: Guard) {
    const owner = receipts.get(receipt);
    if (!owner) throw new Error("이 스토리를 읽은 저장 영수증이 없습니다. 저장소를 다시 확인해 주세요.");
    const current = scopedGuard(() => owner.current() && extra());
    assertCurrent(current);
    return { database: owner.database, current, receiptCurrent: owner.current };
  }
  async function read(key: string, extra: Guard = () => true): Promise<StoryStorageSnapshot> {
    validateKey(key);
    const receiptCurrent = scopedGuard(() => true);
    const current = () => receiptCurrent() && extra();
    assertCurrent(current);
    const database = await acquire();
    assertCurrent(current);
    const raw = await database.kvGet(STORY_WORKSPACE_NAMESPACE, key);
    assertCurrent(current);
    return issue(key, raw, database, receiptCurrent);
  }
  async function archive(key: string, raw: string, database: Database, current: Guard): Promise<void> {
    if (new TextEncoder().encode(raw).byteLength > STORY_BACKUP_MAX_BYTES + 16384) throw new Error("복구 원본의 크기 제한을 넘었습니다. 기존 저장본은 변경하지 않았습니다.");
    const id = JSON.stringify([key, sha256HexPortable(new TextEncoder().encode(raw))]);
    const value = JSON.stringify({ schemaVersion: 1, key, raw });
    assertCurrent(current);
    try { await database.kvCompareAndSet(STORY_RECOVERY_NAMESPACE, id, null, value); }
    catch (cause) {
      assertCurrent(current);
      if (await database.kvGet(STORY_RECOVERY_NAMESPACE, id) !== value) throw cause;
    }
    assertCurrent(current);
    if (await database.kvGet(STORY_RECOVERY_NAMESPACE, id) !== value) throw new Error("기존 스토리 원본을 보존하지 못해 교체를 중단했습니다.");
    assertCurrent(current);
  }
  async function save(document: StoryWorkspaceDocument, receipt: StoryStorageReceipt, extra: Guard = () => true,
    recovery?: { readonly memoryDocument: StoryWorkspaceDocument }): Promise<StoryStorageSnapshot> {
    const { database, current, receiptCurrent } = authority(receipt, extra);
    const clean = parseStoryWorkspaceDocument(JSON.stringify(document), { trustedLocalBinding: true });
    let base = receipt;
    let confirmedPending = false;
    const pending = unconfirmed.get(receipt);
    if (pending) {
      const actual = await database.kvGet(STORY_WORKSPACE_NAMESPACE, receipt.key);
      assertCurrent(current);
      if (actual === pending) { base = issue(receipt.key, pending, database, receiptCurrent).receipt; confirmedPending = true; }
      else if (actual !== receipt.raw) throw new StoryStorageConflictError(issue(receipt.key, actual, database, receiptCurrent));
      unconfirmed.delete(receipt);
    }
    if (base.raw !== null && !recovery) {
      const previous = parseEnvelope(base.raw, base.key, true);
      if (confirmedPending && JSON.stringify(previous.document) === JSON.stringify(clean)) return issue(base.key, base.raw, database, receiptCurrent);
    }
    if (base.storageRevision >= Number.MAX_SAFE_INTEGER) throw new Error("스토리 저장 세대 한도에 도달했습니다. 원본을 내려받아 주세요.");
    if (recovery) {
      const memoryRaw = JSON.stringify(recovery.memoryDocument);
      parseStoryWorkspaceDocument(memoryRaw);
      if (base.raw !== null) await archive(base.key, base.raw, database, current);
      await archive(base.key, memoryRaw, database, current);
    }
    const next = JSON.stringify({ schemaVersion: 1, key: base.key, storageRevision: base.storageRevision + 1,
      commitId: createSecureRandomUuid(), document: clean });
    assertCurrent(current);
    unconfirmed.set(receipt, next);
    let acknowledgementError: unknown;
    try { await database.kvCompareAndSet(STORY_WORKSPACE_NAMESPACE, base.key, base.raw, next); }
    catch (cause) { acknowledgementError = cause; }
    assertCurrent(current);
    const attempted = issue(base.key, next, database, receiptCurrent);
    let actual: string | null;
    try { actual = await database.kvGet(STORY_WORKSPACE_NAMESPACE, base.key); }
    catch (cause) {
      assertCurrent(current);
      throw new StoryStorageUnverifiedError(receipt, attempted, cause);
    }
    assertCurrent(current);
    if (actual === next) { unconfirmed.delete(receipt); return attempted; }
    if (acknowledgementError !== undefined) throw new StoryStorageUnverifiedError(receipt, attempted, acknowledgementError);
    if (actual !== base.raw) throw new StoryStorageConflictError(issue(base.key, actual, database, receiptCurrent));
    throw new StoryStorageUnverifiedError(receipt, attempted, new Error("스토리 저장 완료를 확인하지 못했습니다. 현재 편집을 보존했으며 다시 확인하기 전에는 저장됨으로 표시하지 않습니다."));
  }
  async function importLegacy(receipt: StoryStorageReceipt, memoryDocument: StoryWorkspaceDocument, extra: Guard = () => true) {
    const { database, current } = authority(receipt, extra);
    const legacy = options.readLegacy ?? readLegacyStoryWorkspaceKey;
    const raw = legacy(receipt.key);
    assertCurrent(current);
    if (raw === null) throw new Error("이 계정·문서의 이전 브라우저 초안이 없습니다.");
    // 손상된 이전 초안도 원문을 보존한다. 읽기 실패를 빈 문서로 바꾸지 않는다.
    await archive(receipt.key, raw, database, current);
    const document = parseStoryWorkspaceDocument(raw);
    assertCurrent(current);
    if (legacy(receipt.key) !== raw) throw new Error("이전 브라우저 초안이 읽는 동안 바뀌었습니다. 다시 확인해 주세요.");
    return save(document, receipt, current, { memoryDocument });
  }
  async function archiveDocument(receipt: StoryStorageReceipt, document: StoryWorkspaceDocument, extra: Guard = () => true): Promise<void> {
    const { database, current } = authority(receipt, extra);
    const raw = JSON.stringify(document);
    parseStoryWorkspaceDocument(raw);
    await archive(receipt.key, raw, database, current);
  }
  async function listRecovery(receipt: StoryStorageReceipt, afterKey?: string, extra: Guard = () => true) {
    const { database, current } = authority(receipt, extra);
    const prefix = JSON.stringify([receipt.key]).slice(0, -1) + ",";
    const rows = await database.kvList(STORY_RECOVERY_NAMESPACE, { prefix, limit: 20, afterKey });
    assertCurrent(current);
    const entries: StoryRecoveryEntry[] = rows.map((row) => {
      const entry = archiveSchema.parse(JSON.parse(row.value));
      if (entry.key !== receipt.key || row.key !== JSON.stringify([entry.key, sha256HexPortable(new TextEncoder().encode(entry.raw))])) {
        throw new Error("복구 원본의 계정·문서 또는 검증 값이 다릅니다.");
      }
      let document: StoryWorkspaceDocument | null = null;
      // 이전 초안과 내부 원고를 함께 보관한 형식이므로 출처 불명 연결은 복원하지 않는다.
      try { document = parseStoryWorkspaceDocument(entry.raw); }
      catch { try { document = parseEnvelope(entry.raw, receipt.key).document; } catch { /* 손상 원문은 내려받기만 허용한다. */ } }
      return { id: row.key, raw: entry.raw, document };
    });
    return { entries, nextCursor: rows.length === 20 ? rows.at(-1)?.key : undefined };
  }
  return { read, save, importLegacy, archiveDocument, listRecovery };
}

export const storyWorkspaceStorage = createStoryWorkspaceStorage();
