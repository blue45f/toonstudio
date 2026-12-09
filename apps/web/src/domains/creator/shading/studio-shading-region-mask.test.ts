import { describe, expect, it } from "vitest";

import { buildStudioShadingAssistDraft } from "../studio-shading-assist";
import { resolveShadingLayerOutput } from "./studio-shading-assist-presets";
import { composeStudioShadingBake } from "./studio-shading-layer-commit-plan";
import { buildStudioShadingRegionMask, DEFAULT_STUDIO_SHADING_REGION } from "./studio-shading-region-mask";

import type { StudioImageDataLike } from "../studio-filters";
import type { ShadingAssistDraft, ShadingAssistOptions } from "../studio-shading-assist";
import type { StudioShadingRegionSettings } from "./studio-shading-region-mask";

function raster(width: number, height: number, paint: (x: number, y: number) => readonly number[]): StudioImageDataLike {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) data.set(paint(x, y), (y * width + x) * 4);
  return { width, height, data };
}
function created(draft: ShadingAssistDraft) {
  expect(draft.status).toBe("created");
  if (draft.status !== "created") throw new Error("명암 초안을 만들지 못했어요.");
  return draft;
}
const OPTIONS: Partial<ShadingAssistOptions> = {
  azimuthDeg: 90, strength: 90, coverage: 60, softness: 40, toneSteps: 0,
  shadingModel: "spherical-volume", lightLayer: true, rimLightStrength: 100, rimLightWidthPx: 2,
};
const MIDDLE: StudioShadingRegionSettings = {
  ...DEFAULT_STUDIO_SHADING_REGION,
  selection: { kind: "lasso", points: [{ x: 0, y: 0.25 }, { x: 1, y: 0.25 }, { x: 1, y: 0.75 }, { x: 0, y: 0.75 }] },
};
const BACKGROUND: StudioShadingRegionSettings = {
  ...DEFAULT_STUDIO_SHADING_REGION, background: { enabled: true, color: [255, 255, 255], tolerance: 0 },
};

