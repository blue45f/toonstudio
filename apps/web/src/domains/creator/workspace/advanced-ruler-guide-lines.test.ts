/** 평행선 자와 동심원 자의 안내선: 페이지 전체를 덮는지, 페이지 안에서만 긋는지, 긴 페이지에서 싸게 그려지는지. */
import { describe, expect, it } from "vitest";

import { createStudioConcentricGuideRings, createStudioParallelGuideSegments } from "./advanced-ruler-guide-lines";
import { STUDIO_CONCENTRIC_MIN_RATIO, type StudioConcentricEllipse } from "./advanced-ruler-guide-snap";

import type { StudioGuideCanvas } from "../ruler/studio-guide-canvas";
import type { StudioGuideRay } from "../ruler/studio-guide-rays";

interface Point { readonly x: number; readonly y: number }

const PAGE = { width: 800, height: 600 };
const TALL = { width: 720, height: 30_000 };
const EMPTY = [{ width: 0, height: 600 }, { width: 800, height: -1 }, { width: Number.NaN, height: 600 }, { width: 800, height: Number.POSITIVE_INFINITY }];

const isInside = ({ x, y }: Point, { width, height }: StudioGuideCanvas): boolean => x >= -1e-6 && x <= width + 1e-6 && y >= -1e-6 && y <= height + 1e-6;
/** 페이지를 고르게 훑는 점들. */
const spots = ({ width, height }: StudioGuideCanvas): Point[] => Array.from({ length: 21 * 61 }, (_value, index) => ({ x: (width * (index % 21)) / 20, y: (height * Math.floor(index / 21)) / 60 }));

describe("평행선 자의 안내선", () => {
  const lines = (canvas: StudioGuideCanvas, extra: Partial<{ angleDeg: number; originX: number; originY: number; guideSpacing: number }> = {}): readonly StudioGuideRay[] =>
    createStudioParallelGuideSegments({ id: "p", angleDeg: 0, originX: canvas.width / 2, originY: canvas.height / 2, guideSpacing: 96, ...extra }, { canvas });
  const lengthOf = ({ x1, y1, x2, y2 }: StudioGuideRay): number => Math.hypot(x2 - x1, y2 - y1);
  /** 점에서 가장 가까운 선까지의 거리. */
  const nearest = (point: Point, from: readonly StudioGuideRay[]): number => Math.min(...from.map(({ x1, y1, x2, y2 }) => Math.abs((x2 - x1) * (point.y - y1) - (y2 - y1) * (point.x - x1)) / Math.hypot(x2 - x1, y2 - y1)));

  it("원점을 지나는 선이 처음 오고, 가이드 간격마다 페이지의 끝에서 끝까지 간다", () => {
    const drawn = lines(PAGE, { originX: 100, originY: 200, guideSpacing: 120 });
    expect(drawn[0]).toEqual({ x1: 0, y1: 200, x2: 800, y2: 200 });
    expect(drawn.map(({ y1 }) => y1).sort((a, b) => a - b)).toEqual([80, 200, 320, 440, 560]);
    expect(drawn.every(({ x1, x2 }) => x1 === 0 && x2 === 800)).toBe(true);
  });

  it("기운 선도 페이지 어디에서나 가이드 간격의 절반 안에 있고, 페이지 밖으로 나가지 않는다", () => {
    for (const angleDeg of [12.34, 45, 90, 135, 179]) {
      const drawn = lines(PAGE, { angleDeg, originX: 130, originY: 77 });
      for (const { x1, y1, x2, y2 } of drawn) {
        expect(isInside({ x: x1, y: y1 }, PAGE) && isInside({ x: x2, y: y2 }, PAGE)).toBe(true);
        expect(Math.sin(((angleDeg * Math.PI) / 180) - Math.atan2(y2 - y1, x2 - x1))).toBeCloseTo(0, 9);
      }
      // 모서리에서는 바깥쪽 선이 페이지에 들지 않아 한 간격까지 떨어진다.
      expect(Math.max(...spots(PAGE).map((spot) => nearest(spot, drawn)))).toBeLessThan(96);
    }
  });

  it("원점이 페이지 밖에 있어도 페이지를 덮고, 가까운 선부터 온다", () => {
    const drawn = lines(PAGE, { originX: -50_000, originY: 9_000, guideSpacing: 100 });
    expect(drawn.map(({ y1 }) => y1)).toEqual([600, 500, 400, 300, 200, 100, 0]);
  });

  it("긴 페이지는 끝까지 덮는다. 아주 길면 가이드 간격의 배수로 띄워 선이 200px쯤마다 있다", () => {
    const wide = lines(TALL);
    const levels = wide.map(({ y1 }) => y1).sort((a, b) => a - b);
    expect(levels[0]).toBeLessThan(200);
    expect(levels.at(-1)).toBeGreaterThan(29_800);
    expect(new Set(levels.slice(1).map((level, index) => Math.round(level - levels[index]!)))).toEqual(new Set([192]));
    // 짧은 쪽은 간격이 그대로다.
    expect(lines(TALL, { angleDeg: 90 }).map(({ x1 }) => Math.round(x1)).sort((a, b) => a - b)).toEqual([72, 168, 264, 360, 456, 552, 648]);
    for (const guideSpacing of [16, 96, 512]) for (const angleDeg of [0, 30, 60, 90]) {
      const drawn = lines(TALL, { angleDeg, guideSpacing });
      expect(drawn.length).toBeLessThanOrEqual(161);
      expect(drawn.reduce((sum, line) => sum + lengthOf(line), 0)).toBeLessThan(320_000);
      expect(Math.max(...spots(TALL).map((spot) => nearest(spot, drawn)))).toBeLessThanOrEqual(Math.max(guideSpacing, 200) + 1);
    }
  });

  it("간격보다 작은 페이지에도 하나는 긋고, 빈 페이지에는 긋지 않는다", () => {
    expect(lines({ width: 100, height: 100 }, { originX: 0, originY: 256, guideSpacing: 512 })).toEqual([{ x1: 0, y1: 50, x2: 100, y2: 50 }]);
    for (const canvas of EMPTY) expect(lines(canvas, { originX: 0, originY: 0 })).toEqual([]);
  });

  it("페이지의 가장자리에 놓인 선도 끊기지 않는다", () => {
    const upright = lines(PAGE, { angleDeg: 90, guideSpacing: 400 });
    expect(upright.map(({ x1 }) => Math.round(x1) + 0).sort((a, b) => a - b)).toEqual([0, 400, 800]);
    for (const line of upright) expect(lengthOf(line)).toBeCloseTo(600, 6);
  });
});

