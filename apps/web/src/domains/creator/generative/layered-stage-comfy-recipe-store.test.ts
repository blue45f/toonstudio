import { afterEach, describe, expect, it, vi } from "vitest";

import { useApp } from "@/shared/lib/store";
import { deviceCompareAndSet, deviceRead, layeredTestDatabase } from "./__tests__/layered-stage-storage-fixture";
import { LAYERED_RECIPE_NAMESPACE } from "./layered-stage-storage-authority";
import { importDocumentComfyRecipeSidecarJson, loadDocumentLayerRecipes, mergeDocumentLayerRecipes, mergeLayerComfyRecipeMapsWithoutLoss, readLegacyDocumentLayerRecipes, saveLayerComfyRecipe, serializeDocumentComfyRecipeSidecarJson, validateLayerComfyRecipeMap } from "./layered-stage-comfy-recipe-store";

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

  it("129번째 저장은 거절하고 기존 128개의 원문을 모두 보존한다", async () => {
    const incoming = Object.fromEntries(Array.from({ length: 128 }, (_, index) => [`layer-${index}`, { ...recipe, seed: index }]));
    await mergeDocumentLayerRecipes("actor-a", "doc", incoming);
    const original = await layeredTestDatabase().kvGet(LAYERED_RECIPE_NAMESPACE, key("actor-a"));
    await expect(saveLayerComfyRecipe("actor-a", "doc", "new", recipe)).rejects.toThrow(/128/u);
    await expect(mergeDocumentLayerRecipes("actor-a", "doc", { new: recipe })).rejects.toThrow(/128/u);
    expect(await layeredTestDatabase().kvGet(LAYERED_RECIPE_NAMESPACE, key("actor-a"))).toBe(original);
    expect(await loadDocumentLayerRecipes("actor-a", "doc")).toEqual(incoming);
    expect(deviceCompareAndSet).toHaveBeenCalledTimes(1);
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

  it("전체 스냅샷과 별도 저장의 레시피를 읽기만으로 합치며 서로 다른 같은 ID는 보존하고 거절한다", async () => {
    await saveLayerComfyRecipe("actor-a", "doc", "separate", recipe);
    const embedded = { embedded: { ...recipe, seed: 21 } };
    expect(await loadDocumentLayerRecipes("actor-a", "doc", embedded)).toEqual({ ...embedded, separate: recipe });
    expect(deviceCompareAndSet).toHaveBeenCalledTimes(1);
    const original = await layeredTestDatabase().kvGet(LAYERED_RECIPE_NAMESPACE, key("actor-a"));
    await expect(loadDocumentLayerRecipes("actor-a", "doc", { separate: { ...recipe, seed: 22 } })).rejects.toThrow(/서로 다른/u);
    await expect(mergeDocumentLayerRecipes("actor-a", "doc", { separate: { ...recipe, seed: 23 } })).rejects.toThrow(/서로 다른/u);
    expect(await layeredTestDatabase().kvGet(LAYERED_RECIPE_NAMESPACE, key("actor-a"))).toBe(original);
    expect(embedded.embedded.seed).toBe(21);
  });

  it("새 레시피 저장에서도 스냅샷에만 남아 있던 레시피를 함께 보존한다", async () => {
    const embedded = { previous: recipe };
    const next = await saveLayerComfyRecipe("actor-a", "doc", "new", { ...recipe, seed: 2 }, {}, embedded);
    expect(next).toEqual({ previous: recipe, new: { ...recipe, seed: 2 } });
    expect(await loadDocumentLayerRecipes("actor-a", "doc")).toEqual(next);
  });

  it("확인되지 않은 레시피 필드와 잘라야 하는 이름·ID를 조용히 버리지 않는다", () => {
    expect(() => validateLayerComfyRecipeMap({ layer: { ...recipe, customMetadata: "keep" } })).toThrow(/지원하지/u);
    expect(() => validateLayerComfyRecipeMap({ layer: { ...recipe, checkpointName: "x".repeat(161) } })).toThrow(/잘라야/u);
    expect(() => validateLayerComfyRecipeMap({ " layer ": recipe })).toThrow(/식별자/u);
    const tooMany = Object.fromEntries(Array.from({ length: 129 }, (_, index) => [`layer-${index}`, recipe]));
    expect(() => validateLayerComfyRecipeMap(tooMany)).toThrow(/128/u);
    expect(mergeLayerComfyRecipeMapsWithoutLoss({ layer: recipe }, { layer: { ...recipe } })).toEqual({ layer: recipe });
  });

  it("사이드카 가져오기도 embedded 레시피 충돌과 합친 뒤 한도 초과를 원자적으로 거절한다", async () => {
    const rawJson = serializeDocumentComfyRecipeSidecarJson({ documentId: "source", documentTitle: "원본", layers: [], recipes: { layer: recipe } });
    const params = { actorId: "actor-a", targetDocumentId: "doc", targetLayers: [], rawJson };
    await expect(importDocumentComfyRecipeSidecarJson({ ...params, embeddedRecipes: { layer: { ...recipe, seed: 1 } } })).rejects.toThrow(/서로 다른/u);
    const full = Object.fromEntries(Array.from({ length: 128 }, (_, index) => [`layer-${index}`, recipe]));
    await expect(importDocumentComfyRecipeSidecarJson({ ...params, embeddedRecipes: full })).rejects.toThrow(/128/u);
    expect(deviceCompareAndSet).not.toHaveBeenCalled();
    expect(await loadDocumentLayerRecipes("actor-a", "doc")).toEqual({});
  });
});

