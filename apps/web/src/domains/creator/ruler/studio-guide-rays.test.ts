/** 안내선: 캔버스 안의 점은 한 바퀴, 밖의 점은 캔버스를 지나는 선만. 긴 캔버스에서는 어느 화면에나 선이 있다. */
import { describe, expect, it } from "vitest";

import { createStudioRadialGuideSegments } from "../workspace/advanced-ruler-guide-lines";
import { guideRaysTowardCanvas, PERSPECTIVE_FAN_RAY_COUNT, perspectiveFanRays, type StudioGuideRay } from "./studio-guide-rays";

import type { VanishingPoint } from "../studio-perspective-guide";

const WIDTH = 800;
const HEIGHT = 600;
const CANVAS = { width: WIDTH, height: HEIGHT };
const TALL = { width: 720, height: 30_000 };
const STEP = Math.PI / PERSPECTIVE_FAN_RAY_COUNT;
const vp = (id: string, x: number, y: number): VanishingPoint => ({ id, x, y });

const lengthOf = ({ x1, y1, x2, y2 }: StudioGuideRay): number => Math.hypot(x2 - x1, y2 - y1);
const angleOf = ({ x1, y1, x2, y2 }: StudioGuideRay): number => Math.atan2(y2 - y1, x2 - x1);
/** 선 위에 캔버스 안의 점이 있는지. 선을 잘게 나눠 본다. */
const passesCanvas = ({ x1, y1, x2, y2 }: StudioGuideRay): boolean => Array.from({ length: 2001 }, (_value, index) => index / 2000)
  .some((part) => { const x = x1 + (x2 - x1) * part, y = y1 + (y2 - y1) * part; return x >= 0 && x <= WIDTH && y >= 0 && y <= HEIGHT; });
/** 선을 늘렸을 때 점에서 떨어진 거리. */
const missesBy = (x: number, y: number, ray: StudioGuideRay): number => Math.abs((x - ray.x1) * Math.sin(angleOf(ray)) - (y - ray.y1) * Math.cos(angleOf(ray)));
/** 선의 두 끝이 캔버스 안에 있는지. */
const staysInside = ({ x1, y1, x2, y2 }: StudioGuideRay, { width, height }: { width: number; height: number }): boolean =>
  [[x1, y1], [x2, y2]].every(([x = 0, y = 0]) => x >= -0.01 && x <= width + 0.01 && y >= -0.01 && y <= height + 0.01);
/** 긴 페이지를 높이 800px인 화면으로 훑을 때, 화면 하나에 보이는 선의 가장 적은 수. */
const fewestInView = (rays: readonly StudioGuideRay[]): number => Math.min(...Array.from({ length: 74 }, (_value, index) => index * 400)
  .map((top) => rays.filter(({ y1, y2 }) => Math.min(y1, y2) <= top + 800 && Math.max(y1, y2) >= top).length));
