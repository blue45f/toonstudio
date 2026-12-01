import { describe, expect, it } from "vitest";

import { buildStudioShadingAssistDraft } from "../studio-shading-assist";

import { buildStudioShadingGeometry } from "./studio-shading-depth-geometry";
import { planStudioShadingCommit } from "./studio-shading-layer-commit-plan";

import {
  computedShadingParamsToOptionPatch,
  parseHexRgb,
  resolveShadingLayerOutput,
  SHADING_BLEND_MODE_OPTIONS,
  SHADING_MOOD_PRESETS,
  SHADING_TONE_STEP_OPTIONS,
  studioShadingLayerLocalAzimuth,
} from "./studio-shading-assist-presets";

import type { ComputedShadingParams } from "../ai/studio-ai-shading-assist";
import type { El } from "../studio-element-model";
import type { StudioImageDataLike } from "../studio-filters";

function solid(width: number, height: number, rgba: readonly [number, number, number, number]): StudioImageDataLike {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let index = 0; index < width * height; index += 1) data.set(rgba, index * 4);
  return { data, width, height };
}

const NAMES = { shadow: "캐릭터 자동 명암 · 그림자", light: "캐릭터 자동 명암 · 빛" };

describe("자동 명암 프리셋(패널에서 옮김)", () => {
  it("분위기 4종·합성 방식 3종·단차 3종은 그대로다", () => {
    expect(SHADING_MOOD_PRESETS.map((preset) => [preset.id, preset.shadowColor, preset.rimLightColor])).toEqual([
      ["day-violet", [88, 80, 160], [255, 248, 220]],
      ["warm-dawn", [118, 66, 138], [254, 232, 160]],
      ["cool-moon", [46, 62, 118], [176, 222, 255]],
      ["sunset-wine", [132, 54, 88], [255, 198, 134]],
    ]);
    expect(SHADING_BLEND_MODE_OPTIONS.map((option) => option.id)).toEqual(["multiply", "linear-burn", "normal"]);
    expect(SHADING_TONE_STEP_OPTIONS.map((option) => option.value)).toEqual([0, 2, 3]);
  });

  it("16진 색과 간편 9방향 결과를 옵션으로 옮긴다", () => {
    expect(parseHexRgb("#ff8000", [0, 0, 0])).toEqual([255, 128, 0]);
    expect(parseHexRgb("nope", [1, 2, 3])).toEqual([1, 2, 3]);
    const params = {
      lightAngleRad: Math.PI / 2,
      shadow2Opacity: 0.6,
      shadowOffsetPx: { dx: 6, dy: 8 },
      promptInstruction: "crisp sharp cel shadow",
      shadow1ColorHex: "#203040",
      rimLightColorHex: "#ffeedd",
    } as unknown as ComputedShadingParams;
    const patch = computedShadingParamsToOptionPatch(params, buildOptions());
    expect(patch).toEqual({
      azimuthDeg: 0, strength: 60, coverage: Math.round((10 / 18) * 70 + 15), softness: 18,
      shadowColor: [32, 48, 64], rimLightColor: [255, 238, 221], rimLightStrength: 35,
    });
  });
});

function buildOptions() {
  const draft = buildStudioShadingAssistDraft(solid(2, 2, [1, 1, 1, 255]));
  if (draft.status !== "created") throw new Error("초안 없음");
  return draft.options;
}

describe("자동 명암 레이어 출력(두 장)", () => {
  it("곱하기는 그림자 마스크 + multiply, 빛은 빛 버퍼(스크린 레이어용)로 나뉘고 그림 사본을 내지 않는다", () => {
    const source = solid(12, 12, [220, 180, 150, 255]);
    const draft = buildStudioShadingAssistDraft(source, {
      blendMode: "multiply", shadingModel: "spherical-volume", rimLightStrength: 65, rimLightWidthPx: 2, lightLayer: true,
    });
    if (draft.status !== "created") throw new Error("초안 없음");
    const resolved = resolveShadingLayerOutput(draft, source, NAMES, true);
    expect(resolved.shadow.blendMode).toBe("multiply");
    expect(resolved.shadow.imageData).toBe(draft.mask);
    expect(resolved.shadow.name).toBe(NAMES.shadow);
    expect(resolved.light?.imageData).toBe(draft.light);
    expect(resolved.light?.name).toBe(NAMES.light);
    expect(resolved.shadow.imageData).not.toBe(draft.preview);
    expect(resolveShadingLayerOutput(draft, source, NAMES, false).light).toBeNull();
  });

  it("일반은 source-over 마스크, 선형 번은 그림자 걸린 픽셀만 미리 합성한 일반 레이어다", () => {
    const source = solid(8, 1, [200, 180, 160, 255]);
    const normal = buildStudioShadingAssistDraft(source, { blendMode: "normal", azimuthDeg: 270, lightLayer: true });
    const burn = buildStudioShadingAssistDraft(source, { blendMode: "linear-burn", azimuthDeg: 270, strength: 100, toneSteps: 0, softness: 0 });
    if (normal.status !== "created" || burn.status !== "created") throw new Error("초안 없음");
    expect(resolveShadingLayerOutput(normal, source, NAMES, true).shadow).toMatchObject({ blendMode: "source-over", imageData: normal.mask });
    // 빛이 한 픽셀도 없으면 빛 레이어를 내지 않는다.
    expect(resolveShadingLayerOutput(normal, source, NAMES, true).light).toBeNull();
    const burned = resolveShadingLayerOutput(burn, source, NAMES, true).shadow;
    expect(burned.blendMode).toBe("source-over");
    // 왼쪽(광원 쪽)은 비어 있고, 오른쪽은 max(0, c + s − 255) 색에 그림자 알파다.
    expect(Array.from(burned.imageData.data.slice(0, 4))).toEqual([0, 0, 0, 0]);
    const at = 7 * 4;
    expect(Array.from(burned.imageData.data.slice(at, at + 3))).toEqual([Math.max(0, 200 + 88 - 255), Math.max(0, 180 + 80 - 255), Math.max(0, 160 + 160 - 255)]);
    expect(burned.imageData.data[at + 3]).toBe(burn.mask.data[at + 3]);
  });
});

