import { describe, expect, it } from "vitest";

import { applyStudioBrushDabStrokeColor } from "./studio-brush-material-dynamics";
import {
  DEFAULT_STUDIO_CSP_BRUSH_EXTENSIONS,
  isStudioCspBrushExtensionsIdentity,
  normalizeStudioCspBrushExtensions,
  normalizeStudioStrokeColorAndScaleConfig,
  resolveViewScaleSyncedBrushSize,
  studioStrokeColorShift,
  studioSubColorMixWeight,
} from "./studio-brush-stroke-color-dynamics";

describe("studio-brush-stroke-color-dynamics", () => {
  it("기본 확장 설정은 항등원으로 판정되어 기존 직렬화에 영향을 주지 않는다", () => {
    expect(isStudioCspBrushExtensionsIdentity(DEFAULT_STUDIO_CSP_BRUSH_EXTENSIONS)).toBe(true);
    const modified = normalizeStudioCspBrushExtensions({
      sharpCorner: { enabled: true },
    });
    expect(isStudioCspBrushExtensionsIdentity(modified)).toBe(false);
  });

  it("획 단위 색 변화는 한 획 내 모든 댑에서 동일하고 다른 시드의 획에서는 달라진다", () => {
    const cfg = normalizeStudioStrokeColorAndScaleConfig({
      perStrokeColorJitter: true,
      strokeHueJitterDeg: 90,
      strokeSaturationJitter: 0.2,
      strokeValueJitter: 0.15,
    });
    // 획 HSV 이동은 획 시드로만 정해져(필압과 무관) 한 획의 모든 dab 에서 같은 색이 된다.
    const shift = studioStrokeColorShift(cfg, 101)!;
    const nextStroke = studioStrokeColorShift(cfg, 999)!;
    const dab1 = applyStudioBrushDabStrokeColor("#c83c3c", { strokeColorShift: shift, subColorMix: 0 }, "#2828c8");
    const dab2 = applyStudioBrushDabStrokeColor("#c83c3c", { strokeColorShift: studioStrokeColorShift(cfg, 101)! }, "#2828c8");

    expect(dab1).toEqual(dab2);
    expect(nextStroke).not.toEqual(shift);
    expect(applyStudioBrushDabStrokeColor("#c83c3c", { strokeColorShift: nextStroke }, "#2828c8")).not.toEqual(dab1);
    // 시드 해시는 [−1, 1] 이라 이동이 설정 폭 안에 있다.
    for (let seed = 0; seed < 200; seed += 1) {
      const [hue, saturation, value] = studioStrokeColorShift(cfg, seed * 7919)!;
      expect(Math.abs(hue)).toBeLessThanOrEqual(90);
      expect(Math.abs(saturation)).toBeLessThanOrEqual(0.2);
      expect(Math.abs(value)).toBeLessThanOrEqual(0.15);
    }
  });

  it("보조색 필압 혼합은 필압 증가에 따라 전경색에서 보조색으로 단조 보간된다", () => {
    const cfg = normalizeStudioStrokeColorAndScaleConfig({
      subColorMixSource: "pressure",
      subColorMaxMix: 1,
      subColorCurve: 1,
    });
    const at = (pressure: number) => applyStudioBrushDabStrokeColor(
      "#000000", { subColorMix: studioSubColorMixWeight(cfg, { pressure }) }, "#c86432",
    );

    expect(studioSubColorMixWeight(cfg, { pressure: 0.5 })).toBe(0.5);
    expect(at(0)).toBe("#000000");
    expect(at(0.5)).toBe("#643219");
    expect(at(1)).toBe("#c86432");
  });

  it("화면 배율 연동 브러시 크기가 2배 확대 시 캔버스 지름을 절반으로 역보정한다", () => {
    expect(resolveViewScaleSyncedBrushSize(20, 2, false)).toBe(20);
    expect(resolveViewScaleSyncedBrushSize(20, 2, true)).toBeCloseTo(10, 5);
    expect(resolveViewScaleSyncedBrushSize(20, 0.5, true)).toBeCloseTo(40, 5);
  });
});
