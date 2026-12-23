/** 안내선: 캔버스 안의 점은 한 바퀴, 밖의 점은 캔버스를 지나는 선만. */
import { describe, expect, it } from "vitest";

import { createStudioRadialGuideSegments } from "../workspace/advanced-ruler-guide-lines";
import { guideRaysTowardCanvas, PERSPECTIVE_FAN_RAY_COUNT, perspectiveFanRays, type StudioGuideRay } from "./studio-guide-rays";

import type { VanishingPoint } from "../studio-perspective-guide";

const WIDTH = 800;
const HEIGHT = 600;
const CANVAS = { width: WIDTH, height: HEIGHT };
const STEP = Math.PI / PERSPECTIVE_FAN_RAY_COUNT;
const vp = (id: string, x: number, y: number): VanishingPoint => ({ id, x, y });

const lengthOf = ({ x1, y1, x2, y2 }: StudioGuideRay): number => Math.hypot(x2 - x1, y2 - y1);
const angleOf = ({ x1, y1, x2, y2 }: StudioGuideRay): number => Math.atan2(y2 - y1, x2 - x1);
/** 선 위에 캔버스 안의 점이 있는지. 선을 잘게 나눠 본다. */
const passesCanvas = ({ x1, y1, x2, y2 }: StudioGuideRay): boolean => Array.from({ length: 2001 }, (_value, index) => index / 2000)
  .some((part) => { const x = x1 + (x2 - x1) * part, y = y1 + (y2 - y1) * part; return x >= 0 && x <= WIDTH && y >= 0 && y <= HEIGHT; });
/** 선을 늘렸을 때 점에서 떨어진 거리. */
const missesBy = (x: number, y: number, ray: StudioGuideRay): number => Math.abs((x - ray.x1) * Math.sin(angleOf(ray)) - (y - ray.y1) * Math.cos(angleOf(ray)));

describe("guideRaysTowardCanvas", () => {
  it("비정상 각도와 무한 좌표는 무시하고 아주 작은 step도 선 수를 제한한다", () => {
    for (const step of [0, -1, Number.NaN, Infinity]) expect(guideRaysTowardCanvas(-5, 5, CANVAS, step)).toBeNull();
    expect(guideRaysTowardCanvas(Infinity, 5, CANVAS, STEP)).toBeNull();
    expect(guideRaysTowardCanvas(-5, 5, { width: Infinity, height: 600 }, STEP)).toBeNull();
    const rays = guideRaysTowardCanvas(-5, 5, CANVAS, Number.MIN_VALUE)!;
    expect(rays.length).toBeLessThanOrEqual(64);
    expect(rays.every((ray) => Object.values(ray).every(Number.isFinite))).toBe(true);
    expect(perspectiveFanRays([vp("a", 100, 100)], WIDTH, HEIGHT, Infinity)).toEqual([]);
  });

  it("점이 캔버스 안이나 가장자리에 있거나 캔버스가 비었으면 null이다", () => {
    for (const [x, y] of [[400, 300], [0, 0], [800, 600], [0, 300], [400, 600]] as const) expect(guideRaysTowardCanvas(x, y, CANVAS, STEP)).toBeNull();
    for (const canvas of [{ width: 0, height: 600 }, { width: 800, height: 0 }, { width: -1, height: 600 }, { width: Number.NaN, height: 600 }]) expect(guideRaysTowardCanvas(-5, 5, canvas, STEP)).toBeNull();
    for (const [x, y] of [[-1, 300], [801, 300], [400, -1], [400, 601]] as const) expect(guideRaysTowardCanvas(x, y, CANVAS, STEP)).not.toBeNull();
  });

  it("아주 먼 점의 선도 아홉 개가 캔버스를 고르게 지난다", () => {
    for (const [x, y] of [[-250_000, 300], [9_000_000, 300], [400, -9_000_000], [30_000, 40_000]] as const) {
      const rays = guideRaysTowardCanvas(x, y, CANVAS, STEP)!;
      expect(rays).toHaveLength(9);
      expect(rays.every(passesCanvas)).toBe(true);
      expect(Math.max(...rays.map((ray) => missesBy(x, y, ray)))).toBeLessThan(0.05);
    }
    // 왼쪽 먼 점의 선은 거의 수평이고, 캔버스의 높이를 아홉으로 나눈 만큼 떨어져 있다. 가운데 선이 처음이다.
    const levels = guideRaysTowardCanvas(-9_000_000, 300, CANVAS, STEP)!.map((ray) => Math.round((ray.y1 + ray.y2) / 2));
    expect(levels).toEqual([300, 233, 367, 167, 433, 100, 500, 33, 567]);
  });

  it("선을 캔버스를 긴 변만큼 넓힌 사각형 안에서만 긋는다", () => {
    for (const [x, y] of [[-9_000_000, 300], [400, 9_000_000], [-5000, -7000]] as const) {
      for (const { x1, y1, x2, y2 } of guideRaysTowardCanvas(x, y, CANVAS, STEP)!) {
        for (const value of [x1, x2]) expect(Math.abs(value - 400)).toBeLessThanOrEqual(1200.01);
        for (const value of [y1, y2]) expect(Math.abs(value - 300)).toBeLessThanOrEqual(1100.01);
      }
    }
    const [middle] = guideRaysTowardCanvas(-9_000_000, 300, CANVAS, STEP)!;
    expect([middle!.x1, middle!.x2].map(Math.round)).toEqual([-800, 1600]);
    const [down] = guideRaysTowardCanvas(400, -9_000_000, CANVAS, STEP)!;
    expect([down!.y1, down!.y2].map(Math.round)).toEqual([-800, 1400]);
  });

  it("가까운 점의 선은 점에서 시작하고, 간격이 캔버스 안의 점과 비슷하다", () => {
    const rays = guideRaysTowardCanvas(-100, 300, CANVAS, STEP)!;
    // 캔버스가 차지하는 각은 143도쯤이라 가운데 선의 양쪽에 여섯씩 긋는다.
    expect(rays).toHaveLength(13);
    for (const ray of rays) expect([ray.x1, ray.y1]).toEqual([-100, 300]);
    const angles = rays.map(angleOf).sort((a, b) => a - b);
    const gaps = angles.slice(1).map((angle, index) => angle - angles[index]!);
    expect(Math.max(...gaps) - Math.min(...gaps)).toBeLessThan(1e-9);
    expect(gaps[0]! / STEP).toBeCloseTo(0.9787, 3);
    expect(rays.every(passesCanvas)).toBe(true);
  });

  it("캔버스를 보는 방향이 각도의 이음매(180도)에 걸려도 캔버스 쪽으로만 긋는다", () => {
    const rays = guideRaysTowardCanvas(900, 300, CANVAS, STEP)!;
    expect(rays.every(passesCanvas)).toBe(true);
    expect(rays.every(({ x1, x2 }) => x2 < x1)).toBe(true);
  });
});

