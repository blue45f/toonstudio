/**
 * 거리 농도 곡선(시작·중간·끝 농도와 도장마다 흔들림)의 정규화·곡선·무작위와, 두 도장 계획기·렌더·내보내기에 같은 값으로
 * 들어가는지를 본다. 꺼져 있고 손대지 않은 설정은 예전 문서와 한 글자도 다르지 않아야 한다.
 */
import { describe, expect, it } from "vitest";

import { exportPageToSvg, type SvgExportEl } from "../export/studio-svg-export";
import { StudioCrdtDocument } from "../live/studio-crdt-document";
import { studioCrdtStrokeToDrawElement, studioDrawElementToCrdtStroke } from "../live/studio-crdt-page-bridge";
import { planStudioDynamicBrushRender } from "../studio-dynamic-brush-render-plan";
import {
  appendStudioCausalDynamicBrushDepositsV3,
  beginStudioCausalDynamicBrushDepositV3,
  planStudioCausalDynamicBrushDepositsV2,
  planStudioCausalDynamicBrushDepositsV3,
  studioCausalDynamicBrushBeginDabs,
  type StudioCausalDynamicBrushSampleV2,
} from "../workspace/causal-dynamic-brush-deposit";
import {
  normalizeStudioBrushDensityProfile,
  studioBrushDensityProfileAt,
  studioBrushDensityProfileField,
  studioBrushDensityProfileForDab,
  studioBrushDensityStampScale,
  studioBrushStrokeDistanceOpacity,
  STUDIO_BRUSH_DENSITY_PROFILE_DEFAULTS,
  type NormalizedStudioBrushDensityProfile,
  type StudioBrushDensityProfileSettings,
} from "./studio-brush-density-profile";
import {
  normalizeStudioBrushDynamicsSettings,
  planStudioDynamicBrush,
  serializeStudioBrushDynamicsSettingsCanonical,
  studioBrushDynamicsPresetSettings,
  STUDIO_BRUSH_DYNAMICS_PRESETS,
  STUDIO_DYNAMIC_BRUSH_DEPOSIT_PIPELINE_CAUSAL_V3,
  STUDIO_DYNAMIC_BRUSH_DEPOSIT_PIPELINE_CAUSAL_V4,
  type NormalizedStudioBrushDynamicsSettings,
  type StudioDynamicBrushDab,
} from "./studio-brush-dynamics";
import { updateStudioBrushDynamicsDensityProfile } from "./studio-brush-dynamics-editor";
import { studioBrushStrokeFalloffOpacity } from "./studio-brush-stroke-falloff";

import type { DrawEl } from "../studio-element-model";

const preset = studioBrushDynamicsPresetSettings("ink-particle");
const canonical = serializeStudioBrushDynamicsSettingsCanonical;
const profileOf = (value: StudioBrushDensityProfileSettings) =>
  normalizeStudioBrushDensityProfile({ enabled: true, ...value });
/** 겹치지 않게 찍는 크기 10짜리 꽉 찬 도장과, 그 도장을 찍는 둥근 팁 설정. */
const STAMP = { size: 10, opacity: 1, flow: 1, spacing: 12, scatter: 0, angle: 0, roundness: 1 };
const ROUND = normalizeStudioBrushDynamicsSettings({
  ...preset, width: { base: 10, mappings: [] }, tip: { shape: "round" }, tipLayers: [], dualBrush: { enabled: false }, grain: { amount: 0 },
});
const place = ({ index, x, y, size }: StudioDynamicBrushDab) => [index, x, y, size];

