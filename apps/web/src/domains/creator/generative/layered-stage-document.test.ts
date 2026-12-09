import { layeredStagePersistence, resetLayeredStagePersistence, restoreLayeredStagePersistenceLocks } from "../../../../../../tests/fixtures/layered-stage-persistence";
import { IDBFactory, IDBObjectStore } from "fake-indexeddb";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { encodeLayeredPsdOrPsb } from "@toonstudio/studio-format-gateway/layered-psd-roundtrip";

import { createInitialWorkbenchState, paintStrokeOnLayer, validateWorkbenchLayers, type WorkbenchDocumentState, type WorkbenchLayer, type WorkbenchRasterLayer } from "./layered-stage-canvas-engine";
import { boundedDocumentHistory, MAX_CHARACTER_IMAGE_CHARS, validateCharacterImages } from "./layered-stage-document-memory";
import { expandLayerForStroke, insertGeneratedStageLayers, isLayerVisible, moveWorkbenchLayer } from "./layered-stage-layer-tree";
import { deserializeWorkbench, exportWorkbenchToLayeredPsd, importLayeredPsdIntoWorkbench, loadWorkbenchFromLocalDb, renderWorkbenchCompositeRgba, saveWorkbenchToLocalDb, serializeWorkbench, workbenchStorageKey } from "./layered-stage-storage-and-psd";
import { LAYERED_TEST_RIGHTS, layeredTestAsset } from "../../../../../../tests/fixtures/layered-stage";

vi.mock("../studio-local-database-runtime", async () => ({
  acquireStudioLocalDatabase: (await import("../../../../../../tests/fixtures/layered-stage-persistence")).acquireLayeredStageTestDatabase,
  retryFailedStudioLocalDatabaseOpen: async () => false,
}));
vi.mock("../studio-asset-library-sqlite-opfs-repository", async () => ({
  acquireProductStudioAssetCasStore: (await import("../../../../../../tests/fixtures/layered-stage-persistence")).acquireLayeredStageTestAssets,
}));

function raster(id: string, color: readonly number[], parentId: string | null = null): WorkbenchRasterLayer {
  return { id, name: id, kind: "raster", stage: "lineart", parentId, visible: true, opacity: 1,
    blendMode: "normal", x: 0, y: 0, width: 1, height: 1, rgba: Uint8Array.from(color),
    characterId: null, commercialRights: null };
}
function folder(id: string, visible = true): WorkbenchLayer {
  return { id, name: id, kind: "folder", stage: "sketch", parentId: null, visible, opacity: 0.5, blendMode: "normal" };
}
const savedAt = "2026-12-08T00:00:00.000Z";
beforeEach(() => vi.stubGlobal("indexedDB", new IDBFactory()));
afterEach(() => vi.unstubAllGlobals());

