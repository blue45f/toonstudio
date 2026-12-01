/**
 * 펜 입력 → 색(Procreate Brush Studio › Color Pressure · Color Tilt · Color barrel roll)이 획 색에 들어가는지 본다.
 *
 * 핸드북 공개 문구: 필압 채도 100% 는 "흰색에서 완전히 채도 높은 색으로", 필압 밝기 100% 는 "흰색에서 검정으로"(약한 → 센 필압),
 * 색조 100% 는 색상환 전체를 지나고, 보조색은 기본 색에서 보조색으로 옮겨 간다. 이 구현은 양 ±1 이 입력 범위에서 색조 360°·채도와
 * 밝기 두 단위를 쓸고(밝기는 흰색·검정 쪽으로 섞기), 필압은 0.5 에서, 기울기·회전은 펜을 세웠을 때 고른 색 그대로라고 읽는다.
 * 양수는 입력이 커질수록 속성을 올리므로 핸드북의 "흰색에서 검정으로" 는 밝기 −100% 다.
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
import { studioBrushInputColorField, studioBrushInputColorShift } from "./studio-brush-input-color-dynamics";
import {
  normalizeStudioBrushColorDynamicsSettings,
  resolveNormalizedStudioBrushDabColor,
} from "./studio-brush-material-dynamics";
import { studioDabColorFields } from "./studio-brush-stroke-color-dynamics";

const upright = { tiltX: 0, tiltY: 0 };
const plainColor = normalizeStudioBrushColorDynamicsSettings({});

/** 펜 입력 설정과 한 표본으로 dab 색 값을 만들고 실제 색으로 푼다. */
function colorAt(
  strokeColor: string,
  inputColor: unknown,
  sample: { pressure: number; tiltX?: number; tiltY?: number; twist?: number },
  backgroundColor: string | null = null,
): string {
  const colorDynamics = normalizeStudioBrushColorDynamicsSettings({ inputColor, backgroundColor });
  const fields = studioDabColorFields({ seed: 1, maxSpeed: 4, colorDynamics }, { speed: 0, ...upright, ...sample });
  return resolveNormalizedStudioBrushDabColor(strokeColor, 0, 1, colorDynamics, fields);
}

describe("펜 입력 → 색 · 정규화", () => {
  it("값이 없거나 모두 0 이면 키가 없어 예전 정규 JSON 과 같다", () => {
    expect(plainColor).not.toHaveProperty("inputColor");
    expect(normalizeStudioBrushColorDynamicsSettings({ inputColor: { pressure: { hue: 0 }, tilt: {} } })).not.toHaveProperty("inputColor");
    const preset = studioBrushDynamicsPresetSettings("ink-particle");
    expect(serializeStudioBrushDynamicsSettingsCanonical(preset)).not.toContain("inputColor");
  });

  it("범위를 자르고 숫자가 아니거나 0 인 값·모르는 입력과 채널은 버리며, 다시 정규화해도 같다", () => {
    const field = studioBrushInputColorField({
      pressure: { hue: 3, saturation: -2, lightness: Number.NaN, secondary: -0.5, extra: 1 },
      tilt: { secondary: 0.4, lightness: "0.2" },
      twist: { hue: -0 },
      speed: { hue: 1 },
    });
    expect(field).toEqual({ inputColor: { pressure: { hue: 1, saturation: -1 }, tilt: { secondary: 0.4 } } });
    expect(studioBrushInputColorField(field.inputColor)).toEqual(field);
    const settings = normalizeStudioBrushDynamicsSettings({ colorDynamics: { inputColor: { tilt: { hue: 0.25 } } } });
    expect(settings.colorDynamics.inputColor).toEqual({ tilt: { hue: 0.25 } });
    expect(normalizeStudioBrushDynamicsSettings(settings)).toEqual(settings);
    expect(serializeStudioBrushDynamicsSettingsCanonical(settings)).toContain('"inputColor":{"tilt":{"hue":0.25}}');
  });
});