describe("거리 농도 곡선 · 정규화", () => {
  it("꺼져 있고 손대지 않은 값은 키를 만들지 않아 예전 정본 JSON 이 그대로다", () => {
    const untouched = [
      undefined, null, 0, "x", [], true, {}, { enabled: false }, { enabled: "true" }, { start: Number.NaN },
      STUDIO_BRUSH_DENSITY_PROFILE_DEFAULTS,
    ];
    for (const value of untouched) expect(studioBrushDensityProfileField(value)).toEqual({});
    for (const { id } of STUDIO_BRUSH_DYNAMICS_PRESETS) {
      expect(canonical(studioBrushDynamicsPresetSettings(id))).not.toContain("densityProfile");
    }
    expect(canonical(normalizeStudioBrushDynamicsSettings({ ...preset, densityProfile: { enabled: false } })))
      .toBe(canonical(preset));
  });

  it("곡선이 없거나 꺼져 있으면 거리 농도는 획 진행 감쇠 값 그 자체다", () => {
    const off = normalizeStudioBrushDensityProfile({ enabled: false, end: 0, jitter: 1 });
    for (const distance of [0, 1, 37.5, 1040, 1e6]) {
      for (const strokeFalloff of [undefined, 0.5]) {
        const today = studioBrushStrokeFalloffOpacity(strokeFalloff, distance);
        const settings = { ...ROUND, strokeFalloff };
        expect(studioBrushStrokeDistanceOpacity(settings, distance, 3, STAMP, 0)).toBe(today);
        expect(studioBrushStrokeDistanceOpacity({ ...settings, densityProfile: off }, distance, 3, STAMP, 0)).toBe(today);
      }
    }
  });

  it("범위를 벗어난 값은 자르고, 숫자가 아니면 기본값, 켜짐은 true 일 때만이다", () => {
    const at = (value: Record<string, unknown>) => normalizeStudioBrushDensityProfile(value);
    expect([at({ start: -1 }).start, at({ start: 2 }).start]).toEqual([0, 1]);
    expect([at({ middlePosition: 0 }).middlePosition, at({ middlePosition: 1 }).middlePosition]).toEqual([0.05, 0.95]);
    expect([at({ endDistance: 0 }).endDistance, at({ endDistance: 1e9 }).endDistance]).toEqual([1, 200]);
    expect(at({ jitter: 3 }).jitter).toBe(1);
    expect(at({ middle: Number.POSITIVE_INFINITY, end: "0.4", endDistance: Number.NaN }))
      .toEqual(STUDIO_BRUSH_DENSITY_PROFILE_DEFAULTS);
    for (const enabled of [1, "true", {}, null]) expect(at({ enabled }).enabled).toBe(false);
    expect(at({ enabled: true }).enabled).toBe(true);
    expect(Object.keys(at({ jitter: 0.5, start: 0.2, enabled: true })))
      .toEqual(["enabled", "start", "middle", "end", "middlePosition", "endDistance", "jitter"]);
  });

  it("값을 바꾼 채 꺼 둔 곡선은 남고, 다시 정규화하거나 JSON 을 오가도 같으며, 테이퍼와 팁 사이에 놓인다", () => {
    const kept = normalizeStudioBrushDynamicsSettings({ ...preset, densityProfile: { start: 0.5 } });
    expect(kept.densityProfile).toEqual({ ...STUDIO_BRUSH_DENSITY_PROFILE_DEFAULTS, start: 0.5 });
    const settings = normalizeStudioBrushDynamicsSettings({ ...preset, densityProfile: { enabled: true, end: 0.35, jitter: 0.4 } });
    expect(normalizeStudioBrushDynamicsSettings(settings)).toEqual(settings);
    expect(normalizeStudioBrushDynamicsSettings(JSON.parse(canonical(settings)))).toEqual(settings);
    const json = canonical(settings);
    expect(json.indexOf('"taper":')).toBeLessThan(json.indexOf('"densityProfile":'));
    expect(json.indexOf('"densityProfile":')).toBeLessThan(json.indexOf('"tip":'));
  });

  it("편집기 도우미는 처음 켜면 기본값, 이어서 고치면 그 칸만 바꾸고, 손대지 않고 끄면 키를 지운다", () => {
    const on = updateStudioBrushDynamicsDensityProfile(preset, { enabled: true });
    expect(on.densityProfile).toEqual({ ...STUDIO_BRUSH_DENSITY_PROFILE_DEFAULTS, enabled: true });
    expect(updateStudioBrushDynamicsDensityProfile(on, { enabled: false })).not.toHaveProperty("densityProfile");
    const tuned = updateStudioBrushDynamicsDensityProfile(on, { end: 0.35 });
    expect(tuned.densityProfile).toEqual({ ...on.densityProfile, end: 0.35 });
    expect(updateStudioBrushDynamicsDensityProfile(tuned, { enabled: false }).densityProfile)
      .toEqual({ ...tuned.densityProfile, enabled: false });
  });
});