const totalLength = (rays: readonly StudioGuideRay[]): number => rays.reduce((sum, ray) => sum + lengthOf(ray), 0);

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
    expect(levels[0]).toBe(300);
    expect(levels.sort((a, b) => a - b)).toEqual([33, 100, 167, 233, 300, 367, 433, 500, 567]);
  });

  it("먼 점의 선은 캔버스의 끝에서 끝까지만 긋는다", () => {
    for (const [x, y] of [[-9_000_000, 300], [400, 9_000_000], [-5000, -7000], [-300, 300]] as const) {
      const rays = guideRaysTowardCanvas(x, y, CANVAS, STEP)!;
      expect(rays.every((ray) => staysInside(ray, CANVAS))).toBe(true);
      expect(rays.every(passesCanvas)).toBe(true);
    }
    const [middle] = guideRaysTowardCanvas(-9_000_000, 300, CANVAS, STEP)!;
    expect([middle!.x1, middle!.x2].map(Math.round)).toEqual([0, 800]);
    const [down] = guideRaysTowardCanvas(400, -9_000_000, CANVAS, STEP)!;
    expect([down!.y1, down!.y2].map(Math.round)).toEqual([0, 600]);
  });

  it("가까운 점의 선은 점에서 시작하고, 간격이 캔버스 안의 점과 같다", () => {
    const rays = guideRaysTowardCanvas(-100, 300, CANVAS, STEP)!;
    // 캔버스가 차지하는 각은 143도쯤이라 가운데 선의 양쪽에 여섯씩 긋는다.
    expect(rays).toHaveLength(13);
    for (const ray of rays) expect([ray.x1, ray.y1]).toEqual([-100, 300]);
    const angles = rays.map(angleOf).sort((a, b) => a - b);
    const gaps = angles.slice(1).map((angle, index) => angle - angles[index]!);
    for (const gap of gaps) expect(gap).toBeCloseTo(STEP, 9);
    expect(rays.every(passesCanvas)).toBe(true);
  });

  it("캔버스를 보는 방향이 각도의 이음매(180도)에 걸려도 캔버스 쪽으로만 긋는다", () => {
    const rays = guideRaysTowardCanvas(900, 300, CANVAS, STEP)!;
    expect(rays.every(passesCanvas)).toBe(true);
    expect(rays.every(({ x1, x2 }) => x2 < x1)).toBe(true);
  });

  it("긴 페이지에서 가로 방향의 선은 200px쯤마다 있다", () => {
    const rays = guideRaysTowardCanvas(-9_000_000, 15_000, TALL, STEP)!;
    const levels = rays.map(({ y1 }) => y1).sort((a, b) => a - b);
    const gaps = levels.slice(1).map((level, index) => level - levels[index]!);
    expect(Math.max(...gaps)).toBeLessThan(201);
    expect(Math.min(...gaps)).toBeGreaterThan(199);
    expect(levels[0]).toBeLessThan(201);
    expect(levels.at(-1)).toBeGreaterThan(29_799);
    expect(fewestInView(rays)).toBeGreaterThanOrEqual(3);
  });

  it("긴 페이지의 어느 화면에서도 선이 보이고, 선을 모두 이어도 길지 않다", () => {
    const points = [[9_000_000, 0], [360, -9_000_000], [9_000_000, -9_000_000], [-5_000, 15_000], [-100, 15_000], [360, -300], [721, 29_999], [3_000, 40_000]] as const;
    for (const [x, y] of points) {
      const rays = guideRaysTowardCanvas(x, y, TALL, STEP)!;
      expect(fewestInView(rays), `${x}, ${y}`).toBeGreaterThanOrEqual(1);
      expect(totalLength(rays), `${x}, ${y}`).toBeLessThan(300_000);
    }
  });

  it("가장 큰 페이지에서도 선의 수와 길이가 묶여 있고 페이지 끝까지 닿는다", () => {
    const canvas = { width: 4_000, height: 30_000 };
    for (const [x, y] of [[-9_000_000, 15_000], [2_000, 9_000_000], [-1, 15_000], [-8_000, 15_000], [9_000_000, 9_000_000]] as const) {
      const rays = guideRaysTowardCanvas(x, y, canvas, STEP)!;
      expect(rays.length, `${x}, ${y}`).toBeLessThan(120);
      expect(totalLength(rays), `${x}, ${y}`).toBeLessThan(600_000);
      expect(Math.min(...rays.map(({ y1, y2 }) => Math.min(y1, y2)))).toBeLessThan(500);
      expect(Math.max(...rays.map(({ y1, y2 }) => Math.max(y1, y2)))).toBeGreaterThan(29_500);
    }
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

  it("캔버스 안의 소실점은 선을 `rayCount`개 긋고, 선은 소실점을 지나 캔버스의 끝에서 끝까지 간다", () => {
    const points = [vp("a", 100, 100), vp("b", 700, 500)];
    expect(perspectiveFanRays(points, WIDTH, HEIGHT)).toHaveLength(2 * PERSPECTIVE_FAN_RAY_COUNT);
    expect(perspectiveFanRays(points.slice(0, 1), WIDTH, HEIGHT, 1)).toHaveLength(1);
    const rays = perspectiveFanRays(points, WIDTH, HEIGHT, 6);
    expect(rays.map(({ vpId }) => vpId)).toEqual([...Array(6).fill("a"), ...Array(6).fill("b")]);
    for (const ray of rays) {
      const source = points.find((point) => point.id === ray.vpId)!;
      expect(missesBy(source.x, source.y, ray)).toBeLessThan(1e-9);
      for (const [x, y] of [[ray.x1, ray.y1], [ray.x2, ray.y2]] as const) expect(Math.min(Math.abs(x), Math.abs(x - WIDTH), Math.abs(y), Math.abs(y - HEIGHT))).toBeLessThan(1e-9);
      expect(staysInside(ray, CANVAS)).toBe(true);
    }
    expect(rays.slice(0, 6).map((ray) => Math.round((angleOf(ray) * 180) / Math.PI))).toEqual([0, 30, 60, 90, 120, 150]);
  });

  it("가장자리에 있는 소실점에서도 가장자리를 따라가는 선이 끊기지 않는다", () => {
    const upright = perspectiveFanRays([vp("a", 0, 300)], WIDTH, HEIGHT, 2)[1]!;
    expect([upright.y1, upright.y2].map(Math.round)).toEqual([0, 600]);
  });

  it("긴 페이지 안의 소실점도 어느 화면에서나 선이 보이고, 선을 모두 이어도 길지 않다", () => {
    const rays = perspectiveFanRays([vp("a", 360, 5_000)], TALL.width, TALL.height);
    expect(fewestInView(rays)).toBeGreaterThanOrEqual(1);
    expect(totalLength(rays)).toBeLessThan(100_000);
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
    const inside = createStudioRadialGuideSegments(ruler(400, 300), { canvas: CANVAS, rayCount: 4 });
    expect(inside.map((ray) => Object.values(ray).map(Math.round))).toEqual([[400, 300, 800, 300], [400, 300, 400, 600], [400, 300, 0, 300], [400, 300, 400, 0]]);
    expect(createStudioRadialGuideSegments(ruler(400, 300), { canvas: CANVAS })).toHaveLength(12);
  });

  it("긴 페이지 안의 중심에서도 어느 화면에서나 선이 보인다", () => {
    expect(fewestInView(createStudioRadialGuideSegments(ruler(360, 15_000), { canvas: TALL }))).toBeGreaterThanOrEqual(1);
  });

  it("선의 수를 늘리면 가까운 중심의 선도 촘촘해진다", () => {
    const count = (rayCount?: number) => createStudioRadialGuideSegments(ruler(-10, 300), { canvas: CANVAS, ...(rayCount === undefined ? {} : { rayCount }) }).length;
    expect([count(), count(24), count(64)]).toEqual([11, 13, 31]);
  });

  it("캔버스가 비었으면 긋지 않는다", () => {
    for (const canvas of [{ width: 0, height: 600 }, { width: 800, height: Number.NaN }]) expect(createStudioRadialGuideSegments(ruler(10, 10), { canvas })).toEqual([]);
  });
});