describe("perspectiveFanRays", () => {
  it("소실점이 없거나, 자리가 수가 아니거나, 캔버스나 선의 수가 0 이하면 비어 있다", () => {
    expect(perspectiveFanRays([], WIDTH, HEIGHT)).toEqual([]);
    expect(perspectiveFanRays([vp("a", 100, Number.NaN), vp("b", Number.POSITIVE_INFINITY, 1)], WIDTH, HEIGHT)).toEqual([]);
    expect(perspectiveFanRays([vp("a", 100, 100)], 0, HEIGHT)).toEqual([]);
    expect(perspectiveFanRays([vp("a", 100, 100)], WIDTH, -10)).toEqual([]);
    expect(perspectiveFanRays([vp("a", 100, 100)], WIDTH, HEIGHT, 0)).toEqual([]);
  });

  it("캔버스 안의 소실점은 선을 `rayCount`개 긋고, 선의 가운데가 소실점이다", () => {
    const points = [vp("a", 100, 100), vp("b", 700, 500)];
    expect(perspectiveFanRays(points, WIDTH, HEIGHT)).toHaveLength(2 * PERSPECTIVE_FAN_RAY_COUNT);
    expect(perspectiveFanRays(points.slice(0, 1), WIDTH, HEIGHT, 1)).toHaveLength(1);
    const rays = perspectiveFanRays(points, WIDTH, HEIGHT, 6);
    expect(rays.map(({ vpId }) => vpId)).toEqual([...Array(6).fill("a"), ...Array(6).fill("b")]);
    for (const ray of rays) {
      const source = points.find((point) => point.id === ray.vpId)!;
      expect((ray.x1 + ray.x2) / 2).toBeCloseTo(source.x, 6);
      expect((ray.y1 + ray.y2) / 2).toBeCloseTo(source.y, 6);
      // 가장 먼 모서리(700, 500 떨어짐)까지의 거리에 긴 변의 25%를 더한 길이가 양쪽으로 뻗는다.
      expect(lengthOf(ray)).toBeCloseTo(2 * (Math.hypot(700, 500) + 200), 6);
    }
    expect(rays.slice(0, 6).map((ray) => Math.round((angleOf(ray) * 180) / Math.PI))).toEqual([0, 30, 60, 90, 120, 150]);
  });

  it("캔버스 밖의 소실점은 캔버스를 지나는 선만 긋는다", () => {
    const rays = perspectiveFanRays([vp("안", 100, 100), vp("밖", 340, -65_000)], WIDTH, HEIGHT);
    const outside = rays.filter(({ vpId }) => vpId === "밖");
    expect(outside).toHaveLength(9);
    expect(outside.every(passesCanvas)).toBe(true);
    expect(rays).toHaveLength(PERSPECTIVE_FAN_RAY_COUNT + 9);
  });
});

describe("방사선 자의 안내선", () => {
  const ruler = (centerX: number, centerY: number) => ({ id: "r", centerX, centerY });

  it("중심이 캔버스 밖이면 캔버스를 지나는 선을 긋고, 안이면 한 바퀴를 고르게 나눈다", () => {
    const outside = createStudioRadialGuideSegments(ruler(-20_000, 300), { canvas: CANVAS });
    expect(outside).toHaveLength(9);
    expect(outside.every(passesCanvas)).toBe(true);
    expect(createStudioRadialGuideSegments(ruler(400, 300), { canvas: CANVAS })).toEqual(createStudioRadialGuideSegments(ruler(400, 300)));
    expect(createStudioRadialGuideSegments(ruler(-20_000, 300))).toHaveLength(12);
  });

  it("선의 수를 늘리면 가까운 중심의 선도 촘촘해진다", () => {
    const count = (rayCount?: number) => createStudioRadialGuideSegments(ruler(-10, 300), { canvas: CANVAS, ...(rayCount === undefined ? {} : { rayCount }) }).length;
    expect([count(), count(24), count(64)]).toEqual([9, 13, 33]);
  });
});
