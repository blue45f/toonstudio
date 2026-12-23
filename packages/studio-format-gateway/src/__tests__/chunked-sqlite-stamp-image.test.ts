/** 끝 모양 그림을 찍을 때 화소마다 뽑는 자리를, 자리를 곧바로 되돌려 셈한 값과 견준다. */
import { describe, expect, it } from "vitest";

import { seededRandom } from "../../../../tests/corpus/formats/chunked-sqlite-stroke-fixtures";
import { CLIP_SINES } from "../chunked-sqlite-degree-sine";
import { CLIP_TIP_UNIT, clipTipPicture, layClipTip } from "../chunked-sqlite-stamp-image";

import type { ClipBrushStamp } from "../chunked-sqlite-brush-stamp";
import type { ClipPicture } from "../chunked-sqlite-picture";
import type { ClipStampClip } from "../chunked-sqlite-stamp-round";

const WIDE: ClipStampClip = { left: -1000, top: -1000, right: 1000, bottom: 1000 };

const pictureOf = (width: number, height: number): ClipPicture => ({ width, height, data: new Uint8Array(width * height * 4).fill(255) });

const stampOf = (more: Partial<ClipBrushStamp>): ClipBrushStamp => ({
  size: 4,
  opacity: 1,
  flow: 1,
  thickness: 1,
  rotation: 0,
  step: 1,
  antiAlias: 0,
  thicknessAxisFlag: false,
  textureDensity: 1,
  mirror: false,
  tipEnded: false,
  ...more,
});

/** 화소마다 뽑는 그림의 자리. 안티에일리어싱이 켜져 있으면 넷이다. */
type Samples = ReadonlyMap<string, readonly (readonly [number, number])[]>;

function samplesOf(x: number, y: number, picture: ClipPicture, stamp: ClipBrushStamp, clip = WIDE): Samples {
  const samples = new Map<string, readonly (readonly [number, number])[]>();
  layClipTip(x, y, picture, stamp, clip, (from, to, line, upper, lower) => {
    expect(Math.floor(from / 256) === Math.floor(to / 256)).toBe(true);
    // 폭이 없는 구간에서도 읽을 수 있는 자리를 넘긴다.
    for (const source of lower === null ? [upper] : [upper, lower]) expect([source.u, source.v, source.du, source.dv].every(Number.isSafeInteger)).toBe(true);
    for (let column = from; column <= to; column += 1) {
      const key = `${column},${line}`;
      if (samples.has(key)) throw new Error(`${key}를 두 번 칠했다`);
      const steps = lower === null ? [column - from] : [2 * (column - from), 2 * (column - from) + 1];
      samples.set(key, [upper, ...(lower === null ? [] : [lower])].flatMap((source) => steps.map((step) => [(source.u + step * source.du) / CLIP_TIP_UNIT, (source.v + step * source.dv) / CLIP_TIP_UNIT] as const)));
    }
  });
  return samples;
}

describe("clipTipPicture", () => {
  const picture = pictureOf(64, 32);
  const widthWith = (size: number, antiAlias: number): number => clipTipPicture(picture, { size, antiAlias }).width;

  it("안티에일리어싱이 0·1이면 원본을, 2면 배율보다 작지 않은 단계를, 3이면 한 단계 더 줄인 것을 쓴다", () => {
    expect([widthWith(4, 0), widthWith(4, 1)]).toEqual([64, 64]);
    // 배율 = 2 × 크기 ÷ 64.
    expect([widthWith(17, 2), widthWith(16, 2), widthWith(9, 2), widthWith(8, 2), widthWith(1, 2)]).toEqual([64, 32, 32, 16, 16]);
    expect([widthWith(33, 3), widthWith(32, 3), widthWith(16, 3)]).toEqual([64, 32, 16]);
  });
});

