/**
 * 브러시 필압 평활(Krita Freehand Brush Tool › Smoothing › Smooth Pressure) 시험.
 *
 * 공개 문구는 "필압 입력에도 평활을 걸어 굵기 등이 더 고르게 된다"뿐이라, 이 구현은 점을 차례로 보는 거리 기반 한 극 저역 필터
 * (αᵢ = 1 − exp(−(dᵢ + 1) / (양 × 100px)))로 읽었다. 앞 점만 보므로 인과 적층의 실시간 덧붙이기와 저장 뒤 한 번에 계획이 같아야 하고,
 * 필압이 지그재그로 튀는 획에서 dab 크기 흔들림이 줄어야 한다. 끄면(기본) 키가 없고 원래 필압 그대로다.
 */
import { describe, expect, it } from "vitest";

import {
  appendStudioCausalDynamicBrushDepositsV2,
  beginStudioCausalDynamicBrushDepositV2,
  planStudioCausalDynamicBrushDepositsV2,
} from "../studio-causal-dynamic-brush-deposit-v2";
import {
  normalizeStudioBrushDynamicsSettings,
  planStudioDynamicBrush,
  serializeStudioBrushDynamicsSettingsCanonical,
  studioBrushDynamicsPresetSettings,
} from "./studio-brush-dynamics";
import { updateStudioBrushDynamicsPressureSmoothing } from "./studio-brush-dynamics-editor";
import {
  smoothStudioBrushPressureSeries,
  smoothStudioBrushSamplePressure,
  studioBrushPressureSmoothingAlpha,
  studioBrushPressureSmoothingField,
} from "./studio-brush-pressure-smoothing";

import type { StudioDynamicBrushDab } from "./studio-brush-dynamics";

const preset = studioBrushDynamicsPresetSettings("ink-particle");

/** 10px 간격 직선, 필압은 0.2·0.9 지그재그(값싼 펜의 튀는 필압). */
const COUNT = 60;
const POINTS = Array.from({ length: COUNT * 2 }, (_, index) => (index % 2 === 0 ? (index / 2) * 10 : 0));
const ZIGZAG = Array.from({ length: COUNT }, (_, index) => (index % 2 === 0 ? 0.2 : 0.9));

/** dab 크기의 표준편차(앞뒤 테이퍼 구간을 빼고 가운데만). */
function sizeSpread(dabs: readonly StudioDynamicBrushDab[]): number {
  const middle = dabs.slice(Math.floor(dabs.length * 0.25), Math.floor(dabs.length * 0.75)).map((dab) => dab.size);
  const mean = middle.reduce((sum, value) => sum + value, 0) / middle.length;
  return Math.sqrt(middle.reduce((sum, value) => sum + (value - mean) ** 2, 0) / middle.length);
}

describe("필압 평활 · 정규화와 필터 계수", () => {
  it("0·음수·숫자가 아니면 키가 없고 1 을 넘으면 1 로 자르며, 예전 정규 JSON 은 그대로다", () => {
    for (const value of [undefined, 0, -1, Number.NaN, "0.5"]) expect(studioBrushPressureSmoothingField(value)).toEqual({});
    expect(studioBrushPressureSmoothingField(2)).toEqual({ pressureSmoothing: 1 });
    expect(serializeStudioBrushDynamicsSettingsCanonical(preset)).not.toContain("pressureSmoothing");
    const settings = normalizeStudioBrushDynamicsSettings({ ...preset, pressureSmoothing: 0.5 });
    expect(settings.pressureSmoothing).toBe(0.5);
    expect(normalizeStudioBrushDynamicsSettings(settings)).toEqual(settings);
    expect(updateStudioBrushDynamicsPressureSmoothing(settings, 0)).not.toHaveProperty("pressureSmoothing");
    expect(updateStudioBrushDynamicsPressureSmoothing(preset, 0.25).pressureSmoothing).toBe(0.25);
  });

  it("꺼지면 계수 1, 켜면 거리(+1px)와 길이 양 × 100px 의 지수식이다", () => {
    expect(studioBrushPressureSmoothingAlpha(undefined, 40)).toBe(1);
    expect(studioBrushPressureSmoothingAlpha(0, 40)).toBe(1);
    expect(studioBrushPressureSmoothingAlpha(0.5, 49)).toBeCloseTo(1 - Math.exp(-1), 12);
    // 멈춘 채로도(거리 0) 샘플마다 조금씩 따라간다.
    expect(studioBrushPressureSmoothingAlpha(0.5, 0)).toBeCloseTo(1 - Math.exp(-1 / 50), 12);
    expect(studioBrushPressureSmoothingAlpha(0.5, Number.NaN)).toBeCloseTo(1 - Math.exp(-1 / 50), 12);
    expect(studioBrushPressureSmoothingAlpha(0.1, 200)).toBeGreaterThan(0.99);
  });

  it("점 순서대로 거른 필압은 첫 값이 같고 0~1 안에서 지그재그 폭이 줄며, 숫자가 아닌 필압은 대체 필압으로 본다", () => {
    const smoothed = smoothStudioBrushPressureSeries(POINTS, ZIGZAG, 0.5, 0.5);
    expect(smoothed[0]).toBe(0.2);
    expect(smoothed.every((value) => value >= 0 && value <= 1)).toBe(true);
    const swing = (values: readonly number[]) => Math.max(...values.slice(30)) - Math.min(...values.slice(30));
    expect(swing(smoothed)).toBeLessThan(swing(ZIGZAG) * 0.25);
    expect(smoothStudioBrushPressureSeries([0, 0, 0, 0], [Number.NaN, 2], 1, 0.4)[0]).toBe(0.4);
    const sample = { x: 10, y: 0, pressure: 0.9 };
    expect(smoothStudioBrushSamplePressure({ x: 0, y: 0, pressure: 0.2 }, sample, undefined)).toBe(sample);
    expect(smoothStudioBrushSamplePressure({ x: 0, y: 0, pressure: 0.2 }, sample, 0.5).pressure)
      .toBeCloseTo(smoothStudioBrushPressureSeries([0, 0, 10, 0], [0.2, 0.9], 0.5, 0.5)[1]!, 12);
  });
});

