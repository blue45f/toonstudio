import { describe, expect, it } from "vitest";

import { createSmudgeGround, SMUDGE_GROUND_SCALE, type SmudgeGround } from "./smudge-ground";

const W = 240, H = 200;

/** 빨강이 x, 초록이 y 인 그림. 읽은 색이 곧 읽은 자리의 평균이다. */
function mapOfPlaces(): Uint8ClampedArray {
  const data = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y += 1) for (let x = 0; x < W; x += 1) data.set([x, y, 0, 255], (y * W + x) * 4);
  return data;
}

/** (x, y)가 끌어올 색: 두 절반의 평균. 색은 알파를 곱한 값, 알파는 0..255. */
function pulled({ redBlue, greenAlpha, left, top, across, near, far }: SmudgeGround, x: number, y: number): number[] {
  const at = (y - top) * across + x - left;
  const sum = (pick: (packed: number) => number, plane: Uint32Array) => (pick(plane[at + near]!) + pick(plane[at + far]!)) / SMUDGE_GROUND_SCALE / 2;
  const low = (packed: number) => packed & 0xffff, high = (packed: number) => packed >>> 16;
  return [sum(low, redBlue), sum(low, greenAlpha), sum(high, redBlue), sum(high, greenAlpha)];
}

const box = { minX: 90, minY: 80, maxX: 130, maxY: 120 };
const corners = [[90, 80], [130, 80], [111, 97], [90, 120], [130, 120]] as const;

describe("문지르기 도장이 끌어올 색", () => {
  it("어느 쪽으로 얼마나 움직이든, 읽는 자리의 평균은 꼭 앞 도장 자리다", () => {
    const data = mapOfPlaces();
    const ground = createSmudgeGround(20, 44, W, H);
    for (let shiftX = -45; shiftX <= 45; shiftX += 1) {
      for (let shiftY = -39; shiftY <= 39; shiftY += 1) {
        ground.take(data, box, shiftX, shiftY, true);
        const reads = corners.map(([x, y]) => pulled(ground, x, y).slice(0, 2));
        expect(reads).toEqual(corners.map(([x, y]) => [x + shiftX, y + shiftY]));
      }
    }
  });

  /** 왼쪽으로 distance 칸씩 옮길 때, 칸마다 색에서 차지하는 몫. */
  function sharesOfPlaces(ground: SmudgeGround, distance: number): number[] {
    return Array.from({ length: distance * 2 + 1 }, (_, place) => {
      const data = new Uint8ClampedArray(W * H * 4);
      data.set([255, 0, 0, 255], (97 * W + 111 - place) * 4);
      ground.take(data, box, -distance, 0, true);
      return pulled(ground, 111, 97)[0]! / 255;
    });
  }

  it("두 칸부터 서른한 칸까지는, 두 도장 뒤까지 지나온 칸을 하나도 빼놓지 않고 읽는다", () => {
    const ground = createSmudgeGround(20, 32, W, H);
    const missed: string[] = [];
    for (let distance = 2; distance <= 31; distance += 1) {
      sharesOfPlaces(ground, distance).forEach((share, place) => {
        if (!(share > 0)) missed.push(`${distance}칸 움직일 때 ${place}번째 칸`);
      });
    }
    expect(missed).toEqual([]);
  });

  it("더 멀리 옮기는 큰 붓도 예순네 자리를 겹치지 않게, 고른 간격으로 읽는다", () => {
    const ground = createSmudgeGround(20, 56, W, H);
    const shares = sharesOfPlaces(ground, 50);
    const places = shares.flatMap((share, place) => (share > 0 ? [place] : []));
    expect(places).toHaveLength(64);
    expect(new Set(shares.filter((share) => share > 0))).toEqual(new Set([1 / 64]));
    expect(Math.max(...places.slice(1).map((place, index) => place - places[index]!))).toBeLessThanOrEqual(2);
  });

  it("움직임이 커도 그 사이를 촘촘히 나눠 읽는다: 3픽셀 선은 어느 자리에서든 비슷한 몫으로 읽힌다", () => {
    const ground = createSmudgeGround(20, 40, W, H);
    // 왼쪽으로 distance 와 그다음 두 칸에 걸친 세로 선. 읽는 길이 끝나는 80칸 안에 통째로 들어가는 자리만 본다.
    const reads = Array.from({ length: 78 }, (_, distance) => {
      const data = new Uint8ClampedArray(W * H * 4);
      for (let y = 0; y < H; y += 1) for (const step of [0, 1, 2]) data.set([255, 0, 0, 255], (y * W + 111 - distance - step) * 4);
      ground.take(data, box, -40, 0, true);
      return pulled(ground, 111, 97)[0]!;
    });
    expect(Math.min(...reads)).toBeGreaterThan(0);
    expect(Math.max(...reads) / Math.min(...reads)).toBeLessThanOrEqual(1.5);
  });

  it("그림 밖은 가장자리 색으로 친다", () => {
    const data = mapOfPlaces();
    const ground = createSmudgeGround(20, 20, W, H);
    ground.take(data, { minX: 0, minY: 0, maxX: 20, maxY: 20 }, -20, -10, true);
    expect(pulled(ground, 0, 0).slice(0, 2)).toEqual([0, 0]);
    ground.take(data, { minX: W - 21, minY: H - 21, maxX: W - 1, maxY: H - 1 }, 20, 10, true);
    expect(pulled(ground, W - 1, H - 1).slice(0, 2)).toEqual([W - 1, H - 1]);
  });

  it("그림보다 큰 붓도 그림에 필요한 만큼만 잡는다", () => {
    const data = mapOfPlaces();
    const ground = createSmudgeGround(3000, 40, W, H);
    expect(ground.held.length / 4).toBe((W + 82) * (H + 82)); // 그림에 두 도장만큼의 여유를 더한 크기
    for (const [shiftX, shiftY] of [[40, 40], [-40, 40], [40, -40], [-40, -40]] as const) {
      ground.take(data, { minX: 0, minY: 0, maxX: W - 1, maxY: H - 1 }, shiftX, shiftY, true);
      expect(pulled(ground, 120, 100).slice(0, 2)).toEqual([120 + shiftX, 100 + shiftY]);
    }
  });

  it("투명한 픽셀의 색은 섞이지 않고, 알파만 옅어진다", () => {
    const data = new Uint8ClampedArray(W * H * 4);
    for (let y = 0; y < H; y += 1) for (let x = 0; x < W; x += 1) data.set(x < 100 ? [200, 100, 40, 255] : [9, 9, 9, 0], (y * W + x) * 4);
    const ground = createSmudgeGround(20, 20, W, H);
    ground.take(data, box, -16, 0, true);
    const [red, green, blue, alpha] = pulled(ground, 112, 97);
    expect(alpha).toBeGreaterThan(20);
    expect(alpha).toBeLessThan(235);
    expect([red! / alpha!, green! / alpha!, blue! / alpha!].map((value) => Math.round(value * 255))).toEqual([200, 100, 40]);
  });

  it("뜬 뒤에 그림을 바꿔도 뜬 색은 그대로다", () => {
    const data = mapOfPlaces();
    const ground = createSmudgeGround(20, 20, W, H);
    ground.take(data, box, -8, 4, true);
    data.fill(0);
    expect(pulled(ground, 111, 97).slice(0, 2)).toEqual([103, 101]);
    expect([...ground.held.subarray(((97 - ground.top) * ground.across + 111 - ground.left) * 4).subarray(0, 2)]).toEqual([111, 97]);
  });
});