describe("돌리지 않은 그림", () => {
  it("배율이 1이면 화소를 하나씩 옮긴다", () => {
    // 8×8 그림을 크기 4로 (10, 20)에 찍으면 (6, 16)에서 시작한다.
    const samples = samplesOf(10, 20, pictureOf(8, 8), stampOf({}));
    expect(samples.size).toBe(64);
    expect([samples.get("6,16"), samples.get("13,16"), samples.get("6,23")]).toEqual([[[0.5, 0.5]], [[7.5, 0.5]], [[0.5, 7.5]]]);
  });

  it("안티에일리어싱이 켜져 있으면 왼쪽 위와 반 칸 옆에서 넷을 뽑는다", () => {
    const samples = samplesOf(10, 20, pictureOf(8, 8), stampOf({ antiAlias: 1 }));
    expect(samples.get("7,17")).toEqual([[1, 1], [1.5, 1], [1, 1.5], [1.5, 1.5]]);
  });

  it.each([0, 1])("안티에일리어싱 %s: 자리가 어긋나거나 크기가 달라도 화소의 자리를 되돌린 곳에서 뽑는다", (antiAlias) => {
    const random = seededRandom(antiAlias + 1);
    for (let round = 0; round < 40; round += 1) {
      const picture = pictureOf(3 + Math.floor(random() * 30), 3 + Math.floor(random() * 30));
      const [x, y, size, thickness] = [random() * 600 - 300, random() * 600 - 300, 2 + random() * 30, 0.4 + random()];
      const thicknessAxisFlag = round % 2 === 1;
      const scale = (2 * size) / Math.max(picture.width, picture.height);
      const [scaleX, scaleY] = thicknessAxisFlag ? [scale, scale * thickness] : [scale * thickness, scale];
      const [left, top] = [x - (picture.width * scaleX) / 2, y - (picture.height * scaleY) / 2];
      const samples = samplesOf(x, y, picture, stampOf({ size, thickness, thicknessAxisFlag, antiAlias }));
      const [columns, rows] = [Math.ceil(x + (picture.width * scaleX) / 2) - Math.floor(left), Math.ceil(y + (picture.height * scaleY) / 2) - Math.floor(top)];
      expect(samples.size).toBe(columns * rows);
      for (const [key, spots] of samples) {
        const [column, row] = key.split(",").map(Number) as [number, number];
        const shifts = antiAlias === 0 ? [[0.5, 0.5]] : [[0, 0], [0.5, 0], [0, 0.5], [0.5, 0.5]];
        spots.forEach(([u, v], index) => {
          expect(Math.abs(u - (column + shifts[index]![0]! - left) / scaleX)).toBeLessThan(0.02);
          expect(Math.abs(v - (row + shifts[index]![1]! - top) / scaleY)).toBeLessThan(0.02);
        });
      }
    }
  });
});