describe("원고별 레시피의 영속화와 실패 시 원본 보존", () => {
  const rawJson = serializeDocumentComfyRecipeSidecarJson({
    documentId: "source-document", documentTitle: "원본 원고",
    layers: [{ id: "old-layer", name: "선화", stage: "lineart" }],
    recipes: { "old-layer": recipe }, exportedAtIso: "2026-12-09T02:00:00.000Z",
  });
  const importByName = () => importDocumentComfyRecipeSidecarJson({
    actorId: "actor-a", targetDocumentId: "doc",
    targetLayers: [{ id: "imported-layer", name: "선화", stage: "lineart" }], rawJson,
  });

  it("이름으로 복원한 레시피가 실제 SQLite 문서 키에 기록되고 재조회에서도 격리된다", async () => {
    expect(await importByName()).toMatchObject({ importedCount: 1, matchedByNameCount: 1 });
    const raw = await layeredTestDatabase().kvGet(LAYERED_RECIPE_NAMESPACE, key("actor-a"));
    expect(JSON.parse(raw ?? "null")).toEqual({ "imported-layer": recipe });
    deviceRead.mockClear();
    expect(await loadDocumentLayerRecipes("actor-a", "doc")).toEqual({ "imported-layer": recipe });
    expect(deviceRead).toHaveBeenCalledExactlyOnceWith(LAYERED_RECIPE_NAMESPACE, key("actor-a"));
    expect(await loadDocumentLayerRecipes("actor-b", "doc")).toEqual({});
    expect(await loadDocumentLayerRecipes("actor-a", "second")).toEqual({});
  });

  it.each([
    { label: "잘린 JSON", raw: '{"old-layer":' },
    { label: "잘못된 최상위 구조", raw: "[]" },
    { label: "손상된 레시피", raw: JSON.stringify({ damaged: { seed: -1 } }) },
    { label: "정상·손상 혼합", raw: JSON.stringify({ kept: recipe, damaged: { seed: -1 } }) },
    { label: "읽기 한도 초과", raw: " ".repeat(512_001) },
  ])("$label 원문과 다른 계정 자료는 읽기·추가·사이드카 복원 실패 뒤에도 그대로 남는다", async ({ raw }) => {
    const db = layeredTestDatabase();
    const other = JSON.stringify({ other: recipe });
    await db.kvSet(LAYERED_RECIPE_NAMESPACE, key("actor-a"), raw);
    await db.kvSet(LAYERED_RECIPE_NAMESPACE, key("actor-b"), other);
    await expect(loadDocumentLayerRecipes("actor-a", "doc")).rejects.toThrow();
    await expect(saveLayerComfyRecipe("actor-a", "doc", "new", recipe)).rejects.toThrow();
    await expect(importByName()).rejects.toThrow();
    expect(deviceCompareAndSet).not.toHaveBeenCalled();
    expect(await db.kvGet(LAYERED_RECIPE_NAMESPACE, key("actor-a"))).toBe(raw);
    expect(await db.kvGet(LAYERED_RECIPE_NAMESPACE, key("actor-b"))).toBe(other);
  });

  it.each(["quota", "conflict", "read"] as const)("%s 실패를 저장 성공으로 표시하지 않고 이전 원문을 다시 읽는다", async (failure) => {
    await saveLayerComfyRecipe("actor-a", "doc", "previous", recipe);
    const previous = await layeredTestDatabase().kvGet(LAYERED_RECIPE_NAMESPACE, key("actor-a"));
    deviceCompareAndSet.mockClear();
    if (failure === "quota") deviceCompareAndSet.mockRejectedValueOnce(new DOMException("할당량 초과", "QuotaExceededError"));
    else if (failure === "conflict") deviceCompareAndSet.mockResolvedValueOnce(false);
    else deviceRead.mockRejectedValueOnce(new Error("저장소 읽기 실패"));
    await expect(saveLayerComfyRecipe("actor-a", "doc", "new", recipe)).rejects.toThrow();
    expect(deviceCompareAndSet).toHaveBeenCalledTimes(failure === "read" ? 0 : 1);
    expect(await layeredTestDatabase().kvGet(LAYERED_RECIPE_NAMESPACE, key("actor-a"))).toBe(previous);
    expect(await loadDocumentLayerRecipes("actor-a", "doc")).toEqual({ previous: recipe });
  });
});