describe("레이어 원고의 순서·폴더·픽셀 보존", () => {
  it.each(["psd", "psb"] as const)("단계가 섞인 %s의 원래 순서, 숨김 폴더와 위치를 유지한다", (format) => {
    const initial = createInitialWorkbenchState(2, 2);
    const layers = [
      { ...raster("foreground", [0, 255, 0, 255]), x: 1 },
      folder("hidden-folder", false), raster("hidden-red", [255, 0, 0, 255], "hidden-folder"),
      { ...raster("background", [0, 0, 255, 255]), stage: "background" as const },
    ];
    const state = { ...initial, layers, activeLayerId: "foreground" };
    const imported = importLayeredPsdIntoWorkbench(initial, exportWorkbenchToLayeredPsd(state, format), "원고." + format);
    expect(imported.title).toBe("원고");
    expect(imported.layers.map((layer) => layer.name)).toEqual(layers.map((layer) => layer.name));
    const importedFolder = imported.layers.find((layer) => layer.kind === "folder");
    const hidden = imported.layers.find((layer) => layer.name === "hidden-red");
    expect(importedFolder?.visible).toBe(false);
    expect(importedFolder?.opacity).toBeCloseTo(0.5, 2);
    expect(hidden?.parentId).toBe(importedFolder?.id);
    expect(imported.layers[0]).toMatchObject({ kind: "raster", x: 1, y: 0, width: 1, height: 1 });
    expect(Array.from(renderWorkbenchCompositeRgba(imported).slice(0, 8))).toEqual([0, 0, 255, 255, 0, 255, 0, 255]);
  });

  it("빈 폴더만 있는 원고에 합성 래스터를 임의로 추가하지 않는다", () => {
    const bytes = encodeLayeredPsdOrPsb({ canvasWidth: 1, canvasHeight: 1, layers: [{
      kind: "folder", id: "empty", name: "빈 폴더", visible: false, opacity: 0.5, children: [],
    }] });
    const imported = importLayeredPsdIntoWorkbench(createInitialWorkbenchState(1, 1), bytes, "empty.psd");
    expect(imported.layers).toHaveLength(1);
    expect(imported.layers[0]?.kind).toBe("folder");
    expect(imported.activeLayerId).toBe(imported.layers[0]?.id);
  });

  it("폴더 이동은 자식 전체를 함께 옮기고 숨김 상태를 상속한다", () => {
    const layers = [folder("first", false), raster("child", [0, 0, 0, 255], "first"), raster("sibling", [0, 0, 255, 255])];
    expect(moveWorkbenchLayer(layers, 0, 1).map((layer) => layer.id)).toEqual(["sibling", "first", "child"]);
    const child = layers[1];
    if (!child) throw new Error("missing fixture");
    expect(isLayerVisible(child, layers)).toBe(false);
    expect(() => validateWorkbenchLayers([layers[2], layers[1], layers[0]].filter((layer): layer is WorkbenchLayer => layer !== undefined))).toThrow(/폴더/u);
  });

  it("같은 서버 이미지 영수증을 다시 적용해도 레이어를 복제하지 않는다", () => {
    const initial = createInitialWorkbenchState(1, 1);
    const delivered = { ...raster("delivered", [255, 0, 0, 255]), sourceAssetId: "real-asset" };
    const once = insertGeneratedStageLayers(initial.layers, [delivered]);
    expect(insertGeneratedStageLayers(once, [delivered])).toHaveLength(initial.layers.length + 1);
  });

  it("잘린 래스터를 획이 닿는 범위로 확장하며 원래 픽셀을 유지한다", () => {
    const original = { ...raster("cropped", [255, 0, 0, 255]), x: 3, y: 3 };
    const expanded = expandLayerForStroke(original, [{ x: 1, y: 1, widthPx: 1 }], 8, 8);
    expect(expanded).toMatchObject({ x: 0, y: 0, width: 4, height: 4 });
    expect(Array.from(expanded.rgba.slice((3 * 4 + 3) * 4))).toEqual([255, 0, 0, 255]);
    expect(original.rgba).toEqual(Uint8Array.from([255, 0, 0, 255]));
  });

  it("검은색 50% 획이 중첩 샘플에도 50%를 지키고 지우개도 설정값을 따른다", () => {
    const blank = raster("ink", [0, 0, 0, 0]);
    const stroke = [{ x: 0.5, y: 0.5, widthPx: 4 }, { x: 0.5, y: 0.5, widthPx: 4 }];
    const painted = paintStrokeOnLayer(blank, stroke, { tool: "ink-pen", colorHex: "#000000", opacityPercent: 50 });
    expect(Array.from(painted.rgba)).toEqual([0, 0, 0, 128]);
    expect(Array.from(blank.rgba)).toEqual([0, 0, 0, 0]);
    const erased = paintStrokeOnLayer(painted, stroke, { tool: "eraser", colorHex: "#ffffff", opacityPercent: 50 });
    expect(Array.from(erased.rgba)).toEqual([0, 0, 0, 64]);
  });
});

