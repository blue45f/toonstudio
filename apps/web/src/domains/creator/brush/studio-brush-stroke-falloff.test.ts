/**
 * 획 진행 감쇠(Procreate Brush Studio › Stroke path › Fall Off)가 획 불투명도에 들어가는지 본다.
 *
 * 핸드북 공개 문구: 획을 완전한 불투명도로 시작해 갈수록 흐리게 하고, 끄면 흐려지지 않으며, 끝까지 올리면 빠르게 보이지 않게 된다.
 * 이 구현은 불투명도가 획 길이 4096·(1 − 양)² + 16 문서 px 마다 반으로 준다고 읽는다. 걸어간 거리만 보므로 그리는 중 앞부분 dab 이
 * 바뀌지 않고, 크기·위치·간격은 그대로다.
 */
import { describe, expect, it } from "vitest";

import { planStudioCausalDynamicBrushDepositsV2 } from "../studio-causal-dynamic-brush-deposit-v2";
import { exportPageToSvg, type SvgExportEl } from "../export/studio-svg-export";
import {
  normalizeStudioBrushDynamicsSettings,
  planStudioDynamicBrush,
  serializeStudioBrushDynamicsSettingsCanonical,
  studioBrushDynamicsPresetSettings,
} from "./studio-brush-dynamics";
import { updateStudioBrushDynamicsStrokeFalloff } from "./studio-brush-dynamics-editor";
import { studioBrushStrokeFalloffField, studioBrushStrokeFalloffOpacity } from "./studio-brush-stroke-falloff";

const preset = studioBrushDynamicsPresetSettings("ink-particle");

describe("획 진행 감쇠 · 정규화와 곱", () => {
  it("0·음수·숫자가 아니면 키가 없고 1 을 넘으면 1 로 자르며, 예전 정규 JSON 은 그대로다", () => {
    for (const value of [undefined, 0, -1, Number.NaN, "0.5"]) expect(studioBrushStrokeFalloffField(value)).toEqual({});
    expect(studioBrushStrokeFalloffField(2)).toEqual({ strokeFalloff: 1 });
    expect(serializeStudioBrushDynamicsSettingsCanonical(preset)).not.toContain("strokeFalloff");
    const settings = normalizeStudioBrushDynamicsSettings({ ...preset, strokeFalloff: 0.5 });
    expect(settings.strokeFalloff).toBe(0.5);
    expect(normalizeStudioBrushDynamicsSettings(settings)).toEqual(settings);
    expect(updateStudioBrushDynamicsStrokeFalloff(settings, 0)).not.toHaveProperty("strokeFalloff");
    expect(updateStudioBrushDynamicsStrokeFalloff(preset, 0.25).strokeFalloff).toBe(0.25);
  });

  it("거리 0 에서 1, 반감 거리마다 반이고, 꺼지면 정확히 1 이다", () => {
    expect(studioBrushStrokeFalloffOpacity(undefined, 500)).toBe(1);
    expect(studioBrushStrokeFalloffOpacity(0.5, 0)).toBe(1);
    // 양 0.5 의 반감 거리는 4096·0.25 + 16 = 1040 px.
    expect(studioBrushStrokeFalloffOpacity(0.5, 1040)).toBeCloseTo(0.5, 12);
    expect(studioBrushStrokeFalloffOpacity(0.5, 2080)).toBeCloseTo(0.25, 12);
    // 끝까지 올리면 짧은 획 안에서 보이지 않게 되고, 아주 약하면 긴 획도 거의 그대로다.
    expect(studioBrushStrokeFalloffOpacity(1, 160)).toBeLessThan(0.001);
    expect(studioBrushStrokeFalloffOpacity(0.01, 400)).toBeGreaterThan(0.93);
  });
});

describe("획 진행 감쇠 · 계획과 내보내기", () => {
  const points = [0, 0, 200, 0, 400, 0, 600, 0], pressures = [1, 1, 1, 1];
  const causal = (count: number, settings: ReturnType<typeof normalizeStudioBrushDynamicsSettings>) => {
    const planned = planStudioCausalDynamicBrushDepositsV2({
      points: points.slice(0, count * 2), pressures: pressures.slice(0, count), settings, maximumDabs: 8192,
    });
    if (!planned.ok) throw new Error("expected a causal plan");
    return planned.dabs;
  };

  it("기본 프리셋 인과 적층 계획은 걸어간 거리만큼 불투명도만 낮추고, 앞부분만 계획해도 같다", () => {
    const plain = causal(4, normalizeStudioBrushDynamicsSettings({ ...preset, seed: 9 }));
    const faded = normalizeStudioBrushDynamicsSettings({ ...preset, seed: 9, strokeFalloff: 0.5 });
    const full = causal(4, faded);
    expect(faded.depositPipeline).toMatch(/^causal-deposit/);
    expect(full.map(({ index, x, y, size }) => [index, x, y, size])).toEqual(plain.map(({ index, x, y, size }) => [index, x, y, size]));
    for (const [position, dab] of full.entries()) {
      const expected = plain[position]!.opacity * studioBrushStrokeFalloffOpacity(0.5, dab.distanceFromStrokeStart ?? 0);
      expect(dab.opacity).toBeCloseTo(expected, 12);
    }
    expect(full.at(-1)!.opacity).toBeLessThan(plain.at(-1)!.opacity * 0.75);
    for (const dab of causal(3, faded)) {
      expect(dab.opacity).toBe(full.find((candidate) => candidate.index === dab.index)!.opacity);
    }
  });

  it("일반 계획 경로(가져온 브러시 등)도 같은 식으로 흐려지고 크기·위치는 그대로다", () => {
    const { depositPipeline: _pipeline, ...generic } = preset;
    const plan = (extra: { strokeFalloff?: number }) => planStudioDynamicBrush({
      points: [0, 0, 300, 0, 600, 0], pressures: [1, 1, 1], baseWidth: 8, baseOpacity: 1, seed: 3, settings: { ...generic, ...extra },
    }).dabs;
    const plain = plan({}), faded = plan({ strokeFalloff: 0.5 });
    expect(faded.map(({ x, y, size }) => [x, y, size])).toEqual(plain.map(({ x, y, size }) => [x, y, size]));
    for (const [position, dab] of faded.entries()) {
      const expected = plain[position]!.opacity * studioBrushStrokeFalloffOpacity(0.5, dab.distanceFromStrokeStart ?? 0);
      expect(dab.opacity).toBeCloseTo(expected, 12);
    }
    expect(faded.at(-1)!.opacity).toBeLessThan(plain.at(-1)!.opacity * 0.75);
  });

  it("SVG 내보내기도 감쇠한 획의 불투명도 합이 작다", () => {
    const svgOpacity = (strokeFalloff?: number) => {
      const element: SvgExportEl = {
        id: "fall-off", type: "draw", kind: "freehand", brush: "ink-particle", points: [10, 20, 590, 22], pressures: [1, 1],
        stroke: "#203040", strokeWidth: 10,
        brushDynamics: normalizeStudioBrushDynamicsSettings({ ...preset, ...(strokeFalloff ? { strokeFalloff } : {}) }),
      };
      const svg = exportPageToSvg({ width: 600, height: 60, bg: "#ffffff", elements: [element] }).svg;
      return Array.from(svg.matchAll(/ opacity="([0-9.]+)"/g), (match) => Number(match[1])).reduce((sum, value) => sum + value, 0);
    };
    const plain = svgOpacity();
    expect(plain).toBeGreaterThan(1);
    expect(svgOpacity(0.5)).toBeLessThan(plain * 0.9);
  });
});
