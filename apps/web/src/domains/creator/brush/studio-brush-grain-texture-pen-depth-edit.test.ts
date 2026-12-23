/**
 * 질감 깊이를 펜 입력으로 바꾸는 조절의 편집 규칙 시험.
 *
 * 앞쪽은 값(만들기·고치기·끄기·표시 없는 예전 컨트롤)을, 뒤쪽은 높이 계열의 최소 깊이 하한과 안내 문구의 근거를
 * 실제 커버리지 렌더러의 획 계획으로 본다.
 */
import { describe, expect, it } from "vitest";

import { planStudioDynamicBrushCoverageMarks } from "../studio-dynamic-brush-coverage-renderer";

import {
  normalizeStudioBrushDynamicsSettings,
  serializeStudioBrushDynamicsSettingsCanonical,
  studioBrushDynamicsPresetSettings,
  type NormalizedStudioBrushDynamicsSettings,
  type StudioDynamicBrushDab,
} from "./studio-brush-dynamics";
import { updateStudioBrushDynamicsGrain } from "./studio-brush-dynamics-editor";
import {
  STUDIO_BRUSH_GRAIN_TEXTURE_FALLBACK_STRENGTH,
  studioBrushGrainTextureEditPatch,
  studioBrushGrainTextureView,
  type StudioBrushGrainTextureEdit,
} from "./studio-brush-grain-texture-edit";
import {
  STUDIO_BRUSH_TEXTURE_COMBINE_MODES_V1,
  STUDIO_BRUSH_TEXTURE_LIMITS_V1,
  type StudioBrushTextureDepthControlSettingsV1,
} from "./studio-brush-texture-combine";

import type { StudioBrushGrainSettings } from "./studio-brush-material-dynamics";
import type { StudioBrushR8TextureGrainSource } from "./studio-brush-r8-grain-asset-contract";

const LIMITS = STUDIO_BRUSH_TEXTURE_LIMITS_V1;
const HEIGHT_MODES = ["height", "linear-height"] as const;
const serialize = serializeStudioBrushDynamicsSettingsCanonical;

const PAPER_SOURCE: StudioBrushR8TextureGrainSource = {
  kind: "r8-texture-v1",
  asset: {
    assetId: "grain-texture-pen-depth-paper",
    encodedSha256: `sha256:${"e".repeat(64)}`,
    decodedSha256: `sha256:${"d".repeat(64)}`,
    byteLength: 64,
    mediaType: "image/png",
    width: 16,
    height: 16,
    channel: "luminance",
    encoding: "r8-unorm",
  },
};

function brush(
  grain: StudioBrushGrainSettings,
  base: NormalizedStudioBrushDynamicsSettings = studioBrushDynamicsPresetSettings("ink-particle"),
): NormalizedStudioBrushDynamicsSettings {
  return updateStudioBrushDynamicsGrain(base, {
    space: "canvas-fixed", amount: 0.6, scale: 3, contrast: 0.8, seed: 7, movement: 0, source: null, texture: null, ...grain,
  });
}

/** 화면이 하는 그대로: 도우미 패치를 updateStudioBrushDynamicsGrain 에 넘긴다. */
function edit(settings: NormalizedStudioBrushDynamicsSettings, change: StudioBrushGrainTextureEdit) {
  return updateStudioBrushDynamicsGrain(settings, studioBrushGrainTextureEditPatch(settings.grain, change));
}

const view = (settings: NormalizedStudioBrushDynamicsSettings) => studioBrushGrainTextureView(settings.grain);

