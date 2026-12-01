/**
 * 브러시 보조색 섞기·획마다 색 변화(CSP 고급 설정)가 실제 획 색에 들어가는지 본다.
 *
 * 계획(planStudioDynamicBrush)은 획 색을 모르므로 색과 무관한 값만 dab 에 둔다: 보조색으로 섞을 비율 subColorMix(필압·속도·기울기
 * 입력원, 반전·곡선·최대 혼합량)와 한 획 전체의 HSV 이동 strokeColorShift(획 시드). 색 해석(resolveNormalizedStudioBrushDabColor)이
 * 실제 획 색과 브러시 두 번째 색(없으면 흰색)으로 섞고, 캔버스 마크·SVG 내보내기·라이브 테스트 패드가 같은 함수를 쓴다. 기본
 * 프리셋의 인과 적층 계획(causal-deposit)도 dab 마다 자기 입력 표본으로 같은 값을 둔다(접두 안정).
 * 예전에는 계획이 전경색을 받지 못해 [24, 24, 24]·[220, 96, 64] 로 만든 rgbTint 를 어느 렌더도 읽지 않아 두 설정이 획을 바꾸지 않았다.
 */
import { describe, expect, it } from "vitest";

import { planStudioCausalDynamicBrushDepositsV2 } from "../studio-causal-dynamic-brush-deposit-v2";
import {
  planStudioDynamicBrushCoverageMarks,
} from "../studio-dynamic-brush-coverage-renderer";
import {
  exportPageToSvg,
  type SvgExportEl,
} from "../export/studio-svg-export";
import {
  normalizeStudioBrushDynamicsSettings,
  planStudioDynamicBrush,
  serializeStudioBrushDynamicsSettingsCanonical,
  studioBrushDynamicsPresetSettings,
  type StudioDynamicBrushDab,
} from "./studio-brush-dynamics";
import {
  applyStudioBrushDabStrokeColor,
  normalizeStudioBrushColorDynamicsSettings,
  resolveNormalizedStudioBrushDabColor,
} from "./studio-brush-material-dynamics";
import {
  DEFAULT_STUDIO_CSP_BRUSH_EXTENSIONS,
  studioStrokeColorShift,
  type StudioStrokeColorAndScaleConfig,
} from "./studio-brush-stroke-color-dynamics";

const rgb = (hex: string): number[] => [1, 3, 5].map((start) => Number.parseInt(hex.slice(start, start + 2), 16));

function strokeColor(over: Partial<StudioStrokeColorAndScaleConfig>) {
  return {
    cspBrushExtensions: {
      ...DEFAULT_STUDIO_CSP_BRUSH_EXTENSIONS,
      strokeColorAndScale: { ...DEFAULT_STUDIO_CSP_BRUSH_EXTENSIONS.strokeColorAndScale, ...over },
    },
  };
}

function plan(over: Partial<StudioStrokeColorAndScaleConfig>, extra: Partial<Parameters<typeof planStudioDynamicBrush>[0]> = {}) {
  return planStudioDynamicBrush({
    points: [0, 0, 40, 0, 80, 0],
    pressures: [0.1, 0.5, 1],
    baseWidth: 8,
    baseOpacity: 1,
    seed: 11,
    settings: strokeColor(over),
    ...extra,
  });
}

function dab(overrides: Partial<StudioDynamicBrushDab> = {}): StudioDynamicBrushDab {
  return {
    index: 0, progress: 0, sourceX: 10, sourceY: 20, x: 10, y: 20, size: 16, opacity: 0.5, flow: 0.4, spacing: 4, scatter: 0,
    angle: 0, roundness: 1, ...overrides,
  };
}