describe("거리 농도 곡선 · 곡선 값", () => {
  it("기본 곡선은 세 점에서 정확하고 사이를 매끄럽게 지나며 끝 지점 뒤로는 끝 농도다", () => {
    const profile = profileOf({});
    const exact: ReadonlyArray<readonly [number, number]> = [[0, 1], [10, 0.6], [20, 0.2], [30, 0.2], [-3, 1], [Number.NaN, 1]];
    for (const [brushSizes, density] of exact) expect(studioBrushDensityProfileAt(profile, brushSizes)).toBe(density);
    expect(studioBrushDensityProfileAt(profile, 5)).toBeCloseTo(0.85, 12);
    expect(studioBrushDensityProfileAt(profile, 15)).toBeCloseTo(0.35, 12);
  });

  it("세 농도가 모두 1 이면 어디서나 정확히 1 이다", () => {
    const flat = profileOf({ start: 1, middle: 1, end: 1 });
    for (let i = 0; i <= 1_000; i += 1) {
      expect(studioBrushDensityProfileAt(flat, (i / 1_000) * 1.2 * flat.endDistance)).toBe(1);
    }
  });

  it("어떤 설정이든 두 점 사이에서 두 점의 농도를 벗어나지 않는다", () => {
    const densities = [0, 0.2, 0.37, 0.5, 0.8, 1];
    let outside = 0, checked = 0;
    for (const start of densities) for (const middle of densities) for (const end of densities) {
      for (const middlePosition of [0.05, 0.3, 0.5, 0.95]) for (const endDistance of [1, 7, 20, 200]) {
        const profile = profileOf({ start, middle, end, middlePosition, endDistance });
        const middleAt = middlePosition * endDistance;
        expect(studioBrushDensityProfileAt(profile, 0)).toBe(start);
        expect(studioBrushDensityProfileAt(profile, middleAt)).toBe(middle);
        expect(studioBrushDensityProfileAt(profile, endDistance)).toBe(end);
        for (let i = 1; i <= 400; i += 1) {
          const brushSizes = (i / 400) * 1.1 * endDistance;
          const [from, to] = brushSizes < middleAt ? [start, middle] : brushSizes < endDistance ? [middle, end] : [end, end];
          const value = studioBrushDensityProfileAt(profile, brushSizes);
          checked += 1;
          if (value < Math.min(from, to) - 1e-12 || value > Math.max(from, to) + 1e-12) outside += 1;
        }
      }
    }
    expect(checked).toBe(6 ** 3 * 16 * 400);
    expect(outside).toBe(0);
  });

  it("중간 지점에서 꺾이지 않고 끝 지점에는 평평하게 닿는다", () => {
    const step = 1e-6;
    const profiles = [profileOf({}), profileOf({ start: 1, middle: 0.9, end: 0.1, middlePosition: 0.3, endDistance: 40 })];
    for (const profile of profiles) {
      const at = (brushSizes: number) => studioBrushDensityProfileAt(profile, brushSizes);
      const middleAt = profile.middlePosition * profile.endDistance;
      const before = (at(middleAt) - at(middleAt - step)) / step, after = (at(middleAt + step) - at(middleAt)) / step;
      expect(before).toBeLessThan(0);
      expect(Math.abs(before - after)).toBeLessThan(1e-6);
      expect(Math.abs((at(profile.endDistance) - at(profile.endDistance - step)) / step)).toBeLessThan(1e-6);
    }
  });
});

