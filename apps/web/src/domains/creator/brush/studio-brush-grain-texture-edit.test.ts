/**
 * 그레인 질감 섹션 편집 규칙 시험.
 *
 * 앞쪽은 규칙 자체(진하기 하나, 섹션 만들기, 항등 정리, 다루지 않는 값 보존)를 보고, 뒤쪽은 도우미가 만든
 * 설정을 실제 샘플러와 커버리지 렌더러의 획 계획에 넣어 그림 값이 달라지는지 본다. "예전 화면"은 호스트에서
 * 지운 예전 코드를 여기서 따로 다시 적은 것이라, 비교 기준이 새 도우미에 기대지 않는다.
 */
import { describe, expect, it } from "vitest";

import {
  planStudioDynamicBrushCoverageMarks,
  type StudioDynamicBrushCoverageMark,
} from "../studio-dynamic-brush-coverage-renderer";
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
  studioBrushGrainTextureIsOn,
  studioBrushGrainTextureMinimumStrength,
  studioBrushGrainTextureProceduralSourcePatch,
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
  hydrateStudioBrushR8GrainAsset,
  releaseStudioBrushR8GrainAsset,
  resolveStudioBrushR8GrainSampler,
} from "./studio-brush-r8-grain-runtime";
import {
  STUDIO_BRUSH_TEXTURE_COMBINE_MODES_V1,
  STUDIO_BRUSH_TEXTURE_LIMITS_V1,
} from "./studio-brush-texture-combine";
import { bakeStudioPaperMediaR8GrainTileV1 } from "./studio-paper-media-r8-grain-assets";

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

/**
 * 실제 커버리지 렌더러가 세운 획 계획의 마크. dynamicSeed 는 획 씨앗이다 — 렌더러는 도장 번호 없이 이 씨앗만
 * 넘기므로 깊이 흔들림이 획마다 한 번 뽑힌다.
 */
function plan(dynamics: NormalizedStudioBrushDynamicsSettings, dynamicSeed = 42): readonly StudioDynamicBrushCoverageMark[] {
  const dabs: StudioDynamicBrushDab[] = Array.from({ length: 8 }, (_, index) => ({
    index, progress: index / 8, sourceX: 10 + index * 9, sourceY: 20 + index * 5, x: 10 + index * 9, y: 20 + index * 5,
    size: 32, opacity: 0.8, flow: 0.9, spacing: 4, scatter: 0, angle: 0, roundness: 1,
  }));
  const result = planStudioDynamicBrushCoverageMarks({
    dabVariations: [dabs], dynamics, dynamicSeed, stroke: "#336699", stampGrid: 7, markBudget: 100_000,
  });
  if (!result.ok) throw new Error(`커버리지 계획이 거부됐습니다: ${result.reason}`);
  return result.marks;
}

/** 실제 커버리지 렌더러가 세운 획 계획: 마크 수와 알파 합(묻은 색의 양). */
function ink(dynamics: NormalizedStudioBrushDynamicsSettings): { marks: number; alpha: number } {
  const marks = plan(dynamics);
  return { marks: marks.length, alpha: marks.reduce((sum, mark) => sum + mark.alpha, 0) };
}

/**
 * 획 계획에 실제로 묻는 색의 양: 마크 알파 × 알파 맵 평균의 합. 종이 질감(R8) 경로는 색이 묻지 않는 마크를
 * 지우지 않고 알파 맵을 0 으로 채우므로, 빈 획을 마크 수가 아니라 이 값으로 가린다.
 */
function depositedInk(marks: readonly StudioDynamicBrushCoverageMark[]): number {
  return marks.reduce((sum, mark) => {
    const alphas = mark.texture?.alphaMap.alphas;
    if (!alphas) return sum + mark.alpha;
    let total = 0;
    for (const value of alphas) total += value;
    return sum + mark.alpha * (total / alphas.length);
  }, 0);
}

/**
 * 두 획 계획이 같은 그림인가: 마크마다 자리·크기·각도가 같고 알파와 알파 맵 값의 차이가 1e-9 이하다. 끝자리
 * 오차를 허용하는 까닭은 어둡게·선형 번이 곱하기와 같은 값을 다른 연산 순서로 내기 때문이다(곱하기는
 * 1 − d·(1 − t), 어둡게는 1 − d + d·t, 선형 번은 1 + t − 1 을 거친다).
 */
function samePlan(left: readonly StudioDynamicBrushCoverageMark[], right: readonly StudioDynamicBrushCoverageMark[]): boolean {
  const close = (a: number, b: number) => Math.abs(a - b) <= 1e-9;
  return left.length === right.length && left.every((mark, index) => {
    const other = right[index];
    const leftMap = mark.texture?.alphaMap.alphas;
    const rightMap = other.texture?.alphaMap.alphas;
    const sameMap = leftMap === undefined || rightMap === undefined
      ? leftMap === rightMap
      : leftMap.length === rightMap.length && leftMap.every((value, pixel) => close(value, rightMap[pixel]));
    return sameMap && mark.x === other.x && mark.y === other.y && mark.radiusX === other.radiusX
      && mark.radiusY === other.radiusY && mark.angleRadians === other.angleRadians && close(mark.alpha, other.alpha);
  });
}

/** 획이 이름으로 들고 다니는 내장 질감. */
const BUILTIN_TILE = { kind: "builtin", id: "pattern:noise" } as const;

