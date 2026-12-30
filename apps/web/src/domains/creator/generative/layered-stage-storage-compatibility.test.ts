import { afterEach, describe, expect, it, vi } from "vitest";

import { useApp } from "@/shared/lib/store";
import { createStudioProductAssetCasStore } from "../storage/studio-asset-cas-runtime";
import { createStudioOpfsAssetStore } from "../storage/opfs-asset-store";
import { createStudioOpfsMemoryFileSystem } from "../wasm64/core-runtime/studio-opfs-filesystem";
import { requireStudioEnumerableKeyValueDatabase } from "../storage/studio-local-conditional-writes";
import { StudioLocalDatabaseCommitOutcomeUnknownError } from "../workspace/local-database-commit-outcome";
import { createInitialWorkbenchState, type WorkbenchDocumentState } from "./layered-stage-canvas-engine";
import { encodeWorkbenchSnapshot } from "./layered-stage-document-snapshot";
import { createLayeredStageSqliteStorage, WorkbenchStorageCompatibilityConflictError } from "./layered-stage-sqlite-storage";
import { workbenchStorageKey } from "./layered-stage-storage-and-psd";
import { LAYERED_WORKBENCH_NAMESPACE } from "./layered-stage-storage-authority";
import { ALTERNATE_WORKBENCH_NAMESPACE, readStoredWorkbench } from "./layered-stage-storage-manifest";
import { archiveWorkbenchRaw, LAYERED_RECOVERY_NAMESPACE, type LayeredStageStorageDatabase } from "./layered-stage-storage-recovery";
import { layeredTestAssets, layeredTestDatabase, layeredTestFiles } from "./__tests__/layered-stage-storage-fixture";

const actor = "actor-a";
const documentId = "local-layered-document";
const key = () => workbenchStorageKey(actor, documentId);
const savedAt = "2026-12-09T12:00:00.000Z";
const recipe = { templateId: "controlnet-ipadapter-hybrid", seed: 17, checkpointName: "toon.safetensors",
  controlNetName: "lineart", guideImageName: "guide.png", faceReferenceImageName: "", wanUnetName: "",
  promptFingerprint: "cut-7", imageContentHash: "0123456789abcdef", capturedAtIso: savedAt } as const;
afterEach(() => vi.restoreAllMocks());

function artwork(red = 17): WorkbenchDocumentState {
  const initial = createInitialWorkbenchState(1, 1);
  const raster = initial.layers.find((layer) => layer.kind === "raster");
  if (!raster) throw new Error("raster fixture required");
  return { ...initial, title: `원고 ${red}`, activeLayerId: raster.id,
    layers: [{ ...raster, rgba: Uint8Array.of(red, 27, 133, 255), opacity: 0.75, x: -1, y: 2 }],
    layerRecipes: { [raster.id]: recipe } };
}

function repository() {
  const database = layeredTestDatabase();
  const port: LayeredStageStorageDatabase = {
    kvGet: (namespace, id) => database.kvGet(namespace, id),
    kvCompareAndSet: (namespace, id, expected, next) => database.kvCompareAndSet(namespace, id, expected, next),
    kvList: (namespace, options) => requireStudioEnumerableKeyValueDatabase(database).kvList(namespace, options),
  };
  const queues = new Map<string, Promise<unknown>>();
  const storage = createLayeredStageSqliteStorage({ acquireDatabase: async () => port, acquireAssets: async () => layeredTestAssets(),
    runExclusive: (id, work) => {
      const next = (queues.get(id) ?? Promise.resolve()).catch(() => undefined).then(work);
      queues.set(id, next.catch(() => undefined));
      return next;
    } });
  return { storage, port, database };
}

async function seedSnapshot(state = artwork(), actorId: string | null = actor) {
  const document = { ...state, storageRevision: crypto.randomUUID(), lastSavedAtIso: savedAt };
  const bytes = encodeWorkbenchSnapshot(document, savedAt);
  const assets = layeredTestAssets();
  const { ref } = await assets.put(bytes, { codec: "identity" });
  const sourceKey = workbenchStorageKey(actorId, state.documentId);
  const raw = JSON.stringify({ version: 1, documentId: state.documentId, storageRevision: document.storageRevision,
    savedAtIso: savedAt, hash: ref.hash, bytes: bytes.byteLength });
  await assets.setOwnerRefs(`${ALTERNATE_WORKBENCH_NAMESPACE}:${sourceKey}`, [ref.hash]);
  await layeredTestDatabase().kvSet(ALTERNATE_WORKBENCH_NAMESPACE, sourceKey, raw);
  return { raw, document, hash: ref.hash, bytes };
}