describe("거리 농도 곡선 · 도장마다 흔들림", () => {
  it("흔들림이 0 이면 곡선 값 그대로고, 농도가 1 인 곳은 흔들림을 끝까지 올려도 1 이다", () => {
    const still = profileOf({}), wild = profileOf({ jitter: 1 });
    for (const brushSizes of [0, 3, 10, 17, 50]) {
      expect(studioBrushDensityProfileForDab(still, brushSizes, 99, 4)).toBe(studioBrushDensityProfileAt(still, brushSizes));
    }
    for (let index = 0; index < 50; index += 1) expect(studioBrushDensityProfileForDab(wild, 0, 99, index)).toBe(1);
  });

  it("곡선보다 흐려지지 않는 쪽으로만 고르게 흔들리고, 같은 획은 언제나 같은 값이다", () => {
    const profile = profileOf({ jitter: 0.6 });
    const draw = (seed: number) =>
      Array.from({ length: 20_000 }, (_, index) => studioBrushDensityProfileForDab(profile, 25, seed, index));
    const values = draw(12_345), other = draw(12_346);
    expect(Math.min(...values)).toBeGreaterThanOrEqual(0.2);
    expect(Math.max(...values)).toBeLessThan(0.68);
    expect(Math.abs(values.reduce((sum, value) => sum + value, 0) / values.length - 0.44)).toBeLessThan(0.01);
    expect(draw(12_345)).toEqual(values);
    expect(values.filter((value, index) => value !== other[index]).length).toBeGreaterThanOrEqual(values.length * 0.99);
    expect(studioBrushDensityProfileForDab(profile, 25, 12_345, -3)).toBe(values[0]);
    expect(studioBrushDensityProfileForDab(profile, 25, 12_345, 2.9)).toBe(values[2]);
  });

  it("브러시 크기와 거리를 같은 배율로 키우면 농도가 같고, 아주 작은 크기는 0.05 로 본다", () => {
    const densityProfile = profileOf({ jitter: 0.5 });
    const at = (base: number, distance: number, index: number) => studioBrushStrokeDistanceOpacity(
      { ...ROUND, densityProfile, seed: 11, width: { ...ROUND.width, base } }, distance, index,
      { ...STAMP, size: base, spacing: base * 0.1, scatter: base * 0.2 }, 0,
    );
    for (let index = 0; index < 20; index += 1) {
      expect(at(20, 300, index)).toBe(at(10, 150, index));
      expect(at(0.01, 0.4, index)).toBe(at(0.05, 0.4, index));
    }
  });
});