describe("자동 명암의 출력 영역", () => {
  it("기본 전체 영역과 명시적 전체 마스크는 기존 초안의 모든 바이트와 수치를 유지한다", () => {
    const source = raster(8, 8, () => [180, 110, 80, 255]);
    expect(buildStudioShadingRegionMask(source, DEFAULT_STUDIO_SHADING_REGION)).toBeNull();
    const original = buildStudioShadingAssistDraft(source, OPTIONS);
    expect(buildStudioShadingAssistDraft(source, OPTIONS, null, null, null)).toEqual(original);
    expect(buildStudioShadingAssistDraft(source, OPTIONS, null, null,
      { width: 8, height: 8, data: new Uint8Array(64).fill(255) })).toEqual(original);
  });

  it("원본 픽셀 중심의 왼쪽·위 경계는 포함하고 오른쪽·아래 경계는 제외한다", () => {
    const source = raster(8, 6, () => [100, 100, 100, 255]);
    const mask = buildStudioShadingRegionMask(source, { ...DEFAULT_STUDIO_SHADING_REGION,
      selection: { kind: "lasso", points: [
        { x: 1.5 / 8, y: 1.5 / 6 }, { x: 6.5 / 8, y: 1.5 / 6 },
        { x: 6.5 / 8, y: 4.5 / 6 }, { x: 1.5 / 8, y: 4.5 / 6 },
      ] } });
    expect(mask).not.toBeNull();
    if (!mask) throw new Error("라소 마스크가 없어요.");
    expect(Array.from(mask.data)).toEqual(Array.from({ length: 48 }, (_, i) => {
      const x = i % 8, y = Math.floor(i / 8);
      return x >= 1 && x < 6 && y >= 1 && y < 4 ? 255 : 0;
    }));
  });

  it.each(["normal", "multiply", "linear-burn"] as const)("%s 출력과 합성은 영역 밖을 바꾸지 않고 영역 안의 원래 광원 계산을 보존한다", blendMode => {
    const source = raster(8, 8, (x, y) => [120 + x, 100 + y, 80, 255]);
    const before = new Uint8ClampedArray(source.data);
    const full = created(buildStudioShadingAssistDraft(source, { ...OPTIONS, blendMode }));
    const mask = buildStudioShadingRegionMask(source, MIDDLE);
    const draft = created(buildStudioShadingAssistDraft(source, { ...OPTIONS, blendMode }, null, null, mask));
    const layers = resolveShadingLayerOutput(draft, source, { shadow: "shadow", light: "light" }, true);
    const baked = composeStudioShadingBake(source, draft.mask, draft.light ?? null, blendMode);
    const fullBaked = composeStudioShadingBake(source, full.mask, full.light ?? null, blendMode);
    expect(draft.light).toBeDefined();
    if (!draft.light || !full.light || !layers.light) throw new Error("빛 출력이 없어요.");
    let shadowPixels = 0, lightPixels = 0;
    for (let index = 0; index < 64; index += 1) {
      const offset = index * 4, included = Math.floor(index / 8) >= 2 && Math.floor(index / 8) < 6;
      if (included) {
        expect(draft.mask.data.slice(offset, offset + 4)).toEqual(full.mask.data.slice(offset, offset + 4));
        expect(draft.light.data.slice(offset, offset + 4)).toEqual(full.light.data.slice(offset, offset + 4));
        expect(baked.data.slice(offset, offset + 4)).toEqual(fullBaked.data.slice(offset, offset + 4));
        if (draft.mask.data[offset + 3]) shadowPixels += 1;
        if (draft.light.data[offset + 3]) lightPixels += 1;
      } else {
        expect(draft.mask.data[offset + 3]).toBe(0);
        expect(draft.light.data[offset + 3]).toBe(0);
        expect(layers.shadow.imageData.data[offset + 3]).toBe(0);
        expect(layers.light.imageData.data[offset + 3]).toBe(0);
        expect(draft.preview.data.slice(offset, offset + 4)).toEqual(before.slice(offset, offset + 4));
        expect(baked.data.slice(offset, offset + 4)).toEqual(before.slice(offset, offset + 4));
      }
    }
    expect(shadowPixels).toBeGreaterThan(0);
    expect(lightPixels).toBeGreaterThan(0);
    expect(draft.opaquePixelCount).toBe(32);
    expect(source.data).toEqual(before);
  });

  it("가장자리의 지정색만 빼고 같은 색의 닫힌 내부 영역을 보존하며 입력을 바꾸지 않는다", () => {
    const source = raster(7, 7, (x, y) => {
      const ring = x >= 1 && x <= 5 && y >= 1 && y <= 5 && (x === 1 || x === 5 || y === 1 || y === 5);
      return ring ? [10, 20, 30, 255] : [255, 255, 255, 255];
    });
    const before = new Uint8ClampedArray(source.data);
    const mask = buildStudioShadingRegionMask(source, BACKGROUND);
    if (!mask) throw new Error("배경 마스크가 없어요.");
    expect(mask.data[0]).toBe(0);
    expect(mask.data[3 * 7 + 3]).toBe(255);
    expect(mask.data[1 * 7 + 3]).toBe(255);
    expect(Array.from(mask.data).filter(alpha => alpha === 255)).toHaveLength(25);
    expect(source.data).toEqual(before);
  });

  it("배경색 허용 범위는 채널 최댓값 차이를 포함하고 투명 가장자리도 지나간다", () => {
    const source = raster(5, 1, x => [[0, 0, 0, 0], [250, 250, 250, 255], [249, 255, 255, 255],
      [1, 2, 3, 255], [100, 100, 100, 255]][x] ?? [0, 0, 0, 0]);
    const mask = buildStudioShadingRegionMask(source, { ...BACKGROUND, background: { ...BACKGROUND.background, tolerance: 5 } });
    expect(mask?.data).toEqual(new Uint8Array([0, 0, 255, 255, 255]));
  });

  it("완료된 빈 라소나 제외 후 빈 그림은 전체 영역으로 돌아가지 않고 적용을 거절한다", () => {
    const source = raster(4, 4, () => [255, 255, 255, 255]);
    for (const settings of [BACKGROUND, { ...DEFAULT_STUDIO_SHADING_REGION, selection: { kind: "lasso", points: [] } } satisfies StudioShadingRegionSettings]) {
      const mask = buildStudioShadingRegionMask(source, settings);
      expect(mask?.data).toEqual(new Uint8Array(16));
      expect(buildStudioShadingAssistDraft(source, OPTIONS, null, null, mask)).toMatchObject({ status: "refused", reason: "empty-region" });
    }
    expect(buildStudioShadingAssistDraft(source, OPTIONS, null, null,
      { width: 3, height: 4, data: new Uint8Array(12) })).toMatchObject({ status: "refused", reason: "invalid-region" });
  });
});
