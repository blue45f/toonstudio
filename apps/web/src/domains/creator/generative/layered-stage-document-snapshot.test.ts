import "./__tests__/layered-stage-storage-fixture";
import { describe, expect, it } from "vitest";

import { LAYERED_TEST_RIGHTS, layeredTestAsset } from "../../../../../../tests/fixtures/layered-stage";
import { createInitialWorkbenchState } from "./layered-stage-canvas-engine";
import { decodeWorkbenchSnapshot, encodeWorkbenchSnapshot } from "./layered-stage-document-snapshot";
import { deserializeWorkbench, loadWorkbenchFromLocalDb, saveWorkbenchToLocalDb, serializeWorkbench } from "./layered-stage-storage-and-psd";

const savedAt = "2026-12-09T02:30:00.000Z";
const recipe = {
  templateId: "controlnet-ipadapter-hybrid", seed: 17, checkpointName: "toon.safetensors",
  controlNetName: "lineart.safetensors", guideImageName: "guide.png", faceReferenceImageName: "face.png",
  wanUnetName: "", promptFingerprint: "cut-7", imageContentHash: "0123456789abcdef", capturedAtIso: savedAt,
} as const;
const historicalHeader = {
  version: 2, documentId: "local-layered-document", storageRevision: "05938e3f-d095-482e-82ee-1b0578db75ab",
  title: "다른 저장 구조의 원고", canvasWidth: 2, canvasHeight: 2,
  activeStage: "lineart", activeLayerId: "ink", selectedCharacterId: "hero", storedQuality: "high", lastSavedAtIso: savedAt,
  layerRecipes: { ink: recipe },
  characters: [{ characterId: "hero", name: "주인공", brief: "시트", assets: [layeredTestAsset()], commercialRights: LAYERED_TEST_RIGHTS, feedbackRevision: 3 }],
  layers: [
    { kind: "folder", id: "group", parentId: null, name: "숨긴 폴더", stage: "lineart", visible: false, opacity: 0.5, blendMode: "normal" },
    { kind: "raster", id: "ink", parentId: "group", name: "선화", stage: "lineart", visible: true, opacity: 0.75, blendMode: "multiply",
      x: -1, y: 2, width: 2, height: 1, rgbaByteLength: 8, characterId: "hero", commercialRights: LAYERED_TEST_RIGHTS, sourceAssetId: "generated-cut" },
  ],
};
const pixels = Uint8Array.of(7, 31, 127, 255, 0, 250, 19, 42);

// 기존 바이너리 계약을 production encoder와 독립적으로 구성한다.
function historicalSnapshot(header: unknown = historicalHeader): Uint8Array {
  const json = new TextEncoder().encode(JSON.stringify(header));
  const bytes = new Uint8Array(8 + json.byteLength + pixels.byteLength);
  bytes.set([0x54, 0x53, 0x4c, 0x31]);
  new DataView(bytes.buffer).setUint32(4, json.byteLength, true);
  bytes.set(json, 8);
  bytes.set(pixels, 8 + json.byteLength);
  return bytes;
}

describe("전체 원고 스냅샷과 레이어별 저장 사이의 정보 보존", () => {
  it("기존 TSL1의 픽셀·폴더·캐릭터·권리·레시피를 현재 SQLite 저장과 재시작 복원 뒤에도 유지한다", async () => {
    const source = historicalSnapshot();
    const original = source.slice();
    const restored = decodeWorkbenchSnapshot(source);
    expect(restored).toMatchObject({
      title: historicalHeader.title, storageRevision: historicalHeader.storageRevision,
      characters: historicalHeader.characters, layerRecipes: historicalHeader.layerRecipes,
      activeLayerId: "ink", selectedCharacterId: "hero", storedQuality: "high",
    });
    expect(restored.layers[0]).toEqual(historicalHeader.layers[0]);
    expect(restored.layers[1]).toMatchObject({ rgba: pixels, parentId: "group", x: -1, y: 2, sourceAssetId: "generated-cut", commercialRights: LAYERED_TEST_RIGHTS });
    await saveWorkbenchToLocalDb(restored, "actor-a", null);
    const reopened = await loadWorkbenchFromLocalDb("actor-a");
    expect(reopened).toMatchObject({ title: restored.title, layers: restored.layers, characters: restored.characters, layerRecipes: restored.layerRecipes });
    expect(await loadWorkbenchFromLocalDb("actor-b")).toBeNull();
    expect(source).toEqual(original);
  });

  it("RGBA 앞에 다른 바이트가 있는 Uint8Array view도 정확히 복원한다", () => {
    const source = historicalSnapshot();
    const wrapped = new Uint8Array(source.length + 19);
    wrapped.set(source, 7);
    expect(decodeWorkbenchSnapshot(wrapped.subarray(7, 7 + source.length)).layers[1]).toMatchObject({ rgba: pixels });
  });

  it("현재 metadata 직렬화는 embedded 레시피를 보존하고 기존의 없는 필드는 추가하지 않는다", () => {
    const plain = createInitialWorkbenchState(2, 2);
    expect(deserializeWorkbench(serializeWorkbench(plain, savedAt))).not.toHaveProperty("layerRecipes");
    const withRecipes = { ...plain, layerRecipes: { "layer-lineart": recipe } };
    expect(deserializeWorkbench(serializeWorkbench(withRecipes, savedAt)).layerRecipes).toEqual(withRecipes.layerRecipes);
    expect(decodeWorkbenchSnapshot(encodeWorkbenchSnapshot(withRecipes, savedAt)).layerRecipes).toEqual(withRecipes.layerRecipes);
  });

  it("잘린 RGBA·추가 바이트·미지원 버전은 원본 배열을 변경하지 않고 거절한다", () => {
    const bytes = historicalSnapshot();
    const original = bytes.slice();
    expect(() => decodeWorkbenchSnapshot(bytes.subarray(0, bytes.length - 1))).toThrow(/픽셀/u);
    const appended = new Uint8Array(bytes.length + 1); appended.set(bytes);
    expect(() => decodeWorkbenchSnapshot(appended)).toThrow(/추가 바이트/u);
    expect(() => decodeWorkbenchSnapshot(historicalSnapshot({ ...historicalHeader, version: 999 }))).toThrow();
    expect(bytes).toEqual(original);
  });

  it("모르는 원고·레이어·레시피 metadata를 조용히 제거하는 변환을 거절한다", () => {
    expect(() => decodeWorkbenchSnapshot(historicalSnapshot({ ...historicalHeader, futureMetadata: { original: "keep" } }))).toThrow();
    expect(() => decodeWorkbenchSnapshot(historicalSnapshot({ ...historicalHeader, layers: historicalHeader.layers.map((layer) => ({ ...layer, futureMetadata: "keep" })) }))).toThrow();
    expect(() => decodeWorkbenchSnapshot(historicalSnapshot({ ...historicalHeader, layerRecipes: { ink: { ...recipe, futureRecipe: "keep" } } }))).toThrow(/지원하지/u);
  });
});
