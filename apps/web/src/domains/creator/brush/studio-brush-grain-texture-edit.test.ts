/**
 * 그레인 질감 섹션 편집 규칙 시험.
 *
 * 앞쪽은 규칙 자체(진하기 하나, 섹션 만들기, 항등 정리, 다루지 않는 값 보존)를 보고, 뒤쪽은 도우미가 만든
 * 설정을 실제 샘플러와 커버리지 렌더러의 획 계획에 넣어 그림 값이 달라지는지 본다. "예전 화면"은 호스트에서
 * 지운 예전 코드를 여기서 따로 다시 적은 것이라, 비교 기준이 새 도우미에 기대지 않는다.
 */
import { describe, expect, it } from "vitest";

import { planStudioDynamicBrushCoverageMarks } from "../studio-dynamic-brush-coverage-renderer";
import { sha256HexPortable } from "../studio-sha256";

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
  STUDIO_BRUSH_GRAIN_TEXTURE_HEIGHT_MINIMUM_STRENGTH,
  studioBrushGrainTextureEditPatch,
  studioBrushGrainTextureEnablePatch,
  studioBrushGrainTextureMinimumStrength,
  studioBrushGrainTextureStrength,
  studioBrushGrainTextureView,
  type StudioBrushGrainTextureEdit,
} from "./studio-brush-grain-texture-edit";
import {
  resolveNormalizedStudioBrushGrainAlphaMultiplierAt,
  serializeStudioBrushGrainSettingsCanonical,
  type NormalizedStudioBrushGrainSettings,
  type StudioBrushGrainSettings,
} from "./studio-brush-material-dynamics";
import {
  StudioBrushR8GrainRegistry,
  composeStudioBrushR8TipPaperAlphaMap,
} from "./studio-brush-r8-grain-runtime";
import {
  STUDIO_BRUSH_TEXTURE_COMBINE_MODES_V1,
  STUDIO_BRUSH_TEXTURE_LIMITS_V1,
} from "./studio-brush-texture-combine-v1";

import type { StudioBrushTipAlphaMap } from "./studio-brush-tip-stamp";

const PRESET = studioBrushDynamicsPresetSettings("ink-particle");
const LIMITS = STUDIO_BRUSH_TEXTURE_LIMITS_V1;
/** 깊이 0 이 "붓이 닿지 않음"인 높이 계열과, 깊이 0 이 "효과 없음"인 나머지 방식. */
const HEIGHT_MODES = ["height", "linear-height"] as const;
const FLAT_MODES = STUDIO_BRUSH_TEXTURE_COMBINE_MODES_V1.filter((mode) => mode !== "height" && mode !== "linear-height");

/** 시험용 브러시: 바탕 브러시의 그레인을 통째로 갈아 끼운다(섹션 없음이 기본). */
function brush(
  grain: StudioBrushGrainSettings,
  base: NormalizedStudioBrushDynamicsSettings = PRESET,
): NormalizedStudioBrushDynamicsSettings {
  return updateStudioBrushDynamicsGrain(base, {
    space: "canvas-fixed",
    amount: 0.6,
    scale: 3,
    contrast: 0.8,
    seed: 7,
    movement: 0,
    source: null,
    texture: null,
    ...grain,
  });
}

/** 화면이 하는 그대로: 도우미 패치를 updateStudioBrushDynamicsGrain 에 넘긴다. */
function edit(
  settings: NormalizedStudioBrushDynamicsSettings,
  change: StudioBrushGrainTextureEdit,
): NormalizedStudioBrushDynamicsSettings {
  return updateStudioBrushDynamicsGrain(settings, studioBrushGrainTextureEditPatch(settings.grain, change));
}

/** 예전 화면의 "질감 진하기": amount 만 썼다. */
function legacyStrength(
  settings: NormalizedStudioBrushDynamicsSettings,
  amount: number,
): NormalizedStudioBrushDynamicsSettings {
  return updateStudioBrushDynamicsGrain(settings, { amount });
}

type ToggleFlag = "soft" | "invertForEraser";
const TOGGLE_FLAGS: readonly ToggleFlag[] = ["soft", "invertForEraser"];

/** 예전 화면의 두 체크박스: 섹션이 없으면 { 곱하기, 깊이 = amount || 0.5 } 로 만들고 플래그만 썼다. */
function legacyToggle(
  settings: NormalizedStudioBrushDynamicsSettings,
  flag: ToggleFlag,
  checked: boolean,
): NormalizedStudioBrushDynamicsSettings {
  const section = settings.grain.texture ?? { mode: "multiply", depth: settings.grain.amount || 0.5 };
  return updateStudioBrushDynamicsGrain(settings, {
    texture: flag === "soft" ? { ...section, soft: checked } : { ...section, invertForEraser: checked },
  });
}

/** 같은 체크박스를 새 도우미로 누른다. */
function toggle(
  settings: NormalizedStudioBrushDynamicsSettings,
  flag: ToggleFlag,
  checked: boolean,
): NormalizedStudioBrushDynamicsSettings {
  return edit(settings, flag === "soft" ? { soft: checked } : { invertForEraser: checked });
}

const serialize = serializeStudioBrushDynamicsSettingsCanonical;

/** 고정 씨앗·고정 격자의 그레인 배수 64개. */
function grid(grain: NormalizedStudioBrushGrainSettings, dabIndex = 0, strokeSeed = 77): number[] {
  const values: number[] = [];
  for (let y = 0; y < 8; y += 1) {
    for (let x = 0; x < 8; x += 1) {
      values.push(resolveNormalizedStudioBrushGrainAlphaMultiplierAt(
        x * 3.7 + 0.4, y * 2.9 + 0.8, 0, 0, strokeSeed, grain, dabIndex,
      ));
    }
  }
  return values;
}