/** 위치·크기는 그대로이고 도장마다 불투명도만 정한 식대로 달라졌는지 본다. 간격이 도장보다 넓어 겹치지 않는 획에 쓴다. */
describe("거리 농도 곡선 · 두 도장 계획기", () => {
  const points = [0, 0, 60, 0, 120, 0, 180, 0], pressures = [1, 1, 1, 1];
  const causal = (count: number, settings: NormalizedStudioBrushDynamicsSettings) => {
    const planned = planStudioCausalDynamicBrushDepositsV2({
      points: points.slice(0, count * 2), pressures: pressures.slice(0, count), settings, maximumDabs: 8192,
    });
    if (!planned.ok) throw new Error("expected a causal plan");
    return planned.dabs;
  };
  const spaced = { ...preset, spacingRatio: 1.2 };
  const { depositPipeline: _pipeline, ...generic } = spaced;
  const general = (extra: { densityProfile?: StudioBrushDensityProfileSettings; strokeFalloff?: number }) => planStudioDynamicBrush({
    points: [0, 0, 60, 0, 120, 0], pressures: [1, 1, 1], baseWidth: 8, baseOpacity: 1, seed: 3, settings: { ...generic, ...extra },
  }).dabs;
  const densityProfile = profileOf({ endDistance: 8, jitter: 0.5 });

  function expectOnlyOpacityScaled(
    dabs: readonly StudioDynamicBrushDab[],
    plain: readonly StudioDynamicBrushDab[],
    { profile, width, seed, strokeFalloff }: {
      profile: NormalizedStudioBrushDensityProfile; width: number; seed: number; strokeFalloff?: number;
    },
  ): void {
    expect(dabs.map(place)).toEqual(plain.map(place));
    for (const [position, dab] of dabs.entries()) {
      const distance = dab.distanceFromStrokeStart ?? 0;
      const expected = plain[position]!.opacity
        * studioBrushStrokeFalloffOpacity(strokeFalloff, distance)
        * studioBrushDensityProfileForDab(profile, distance / width, seed, dab.index);
      expect(dab.opacity).toBeCloseTo(expected, 12);
    }
  }

  it("인과 적층 계획은 불투명도만 곱하고, 앞부분만 계획해도 같은 도장은 같은 값이다", () => {
    const base = normalizeStudioBrushDynamicsSettings({ ...spaced, seed: 9 });
    const settings = normalizeStudioBrushDynamicsSettings({ ...spaced, seed: 9, densityProfile });
    const plain = causal(4, base), full = causal(4, settings);
    expect(settings.depositPipeline).toMatch(/^causal-deposit/);
    expectOnlyOpacityScaled(full, plain, { profile: densityProfile, width: settings.width.base, seed: 9 });
    expect(full.at(-1)!.opacity).toBeLessThan(plain.at(-1)!.opacity * 0.75);
    for (const dab of causal(3, settings)) {
      expect(dab.opacity).toBe(full.find((candidate) => candidate.index === dab.index)!.opacity);
    }
    const strokeFalloff = 0.5;
    const both = causal(4, normalizeStudioBrushDynamicsSettings({ ...settings, strokeFalloff }));
    expectOnlyOpacityScaled(both, plain, { profile: densityProfile, width: settings.width.base, seed: 9, strokeFalloff });
  });

  it("일반 계획 경로(가져온 브러시 등)도 같은 식으로 곱한다", () => {
    const plain = general({}), faded = general({ densityProfile });
    expectOnlyOpacityScaled(faded, plain, { profile: densityProfile, width: 8, seed: 3 });
    expect(faded.at(-1)!.opacity).toBeLessThan(plain.at(-1)!.opacity * 0.75);
    const strokeFalloff = 0.5;
    expectOnlyOpacityScaled(general({ densityProfile, strokeFalloff }), plain, { profile: densityProfile, width: 8, seed: 3, strokeFalloff });
  });

  it("세 농도가 모두 1 이면 흔들림을 끝까지 올려도 두 계획 모두 곡선이 없을 때와 같다", () => {
    const flat = profileOf({ start: 1, middle: 1, end: 1, jitter: 1 });
    const base = normalizeStudioBrushDynamicsSettings({ ...preset, seed: 9 });
    expect(causal(4, normalizeStudioBrushDynamicsSettings({ ...base, densityProfile: flat }))).toEqual(causal(4, base));
    expect(general({ densityProfile: flat })).toEqual(general({}));
  });

  it("그리는 중 이어 붙인 계획과 한 번에 세운 계획이 같다", () => {
    const settings = normalizeStudioBrushDynamicsSettings({
      depositPipeline: STUDIO_DYNAMIC_BRUSH_DEPOSIT_PIPELINE_CAUSAL_V4, seed: 4242,
      width: { base: 10, mappings: [] }, opacity: { base: 0.8, mappings: [] }, flow: { base: 0.7, mappings: [] },
      spacingRatio: 0.5, spacing: { mappings: [], jitter: null }, scatterRatio: 0.6, scatter: { mappings: [], jitter: null },
      taper: { enabled: false }, stampsPerPosition: 3, densityProfile: { enabled: true, endDistance: 12, jitter: 0.7 },
    });
    const samples = Array.from({ length: 12 }, (_, i): StudioCausalDynamicBrushSampleV2 => ({
      x: 10 + i * 17, y: 40 + Math.round(Math.sin(i) * 9), pressure: 0.5, tangentialPressure: 0, speed: 0, tiltX: 0, tiltY: 0, twist: 0,
    }));
    const oneShot = planStudioCausalDynamicBrushDepositsV3({
      points: samples.flatMap((sample) => [sample.x, sample.y]), pressures: samples.map((sample) => sample.pressure), settings,
    });
    if (!oneShot.ok) throw new Error(oneShot.reason);
    const begun = beginStudioCausalDynamicBrushDepositV3(samples[0]!, settings);
    if (!begun.ok) throw new Error(begun.reason);
    let state = begun.state;
    let live: StudioDynamicBrushDab[] = [...studioCausalDynamicBrushBeginDabs(begun)];
    for (const chunk of [samples.slice(1, 4), samples.slice(4, 5), samples.slice(5)]) {
      const appended = appendStudioCausalDynamicBrushDepositsV3(state, chunk, settings);
      if (!appended.ok) throw new Error(appended.reason);
      live = appended.replaceInitialTap ? [...appended.dabs] : [...live, ...appended.dabs];
      state = appended.state;
    }
    expect(live).toEqual(oneShot.dabs);
    expect(new Set(live.map((dab) => dab.opacity)).size).toBeGreaterThan(live.length / 2);
  });
});

