import type { StudioOpfsAssetStore } from "../storage/opfs-asset-store";
import type { WorkbenchDocumentState } from "./layered-stage-canvas-engine";
import { deserializeWorkbench, serializeWorkbench, workbenchStorageKey } from "./layered-stage-storage-and-psd";
import {
  acquireLayeredStageAssets, acquireLayeredStageDatabase, captureLayeredStageStorageGuard, LAYERED_WORKBENCH_NAMESPACE,
  withLayeredStageStorageLock, WorkbenchStorageConflictError, type LayeredStageStorageGuard,
} from "./layered-stage-storage-authority";
import {
  ALTERNATE_WORKBENCH_NAMESPACE, layeredStageManifestHashes, readLayeredStageManifest, readStoredWorkbench,
  sameWorkbenchContent, workbenchSourceFingerprint,
} from "./layered-stage-storage-manifest";
import {
  archiveWorkbenchDocument, archiveWorkbenchRaw, assertWorkbenchRecoverySource, listWorkbenchRecovery,
  type LayeredStageRecoveryCandidate, type LayeredStageRecoveryPreview, type LayeredStageStorageDatabase,
} from "./layered-stage-storage-recovery";

export class WorkbenchStorageCompatibilityConflictError extends WorkbenchStorageConflictError {
  constructor() {
    super();
    this.name = "WorkbenchStorageCompatibilityConflictError";
    this.message = "서로 다른 저장 방식의 원고가 있어 자동 저장을 멈췄어요. 원고 복구 목록에서 내용을 확인하고 사용할 사본을 선택해 주세요. 두 원본은 보존돼요.";
  }
}

export interface LayeredStageSqliteStorageOptions {
  readonly acquireDatabase?: () => Promise<LayeredStageStorageDatabase>;
  readonly acquireAssets?: () => Promise<StudioOpfsAssetStore>;
  readonly runExclusive?: <T>(key: string, work: () => Promise<T>) => Promise<T>;
}