/** 같은 격자의 패턴 값 그대로: 섹션 없는 진하기 1 그레인의 배수는 패턴 값과 같다(1 − 1·(1 − p)). */
function patternGrid(strokeSeed = 77): number[] {
  return grid(brush({ amount: 1 }).grain, 0, strokeSeed);
}

/**
 * 렌더러가 그레인을 적용하는 두 경로. 발자국을 적분하는 팁(부드러운 팁, PRESET 같은 알파 맵 팁)은 섹션이
 * 있으면 amount 를 보지 않고, 표본마다 찍는 팁(단단한 팁)은 amount > 0 일 때만 그레인을 건다.
 */
const SOFT_TIP = normalizeStudioBrushDynamicsSettings({ tip: { shape: "soft", softness: 0.8 }, taper: { enabled: false } });
const HARD_TIP = normalizeStudioBrushDynamicsSettings({ tip: { shape: "hard" }, taper: { enabled: false } });
const FOOTPRINT_TIPS = [PRESET, SOFT_TIP];
const ALL_TIPS = [PRESET, SOFT_TIP, HARD_TIP];

/** 실제 커버리지 렌더러가 세운 획 계획: 마크 수와 알파 합(묻은 색의 양). */
function ink(dynamics: NormalizedStudioBrushDynamicsSettings): { marks: number; alpha: number } {
  const dabs: StudioDynamicBrushDab[] = Array.from({ length: 8 }, (_, index) => ({
    index, progress: index / 8, sourceX: 10 + index * 9, sourceY: 20 + index * 5, x: 10 + index * 9, y: 20 + index * 5,
    size: 32, opacity: 0.8, flow: 0.9, spacing: 4, scatter: 0, angle: 0, roundness: 1,
  }));
  const plan = planStudioDynamicBrushCoverageMarks({
    dabVariations: [dabs], dynamics, dynamicSeed: 42, stroke: "#336699", stampGrid: 7, markBudget: 100_000,
  });
  if (!plan.ok) throw new Error(`커버리지 계획이 거부됐습니다: ${plan.reason}`);
  return { marks: plan.marks.length, alpha: plan.marks.reduce((sum, mark) => sum + mark.alpha, 0) };
}