describe("브러시 dab 색 · 보조색 섞기·획 HSV 이동 적용", () => {
  it("값이 없으면 획 색 문자열을 그대로 돌려주고, 섞음 비율만큼 두 번째 색(없으면 흰색)으로 섞는다", () => {
    expect(applyStudioBrushDabStrokeColor("#2468ac", undefined, null)).toBe("#2468ac");
    expect(applyStudioBrushDabStrokeColor("#2468AC", {}, "#000000")).toBe("#2468AC");
    expect(applyStudioBrushDabStrokeColor("#2468ac", { subColorMix: 0 }, "#000000")).toBe("#2468ac");
    expect(rgb(applyStudioBrushDabStrokeColor("#204060", { subColorMix: 0.5 }, "#a0c0e0"))).toEqual([0x60, 0x80, 0xa0]);
    expect(rgb(applyStudioBrushDabStrokeColor("#000000", { subColorMix: 0.5 }, null))).toEqual([128, 128, 128]);
    expect(applyStudioBrushDabStrokeColor("#123456", { subColorMix: 1 }, "#fedcba")).toBe("#fedcba");
    expect(applyStudioBrushDabStrokeColor("#123456", { subColorMix: 3 }, "#fedcba")).toBe("#fedcba");
  });

  it("획 HSV 이동은 색조를 돌리고 채도·명도를 0~1 로 자른다", () => {
    expect(applyStudioBrushDabStrokeColor("#ff0000", { strokeColorShift: [120, 0, 0] }, null)).toBe("#00ff00");
    expect(applyStudioBrushDabStrokeColor("#ff0000", { strokeColorShift: [-120, 0, 0] }, null)).toBe("#0000ff");
    expect(applyStudioBrushDabStrokeColor("#ff0000", { strokeColorShift: [0, -1, 0] }, null)).toBe("#ffffff");
    expect(applyStudioBrushDabStrokeColor("#808080", { strokeColorShift: [0, 0, -2] }, null)).toBe("#000000");
    // 섞기 → 이동 순서: 검정 + 흰색 50% = 회색, 명도 +0.25 → #c0c0c0 근처.
    const both = rgb(applyStudioBrushDabStrokeColor("#000000", { subColorMix: 0.5, strokeColorShift: [0, 0, 0.25] }, null));
    for (const channel of both) expect(Math.abs(channel - 191)).toBeLessThanOrEqual(1);
  });

  it("색 해석은 dab 값을 먼저 걸고, 색 동역학(색조 흔들기)이 켜져 있으면 그 위에 건다", () => {
    const off = normalizeStudioBrushColorDynamicsSettings({});
    expect(resolveNormalizedStudioBrushDabColor("#336699", 3, 7, off)).toBe("#336699");
    expect(resolveNormalizedStudioBrushDabColor("#336699", 3, 7, off, { subColorMix: 1 })).toBe("#ffffff");
    const second = normalizeStudioBrushColorDynamicsSettings({ backgroundColor: "#ff0000" });
    expect(resolveNormalizedStudioBrushDabColor("#336699", 3, 7, second, { subColorMix: 1 })).toBe("#ff0000");
    const jitter = normalizeStudioBrushColorDynamicsSettings({ hueJitter: 40 });
    const plain = resolveNormalizedStudioBrushDabColor("#336699", 3, 7, jitter);
    const mixed = resolveNormalizedStudioBrushDabColor("#336699", 3, 7, jitter, { subColorMix: 0.6 });
    expect(mixed).not.toBe(plain);
    expect(rgb(mixed).reduce((sum, value) => sum + value, 0)).toBeGreaterThan(rgb(plain).reduce((sum, value) => sum + value, 0));
  });
});