describe("계정별 저장과 손상·메모리 방어", () => {
  it("계정·게스트 저장 키가 충돌하지 않고 다른 원고를 읽지 않는다", async () => {
    const a = { ...createInitialWorkbenchState(2, 2), title: "비공개 원고 A" };
    const b = { ...a, title: "비공개 원고 B" };
    await saveWorkbenchToLocalDb(a, "actor-a");
    await saveWorkbenchToLocalDb(b, "actor-b");
    expect((await loadWorkbenchFromLocalDb("actor-a"))?.title).toBe(a.title);
    expect((await loadWorkbenchFromLocalDb("actor-b"))?.title).toBe(b.title);
    expect(await loadWorkbenchFromLocalDb(null)).toBeNull();
    expect(workbenchStorageKey(null)).not.toBe(workbenchStorageKey("null"));
  });

  it("직렬화 시 픽셀 버퍼를 복사하고 손상된 길이를 복원하지 않는다", () => {
    const doc = createInitialWorkbenchState(2, 2);
    const raw = serializeWorkbench(doc, savedAt);
    const restored = deserializeWorkbench(raw);
    const original = doc.layers.find((layer) => layer.kind === "raster");
    const copy = restored.layers.find((layer) => layer.kind === "raster");
    if (original?.kind !== "raster" || copy?.kind !== "raster") throw new Error("missing fixture");
    original.rgba[0] = 222;
    expect(copy.rgba[0]).toBe(0);
    expect(() => deserializeWorkbench({ ...restored, version: 2, lastSavedAtIso: savedAt,
      layers: [{ ...copy, rgbaBuffer: new ArrayBuffer(1) }] })).toThrow(/픽셀/u);
  });

  it("저장소를 사용할 수 없으면 성공으로 표시하지 않는다", async () => {
    vi.stubGlobal("navigator", {});
    await expect(saveWorkbenchToLocalDb(createInitialWorkbenchState(1, 1), "actor-a")).rejects.toThrow(/자동 저장/u);
    await expect(loadWorkbenchFromLocalDb("actor-a")).rejects.toThrow(/자동 저장/u);
  });

  it("되돌리기는 공유 버퍼를 한 번만 계산하고 한도를 넘은 오래된 사본부터 버린다", () => {
    const initial = createInitialWorkbenchState(2, 2);
    const changed = (doc: WorkbenchDocumentState, id: string) => ({ ...doc, layers: doc.layers.map((layer) =>
      layer.kind === "raster" && layer.id === id ? { ...layer, rgba: layer.rgba.slice() } : layer) });
    const previous = changed(initial, "layer-sketch");
    const current = changed(previous, "layer-sketch");
    expect(boundedDocumentHistory(current, [initial, previous], 80)).toEqual([previous]);
    expect(boundedDocumentHistory(current, [{ ...current, title: "metadata" }], 64)).toHaveLength(1);
    expect(boundedDocumentHistory(current, [previous], 64)).toEqual([]);
  });

  it("캐릭터 이미지의 총 크기와 중복 식별자를 검사한다", () => {
    const entry = { characterId: "c", name: "인물", brief: "", assets: [layeredTestAsset()],
      commercialRights: LAYERED_TEST_RIGHTS, feedbackRevision: 0 };
    expect(() => validateCharacterImages([entry, entry])).toThrow(/식별자/u);
    const huge = layeredTestAsset({ base64: "A".repeat(MAX_CHARACTER_IMAGE_CHARS + 1) });
    expect(() => validateCharacterImages([{ ...entry, assets: [huge] }])).toThrow(/한도/u);
  });
});

describe("동일 계정의 서로 다른 탭 저장 충돌", () => {
  it("오래된 revision의 저장은 거절하며 먼저 저장한 원고를 보존한다", async () => {
    await saveWorkbenchToLocalDb(createInitialWorkbenchState(2, 2), "actor-a");
    const first = await loadWorkbenchFromLocalDb("actor-a");
    const second = await loadWorkbenchFromLocalDb("actor-a");
    if (!first || !second) throw new Error("missing stored fixture");
    await saveWorkbenchToLocalDb({ ...first, title: "먼저 저장한 원고" }, "actor-a");
    await expect(saveWorkbenchToLocalDb({ ...second, title: "오래된 탭" }, "actor-a")).rejects.toThrow(/다른 탭/u);
    expect((await loadWorkbenchFromLocalDb("actor-a"))?.title).toBe("먼저 저장한 원고");
  });

  it("두 탭의 최초 동시 저장에서도 정확히 하나만 기록한다", async () => {
    const doc = createInitialWorkbenchState(2, 2);
    const results = await Promise.allSettled([
      saveWorkbenchToLocalDb({ ...doc, title: "첫 탭" }, "actor-a"),
      saveWorkbenchToLocalDb({ ...doc, title: "둘째 탭" }, "actor-a"),
    ]);
    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    expect(results.filter((result) => result.status === "rejected")).toHaveLength(1);
    expect(["첫 탭", "둘째 탭"]).toContain((await loadWorkbenchFromLocalDb("actor-a"))?.title);
  });
});

beforeEach(() => resetLayeredStagePersistence());
afterEach(() => restoreLayeredStagePersistenceLocks());

const recipe = {
  templateId: "controlnet-ipadapter-hybrid" as const, seed: 42, checkpointName: "toon.safetensors",
  controlNetName: "lineart.safetensors", guideImageName: "guide.png", faceReferenceImageName: "face.png",
  wanUnetName: "", promptFingerprint: "scene-cut", imageContentHash: "0123456789abcdef", capturedAtIso: savedAt,
};

