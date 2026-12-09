import { describe, expect, it, vi } from "vitest";
import type { ImageEl } from "../studio-element-model";
import { planStudioAutoColorHints, type StudioAutoColorHintImageDataLike } from "../studio-auto-color-hints";
import type { StudioAutoColorWorkflowBasis } from "./studio-auto-color-workflow-contract";
import { prepareStudioAutoColorWorkflow } from "./studio-auto-color-workflow-prepare";
import { buildStudioAutoColorHintLayerPair } from "./studio-auto-color-layer-pair";

function image(id: string): ImageEl { return { id, type: "image", src: id + ".png", x: 0, y: 0, width: 3, height: 1, rotation: 0 }; }
function fixture() {
  const source = image("source"), characterImage = image("character"), backgroundImage = image("background");
  const basis: StudioAutoColorWorkflowBasis = {
    scopeKey: "doc/page", toolKey: "select", selectedLayerId: "source", sourceWorkId: null, groupKey: "[]",
    recipe: { sourceLayerId: "source", character: { kind: "image", layerId: "character" }, splitBackground: true, backgroundLayerId: "background" },
    source, characterImage, backgroundImage,
  };
  const rasters = new Map<string, StudioAutoColorHintImageDataLike>([
    ["source", { width: 3, height: 1, data: new Uint8ClampedArray([255,255,255,255, 0,0,0,255, 255,255,255,255]) }],
    ["character", { width: 3, height: 1, data: new Uint8ClampedArray([200,40,60,255, 0,0,0,0, 0,0,0,0]) }],
    ["background", { width: 3, height: 1, data: new Uint8ClampedArray([0,0,0,0, 0,0,0,0, 30,80,220,255]) }],
  ]);
  const readImage = vi.fn(async (layer: ImageEl) => { const raster = rasters.get(layer.id); if (!raster) throw new Error("입력 없음"); return raster; });
  return { basis, rasters, readImage };
}
describe("명시 입력 prepare → 기존 지역 계획 → 별도 배경 출력", () => {
  it("이미지 역할을 순서대로 읽어 실제 planner/출력으로 이어지고 signal을 그대로 전달한다", async () => {
    const f = fixture(), controller = new AbortController(), signals: Array<AbortSignal | undefined> = [];
    const result = await prepareStudioAutoColorWorkflow(f.basis, controller.signal, (request, signal) => {
      signals.push(signal); return planStudioAutoColorHints(request);
    }, { readImage: f.readImage });
    expect(f.readImage.mock.calls.map(call => call[0].id)).toEqual(["source", "character", "background"]);
    expect(signals).toEqual([controller.signal, controller.signal]);
    expect(result.backgroundStatus).toBe("separated"); expect(result.plan.operations).toHaveLength(1);
    const pixels = buildStudioAutoColorHintLayerPair(result.plan, result.sourceImage, result.backgroundSeeds);
    expect(Array.from(pixels.base.data.slice(0, 4))).toEqual([200, 40, 60, 255]);
    expect(Array.from(pixels.background?.data.slice(8, 12) ?? [])).toEqual([30, 80, 220, 255]);
  });
  it("직접 그린 힌트는 선택 이미지와 몰래 합치지 않는다", async () => {
    const f = fixture();
    const result = await prepareStudioAutoColorWorkflow({ ...f.basis, characterImage: null,
      recipe: { ...f.basis.recipe, character: { kind: "strokes", revision: 3, seeds: [{ id: "stroke", x: 0, y: 0, color: [1,2,3,255] }] } },
    }, undefined, planStudioAutoColorHints, { readImage: f.readImage });
    expect(f.readImage.mock.calls.map(call => call[0].id)).toEqual(["source", "background"]);
    expect(result.plan.operations[0]?.color).toEqual([1,2,3,255]);
  });
  it.each(["disabled", "missing", "empty"] as const)("%s는 배경 PNG 없이 기존 두 출력으로 돌아간다", async status => {
    const f = fixture();
    if (status === "empty") f.rasters.set("background", { width: 3, height: 1, data: new Uint8ClampedArray(12) });
    const basis = { ...f.basis,
      backgroundImage: status === "missing" ? null : f.basis.backgroundImage,
      recipe: { ...f.basis.recipe, splitBackground: status !== "disabled" },
    };
    const result = await prepareStudioAutoColorWorkflow(basis, undefined, planStudioAutoColorHints, { readImage: f.readImage });
    expect(result.backgroundStatus).toBe(status);
    const plain = buildStudioAutoColorHintLayerPair(result.plan, result.sourceImage);
    const next = buildStudioAutoColorHintLayerPair(result.plan, result.sourceImage, result.backgroundSeeds);
    expect(next.background).toBeUndefined(); expect(next.base.data).toEqual(plain.base.data); expect(next.line.data).toEqual(plain.line.data);
  });
  it("캐릭터 seed0 + 유효 배경만 있는 준비 결과도 적용할 수 있다", async () => {
    const f = fixture(); f.rasters.set("character", { width: 3, height: 1, data: new Uint8ClampedArray(12) });
    const result = await prepareStudioAutoColorWorkflow(f.basis, undefined, planStudioAutoColorHints, { readImage: f.readImage });
    expect(result.plan.operations).toHaveLength(0); expect(result.backgroundStatus).toBe("separated");
    expect(buildStudioAutoColorHintLayerPair(result.plan, result.sourceImage, result.backgroundSeeds).background).toBeDefined();
  });
  it("abort나 최신 문서 검사 실패는 다음 이미지/계획으로 넘어가지 않는다", async () => {
    const f = fixture(), controller = new AbortController();
    f.readImage.mockImplementationOnce(async () => { controller.abort(); return { width: 3, height: 1, data: new Uint8ClampedArray(12) }; });
    await expect(prepareStudioAutoColorWorkflow(f.basis, controller.signal, planStudioAutoColorHints, { readImage: f.readImage })).rejects.toMatchObject({ name: "AbortError" });
    expect(f.readImage).toHaveBeenCalledTimes(1);
    const second = fixture(); let current = true;
    second.readImage.mockImplementationOnce(async () => { current = false; return { width: 3, height: 1, data: new Uint8ClampedArray(12) }; });
    await expect(prepareStudioAutoColorWorkflow(second.basis, undefined, planStudioAutoColorHints, {
      readImage: second.readImage, assertCurrent: () => { if (!current) throw new Error("문서 변경"); },
    })).rejects.toThrow("문서 변경");
    expect(second.readImage).toHaveBeenCalledTimes(1);
  });
  it("캐릭터와 배경이 같은 영역을 지시하면 fallback으로 숨기지 않고 실패한다", async () => {
    const f = fixture();
    f.rasters.set("background", { width: 3, height: 1, data: new Uint8ClampedArray([0,0,200,255, 0,0,0,0, 0,0,0,0]) });
    await expect(prepareStudioAutoColorWorkflow(f.basis, undefined, planStudioAutoColorHints, { readImage: f.readImage })).rejects.toThrow("캐릭터와 배경");
  });
});