describe("브러시 동역학 정규화 · CSP 확장 보존", () => {
  it("항등이 아닌 CSP 확장은 정규화·정규 JSON 에 남고, 항등이거나 없으면 정규 JSON 이 그대로다", () => {
    const active = normalizeStudioBrushDynamicsSettings(strokeColor({ subColorMixSource: "tilt", subColorMaxMix: 0.4 }));
    expect(active.cspBrushExtensions?.strokeColorAndScale.subColorMixSource).toBe("tilt");
    expect(normalizeStudioBrushDynamicsSettings(active)).toEqual(active);
    expect(serializeStudioBrushDynamicsSettingsCanonical(active)).toContain("cspBrushExtensions");
    const identity = normalizeStudioBrushDynamicsSettings(strokeColor({}));
    expect(identity.cspBrushExtensions).toBeUndefined();
    expect(serializeStudioBrushDynamicsSettingsCanonical(strokeColor({}))).toBe(serializeStudioBrushDynamicsSettingsCanonical({}));
    expect(normalizeStudioBrushDynamicsSettings({ cspBrushExtensions: "broken" }).cspBrushExtensions).toBeUndefined();
    const taper = normalizeStudioBrushDynamicsSettings({
      cspBrushExtensions: { ...DEFAULT_STUDIO_CSP_BRUSH_EXTENSIONS, sharpCorner: { ...DEFAULT_STUDIO_CSP_BRUSH_EXTENSIONS.sharpCorner, enabled: true } },
    });
    expect(taper.cspBrushExtensions?.sharpCorner.enabled).toBe(true);
  });
});

describe("브러시 계획 · 보조색 섞음 비율과 획 HSV 이동", () => {
  it("꺼져 있으면 dab 에 아무 값도 두지 않는다", () => {
    const baseline = plan({});
    expect(baseline.dabs.length).toBeGreaterThan(3);
    for (const entry of baseline.dabs) {
      expect(entry.subColorMix).toBeUndefined();
      expect(entry.strokeColorShift).toBeUndefined();
    }
    expect(plan({ perStrokeColorJitter: true }).dabs.every((entry) => entry.strokeColorShift === undefined)).toBe(true);
    expect(plan({ subColorMixSource: "pressure", subColorMaxMix: 0 }).dabs.every((entry) => entry.subColorMix === undefined)).toBe(true);
  });

  it("필압 입력원은 필압이 셀수록 많이 섞고, 반전·곡선·최대 혼합량을 따른다", () => {
    const pressure = plan({ subColorMixSource: "pressure", subColorMaxMix: 1 }).dabs;
    const mixes = pressure.map((entry) => entry.subColorMix ?? 0);
    for (let index = 1; index < mixes.length; index += 1) expect(mixes[index]!).toBeGreaterThanOrEqual(mixes[index - 1]! - 1e-9);
    expect(mixes[0]!).toBeLessThan(0.2);
    expect(mixes.at(-1)!).toBeGreaterThan(0.95);
    const inverted = plan({ subColorMixSource: "pressure", subColorMaxMix: 1, subColorInvert: true }).dabs;
    expect(inverted[0]!.subColorMix!).toBeGreaterThan(0.85);
    expect(inverted.at(-1)!.subColorMix ?? 0).toBeLessThan(0.05);
    const half = plan({ subColorMixSource: "pressure", subColorMaxMix: 0.5 }).dabs;
    expect(half.at(-1)!.subColorMix!).toBeCloseTo(mixes.at(-1)! / 2, 6);
    const curved = plan({ subColorMixSource: "pressure", subColorMaxMix: 1, subColorCurve: 2 }).dabs;
    const middle = Math.floor(curved.length / 2);
    expect(curved[middle]!.subColorMix!).toBeCloseTo(mixes[middle]! ** 2, 6);
  });

  it("속도·기울기 입력원은 그 입력으로 섞는다", () => {
    const speed = plan({ subColorMixSource: "speed", subColorMaxMix: 1 }, { speeds: [0, 0, 0] }).dabs;
    expect(speed.every((entry) => entry.subColorMix === undefined)).toBe(true);
    const fast = plan({ subColorMixSource: "speed", subColorMaxMix: 1 }, { speeds: [100, 100, 100] }).dabs;
    expect(fast.every((entry) => (entry.subColorMix ?? 0) > 0.5)).toBe(true);
    const tilt = plan({ subColorMixSource: "tilt", subColorMaxMix: 1 }, { tiltXs: [0, 45, 90], tiltYs: [0, 0, 0] }).dabs;
    expect(tilt[0]!.subColorMix ?? 0).toBeLessThan(0.05);
    expect(tilt.at(-1)!.subColorMix!).toBeGreaterThan(0.95);
  });

  it("획 HSV 이동은 한 획 안에서 같고 시드마다 다르며 폭 안에 있다", () => {
    const config = { perStrokeColorJitter: true, strokeHueJitterDeg: 30, strokeSaturationJitter: 0.2, strokeValueJitter: 0.1 };
    const first = plan(config).dabs, other = plan(config, { seed: 12 }).dabs;
    const shift = first[0]!.strokeColorShift!;
    expect(shift).toHaveLength(3);
    for (const entry of first) expect(entry.strokeColorShift).toEqual(shift);
    expect(other[0]!.strokeColorShift).not.toEqual(shift);
    expect(Math.abs(shift[0])).toBeLessThanOrEqual(30);
    expect(Math.abs(shift[1])).toBeLessThanOrEqual(0.2);
    expect(Math.abs(shift[2])).toBeLessThanOrEqual(0.1);
  });
});