/** 정본은 SQLite 원자 CAS로 확정하고, 다른 형식의 원문·픽셀은 독립적인 복구 참조로 보존한다. */
export function createLayeredStageSqliteStorage(options: LayeredStageSqliteStorageOptions = {}) {
  const acquireDatabase = options.acquireDatabase ?? acquireLayeredStageDatabase;
  const acquireAssets = options.acquireAssets ?? acquireLayeredStageAssets;
  const exclusive = options.runExclusive ?? withLayeredStageStorageLock;
  const capture = (state: WorkbenchDocumentState) => deserializeWorkbench(serializeWorkbench(state, new Date().toISOString()));
  const readPair = async (database: LayeredStageStorageDatabase, key: string) => ({
    currentRaw: await database.kvGet(LAYERED_WORKBENCH_NAMESPACE, key),
    alternateRaw: await database.kvGet(ALTERNATE_WORKBENCH_NAMESPACE, key),
  });
  const assertPair = async (database: LayeredStageStorageDatabase, key: string, pair: { currentRaw: string | null; alternateRaw: string | null }) => {
    const current = await readPair(database, key);
    if (current.currentRaw !== pair.currentRaw || current.alternateRaw !== pair.alternateRaw) throw new WorkbenchStorageCompatibilityConflictError();
  };

  async function publish(snapshot: WorkbenchDocumentState, actorId: string | null, database: LayeredStageStorageDatabase,
    assets: StudioOpfsAssetStore, pair: { currentRaw: string | null; alternateRaw: string | null },
    guard: LayeredStageStorageGuard) {
    const key = workbenchStorageKey(actorId, snapshot.documentId);
    const savedAtIso = new Date().toISOString();
    const storageRevision = crypto.randomUUID();
    const layers = [];
    const nextRefs: { hash: string; bytes: number }[] = [];
    for (const layer of snapshot.layers) {
      if (layer.kind === "folder") { layers.push(layer); continue; }
      guard.assertCurrent?.();
      const { rgba, ...metadata } = layer;
      const result = await assets.put(rgba, { codec: "identity", mime: "application/x-toonstudio-rgba" });
      const verified = await assets.get(result.ref.hash, { verify: true });
      if (result.ref.bytes !== rgba.byteLength || !verified || verified.byteLength !== rgba.byteLength) {
        throw new Error("원고 픽셀 저장을 확인하지 못했어요.");
      }
      const rgbaRef = { hash: result.ref.hash, bytes: result.ref.bytes };
      layers.push({ ...metadata, rgbaRef });
      nextRefs.push(rgbaRef);
    }
    const compatibilityFingerprint = pair.alternateRaw === null ? undefined : await workbenchSourceFingerprint(pair.alternateRaw);
    const nextRaw = JSON.stringify({ version: 3, actorId, documentId: snapshot.documentId,
      ...(compatibilityFingerprint ? { compatibilityFingerprint } : {}),
      payload: { ...snapshot, version: 2, storageRevision, lastSavedAtIso: savedAtIso, layers } });
    readLayeredStageManifest(nextRaw, actorId, snapshot.documentId);
    const owner = `${LAYERED_WORKBENCH_NAMESPACE}:${key}`;
    let previousHashes: string[] = [];
    if (pair.currentRaw !== null) {
      try { previousHashes = layeredStageManifestHashes(readLayeredStageManifest(pair.currentRaw, actorId, snapshot.documentId)); }
      catch { /* 명시적 복구는 이미 보존한 손상 원문도 교체할 수 있다. 기존 owner 참조는 아래에서 유지한다. */ }
    }
    guard.assertCurrent?.();
    await assets.setOwnerRefs(owner, [...new Set([...previousHashes, ...await assets.ownerRefs(owner), ...nextRefs.map((ref) => ref.hash)])]);
    // put 이후, owner 등록 이전의 GC 경합도 닫는다. 등록한 자산은 이후 sweep의 대상이 아니다.
    for (const ref of nextRefs) {
      const bytes = await assets.get(ref.hash, { verify: true });
      if (!bytes || bytes.byteLength !== ref.bytes) throw new Error("원고 픽셀의 내구성을 확인하지 못해 기존 원고를 보존했어요.");
    }
    await assertPair(database, key, pair);
    guard.assertCurrent?.();
    if (!await database.kvCompareAndSet(LAYERED_WORKBENCH_NAMESPACE, key, pair.currentRaw, nextRaw)) throw new WorkbenchStorageConflictError();
    // ACK 전에는 원본·신규 참조를 유지한다. 정리 실패는 안전한 여분 참조다.
    await assets.setOwnerRefs(owner, [...new Set(nextRefs.map((ref) => ref.hash))]).catch(() => undefined);
    return { savedAtIso, storageRevision };
  }

  return {
    async load(actorId: string | null, documentId: string, guard: LayeredStageStorageGuard = captureLayeredStageStorageGuard()): Promise<WorkbenchDocumentState | null> {
      guard.assertCurrent?.();
      const database = await acquireDatabase();
      const key = workbenchStorageKey(actorId, documentId);
      const initial = await readPair(database, key);
      if (initial.alternateRaw === null) {
        if (initial.currentRaw === null) return null;
        if (readLayeredStageManifest(initial.currentRaw, actorId, documentId).compatibilityFingerprint) throw new WorkbenchStorageCompatibilityConflictError();
        return readStoredWorkbench(LAYERED_WORKBENCH_NAMESPACE, initial.currentRaw, actorId, documentId, await acquireAssets());
      }
      return exclusive(key, async () => {
        const pair = await readPair(database, key);
        if (pair.alternateRaw === null) throw new WorkbenchStorageCompatibilityConflictError();
        const assets = await acquireAssets();
        const fingerprint = await workbenchSourceFingerprint(pair.alternateRaw);
        if (pair.currentRaw !== null) {
          const manifest = readLayeredStageManifest(pair.currentRaw, actorId, documentId);
          const document = await readStoredWorkbench(LAYERED_WORKBENCH_NAMESPACE, pair.currentRaw, actorId, documentId, assets);
          if (manifest.compatibilityFingerprint === fingerprint) return document;
          if (manifest.compatibilityFingerprint) throw new WorkbenchStorageCompatibilityConflictError();
          const alternate = await readStoredWorkbench(ALTERNATE_WORKBENCH_NAMESPACE, pair.alternateRaw, actorId, documentId, assets);
          if (!sameWorkbenchContent(document, alternate)) throw new WorkbenchStorageCompatibilityConflictError();
          await archiveWorkbenchRaw(database, assets, actorId, documentId, LAYERED_WORKBENCH_NAMESPACE, pair.currentRaw, guard);
          await archiveWorkbenchRaw(database, assets, actorId, documentId, ALTERNATE_WORKBENCH_NAMESPACE, pair.alternateRaw, guard);
          await assertPair(database, key, pair);
          const nextRaw = JSON.stringify({ ...manifest, compatibilityFingerprint: fingerprint });
          guard.assertCurrent?.();
          if (!await database.kvCompareAndSet(LAYERED_WORKBENCH_NAMESPACE, key, pair.currentRaw, nextRaw)) throw new WorkbenchStorageConflictError();
          return document;
        }
        const document = await readStoredWorkbench(ALTERNATE_WORKBENCH_NAMESPACE, pair.alternateRaw, actorId, documentId, assets);
        await archiveWorkbenchRaw(database, assets, actorId, documentId, ALTERNATE_WORKBENCH_NAMESPACE, pair.alternateRaw, guard);
        const receipt = await publish(document, actorId, database, assets, pair, guard);
        return { ...document, storageRevision: receipt.storageRevision, lastSavedAtIso: receipt.savedAtIso };
      });
    },

    async save(state: WorkbenchDocumentState, actorId: string | null, expectedRevision: string | null,
      guard: LayeredStageStorageGuard = {}) {
      guard.assertCurrent?.();
      // 잠금·자산 저장을 기다리는 동안 원본 typed array나 레시피가 바뀌어도 영향을 받지 않는다.
      const snapshot = capture(state);
      const key = workbenchStorageKey(actorId, snapshot.documentId);
      return exclusive(key, async () => {
        guard.assertCurrent?.();
        const database = await acquireDatabase();
        const pair = await readPair(database, key);
        const previous = pair.currentRaw === null ? null : readLayeredStageManifest(pair.currentRaw, actorId, snapshot.documentId);
        if ((previous?.payload.storageRevision ?? null) !== expectedRevision) throw new WorkbenchStorageConflictError();
        const fingerprint = pair.alternateRaw === null ? undefined : await workbenchSourceFingerprint(pair.alternateRaw);
        if (previous?.compatibilityFingerprint !== fingerprint) throw new WorkbenchStorageCompatibilityConflictError();
        return publish(snapshot, actorId, database, await acquireAssets(), pair, guard);
      });
    },

    async listRecovery(actorId: string | null, documentId: string, afterKey?: string) {
      return listWorkbenchRecovery(await acquireDatabase(), actorId, documentId, afterKey);
    },

    async previewRecovery(candidate: LayeredStageRecoveryCandidate, actorId: string | null, documentId: string): Promise<LayeredStageRecoveryPreview> {
      const database = await acquireDatabase();
      const pair = await readPair(database, workbenchStorageKey(actorId, documentId));
      await assertWorkbenchRecoverySource(database, candidate, actorId, documentId);
      const document = await readStoredWorkbench(candidate.sourceNamespace, candidate.sourceRaw, actorId, documentId, await acquireAssets());
      await assertWorkbenchRecoverySource(database, candidate, actorId, documentId);
      await assertPair(database, workbenchStorageKey(actorId, documentId), pair);
      return { candidate, document, ...pair };
    },

    async archiveDocument(state: WorkbenchDocumentState, actorId: string | null, guard: LayeredStageStorageGuard = captureLayeredStageStorageGuard()) {
      guard.assertCurrent?.();
      const snapshot = capture(state);
      const key = workbenchStorageKey(actorId, snapshot.documentId);
      return exclusive(key, async () => {
        guard.assertCurrent?.();
        const database = await acquireDatabase();
        const assets = await acquireAssets();
        const pair = await readPair(database, key);
        // 가져오기 전에는 마지막 저장본과 미저장 편집이 다를 수 있으므로 양쪽을 따로 남긴다.
        if (pair.currentRaw !== null) await archiveWorkbenchRaw(database, assets, actorId, snapshot.documentId,
          LAYERED_WORKBENCH_NAMESPACE, pair.currentRaw, guard);
        if (pair.alternateRaw !== null) await archiveWorkbenchRaw(database, assets, actorId, snapshot.documentId,
          ALTERNATE_WORKBENCH_NAMESPACE, pair.alternateRaw, guard);
        const archived = await archiveWorkbenchDocument(database, assets, snapshot, actorId, guard);
        await assertPair(database, key, pair);
        guard.assertCurrent?.();
        return archived;
      });
    },

    async restoreRecovery(preview: LayeredStageRecoveryPreview, actorId: string | null,
      guard: LayeredStageStorageGuard = captureLayeredStageStorageGuard(), currentDocument?: WorkbenchDocumentState) {
      guard.assertCurrent?.();
      const documentId = preview.document.documentId;
      const currentSnapshot = currentDocument === undefined ? null : capture(currentDocument);
      if (currentSnapshot && currentSnapshot.documentId !== documentId) throw new Error("현재 편집과 복구 원고의 문서 범위가 달라요.");
      const key = workbenchStorageKey(actorId, documentId);
      return exclusive(key, async () => {
        const database = await acquireDatabase();
        const assets = await acquireAssets();
        await assertPair(database, key, preview);
        await assertWorkbenchRecoverySource(database, preview.candidate, actorId, documentId);
        // 미리보기 객체를 신뢰해 쓰지 않고 보존된 바이트를 다시 검증한다.
        const document = await readStoredWorkbench(preview.candidate.sourceNamespace, preview.candidate.sourceRaw, actorId, documentId, assets);
        if (preview.currentRaw !== null) await archiveWorkbenchRaw(database, assets, actorId, documentId, LAYERED_WORKBENCH_NAMESPACE, preview.currentRaw, guard);
        if (preview.alternateRaw !== null) await archiveWorkbenchRaw(database, assets, actorId, documentId, ALTERNATE_WORKBENCH_NAMESPACE, preview.alternateRaw, guard);
        if (currentSnapshot) await archiveWorkbenchDocument(database, assets, currentSnapshot, actorId, guard);
        await archiveWorkbenchRaw(database, assets, actorId, documentId, preview.candidate.sourceNamespace, preview.candidate.sourceRaw, guard);
        await assertWorkbenchRecoverySource(database, preview.candidate, actorId, documentId);
        const receipt = await publish(document, actorId, database, assets, preview, guard);
        return { ...receipt, document: { ...document, storageRevision: receipt.storageRevision, lastSavedAtIso: receipt.savedAtIso } };
      });
    },
  };
}

export const layeredStageSqliteStorage = createLayeredStageSqliteStorage();