describe("펜 입력으로 깊이 바꾸기", () => {
  it("입력을 고르면 도장마다 적용되는 컨트롤이 생기고, 끄면 예전 그레인 브러시로 돌아온다", () => {
    const plain = brush({ amount: 0.6 });
    expect(view(plain).penDepth).toBeNull();
    const pressed = edit(plain, { penDepth: { source: "pressure" } });
    expect(pressed.grain.amount).toBe(0.6);
    expect(pressed.grain.texture).toMatchObject({
      mode: "multiply",
      depth: 0.6,
      depthControl: { source: "pressure", strength: 1, curve: 1, invert: false, perDab: true },
    });
    expect(view(pressed).penDepth).toEqual({ source: "pressure", strength: 1, curve: 1, invert: false });
    expect(serialize(edit(pressed, { penDepth: null }))).toBe(serialize(plain));
  });

  it("항목 하나를 고치면 나머지는 그대로다", () => {
    let settings = edit(brush({ amount: 0.6 }), { penDepth: { source: "pressure" } });
    settings = edit(settings, { penDepth: { strength: 0.4 } });
    expect(view(settings).penDepth).toEqual({ source: "pressure", strength: 0.4, curve: 1, invert: false });
    settings = edit(settings, { penDepth: { curve: 2 } });
    expect(view(settings).penDepth).toEqual({ source: "pressure", strength: 0.4, curve: 2, invert: false });
    settings = edit(settings, { penDepth: { invert: true } });
    expect(view(settings).penDepth).toEqual({ source: "pressure", strength: 0.4, curve: 2, invert: true });
    settings = edit(settings, { penDepth: { source: "speed" } });
    expect(view(settings).penDepth).toEqual({ source: "speed", strength: 0.4, curve: 2, invert: true });
    // 다른 항목을 고쳐도 펜 입력은 그대로다.
    for (const change of [{ strength: 0.3 }, { mode: "subtract" }, { depthJitter: 0.5 }, { invert: true }, { soft: true }] as const) {
      expect(view(edit(settings, change)).penDepth).toEqual({ source: "speed", strength: 0.4, curve: 2, invert: true });
    }
  });

  it("범위를 벗어난 값은 엔진 한계로 잘리고, 숫자가 아니면 지금 값을 유지한다", () => {
    const settings = edit(brush({ amount: 0.6 }), { penDepth: { source: "pressure", strength: 0.4, curve: 2 } });
    expect(view(edit(settings, { penDepth: { strength: 9 } })).penDepth?.strength).toBe(LIMITS.depthControlStrength.max);
    expect(view(edit(settings, { penDepth: { curve: 0 } })).penDepth?.curve).toBe(LIMITS.depthControlCurve.min);
    expect(view(edit(settings, { penDepth: { strength: Number.NaN, curve: Number.NaN } })).penDepth)
      .toEqual({ source: "pressure", strength: 0.4, curve: 2, invert: false });
  });

  it("세기를 0% 까지 내려도 고른 입력은 남는다", () => {
    const settings = edit(brush({ amount: 0.6 }), { penDepth: { source: "twist", strength: 0 } });
    expect(view(settings).penDepth).toEqual({ source: "twist", strength: 0, curve: 1, invert: false });
    // 세기 0% 는 깊이를 바꾸지 않으므로 최소 깊이도 쓰이지 않는다.
    expect(view(settings).minimumDepthApplies).toBe(false);
  });

  it("예전 이름으로 저장된 기울기는 기울기로 읽는다", () => {
    const settings = brush({ texture: { mode: "multiply", depth: 0.6, depthControl: { source: "tilt", perDab: true } } });
    expect(view(settings).penDepth?.source).toBe("tilt-magnitude");
  });

  it("도장마다 적용하는 표시가 없는 예전 컨트롤은 꺼진 것으로 보이고, 입력을 고르면 저장된 값에서 시작한다", () => {
    const stored: StudioBrushTextureDepthControlSettingsV1 = { source: "tilt-magnitude", strength: 0.7, curve: 2, invert: true };
    const settings = brush({ amount: 0.6, texture: { mode: "overlay", depth: 0.6, depthControl: stored } });
    expect(view(settings).penDepth).toBeNull();
    expect(view(settings).minimumDepthApplies).toBe(false);
    // 다른 편집은 그 값을 건드리지 않아 그림이 바뀌지 않는다.
    expect(edit(settings, { depthJitter: 0.2 }).grain.texture?.depthControl).toEqual(stored);
    expect(edit(settings, { penDepth: { source: "pressure" } }).grain.texture?.depthControl)
      .toEqual({ ...stored, source: "pressure", perDab: true });
  });

  it("꺼진 브러시에서 입력을 고르면 기본 진하기로 켜고, 꺼진 종이 질감 브러시는 꺼진 채로 둔다", () => {
    const on = edit(brush({ amount: 0 }), { penDepth: { source: "pressure" } });
    expect(on.grain.amount).toBe(STUDIO_BRUSH_GRAIN_TEXTURE_FALLBACK_STRENGTH);
    expect(on.grain.texture?.depth).toBe(STUDIO_BRUSH_GRAIN_TEXTURE_FALLBACK_STRENGTH);
    const paper = edit(brush({ amount: 0, source: PAPER_SOURCE }), { penDepth: { source: "pressure" } });
    expect(paper.grain.amount).toBe(0);
    expect(view(paper).penDepth?.source).toBe("pressure");
  });
});