describe("필압 평활 · 계획", () => {
  const smoothedSettings = normalizeStudioBrushDynamicsSettings({ ...preset, seed: 5, pressureSmoothing: 0.5 });

  it("기본 프리셋 인과 적층 계획은 지그재그 필압의 dab 크기 흔들림을 줄인다", () => {
    const plan = (settings: ReturnType<typeof normalizeStudioBrushDynamicsSettings>) => {
      const planned = planStudioCausalDynamicBrushDepositsV2({ points: POINTS, pressures: ZIGZAG, settings, maximumDabs: 8192 });
      if (!planned.ok) throw new Error("expected a causal plan");
      return planned.dabs;
    };
    expect(smoothedSettings.depositPipeline).toMatch(/^causal-deposit/);
    const plain = plan(normalizeStudioBrushDynamicsSettings({ ...preset, seed: 5 }));
    const smoothed = plan(smoothedSettings);
    expect(sizeSpread(plain)).toBeGreaterThan(0.5);
    expect(sizeSpread(smoothed)).toBeLessThan(sizeSpread(plain) * 0.3);
  });

  it("실시간으로 나눠 덧붙여도 저장 뒤 한 번에 계획한 것과 같다(앞 샘플이 거른 필압을 들고 간다)", () => {
    const samples = ZIGZAG.map((pressure, index) => ({
      x: POINTS[index * 2]!, y: POINTS[index * 2 + 1]!, pressure, tangentialPressure: 0, speed: 0, tiltX: 0, tiltY: 0, twist: 0,
    }));
    const begun = beginStudioCausalDynamicBrushDepositV2(samples[0]!, smoothedSettings, 8192);
    if (!begun.ok) throw new Error("expected a tap");
    let state = begun.state;
    let live: StudioDynamicBrushDab[] = [begun.dab, ...(begun.extraDabs ?? [])];
    for (const chunk of [samples.slice(1, 4), samples.slice(4, 23), samples.slice(23)]) {
      const appended = appendStudioCausalDynamicBrushDepositsV2(state, chunk, smoothedSettings);
      if (!appended.ok) throw new Error("expected an append");
      live = appended.replaceInitialTap ? [...appended.dabs] : [...live, ...appended.dabs];
      state = appended.state;
    }
    const batch = planStudioCausalDynamicBrushDepositsV2({ points: POINTS, pressures: ZIGZAG, settings: smoothedSettings, maximumDabs: 8192 });
    if (!batch.ok) throw new Error("expected a causal plan");
    expect(live).toEqual(batch.dabs);
    // 앞 절반만 계획해도 앞부분 dab 은 바뀌지 않는다.
    const half = planStudioCausalDynamicBrushDepositsV2({
      points: POINTS.slice(0, COUNT), pressures: ZIGZAG.slice(0, COUNT / 2), settings: smoothedSettings, maximumDabs: 8192,
    });
    if (!half.ok) throw new Error("expected a causal plan");
    const settled = half.dabs.slice(0, -4);
    expect(settled).toEqual(batch.dabs.slice(0, settled.length));
  });

  it("일반 계획 경로(가져온 브러시 등)도 흔들림을 줄이고, 끄면 원래 계획과 같다", () => {
    const { depositPipeline: _pipeline, ...generic } = preset;
    const plan = (extra: { pressureSmoothing?: number }) => planStudioDynamicBrush({
      points: POINTS, pressures: ZIGZAG, baseWidth: 8, baseOpacity: 1, seed: 3, settings: { ...generic, ...extra },
    }).dabs;
    const plain = plan({});
    expect(plan({ pressureSmoothing: 0 })).toEqual(plain);
    expect(sizeSpread(plain)).toBeGreaterThan(0.5);
    expect(sizeSpread(plan({ pressureSmoothing: 0.5 }))).toBeLessThan(sizeSpread(plain) * 0.3);
  });
});