function red(document: WorkbenchDocumentState | null) {
  const layer = document?.layers[0];
  return layer?.kind === "raster" ? layer.rgba[0] : null;
}

describe("서로 다른 레이어 원고 저장 구조의 보존 통합", () => {
  it("공유 제품 CAS에서도 손상된 원문과 원본 owner의 보호 기록을 살린다", async () => {
    const { port } = repository();
    const fs = createStudioOpfsMemoryFileSystem();
    const damagedHash = `sha256:${"f".repeat(64)}`;
    const originalOwner = `${LAYERED_WORKBENCH_NAMESPACE}:${key()}`;
    await createStudioOpfsAssetStore({ fs }).setOwnerRefs(originalOwner, [damagedHash]);
    const assets = createStudioProductAssetCasStore({
      fs,
      lockManager: { request: (_name, _options, task) => task() },
    });
    const raw = '{"future-format":"보존할 원문"}';
    const recovery = await archiveWorkbenchRaw(port, assets, actor, documentId, LAYERED_WORKBENCH_NAMESPACE, raw);
    expect(recovery.sourceRaw).toBe(raw);
    expect(await assets.ownerRefs(originalOwner)).toEqual([damagedHash]);
    expect(await assets.ownerRefs(recovery.id)).toEqual([damagedHash]);
  });

  it("레이어별 SQLite 원고만 있으면 내용과 원문을 변경하지 않고 읽는다", async () => {
    const { storage, database } = repository();
    await storage.save(artwork(), actor, null);
    const original = await database.kvGet(LAYERED_WORKBENCH_NAMESPACE, key());
    expect(red(await storage.load(actor, documentId))).toBe(17);
    expect(await database.kvGet(LAYERED_WORKBENCH_NAMESPACE, key())).toBe(original);
    expect((await storage.listRecovery(actor, documentId)).candidates).toHaveLength(1);
  });

  it("전체 스냅샷만 있으면 원본을 보존하고 원자적으로 연결하며 재시도·재저장·GC 뒤에도 복원된다", async () => {
    const { storage, database } = repository();
    const source = await seedSnapshot();
    const adopted = await storage.load(actor, documentId);
    expect(adopted).toMatchObject({ title: source.document.title, layers: source.document.layers, layerRecipes: source.document.layerRecipes });
    expect(await database.kvGet(ALTERNATE_WORKBENCH_NAMESPACE, key())).toBe(source.raw);
    const before = await storage.listRecovery(actor, documentId);
    expect(before.candidates.filter((candidate) => candidate.recordNamespace === LAYERED_RECOVERY_NAMESPACE)).toHaveLength(1);
    expect(red(await storage.load(actor, documentId))).toBe(17);
    expect((await storage.listRecovery(actor, documentId)).candidates).toHaveLength(before.candidates.length);
    await storage.save(artwork(29), actor, adopted?.storageRevision ?? null);
    // 구형 writer가 자신의 이전 참조를 정리해도 이관 복구본의 독립 owner가 살아 있다.
    await layeredTestAssets().setOwnerRefs(`${ALTERNATE_WORKBENCH_NAMESPACE}:${key()}`, []);
    await layeredTestAssets().sweep({ graceMs: 0 });
    expect(await layeredTestAssets().get(source.hash, { verify: true })).toEqual(source.bytes);
    expect(red(await readStoredWorkbench(ALTERNATE_WORKBENCH_NAMESPACE, source.raw, actor, documentId, layeredTestAssets()))).toBe(17);
    expect(red(await storage.load(actor, documentId))).toBe(29);
  });

  it("같은 ID의 다른 두 원고는 자동 선택하지 않고 확인 복구 뒤에도 두 원본과 미저장 편집을 유지한다", async () => {
    const { storage, database } = repository();
    const first = await storage.save(artwork(17), actor, null);
    const original = await database.kvGet(LAYERED_WORKBENCH_NAMESPACE, key());
    if (!original) throw new Error("canonical required");
    const alternate = await seedSnapshot(artwork(23));
    await expect(storage.load(actor, documentId)).rejects.toBeInstanceOf(WorkbenchStorageCompatibilityConflictError);
    await expect(storage.save(artwork(42), actor, first.storageRevision)).rejects.toBeInstanceOf(WorkbenchStorageCompatibilityConflictError);
    expect(await database.kvGet(LAYERED_WORKBENCH_NAMESPACE, key())).toBe(original);
    const candidates = (await storage.listRecovery(actor, documentId)).candidates;
    const selected = candidates.find((candidate) => candidate.sourceNamespace === ALTERNATE_WORKBENCH_NAMESPACE);
    if (!selected) throw new Error("alternate required");
    const preview = await storage.previewRecovery(selected, actor, documentId);
    const restored = await storage.restoreRecovery(preview, actor, {}, artwork(91));
    expect(red(restored.document)).toBe(23);
    expect(await database.kvGet(ALTERNATE_WORKBENCH_NAMESPACE, key())).toBe(alternate.raw);
    await layeredTestAssets().sweep({ graceMs: 0 });
    expect(red(await readStoredWorkbench(LAYERED_WORKBENCH_NAMESPACE, original, actor, documentId, layeredTestAssets()))).toBe(17);
    const recovery = (await storage.listRecovery(actor, documentId)).candidates.filter((candidate) => candidate.recordNamespace === LAYERED_RECOVERY_NAMESPACE);
    expect(recovery).toHaveLength(3);
    const recoveredPixels = await Promise.all(recovery.map(async (candidate) => red((await storage.previewRecovery(candidate, actor, documentId)).document)));
    expect(recoveredPixels.sort((a, b) => (a ?? 0) - (b ?? 0))).toEqual([17, 23, 91]);
    expect(red(await storage.load(actor, documentId))).toBe(23);
  });

  it("내용이 같은 두 형식은 서로 다른 revision·시각을 비교하지 않고 원본을 보존한 채 연결한다", async () => {
    const { storage, database } = repository();
    const saved = await storage.save(artwork(), actor, null);
    const original = await database.kvGet(LAYERED_WORKBENCH_NAMESPACE, key());
    const source = await seedSnapshot();
    const restored = await storage.load(actor, documentId);
    expect(restored?.storageRevision).toBe(saved.storageRevision);
    expect(await database.kvGet(ALTERNATE_WORKBENCH_NAMESPACE, key())).toBe(source.raw);
    const candidates = (await storage.listRecovery(actor, documentId)).candidates;
    expect(candidates.some((candidate) => candidate.sourceRaw === original && candidate.recordNamespace === LAYERED_RECOVERY_NAMESPACE)).toBe(true);
  });

  it("가져오기 전 마지막 저장본·전체 스냅샷·미저장 편집을 각각 보존하고 교체와 GC 뒤에도 복구한다", async () => {
    const { storage, database } = repository();
    const alternate = await seedSnapshot(artwork(17));
    const adopted = await storage.load(actor, documentId);
    const current = await storage.save(artwork(29), actor, adopted?.storageRevision ?? null);
    const currentRaw = await database.kvGet(LAYERED_WORKBENCH_NAMESPACE, key());
    if (currentRaw === null) throw new Error("canonical required");
    await storage.archiveDocument(artwork(47), actor);
    await storage.save(artwork(61), actor, current.storageRevision);
    await layeredTestAssets().setOwnerRefs(`${ALTERNATE_WORKBENCH_NAMESPACE}:${key()}`, []);
    await layeredTestAssets().sweep({ graceMs: 0 });
    const archived = (await storage.listRecovery(actor, documentId)).candidates
      .filter((candidate) => candidate.recordNamespace === LAYERED_RECOVERY_NAMESPACE);
    expect(archived.some((candidate) => candidate.sourceRaw === currentRaw)).toBe(true);
    expect(archived.some((candidate) => candidate.sourceRaw === alternate.raw)).toBe(true);
    const pixels = await Promise.all(archived.map(async (candidate) =>
      red((await storage.previewRecovery(candidate, actor, documentId)).document)));
    expect(pixels.sort((a, b) => (a ?? 0) - (b ?? 0))).toEqual([17, 29, 47]);
    expect(red(await storage.load(actor, documentId))).toBe(61);
  });

  it("가져오기 전 마지막 저장본을 보존하지 못하면 원문과 OPFS 참조를 그대로 두고 교체 준비를 중단한다", async () => {
    const { storage, database, port } = repository();
    await storage.save(artwork(17), actor, null);
    const currentRaw = await database.kvGet(LAYERED_WORKBENCH_NAMESPACE, key());
    const refs = await layeredTestAssets().ownerRefs(`${LAYERED_WORKBENCH_NAMESPACE}:${key()}`);
    vi.spyOn(port, "kvCompareAndSet").mockRejectedValueOnce(new DOMException("full", "QuotaExceededError"));
    await expect(storage.archiveDocument(artwork(47), actor)).rejects.toThrow("full");
    expect(await database.kvGet(LAYERED_WORKBENCH_NAMESPACE, key())).toBe(currentRaw);
    expect(await layeredTestAssets().ownerRefs(`${LAYERED_WORKBENCH_NAMESPACE}:${key()}`)).toEqual(refs);
    expect(red(await storage.load(actor, documentId))).toBe(17);
    expect((await storage.listRecovery(actor, documentId)).candidates
      .filter((candidate) => candidate.recordNamespace === LAYERED_RECOVERY_NAMESPACE)).toHaveLength(0);
  });

  it("연결 뒤 구형 탭의 저장이 바뀌면 이전 지문과 비교해 다시 충돌을 표시한다", async () => {
    const { storage } = repository();
    await seedSnapshot();
    const adopted = await storage.load(actor, documentId);
    await seedSnapshot(artwork(42));
    await expect(storage.load(actor, documentId)).rejects.toBeInstanceOf(WorkbenchStorageCompatibilityConflictError);
    await expect(storage.save(artwork(52), actor, adopted?.storageRevision ?? null)).rejects.toBeInstanceOf(WorkbenchStorageCompatibilityConflictError);
  });

  it("복구 미리보기 뒤 원고가 바뀌면 현재 편집과 새 저장값을 덮어쓰지 않는다", async () => {
    const { storage, database } = repository();
    await storage.save(artwork(), actor, null);
    await seedSnapshot(artwork(23));
    const selected = (await storage.listRecovery(actor, documentId)).candidates[1];
    if (!selected) throw new Error("candidate required");
    const preview = await storage.previewRecovery(selected, actor, documentId);
    const newSource = await seedSnapshot(artwork(72));
    const before = await database.kvGet(LAYERED_WORKBENCH_NAMESPACE, key());
    await expect(storage.restoreRecovery(preview, actor, {}, artwork(99))).rejects.toThrow(/서로 다른/u);
    expect(await database.kvGet(LAYERED_WORKBENCH_NAMESPACE, key())).toBe(before);
    expect(await database.kvGet(ALTERNATE_WORKBENCH_NAMESPACE, key())).toBe(newSource.raw);
  });

  it.each(["{broken", JSON.stringify({ version: 999 }), JSON.stringify({ version: 1, documentId: "wrong" })])(
    "손상·미지원 스냅샷 정보를 빈 원고로 덮지 않는다: %s", async (raw) => {
      const { storage, database, port } = repository();
      await database.kvSet(ALTERNATE_WORKBENCH_NAMESPACE, key(), raw);
      const writes = vi.spyOn(port, "kvCompareAndSet");
      await expect(storage.load(actor, documentId)).rejects.toThrow();
      expect(await database.kvGet(ALTERNATE_WORKBENCH_NAMESPACE, key())).toBe(raw);
      expect(await database.kvGet(LAYERED_WORKBENCH_NAMESPACE, key())).toBeNull();
      expect(writes).not.toHaveBeenCalled();
      expect((await storage.listRecovery(actor, documentId)).candidates[0]?.sourceRaw).toBe(raw);
    });

  it("스냅샷 이미지가 누락되면 원본 manifest를 보존하고 정본을 발행하지 않는다", async () => {
    const { storage, database } = repository();
    const source = await seedSnapshot();
    const paths = await layeredTestFiles().list("blobs/");
    const path = paths[0];
    if (!path) throw new Error("blob path required");
    await layeredTestFiles().remove(path);
    await expect(storage.load(actor, documentId)).rejects.toThrow();
    expect(await database.kvGet(ALTERNATE_WORKBENCH_NAMESPACE, key())).toBe(source.raw);
    expect(await database.kvGet(LAYERED_WORKBENCH_NAMESPACE, key())).toBeNull();
  });

  it.each([false, true])("이관 정본 ACK 유실(commit=%s) 뒤 재시도는 원본과 복구 참조를 남긴다", async (committed) => {
    const { storage, database, port } = repository();
    const source = await seedSnapshot();
    let injected = false;
    vi.spyOn(port, "kvCompareAndSet").mockImplementation(async (namespace, id, expected, next) => {
      if (namespace === LAYERED_WORKBENCH_NAMESPACE && !injected) {
        injected = true;
        if (committed) await database.kvCompareAndSet(namespace, id, expected, next);
        throw new StudioLocalDatabaseCommitOutcomeUnknownError("kvCompareAndSet", new Error("lost ACK"));
      }
      return database.kvCompareAndSet(namespace, id, expected, next);
    });
    await expect(storage.load(actor, documentId)).rejects.toBeInstanceOf(StudioLocalDatabaseCommitOutcomeUnknownError);
    expect(await database.kvGet(ALTERNATE_WORKBENCH_NAMESPACE, key())).toBe(source.raw);
    expect(red(await storage.load(actor, documentId))).toBe(17);
    const archived = (await storage.listRecovery(actor, documentId)).candidates.filter((candidate) => candidate.recordNamespace === LAYERED_RECOVERY_NAMESPACE);
    expect(archived).toHaveLength(1);
    await layeredTestAssets().sweep({ graceMs: 0 });
    expect(await layeredTestAssets().get(source.hash, { verify: true })).toEqual(source.bytes);
  });

  it("두 동시 이관은 한 원고를 발행하고 원본 복구 행을 중복 생성하지 않는다", async () => {
    const { storage } = repository();
    await seedSnapshot();
    const [first, second] = await Promise.all([storage.load(actor, documentId), storage.load(actor, documentId)]);
    expect(first?.storageRevision).toBe(second?.storageRevision);
    expect((await storage.listRecovery(actor, documentId)).candidates.filter((candidate) => candidate.recordNamespace === LAYERED_RECOVERY_NAMESPACE)).toHaveLength(1);
  });

  it("owner 등록 전 sweep이 새 픽셀을 지우면 두 번째 검증이 정본 발행을 막는다", async () => {
    const { storage, database } = repository();
    const initial = await storage.save(artwork(), actor, null);
    const previous = await database.kvGet(LAYERED_WORKBENCH_NAMESPACE, key());
    const assets = layeredTestAssets();
    const setRefs = assets.setOwnerRefs.bind(assets);
    vi.spyOn(assets, "setOwnerRefs").mockImplementationOnce(async (owner, refs) => {
      await assets.sweep({ graceMs: 0 });
      return setRefs(owner, refs);
    });
    await expect(storage.save(artwork(62), actor, initial.storageRevision)).rejects.toThrow(/내구성/u);
    expect(await database.kvGet(LAYERED_WORKBENCH_NAMESPACE, key())).toBe(previous);
    expect(red(await storage.load(actor, documentId))).toBe(17);
  });

  it("원본을 보존하는 동안 계정이 바뀌면 자동 이관 발행을 중단한다", async () => {
    const { storage, database } = repository();
    await seedSnapshot();
    const assets = layeredTestAssets();
    const setRefs = assets.setOwnerRefs.bind(assets);
    vi.spyOn(assets, "setOwnerRefs").mockImplementationOnce(async (owner, refs) => {
      useApp.setState({ userId: "other-account", authGeneration: 1 });
      return setRefs(owner, refs);
    });
    await expect(storage.load(actor, documentId)).rejects.toThrow(/인증/u);
    expect(await database.kvGet(LAYERED_WORKBENCH_NAMESPACE, key())).toBeNull();
  });

  it("동일 문서 ID의 다른 계정·게스트와 복구 목록이 섞이지 않는다", async () => {
    const { storage } = repository();
    await seedSnapshot(artwork(17), actor);
    await seedSnapshot(artwork(23), null);
    await seedSnapshot(artwork(42), "guest");
    expect(await storage.load("actor-b", documentId)).toBeNull();
    expect((await storage.listRecovery("actor-b", documentId)).candidates).toHaveLength(0);
    expect(red(await storage.load(null, documentId))).toBe(23);
    expect(red(await storage.load("guest", documentId))).toBe(42);
    const foreign = (await storage.listRecovery(actor, documentId)).candidates[0];
    if (!foreign) throw new Error("candidate required");
    await expect(storage.previewRecovery(foreign, "actor-b", documentId)).rejects.toThrow(/범위/u);
  });

  it("손상된 복구 행이 있어도 정상 원고 선택과 손상 원문 다운로드를 숨기지 않는다", async () => {
    const { storage, database } = repository();
    await storage.save(artwork(), actor, null);
    const raw = '{"future-or-corrupt":"원문 그대로"';
    await database.kvSet(LAYERED_RECOVERY_NAMESPACE, JSON.stringify([actor, documentId, "corrupt"]), raw);
    const { candidates } = await storage.listRecovery(actor, documentId);
    expect(candidates).toHaveLength(2);
    const current = candidates[0];
    const damaged = candidates[1];
    if (!current || !damaged) throw new Error("candidates required");
    expect(red((await storage.previewRecovery(current, actor, documentId)).document)).toBe(17);
    expect(damaged.recordRaw).toBe(raw);
    await expect(storage.previewRecovery(damaged, actor, documentId)).rejects.toThrow();
  });

  it("원본 보존 도중 다른 writer가 스냅샷을 바꾸면 이관을 중단하고 두 스냅샷을 남긴다", async () => {
    const { storage, database } = repository();
    const source = await seedSnapshot();
    const assets = layeredTestAssets();
    const setRefs = assets.setOwnerRefs.bind(assets);
    let nextRaw = "";
    vi.spyOn(assets, "setOwnerRefs").mockImplementationOnce(async (owner, refs) => {
      const next = await seedSnapshot(artwork(47));
      nextRaw = next.raw;
      return setRefs(owner, refs);
    });
    await expect(storage.load(actor, documentId)).rejects.toBeInstanceOf(WorkbenchStorageCompatibilityConflictError);
    expect(await database.kvGet(LAYERED_WORKBENCH_NAMESPACE, key())).toBeNull();
    expect(await database.kvGet(ALTERNATE_WORKBENCH_NAMESPACE, key())).toBe(nextRaw);
    await assets.sweep({ graceMs: 0 });
    expect(await assets.get(source.hash, { verify: true })).toEqual(source.bytes);
    expect((await storage.listRecovery(actor, documentId)).candidates.some((candidate) => candidate.sourceRaw === source.raw)).toBe(true);
  });

  it("이관의 대상 CAS가 거절되면 원본·복구본을 유지하고 다음 시도에서 중복 없이 연결한다", async () => {
    const { storage, database, port } = repository();
    const source = await seedSnapshot();
    let refused = false;
    vi.spyOn(port, "kvCompareAndSet").mockImplementation(async (namespace, id, expected, next) => {
      if (namespace === LAYERED_WORKBENCH_NAMESPACE && !refused) { refused = true; return false; }
      return database.kvCompareAndSet(namespace, id, expected, next);
    });
    await expect(storage.load(actor, documentId)).rejects.toThrow(/다른 탭/u);
    expect(await database.kvGet(ALTERNATE_WORKBENCH_NAMESPACE, key())).toBe(source.raw);
    expect(await database.kvGet(LAYERED_WORKBENCH_NAMESPACE, key())).toBeNull();
    expect(red(await storage.load(actor, documentId))).toBe(17);
    expect((await storage.listRecovery(actor, documentId)).candidates.filter((candidate) => candidate.recordNamespace === LAYERED_RECOVERY_NAMESPACE)).toHaveLength(1);
  });
});
