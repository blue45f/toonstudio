import type { StudioAsyncKeyValueStore } from "../../workspace/local-database";
import type { StudioOpfsAssetStore } from "../../storage/opfs-asset-store";
import {
  assertCreativeJobCurrent as active, CREATIVE_JOB_LIMITS, CREATIVE_JOB_NAMESPACE as NAMESPACE,
  creativeJobConflict, creativeJobHeadSchema, creativeJobReferences, creativeJobRevisionSchema, creativeJobScopeKey,
  corruptCreativeJobs, CreativeJobStorageError, creativeJobDigest, creativeJobLegacyChecked, jobText as t, validateCreativeJobRecords,
  type CreativeJobGuard, type CreativeJobHead, type CreativeJobRevision, type StoredCreativeJobRecord,
} from "./creative-job-storage-model";

export interface CreativeJobMetadataStore extends StudioAsyncKeyValueStore {
  compareAndSet(key: string, expected: string | null, next: string | null): Promise<boolean>;
}
export interface CreativeJobStorageDependencies {
  readonly metadata?: () => Promise<CreativeJobMetadataStore>;
  readonly assets?: () => Promise<StudioOpfsAssetStore>;
  readonly exclusive?: <T>(key: string, action: () => Promise<T>) => Promise<T>;
  readonly readLegacy?: (scope: string, guard: CreativeJobGuard) => Promise<unknown[] | null>;
}
interface Loaded {
  readonly raw: string | null;
  readonly head: CreativeJobHead | null;
  readonly value: CreativeJobRevision | null;
}
interface Mutation<T> {
  readonly records: readonly StoredCreativeJobRecord[];
  readonly result: T;
  readonly legacyImported?: boolean;
  readonly legacyChecked?: boolean;
  readonly legacySourceSignature?: string;
  readonly beforeCommit?: () => Promise<void>;
}
const headKey = (key: string) => "current:" + key;
const revisionKey = (key: string, revision: string) => "revision:" + key + ":" + revision;
async function acquireMetadata(): Promise<CreativeJobMetadataStore> {
  const runtime = await import("../../workspace/local-database-runtime");
  await runtime.resetFailedStudioLocalDatabaseOwnership();
  const { requireStudioAtomicKeyValueDatabase } = await import("../../storage/studio-local-conditional-writes");
  const database = requireStudioAtomicKeyValueDatabase(await runtime.acquireStudioLocalDatabase());
  const kv = database.asAsyncKeyValueStore(NAMESPACE);
  return { get: (key) => kv.get(key), set: (key, value) => kv.set(key, value), delete: (key) => kv.delete(key),
    compareAndSet: (key, expected, next) => database.kvCompareAndSet(NAMESPACE, key, expected, next) };
}
async function verifiedAtomicWrite(kv: CreativeJobMetadataStore, key: string, expected: string | null, next: string): Promise<void> {
  let accepted: boolean;
  try { accepted = await kv.compareAndSet(key, expected, next); }
  catch (cause) { if (await kv.get(key) !== next) throw cause; accepted = true; }
  const actual = await kv.get(key);
  if (!accepted && actual !== next) throw creativeJobConflict();
  if (actual !== next) throw new CreativeJobStorageError("unverified", t("저장 결과를 다시 읽어 확인하지 못했어요.", "The saved result could not be verified by reading it back."));
}
async function loaded(kv: CreativeJobMetadataStore, scope: string, key: string, guard: CreativeJobGuard): Promise<Loaded> {
  const raw = await kv.get(headKey(key)); active(guard);
  if (raw === null) return { raw, head: null, value: null };
  try {
    if (raw.length > 4096) throw corruptCreativeJobs();
    const head = creativeJobHeadSchema.parse(JSON.parse(raw));
    if (head.scope !== scope || head.revision === head.previousRevision) throw corruptCreativeJobs();
    const record = await kv.get(revisionKey(key, head.revision)); active(guard);
    if (!record || record.length > CREATIVE_JOB_LIMITS.metadataCharacters || await creativeJobDigest(new TextEncoder().encode(record)) !== head.digest) throw corruptCreativeJobs();
    const value = creativeJobRevisionSchema.parse(JSON.parse(record));
    if (value.scope !== scope || value.revision !== head.revision) throw corruptCreativeJobs();
    validateCreativeJobRecords(value.jobs); active(guard); return { raw, head, value };
  } catch (cause) { active(guard); if (cause instanceof CreativeJobStorageError) throw cause; throw corruptCreativeJobs(); }
}
async function pin(cas: StudioOpfsAssetStore, owner: string, hashes: readonly string[]): Promise<void> {
  try { await cas.setOwnerRefs(owner, hashes); }
  catch (cause) { const actual = new Set<string>(await cas.ownerRefs(owner)); if (actual.size !== hashes.length || hashes.some((hash) => !actual.has(hash))) throw cause; }
  const actual = new Set<string>(await cas.ownerRefs(owner));
  if (actual.size !== hashes.length || hashes.some((hash) => !actual.has(hash))) throw new CreativeJobStorageError("unverified", t("원본 보관 상태를 확인하지 못했어요.", "The original assets could not be pinned."));
}

