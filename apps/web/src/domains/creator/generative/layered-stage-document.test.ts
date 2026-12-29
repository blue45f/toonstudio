import { deviceRead } from "./__tests__/layered-stage-storage-fixture";
import { describe, expect, it } from "vitest";

import { encodeLayeredPsdOrPsb } from "@toonstudio/studio-format-gateway/layered-psd-roundtrip";

import { createInitialWorkbenchState, paintStrokeOnLayer, validateWorkbenchLayers, type WorkbenchDocumentState, type WorkbenchLayer, type WorkbenchRasterLayer } from "./layered-stage-canvas-engine";
import { boundedDocumentHistory, MAX_CHARACTER_IMAGE_CHARS, validateCharacterImages } from "./layered-stage-document-memory";
import { expandLayerForStroke, insertGeneratedStageLayers, isLayerVisible, moveWorkbenchLayer } from "./layered-stage-layer-tree";
import { deserializeWorkbench, exportWorkbenchToLayeredPsd, importLayeredPsdIntoWorkbench, loadWorkbenchFromLocalDb, renderWorkbenchCompositeRgba, saveWorkbenchToLocalDb, serializeWorkbench, workbenchStorageKey } from "./layered-stage-storage-and-psd";
import { LAYERED_TEST_RIGHTS, layeredTestAsset } from "../../../../../../tests/fixtures/layered-stage";

function raster(id: string, color: readonly number[], parentId: string | null = null): WorkbenchRasterLayer {
  return { id, name: id, kind: "raster", stage: "lineart", parentId, visible: true, opacity: 1,
    blendMode: "normal", x: 0, y: 0, width: 1, height: 1, rgba: Uint8Array.from(color),
    characterId: null, commercialRights: null };
}
function folder(id: string, visible = true): WorkbenchLayer {
  return { id, name: id, kind: "folder", stage: "sketch", parentId: null, visible, opacity: 0.5, blendMode: "normal" };
}
const savedAt = "2026-12-08T00:00:00.000Z";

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

  it("생성된 스케치와 군중 레이어는 선화·스케치·채색·배경 순서에 맞춰 배치한다", () => {
    const initial = createInitialWorkbenchState(1, 1);
    const sketchLayer: WorkbenchRasterLayer = {
      ...raster("gen-sketch", [59, 130, 196, 255]),
      stage: "sketch",
      blendMode: "multiply",
      name: "스케치 · 12345678",
      sourceAssetId: "gen-sketch",
    };
    const crowdLayer: WorkbenchRasterLayer = {
      ...raster("gen-crowd", [120, 120, 120, 255]),
      stage: "background",
      blendMode: "normal",
      name: "군중 · abcdef12",
      sourceAssetId: "gen-crowd",
    };
    const result = insertGeneratedStageLayers(initial.layers, [sketchLayer, crowdLayer]);
    expect(result.map((layer) => layer.id)).toEqual([
      "layer-lineart",
      "gen-sketch",
      "layer-sketch",
      "layer-coloring",
      "gen-crowd",
      "layer-background",
    ]);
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
    expect(() => deserializeWorkbench({ ...raw,
      layers: raw.layers.map((layer) => layer.kind === "raster" ? { ...layer, rgbaBuffer: new ArrayBuffer(1) } : layer) })).toThrow(/픽셀/u);
  });

  it("저장소를 사용할 수 없으면 성공으로 표시하지 않는다", async () => {
    deviceRead.mockRejectedValue(new Error("원고 자동 저장소를 열지 못했어요."));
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