describe("펜 입력 → 색 · 입력별 이동량", () => {
  it("필압은 0.5 에서 0 이고, 양 1 이면 약한 → 센 필압으로 색조 360°·채도와 밝기 두 단위를 쓴다", () => {
    const shift = (pressure: number) => studioBrushInputColorShift({ pressure: { hue: 1, saturation: 1, lightness: -1 } }, { pressure, ...upright });
    expect(shift(0.5)).toEqual({ hue: 0, saturation: 0, lightness: 0, secondary: 0 });
    expect(shift(0)).toEqual({ hue: -180, saturation: -1, lightness: 1, secondary: 0 });
    expect(shift(1)).toEqual({ hue: 180, saturation: 1, lightness: -1, secondary: 0 });
  });

  it("기울기는 세운 펜에서 0, 눕힐수록(90° 에서 끝) 커지고, 회전은 0° 에서 0 이며 한 바퀴가 범위다", () => {
    const tilt = (tiltX: number, tiltY: number) => studioBrushInputColorShift({ tilt: { hue: 0.5 } }, { pressure: 1, tiltX, tiltY }).hue;
    expect(tilt(0, 0)).toBe(0);
    expect(tilt(45, 0)).toBeCloseTo(90, 9);
    expect(tilt(90, 90)).toBe(180);
    const twist = (value: number) => studioBrushInputColorShift({ twist: { saturation: 1 } }, { pressure: 0.5, ...upright, twist: value }).saturation;
    expect(twist(0)).toBe(0);
    expect(twist(90)).toBeCloseTo(0.5, 9);
    expect(twist(450)).toBeCloseTo(0.5, 9);
  });

  it("보조색 비율은 양 × 입력이고(약한 필압은 기본 색), 여러 입력 중 큰 값을 쓴다", () => {
    const secondary = (pressure: number, tiltX: number) =>
      studioBrushInputColorShift({ pressure: { secondary: 0.8 }, tilt: { secondary: 1 } }, { pressure, tiltX, tiltY: 0 }).secondary;
    expect(secondary(0, 0)).toBe(0);
    expect(secondary(1, 0)).toBeCloseTo(0.8, 9);
    expect(secondary(0.5, 81)).toBeCloseTo(0.9, 9);
  });

  it("여러 입력의 이동은 더하고 밝기는 −1~1 로 자른다", () => {
    const sum = studioBrushInputColorShift(
      { pressure: { lightness: 1 }, tilt: { lightness: 1, hue: 0.25 } },
      { pressure: 1, tiltX: 90, tiltY: 0 },
    );
    expect(sum).toEqual({ hue: 90, saturation: 0, lightness: 1, secondary: 0 });
  });
});

describe("펜 입력 → 색 · 실제 색(핸드북 끝점)", () => {
  it("필압 밝기 −100% 는 약한 필압에서 흰색, 중간에서 고른 색, 센 필압에서 검정이다", () => {
    const lightness = { pressure: { lightness: -1 } };
    expect(colorAt("#4080c0", lightness, { pressure: 0 })).toBe("#ffffff");
    expect(colorAt("#4080c0", lightness, { pressure: 0.5 })).toBe("#4080c0");
    expect(colorAt("#4080c0", lightness, { pressure: 0.75 })).toBe("#204060");
    expect(colorAt("#4080c0", lightness, { pressure: 1 })).toBe("#000000");
  });

  it("필압 채도 100% 는 약한 필압에서 흰색, 센 필압에서 완전히 채도 높은 색이다", () => {
    const saturation = { pressure: { saturation: 1 } };
    expect(colorAt("#ff8080", saturation, { pressure: 0 })).toBe("#ffffff");
    expect(colorAt("#ff8080", saturation, { pressure: 1 })).toBe("#ff0000");
  });

  it("필압 색조 100% 는 약한 → 센 필압으로 색상환을 돈다", () => {
    const hue = { pressure: { hue: 1 } };
    expect(colorAt("#ff0000", hue, { pressure: 0.5 })).toBe("#ff0000");
    expect(colorAt("#ff0000", hue, { pressure: 0.5 + 1 / 6 })).toBe("#ffff00");
    expect(colorAt("#ff0000", hue, { pressure: 0.5 - 1 / 3 })).toBe("#0000ff");
  });

  it("기울기 보조색은 눕힐수록 브러시의 두 번째 색(없으면 흰색) 쪽이다", () => {
    expect(colorAt("#000000", { tilt: { secondary: 1 } }, { pressure: 0.5, tiltX: 90 })).toBe("#ffffff");
    expect(colorAt("#000000", { tilt: { secondary: 1 } }, { pressure: 0.5, tiltX: 45 }, "#ff0000")).toBe("#800000");
    expect(colorAt("#000000", { tilt: { secondary: 1 } }, { pressure: 0.5 })).toBe("#000000");
  });
});