/** 목록에는 메타데이터만 읽고, 입력·결과 파일은 명시적으로 열 때만 CAS에서 복원한다. */
export function createCreativeJobStorage(deps: CreativeJobStorageDependencies = {}) {
  const metadata = deps.metadata ?? acquireMetadata;
  const assets = deps.assets ?? (async () => (await import("../../assets/asset-library-sqlite-opfs-repository")).acquireProductStudioAssetCasStore());
  const exclusive = deps.exclusive ?? (<T>(key: string, action: () => Promise<T>): Promise<T> => {
    if (typeof navigator === "undefined" || !navigator.locks) throw new CreativeJobStorageError("unsupported", t("안전한 작업 저장 잠금을 사용할 수 없어요. 최신 브라우저에서 다시 열어 주세요.", "Safe job storage locks are unavailable. Reopen this in a current browser."));
    return navigator.locks.request(NAMESPACE + ":" + key, action);
  });
  const cleanupPending = new Set<string>();
  return {
    assets,
    cleanupPending(scope: string) { return cleanupPending.has(creativeJobScopeKey(scope)); },
    readLegacy: deps.readLegacy ?? (async (scope: string, guard: CreativeJobGuard) => (await import("./creative-job-legacy-reader")).readLegacyCreativeJobs(scope, guard)),
    async read<T>(scope: string, guard: CreativeJobGuard, action: (value: CreativeJobRevision | null, cas: () => Promise<StudioOpfsAssetStore>) => Promise<T>): Promise<T> {
      const key = creativeJobScopeKey(scope); active(guard);
      return exclusive(key, async () => {
        active(guard); const kv = await metadata(); active(guard);
        const before = await loaded(kv, scope, key, guard);
        const result = await action(before.value, assets); active(guard); return result;
      });
    },
    async mutate<T>(scope: string, guard: CreativeJobGuard,
      action: (value: CreativeJobRevision | null, cas: () => Promise<StudioOpfsAssetStore>) => Promise<Mutation<T>>): Promise<T> {
      const key = creativeJobScopeKey(scope); active(guard);
      return exclusive(key, async () => {
        active(guard); const kv = await metadata(); active(guard);
        const before = await loaded(kv, scope, key, guard);
        const mutation = await action(before.value, assets); active(guard);
        if (mutation.legacyChecked === undefined && (mutation.records === before.value?.jobs || !before.value && mutation.records.length === 0 && mutation.legacyImported === undefined)) return mutation.result;
        validateCreativeJobRecords(mutation.records);
        const cas = await assets(); active(guard);
        const previousHashes = new Set(creativeJobReferences(before.value?.jobs ?? []).map((ref) => ref.hash));
        const nextReferences = creativeJobReferences(mutation.records);
        const retained = [...new Set([...nextReferences.map((ref) => ref.hash), ...previousHashes])];
        const owner = NAMESPACE + ":" + key;
        const allPins = [...new Set([...await cas.ownerRefs(owner), ...retained])]; active(guard);
        await pin(cas, owner, allPins); active(guard);
        // put의 검증 이후 pin 전까지 sweep될 수 있다. 보호를 확정한 뒤 새 원본만 다시 검증한다.
        const additions = new Map(nextReferences.filter((ref) => !previousHashes.has(ref.hash)).map((ref) => [ref.hash, ref]));
        for (const ref of additions.values()) {
          const bytes = await cas.get(ref.hash, { verify: true }); active(guard);
          if (!bytes || bytes.byteLength !== ref.bytes) throw corruptCreativeJobs();
        }
        const revision = crypto.randomUUID();
        const value = creativeJobRevisionSchema.parse({ schemaVersion: 1, scope, revision, savedAt: new Date().toISOString(),
          legacyImported: mutation.legacyImported ?? before.value?.legacyImported ?? false,
          legacyChecked: mutation.legacyChecked ?? creativeJobLegacyChecked(before.value),
          legacySourceSignature: mutation.legacySourceSignature ?? before.value?.legacySourceSignature, jobs: mutation.records });
        const record = JSON.stringify(value);
        if (record.length > CREATIVE_JOB_LIMITS.metadataCharacters) throw corruptCreativeJobs();
        active(guard);
        await verifiedAtomicWrite(kv, revisionKey(key, revision), null, record); active(guard);
        const head: CreativeJobHead = { schemaVersion: 1, scope, revision, digest: await creativeJobDigest(new TextEncoder().encode(record)),
          ...(before.head ? { previousRevision: before.head.revision } : {}) };
        await mutation.beforeCommit?.(); active(guard);
        // 최종 권한 검사 뒤 원자적 포인터 변경이 커밋 지점이다. 확인 이후의 정리 실패로 재접수를 유도하지 않는다.
        const committedHead = JSON.stringify(head);
        await verifiedAtomicWrite(kv, headKey(key), before.raw, committedHead);
        try {
          // 잠금 계약을 따르지 않는 외부 writer도 이후 head를 만들었으면 그 원본 참조를 줄이지 않는다.
          if (await kv.get(headKey(key)) !== committedHead) { cleanupPending.add(key); return mutation.result; }
          await pin(cas, owner, retained);
          if (before.head?.previousRevision) {
            if (await kv.get(headKey(key)) !== committedHead) { cleanupPending.add(key); return mutation.result; }
            await kv.delete(revisionKey(key, before.head.previousRevision));
          }
          cleanupPending.delete(key);
        } catch { cleanupPending.add(key); }
        return mutation.result;
      });
    },
  };
}