describe("인과 적층 계획(기본 프리셋) · 보조색 섞음 비율과 획 HSV 이동", () => {
  const preset = studioBrushDynamicsPresetSettings("ink-particle");
  const color = { subColorMixSource: "pressure" as const, subColorMaxMix: 1, perStrokeColorJitter: true, strokeHueJitterDeg: 20 };
  const settings = normalizeStudioBrushDynamicsSettings({ ...preset, seed: 77, ...strokeColor(color) });
  const points = [0, 0, 40, 0, 80, 0, 120, 0], pressures = [0.1, 0.4, 0.7, 1];
  const causal = (count: number, dynamics = settings) => {
    const planned = planStudioCausalDynamicBrushDepositsV2({
      points: points.slice(0, count * 2), pressures: pressures.slice(0, count), settings: dynamics, maximumDabs: 4096,
    });
    if (!planned.ok) throw new Error("expected a causal plan");
    return planned.dabs;
  };

  it("기본 프리셋은 인과 적층 파이프라인이고, dab 마다 필압 섞음 비율과 한 획의 HSV 이동을 둔다", () => {
    expect(settings.depositPipeline).toBe(preset.depositPipeline);
    expect(settings.depositPipeline).toMatch(/^causal-deposit/);
    const dabs = causal(4);
    expect(dabs.length).toBeGreaterThan(10);
    const mixes = dabs.map((entry) => entry.subColorMix ?? 0);
    expect(mixes[0]!).toBeLessThan(0.2);
    expect(mixes.at(-1)!).toBeGreaterThan(0.95);
    const shift = studioStrokeColorShift(settings.cspBrushExtensions!.strokeColorAndScale, settings.seed);
    for (const entry of dabs) expect(entry.strokeColorShift).toEqual(shift);
  });

  it("앞부분만 계획해도 같은 dab 의 값이 같고(접두 안정), CSP 설정이 없으면 키가 생기지 않는다", () => {
    const full = causal(4), prefix = causal(3);
    for (const entry of prefix) {
      const same = full.find((candidate) => candidate.index === entry.index)!;
      expect([entry.subColorMix, entry.strokeColorShift]).toEqual([same.subColorMix, same.strokeColorShift]);
    }
    const plain = causal(4, normalizeStudioBrushDynamicsSettings({ ...preset, seed: 77 }));
    expect(plain.some((entry) => "subColorMix" in entry || "strokeColorShift" in entry)).toBe(false);
  });

  it("기본 프리셋 SVG 내보내기도 필압 보조색 섞기로 높은 필압 쪽이 흰색에 가깝다", () => {
    const element: SvgExportEl = {
      id: "causal-sub-color", type: "draw", kind: "freehand", brush: "ink-particle", points: [10, 20, 120, 22], pressures: [0.05, 1],
      stroke: "#102030", strokeWidth: 10,
      brushDynamics: normalizeStudioBrushDynamicsSettings({ ...preset, ...strokeColor({ subColorMixSource: "pressure", subColorMaxMix: 1 }) }),
    };
    const svg = exportPageToSvg({ width: 200, height: 60, bg: "#ffffff", elements: [element] }).svg;
    const colors = Array.from(svg.matchAll(/(?:fill|color)="(#[0-9a-f]{6})"/g), (match) => match[1]!).filter((value) => value !== "#ffffff");
    const sums = colors.map((value) => rgb(value).reduce((sum, channel) => sum + channel, 0));
    expect(new Set(colors).size).toBeGreaterThan(3);
    expect(Math.max(...sums)).toBeGreaterThan(rgb("#102030").reduce((sum, channel) => sum + channel, 0) + 300);
  });
});