describe("펜 입력과 최소 깊이", () => {
  it("펜 입력이 깊이를 바꾸면 흔들림이 없어도 최소 깊이를 쓴다", () => {
    const settings = edit(brush({ amount: 0.6 }), { penDepth: { source: "pressure" } });
    expect(view(settings).minimumDepthApplies).toBe(true);
    expect(edit(settings, { minimumDepth: 0.3 }).grain.texture).toMatchObject({ depth: 0.6, minimumDepth: 0.3 });
  });

  it("높이 계열은 입력이 0 이어도 깊이가 1% 밑으로 내려가지 않게 최소 깊이를 올리고, 끄면 도로 내린다", () => {
    for (const mode of HEIGHT_MODES) {
      const plain = edit(brush({ amount: 0.6 }), { mode });
      const pressed = edit(plain, { penDepth: { source: "pressure" } });
      expect(pressed.grain.texture?.minimumDepth).toBe(0.02);
      expect(view(pressed).minimumDepthFloor).toBe(0.02);
      expect(serialize(edit(pressed, { penDepth: null }))).toBe(serialize(plain));
      // 세기 50% 면 가장 얕아도 30% 라 올리지 않는다. 흔들림과 겹쳐 1% 밑이 되면 올린다(60% × 10% × 10% = 0.6%).
      expect(edit(pressed, { penDepth: { strength: 0.5 } }).grain.texture?.minimumDepth).toBe(0);
      const both = edit(edit(plain, { penDepth: { source: "pressure", strength: 0.9 } }), { depthJitter: 0.9 });
      expect(both.grain.texture?.minimumDepth).toBe(0.02);
    }
    // 깊이 0 이 "질감 없음"인 방식은 올리지 않는다.
    expect(edit(brush({ amount: 0.6 }), { penDepth: { source: "pressure" } }).grain.texture?.minimumDepth).toBe(0);
  });

  it("높이 방식에서 펜 입력이 깊이를 1/12 밑으로 내릴 수 있으면 색이 묻지 않을 수 있다고 읽는다", () => {
    const canStayBlank = (control: StudioBrushTextureDepthControlSettingsV1, minimumDepth = 0) => view(brush({
      texture: { mode: "height", depth: 0.5, minimumDepth, depthControl: control },
    })).shallowDepthCanLeaveNoInk;
    expect(canStayBlank({ source: "pressure", perDab: true })).toBe(true);
    expect(canStayBlank({ source: "pressure", perDab: true }, 0.17)).toBe(false);
    expect(canStayBlank({ source: "pressure", strength: 0.5, perDab: true })).toBe(false);
    // 표시 없는 예전 컨트롤은 깊이를 바꾸지 않는다.
    expect(canStayBlank({ source: "pressure" })).toBe(false);
  });
});