async function currentManifest(actorId = "actor-a") {
  const raw = await layeredStagePersistence.database.kvGet("studio-layered-artwork", workbenchStorageKey(actorId));
  if (!raw) throw new Error("missing manifest fixture");
  const parsed: { hash: string; storageRevision: string } = JSON.parse(raw);
  return parsed;
}

describe("SQLite 확정과 OPFS 원본 보존", () => {
  it("픽셀·캐릭터·레시피는 새 repository 인스턴스에서도 복원되고 계정별로 분리된다", async () => {
    const { createWorkbenchDocumentRepository } = await import("./layered-stage-document-repository");
    const { createStudioOpfsAssetStore } = await import("../studio-opfs-asset-store");
    const document = { ...createInitialWorkbenchState(2, 2), layerRecipes: { "layer-lineart": recipe }, characters: [{
      characterId: "hero", name: "주인공", brief: "참고 시트", assets: [layeredTestAsset()], commercialRights: LAYERED_TEST_RIGHTS, feedbackRevision: 2,
    }] };
    await saveWorkbenchToLocalDb(document, "actor-a");
    await saveWorkbenchToLocalDb({ ...document, layerRecipes: {}, characters: [], title: "다른 계정" }, "actor-b");
    const restarted = createWorkbenchDocumentRepository({
      acquireDatabase: async () => layeredStagePersistence.database,
      acquireAssets: async () => createStudioOpfsAssetStore({ fs: layeredStagePersistence.fs }),
      runExclusive: (scope, run) => layeredStagePersistence.locks.request(scope, run),
    });
    const restored = await restarted.load("actor-a");
    expect(restored).toMatchObject({ layerRecipes: document.layerRecipes, characters: document.characters, layers: document.layers });
    expect((await restarted.load("actor-b"))?.layerRecipes).toEqual({});
    expect(await restarted.load(null)).toBeNull();
    expect([...layeredStagePersistence.values.values()].every((value) => !value.includes("rgba") && !value.includes("base64"))).toBe(true);
  });

  it("SQLite commit 실패는 이전 원고와 양쪽 파일 참조를 보존하고 재시도할 수 있다", async () => {
    await saveWorkbenchToLocalDb(createInitialWorkbenchState(2, 2), "actor-a");
    const before = await loadWorkbenchFromLocalDb("actor-a");
    if (!before) throw new Error("missing fixture");
    const manifest = await currentManifest();
    layeredStagePersistence.database.kvSet.mockRejectedValueOnce(new Error("SQL 저장 공간 부족"));
    await expect(saveWorkbenchToLocalDb({ ...before, title: "새 편집" }, "actor-a")).rejects.toThrow("SQL 저장 공간 부족");
    expect((await loadWorkbenchFromLocalDb("actor-a"))?.title).toBe(before.title);
    const owner = `studio-layered-artwork:${workbenchStorageKey("actor-a")}`;
    expect(await layeredStagePersistence.assets.ownerRefs(owner)).toContain(manifest.hash);
    expect(await layeredStagePersistence.assets.ownerRefs(owner)).toHaveLength(2);
    await saveWorkbenchToLocalDb({ ...before, title: "재시도한 편집" }, "actor-a");
    expect((await loadWorkbenchFromLocalDb("actor-a"))?.title).toBe("재시도한 편집");
    expect(await layeredStagePersistence.assets.ownerRefs(owner)).toHaveLength(1);
  });

  it("commit 응답이 유실되어도 실제 같은 manifest를 다시 읽은 경우만 저장 영수증을 돌려준다", async () => {
    layeredStagePersistence.database.kvSet.mockImplementationOnce(async (namespace, scope, value) => {
      layeredStagePersistence.values.set(layeredStagePersistence.key(namespace, scope), value);
      throw new Error("commit 응답 유실");
    });
    const receipt = await saveWorkbenchToLocalDb(createInitialWorkbenchState(2, 2), "actor-a");
    expect((await loadWorkbenchFromLocalDb("actor-a"))?.storageRevision).toBe(receipt.storageRevision);
  });

  it("OPFS 파일 검증에 실패하면 SQLite 저장 정보를 확정하지 않는다", async () => {
    vi.spyOn(layeredStagePersistence.assets, "get").mockResolvedValueOnce(null);
    await expect(saveWorkbenchToLocalDb(createInitialWorkbenchState(2, 2), "actor-a")).rejects.toThrow("원고 파일 저장을 확인");
    expect(layeredStagePersistence.database.kvSet).not.toHaveBeenCalled();
    expect(await loadWorkbenchFromLocalDb("actor-a")).toBeNull();
  });

  it.each(["missing", "corrupt"] as const)("%s CAS 파일을 조용히 빈 원고로 바꾸지 않는다", async (mode) => {
    await saveWorkbenchToLocalDb(createInitialWorkbenchState(2, 2), "actor-a");
    const manifest = await currentManifest();
    const entry = await layeredStagePersistence.assets.stat(manifest.hash);
    if (!entry) throw new Error("missing CAS fixture");
    if (mode === "missing") await layeredStagePersistence.fs.remove(entry.path);
    else await layeredStagePersistence.fs.write(entry.path, Uint8Array.of(1, 2, 3, 4));
    const writes = layeredStagePersistence.database.kvSet.mock.calls.length;
    await expect(loadWorkbenchFromLocalDb("actor-a")).rejects.toThrow();
    expect(layeredStagePersistence.database.kvSet).toHaveBeenCalledTimes(writes);
    expect((await currentManifest()).hash).toBe(manifest.hash);
  });

  it("잘린 스냅샷과 뒤에 붙은 바이트, 잘못된 레시피를 거부한다", async () => {
    const { encodeWorkbenchSnapshot, decodeWorkbenchSnapshot } = await import("./layered-stage-document-snapshot");
    const bytes = encodeWorkbenchSnapshot(createInitialWorkbenchState(2, 2), savedAt);
    expect(() => decodeWorkbenchSnapshot(bytes.subarray(0, bytes.length - 1))).toThrow("픽셀이 잘렸");
    const appended = new Uint8Array(bytes.length + 1); appended.set(bytes);
    expect(() => decodeWorkbenchSnapshot(appended)).toThrow("추가 바이트");
    expect(() => deserializeWorkbench({ ...serializeWorkbench(createInitialWorkbenchState(2, 2), savedAt), layerRecipes: { bad: { seed: -1 } } })).toThrow("레시피");
  });
});