describe("브러시 렌더 · 캔버스 마크와 SVG 내보내기가 dab 색 값을 쓴다", () => {
  const dynamics = normalizeStudioBrushDynamicsSettings({ taper: { enabled: false }, tip: { shape: "round", softness: 0.2 } });

  it("커버리지 마크 색은 dab 의 보조색 섞음 비율만큼 흰색 쪽으로 가고, 값이 없으면 획 색 그대로다", () => {
    const marks = (entries: StudioDynamicBrushDab[]) => {
      const result = planStudioDynamicBrushCoverageMarks({
        dabVariations: [entries], dynamics, dynamicSeed: 5, stroke: "#204060", stampGrid: 3, markBudget: 1_000,
      });
      if (!result.ok) throw new Error("expected marks");
      return result.marks;
    };
    expect(new Set(marks([dab({ index: 0 }), dab({ index: 1, x: 20 })]).map(({ color }) => color))).toEqual(new Set(["#204060"]));
    const mixed = marks([dab({ index: 0, subColorMix: 0.25 }), dab({ index: 1, x: 20, subColorMix: 1 })]);
    expect(new Set(mixed.map(({ color }) => color))).toEqual(new Set(["#587088", "#ffffff"]));
    const shifted = marks([dab({ index: 0, strokeColorShift: [180, 0, 0] })]);
    expect(shifted.every(({ color }) => color === "#604020")).toBe(true);
  });

  it("SVG 내보내기도 일반 계획 경로의 필압 보조색 섞기로 높은 필압 쪽이 흰색에 가깝다", () => {
    // 기본 프리셋의 인과 적층 파이프라인(causal-deposit-v4)은 아직 CSP 확장을 계획하지 않아, 그 핀이 없는 설정(가져온 브러시와 같은
    // 일반 계획 경로)으로 본다.
    const { depositPipeline: _pipeline, ...preset } = studioBrushDynamicsPresetSettings("ink-particle");
    const base = normalizeStudioBrushDynamicsSettings({
      ...preset,
      taper: { enabled: false },
      tip: { shape: "round", softness: 0.1 },
      ...strokeColor({ subColorMixSource: "pressure", subColorMaxMix: 1 }),
    });
    expect(base.depositPipeline).toBeUndefined();
    const element: SvgExportEl = {
      id: "sub-color", type: "draw", kind: "freehand", brush: "ink-particle", points: [10, 20, 120, 22], pressures: [0.05, 1],
      stroke: "#102030", strokeWidth: 10, brushDynamics: base,
    };
    const svg = exportPageToSvg({ width: 200, height: 60, bg: "#ffffff", elements: [element] }).svg;
    const colors = Array.from(svg.matchAll(/(?:fill|color)="(#[0-9a-f]{6})"/g), (match) => match[1]!).filter((color) => color !== "#ffffff");
    const sums = colors.map((color) => rgb(color).reduce((sum, value) => sum + value, 0));
    expect(colors.length).toBeGreaterThan(3);
    expect(Math.max(...sums)).toBeGreaterThan(rgb("#102030").reduce((sum, value) => sum + value, 0) + 300);
    expect(new Set(colors).size).toBeGreaterThan(3);
  });
});
