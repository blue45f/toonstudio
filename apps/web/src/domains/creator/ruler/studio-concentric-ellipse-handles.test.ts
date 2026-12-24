/** 타원인 동심원자의 손잡이: 놓는 자리와, 끌었을 때 바뀌는 모양. */
import { describe, expect, it } from "vitest";

import { STUDIO_CONCENTRIC_MIN_RATIO, type StudioConcentricEllipse, type StudioGuidePoint } from "../workspace/advanced-ruler-guide-snap";
import {
  concentricAngleHandle,
  concentricRatioHandle,
  pressConcentricEllipse,
  releasedConcentricEllipse,
  turnConcentricEllipse,
} from "./studio-concentric-ellipse-handles";

const SCALES = [0.37, 1, 2.5];
const SHAPES: readonly StudioConcentricEllipse[] = [{ ratio: 0.4, angleDeg: 0 }, { ratio: 0.05, angleDeg: 33 }, { ratio: 0.987, angleDeg: 90 }, { ratio: STUDIO_CONCENTRIC_MIN_RATIO, angleDeg: 171 }];
const screenDistance = ({ x, y }: StudioGuidePoint, scale: number): number => Math.hypot(x, y) * scale;
const degrees = ({ x, y }: StudioGuidePoint): number => ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;

describe("손잡이의 자리", () => {
  it("확대율과 관계없이 화면에서 같은 거리에 있고, 두 손잡이는 직각이다", () => {
    for (const shape of SHAPES) for (const scale of SCALES) {
      const [angle, ratio] = [concentricAngleHandle(shape, scale), concentricRatioHandle(shape, scale)];
      expect(screenDistance(angle, scale)).toBeCloseTo(96, 9);
      expect(degrees(angle)).toBeCloseTo(shape.angleDeg, 9);
      expect(degrees(ratio)).toBeCloseTo(shape.angleDeg + 90, 9);
      // 지름 12px인 중심의 손잡이와 겹치지 않는다.
      expect(screenDistance(ratio, scale)).toBeGreaterThan(24);
      expect(screenDistance(ratio, scale)).toBeLessThan(96);
    }
  });

  it("비율이 클수록 짧은 축의 손잡이가 멀다", () => {
    const distances = [0.01, 0.2, 0.5, 0.99].map((ratio) => screenDistance(concentricRatioHandle({ ratio, angleDeg: 0 }, 1), 1));
    expect(distances).toEqual([...distances].sort((a, b) => a - b));
    expect(new Set(distances).size).toBe(4);
  });
});

describe("손잡이 끌기", () => {
  it("손잡이를 제자리에 놓으면 모양이 그대로다", () => {
    for (const shape of SHAPES) for (const scale of SCALES) {
      expect(pressConcentricEllipse(shape, concentricRatioHandle(shape, scale), scale)).toEqual(shape);
      const turned = turnConcentricEllipse(shape, concentricAngleHandle(shape, scale));
      expect(turned.ratio).toBe(shape.ratio);
      expect(turned.angleDeg).toBeCloseTo(shape.angleDeg, 9);
    }
  });

  it("긴 축은 끈 쪽을 향하고 비율은 그대로다. 반대쪽 끝을 끌어도 같다", () => {
    const shape = { ratio: 0.4, angleDeg: 10 };
    const turnedTo = (angle: number) => turnConcentricEllipse(shape, { x: 500 * Math.cos((angle * Math.PI) / 180), y: 500 * Math.sin((angle * Math.PI) / 180) });
    for (const [dragged, kept] of [[45, 45], [225, 45], [-30, 150], [180, 0], [179.5, 179.5]] as const) {
      expect(turnedTo(dragged).angleDeg).toBeCloseTo(kept, 6);
      expect(turnedTo(dragged).ratio).toBe(0.4);
    }
    // 중심에 놓으면 방향이 없다. 0도로 정한다.
    expect(turnConcentricEllipse(shape, { x: 0, y: 0 })).toEqual({ ratio: 0.4, angleDeg: 0 });
  });

  it("축을 벗어나게 끌어도 축을 따라간 만큼만 비율이 바뀐다", () => {
    const shape = { ratio: 0.4, angleDeg: 0 };
    expect(pressConcentricEllipse(shape, { x: 0, y: 60 }, 1)).toEqual({ ratio: 0.5, angleDeg: 0 });
    expect(pressConcentricEllipse(shape, { x: -900, y: 60 }, 1)).toEqual({ ratio: 0.5, angleDeg: 0 });
    expect(pressConcentricEllipse(shape, { x: 0, y: 30 }, 2)).toEqual({ ratio: 0.5, angleDeg: 0 });
  });

  it("중심을 지나도록 끌면 가장 납작하고, 끝까지 끌면 놓을 때 원이 된다", () => {
    const shape = { ratio: 0.4, angleDeg: 0 };
    for (const y of [24, 0, -500]) expect(pressConcentricEllipse(shape, { x: 0, y }, 1).ratio).toBe(STUDIO_CONCENTRIC_MIN_RATIO);
    // 끄는 동안에는 1이 되지 않아야 손잡이가 사라지지 않는다.
    const roundest = pressConcentricEllipse(shape, { x: 0, y: 2_000 }, 1);
    expect(roundest.ratio).toBe(0.99);
    expect(releasedConcentricEllipse(roundest)).toBeUndefined();
    expect(releasedConcentricEllipse(shape)).toBe(shape);
  });
});