describe("펜 입력 → 색 · 브러시 계획과 내보내기", () => {
  const preset = studioBrushDynamicsPresetSettings("ink-particle");
  const inputColor = { pressure: { lightness: -1 } };
  const points = [0, 0, 40, 0, 80, 0, 120, 0], pressures = [0.1, 0.4, 0.7, 1];
  const causal = (count: number, dynamics: ReturnType<typeof normalizeStudioBrushDynamicsSettings>) => {
    const planned = planStudioCausalDynamicBrushDepositsV2({
      points: points.slice(0, count * 2), pressures: pressures.slice(0, count), settings: dynamics, maximumDabs: 4096,
    });
    if (!planned.ok) throw new Error("expected a causal plan");
    return planned.dabs;
  };

  it("기본 프리셋 인과 적층 계획은 dab 마다 자기 필압으로 밝기를 두고, 앞부분만 계획해도 같다", () => {
    const settings = normalizeStudioBrushDynamicsSettings({ ...preset, seed: 5, colorDynamics: { inputColor } });
    expect(settings.depositPipeline).toMatch(/^causal-deposit/);
    const full = causal(4, settings), prefix = causal(3, settings);
    const lightness = full.map((entry) => entry.strokeColorShift?.[3] ?? 0);
    expect(lightness[0]!).toBeGreaterThan(0.6);
    expect(lightness.at(-1)!).toBeLessThan(-0.95);
    for (const entry of prefix) {
      expect(entry.strokeColorShift).toEqual(full.find((candidate) => candidate.index === entry.index)!.strokeColorShift);
    }
    const plain = causal(4, normalizeStudioBrushDynamicsSettings({ ...preset, seed: 5 }));
    expect(plain.some((entry) => "subColorMix" in entry || "strokeColorShift" in entry)).toBe(false);
  });

  it("일반 계획 경로(가져온 브러시 등)도 CSP 확장 없이 펜 입력 색을 dab 에 둔다", () => {
    const { depositPipeline: _pipeline, ...generic } = preset;
    const planned = planStudioDynamicBrush({
      points: [0, 0, 40, 0, 80, 0], pressures: [0.1, 0.5, 1], tiltXs: [0, 45, 90], tiltYs: [0, 0, 0], baseWidth: 8, baseOpacity: 1, seed: 3,
      settings: { ...generic, colorDynamics: { inputColor: { tilt: { secondary: 1 } } } },
    });
    const mixes = planned.dabs.map((entry) => entry.subColorMix ?? 0);
    expect(mixes[0]!).toBeLessThan(0.1);
    expect(mixes.at(-1)!).toBeGreaterThan(0.9);
    expect(planned.dabs.some((entry) => "strokeColorShift" in entry)).toBe(false);
  });

  it("SVG 내보내기도 필압 밝기로 약한 필압 쪽이 밝고 센 필압 쪽이 어둡다", () => {
    const element: SvgExportEl = {
      id: "input-color", type: "draw", kind: "freehand", brush: "ink-particle", points: [10, 20, 120, 22], pressures: [0.05, 1],
      stroke: "#3366cc", strokeWidth: 10,
      brushDynamics: normalizeStudioBrushDynamicsSettings({ ...preset, colorDynamics: { inputColor } }),
    };
    const svg = exportPageToSvg({ width: 200, height: 60, bg: "#ffffff", elements: [element] }).svg;
    const colors = Array.from(svg.matchAll(/(?:fill|color)="(#[0-9a-f]{6})"/g), (match) => match[1]!).filter((value) => value !== "#ffffff");
    const sums = colors.map((value) => [1, 3, 5].reduce((sum, start) => sum + Number.parseInt(value.slice(start, start + 2), 16), 0));
    expect(new Set(colors).size).toBeGreaterThan(3);
    expect(Math.max(...sums)).toBeGreaterThan(0x33 + 0x66 + 0xcc + 200);
    expect(Math.min(...sums)).toBeLessThan(0x33 + 0x66 + 0xcc - 150);
  });
});
