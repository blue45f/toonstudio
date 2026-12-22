import { describe, expect, it } from "vitest";
import {
  clipImagePlane,
  clipPlaneGrid,
  fadeClipPlane,
  layClipPlane,
  multiplyClipPlanes,
  paintClipInk,
  paintClipRings,
  type ClipPlane,
  type ClipPlaneGrid,
} from "./clip-plane";

const pace = async (): Promise<void> => {};
/** 페이지 1px이 칸 하나인 그림. */
const grid = (width: number, height: number, step = 1): ClipPlaneGrid => ({ step, width, height, density: 1 });
const rows = (plane: ClipPlane, width: number): readonly (readonly number[])[] => Array.from({ length: plane.length / width }, (_row, row) => [...plane.subarray(row * width, (row + 1) * width)]);
/** 덮은 넓이(칸). */
const area = (plane: ClipPlane): number => plane.reduce((sum, value) => sum + value, 0) / 255;

describe("clipPlaneGrid", () => {
  it("칸은 페이지 화소의 절반보다 크지 않고, 캔버스 화소보다 작지 않다", () => {
    const wide = clipPlaneGrid({ width: 6071, height: 8598 }, 800 / 6071);
    expect(wide).toMatchObject({ step: 3, width: 2024, height: 2866 });
    expect(wide.density).toBeCloseTo(6071 / 800 / 3, 9);
    expect(clipPlaneGrid({ width: 3541, height: 5016 }, 800 / 3541)).toMatchObject({ step: 2, width: 1771, height: 2508 });
    expect(clipPlaneGrid({ width: 800, height: 12_249 }, 1)).toEqual({ step: 1, width: 800, height: 12_249, density: 1 });
  });

  it("아주 큰 캔버스에서는 칸을 키워 그림 하나를 1,600만 칸 안에 둔다", () => {
    const { step, width, height } = clipPlaneGrid({ width: 800, height: 100_000 }, 1);
    expect(step).toBe(3);
    expect(width * height).toBeLessThanOrEqual(16_777_216);
  });
});

describe("clipImagePlane", () => {
  it("칸마다 든 화소를 평균하고, 그림 밖은 정한 값으로 센다", async () => {
    const image = { extent: { x: 1, y: 0, width: 3, height: 2 }, data: Uint8Array.of(100, 200, 40, 0, 100, 80), stride: 1, channel: 0, outside: 20 };
    // 첫 칸: 밖 둘(20)과 100·0. 둘째 칸: 200·40·100·80.
    expect(rows(await clipImagePlane(grid(3, 2, 2), image, null, pace), 3)).toEqual([[35, 105, 20], [20, 20, 20]]);
  });

  it("RGBA 그림에서는 알파만 읽고, 캔버스 밖으로 나간 부분은 버린다", async () => {
    const data = Uint8Array.from({ length: 4 * 4 }, (_value, index) => (index % 4 === 3 ? 50 * ((index + 1) / 4) : 255));
    const image = { extent: { x: -1, y: 0, width: 4, height: 1 }, data, stride: 4, channel: 3, outside: 0 };
    expect(rows(await clipImagePlane(grid(2, 1), image, null, pace), 2)).toEqual([[100, 150]]);
  });

  it("옮겨 그린 그림은 칸의 가운데가 놓이는 화소를 읽는다", async () => {
    const image = { extent: { x: 0, y: 0, width: 2, height: 2 }, data: Uint8Array.of(1, 2, 3, 4), stride: 1, channel: 0, outside: 9 };
    // 그림을 두 배로 키워 오른쪽으로 1 옮긴 자리.
    const toImage = ({ x, y }: { readonly x: number; readonly y: number }) => ({ x: (x - 1) / 2, y: y / 2 });
    expect(rows(await clipImagePlane(grid(6, 3), image, toImage, pace), 6)).toEqual([[9, 1, 1, 2, 2, 9], [9, 1, 1, 2, 2, 9], [9, 3, 3, 4, 4, 9]]);
    // 크기가 0이 된 그림은 아무 곳도 덮지 않는다.
    expect([...(await clipImagePlane(grid(2, 1), image, () => ({ x: Number.NaN, y: Infinity }), pace))]).toEqual([9, 9]);
  });

  it("줄을 나눠 가며 쉰다", async () => {
    const image = { extent: { x: 0, y: 0, width: 1, height: 1 }, data: Uint8Array.of(1), stride: 1, channel: 0, outside: 0 };
    const stopped = new Error("취소");
    const failing = (after: number) => async (): Promise<void> => {
      after -= 1;
      if (after < 0) throw stopped;
    };
    await expect(clipImagePlane(grid(1, 200), image, null, failing(2))).rejects.toBe(stopped);
    await expect(clipImagePlane(grid(1, 200), image, (point) => point, failing(2))).rejects.toBe(stopped);
  });
});

describe("칸마다 하는 계산", () => {
  it("두 그림을 곱하고, null은 모든 곳을 덮는 것으로 본다", () => {
    const first = Uint8Array.of(255, 128, 0, 100);
    expect([...multiplyClipPlanes(first, Uint8Array.of(10, 128, 255, 255))!]).toEqual([10, 64, 0, 100]);
    expect(multiplyClipPlanes(first, null)).toBe(first);
    expect(multiplyClipPlanes(null, first)).toBe(first);
    expect(multiplyClipPlanes(null, null)).toBeNull();
  });

  it("옅게 하고, 위에 겹친다", () => {
    const plane = Uint8Array.of(0, 100, 255);
    expect([...fadeClipPlane(plane, 0.5)]).toEqual([0, 50, 128]);
    expect(fadeClipPlane(plane, 1)).toBe(plane);
    layClipPlane(plane, Uint8Array.of(200, 255, 9), 0.5);
    // 100 위에 절반짜리 255: 100 + 155 ÷ 2.
    expect([...plane]).toEqual([100, 178, 255]);
  });
});