describe("돌리거나 뒤집은 그림", () => {
  it("90도 돌리면 그림의 가로가 아래로, 세로가 왼쪽으로 간다", () => {
    const samples = samplesOf(10, 20, pictureOf(8, 8), stampOf({ rotation: 90 }));
    // 가로줄의 위쪽 가장자리에서 뽑으므로 가로 자리는 정수에 놓인다.
    expect([samples.get("13,16"), samples.get("6,16"), samples.get("13,23")]).toEqual([[[0, 0.5]], [[0, 7.5]], [[7, 0.5]]]);
  });

  it("180도 돌린 그림과 좌우로 뒤집은 그림", () => {
    const turned = samplesOf(10, 20, pictureOf(8, 8), stampOf({ rotation: 180 }));
    expect([turned.get("6,17"), turned.get("13,17")]).toEqual([[[7.5, 7]], [[0.5, 7]]]);
    const mirrored = samplesOf(10, 20, pictureOf(8, 8), stampOf({ mirror: true }));
    expect([mirrored.get("6,17"), mirrored.get("13,17")]).toEqual([[[7.5, 1]], [[0.5, 1]]]);
  });

  it.each([0, 1])("안티에일리어싱 %s: 안쪽 화소는 화소의 자리를 되돌린 곳에서 뽑는다", (antiAlias) => {
    const random = seededRandom(antiAlias + 11);
    let compared = 0;
    for (let round = 0; round < 60; round += 1) {
      const picture = pictureOf(4 + Math.floor(random() * 30), 4 + Math.floor(random() * 30));
      const [x, y, size, thickness, degrees] = [100 + random() * 500, 100 + random() * 500, 6 + random() * 25, 0.4 + random(), 1 + Math.floor(random() * 359)];
      const [thicknessAxisFlag, mirror] = [round % 2 === 1, round % 3 === 0];
      const scale = (2 * size) / Math.max(picture.width, picture.height);
      const [scaleX, scaleY] = thicknessAxisFlag ? [scale, scale * thickness] : [scale * thickness, scale];
      const [cos, sin] = [Math.cos((degrees * Math.PI) / 180), Math.sin((degrees * Math.PI) / 180)];
      /** 캔버스의 자리를 그림의 자리로 되돌린다. */
      const back = (px: number, py: number): readonly [number, number] => {
        const u = ((px - x) * cos + (py - y) * sin) / scaleX + picture.width / 2;
        return [mirror ? picture.width - u : u, (-(px - x) * sin + (py - y) * cos) / scaleY + picture.height / 2];
      };
      const samples = samplesOf(x, y, picture, stampOf({ size, thickness, thicknessAxisFlag, mirror, rotation: degrees + 0.4, antiAlias }));
      for (const [key, spots] of samples) {
        const [column, row] = key.split(",").map(Number) as [number, number];
        // 가장자리에 걸친 화소는 이웃한 줄이나 변의 자리를 빌려 쓴다.
        const isInside = [[-1, -1], [2, -1], [-1, 2], [2, 2]].every(([dx, dy]) => {
          const [u, v] = back(column + dx!, row + dy!);
          return u > 0 && u < picture.width && v > 0 && v < picture.height;
        });
        if (!isInside) continue;
        if (antiAlias === 0) {
          // 줄의 첫 칸이 변의 자리를 그대로 쓰므로 가로로 한 칸까지 어긋난다.
          const [u, v] = spots[0]!;
          const near = [back(column + 0.5, row), back(column + 1.5, row)];
          expect(u).toBeGreaterThan(Math.min(near[0]![0], near[1]![0]) - 0.05);
          expect(u).toBeLessThan(Math.max(near[0]![0], near[1]![0]) + 0.05);
          expect(v).toBeGreaterThan(Math.min(near[0]![1], near[1]![1]) - 0.05);
          expect(v).toBeLessThan(Math.max(near[0]![1], near[1]![1]) + 0.05);
        } else {
          [[0, 0], [0.5, 0], [0, 0.5], [0.5, 0.5]].forEach(([dx, dy], index) => {
            const [u, v] = back(column + dx!, row + dy!);
            expect(Math.abs(spots[index]![0] - u)).toBeLessThan(0.05);
            expect(Math.abs(spots[index]![1] - v)).toBeLessThan(0.05);
          });
        }
        compared += 1;
      }
      // 덮은 화소의 수는 사각형의 넓이쯤이다.
      const area = picture.width * scaleX * picture.height * scaleY;
      const rim = 2 * (picture.width * scaleX + picture.height * scaleY);
      expect(Math.abs(samples.size - area)).toBeLessThan(rim * (antiAlias === 0 ? 0.6 : 1.2) + 4);
    }
    expect(compared).toBeGreaterThan(20_000);
  });

  /** 볼록한 사각형이 가로줄과 만나는 두 끝. 만나지 않으면 null이다. */
  const crossing = (corners: readonly (readonly [number, number])[], y: number): readonly [number, number] | null => {
    const found = corners.flatMap(([fromX, fromY], index) => {
      const [toX, toY] = corners[(index + 1) % 4]!;
      if (Math.abs(toY - fromY) <= 1e-8 || y < Math.min(fromY, toY) || y > Math.max(fromY, toY)) return [];
      return [fromX + ((y - fromY) / (toY - fromY)) * (toX - fromX)];
    });
    return found.length < 2 ? null : [Math.min(...found), Math.max(...found)];
  };
  const cornersOf = (x: number, y: number, half: number, degrees: number): readonly (readonly [number, number])[] => {
    const [across, down] = [half * CLIP_SINES[degrees + 90]!, half * CLIP_SINES[degrees]!];
    return [[x - across + down, y - down - across], [x + across + down, y + down - across], [x + across - down, y + down + across], [x - across - down, y - down + across]];
  };

  it.each([0, 1])("안티에일리어싱 %s: 줄마다 두 변 사이의 화소를 빠짐없이 넘긴다", (antiAlias) => {
    const random = seededRandom(antiAlias + 90);
    let pointed = 0;
    let drawn = 0;
    for (let round = 0; round < 80; round += 1) {
      const degrees = 1 + Math.floor(random() * 359);
      const size = 2 + random() * 20;
      // 다섯 번에 한 번은 맨 위의 모서리가 화소 줄에 딱 놓인다. 그 줄의 위쪽 구간은 폭이 0이라, 두 변의 차례에 따라 그 줄을 칠하거나 건너뛴다.
      const reach = -Math.min(...cornersOf(0, 0, size, degrees).map(([, y]) => y));
      const [x, y] = [60 + random() * 9, round % 5 === 0 ? 40 + reach : 60 + random() * 9];
      const corners = cornersOf(x, y, size, degrees);
      const isPointed = Math.min(...corners.map(([, at]) => at)) === 40;
      const samples = samplesOf(x, y, pictureOf(16, 16), stampOf({ size, rotation: degrees, antiAlias }));
      const expected: string[] = [];
      for (let line = Math.floor(Math.min(...corners.map(([, at]) => at))); line <= Math.max(...corners.map(([, at]) => at)); line += 1) {
        const upper = crossing(corners, line);
        if (upper === null) continue;
        const lower = antiAlias === 0 ? null : crossing(corners, line + 0.5);
        const [left, right] = [Math.min(upper[0], lower?.[0] ?? Infinity), Math.max(upper[1], lower?.[1] ?? -Infinity)];
        // 변이 끝나는 줄에서는 이어지는 변이나 늘인 변을 쓰므로 견주지 않는다.
        if (antiAlias === 1 && lower === null) continue;
        for (let column = Math.trunc(left); column < (antiAlias === 0 ? Math.trunc(right) : Math.ceil(right)); column += 1) expected.push(`${column},${line}`);
      }
      const rows = new Set(expected.map((key) => key.split(",")[1]));
      if (isPointed && antiAlias === 1) {
        pointed += 1;
        if ([...samples.keys()].some((key) => key.endsWith(",40"))) drawn += 1;
        else rows.delete("40");
      }
      expect([...samples.keys()].filter((key) => rows.has(key.split(",")[1])).toSorted()).toEqual(expected.filter((key) => rows.has(key.split(",")[1])).toSorted());
    }
    if (antiAlias === 1) expect([pointed > 6, drawn > 2]).toEqual([true, true]);
  });

  it("칠할 범위의 밖은 넘기지 않는다", () => {
    const clip = { left: 3, top: 2, right: 11, bottom: 9 };
    for (const more of [{}, { antiAlias: 1 }, { rotation: 33 }, { rotation: 33, antiAlias: 2 }]) {
      const whole = samplesOf(8, 7, pictureOf(16, 12), stampOf({ size: 9, ...more }));
      const cut = samplesOf(8, 7, pictureOf(16, 12), stampOf({ size: 9, ...more }), clip);
      const inside = [...whole].filter(([key]) => {
        const [column, row] = key.split(",").map(Number) as [number, number];
        return column >= 3 && column < 11 && row >= 2 && row < 9;
      });
      expect([...cut.keys()].toSorted()).toEqual(inside.map(([key]) => key).toSorted());
      for (const [key, spots] of inside) spots.forEach(([u, v], index) => expect(Math.hypot(cut.get(key)![index]![0] - u, cut.get(key)![index]![1] - v)).toBeLessThan(0.05));
    }
  });
});
