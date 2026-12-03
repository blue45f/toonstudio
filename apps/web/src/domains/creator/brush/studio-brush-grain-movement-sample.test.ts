/**
 * 픽셀마다 결을 읽는 경로의 그레인 움직임 시험: 움직임이 없으면 예전 호출과 같은 값, 굴리기(100%)면 dab 중심에서 같은 거리의
 * 점은 dab 이 어디 있든 같은 결을 읽는다.
 */
import { describe, expect, it } from "vitest";

import {
  resolveStudioBrushGrainAlphaAtDabSample,
  studioBrushMovingGrainSettings,
} from "./studio-brush-grain-movement-sample";
import {
  normalizeStudioBrushGrainSettings,
  resolveNormalizedStudioBrushGrainAlphaMultiplierAt,
} from "./studio-brush-material-dynamics";

const BASE = { amount: 0.9, scale: 3, contrast: 0.8, seed: 7 } as const;
const OFFSETS = [[0, 0], [1.5, -2.25], [-3, 4]] as const;
const CENTERS = [[10, 20], [57.5, -8], [-140, 300]] as const;

function sampleAll(movement: number | undefined, space = "canvas-fixed") {
  const settings = normalizeStudioBrushGrainSettings({ ...BASE, space, movement });
  const moving = studioBrushMovingGrainSettings(settings);
  return CENTERS.map(([cx, cy]) => OFFSETS.map(([dx, dy]) => resolveStudioBrushGrainAlphaAtDabSample(
    cx + dx, cy + dy, cx, cy, 4, 5, 11, settings, moving,
  )));
}

describe("studioBrushMovingGrainSettings", () => {
  it("움직임이 없으면 null, 캔버스 고정은 획 고정 사본, 획 고정은 같은 객체", () => {
    expect(studioBrushMovingGrainSettings(normalizeStudioBrushGrainSettings(BASE))).toBeNull();
    const canvas = normalizeStudioBrushGrainSettings({ ...BASE, movement: 0.5 });
    expect(studioBrushMovingGrainSettings(canvas)).toEqual({ ...canvas, space: "stroke-fixed" });
    const stroke = normalizeStudioBrushGrainSettings({ ...BASE, space: "stroke-fixed", movement: 0.5 });
    expect(studioBrushMovingGrainSettings(stroke)).toBe(stroke);
  });
});

describe("resolveStudioBrushGrainAlphaAtDabSample", () => {
  it("움직임이 없으면 예전 점 표본과 바이트가 같다", () => {
    for (const space of ["canvas-fixed", "stroke-fixed"] as const) {
      const settings = normalizeStudioBrushGrainSettings({ ...BASE, space });
      for (const [cx, cy] of CENTERS) {
        for (const [dx, dy] of OFFSETS) {
          expect(resolveStudioBrushGrainAlphaAtDabSample(cx + dx, cy + dy, cx, cy, 4, 5, 11, settings, null))
            .toBe(resolveNormalizedStudioBrushGrainAlphaMultiplierAt(cx + dx, cy + dy, 4, 5, 11, settings));
        }
      }
    }
  });

  it("굴리기(100%)는 dab 이 어디 있든 중심에서 같은 거리의 점이 같은 결을 읽는다", () => {
    for (const space of ["canvas-fixed", "stroke-fixed"]) {
      const [first, ...rest] = sampleAll(1, space);
      expect(first!.every(Number.isFinite)).toBe(true);
      for (const row of rest) {
        row.forEach((value, index) => expect(value).toBeCloseTo(first![index]!, 12));
      }
    }
  });

  it("질감 고정(0%)은 dab 위치에 따라 결이 달라진다", () => {
    const rows = sampleAll(0);
    expect(new Set(rows.map((row) => row[0]!.toFixed(6))).size).toBeGreaterThan(1);
  });
});