describe("거리 농도 곡선 · 겹치는 도장", () => {
  it("겹쳐 쌓인 농도가 원래의 정확히 그만큼이 되도록 도장 농도를 낮춘다", () => {
    for (const density of [0.02, 0.2, 0.6, 0.97]) for (const alpha of [0.05, 0.4, 1]) for (const overlap of [1.5, 4, 12.3]) {
      const scale = studioBrushDensityStampScale(density, alpha, overlap);
      const stacked = (value: number) => 1 - (1 - value) ** overlap;
      expect(stacked(alpha * scale)).toBeCloseTo(density * stacked(alpha), 10);
      expect(scale).toBeLessThan(density);
    }
  });

  it("겹치지 않거나 농도가 0·1 이거나 도장이 투명하면 곡선 값 그대로다", () => {
    for (const overlap of [0, 0.4, 1, Number.NaN]) expect(studioBrushDensityStampScale(0.3, 0.8, overlap)).toBe(0.3);
    for (const density of [0, 1]) expect(studioBrushDensityStampScale(density, 0.8, 9)).toBe(density);
    for (const alpha of [0, Number.NaN]) expect(studioBrushDensityStampScale(0.3, alpha, 9)).toBe(0.3);
  });

  // 꽉 찬 타원 도장을 실제로 겹쳐, 끝 지점을 지난 구간에서 획 폭의 가운데 절반이 얼마나 진한지 잰다. 계획기가 쓰는
  // 식은 쓰지 않는다.
  const inkPastEnd = (dabs: readonly StudioDynamicBrushDab[], halfWidth: number) => {
    let ink = 0;
    for (let x = 160; x < 240; x += 1) for (let y = -halfWidth / 2; y <= halfWidth / 2; y += halfWidth / 10) {
      let clear = 1;
      for (const dab of dabs) {
        const turn = dab.angle * Math.PI / 180, dx = x - dab.x, dy = y - dab.y;
        const along = dx * Math.cos(turn) + dy * Math.sin(turn), across = (dy * Math.cos(turn) - dx * Math.sin(turn)) / dab.roundness;
        if (Math.hypot(along, across) <= dab.size / 2) clear *= 1 - dab.opacity * dab.flow;
      }
      ink += 1 - clear;
    }
    return ink;
  };
  const line = { points: [0, 0, 100, 0, 200, 0, 300, 0], pressures: [1, 1, 1, 1] };
  const BRUSHES = [
    { name: "간격이 아주 좁은 펜", flow: 0.95, spacingRatio: 0.05 },
    { name: "보통 펜", flow: 0.95, spacingRatio: 0.1 },
    { name: "성긴 붓", flow: 0.95, spacingRatio: 0.25 },
    { name: "점으로 찍는 붓", flow: 0.95, spacingRatio: 1.1 },
    { name: "옅은 붓", flow: 0.3, spacingRatio: 0.1 },
    { name: "긴 쪽으로 끄는 납작붓", flow: 0.8, spacingRatio: 0.08, roundness: 0.3 },
    { name: "짧은 쪽으로 끄는 납작붓", flow: 0.8, spacingRatio: 0.04, roundness: 0.3, angle: 90 },
    { name: "비스듬한 납작붓", flow: 0.8, spacingRatio: 0.05, roundness: 0.3, angle: 40 },
  ];
  const planned = (
    pipeline: string | undefined, brush: (typeof BRUSHES)[number] & { stampsPerPosition?: number }, end?: number, maxDabs?: number,
  ) => {
    const settings = normalizeStudioBrushDynamicsSettings({
      ...(pipeline ? { depositPipeline: pipeline } : {}), seed: 5, width: { base: 10, mappings: [] },
      opacity: { base: 1, mappings: [] }, flow: { base: brush.flow, mappings: [] },
      spacingRatio: brush.spacingRatio, spacing: { mappings: [], jitter: null }, scatterRatio: 0, scatter: { mappings: [], jitter: null },
      angle: { base: brush.angle ?? 0, mappings: [] }, roundness: { base: brush.roundness ?? 1, mappings: [] },
      tip: { shape: "round", softness: 0 }, taper: { enabled: false }, stampsPerPosition: brush.stampsPerPosition ?? 1,
      ...(end === undefined ? {} : { densityProfile: { enabled: true, end, endDistance: 12 } }),
    });
    if (!pipeline) return planStudioDynamicBrush({ ...line, baseWidth: 10, baseOpacity: 1, seed: 5, settings, maxDabs }).dabs;
    const causalPlan = planStudioCausalDynamicBrushDepositsV3({ ...line, settings });
    if (!causalPlan.ok) throw new Error(causalPlan.reason);
    return causalPlan.dabs;
  };

  it.each([["인과 적층", STUDIO_DYNAMIC_BRUSH_DEPOSIT_PIPELINE_CAUSAL_V4], ["일반", undefined]] as const)(
    "%s 계획에서 어떤 붓이든 맞춘 끝 농도로 보인다",
    (_name, pipeline) => {
      for (const brush of BRUSHES) {
        const turn = (brush.angle ?? 0) * Math.PI / 180, halfWidth = 5 * Math.hypot(Math.sin(turn), (brush.roundness ?? 1) * Math.cos(turn));
        const plain = inkPastEnd(planned(pipeline, brush), halfWidth);
        for (const end of [0.1, 0.2, 0.5, 0.8]) {
          const seen = inkPastEnd(planned(pipeline, brush, end), halfWidth) / plain;
          expect(Math.abs(seen - end), `${brush.name}, 끝 ${end}, 보임 ${seen}`).toBeLessThan(0.06);
        }
      }
    },
  );

  it("도장 수 상한에 걸려 간격이 벌어진 긴 획도 맞춘 끝 농도로 보인다", () => {
    for (const stampsPerPosition of [1, 3]) {
      const pen = { name: "펜", flow: 0.95, spacingRatio: 0.05, stampsPerPosition }, cap = 150 * stampsPerPosition;
      const capped = planned(undefined, pen, undefined, cap), natural = planned(undefined, pen);
      expect(capped).toHaveLength(cap);
      expect(natural.length).toBeGreaterThan(cap * 3);
      for (const end of [0.2, 0.5]) {
        const seen = inkPastEnd(planned(undefined, pen, end, cap), 5) / inkPastEnd(capped, 5);
        expect(Math.abs(seen - end), `한자리 ${stampsPerPosition}개, 끝 ${end}, 보임 ${seen}`).toBeLessThan(0.06);
      }
    }
  });
});