describe("질감 진하기는 하나다", () => {
  it("섹션이 없으면 amount 를 읽고 쓰며 결과가 예전 화면과 같다", () => {
    for (const amount of [0, 0.37, 1]) {
      const settings = brush({ amount });
      expect(studioBrushGrainTextureStrength(settings.grain)).toBe(amount);
      for (const next of [0, 0.48, 1]) {
        expect(studioBrushGrainTextureEditPatch(settings.grain, { strength: next })).toEqual({ amount: next, texture: null });
        expect(serialize(edit(settings, { strength: next }))).toBe(serialize(legacyStrength(settings, next)));
      }
    }
  });

  it("섹션이 있으면 texture.depth 를 읽고, 고치면 amount 와 texture.depth 에 같은 값을 쓴다", () => {
    // amount 와 깊이가 어긋난 예전 저장본: 체크박스를 켠 뒤 amount 만 움직인 상태다.
    const settings = brush({ amount: 0.3, texture: { mode: "height", depth: 0.5 } });
    expect(studioBrushGrainTextureStrength(settings.grain)).toBe(0.5);
    const next = edit(settings, { strength: 0.2 });
    expect(next.grain.amount).toBe(0.2);
    expect(next.grain.texture).toMatchObject({ mode: "height", depth: 0.2 });
  });

  it("진하기가 아닌 편집도 amount 를 섹션 깊이에 맞춘다", () => {
    const settings = brush({ amount: 0.3, texture: { mode: "height", depth: 0.5 } });
    const next = edit(settings, { invert: true });
    expect(next.grain.texture).toMatchObject({ mode: "height", depth: 0.5, invert: true });
    expect(next.grain.amount).toBe(0.5);
  });

  it("범위를 벗어난 값은 엔진 한계로 잘리고, 숫자가 아니면 지금 값을 유지한다", () => {
    const settings = brush({ amount: 0.6, texture: { mode: "subtract", depth: 0.6 } });
    expect(studioBrushGrainTextureEditPatch(settings.grain, { strength: 7 }))
      .toMatchObject({ amount: LIMITS.depth.max, texture: { depth: LIMITS.depth.max } });
    expect(studioBrushGrainTextureEditPatch(settings.grain, { strength: -3 }))
      .toMatchObject({ amount: LIMITS.depth.min, texture: { depth: LIMITS.depth.min } });
    for (const broken of [Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(studioBrushGrainTextureEditPatch(settings.grain, { strength: broken }))
        .toMatchObject({ amount: 0.6, texture: { mode: "subtract", depth: 0.6 } });
    }
  });
});

describe("진하기 0", () => {
  it("높이 계열이 아닌 방식은 섹션을 둔 채 꺼진다: amount 와 깊이가 0 이고 샘플은 전부 1 이다", () => {
    for (const mode of FLAT_MODES) {
      // 뒤집기를 켜 둬서 곱하기도 섹션이 남는다.
      const on = edit(edit(brush({ amount: 0.6 }), { mode }), { invert: true });
      expect(studioBrushGrainTextureMinimumStrength(on.grain)).toBe(LIMITS.depth.min);
      for (const strength of [0, -1]) {
        const off = edit(on, { strength });
        expect(off.grain.amount).toBe(0);
        expect(off.grain.texture).toMatchObject({ mode, depth: 0, invert: true });
        expect(new Set(grid(off.grain))).toEqual(new Set([1]));
      }
    }
    // 진하기 0 을 다른 값과 함께 직접 적은 편집은 섹션이 없던 브러시에서도 기본 진하기로 켜지 않는다.
    expect(edit(brush({ amount: 0.6 }), { strength: 0, invert: true }).grain)
      .toMatchObject({ amount: 0, texture: { mode: "multiply", depth: 0, invert: true } });
  });

  it("높이 계열은 깊이 0 에서 색이 전혀 묻지 않아, 진하기를 내려도 가장 낮은 칸에서 멈춘다", () => {
    expect(STUDIO_BRUSH_GRAIN_TEXTURE_HEIGHT_MINIMUM_STRENGTH).toBe(0.01);
    for (const mode of HEIGHT_MODES) {
      // 엔진 사실: 이 방식의 깊이 0 은 "끄기"가 아니라 "붓이 닿지 않음"이다.
      expect(new Set(grid(brush({ amount: 0, texture: { mode, depth: 0 } }).grain))).toEqual(new Set([0]));

      const on = edit(brush({ amount: 0.6 }), { mode });
      expect(studioBrushGrainTextureMinimumStrength(on.grain)).toBe(STUDIO_BRUSH_GRAIN_TEXTURE_HEIGHT_MINIMUM_STRENGTH);
      for (const strength of [0, -1]) {
        const lowest = edit(on, { strength });
        expect(lowest.grain.amount).toBe(STUDIO_BRUSH_GRAIN_TEXTURE_HEIGHT_MINIMUM_STRENGTH);
        expect(lowest.grain.texture).toMatchObject({ mode, depth: STUDIO_BRUSH_GRAIN_TEXTURE_HEIGHT_MINIMUM_STRENGTH });
        // 가장 낮은 칸에서도 가장 움푹한 곳에는 색이 묻는다.
        expect(Math.max(...grid(lowest.grain))).toBeGreaterThan(0.1);
      }
      // 하한 위의 값은 그대로 쓴다.
      expect(edit(on, { strength: 0.02 }).grain).toMatchObject({ amount: 0.02, texture: { mode, depth: 0.02 } });
    }
  });

  it("꺼진 브러시가 높이 계열이 되면 섹션이 이미 있어도 기본 진하기로 켠다", () => {
    for (const mode of HEIGHT_MODES) {
      const off = edit(edit(brush({ amount: 0.6 }), { mode: "subtract" }), { strength: 0 });
      expect(off.grain).toMatchObject({ amount: 0, texture: { mode: "subtract", depth: 0 } });
      expect(edit(off, { mode }).grain).toMatchObject({
        amount: STUDIO_BRUSH_GRAIN_TEXTURE_FALLBACK_STRENGTH,
        texture: { mode, depth: STUDIO_BRUSH_GRAIN_TEXTURE_FALLBACK_STRENGTH },
      });
    }
  });

  it("높이 계열이 깊이 0 으로 저장된 브러시는 다음 편집에서 고쳐진다", () => {
    const stuck = brush({ amount: 0.4, texture: { mode: "height", depth: 0 } });
    expect(studioBrushGrainTextureStrength(stuck.grain)).toBe(0);
    const edits: readonly StudioBrushGrainTextureEdit[] = [
      {}, { invert: true }, { depthJitter: 0.3 }, { soft: true }, { invertForEraser: true }, { mode: "linear-height" },
      // 숫자가 아닌 진하기는 진하기를 고친 편집으로 치지 않는다(가장 낮은 칸이 아니라 기본 진하기).
      { strength: Number.NaN },
    ];
    for (const change of edits) {
      const healed = edit(stuck, change).grain;
      expect(healed.amount).toBe(STUDIO_BRUSH_GRAIN_TEXTURE_FALLBACK_STRENGTH);
      expect(healed.texture?.depth).toBe(STUDIO_BRUSH_GRAIN_TEXTURE_FALLBACK_STRENGTH);
    }
    // 높이 계열 밖으로 나가는 편집은 깊이 0 이 곧 꺼짐이라 그대로 둔다.
    expect(edit(stuck, { mode: "subtract" }).grain).toMatchObject({ amount: 0, texture: { mode: "subtract", depth: 0 } });
    expect(studioBrushGrainTextureEditPatch(stuck.grain, { mode: "multiply" })).toEqual({ amount: 0, texture: null });
  });
});

describe("꺼진 그레인 켜기(종이 질감을 고를 때)", () => {
  it("켜져 있는 브러시는 건드리지 않는다", () => {
    const active: readonly StudioBrushGrainSettings[] = [
      { amount: 0.01 },
      { amount: 0.6 },
      { amount: 0.6, texture: { mode: "multiply", depth: 0.6, soft: true } },
      // 두 값이 어긋나 있어도 둘 다 0 보다 크면 그려지고 있는 브러시다.
      { amount: 0.3, texture: { mode: "height", depth: 0.5 } },
    ];
    for (const grain of active) expect(studioBrushGrainTextureEnablePatch(brush(grain).grain)).toBeNull();
  });

  it("섹션 없는 꺼진 브러시는 예전 화면처럼 amount 만 기본 진하기로 올린다", () => {
    expect(studioBrushGrainTextureEnablePatch(brush({ amount: 0 }).grain))
      .toEqual({ amount: STUDIO_BRUSH_GRAIN_TEXTURE_FALLBACK_STRENGTH, texture: null });
  });

  it("섹션이 있으면 amount 와 깊이를 함께 켠다", () => {
    const enable = (grain: StudioBrushGrainSettings) => studioBrushGrainTextureEnablePatch(brush(grain).grain);
    // 이 화면에서 진하기를 0 으로 내린 브러시: 기본 진하기로 켠다.
    expect(enable({ amount: 0, texture: { mode: "subtract", depth: 0 } }))
      .toMatchObject({ amount: 0.5, texture: { mode: "subtract", depth: 0.5 } });
    // 예전 화면에서 amount 만 0 으로 내린 브러시: 섹션에 남아 있던 진하기를 그대로 쓴다.
    expect(enable({ amount: 0, texture: { mode: "multiply", depth: 0.8, soft: true } }))
      .toMatchObject({ amount: 0.8, texture: { mode: "multiply", depth: 0.8, soft: true } });
    // amount 만 켜져 있고 깊이가 0 인 브러시: amount 만으로는 섹션이 그려지지 않는다.
    expect(enable({ amount: 0.4, texture: { mode: "subtract", depth: 0 } }))
      .toMatchObject({ amount: 0.5, texture: { mode: "subtract", depth: 0.5 } });
    expect(enable({ amount: 0.4, texture: { mode: "height", depth: 0 } }))
      .toMatchObject({ amount: 0.5, texture: { mode: "height", depth: 0.5 } });
  });
});

describe("질감 섞는 방식", () => {
  it("섹션이 없는 브러시에서 고르면 지금 진하기를 깊이로 섹션을 만든다", () => {
    const settings = brush({ amount: 0.6 });
    for (const mode of STUDIO_BRUSH_TEXTURE_COMBINE_MODES_V1) {
      const next = edit(settings, { mode });
      expect(next.grain.amount).toBe(0.6);
      if (mode === "multiply") {
        expect(next.grain).not.toHaveProperty("texture");
        continue;
      }
      expect(next.grain.texture).toEqual({
        depthControl: null,
        mode,
        depth: 0.6,
        depthJitter: 0,
        minimumDepth: 0,
        brightness: 0,
        contrast: 0,
        invert: false,
      });
    }
  });

  it("진하기가 0 이면 예전 체크박스와 같은 기본 진하기로 섹션을 만들고 amount 에도 쓴다", () => {
    expect(STUDIO_BRUSH_GRAIN_TEXTURE_FALLBACK_STRENGTH).toBe(0.5);
    for (const mode of STUDIO_BRUSH_TEXTURE_COMBINE_MODES_V1) {
      const next = edit(brush({ amount: 0 }), { mode });
      if (mode === "multiply") {
        // 곱하기는 섹션이 생기지 않으므로 꺼진 브러시 그대로다.
        expect(serialize(next)).toBe(serialize(brush({ amount: 0 })));
        continue;
      }
      expect(next.grain.amount).toBe(STUDIO_BRUSH_GRAIN_TEXTURE_FALLBACK_STRENGTH);
      expect(next.grain.texture).toMatchObject({ mode, depth: STUDIO_BRUSH_GRAIN_TEXTURE_FALLBACK_STRENGTH });
    }
  });

  it("이미 섹션이 있는 꺼진 브러시는 방식을 바꿔도 켜지 않는다(높이 계열 제외)", () => {
    const next = edit(brush({ amount: 0, texture: { mode: "subtract", depth: 0 } }), { mode: "hard-mix" });
    expect(next.grain.amount).toBe(0);
    expect(next.grain.texture).toMatchObject({ mode: "hard-mix", depth: 0 });
  });
});

describe("깊이 흔들림과 최소 깊이", () => {
  it("값을 섹션에 쓰고 범위는 엔진 한계를 따른다", () => {
    const jittered = edit(brush({ amount: 0.6 }), { depthJitter: 0.35 });
    expect(jittered.grain.amount).toBe(0.6);
    expect(jittered.grain.texture).toMatchObject({ mode: "multiply", depth: 0.6, depthJitter: 0.35, minimumDepth: 0 });
    const floored = edit(jittered, { minimumDepth: 0.4 });
    expect(floored.grain.texture).toMatchObject({ depthJitter: 0.35, minimumDepth: 0.4 });

    expect(studioBrushGrainTextureEditPatch(floored.grain, { depthJitter: 9 }).texture?.depthJitter).toBe(LIMITS.depthJitter.max);
    expect(studioBrushGrainTextureEditPatch(floored.grain, { depthJitter: -9 }).texture?.depthJitter).toBe(LIMITS.depthJitter.min);
    expect(studioBrushGrainTextureEditPatch(floored.grain, { minimumDepth: 9 }).texture?.minimumDepth).toBe(LIMITS.minimumDepth.max);
    expect(studioBrushGrainTextureEditPatch(jittered.grain, { minimumDepth: -9 }).texture?.minimumDepth).toBe(LIMITS.minimumDepth.min);
    expect(studioBrushGrainTextureEditPatch(floored.grain, { depthJitter: Number.NaN }).texture?.depthJitter).toBe(0.35);
  });

  it("최소 깊이는 흔들림이 있거나 깊이 컨트롤이 걸린 섹션에서만 쓰인다", () => {
    expect(studioBrushGrainTextureView(brush({ amount: 0.6 }).grain).minimumDepthApplies).toBe(false);
    expect(studioBrushGrainTextureView(brush({ texture: { mode: "height", depth: 0.6 } }).grain).minimumDepthApplies).toBe(false);
    expect(studioBrushGrainTextureView(edit(brush({ amount: 0.6 }), { depthJitter: 0.01 }).grain).minimumDepthApplies).toBe(true);
    expect(studioBrushGrainTextureView(
      brush({ texture: { mode: "multiply", depth: 0.6, depthControl: { source: "pressure" } } }).grain,
    ).minimumDepthApplies).toBe(true);
  });
});

describe("질감 뒤집기와 두 체크박스", () => {
  it("섹션이 없는 브러시는 모두 꺼진 기본값으로 읽는다", () => {
    expect(studioBrushGrainTextureView(brush({ amount: 0.6 }).grain)).toEqual({
      mode: "multiply",
      heightMode: false,
      depthJitter: 0,
      minimumDepth: 0,
      invert: false,
      soft: false,
      invertForEraser: false,
      minimumDepthApplies: false,
    });
  });

  it("높이 계열 방식만 heightMode 로 읽는다", () => {
    for (const mode of STUDIO_BRUSH_TEXTURE_COMBINE_MODES_V1) {
      const view = studioBrushGrainTextureView(brush({ amount: 0.6, texture: { mode, depth: 0.6, invert: true } }).grain);
      expect(view.mode).toBe(mode);
      expect(view.heightMode).toBe(mode === "height" || mode === "linear-height");
    }
  });

  it("질감 뒤집기를 켜면 섹션이 생기고 끄면 사라진다", () => {
    const inverted = edit(brush({ amount: 0.6 }), { invert: true });
    expect(inverted.grain.amount).toBe(0.6);
    expect(inverted.grain.texture).toMatchObject({ mode: "multiply", depth: 0.6, invert: true });
    expect(studioBrushGrainTextureView(inverted.grain).invert).toBe(true);
    expect(edit(inverted, { invert: false }).grain).not.toHaveProperty("texture");
  });

  it("부드러운 질감·지우개 반전을 켠 결과는 예전 화면과 같다(진하기 > 0)", () => {
    const brushes = [
      brush({ amount: 0.3 }),
      brush({ amount: 1 }),
      brush({ amount: 0.75, texture: { mode: "height", depth: 0.75, brightness: 0.2, depthJitter: 0.4 } }),
    ];
    for (const settings of brushes) {
      for (const flag of TOGGLE_FLAGS) {
        const next = toggle(settings, flag, true);
        expect(next.grain.texture?.[flag]).toBe(true);
        expect(serialize(next)).toBe(serialize(legacyToggle(settings, flag, true)));
      }
    }
    // 끄는 쪽도 섹션이 남는 동안은 같다.
    const both = toggle(toggle(brushes[0], "soft", true), "invertForEraser", true);
    expect(both.grain.texture).toMatchObject({ soft: true, invertForEraser: true });
    for (const flag of TOGGLE_FLAGS) {
      const next = toggle(both, flag, false);
      expect(next.grain.texture).toBeDefined();
      expect(next.grain.texture).not.toHaveProperty(flag);
      expect(serialize(next)).toBe(serialize(legacyToggle(both, flag, false)));
    }
  });

  it("진하기 0 에서 켜면 예전과 같은 섹션을 만들되 amount 도 같은 값으로 쓴다", () => {
    for (const flag of TOGGLE_FLAGS) {
      const settings = brush({ amount: 0 });
      const legacy = legacyToggle(settings, flag, true);
      const next = toggle(settings, flag, true);
      // 예전 화면은 amount 를 0 으로 뒀다. 화면은 "꺼짐"인데 팁에 따라 질감이 묻기도 했다(맨 아래 렌더러 시험).
      expect(legacy.grain.amount).toBe(0);
      expect(next.grain.texture).toEqual(legacy.grain.texture);
      expect(next.grain.texture?.depth).toBe(0.5);
      expect(next.grain.amount).toBe(0.5);
    }
  });

  it("끈 뒤 남는 것이 없으면 섹션이 사라진다", () => {
    for (const flag of TOGGLE_FLAGS) {
      const on = toggle(brush({ amount: 0.6 }), flag, true);
      expect(studioBrushGrainTextureView(on.grain)[flag]).toBe(true);
      const off = toggle(on, flag, false);
      expect(off.grain).not.toHaveProperty("texture");
      expect(off.grain.amount).toBe(0.6);
    }
  });
});

describe("항등 정리", () => {
  it("기본 곱하기로 돌아오면 섹션을 지워 예전 그레인 브러시와 같은 직렬화가 된다", () => {
    const steps: readonly (readonly [StudioBrushGrainTextureEdit, StudioBrushGrainTextureEdit])[] = [
      [{ mode: "hard-mix" }, { mode: "multiply" }],
      [{ depthJitter: 0.4 }, { depthJitter: 0 }],
      [{ minimumDepth: 0.3 }, { minimumDepth: 0 }],
      [{ invert: true }, { invert: false }],
      [{ soft: true }, { soft: false }],
      [{ invertForEraser: true }, { invertForEraser: false }],
    ];
    let settings = brush({ amount: 0.6 });
    for (const [apply] of steps) settings = edit(settings, apply);
    settings = edit(settings, { strength: 0.25 });
    expect(settings.grain.texture).toEqual({
      depthControl: null,
      mode: "hard-mix",
      depth: 0.25,
      depthJitter: 0.4,
      minimumDepth: 0.3,
      brightness: 0,
      contrast: 0,
      invert: true,
      soft: true,
      invertForEraser: true,
    });
    // 하나씩 되돌리는 동안에는 섹션이 남고, 마지막 하나를 되돌릴 때 사라진다.
    steps.forEach(([, revert], index) => {
      expect(settings.grain.texture).toBeDefined();
      settings = edit(settings, revert);
      expect(settings.grain.texture !== undefined).toBe(index < steps.length - 1);
    });
    expect(settings.grain.amount).toBe(0.25);
    expect(serializeStudioBrushGrainSettingsCanonical(settings.grain))
      .toBe(serializeStudioBrushGrainSettingsCanonical(brush({ amount: 0.25 }).grain));
    expect(serialize(settings)).toBe(serialize(brush({ amount: 0.25 })));
  });

  it("지울 때 amount 는 섹션의 깊이가 된다", () => {
    // 어긋난 예전 저장본(amount 0.3, 깊이 0.5)에서 마지막 플래그를 끈다.
    const settings = brush({ amount: 0.3, texture: { mode: "multiply", depth: 0.5, soft: true } });
    expect(studioBrushGrainTextureEditPatch(settings.grain, { soft: false })).toEqual({ amount: 0.5, texture: null });
  });

  it("이 화면이 다루지 않는 값이 남은 섹션은 지우지 않는다", () => {
    const cases = [
      { extra: { brightness: 0.2 }, kept: { brightness: 0.2, contrast: 0, depthControl: null } },
      { extra: { contrast: -0.3 }, kept: { brightness: 0, contrast: -0.3, depthControl: null } },
      {
        extra: { depthControl: { source: "pressure", strength: 0.5 } },
        kept: { brightness: 0, contrast: 0, depthControl: { source: "pressure", strength: 0.5, curve: 1, invert: false } },
      },
    ];
    // 하나하나가 다른 값이 기본이면 섹션을 지웠을 편집이다.
    const edits: readonly StudioBrushGrainTextureEdit[] = [
      {}, { strength: 0.4 }, { mode: "multiply" }, { depthJitter: 0 }, { minimumDepth: 0 },
      { invert: false }, { soft: false }, { invertForEraser: false },
    ];
    for (const { extra, kept } of cases) {
      const settings = brush({ amount: 0.6, texture: { mode: "multiply", depth: 0.6, ...extra } });
      expect(settings.grain.texture).toMatchObject(kept);
      for (const change of edits) {
        const patch = studioBrushGrainTextureEditPatch(settings.grain, change);
        expect(patch.texture).not.toBeNull();
        expect(patch.texture).toMatchObject({ mode: "multiply", ...kept });
        expect(patch.amount).toBe(patch.texture?.depth);
      }
    }
  });

  it("흔들림이 0 이어도 최소 깊이가 남아 있으면 지우지 않는다", () => {
    const settings = edit(edit(brush({ amount: 0.6 }), { depthJitter: 0.5 }), { minimumDepth: 0.3 });
    const calm = edit(settings, { depthJitter: 0 });
    expect(calm.grain.texture).toMatchObject({ mode: "multiply", depthJitter: 0, minimumDepth: 0.3 });
  });

  it("어떤 편집에서도 밝기·대비·깊이 컨트롤이 그대로다", () => {
    const settings = brush({
      amount: 0.6,
      texture: {
        mode: "overlay",
        depth: 0.6,
        brightness: 0.25,
        contrast: -0.4,
        depthControl: { source: "tilt", strength: 0.7, curve: 2, invert: true },
      },
    });
    const edits: readonly StudioBrushGrainTextureEdit[] = [
      { strength: 0.3 }, { mode: "height" }, { mode: "multiply" }, { depthJitter: 0.5 }, { minimumDepth: 0.2 },
      { invert: true }, { soft: true }, { invertForEraser: true },
    ];
    for (const change of edits) {
      expect(edit(settings, change).grain.texture).toMatchObject({
        brightness: 0.25,
        contrast: -0.4,
        depthControl: { source: "tilt", strength: 0.7, curve: 2, invert: true },
      });
    }
  });
});

describe("바뀌는 것이 없는 편집", () => {
  it("예전 그레인 브러시의 직렬화를 바꾸지 않는다", () => {
    const legacyBrushes = [
      PRESET,
      brush({ amount: 0 }),
      brush({ amount: 0.37 }),
      brush({ amount: 1, space: "stroke-fixed", movement: 0.4 }),
    ];
    for (const settings of legacyBrushes) {
      expect(settings.grain).not.toHaveProperty("texture");
      const noOps: readonly StudioBrushGrainTextureEdit[] = [
        {},
        { strength: studioBrushGrainTextureStrength(settings.grain) },
        { mode: "multiply" },
        { depthJitter: 0 },
        { minimumDepth: 0 },
        { invert: false },
        { soft: false },
        { invertForEraser: false },
      ];
      for (const change of noOps) {
        const next = edit(settings, change);
        expect(next.grain).not.toHaveProperty("texture");
        expect(serializeStudioBrushGrainSettingsCanonical(next.grain))
          .toBe(serializeStudioBrushGrainSettingsCanonical(settings.grain));
        expect(serialize(next)).toBe(serialize(settings));
      }
    }
  });
});

describe("도우미가 만든 설정이 샘플러 값을 바꾼다", () => {
  it("높이·선형 높이·빼기·하드 믹스는 같은 진하기의 곱하기와 다른 값을 낸다", () => {
    for (const amount of [0.12, 0.6]) {
      const settings = brush({ amount });
      const multiply = grid(settings.grain);
      for (const mode of ["height", "linear-height", "subtract", "hard-mix"] as const) {
        const mixed = edit(settings, { mode });
        expect(mixed.grain.texture).toMatchObject({ mode, depth: amount });
        const values = grid(mixed.grain);
        expect(values.filter((value, index) => Math.abs(value - multiply[index]) > 1e-9).length).toBeGreaterThan(8);
      }
    }
  });

  it("높이 방식은 진하기가 낮을수록 움푹한 곳에만 색을 남긴다(안내 문구의 근거)", () => {
    const pattern = patternGrid();
    const hollow = pattern.indexOf(0);
    const peak = pattern.indexOf(1);
    expect(hollow).toBeGreaterThanOrEqual(0);
    expect(peak).toBeGreaterThanOrEqual(0);
    const low = grid(edit(brush({ amount: 0.05 }), { mode: "height" }).grain);
    expect(low[hollow]).toBeGreaterThan(0.5);
    expect(low[peak]).toBe(0);
    // 진하기를 올리면 높은 곳까지 닿아 질감이 드러나지 않는다.
    const high = grid(edit(brush({ amount: 0.6 }), { mode: "height" }).grain);
    expect(new Set(high)).toEqual(new Set([1]));
  });

  it("깊이 흔들림은 도장 번호마다 깊이를 바꾸고 최소 깊이는 바닥을 올린다", () => {
    const hollow = patternGrid().indexOf(0);
    expect(hollow).toBeGreaterThanOrEqual(0);
    // 패턴 값 0 인 표본에서 곱하기의 배수는 1 − 실효 깊이다.
    const depthAt = (settings: NormalizedStudioBrushDynamicsSettings, dabIndex: number) =>
      1 - grid(settings.grain, dabIndex)[hollow];
    const dabs = Array.from({ length: 16 }, (_, index) => index);

    const steady = brush({ amount: 0.8 });
    expect(new Set(dabs.map((dab) => depthAt(steady, dab)))).toEqual(new Set([0.8]));

    const jittered = edit(brush({ amount: 0.8 }), { depthJitter: 1 });
    const jitteredDepths = dabs.map((dab) => depthAt(jittered, dab));
    expect(new Set(jitteredDepths.map((depth) => depth.toFixed(6))).size).toBeGreaterThan(8);
    for (const depth of jitteredDepths) {
      expect(depth).toBeGreaterThanOrEqual(0);
      expect(depth).toBeLessThanOrEqual(0.8 + 1e-12);
    }

    const floored = edit(jittered, { minimumDepth: 0.75 });
    const floor = 0.8 * 0.75;
    const flooredDepths = dabs.map((dab) => depthAt(floored, dab));
    expect(Math.min(...jitteredDepths)).toBeLessThan(floor - 0.05);
    flooredDepths.forEach((depth, index) => {
      expect(depth).toBeCloseTo(Math.max(jitteredDepths[index], floor), 12);
    });
  });

  it("흔들림이 0 이면 최소 깊이는 그림을 바꾸지 않는다(조절을 잠그는 근거)", () => {
    for (const mode of ["multiply", "subtract", "height"] as const) {
      const base = edit(brush({ amount: 0.12 }), { mode });
      const floored = edit(base, { minimumDepth: 0.9 });
      expect(floored.grain.texture).toMatchObject({ mode, depth: 0.12, depthJitter: 0, minimumDepth: 0.9 });
      for (const dab of [0, 1, 5]) expect(grid(floored.grain, dab)).toEqual(grid(base.grain, dab));
    }
  });

  it("도장 번호가 같아도 획 씨앗이 다르면 깊이가 달라진다(안내 문구의 근거)", () => {
    const jittered = edit(brush({ amount: 0.8 }), { depthJitter: 1 });
    const depths = [1, 2, 3, 4, 5, 6, 7, 8].map((strokeSeed) => {
      const hollow = patternGrid(strokeSeed).indexOf(0);
      expect(hollow).toBeGreaterThanOrEqual(0);
      return (1 - grid(jittered.grain, 0, strokeSeed)[hollow]).toFixed(6);
    });
    expect(new Set(depths).size).toBeGreaterThan(4);
  });

  it("섹션이 있으면 amount 만 바꿔서는 샘플이 그대로다 — 두 값을 함께 쓰는 이유", () => {
    const ticked = legacyToggle(brush({ amount: 0.6 }), "soft", true);
    const moved = legacyStrength(ticked, 0.2);
    expect(moved.grain.amount).toBe(0.2);
    expect(moved.grain.texture?.depth).toBe(0.6);
    expect(grid(moved.grain)).toEqual(grid(ticked.grain));
  });

  it("섹션이 있어도 도우미로 진하기를 바꾸면 샘플이 바뀐다", () => {
    const ticked = edit(brush({ amount: 0.6 }), { soft: true });
    const moved = edit(ticked, { strength: 0.2 });
    expect(moved.grain.amount).toBe(0.2);
    expect(moved.grain.texture).toMatchObject({ depth: 0.2, soft: true });
    const before = grid(ticked.grain);
    const after = grid(moved.grain);
    // 부드러운 질감은 깊이의 제곱만큼 패턴을 섞으므로, 진하기를 낮추면 모든 표본이 1 쪽으로 간다.
    after.forEach((value, index) => expect(value).toBeGreaterThanOrEqual(before[index]));
    expect(after.filter((value, index) => value > before[index] + 0.05).length).toBeGreaterThan(8);
  });

  it("종이 질감(R8) 경로도 같다", () => {
    const bytes = new Uint8Array(16 * 16);
    for (let index = 0; index < bytes.length; index += 1) bytes[index] = (index * 37 + (index >> 4) * 11) % 256;
    const source = {
      kind: "r8-texture-v1",
      asset: {
        assetId: "grain-texture-edit-paper",
        encodedSha256: `sha256:${"e".repeat(64)}`,
        decodedSha256: `sha256:${sha256HexPortable(bytes)}`,
        byteLength: Math.max(1, Math.ceil(bytes.byteLength / 2)),
        mediaType: "image/png",
        width: 16,
        height: 16,
        channel: "luminance",
        encoding: "r8-unorm",
      },
    };
    const registry = new StudioBrushR8GrainRegistry({ maxEntries: 2, maxBytes: 4096 });
    expect(registry.hydrate(source, bytes).status).toBe("ready");
    const sampler = registry.resolve(source);
    if (!sampler) throw new Error("종이 질감 샘플러를 찾지 못했습니다.");
    const tip: StudioBrushTipAlphaMap = {
      size: 8,
      alphas: Float32Array.from({ length: 64 }, (_, index) => 0.15 + 0.85 * ((index * 13) % 64) / 63),
      shape: "hard",
      softness: 0,
      custom: true,
      revision: "grain-texture-edit-tip",
    };
    const compose = (grain: NormalizedStudioBrushGrainSettings): number[] => {
      const composed = composeStudioBrushR8TipPaperAlphaMap({
        tip, sampler, grain, centerX: 10, centerY: 20, radiusX: 6, radiusY: 6, angleRadians: 0,
        strokeOriginX: 10, strokeOriginY: 20, strokeSeed: 71,
      });
      if (!composed) throw new Error("종이 질감 합성이 거부됐습니다.");
      return [...composed.alphas];
    };
    const settings = brush({ amount: 0.6, scale: 4, contrast: 0, seed: 1, source: sampler.source });
    expect(settings.grain.source).toBeDefined();

    const legacyTicked = legacyToggle(settings, "soft", true);
    expect(compose(legacyStrength(legacyTicked, 0.2).grain)).toEqual(compose(legacyTicked.grain));

    const ticked = edit(settings, { soft: true });
    expect(compose(ticked.grain)).toEqual(compose(legacyTicked.grain));
    const moved = edit(ticked, { strength: 0.2 });
    const before = compose(ticked.grain);
    const after = compose(moved.grain);
    expect(after.filter((value, index) => Math.abs(value - before[index]) > 1e-3).length).toBeGreaterThan(8);

    // 방식도 이 경로에 닿는다: 팁 알파가 커버리지로 들어가 모든 방식이 곱하기와 달라진다.
    const multiply = compose(settings.grain);
    for (const mode of STUDIO_BRUSH_TEXTURE_COMBINE_MODES_V1) {
      if (mode === "multiply") continue;
      const values = compose(edit(settings, { mode }).grain);
      expect(values.filter((value, index) => Math.abs(value - multiply[index]) > 1e-6).length).toBeGreaterThan(8);
    }
  });
});

describe("실제 렌더러의 획 계획에서", () => {
  it("높이 계열의 깊이 0 은 획을 통째로 지운다 — 도우미는 그 상태를 만들지 않는다", () => {
    for (const mode of HEIGHT_MODES) {
      // 발자국 경로는 amount 가 0 이어도 섹션을 적용해서, "꺼진" 브러시인데 아무것도 그려지지 않는다.
      for (const tip of FOOTPRINT_TIPS) {
        expect(ink(brush({ amount: 0 }, tip)).marks).toBeGreaterThan(0);
        expect(ink(brush({ amount: 0, texture: { mode, depth: 0 } }, tip)).marks).toBe(0);
      }
      // amount 가 0 보다 크면 표본 경로도 마찬가지다.
      expect(ink(brush({ amount: 0.5, texture: { mode, depth: 0 } }, HARD_TIP)).marks).toBe(0);

      for (const tip of ALL_TIPS) {
        const lowered = edit(edit(brush({ amount: 0.6 }, tip), { mode }), { strength: 0 });
        const chosenWhileOff = edit(brush({ amount: 0 }, tip), { mode });
        const healed = edit(brush({ amount: 0.5, texture: { mode, depth: 0 } }, tip), { soft: false });
        for (const produced of [lowered, chosenWhileOff, healed]) {
          expect(produced.grain.texture?.mode).toBe(mode);
          expect(ink(produced).marks).toBeGreaterThan(0);
          expect(ink(produced).alpha).toBeGreaterThan(0);
        }
      }
    }
  });

  it("높이 계열이 아닌 섹션은 진하기 0 에서 섹션 없는 꺼진 브러시와 똑같이 그려진다", () => {
    for (const tip of ALL_TIPS) {
      const off = ink(brush({ amount: 0 }, tip));
      for (const mode of FLAT_MODES) {
        const lowered = edit(edit(edit(brush({ amount: 0.6 }, tip), { mode }), { invert: true }), { strength: 0 });
        expect(lowered.grain.texture).toMatchObject({ mode, depth: 0, invert: true });
        expect(ink(lowered)).toEqual(off);
      }
    }
  });

  it("꺼진 브러시에서 체크박스를 켜면 어느 팁에서나 질감이 묻는다(예전 화면은 팁마다 갈렸다)", () => {
    for (const flag of TOGGLE_FLAGS) {
      // 지우개 반전은 그리는 획의 패턴을 바꾸지 않지만, 섹션이 생기며 곱하기 질감이 기본 진하기로 켜진다.
      const softOff = ink(brush({ amount: 0 }, SOFT_TIP));
      const hardOff = ink(brush({ amount: 0 }, HARD_TIP));

      const legacySoft = legacyToggle(brush({ amount: 0 }, SOFT_TIP), flag, true);
      const legacyHard = legacyToggle(brush({ amount: 0 }, HARD_TIP), flag, true);
      expect(legacySoft.grain).toMatchObject({ amount: 0, texture: { depth: 0.5 } });
      expect(ink(legacySoft).alpha).toBeLessThan(softOff.alpha * 0.95);
      expect(ink(legacyHard)).toEqual(hardOff);

      const nextSoft = toggle(brush({ amount: 0 }, SOFT_TIP), flag, true);
      const nextHard = toggle(brush({ amount: 0 }, HARD_TIP), flag, true);
      expect(ink(nextSoft)).toEqual(ink(legacySoft));
      expect(ink(nextHard).alpha).toBeLessThan(hardOff.alpha * 0.95);
    }
  });

  it("섹션이 있는 브러시에서 진하기를 움직이면 획이 바뀐다(예전 화면은 그대로였다)", () => {
    for (const tip of ALL_TIPS) {
      const legacyTicked = legacyToggle(brush({ amount: 0.6 }, tip), "soft", true);
      expect(ink(legacyStrength(legacyTicked, 0.2))).toEqual(ink(legacyTicked));

      const ticked = edit(brush({ amount: 0.6 }, tip), { soft: true });
      expect(ink(ticked)).toEqual(ink(legacyTicked));
      const before = ink(ticked).alpha;
      const after = ink(edit(ticked, { strength: 0.2 })).alpha;
      // 부드러운 질감은 깊이의 제곱만큼 패턴을 섞으므로, 진하기를 낮추면 색이 더 많이 묻는다.
      expect(after).toBeGreaterThan(before * 1.02);
    }
  });
});
