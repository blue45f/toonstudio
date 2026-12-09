import { afterEach, describe, expect, it, vi } from "vitest";

import { useApp } from "@/shared/lib/store";
import { deviceCompareAndSet, deviceRead, layeredTestDatabase } from "./__tests__/layered-stage-storage-fixture";
import { LAYERED_RECIPE_NAMESPACE } from "./layered-stage-storage-authority";
import { loadDocumentLayerRecipes, mergeDocumentLayerRecipes, readLegacyDocumentLayerRecipes, saveLayerComfyRecipe } from "./layered-stage-comfy-recipe-store";

const recipe = {
  templateId: "controlnet-ipadapter-hybrid", seed: 987654321,
  checkpointName: "sdxl_webtoon_v4.safetensors", controlNetName: "control_v11p_sd15_lineart",
  guideImageName: "perspective2d_controlnet_guide.png", faceReferenceImageName: "faceid_front_color.png",
  wanUnetName: "", promptFingerprint: "fp_scene1_cut1", imageContentHash: "0123456789abcdef",
  capturedAtIso: "2026-12-09T02:30:00.000Z",
} as const;
const key = (actor: string | null, doc = "doc") => JSON.stringify(["scoped-layer-recipes", actor, doc]);
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe("Comfy provenance의 SQLite 권위 저장", () => {
  it("128 레이어 provenance를 한 CAS로 저장하고 같은 계정·문서에서 무손실 복원한다", async () => {
    const incoming = Object.fromEntries(Array.from({ length: 128 }, (_, index) => [`layer-${index}`, { ...recipe, seed: index }]));
    const legacyWrite = vi.fn(() => { throw new Error("legacy writer forbidden"); });
    vi.stubGlobal("localStorage", { setItem: legacyWrite });
    await mergeDocumentLayerRecipes("actor-a", "doc", incoming);
    expect(deviceCompareAndSet).toHaveBeenCalledTimes(1);
    expect(await loadDocumentLayerRecipes("actor-a", "doc")).toEqual(incoming);
    expect(await loadDocumentLayerRecipes("actor-b", "doc")).toEqual({});
    expect(await loadDocumentLayerRecipes("actor-a", "second")).toEqual({});
    expect(legacyWrite).not.toHaveBeenCalled();
  });

  it("게스트와 guest라는 계정, 앞 120자가 같은 서로 다른 문서 키를 분리한다", async () => {
    await saveLayerComfyRecipe(null, "doc", "layer", recipe);
    expect(await loadDocumentLayerRecipes("guest", "doc")).toEqual({});
    const first = "a".repeat(120) + "1";
    const second = "a".repeat(120) + "2";
    await saveLayerComfyRecipe("actor-a", first, "layer", recipe);
    expect(await loadDocumentLayerRecipes("actor-a", second)).toEqual({});
  });

  it("129번째 저장에서도 128개 한도를 지키며 기존 최근 127개와 신규 원본을 보존한다", async () => {
    const incoming = Object.fromEntries(Array.from({ length: 128 }, (_, index) => [`layer-${index}`, { ...recipe, seed: index }]));
    await mergeDocumentLayerRecipes("actor-a", "doc", incoming);
    const next = await saveLayerComfyRecipe("actor-a", "doc", "new", recipe);
    expect(Object.keys(next)).toHaveLength(128);
    expect(Object.hasOwn(next, "layer-0")).toBe(false);
    expect(next["layer-1"]?.seed).toBe(1);
    expect(next["layer-127"]?.seed).toBe(127);
    expect(next.new).toEqual(recipe);
  });

  it("임의 레이어 ID는 prototype setter가 되지 않고 저장·복원된다", async () => {
    await saveLayerComfyRecipe("actor-a", "doc", "__proto__", recipe);
    const restored = await loadDocumentLayerRecipes("actor-a", "doc");
    expect(Object.hasOwn(restored, "__proto__")).toBe(true);
    expect(restored["__proto__"]).toEqual(recipe);
  });

  it("손상된 SQLite 원문을 빈 map으로 숨기거나 덮어쓰지 않는다", async () => {
    const corrupt = '{"layer":{"seed":"broken"}}';
    await layeredTestDatabase().kvSet(LAYERED_RECIPE_NAMESPACE, key("actor-a"), corrupt);
    await expect(loadDocumentLayerRecipes("actor-a", "doc")).rejects.toThrow(/손상/u);
    await expect(saveLayerComfyRecipe("actor-a", "doc", "valid", recipe)).rejects.toThrow(/손상/u);
    expect(await layeredTestDatabase().kvGet(LAYERED_RECIPE_NAMESPACE, key("actor-a"))).toBe(corrupt);
    expect(deviceCompareAndSet).not.toHaveBeenCalled();
  });

  it("잘못된 recipe나 빈 레이어 ID는 변경 없는 저장 성공으로 반환하지 않는다", async () => {
    await expect(saveLayerComfyRecipe("actor-a", "doc", "layer", { ...recipe, seed: -1 })).rejects.toThrow(/검증/u);
    await expect(saveLayerComfyRecipe("actor-a", "doc", "  ", recipe)).rejects.toThrow(/식별자/u);
    expect(deviceRead).not.toHaveBeenCalled();
    expect(deviceCompareAndSet).not.toHaveBeenCalled();
  });

  it("CAS 충돌·저장 오류를 성공으로 표시하지 않고 먼저 저장한 provenance를 유지한다", async () => {
    await saveLayerComfyRecipe("actor-a", "doc", "original", recipe);
    deviceCompareAndSet.mockResolvedValueOnce(false);
    await expect(saveLayerComfyRecipe("actor-a", "doc", "new", recipe)).rejects.toThrow(/다른 탭/u);
    deviceCompareAndSet.mockRejectedValueOnce(new Error("write failed"));
    await expect(saveLayerComfyRecipe("actor-a", "doc", "new", recipe)).rejects.toThrow("write failed");
    expect(await loadDocumentLayerRecipes("actor-a", "doc")).toEqual({ original: recipe });
  });

  it("읽기 중 A→B→A 인증 세대 변경은 이전 작업의 CAS를 실행하지 않는다", async () => {
    deviceRead.mockImplementationOnce(async (...args) => {
      const raw = await layeredTestDatabase().kvGet(...args);
      useApp.setState({ userId: "actor-b", authGeneration: 1 });
      useApp.setState({ userId: null, authGeneration: 2 });
      return raw;
    });
    await expect(saveLayerComfyRecipe("actor-a", "doc", "layer", recipe)).rejects.toThrow(/인증/u);
    expect(deviceCompareAndSet).not.toHaveBeenCalled();
  });

  it("이전 localStorage는 명시 읽기에서 정확한 key만 읽으며 원본을 쓰거나 지우지 않는다", () => {
    const original = JSON.stringify({ layer: recipe });
    const getItem = vi.fn(() => original);
    const setItem = vi.fn();
    const removeItem = vi.fn();
    vi.stubGlobal("localStorage", { getItem, setItem, removeItem });
    expect(readLegacyDocumentLayerRecipes("actor-a", "doc")).toEqual({ layer: recipe });
    expect(getItem).toHaveBeenCalledExactlyOnceWith("ts_layered_comfy_recipes:actor-a:doc");
    expect(setItem).not.toHaveBeenCalled();
    expect(removeItem).not.toHaveBeenCalled();
    getItem.mockReturnValue("{broken");
    expect(() => readLegacyDocumentLayerRecipes("actor-a", "doc")).toThrow();
  });
});