describe("거리 농도 곡선 · 렌더와 내보내기", () => {
  const ROUTE = [10, 20, 24, 22, 41, 29, 63, 35, 88, 31];
  const dynamics = (densityProfile?: StudioBrushDensityProfileSettings) => normalizeStudioBrushDynamicsSettings({
    depositPipeline: STUDIO_DYNAMIC_BRUSH_DEPOSIT_PIPELINE_CAUSAL_V3, seed: 73,
    width: { base: 8, mappings: [] }, opacity: { base: 0.82, mappings: [] }, flow: { base: 0.74, mappings: [] },
    spacingRatio: null, spacing: { base: 1.25, mappings: [] }, scatterRatio: null, scatter: { base: 0, mappings: [] },
    angle: { base: 0, mappings: [] }, roundness: { base: 1, mappings: [] }, tip: { shape: "round", softness: 0 },
    grain: { amount: 0 }, tipLayers: [], dualBrush: { enabled: false }, taper: { enabled: false }, densityProfile,
  });
  const element = (densityProfile?: StudioBrushDensityProfileSettings): DrawEl => ({
    id: "density", type: "draw", kind: "freehand", mode: "pen", points: [...ROUTE], stroke: "#1d3f8f", strokeWidth: 8, opacity: 0.8,
    brush: "g-pen-flex", pressures: ROUTE.slice(5).map((_, index) => 0.35 + index * 0.1), brushDynamics: dynamics(densityProfile),
  });
  const planOf = (drawn: DrawEl, active: boolean) => {
    const result = planStudioDynamicBrushRender(drawn, "g-pen-flex", active);
    if (result.status !== "ready") throw new Error(`unexpected plan: ${result.status}`);
    return result.plan;
  };
  const dabsOf = (drawn: DrawEl) => {
    const [variation] = planOf(drawn, false).dabVariations;
    if (!variation || !("segments" in variation)) throw new Error("expected a segmented causal variation");
    return variation.segments.flat();
  };

  it("그리는 중과 다 그린 뒤의 계획이 같고, 위치·크기는 곡선이 없을 때와 같으며 끝이 더 흐리다", () => {
    const curved = element({ enabled: true, endDistance: 4, jitter: 0.5 });
    expect(planOf(curved, true)).toEqual(planOf(structuredClone(curved), false));
    const { dynamics: planned } = planOf(curved, false);
    expect(planned.densityProfile).toEqual(curved.brushDynamics?.densityProfile);
    expect(planned.width.base).toBe(Math.max(1, curved.strokeWidth));
    const plain = dabsOf(element()), faded = dabsOf(curved);
    expect(faded.map(place)).toEqual(plain.map(place));
    expect(faded.at(-1)!.opacity).toBeLessThan(plain.at(-1)!.opacity * 0.75);
  });

  it("협업 문서를 거쳐 다른 참가자에게 가도 곡선 값이 그대로다", () => {
    for (const densityProfile of [{ enabled: true, end: 0.05, jitter: 1 }, { enabled: false, end: 0.4 }]) {
      const brushDynamics = normalizeStudioBrushDynamicsSettings({ ...preset, densityProfile });
      const author = new StudioCrdtDocument();
      author.addStroke(studioDrawElementToCrdtStroke("page", {
        id: "stroke", type: "draw", kind: "freehand", mode: "pen", points: [1, 2, 12, 8], pressures: [0.5, 0.8],
        tiltXs: [0, 0], tiltYs: [0, 0], twists: [0, 0], speeds: [0, 0], tangentialPressures: [0, 0],
        paintModel: "bounded-flow-v2", sampleSpacing: 0.25, stroke: "#285080", strokeWidth: 24, brush: "dry-media", brushDynamics,
      }));
      const peer = new StudioCrdtDocument(author.encodeStateAsUpdate());
      const stroke = peer.getStroke("stroke");
      if (!stroke) throw new Error("획이 다른 참가자에게 가지 않았다");
      const received = normalizeStudioBrushDynamicsSettings(studioCrdtStrokeToDrawElement(stroke).brushDynamics);
      expect(canonical(received)).toBe(canonical(brushDynamics));
      expect(received.densityProfile).toEqual(brushDynamics.densityProfile);
      expect(received.densityProfile?.end).toBe(densityProfile.end);
      peer.destroy();
      author.destroy();
    }
  });

  it("SVG 내보내기도 곡선만큼 흐리고, 다시 내보내면 같은 파일이며, 꺼 둔 곡선은 없는 것과 같다", () => {
    const svgOf = (densityProfile?: StudioBrushDensityProfileSettings) => {
      const drawn: SvgExportEl = {
        id: "density", type: "draw", kind: "freehand", brush: "ink-particle", points: [10, 20, 590, 22], pressures: [1, 1],
        stroke: "#203040", strokeWidth: 10, brushDynamics: normalizeStudioBrushDynamicsSettings({ ...preset, densityProfile }),
      };
      return exportPageToSvg({ width: 600, height: 60, bg: "#ffffff", elements: [drawn] }).svg;
    };
    const total = (svg: string) =>
      Array.from(svg.matchAll(/ opacity="([0-9.]+)"/g), (match) => Number(match[1])).reduce((sum, value) => sum + value, 0);
    const plain = svgOf(), curved = svgOf({ enabled: true });
    expect(total(plain)).toBeGreaterThan(1);
    expect(total(curved)).toBeLessThan(total(plain) * 0.9);
    expect(svgOf({ enabled: true })).toBe(curved);
    expect(svgOf({ enabled: false, end: 0 })).toBe(plain);
  });
});
