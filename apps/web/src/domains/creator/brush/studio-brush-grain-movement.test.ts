/**
 * 그레인 움직임(Procreate Brush Studio › Grain › Movement) 시험: 0 이면 예전 결 바이트 그대로, 1 이면 dab 마다 같은 결을 찍는
 * 굴리기, 그 사이는 기준점이 dab 중심 쪽으로 옮겨 간다.
 */
import { describe, expect, it } from "vitest";

import {
  resolveStudioBrushGrainMovementAnchor,
  studioBrushGrainMovementEntry,
} from "./studio-brush-grain-movement";
import {
  normalizeStudioBrushGrainSettings,
  resolveNormalizedStudioBrushFootprintGrainAlphaMultiplierAt,
} from "./studio-brush-material-dynamics";

const BASE = { amount: 0.9, scale: 3, contrast: 0.8, seed: 7 } as const;

function footprint(movement: number | undefined, x: number, y: number, space = "canvas-fixed") {
  const grain = normalizeStudioBrushGrainSettings({ ...BASE, space, movement });
  return resolveNormalizedStudioBrushFootprintGrainAlphaMultiplierAt(x, y, 4, 5, 0.3, 10, 20, 11, grain);
}

describe("studioBrushGrainMovementEntry", () => {
  it("0·없음·비정상 값은 키를 만들지 않고, 1 을 넘으면 1 로 자른다", () => {
    expect(studioBrushGrainMovementEntry(undefined)).toEqual({});
    expect(studioBrushGrainMovementEntry(0)).toEqual({});
    expect(studioBrushGrainMovementEntry(Number.NaN)).toEqual({});
    expect(studioBrushGrainMovementEntry("0.5")).toEqual({});
    expect(studioBrushGrainMovementEntry(0.5)).toEqual({ movement: 0.5 });
    expect(studioBrushGrainMovementEntry(3)).toEqual({ movement: 1 });
  });

  it("정규화된 grain 은 움직임이 0 이면 movement 키가 없다(저장된 정규 JSON 유지)", () => {
    expect(Object.keys(normalizeStudioBrushGrainSettings({ ...BASE, movement: 0 }))).not.toContain("movement");
    expect(normalizeStudioBrushGrainSettings({ ...BASE, movement: 0.25 }).movement).toBe(0.25);
  });
});

describe("resolveStudioBrushGrainMovementAnchor", () => {
  it("캔버스 고정은 원점에서, 획 고정은 획 시작점에서 dab 중심 쪽으로 movement 만큼 옮긴다", () => {
    expect(resolveStudioBrushGrainMovementAnchor({ space: "canvas-fixed", movement: 0.5 }, 10, 20, 2, 4))
      .toEqual({ space: "stroke-fixed", strokeOriginX: 5, strokeOriginY: 10 });
    expect(resolveStudioBrushGrainMovementAnchor({ space: "stroke-fixed", movement: 0.5 }, 10, 20, 2, 4))
      .toEqual({ space: "stroke-fixed", strokeOriginX: 6, strokeOriginY: 12 });
    expect(resolveStudioBrushGrainMovementAnchor({ space: "canvas-fixed" }, 10, 20, 2, 4))
      .toEqual({ space: "canvas-fixed", strokeOriginX: 2, strokeOriginY: 4 });
  });
});

describe("발자국 결 표본과 움직임", () => {
  it("움직임 0 은 움직임 없는 결과 바이트가 같다", () => {
    for (const [x, y] of [[0, 0], [13.5, 2.25], [-40, 77]] as const) {
      expect(footprint(0, x, y)).toBe(footprint(undefined, x, y));
      expect(footprint(0, x, y, "stroke-fixed")).toBe(footprint(undefined, x, y, "stroke-fixed"));
    }
  });

  it("움직임 100% 는 dab 이 어디 있든 같은 결을 찍는다(굴리기)", () => {
    const rolled = [[0, 0], [13.5, 2.25], [-40, 77], [300, -9]].map(([x, y]) => footprint(1, x!, y!));
    expect(Number.isFinite(rolled[0])).toBe(true);
    for (const value of rolled) expect(value).toBeCloseTo(rolled[0]!, 12);
    const texturized = [[0, 0], [13.5, 2.25], [-40, 77], [300, -9]].map(([x, y]) => footprint(0, x!, y!));
    expect(new Set(texturized.map((value) => value.toFixed(6))).size).toBeGreaterThan(1);
  });
});