describe("paintClipInk", () => {
  const lines = [
    { name: "가로 선", ink: { x: [10, 50], y: [20, 20], radius: [3, 3] }, expected: 40 * 6 + Math.PI * 9 },
    { name: "비스듬한 선", ink: { x: [10, 50], y: [10, 40], radius: [4, 4] }, expected: 50 * 8 + Math.PI * 16 },
    { name: "위로 가며 가늘어지는 선", ink: { x: [20, 30], y: [50, 10], radius: [6, 2] }, expected: Math.hypot(10, 40) * 8 + (Math.PI * (36 + 4)) / 2 },
    { name: "꺾인 선", ink: { x: [10, 40, 40], y: [10, 10, 40], radius: [2, 2, 2] }, expected: 60 * 4 + Math.PI * 4 },
    { name: "점 하나", ink: { x: [30], y: [30], radius: [5] }, expected: Math.PI * 25 },
    { name: "칸보다 가는 선", ink: { x: [10, 50], y: [20.5, 20.5], radius: [0.2, 0.2] }, expected: 40 * 0.4 },
  ];
  it.each(lines)("$name: 덮은 넓이가 선의 넓이와 같다", ({ ink, expected }) => {
    const plane = new Uint8Array(60 * 60);
    paintClipInk(plane, grid(60, 60), ink, 1);
    expect(Math.abs(area(plane) / expected - 1)).toBeLessThan(0.05);
    const faint = new Uint8Array(60 * 60);
    paintClipInk(faint, grid(60, 60), ink, 0.5);
    expect(Math.abs(area(faint) / area(plane) - 0.5)).toBeLessThan(0.02);
  });

  it("페이지 좌표를 칸으로 바꾸고, 캔버스 밖은 그리지 않는다", () => {
    const plane = new Uint8Array(20 * 20);
    paintClipInk(plane, { step: 1, width: 20, height: 20, density: 2 }, { x: [5, 500], y: [5, 5], radius: [1, 1] }, 1);
    // 반지름 2칸, 가로 10칸째부터 오른쪽 끝까지.
    expect(plane[10 * 20 + 19]).toBe(255);
    expect(plane[10 * 20 + 7]).toBe(0);
    expect(area(plane)).toBeCloseTo(10 * 4 + (Math.PI * 4) / 2, 0);
  });

  it("이미 진한 칸은 옅게 하지 않는다", () => {
    const plane = new Uint8Array(9).fill(200);
    paintClipInk(plane, grid(3, 3), { x: [1.5], y: [1.5], radius: [2] }, 0.5);
    expect([...plane]).toEqual(new Array(9).fill(200));
  });
});

describe("paintClipRings", () => {
  const paint = (rings: readonly (readonly number[])[], rule: "evenodd" | "nonzero", opacity = 1, density = 1): ClipPlane => {
    const plane = new Uint8Array(8 * 6);
    paintClipRings(plane, { ...grid(8, 6), density }, rings, rule, opacity);
    return plane;
  };
  const box = (left: number, top: number, right: number, bottom: number): readonly number[] => [left, top, right, top, right, bottom, left, bottom];

  it("둘레 안쪽을 덮은 넓이만큼 칠한다", () => {
    expect(rows(paint([box(1, 1, 4, 3)], "evenodd"), 8)).toEqual([
      [0, 0, 0, 0, 0, 0, 0, 0],
      [0, 255, 255, 255, 0, 0, 0, 0],
      [0, 255, 255, 255, 0, 0, 0, 0],
      [0, 0, 0, 0, 0, 0, 0, 0],
      [0, 0, 0, 0, 0, 0, 0, 0],
      [0, 0, 0, 0, 0, 0, 0, 0],
    ]);
    expect(area(paint([box(1.25, 1.5, 4.75, 3)], "evenodd"))).toBeCloseTo(3.5 * 1.5, 1);
    expect(area(paint([[0, 0, 8, 0, 0, 6]], "evenodd"))).toBeCloseTo(24, 0);
    expect(area(paint([box(1, 1, 2, 2)], "evenodd", 1, 2))).toBeCloseTo(4, 1);
    expect(paint([box(1, 1, 4, 3)], "evenodd", 0.5)[9]).toBe(128);
  });

  it("짝홀 규칙은 겹친 곳을 비우고, 돈 횟수 규칙은 채운다", () => {
    const rings = [box(0, 0, 6, 6), box(2, 2, 4, 4)];
    expect(area(paint(rings, "evenodd"))).toBeCloseTo(32, 5);
    expect(area(paint(rings, "nonzero"))).toBeCloseTo(36, 5);
    // 반대로 도는 둘레는 돈 횟수 규칙에서도 비운다.
    expect(area(paint([rings[0]!, [2, 2, 2, 4, 4, 4, 4, 2]], "nonzero"))).toBeCloseTo(32, 5);
  });

  it("캔버스 밖으로 나간 부분은 버리고, 둘레가 없으면 그대로 둔다", () => {
    expect(area(paint([box(-5, -5, 3, 2)], "nonzero"))).toBeCloseTo(6, 5);
    expect(area(paint([box(9, 0, 12, 4)], "nonzero"))).toBe(0);
    expect(area(paint([], "evenodd"))).toBe(0);
  });
});