async function seedLegacyArtwork() {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open("toonstudio-layered-stage-db", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("documents");
    request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error);
  });
  const raw = serializeWorkbench({ ...createInitialWorkbenchState(2, 2), title: "이전 기기의 원본", storageRevision: crypto.randomUUID() }, savedAt);
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction("documents", "readwrite"); tx.objectStore("documents").put(raw, workbenchStorageKey("actor-a"));
    tx.oncomplete = () => resolve(); tx.onabort = () => reject(tx.error);
  });
  return { db, raw };
}

describe("명시적 이전 기기 원고 가져오기", () => {
  it("기본 복원은 이전 DB를 찾지 않고 명시적 읽기도 원본을 바꾸지 않는다", async () => {
    const { readLegacyWorkbenchForImport } = await import("./layered-stage-legacy-import");
    const { db, raw } = await seedLegacyArtwork();
    const open = vi.spyOn(indexedDB, "open");
    const write = vi.spyOn(IDBObjectStore.prototype, "put");
    try {
      expect(await loadWorkbenchFromLocalDb("actor-a")).toBeNull();
      expect(open).not.toHaveBeenCalled();
      const imported = await readLegacyWorkbenchForImport("actor-a", "local-layered-document");
      expect(imported?.title).toBe("이전 기기의 원본");
      expect(imported?.storageRevision).toBeUndefined();
      expect(imported?.lastSavedAtIso).toBeNull();
      expect(write).not.toHaveBeenCalled();
      expect(layeredStagePersistence.database.kvSet).not.toHaveBeenCalled();
      const original = await new Promise<unknown>((resolve, reject) => {
        const request = db.transaction("documents").objectStore("documents").get(workbenchStorageKey("actor-a"));
        request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error);
      });
      expect(original).toEqual(raw);
      expect(await readLegacyWorkbenchForImport("actor-b", "local-layered-document")).toBeNull();
    } finally { db.close(); open.mockRestore(); write.mockRestore(); }
  });

  it("이전 DB가 없으면 새 IDB 저장소를 만들지 않는다", async () => {
    const { readLegacyWorkbenchForImport } = await import("./layered-stage-legacy-import");
    expect(await readLegacyWorkbenchForImport("actor-a", "local-layered-document")).toBeNull();
    expect(await indexedDB.databases()).toEqual([]);
  });
});