describe("동심원 자의 안내선", () => {
  type Ruler = Partial<{ centerX: number; centerY: number; guideSpacing: number; ellipse: StudioConcentricEllipse }>;
  const full = (canvas: StudioGuideCanvas, extra: Ruler) => ({ id: "c", centerX: canvas.width / 2, centerY: canvas.height / 2, guideSpacing: 96, ...extra });
  const rings = (canvas: StudioGuideCanvas, extra: Ruler = {}) => createStudioConcentricGuideRings(full(canvas, extra), { canvas });
  /** 점을 지나는 원이나 타원의 긴 반지름. */
  function longRadius(ruler: ReturnType<typeof full>, { x, y }: Point): number {
    const { ratio, angleDeg } = ruler.ellipse ?? { ratio: 1, angleDeg: 0 };
    const radians = (angleDeg * Math.PI) / 180;
    const [dx, dy] = [x - ruler.centerX, y - ruler.centerY];
    return Math.hypot(dx * Math.cos(radians) + dy * Math.sin(radians), (dy * Math.cos(radians) - dx * Math.sin(radians)) / ratio);
  }
  const pointsOf = (points: readonly number[]): Point[] => Array.from({ length: points.length / 2 }, (_value, index) => ({ x: points[index * 2]!, y: points[index * 2 + 1]! }));
  const arcLength = ({ points, closed }: { readonly points: readonly number[]; readonly closed: boolean }): number => {
    const path = pointsOf(points);
    return (closed ? [...path, path[0]!] : path).reduce((sum, point, index, all) => (index === 0 ? 0 : sum + Math.hypot(point.x - all[index - 1]!.x, point.y - all[index - 1]!.y)), 0);
  };

  const CASES: readonly (readonly [string, StudioGuideCanvas, Ruler])[] = [
    ["페이지 안의 원", PAGE, {}],
    ["구석의 원", PAGE, { centerX: 20, centerY: 590 }],
    ["페이지 밖의 원", PAGE, { centerX: -5_000, centerY: 900 }],
    ["아주 먼 원", PAGE, { centerX: 9_000_000, centerY: -9_000_000 }],
    ["CSP 샘플의 타원", { width: 800, height: 1_134 }, { centerX: 404.67, centerY: 471.07, ellipse: { ratio: 0.3977, angleDeg: 0 } }],
    ["기운 타원", PAGE, { ellipse: { ratio: 0.5, angleDeg: 30 } }],
    ["페이지 밖의 기운 타원", PAGE, { centerX: 1_500, centerY: -800, ellipse: { ratio: 0.3, angleDeg: 110 } }],
    ["아주 납작한 타원", PAGE, { ellipse: { ratio: 0.05, angleDeg: 20 } }],
    ["가장 납작한 타원", PAGE, { centerX: 100, ellipse: { ratio: STUDIO_CONCENTRIC_MIN_RATIO, angleDeg: 90 } }],
    ["긴 페이지의 원", TALL, {}],
    ["긴 페이지 위쪽의 원", TALL, { centerY: -4_000 }],
    ["긴 페이지 옆의 원", TALL, { centerX: -300 }],
    ["긴 페이지의 눕힌 타원", TALL, { ellipse: { ratio: 0.4, angleDeg: 0 } }],
    ["긴 페이지의 세운 타원", TALL, { ellipse: { ratio: 0.05, angleDeg: 90 } }],
  ];

  it.each(CASES)("%s: 선은 제 반지름을 지키고 페이지 안에 있으며, 페이지 전체를 덮는다", (_name, canvas, extra) => {
    const ruler = full(canvas, extra);
    const radii = rings(canvas, extra).map((arcs) => {
      expect(arcs.length).toBeGreaterThan(0);
      const all = arcs.flatMap(({ points }) => pointsOf(points));
      expect(all.every((point) => isInside(point, canvas))).toBe(true);
      const own = all.map((point) => longRadius(ruler, point));
      expect(Math.max(...own) - Math.min(...own)).toBeLessThan(1e-5 * Math.max(1, own[0]! / 1_000));
      return own[0]!;
    });
    expect(radii).toEqual([...radii].sort((a, b) => a - b));
    expect(radii.length).toBeLessThanOrEqual(161);
    // 어느 점에서든 바로 안이나 바로 밖에 안내선이 있다.
    const gap = radii.length > 1 ? radii[1]! - radii[0]! : Infinity;
    for (const radius of spots(canvas).map((spot) => longRadius(ruler, spot))) expect(Math.min(...radii.map((own) => Math.abs(own - radius)))).toBeLessThanOrEqual(gap * 1.0001);
  });

  it("가이드 간격의 배수마다 하나씩, 페이지 안에 다 드는 것은 한 바퀴를 닫는다", () => {
    const drawn = rings(PAGE);
    expect(drawn.map((arcs) => Math.round(longRadius(full(PAGE, {}), pointsOf(arcs[0]!.points)[0]!)))).toEqual([96, 192, 288, 384, 480]);
    expect(drawn.map((arcs) => arcs.map(({ closed }) => closed))).toEqual([[true], [true], [true], [false, false], [false, false, false, false]]);
    // 꺾은선이 원에서 벗어나는 거리는 눈에 보이지 않는다.
    const [first, second] = pointsOf(drawn[0]![0]!.points);
    expect(96 - Math.hypot((first!.x + second!.x) / 2 - 400, (first!.y + second!.y) / 2 - 300)).toBeLessThan(0.021);
  });

  it("중심이 페이지 밖이라 예전에는 보이지 않던 원도 보인다", () => {
    for (const centerX of [-1_200, -5_000, 60_000]) {
      const drawn = rings(PAGE, { centerX });
      expect(drawn.length).toBeGreaterThanOrEqual(8);
      expect(drawn.every((arcs) => arcs.every(({ closed }) => !closed))).toBe(true);
    }
  });

  it("타원은 긴 축 쪽이 가이드 간격이고, 아주 납작하면 짧은 축 쪽 간격이 가이드 간격의 4분의 1로 남는다", () => {
    const along = (ratio: number) => rings(PAGE, { ellipse: { ratio, angleDeg: 0 } })
      .slice(0, 2).map((arcs) => longRadius(full(PAGE, { ellipse: { ratio, angleDeg: 0 } }), pointsOf(arcs[0]!.points)[0]!));
    expect(along(0.4).map(Math.round)).toEqual([96, 192]);
    expect(along(0.25).map(Math.round)).toEqual([96, 192]);
    expect(along(0.1).map((radius) => Math.round(radius * 0.1))).toEqual([24, 48]);
  });

  it("긴 페이지에서도 선이 많거나 길어지지 않고, 어느 화면에나 있다", () => {
    for (const [name, canvas, extra] of CASES.filter(([, { height }]) => height > 10_000)) {
      const arcs = rings(canvas, extra).flat();
      expect(arcs.reduce((sum, arc) => sum + arcLength(arc), 0), name).toBeLessThan(400_000);
      expect(arcs.reduce((sum, { points }) => sum + points.length / 2, 0), name).toBeLessThan(20_000);
      for (let top = 0; top <= canvas.height - 800; top += 400) {
        const spans = arcs.map(({ points }) => pointsOf(points).map(({ y }) => y));
        expect(spans.some((ys) => Math.min(...ys) <= top + 800 && Math.max(...ys) >= top), `${name} ${top}`).toBe(true);
      }
    }
  });

  it("간격보다 작은 페이지에도 하나는 긋고, 빈 페이지에는 긋지 않는다", () => {
    expect(rings({ width: 100, height: 100 }, { centerX: 800, centerY: 50, guideSpacing: 512 })).toHaveLength(1);
    expect(rings({ width: 100, height: 100 }, { guideSpacing: 512 })).toHaveLength(1);
    for (const canvas of EMPTY) expect(rings(canvas, { centerX: 0, centerY: 0 })).toEqual([]);
  });
});