describe("실제 렌더러의 획 계획에서", () => {
  const PRESET_TIP = studioBrushDynamicsPresetSettings("ink-particle");
  const SOFT_TIP = normalizeStudioBrushDynamicsSettings({ tip: { shape: "soft", softness: 0.8 }, taper: { enabled: false } });
  const HARD_TIP = normalizeStudioBrushDynamicsSettings({ tip: { shape: "hard" }, taper: { enabled: false } });

  /** 모든 도장의 깊이 배율이 같은 획에 묻은 색의 양(마크 알파의 합). */
  function ink(dynamics: NormalizedStudioBrushDynamicsSettings, textureDepthScale: number): number {
    const dabs: StudioDynamicBrushDab[] = Array.from({ length: 8 }, (_, index) => ({
      index, progress: index / 8, sourceX: 10 + index * 9, sourceY: 20 + index * 5, x: 10 + index * 9, y: 20 + index * 5,
      size: 32, opacity: 0.8, flow: 0.9, spacing: 4, scatter: 0, angle: 0, roundness: 1, textureDepthScale,
    }));
    const result = planStudioDynamicBrushCoverageMarks({
      dabVariations: [dabs], dynamics, dynamicSeed: 42, stroke: "#336699", stampGrid: 7, markBudget: 100_000,
    });
    if (!result.ok) throw new Error(`커버리지 계획이 거부됐습니다: ${result.reason}`);
    return result.marks.reduce((sum, mark) => sum + mark.alpha, 0);
  }

  it("높이 계열 획은 기울기를 보내지 않는 마우스처럼 입력이 0 이어도 비지 않는다", () => {
    for (const tip of [PRESET_TIP, SOFT_TIP, HARD_TIP]) {
      for (const mode of HEIGHT_MODES) {
        const produced = edit(edit(brush({ amount: 0.6 }, tip), { mode }), { penDepth: { source: "tilt-magnitude" } });
        expect(view(produced).penDepth?.source).toBe("tilt-magnitude");
        expect(ink(produced, 0)).toBeGreaterThan(0);
        // 하한이 없으면 획이 통째로 빈다.
        const unguarded = brush({ amount: 0.6, texture: { mode, depth: 0.6, depthControl: { source: "tilt-magnitude", perDab: true } } }, tip);
        expect(ink(unguarded, 0)).toBe(0);
      }
    }
  });

  it("높이 계열에서 필압 20~100% 의 차이는 진하기 20% 안팎에서 가장 크다(안내 문구의 근거)", () => {
    for (const mode of HEIGHT_MODES) {
      const difference = (strength: number) => {
        const settings = brush({ amount: strength, texture: { mode, depth: strength, depthControl: { source: "pressure", perDab: true } } }, HARD_TIP);
        return ink(settings, 1) - ink(settings, 0.2);
      };
      const near = difference(0.2);
      for (const strength of [0.05, 0.5, 0.8, 1]) expect(near).toBeGreaterThan(difference(strength));
    }
  });

  it("높이 계열은 입력이 클수록 색이 넓게 묻고, 곱하기·빼기는 질감이 뚜렷해져 색이 덜 묻는다(안내 문구의 근거)", () => {
    for (const mode of STUDIO_BRUSH_TEXTURE_COMBINE_MODES_V1) {
      const height = mode === "height" || mode === "linear-height";
      if (!height && mode !== "multiply" && mode !== "subtract") continue;
      const settings = brush({ amount: 0.12, texture: { mode, depth: 0.12, depthControl: { source: "pressure", perDab: true } } }, SOFT_TIP);
      const [light, middle, hard] = [0.1, 0.4, 1].map((scale) => ink(settings, scale));
      if (height) {
        expect(middle).toBeGreaterThan(light);
        expect(hard).toBeGreaterThan(middle);
      } else {
        expect(middle).toBeLessThan(light);
        expect(hard).toBeLessThan(middle);
      }
    }
  });
});
