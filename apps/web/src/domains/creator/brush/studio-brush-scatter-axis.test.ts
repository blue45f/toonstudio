/**
 * 옆 방향·진행 방향 흩어짐(Procreate Brush Studio › Stroke path › Jitter Lateral·Jitter Linear) 시험.
 *
 * 핸드북 공개 문구: Jitter Lateral 은 도장을 획에 수직으로, Jitter Linear 는 획과 같은 방향으로 옮긴다. 이 구현은 산포 반경 안의
 * 흩어짐(둥근 원)을 진행 방향 기준 옆·진행 성분으로 나눠 각 몫(0~1)을 곱한다. 둘 다 1 이면 예전 둥근 원과 바이트가 같다.
 */
import { describe, expect, it } from "vitest";

import { planStudioCausalDynamicBrushDepositsV2 } from "../studio-causal-dynamic-brush-deposit-v2";
import {
  normalizeStudioBrushDynamicsSettings,
  planStudioDynamicBrush,
  serializeStudioBrushDynamicsSettingsCanonical,
  studioBrushDynamicsPresetSettings,
} from "./studio-brush-dynamics";
import { updateStudioBrushDynamicsScatterCount } from "./studio-brush-dynamics-editor";
import {
  normalizeStudioBrushScatterCountFields,
  studioBrushScatterAxisOffset,
  studioBrushScatterCountSectionOf,
} from "./studio-brush-dynamics-scatter-count";

const preset = studioBrushDynamicsPresetSettings("ink-particle");

describe("옆·진행 방향 흩어짐 · 정규화", () => {
  it("1(둥근 원)이거나 숫자가 아니면 키가 없고, 0~1 로 잘린 몫만 남는다", () => {
    expect(normalizeStudioBrushScatterCountFields({ scatterLateral: 1, scatterLinear: 1 })).toEqual({});
    expect(normalizeStudioBrushScatterCountFields({ scatterLateral: Number.NaN, scatterLinear: "0.2" })).toEqual({});
    expect(normalizeStudioBrushScatterCountFields({ scatterLateral: 2, scatterLinear: -1 })).toEqual({ scatterLinear: 0 });
    expect(normalizeStudioBrushScatterCountFields({ scatterLateral: 0.25 })).toEqual({ scatterLateral: 0.25 });
    expect(serializeStudioBrushDynamicsSettingsCanonical(preset)).not.toMatch(/scatterLateral|scatterLinear/);
    const settings = updateStudioBrushDynamicsScatterCount(preset, { lateral: 0.4, linear: 0 });
    expect([settings.scatterLateral, settings.scatterLinear]).toEqual([0.4, 0]);
    expect(normalizeStudioBrushDynamicsSettings(settings)).toEqual(settings);
    const reset = updateStudioBrushDynamicsScatterCount(settings, { lateral: 1, linear: 1 });
    expect(reset).not.toHaveProperty("scatterLateral");
    expect(reset).not.toHaveProperty("scatterLinear");
    expect(studioBrushScatterCountSectionOf({ scatterLateral: 0.5 })).toMatchObject({ scatterLateral: 0.5, scatterLinear: 1 });
  });

  it("오프셋을 진행 방향 기준으로 나눠 몫을 곱하고, 둘 다 1 이면 같은 값을 그대로 돌려준다", () => {
    const [x0, y0] = studioBrushScatterAxisOffset({}, 3.25, -4.5, 37);
    expect([x0, y0]).toEqual([3.25, -4.5]);
    const close = (actual: readonly [number, number], expected: [number, number]) => {
      expect(actual[0]).toBeCloseTo(expected[0], 12);
      expect(actual[1]).toBeCloseTo(expected[1], 12);
    };
    // 오른쪽(0°)으로 가는 획: 옆 = y, 진행 = x.
    close(studioBrushScatterAxisOffset({ scatterLinear: 0 }, 3, 4, 0), [0, 4]);
    close(studioBrushScatterAxisOffset({ scatterLateral: 0 }, 3, 4, 0), [3, 0]);
    // 아래(90°)로 가는 획: 옆 = x, 진행 = y.
    close(studioBrushScatterAxisOffset({ scatterLinear: 0 }, 3, 4, 90), [3, 0]);
    close(studioBrushScatterAxisOffset({ scatterLateral: 0 }, 3, 4, 90), [0, 4]);
    close(studioBrushScatterAxisOffset({ scatterLateral: 0.5, scatterLinear: 0.5 }, 3, 4, 123), [1.5, 2]);
    close(studioBrushScatterAxisOffset({ scatterLinear: 0 }, 3, 4, Number.NaN), [0, 4]);
  });
});

describe("옆·진행 방향 흩어짐 · 브러시 계획", () => {
  const scatter = { scatterRatio: 0.8 };
  const points = [0, 50, 100, 50, 200, 50], pressures = [1, 1, 1];

  it("일반 계획: 옆만 두면 진행 방향(x) 위치가 그대로이고, 진행만 두면 옆(y) 위치가 그대로다", () => {
    const { depositPipeline: _pipeline, ...generic } = preset;
    const plan = (extra: Record<string, number>) => planStudioDynamicBrush({
      points, pressures, baseWidth: 12, baseOpacity: 1, seed: 4, settings: { ...generic, ...scatter, ...extra },
    }).dabs;
    const lateral = plan({ scatterLinear: 0 }), linear = plan({ scatterLateral: 0 });
    expect(lateral.length).toBeGreaterThan(10);
    for (const dab of lateral) expect(dab.x).toBeCloseTo(dab.sourceX, 9);
    expect(lateral.some((dab) => Math.abs(dab.y - dab.sourceY) > 1)).toBe(true);
    for (const dab of linear) expect(dab.y).toBeCloseTo(dab.sourceY, 9);
    expect(linear.some((dab) => Math.abs(dab.x - dab.sourceX) > 1)).toBe(true);
    expect(plan({ scatterLateral: 1, scatterLinear: 1 })).toEqual(plan({}));
  });

  it("기본 프리셋 인과 적층 계획도 같은 식이고, 둘 다 1 이면 예전과 같다", () => {
    const causal = (extra: Record<string, number>) => {
      const planned = planStudioCausalDynamicBrushDepositsV2({
        points, pressures, maximumDabs: 4096,
        settings: normalizeStudioBrushDynamicsSettings({ ...preset, seed: 6, ...scatter, ...extra }),
      });
      if (!planned.ok) throw new Error("expected a causal plan");
      return planned.dabs;
    };
    const lateral = causal({ scatterLinear: 0 });
    expect(lateral.length).toBeGreaterThan(10);
    for (const dab of lateral) expect(dab.x).toBeCloseTo(dab.sourceX, 9);
    expect(lateral.some((dab) => Math.abs(dab.y - dab.sourceY) > 1)).toBe(true);
    expect(causal({ scatterLateral: 1, scatterLinear: 1 })).toEqual(causal({}));
  });
});