/** 공유 레지스트리에 16×16 종이 질감(R8)을 올리고 그 소스를 돌려준다. 렌더러의 획 계획이 이 레지스트리를 쓴다. */
function hydratePaperSource(): NonNullable<StudioBrushGrainSettings["source"]> {
  const bytes = new Uint8Array(16 * 16);
  for (let index = 0; index < bytes.length; index += 1) bytes[index] = (index * 37 + (index >> 4) * 11) % 256;
  const raw = {
    kind: "r8-texture-v1",
    asset: {
      assetId: "grain-texture-edit-planner-paper",
      encodedSha256: `sha256:${"f".repeat(64)}`,
      decodedSha256: `sha256:${sha256HexPortable(bytes)}`,
      byteLength: Math.max(1, Math.ceil(bytes.byteLength / 2)),
      mediaType: "image/png",
      width: 16,
      height: 16,
      channel: "luminance",
      encoding: "r8-unorm",
    },
  };
  expect(hydrateStudioBrushR8GrainAsset(raw, bytes).status).toBe("ready");
  const sampler = resolveStudioBrushR8GrainSampler(raw);
  if (!sampler) throw new Error("종이 질감 샘플러를 찾지 못했습니다.");
  return sampler.source;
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

  it("요약 칩의 켜짐도 슬라이더와 같은 진하기를 읽는다", () => {
    const isOn = (grain: StudioBrushGrainSettings) => studioBrushGrainTextureIsOn(brush(grain).grain);
    expect(isOn({ amount: 0 })).toBe(false);
    expect(isOn({ amount: 0.3 })).toBe(true);
    // 예전 화면에서 amount 만 0 으로 내린 저장본: 슬라이더는 섹션 깊이 50% 를 보이므로 칩도 켜짐이다.
    expect(isOn({ amount: 0, texture: { mode: "multiply", depth: 0.5, soft: true } })).toBe(true);
    // amount 만 남고 깊이가 0 인 저장본: 슬라이더는 0% 이고 그림에도 질감이 없다.
    expect(isOn({ amount: 0.4, texture: { mode: "subtract", depth: 0 } })).toBe(false);
    // 높이 계열의 깊이 0 은 질감이 없는 것이 아니라 색이 묻지 않는 것이라 꺼짐으로 보이지 않는다.
    for (const mode of HEIGHT_MODES) expect(isOn({ amount: 0.4, texture: { mode, depth: 0 } })).toBe(true);
    // 부드러운 높이 계열의 깊이 0 은 질감 없이 그대로 칠해지므로 꺼짐이다 — 실제 획 계획이 그레인을 끈 것과 같다.
    const off = plan(brush({ amount: 0 }));
    for (const mode of HEIGHT_MODES) {
      const softZero: StudioBrushGrainSettings = { amount: 0.4, texture: { mode, depth: 0, soft: true } };
      expect(isOn(softZero)).toBe(false);
      expect(samePlan(plan(brush(softZero)), off)).toBe(true);
    }
  });

  it.each(["파일", "타일"])("질감 그림(%s) 브러시는 amount 가 0 이면 섹션에 깊이가 남아 있어도 꺼짐·진하기 0 이고, 진하기가 아닌 편집으로 켜지지 않는다", (kind) => {
    const source = hydratePaperSource();
    const image = kind === "파일" ? { source } : { tile: BUILTIN_TILE };
    try {
      const staleSections = [
        { mode: "multiply", depth: 0.6, soft: true },
        { mode: "subtract", depth: 0.5 },
        // 높이 계열은 깊이 0 이 "색이 묻지 않음"이지만, amount 0 이 종이 질감 경로를 끄므로 꺼진 채로 둬도 빈 획이 아니다.
        { mode: "height", depth: 0.06 },
        { mode: "linear-height", depth: 0.4, depthJitter: 0.5 },
        { mode: "height", depth: 0.3, soft: true },
      ] as const;
      for (const tip of ALL_TIPS) {
        const off = plan(brush({ amount: 0, ...image }, tip));
        // 대조군: 같은 섹션이라도 amount 가 있으면 그려지고 켜짐이다.
        const live = brush({ amount: 0.5, ...image, texture: { mode: "multiply", depth: 0.5, soft: true } }, tip);
        expect(studioBrushGrainTextureIsOn(live.grain)).toBe(true);
        expect(samePlan(plan(live), off)).toBe(false);
        for (const texture of staleSections) {
          // 예전 화면에서 종이 질감을 고르고 섹션을 만든 뒤 amount 만 0 으로 내린 저장본: 렌더러는 그레인을 쓰지 않는다.
          const stale = brush({ amount: 0, ...image, texture }, tip);
          expect(samePlan(plan(stale), off)).toBe(true);
          expect(studioBrushGrainTextureIsOn(stale.grain)).toBe(false);
          expect(studioBrushGrainTextureStrength(stale.grain)).toBe(0);
          expect(studioBrushGrainTextureMinimumStrength(stale.grain)).toBe(LIMITS.depth.min);
          // 진하기가 아닌 편집은 섹션에 숨어 있던 깊이로 그레인을 켜지 않는다.
          const inverted = edit(stale, { invert: true });
          expect(inverted.grain).toMatchObject({ amount: 0, texture: { mode: texture.mode, depth: 0, invert: true } });
          expect(studioBrushGrainTextureIsOn(inverted.grain)).toBe(false);
          expect(samePlan(plan(inverted), off)).toBe(true);
          // 다른 체크박스·흔들림·최소 깊이와 같은 방식 다시 고르기도 마찬가지다 — 높이 계열도 기본 진하기로 켜지지 않는다.
          const keepOff: readonly StudioBrushGrainTextureEdit[] = [
            { soft: true }, { soft: false }, { invertForEraser: true }, { depthJitter: 0.4 }, { minimumDepth: 0.3 },
            { mode: texture.mode },
          ];
          for (const change of keepOff) {
            const changed = edit(stale, change);
            expect(changed.grain.amount).toBe(0);
            expect(changed.grain.texture?.depth ?? 0).toBe(0);
            expect(changed.grain.texture?.mode ?? "multiply").toBe(changed.grain.texture ? texture.mode : "multiply");
            expect(studioBrushGrainTextureIsOn(changed.grain)).toBe(false);
            expect(studioBrushGrainTextureStrength(changed.grain)).toBe(0);
            expect(samePlan(plan(changed), off)).toBe(true);
          }
          // 진하기를 고치면 그 진하기로 켠다.
          const raised = edit(stale, { strength: 0.3 });
          expect(raised.grain).toMatchObject({ amount: 0.3, texture: { mode: texture.mode, depth: 0.3 } });
          expect(studioBrushGrainTextureIsOn(raised.grain)).toBe(true);
          expect(samePlan(plan(raised), off)).toBe(false);
          // 종이 질감을 다시 고르면 보이던 진하기(0)가 살아 있지 않으므로 기본 진하기로 켠다.
          expect(studioBrushGrainTextureEnablePatch(stale.grain)).toMatchObject({
            amount: STUDIO_BRUSH_GRAIN_TEXTURE_FALLBACK_STRENGTH,
            texture: { mode: texture.mode, depth: STUDIO_BRUSH_GRAIN_TEXTURE_FALLBACK_STRENGTH },
          });
        }
      }
      const stale = brush({ amount: 0, ...image, texture: { mode: "multiply", depth: 0.6, soft: true } });
      // 끈 뒤 남는 것이 없으면 섹션을 지우고 꺼진 채로 둔다.
      expect(studioBrushGrainTextureEditPatch(stale.grain, { soft: false })).toEqual({ amount: 0, texture: null });
      // 높이 계열을 고르면 다른 꺼진 브러시처럼 기본 진하기로 켠다.
      expect(edit(stale, { mode: "height" }).grain).toMatchObject({
        amount: STUDIO_BRUSH_GRAIN_TEXTURE_FALLBACK_STRENGTH,
        texture: { mode: "height", depth: STUDIO_BRUSH_GRAIN_TEXTURE_FALLBACK_STRENGTH },
      });
    } finally {
      releaseStudioBrushR8GrainAsset(source);
    }
  });

  it.each(["파일", "타일"])("꺼진 질감 그림(%s) 브러시에서 절차적 노이즈를 고르면 꺼진 채로 옮긴다 — 섹션에 숨어 있던 깊이로 켜지지 않는다", (kind) => {
    const source = hydratePaperSource();
    const image = kind === "파일" ? { source } : { tile: BUILTIN_TILE };
    try {
      const cases: readonly { readonly texture: NonNullable<StudioBrushGrainSettings["texture"]>; readonly kept: object | null }[] = [
        { texture: { mode: "multiply", depth: 0.5, soft: true }, kept: { mode: "multiply", depth: 0, soft: true } },
        { texture: { mode: "subtract", depth: 0.5 }, kept: { mode: "subtract", depth: 0 } },
        // 가져온 레벨처럼 이 화면이 다루지 않는 값은 그대로 따라간다.
        { texture: { mode: "hard-mix", depth: 0.5, brightness: -0.4 }, kept: { mode: "hard-mix", depth: 0, brightness: -0.4 } },
        // 부드러운 높이 계열은 깊이 0 에서 질감 없이 그대로 칠해져 남겨도 된다.
        { texture: { mode: "height", depth: 0.3, soft: true }, kept: { mode: "height", depth: 0, soft: true } },
        // 부드럽지 않은 높이 계열은 절차적 노이즈에서 깊이 0 이면 빈 획이라 섹션을 지운다.
        { texture: { mode: "height", depth: 0.06 }, kept: null },
        { texture: { mode: "linear-height", depth: 0.4, depthJitter: 0.5 }, kept: null },
        // 끈 뒤 남는 것이 기본 곱하기면 지운다.
        { texture: { mode: "multiply", depth: 0.5 }, kept: null },
      ];
      for (const tip of ALL_TIPS) {
        const proceduralOff = plan(brush({ amount: 0 }, tip));
        for (const { texture, kept } of cases) {
          const stale = brush({ amount: 0, ...image, texture }, tip);
          expect(studioBrushGrainTextureIsOn(stale.grain)).toBe(false);
          // 대조군: 소스만 바꾸던 예전 단추는 숨은 깊이를 드러냈다(부드럽지 않은 높이 계열은 깊이가 진하기로 보였다).
          const sourceOnly = updateStudioBrushDynamicsGrain(stale, { source: null, tile: null });
          expect(studioBrushGrainTextureStrength(sourceOnly.grain)).toBe(texture.depth);
          const patch = studioBrushGrainTextureProceduralSourcePatch(stale.grain);
          expect(patch).not.toBeNull();
          const switched = updateStudioBrushDynamicsGrain(stale, { source: null, tile: null, ...patch });
          expect(switched.grain.source).toBeUndefined();
          expect(switched.grain.tile).toBeUndefined();
          expect(switched.grain.amount).toBe(0);
          expect(studioBrushGrainTextureIsOn(switched.grain)).toBe(false);
          expect(studioBrushGrainTextureStrength(switched.grain)).toBe(0);
          expect(samePlan(plan(switched), proceduralOff)).toBe(true);
          if (kept) expect(switched.grain.texture).toMatchObject(kept);
          else expect(switched.grain).not.toHaveProperty("texture");
        }
      }
      // 꺼진 종이 질감 브러시가 아니면 소스만 바꾼다: 켜진 종이 질감 브러시와 절차적 노이즈 브러시.
      const nonStale: readonly StudioBrushGrainSettings[] = [
        { amount: 0.4, ...image, texture: { mode: "height", depth: 0.4 } },
        { amount: 0.4, ...image },
        { amount: 0, texture: { mode: "multiply", depth: 0.5, soft: true } },
        { amount: 0 },
      ];
      for (const grain of nonStale) expect(studioBrushGrainTextureProceduralSourcePatch(brush(grain).grain)).toBeNull();
    } finally {
      releaseStudioBrushR8GrainAsset(source);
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

  it("높이 계열은 1% 밑의 깊이도 0 과 같이 다룬다 — 엔진이 깊이를 1/255 단위로 반올림해서다", () => {
    const lowest = STUDIO_BRUSH_GRAIN_TEXTURE_HEIGHT_MINIMUM_STRENGTH;
    const fallback = STUDIO_BRUSH_GRAIN_TEXTURE_FALLBACK_STRENGTH;
    // 1/510 밑은 깊이 0 으로 반올림되고, 그 위의 값도 높이 계열 슬라이더로는 만들 수 없다.
    const subFloor = [0.0005, 0.001, 0.0015, 0.0019, 0.005, 0.0099];
    const otherEdits: readonly StudioBrushGrainTextureEdit[] = [
      {}, { invert: true }, { soft: true }, { depthJitter: 0.3 }, { invertForEraser: true }, { strength: Number.NaN },
    ];
    for (const mode of HEIGHT_MODES) {
      const on = edit(brush({ amount: 0.6 }), { mode });
      const healed = { amount: fallback, texture: { mode, depth: fallback } };
      for (const strength of subFloor) {
        // 진하기를 직접 내린 편집은 가장 낮은 칸에서 멈춘다.
        expect(edit(on, { strength }).grain).toMatchObject({ amount: lowest, texture: { mode, depth: lowest } });
        // 진하기가 그만큼 낮은 브러시에서 높이 계열을 고르면 기본 진하기로 켠다(섹션이 있든 없든).
        expect(edit(brush({ amount: strength }), { mode }).grain).toMatchObject(healed);
        expect(edit(brush({ amount: strength, texture: { mode: "subtract", depth: strength } }), { mode }).grain).toMatchObject(healed);
        // 그렇게 저장된 높이 계열 브러시는 다음 편집에서 고쳐진다.
        const stored = brush({ amount: strength, texture: { mode, depth: strength } });
        for (const change of otherEdits) expect(edit(stored, change).grain).toMatchObject(healed);
      }
      // 하한 그 자체와 그 위는 그대로 쓴다.
      for (const strength of [lowest, 0.011]) {
        expect(edit(on, { strength }).grain).toMatchObject({ amount: strength, texture: { mode, depth: strength } });
        expect(edit(brush({ amount: strength }), { mode }).grain).toMatchObject({ amount: strength, texture: { mode, depth: strength } });
      }
    }
    // 높이 계열이 아닌 방식에서는 1% 밑도 살아 있는 진하기다.
    for (const mode of FLAT_MODES) {
      if (mode === "multiply") continue;
      expect(edit(brush({ amount: 0.005 }), { mode }).grain).toMatchObject({ amount: 0.005, texture: { mode, depth: 0.005 } });
    }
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

  it("1% 밑으로 저장된 높이 계열은 amount 가 있어도 꺼진 것으로 보고 기본 진하기로 켠다", () => {
    const fallback = STUDIO_BRUSH_GRAIN_TEXTURE_FALLBACK_STRENGTH;
    const enable = (grain: StudioBrushGrainSettings) => studioBrushGrainTextureEnablePatch(brush(grain).grain);
    for (const mode of HEIGHT_MODES) {
      for (const [amount, depth] of [[0.001, 0.001], [0.4, 0.005], [0, 0.0099]] as const) {
        expect(enable({ amount, texture: { mode, depth } })).toMatchObject({ amount: fallback, texture: { mode, depth: fallback } });
      }
      const lowest = STUDIO_BRUSH_GRAIN_TEXTURE_HEIGHT_MINIMUM_STRENGTH;
      expect(enable({ amount: lowest, texture: { mode, depth: lowest } })).toBeNull();
    }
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

  it("최소 깊이는 흔들림이 있거나 펜 입력이 도장마다 깊이를 바꾸는 섹션에서만 쓰인다", () => {
    expect(studioBrushGrainTextureView(brush({ amount: 0.6 }).grain).minimumDepthApplies).toBe(false);
    expect(studioBrushGrainTextureView(brush({ texture: { mode: "height", depth: 0.6 } }).grain).minimumDepthApplies).toBe(false);
    expect(studioBrushGrainTextureView(edit(brush({ amount: 0.6 }), { depthJitter: 0.01 }).grain).minimumDepthApplies).toBe(true);
    const controlled = (perDab: boolean) => brush({ texture: { mode: "multiply", depth: 0.6, depthControl: { source: "pressure", perDab } } });
    expect(studioBrushGrainTextureView(controlled(true).grain).minimumDepthApplies).toBe(true);
    // 표시가 없는 예전 컨트롤은 깊이를 바꾸지 않는다.
    expect(studioBrushGrainTextureView(controlled(false).grain).minimumDepthApplies).toBe(false);
  });

  it("높이 계열은 한 획의 깊이가 1% 밑으로 내려가지 않게 최소 깊이를 필요한 만큼만 칸 단위로 올린다", () => {
    const lowest = STUDIO_BRUSH_GRAIN_TEXTURE_HEIGHT_MINIMUM_STRENGTH;
    for (const mode of HEIGHT_MODES) {
      const base = edit(brush({ amount: 0.6 }), { mode });
      for (const strength of [0.01, 0.011, 0.02, 0.03, 0.05, 0.07, 0.1, 0.3, 0.6, 1]) {
        for (const depthJitter of [0.25, 0.5, 0.9, 0.99, 1]) {
          // 진하기를 먼저 낮춘 뒤 흔들림을 올린다. 반대 순서는 아래에서 따로 본다.
          const { amount, texture } = edit(edit(base, { strength }), { depthJitter }).grain;
          if (!texture) throw new Error("섹션이 사라졌습니다.");
          expect(amount).toBe(strength);
          expect(texture).toMatchObject({ mode, depth: strength, depthJitter });
          const { minimumDepth } = texture;
          // 렌더러가 한 획에 쓸 수 있는 가장 낮은 깊이: 깊이 × max(최소 깊이, 1 − 흔들림).
          expect(strength * Math.max(minimumDepth, 1 - depthJitter)).toBeGreaterThanOrEqual(lowest - 1e-9);
          if (strength * (1 - depthJitter) >= lowest) {
            expect(minimumDepth).toBe(0);
          } else {
            // 슬라이더 칸(1%)에 맞고, 한 칸 낮으면 하한을 지키지 못한다 — 필요한 만큼만 올렸다.
            expect(Math.round(minimumDepth * 100) / 100).toBe(minimumDepth);
            expect(strength * (minimumDepth - 0.01)).toBeLessThan(lowest - 1e-9);
          }
          expect(studioBrushGrainTextureView(edit(edit(base, { strength }), { depthJitter }).grain).minimumDepthFloor).toBe(minimumDepth);

          // 흔들림을 먼저 올린 뒤 진하기를 낮춰도 하한을 지킨다.
          const reversed = edit(edit(base, { depthJitter }), { strength }).grain.texture;
          if (!reversed) throw new Error("섹션이 사라졌습니다.");
          expect(strength * Math.max(reversed.minimumDepth, 1 - depthJitter)).toBeGreaterThanOrEqual(lowest - 1e-9);
        }
      }
    }
  });

  it("하한에 붙은 최소 깊이는 하한을 따라 내려오고, 하한 위에 고른 값은 그대로이며, 직접 낮추면 하한에서 멈춘다", () => {
    for (const mode of HEIGHT_MODES) {
      const low = edit(edit(edit(brush({ amount: 0.6 }), { mode }), { strength: 0.02 }), { depthJitter: 1 });
      expect(low.grain.texture).toMatchObject({ mode, depth: 0.02, depthJitter: 1, minimumDepth: 0.5 });
      expect(studioBrushGrainTextureView(low.grain).minimumDepthFloor).toBe(0.5);
      expect(edit(low, { minimumDepth: 0 }).grain.texture?.minimumDepth).toBe(0.5);
      const chosen = edit(low, { minimumDepth: 0.8 });
      expect(chosen.grain.texture?.minimumDepth).toBe(0.8);
      // 하한 위에 고른 값은 진하기를 올려도 그대로다.
      expect(edit(chosen, { strength: 0.6 }).grain.texture).toMatchObject({ depth: 0.6, minimumDepth: 0.8 });

      // 하한에 붙은 값은 진하기를 올리면 새 하한으로 내려온다 — 한 번 올라간 값이 흔들림을 지우지 않는다.
      const raised = edit(low, { strength: 0.6 });
      expect(raised.grain.texture).toMatchObject({ depth: 0.6, minimumDepth: 0.02 });
      expect(studioBrushGrainTextureView(raised.grain).minimumDepthFloor).toBe(0.02);
      expect(edit(raised, { minimumDepth: 0 }).grain.texture?.minimumDepth).toBe(0.02);
      // 흔들림이 0 이면 최소 깊이는 쓰이지 않으므로 하한도 없고, 하한에 붙어 있던 값도 0 으로 내려온다.
      const calm = edit(raised, { depthJitter: 0 });
      expect(studioBrushGrainTextureView(calm.grain).minimumDepthFloor).toBe(LIMITS.minimumDepth.min);
      expect(calm.grain.texture?.minimumDepth).toBe(0);

      // 하한이 사용자가 고른 값을 넘어서면 그때부터 하한에 붙는다. 가려진 값을 둘 곳이 섹션에 없어, 진하기를 다시
      // 올리면 그 값이 아니라 새 하한으로 내려온다.
      const user = edit(edit(edit(edit(brush({ amount: 0.6 }), { mode }), { depthJitter: 1 }), { minimumDepth: 0.3 }), { strength: 0.6 });
      expect(user.grain.texture).toMatchObject({ depth: 0.6, depthJitter: 1, minimumDepth: 0.3 });
      const covered = edit(user, { strength: 0.02 });
      expect(covered.grain.texture?.minimumDepth).toBe(0.5);
      expect(edit(covered, { strength: 0.6 }).grain.texture?.minimumDepth).toBe(0.02);

      // 하한 밑으로 저장된 값(예전 저장본)은 사용자의 값으로 보아, 하한이 내려가도 그대로 둔다.
      const stored = brush({ amount: 0.02, texture: { mode, depth: 0.02, depthJitter: 1, minimumDepth: 0.3 } });
      expect(edit(stored, { strength: 0.6 }).grain.texture?.minimumDepth).toBe(0.3);
    }
  });

  it("진하기를 한 칸씩 1% 까지 내렸다 올려도 최소 깊이가 제자리로 돌아와 흔들림이 그림을 바꾼다", () => {
    // 슬라이더를 끄는 것처럼 10% → 1% → 10% 를 한 칸(1%)씩 지난다.
    const percents = [9, 8, 7, 6, 5, 4, 3, 2, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
    const seeds = Array.from({ length: 16 }, (_, index) => index + 1);
    for (const mode of HEIGHT_MODES) {
      for (const tip of ALL_TIPS) {
        const start = edit(edit(edit(brush({ amount: 0.6 }, tip), { mode }), { strength: 0.1 }), { depthJitter: 1 });
        expect(start.grain.texture).toMatchObject({ mode, depth: 0.1, depthJitter: 1, minimumDepth: 0.1 });
        let dragged = start;
        for (const percent of percents) {
          dragged = edit(dragged, { strength: percent / 100 });
          // 지나는 칸마다 최소 깊이는 그 칸의 하한이다(1% 에서는 100%).
          expect(dragged.grain.texture?.minimumDepth).toBe(studioBrushGrainTextureView(dragged.grain).minimumDepthFloor);
        }
        expect(serialize(dragged)).toBe(serialize(start));
        // 흔들림이 살아 있다: 흔들림만 0 인 같은 브러시와 대부분의 획 씨앗에서 다른 획이 나온다.
        const calm = brush({ amount: 0.1, texture: { mode, depth: 0.1, minimumDepth: 0.1 } }, tip);
        const varied = seeds.filter((seed) => !samePlan(plan(dragged, seed), plan(calm, seed))).length;
        expect(varied).toBeGreaterThan(seeds.length / 2);
      }
    }
  });

  it("흔들림 50% 에서 진하기를 낮은 칸까지 훑었다 돌아오면 최소 깊이가 0 이고, 흔들림 0 과 곱하기로 예전 그레인 브러시가 된다", () => {
    const seeds = Array.from({ length: 16 }, (_, index) => index + 1);
    for (const tip of ALL_TIPS) {
      const start = edit(edit(edit(brush({ amount: 0.6 }, tip), { mode: "height" }), { strength: 0.1 }), { depthJitter: 0.5 });
      expect(start.grain.texture).toMatchObject({ mode: "height", depth: 0.1, depthJitter: 0.5, minimumDepth: 0 });
      let scrubbed = start;
      const trail: number[] = [];
      for (const strength of [0.08, 0.06, 0.04, 0.02, 0.015, 0.01, 0.015, 0.02, 0.04, 0.06, 0.08, 0.1]) {
        scrubbed = edit(scrubbed, { strength });
        trail.push(scrubbed.grain.texture?.minimumDepth ?? Number.NaN);
      }
      // 한 획의 깊이가 1% 밑으로 내려갈 수 있는 칸(1.5%·1%)에서만 올라갔다가 다시 내려온다.
      expect(trail).toEqual([0, 0, 0, 0, 0.67, 1, 0.67, 0, 0, 0, 0, 0]);
      expect(serialize(scrubbed)).toBe(serialize(start));
      const calm = edit(scrubbed, { depthJitter: 0 });
      expect(calm.grain.texture).toMatchObject({ mode: "height", depthJitter: 0, minimumDepth: 0 });
      expect(seeds.some((seed) => !samePlan(plan(scrubbed, seed), plan(calm, seed)))).toBe(true);
      expect(serialize(edit(calm, { mode: "multiply" }))).toBe(serialize(brush({ amount: 0.1 }, tip)));
    }
  });

  it("높이 계열을 지나쳐 방식을 골라도 그동안 올라간 최소 깊이가 남지 않는다", () => {
    for (const mode of ["subtract", "multiply", "hard-mix"] as const) {
      for (const tip of ALL_TIPS) {
        const start = edit(edit(edit(brush({ amount: 0.6 }, tip), { mode }), { strength: 0.01 }), { depthJitter: 1 });
        expect(start.grain.texture).toMatchObject({ mode, depth: 0.01, depthJitter: 1, minimumDepth: 0 });
        let browsed = start;
        // 방식 고르기를 화살표 키로 훑듯 높이 계열을 지나 돌아온다.
        for (const next of ["height", "linear-height", "height"] as const) {
          browsed = edit(browsed, { mode: next });
          expect(browsed.grain.texture).toMatchObject({ mode: next, depth: 0.01, minimumDepth: 1 });
        }
        browsed = edit(browsed, { mode });
        expect(serialize(browsed)).toBe(serialize(start));
        expect(samePlan(plan(browsed), plan(start))).toBe(true);
      }
    }
  });

  it("흔들림이 부드럽지 않은 높이 방식 획의 깊이를 1/12 밑으로 내릴 수 있을 때만 획을 비울 수 있다고 읽는다(최소 깊이 안내의 조건)", () => {
    const canEmpty = (grain: StudioBrushGrainSettings) => studioBrushGrainTextureView(brush(grain).grain).shallowDepthCanLeaveNoInk;
    // 하한이 엔진 하한 그대로인 설정에서도 그렇다 — 한 획의 깊이가 1.5% 까지 내려가면 매끄러운 질감에서는 획이 빌 수 있다.
    expect(canEmpty({ amount: 0.1, texture: { mode: "height", depth: 0.1, depthJitter: 0.85 } })).toBe(true);
    expect(canEmpty({ amount: 0.02, texture: { mode: "height", depth: 0.02, depthJitter: 1 } })).toBe(true);
    // 가장 얕은 획의 깊이가 1/12 이상이면 커버리지가 가득한 곳은 어떤 패턴 값에도 닿는다(50% × 최소 깊이 16% = 8%, 17% = 8.5%).
    expect(canEmpty({ texture: { mode: "height", depth: 0.5, depthJitter: 1, minimumDepth: 0.16 } })).toBe(true);
    expect(canEmpty({ texture: { mode: "height", depth: 0.5, depthJitter: 1, minimumDepth: 0.17 } })).toBe(false);
    expect(canEmpty({ texture: { mode: "height", depth: 0.6, depthJitter: 0.5 } })).toBe(false);
    // 흔들림이 깊이를 바꾸지 않으면(흔들림 0, 깊이 컨트롤만, 최소 깊이 100%) 그렇지 않다.
    expect(canEmpty({ amount: 0.02, texture: { mode: "height", depth: 0.02 } })).toBe(false);
    expect(canEmpty({ amount: 0.02, texture: { mode: "height", depth: 0.02, depthControl: { source: "pressure" } } })).toBe(false);
    expect(canEmpty({ amount: 0.02, texture: { mode: "height", depth: 0.02, depthJitter: 1, minimumDepth: 1 } })).toBe(false);
    // 부드러운 질감은 얕을수록 그대로 칠하고, 선형 높이는 닿는 높이가 낮아도 패턴만큼 옅게 칠할 뿐 비지 않는다.
    expect(canEmpty({ amount: 0.02, texture: { mode: "height", depth: 0.02, depthJitter: 1, soft: true } })).toBe(false);
    for (const mode of [...FLAT_MODES, "linear-height"] as const) {
      expect(canEmpty({ amount: 0.02, texture: { mode, depth: 0.02, depthJitter: 1 } })).toBe(false);
    }
  });

  it("높이 계열이 아닌 방식은 최소 깊이를 올리지 않는다", () => {
    for (const mode of FLAT_MODES) {
      const settings = edit(edit(edit(brush({ amount: 0.6 }), { mode }), { strength: 0.01 }), { depthJitter: 1 });
      expect(settings.grain.texture).toMatchObject({ mode, depth: 0.01, depthJitter: 1, minimumDepth: 0 });
      expect(studioBrushGrainTextureView(settings.grain).minimumDepthFloor).toBe(LIMITS.minimumDepth.min);
    }
  });

  it("부드러운 높이 계열은 깊이가 얕을수록 질감 없이 칠해져 획이 비지 않으므로 최소 깊이를 올리지 않는다", () => {
    for (const mode of HEIGHT_MODES) {
      const settings = edit(edit(edit(edit(brush({ amount: 0.6 }), { mode }), { soft: true }), { strength: 0.01 }), { depthJitter: 1 });
      expect(settings.grain.texture).toMatchObject({ mode, soft: true, depth: 0.01, depthJitter: 1, minimumDepth: 0 });
      expect(studioBrushGrainTextureView(settings.grain).minimumDepthFloor).toBe(LIMITS.minimumDepth.min);
      // 부드러운 질감을 끄면 하한이 다시 걸린다.
      expect(edit(settings, { soft: false }).grain.texture).toMatchObject({ mode, depth: 0.01, depthJitter: 1, minimumDepth: 1 });
    }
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
      penDepth: null,
      minimumDepthApplies: false,
      minimumDepthFloor: LIMITS.minimumDepth.min,
      shallowDepthCanLeaveNoInk: false,
      proceduralNote: null,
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

  it("높이 계열에서 1% 밑의 깊이는 획을 통째로 지운다 — 도우미는 그 깊이를 남기지 않는다", () => {
    for (const mode of HEIGHT_MODES) {
      for (const tip of ALL_TIPS) {
        // 엔진 사실: 1/510 밑의 깊이는 0 으로 반올림된다.
        expect(ink(brush({ amount: 0.0015, texture: { mode, depth: 0.0015 } }, tip)).marks).toBe(0);
        const picked = edit(brush({ amount: 0.0015 }, tip), { mode });
        const healed = edit(brush({ amount: 0.001, texture: { mode, depth: 0.001 } }, tip), { invert: true });
        const lowered = edit(edit(brush({ amount: 0.6 }, tip), { mode }), { strength: 0.001 });
        for (const produced of [picked, healed, lowered]) {
          expect(produced.grain.texture?.mode).toBe(mode);
          expect(produced.grain.texture?.depth).toBeGreaterThanOrEqual(STUDIO_BRUSH_GRAIN_TEXTURE_HEIGHT_MINIMUM_STRENGTH);
          expect(ink(produced).marks).toBeGreaterThan(0);
        }
      }
    }
  });

  it("렌더러는 깊이 흔들림을 획마다 뽑아 높이 계열의 낮은 진하기에서 획이 통째로 빈다 — 도우미가 만든 설정은 비지 않는다", () => {
    const seeds = Array.from({ length: 160 }, (_, index) => index + 1);
    const emptyStrokes = (dynamics: NormalizedStudioBrushDynamicsSettings) =>
      seeds.filter((seed) => plan(dynamics, seed).length === 0).length;
    for (const mode of HEIGHT_MODES) {
      for (const strength of [0.01, 0.02, 0.05]) {
        for (const tip of ALL_TIPS) {
          // 최소 깊이 0 이면 깊이가 낮게 뽑힌 획이 빈다(진하기 1% 에서 대략 다섯 획에 하나).
          expect(emptyStrokes(brush({ amount: strength, texture: { mode, depth: strength, depthJitter: 1 } }, tip))).toBeGreaterThan(0);
          const produced = edit(edit(edit(brush({ amount: 0.6 }, tip), { mode }), { strength }), { depthJitter: 1 });
          expect(produced.grain.texture).toMatchObject({ mode, depth: strength, depthJitter: 1 });
          expect(emptyStrokes(produced)).toBe(0);
          // 부드러운 질감은 깊이가 얕을수록 질감 없이 칠하므로 최소 깊이 0 이어도 비지 않는다(하한을 걸지 않는 근거).
          expect(emptyStrokes(brush({ amount: strength, texture: { mode, depth: strength, depthJitter: 1, soft: true } }, tip))).toBe(0);
        }
      }
    }
  });

  it("가장 어두운 값도 밝은 종이 질감에서는 하한이 있어도 흔들림이 큰 높이 방식 획이 빌 수 있고 선형 높이는 비지 않는다 — 최소 깊이 안내의 근거", () => {
    const bake = bakeStudioPaperMediaR8GrainTileV1("kent");
    expect(hydrateStudioBrushR8GrainAsset(bake.source, bake.decodedBytes).status).toBe("ready");
    const sampler = resolveStudioBrushR8GrainSampler(bake.source);
    if (!sampler) throw new Error("종이 질감 샘플러를 찾지 못했습니다.");
    const { source } = sampler;
    try {
      // 켄트지의 가장 어두운 텍셀은 104/255 다. 높이 방식은 12 × 깊이 × 팁 알파가 텍셀 값보다 커야 색이 묻으므로,
      // 한 획의 깊이가 대략 3.4% 밑으로 뽑히면 그 획은 통째로 빈다 — 1% 하한으로는 막지 못한다.
      expect(bake.decodedBytes.reduce((darkest, value) => Math.min(darkest, value), 255)).toBe(104);
      const seeds = Array.from({ length: 60 }, (_, index) => Math.imul(index + 1, 2654435761) >>> 0);
      const emptyStrokes = (dynamics: NormalizedStudioBrushDynamicsSettings) =>
        seeds.filter((seed) => depositedInk(plan(dynamics, seed)) <= 1e-9).length;
      for (const tip of [PRESET, HARD_TIP]) {
        const steady = edit(edit(brush({ amount: 0.6, contrast: 0.35, source }, tip), { mode: "height" }), { strength: 0.05 });
        const jittered = edit(steady, { depthJitter: 1 });
        // 도우미는 한 획의 깊이를 1% 밑으로 내리지 않는다(5% × 최소 깊이 20%).
        expect(jittered.grain.texture).toMatchObject({ mode: "height", depth: 0.05, depthJitter: 1, minimumDepth: 0.2 });
        // 그래도 흔들림 없이는 모두 그려지던 획 가운데 일부가 빈다. 화면은 최소 깊이 안내로 이 한계를 알린다.
        expect(emptyStrokes(steady)).toBe(0);
        expect(emptyStrokes(jittered)).toBeGreaterThan(0);
        expect(studioBrushGrainTextureView(jittered.grain).shallowDepthCanLeaveNoInk).toBe(true);
        // 하한이 엔진 하한 그대로여도(10% × (1 − 85%) = 1.5%) 빈다 — 그래서 안내는 하한이 올라갔는지와 상관없이 붙는다.
        const unraised = edit(edit(steady, { strength: 0.1 }), { depthJitter: 0.85 });
        expect(unraised.grain.texture).toMatchObject({ mode: "height", depth: 0.1, depthJitter: 0.85, minimumDepth: 0 });
        expect(studioBrushGrainTextureView(unraised.grain).minimumDepthFloor).toBe(LIMITS.minimumDepth.min);
        expect(emptyStrokes(edit(unraised, { depthJitter: 0 }))).toBe(0);
        expect(emptyStrokes(unraised)).toBeGreaterThan(0);
        expect(studioBrushGrainTextureView(unraised.grain).shallowDepthCanLeaveNoInk).toBe(true);
        // 선형 높이는 같은 설정에서 패턴만큼 옅게 칠할 뿐 비지 않는다.
        for (const settings of [jittered, unraised]) {
          const linear = edit(settings, { mode: "linear-height" });
          expect(linear.grain.texture).toMatchObject({ mode: "linear-height", depthJitter: settings.grain.texture?.depthJitter });
          expect(emptyStrokes(linear)).toBe(0);
          expect(studioBrushGrainTextureView(linear.grain).shallowDepthCanLeaveNoInk).toBe(false);
        }
        // 가장 얕은 획도 1/12 이상이면(60% × 50% = 30%) 비지 않는다.
        const deep = edit(edit(steady, { strength: 0.6 }), { depthJitter: 0.5 });
        expect(deep.grain.texture).toMatchObject({ mode: "height", depth: 0.6, depthJitter: 0.5, minimumDepth: 0 });
        expect(emptyStrokes(deep)).toBe(0);
        expect(studioBrushGrainTextureView(deep.grain).shallowDepthCanLeaveNoInk).toBe(false);
      }
    } finally {
      releaseStudioBrushR8GrainAsset(source);
    }
  });

  it("절차적 노이즈에서 어둡게·선형 번은 곱하기와, 오버레이·색상 닷지·색상 번과 부드러운 높이 계열은 그레인을 끈 것과 같은 획이다 — 안내의 근거", () => {
    for (const tip of ALL_TIPS) {
      const off = plan(brush({ amount: 0 }, tip));
      for (const strength of [0.12, 0.6]) {
        for (const soft of [false, true]) {
          // 비교 기준인 곱하기도 같은 부드러운 질감 설정으로 그린다.
          const base = soft ? edit(brush({ amount: strength }, tip), { soft: true }) : brush({ amount: strength }, tip);
          expect(base.grain.source).toBeUndefined();
          const multiply = plan(base);
          expect(samePlan(multiply, off)).toBe(false);
          for (const mode of STUDIO_BRUSH_TEXTURE_COMBINE_MODES_V1) {
            if (mode === "multiply") continue;
            const settings = edit(base, { mode });
            expect(settings.grain.texture?.soft === true).toBe(soft);
            const marks = plan(settings);
            const note = studioBrushGrainTextureView(settings.grain).proceduralNote;
            expect(samePlan(marks, multiply)).toBe(note === "same-as-multiply");
            if (!soft && (mode === "height" || mode === "linear-height")) {
              // 높이 계열은 진하기가 높으면 전면에 닿아 질감이 사라진다. 높이 안내가 설명하는 일이라 따로 알리지 않는다.
              expect(note).toBeNull();
              continue;
            }
            expect(samePlan(marks, off)).toBe(note === "no-texture" || note === "soft-no-texture");
            expect(note === "soft-no-texture").toBe(soft && (mode === "height" || mode === "linear-height"));
          }
        }
      }
    }
  });

  it("절차적 노이즈의 하드 믹스는 그레인 대비가 0 이면 그레인을 끈 것과 같은 획이고, 대비가 있으면 가장 어두운 점에만 질감이 남는다 — 안내의 근거", () => {
    for (const tip of ALL_TIPS) {
      for (const contrast of [0, 0.35]) {
        const off = plan(brush({ amount: 0, contrast }, tip));
        for (const strength of [0.12, 0.6, 1]) {
          // 부드러운 질감·뒤집기를 켜도 마찬가지다: 대비 0 의 패턴은 0 에도 1 에도 닿지 않는다.
          for (const change of [{}, { soft: true }, { invert: true }] as const) {
            const mixed = edit(edit(brush({ amount: strength, contrast }, tip), { mode: "hard-mix" }), change);
            expect(mixed.grain.texture).toMatchObject({ mode: "hard-mix", depth: strength });
            expect(studioBrushGrainTextureView(mixed.grain).proceduralNote).toBe(contrast === 0 ? "no-texture" : "darkest-specks");
            expect(samePlan(plan(mixed), off)).toBe(contrast === 0);
          }
        }
      }
    }
    // 가져온 브러시처럼 섹션의 밝기가 중립이 아니면 대비가 0 이어도 0 으로 잘리는 값이 생겨 가장 어두운 점이 남는다.
    const darkened = brush({ amount: 0.6, contrast: 0, texture: { mode: "hard-mix", depth: 0.6, brightness: -0.4 } });
    expect(studioBrushGrainTextureView(darkened.grain).proceduralNote).toBe("darkest-specks");
    expect(samePlan(plan(darkened), plan(brush({ amount: 0, contrast: 0 })))).toBe(false);
  });

  it("절차적 노이즈의 하드 믹스 안내는 레벨을 거친 패턴이 0 에 닿는지로 정한다 — 밝기를 올리거나 대비를 낮춘 가져온 레벨은 그레인 대비가 있어도 질감이 없다", () => {
    // 밝기 b 는 b·150/255 만큼 옮기고, 대비 c ≥ 0 은 0.5 기준으로 1/(1−c)배, c < 0 은 (1 + c/2)배로 눕힌다. 뒤집기는 마지막.
    const cases: readonly {
      readonly levels: NonNullable<StudioBrushGrainSettings["texture"]>;
      readonly contrast: number;
      readonly note: "no-texture" | "darkest-specks";
    }[] = [
      // 패턴이 0 까지 내려가도 밝기가 0.18 올려 레벨 값은 0 에 닿지 않는다.
      { levels: { brightness: 0.3 }, contrast: 0.35, note: "no-texture" },
      // 대비를 낮추면 가장 어두운 값이 0.075 로 들린다.
      { levels: { contrast: -0.3 }, contrast: 0.35, note: "no-texture" },
      // 뒤집은 레벨이 0 이 되려면 밝기를 내린 값이 1 에 닿아야 하는데, 가장 밝은 값이 0.76 이다.
      { levels: { invert: true, brightness: -0.4 }, contrast: 1, note: "no-texture" },
      // 대비 0.5 는 0.25 밑을 0 으로 자르지만 밝기 0.29 가 그보다 크다.
      { levels: { brightness: 0.5, contrast: 0.5 }, contrast: 0, note: "no-texture" },
      // 같은 대비에 밝기 0.18 이면 0 으로 잘리는 값이 남는다.
      { levels: { brightness: 0.3, contrast: 0.5 }, contrast: 0.35, note: "darkest-specks" },
      // 그레인 대비가 0 이어도 섹션 대비가 0 으로 자르는 값을 만든다.
      { levels: { contrast: 0.5 }, contrast: 0, note: "darkest-specks" },
      // 뒤집은 레벨은 밝기를 올려 1 에 닿은 값이 0 이 된다.
      { levels: { invert: true, brightness: 0.4 }, contrast: 0, note: "darkest-specks" },
    ];
    for (const tip of ALL_TIPS) {
      for (const { levels, contrast, note } of cases) {
        const off = plan(brush({ amount: 0, contrast }, tip));
        const mixed = brush({ amount: 0.6, contrast, texture: { ...levels, mode: "hard-mix", depth: 0.6 } }, tip);
        expect(studioBrushGrainTextureView(mixed.grain).proceduralNote).toBe(note);
        // 안내가 맞다는 것은 "질감 없음"일 때 실제 획 계획이 그레인을 끈 것과 같고, 아닐 때 다르다는 것이다.
        expect(samePlan(plan(mixed), off)).toBe(note === "no-texture");
      }
    }
  });

  it.each(["파일", "타일"])("질감 그림(%s)에서는 열 가지 방식이 모두 다른 획이라 안내하지 않는다", (kind) => {
    const source = hydratePaperSource();
    const image = kind === "파일" ? { source } : { tile: BUILTIN_TILE };
    try {
      for (const tip of ALL_TIPS) {
        const base = brush({ amount: 0.6, ...image }, tip);
        expect(kind === "파일" ? base.grain.source : base.grain.tile).toBeDefined();
        const off = plan(brush({ amount: 0, ...image }, tip));
        const plans = STUDIO_BRUSH_TEXTURE_COMBINE_MODES_V1.map((mode) => {
          const settings = edit(base, { mode });
          expect(studioBrushGrainTextureView(settings.grain).proceduralNote).toBeNull();
          return plan(settings);
        });
        plans.forEach((marks, index) => {
          expect(samePlan(marks, off)).toBe(false);
          for (const other of plans.slice(index + 1)) expect(samePlan(marks, other)).toBe(false);
        });
        // 부드러운 높이 계열도 종이 질감에서는 팁 알파가 커버리지로 들어가 질감이 남는다 — 높이 안내만 보인다.
        for (const mode of HEIGHT_MODES) {
          const soft = edit(edit(base, { mode }), { soft: true });
          expect(soft.grain.texture).toMatchObject({ mode, soft: true });
          expect(studioBrushGrainTextureView(soft.grain).proceduralNote).toBeNull();
          expect(samePlan(plan(soft), off)).toBe(false);
        }
      }
    } finally {
      releaseStudioBrushR8GrainAsset(source);
    }
  });
});