function disk(size: number): StudioImageDataLike {
  const data = new Uint8ClampedArray(size * size * 4);
  const center = (size - 1) / 2;
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) if (Math.hypot(x - center, y - center) <= size * 0.42) data.set([200, 180, 160, 255], (y * size + x) * 4);
  }
  return { data, width: size, height: size };
}

/** 표시 변형(좌우 반전·90° 회전)을 거친 화면에서 그림자 알파가 어느 쪽에 많은지. */
function screenShadow(mask: StudioImageDataLike, layer: { readonly flipped?: boolean; readonly rotation?: number }) {
  const sums = { left: 0, right: 0, top: 0, bottom: 0 };
  const n = mask.width;
  for (let y = 0; y < n; y += 1) {
    for (let x = 0; x < n; x += 1) {
      let sx = layer.flipped === true ? n - 1 - x : x;
      let sy = y;
      if (layer.rotation === 90) [sx, sy] = [n - 1 - sy, sx];
      const alpha = mask.data[(y * n + x) * 4 + 3];
      if (sx < n / 2) sums.left += alpha; else sums.right += alpha;
      if (sy < n / 2) sums.top += alpha; else sums.bottom += alpha;
    }
  }
  return sums;
}

describe("반전·회전한 레이어의 광원 방향(검토 반영)", () => {
  it("화면 방위를 레이어 공간으로 옮긴다: 회전을 되돌린 뒤 좌우 반전은 360−방위, 상하 반전은 180−방위", () => {
    expect(studioShadingLayerLocalAzimuth(270, {})).toBe(270);
    expect(studioShadingLayerLocalAzimuth(270, { flipped: true })).toBe(90);
    expect(studioShadingLayerLocalAzimuth(0, { flippedY: true })).toBe(180);
    expect(studioShadingLayerLocalAzimuth(0, { rotation: 90 })).toBe(270);
    expect(studioShadingLayerLocalAzimuth(45, { flipped: true, flippedY: true })).toBe(225);
  });

  for (const model of ["depth", "spherical-volume"] as const) {
    it(`${model}: 왼쪽(270°) 빛이면 반전·회전한 레이어도 화면에서 오른쪽(빛 반대쪽)에 그림자가 진다`, () => {
      const image = disk(96);
      const geometry = model === "depth" ? buildStudioShadingGeometry(image, null, { roundness: 1 }) : null;
      for (const layer of [{ flipped: true }, { rotation: 90 }, { flipped: true, rotation: 90 }]) {
        const azimuthDeg = studioShadingLayerLocalAzimuth(270, layer);
        const draft = buildStudioShadingAssistDraft(image, { azimuthDeg, shadingModel: model, toneSteps: 2, coverage: 50, softness: 30, strength: 80, lightLayer: true, elevationDeg: 30 }, geometry);
        if (draft.status !== "created") throw new Error(draft.detail);
        // 새 그림자 레이어는 대상의 반전·회전을 그대로 복사해 그려진다.
        const target = { id: "t", type: "image", src: "data:a", x: 0, y: 0, width: 96, height: 96, rotation: layer.rotation ?? 0, ...(layer.flipped ? { flipped: true } : {}) } as El;
        const plan = planStudioShadingCommit([target], { kind: "layers", targetId: "t", expectedSrc: "data:a", shadow: { dataUrl: "data:s", blendMode: "multiply", name: "s" }, light: null }, { masterEditMode: false, groups: [], newId: () => "n" });
        if (!plan.ok) throw new Error(plan.reason);
        expect(plan.elements[1]).toMatchObject({ rotation: layer.rotation ?? 0, ...(layer.flipped ? { flipped: true } : {}) });
        const shown = screenShadow(draft.mask, layer);
        expect(shown.right, JSON.stringify(layer)).toBeGreaterThan(shown.left * 2);
      }
    });
  }
});
