/**
 * 획마다 보조색 무작위(Procreate Brush Studio › Color dynamics › Stroke color jitter › Secondary color) 시험.
 *
 * 핸드북 공개 문구: "획마다 기본(Primary) 색과 보조(Secondary) 색 사이의 무작위 색이 된다". 이 구현은 획 시드 하나로 0~양 사이
 * 비율을 정해 그 획의 모든 dab 에 같은 보조색 섞기 값(`subColorMix`)으로 싣고, 렌더러가 기본 색에서 브러시의 두 번째 색(없으면
 * 흰색) 쪽으로 섞는다고 읽는다. 끄면(기본) 키가 없고 dab 에 색 필드가 생기지 않는다.
 */
import { describe, expect, it } from "vitest";

import { planStudioCausalDynamicBrushDepositsV2 } from "../studio-causal-dynamic-brush-deposit-v2";
import {
  normalizeStudioBrushDynamicsSettings,
  planStudioDynamicBrush,
  serializeStudioBrushDynamicsSettingsCanonical,
  studioBrushDynamicsPresetSettings,
} from "./studio-brush-dynamics";
import { studioBrushStrokeSecondaryJitterField, studioBrushStrokeSecondaryMix } from "./studio-brush-input-color-dynamics";
import {
  normalizeStudioBrushColorDynamicsSettings,
  resolveNormalizedStudioBrushDabColor,
} from "./studio-brush-material-dynamics";
import { studioDabColorFields } from "./studio-brush-stroke-color-dynamics";

const preset = studioBrushDynamicsPresetSettings("ink-particle");
const POINTS = [0, 0, 120, 0, 240, 0];
const PRESSURES = [1, 1, 1];

describe("획마다 보조색 무작위 · 정규화와 비율", () => {
  it("0·음수·숫자가 아니면 키가 없고 1 을 넘으면 1 로 자르며, 예전 정규 JSON 은 그대로다", () => {
    for (const value of [undefined, 0, -1, Number.NaN, "0.5"]) expect(studioBrushStrokeSecondaryJitterField(value)).toEqual({});
    expect(studioBrushStrokeSecondaryJitterField(2)).toEqual({ strokeSecondaryJitter: 1 });
    expect(serializeStudioBrushDynamicsSettingsCanonical(preset)).not.toContain("strokeSecondaryJitter");
    const color = normalizeStudioBrushColorDynamicsSettings({ strokeSecondaryJitter: 0.6 });
    expect(color.strokeSecondaryJitter).toBe(0.6);
    expect(normalizeStudioBrushColorDynamicsSettings(color)).toEqual(color);
  });

  it("비율은 획 시드로만 정해지고 0~양 사이에 고르게 퍼진다", () => {
    expect(studioBrushStrokeSecondaryMix(undefined, 7)).toBe(0);
    expect(studioBrushStrokeSecondaryMix(0.5, 7)).toBe(studioBrushStrokeSecondaryMix(0.5, 7));
    const mixes = Array.from({ length: 2000 }, (_, seed) => studioBrushStrokeSecondaryMix(0.5, seed + 1));
    expect(Math.min(...mixes)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...mixes)).toBeLessThan(0.5);
    const mean = mixes.reduce((sum, value) => sum + value, 0) / mixes.length;
    expect(mean).toBeGreaterThan(0.23);
    expect(mean).toBeLessThan(0.27);
    // 다섯 칸으로 나눈 비율이 고르다(칸마다 약 20%).
    for (let bucket = 0; bucket < 5; bucket += 1) {
      const share = mixes.filter((value) => Math.floor(value / 0.1) === bucket).length / mixes.length;
      expect(share).toBeGreaterThan(0.16);
      expect(share).toBeLessThan(0.24);
    }
  });

  it("dab 색은 기본 색과 브러시의 두 번째 색 사이이고, 입력 보조색과는 큰 값을 쓴다", () => {
    const colorDynamics = normalizeStudioBrushColorDynamicsSettings({ strokeSecondaryJitter: 1, backgroundColor: "#ffffff" });
    const sample = { pressure: 0.5, speed: 0, tiltX: 0, tiltY: 0 };
    const fields = studioDabColorFields({ seed: 3, maxSpeed: 4, colorDynamics }, sample);
    expect(fields.subColorMix).toBe(studioBrushStrokeSecondaryMix(1, 3));
    const mixed = resolveNormalizedStudioBrushDabColor("#000000", 0, 3, colorDynamics, fields);
    const gray = Number.parseInt(mixed.slice(1, 3), 16);
    expect(gray).toBe(Math.round(255 * studioBrushStrokeSecondaryMix(1, 3)));
    const withInput = normalizeStudioBrushColorDynamicsSettings({ strokeSecondaryJitter: 0.01, inputColor: { pressure: { secondary: 1 } } });
    expect(studioDabColorFields({ seed: 3, maxSpeed: 4, colorDynamics: withInput }, { ...sample, pressure: 1 }).subColorMix).toBe(1);
    expect(studioDabColorFields({ seed: 3, maxSpeed: 4, colorDynamics: normalizeStudioBrushColorDynamicsSettings({}) }, sample))
      .toEqual({});
  });
});

describe("획마다 보조색 무작위 · 계획", () => {
  it("기본 프리셋 인과 적층 계획은 한 획의 모든 dab 에 같은 비율을 싣고, 시드가 다르면 비율이 다르다", () => {
    const plan = (seed: number, strokeSecondaryJitter?: number) => {
      const settings = normalizeStudioBrushDynamicsSettings({
        ...preset, seed, colorDynamics: { ...preset.colorDynamics, ...(strokeSecondaryJitter ? { strokeSecondaryJitter } : {}) },
      });
      const planned = planStudioCausalDynamicBrushDepositsV2({ points: POINTS, pressures: PRESSURES, settings, maximumDabs: 8192 });
      if (!planned.ok) throw new Error("expected a causal plan");
      return planned.dabs;
    };
    const first = plan(11, 0.8), second = plan(12, 0.8);
    expect(first.length).toBeGreaterThan(4);
    expect(new Set(first.map((dab) => dab.subColorMix)).size).toBe(1);
    expect(first[0]!.subColorMix).toBe(studioBrushStrokeSecondaryMix(0.8, 11));
    expect(second[0]!.subColorMix).not.toBe(first[0]!.subColorMix);
    expect(plan(11).every((dab) => dab.subColorMix === undefined)).toBe(true);
  });

  it("일반 계획 경로(가져온 브러시 등)도 같은 비율을 싣고 위치·크기는 그대로다", () => {
    const { depositPipeline: _pipeline, ...generic } = preset;
    const plan = (strokeSecondaryJitter?: number) => planStudioDynamicBrush({
      points: POINTS, pressures: PRESSURES, baseWidth: 8, baseOpacity: 1, seed: 21,
      settings: { ...generic, colorDynamics: { ...generic.colorDynamics, ...(strokeSecondaryJitter ? { strokeSecondaryJitter } : {}) } },
    }).dabs;
    const plain = plan(), jittered = plan(0.8);
    expect(jittered.map(({ x, y, size }) => [x, y, size])).toEqual(plain.map(({ x, y, size }) => [x, y, size]));
    expect(new Set(jittered.map((dab) => dab.subColorMix)).size).toBe(1);
    expect(jittered[0]!.subColorMix).toBe(studioBrushStrokeSecondaryMix(0.8, 21));
    expect(plain.every((dab) => dab.subColorMix === undefined)).toBe(true);
  });
});
