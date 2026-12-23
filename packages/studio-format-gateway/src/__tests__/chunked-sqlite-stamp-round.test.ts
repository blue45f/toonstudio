/** 둥근 끝이 덮는 화소를, 설계 문서 3.25절의 정의를 화소나 줄마다 따로 셈한 값과 견준다. */
import { describe, expect, it } from "vitest";

import { seededRandom } from "../../../../tests/corpus/formats/chunked-sqlite-stroke-fixtures";
import { clipRoundTip, clipSoftTipProfile, layClipRoundTip, type ClipRoundTip, type ClipStampClip } from "../chunked-sqlite-stamp-round";

const SIDE = 48;
const CLIP: ClipStampClip = { left: 0, top: 0, right: SIDE, bottom: SIDE };
const EDGE = [0, 1.5, 2.5, 3.5];
const FULL = 32_768;

const stamp = (size: number, more: Partial<Parameters<typeof clipRoundTip>[2]> = {}): Parameters<typeof clipRoundTip>[2] => ({ size, thickness: 1, rotation: 0, antiAlias: 0, thicknessAxisFlag: false, ...more });

/** 덮임을 칸마다 적은 판. 같은 칸을 두 번 넘기면 던진다. */
function coverOf(tip: ClipRoundTip | null, clip: ClipStampClip = CLIP): Int32Array {
  const plane = new Int32Array(SIDE * SIDE).fill(-1);
  if (tip === null) return plane.map(() => 0);
  layClipRoundTip(tip, clip, (from, to, y, cover) => {
    for (let x = from; x <= to; x += 1) {
      if (plane[y * SIDE + x] !== -1) throw new Error(`(${x}, ${y})를 두 번 칠했다`);
      plane[y * SIDE + x] = cover;
    }
  });
  return plane.map((value) => Math.max(0, value));
}

const cells = (coverAt: (x: number, y: number) => number): Int32Array => Int32Array.from({ length: SIDE * SIDE }, (_value, index) => coverAt(index % SIDE, Math.floor(index / SIDE)));
const total = (plane: Int32Array): number => plane.reduce((sum, value) => sum + value, 0) / FULL;

describe("clipRoundTip", () => {
  it("두께가 1보다 크면 긴 반지름을 늘리고 짧은 축을 맞바꾼다", () => {
    expect(clipRoundTip(3, 4, stamp(10))).toMatchObject({ x: 3, y: 4, size: 10, ratio: 1 });
    expect(clipRoundTip(0, 0, stamp(10, { thickness: 0.5 }))).toMatchObject({ size: 10, ratio: 0.5, sin: 0, cos: 1 });
    expect(clipRoundTip(0, 0, stamp(10, { thickness: 2 }))).toMatchObject({ size: 20, ratio: 0.5, sin: 1, cos: 0 });
    // 두께가 세로축에 걸리는 설정은 축이 다시 바뀐다.
    expect(clipRoundTip(0, 0, stamp(10, { thickness: 0.5, thicknessAxisFlag: true }))).toMatchObject({ size: 10, sin: 1, cos: 0 });
    expect(clipRoundTip(0, 0, stamp(10, { thickness: 2, thicknessAxisFlag: true }))).toMatchObject({ size: 20, sin: 0, cos: 1 });
  });

  it("회전은 1도로 맞추고, 축을 바꾼 각도는 한 바퀴 안에 둔다", () => {
    const turned = (rotation: number, thicknessAxisFlag = false): readonly number[] => {
      const { sin, cos } = clipRoundTip(0, 0, stamp(10, { thickness: 0.5, rotation, thicknessAxisFlag }))!;
      return [Math.round((Math.atan2(sin, cos) * 180) / Math.PI)];
    };
    expect([turned(29.6), turned(30.4), turned(44.5)]).toEqual([[30], [30], [45]]);
    expect([turned(20, true), turned(270, true), turned(271, true), turned(350, true)]).toEqual([[110], [0], [1], [80]]);
  });

  it("두께가 거의 0이면 찍지 않는다", () => {
    expect(clipRoundTip(0, 0, stamp(10, { thickness: 1e-9 }))).toBeNull();
    expect(clipRoundTip(0, 0, stamp(10, { thickness: 1 + 5e-9 }))!.ratio).toBe(1);
  });
});

describe("원", () => {
  it.each([1, 2, 3])("안티에일리어싱 %s: 화소 가운데에서 가장자리까지의 거리를 가장자리 폭으로 나눈 만큼 덮는다", (antiAlias) => {
    const random = seededRandom(antiAlias);
    for (let round = 0; round < 60; round += 1) {
      const [x, y, size] = [20 + random() * 8, 20 + random() * 8, random() * 14 + 0.2];
      const edge = Math.min(size, EDGE[antiAlias]!);
      const expected = cells((column, row) => {
        const share = (size - Math.hypot(column + 0.5 - x, row + 0.5 - y)) / edge;
        return share >= 1 ? FULL : share > 0 ? Math.trunc(share * FULL) : 0;
      });
      const mine = coverOf(clipRoundTip(x, y, stamp(size, { antiAlias })));
      // 거리를 재는 차례가 달라 끝자리 하나는 다를 수 있다.
      expect(Math.max(...mine.map((value, index) => Math.abs(value - expected[index]!)))).toBeLessThanOrEqual(1);
    }
  });

  it("안티에일리어싱이 없으면 줄마다 (반폭 − 0.4)에 걸친 화소까지 다 덮는다", () => {
    const random = seededRandom(9);
    for (let round = 0; round < 60; round += 1) {
      const [x, y, size] = [20 + random() * 8, 20 + random() * 8, random() * 14 + 0.3];
      const expected = cells((column, row) => {
        const room = size ** 2 - (row + 0.5 - y) ** 2;
        const half = Math.max(0, Math.sqrt(room) - 0.4);
        return room > 0 && column + 1 > x - half && column <= x + half ? FULL : 0;
      });
      expect(coverOf(clipRoundTip(x, y, stamp(size)))).toEqual(expected);
    }
  });

  it("칠할 범위의 밖은 넘기지 않는다", () => {
    const clip = { left: 18, top: 20, right: 30, bottom: 27 };
    for (const antiAlias of [0, 2]) {
      const whole = coverOf(clipRoundTip(24.3, 23.8, stamp(9, { antiAlias })));
      const cut = coverOf(clipRoundTip(24.3, 23.8, stamp(9, { antiAlias })), clip);
      expect(cut).toEqual(whole.map((value, index) => (index % SIDE >= 18 && index % SIDE < 30 && index >= 20 * SIDE && index < 27 * SIDE ? value : 0)));
    }
  });
});

/** 짧은 축이 `degrees`도 방향이고 두 반지름이 (`short`, `long`)인 타원이 가로줄과 만나는 두 자리. 이분법으로 찾는다. */
function ellipseSpan(short: number, long: number, degrees: number, down: number): readonly [number, number] | null {
  const [cos, sin] = [Math.cos((degrees * Math.PI) / 180), Math.sin((degrees * Math.PI) / 180)];
  const at = (across: number): number => ((across * cos + down * sin) / short) ** 2 + ((-across * sin + down * cos) / long) ** 2 - 1;
  // 가장 깊은 자리는 두 끝의 가운데다. 식이 2차라서 세 점으로 꼭짓점을 찾는다.
  const [a, b, c] = [at(-1), at(0), at(1)];
  const middle = (a - c) / (2 * (a - 2 * b + c));
  if (!(at(middle) < 0)) return null;
  const search = (direction: number): number => {
    let [inside, outside] = [0, 4 * long];
    for (let round = 0; round < 80; round += 1) {
      const half = (inside + outside) / 2;
      if (at(middle + direction * half) < 0) inside = half;
      else outside = half;
    }
    return middle + direction * inside;
  };
  return [search(-1), search(1)];
}

describe("타원", () => {
  const shapes = (seed: number, antiAlias: number): readonly { readonly x: number; readonly y: number; readonly size: number; readonly thickness: number; readonly rotation: number }[] => {
    const random = seededRandom(seed);
    return Array.from({ length: 60 }, () => {
      const size = 9 + random() * 9;
      // 짧은 반지름이 가장자리 폭의 절반 + 2보다 크다.
      const least = (EDGE[antiAlias]! / 2 + 2.05) / size;
      return { x: 20 + random() * 8, y: 20 + random() * 8, size, thickness: least + random() * (0.95 - least), rotation: Math.floor(random() * 360) };
    });
  };

  it("안티에일리어싱이 없으면 줄마다 타원 안의 화소를 다 덮고, 오른쪽 끝에서 1.001을 뺀다", () => {
    for (const { x, y, size, thickness, rotation } of shapes(3, 0)) {
      const expected = new Int32Array(SIDE * SIDE);
      for (let row = 0; row < SIDE; row += 1) {
        const span = ellipseSpan(size * thickness, size, rotation, row + 0.5 - y);
        if (span === null) continue;
        for (let column = Math.trunc(x + span[0]); column <= Math.trunc(x + span[1] - 1.001); column += 1) expected[row * SIDE + column] = FULL;
      }
      expect(coverOf(clipRoundTip(x, y, stamp(size, { thickness, rotation })))).toEqual(expected);
    }
  });

  /** 아주 길쭉한 타원의 꼭대기나 바닥이 판의 가운데에 오게 놓은 것. 안쪽 타원이 한쪽으로 쏠린다. */
  const slender = (seed: number, antiAlias: number): ReturnType<typeof shapes> => {
    const random = seededRandom(seed);
    return Array.from({ length: 60 }, (_value, index) => {
      const size = 30 + random() * 300;
      const short = EDGE[antiAlias]! / 2 + 2.05 + random() * 2;
      const rotation = Math.floor(random() * 360);
      const [cos, sin] = [Math.cos((rotation * Math.PI) / 180), Math.sin((rotation * Math.PI) / 180)];
      const reach = Math.sqrt((size * cos) ** 2 + (short * sin) ** 2);
      const side = index % 2 === 0 ? 1 : -1;
      return { x: 24 + random() * 4 - (side * (size ** 2 - short ** 2) * sin * cos) / reach, y: 24 + random() * 8 + side * reach, size, thickness: short / size, rotation };
    });
  };

  /** 한 줄의 덮임. 바깥 타원에서 안쪽 타원까지 고르게 진해지고, 안쪽 타원에 닿지 않는 줄은 위나 아래 끝까지의 거리만큼만 진하다. `seen`에 드문 줄을 센다. */
  const smoothRow = (row: number, antiAlias: number, { x, y, size, thickness, rotation }: ReturnType<typeof shapes>[number], seen: { moved: number; capped: number }): number[] => {
    const [cos, sin] = [Math.cos((rotation * Math.PI) / 180), Math.sin((rotation * Math.PI) / 180)];
    const [short, edge, down] = [size * thickness, EDGE[antiAlias]!, row + 0.5 - y];
    const outer = ellipseSpan(short, size, rotation, down);
    if (outer === null) return new Array<number>(SIDE).fill(0);
    const [left, right] = [x + outer[0] + 0.5, x + outer[1] + 0.4999];
    const [quarter, threeQuarters] = [left + (right - left) / 4, left + ((right - left) * 3) / 4];
    // 안쪽 타원의 폭은 0.01px쯤보다 넓어야 닿은 것으로 친다.
    const [innerShort, innerLong] = [short - edge, size - edge];
    const wide = (innerLong * cos) ** 2 + (innerShort * sin) ** 2;
    const inner = ellipseSpan(innerShort, innerLong, rotation, down);
    let [peak, solidLeft, solidRight] = [1, 0, 0];
    if (inner !== null && ((inner[1] - inner[0]) / 2) * wide > 1) {
      [solidLeft, solidRight] = [x + inner[0] + 0.5, x + inner[1] + 0.4999];
      const width = solidRight - solidLeft;
      if (solidRight < quarter || solidLeft > threeQuarters) seen.moved += 1;
      if (solidRight < quarter) [solidLeft, solidRight] = [quarter - width, quarter];
      if (solidLeft > threeQuarters) [solidLeft, solidRight] = [threeQuarters, threeQuarters + width];
    } else {
      const reach = Math.sqrt((size * cos) ** 2 + (short * sin) ** 2);
      peak = Math.min(1, (row < y ? row - (y - reach) + 1 : y + reach - row - 1) / edge);
      const middle = x - ((innerLong ** 2 - innerShort ** 2) * sin * cos * down) / wide + 0.5;
      if (peak > 0) seen.capped += 1;
      solidLeft = Math.trunc(Math.min(threeQuarters, Math.max(quarter, middle)));
      solidRight = solidLeft;
    }
    return Array.from({ length: SIDE }, (_value, column) => {
      if (peak <= 0 || column < Math.trunc(left) || column >= Math.trunc(right)) return 0;
      let share = 1;
      if (column < Math.trunc(solidLeft)) share = ((column + 1 - left) / (solidLeft - left + 1)) * peak;
      else if (column >= Math.trunc(solidRight)) share = ((right - column - 1) / (right - solidRight + 1)) * peak;
      return Math.trunc(Math.min(1, Math.max(0, share)) * FULL);
    });
  };

  it.each([1, 2, 3])("안티에일리어싱 %s: 줄마다 바깥 타원에서 안쪽 타원까지 고르게 진해진다", (antiAlias) => {
    const seen = { moved: 0, capped: 0 };
    for (const shape of [...shapes(antiAlias + 20, antiAlias), ...shapes(antiAlias + 30, antiAlias), ...slender(antiAlias + 80, antiAlias)]) {
      const mine = coverOf(clipRoundTip(shape.x, shape.y, stamp(shape.size, { ...shape, antiAlias })));
      for (let row = 0; row < SIDE; row += 1) {
        const expected = smoothRow(row, antiAlias, shape, seen);
        const got = [...mine.subarray(row * SIDE, (row + 1) * SIDE)];
        expect(Math.max(...got.map((value, column) => Math.abs(value - expected[column]!)))).toBeLessThanOrEqual(1);
      }
    }
    // 안쪽 구간을 옮기는 줄은 가장자리가 가장 넓고 아주 길쭉한 타원에만 있다.
    expect([seen.capped > 100, antiAlias < 3 || seen.moved > 0]).toEqual([true, true]);
  });

  it("안쪽 타원이 닿지 않는 꼭대기 줄은 꼭대기까지의 거리만큼만 진하다", () => {
    // 곧게 선 타원: 가운데 (24, 24), 가로 8, 세로 12. 타원의 끝은 y = 12와 36이고, 거리는 화소의 아래쪽 가장자리에서 잰다.
    const plane = coverOf(clipRoundTip(24, 24, stamp(12, { thickness: 8 / 12, antiAlias: 1 })));
    const rowOf = (row: number): number => Math.max(...plane.subarray(row * SIDE, (row + 1) * SIDE)) / FULL;
    expect(rowOf(11)).toBe(0);
    // 윗줄은 1px 안쪽이라 1 ÷ 1.5보다 옅고, 아랫줄은 0px이라 비어 있다.
    expect([rowOf(12) > 0.3, rowOf(12) < 2 / 3, rowOf(35)]).toEqual([true, true, 0]);
    expect([rowOf(14), rowOf(24)]).toEqual([1, 1]);
  });

  it.each([1, 2, 3])("안티에일리어싱 %s: 덮은 넓이가 안쪽 타원보다 크고 바깥 타원보다 작다", (antiAlias) => {
    for (const { x, y, size, thickness, rotation } of shapes(antiAlias + 40, antiAlias)) {
      const area = total(coverOf(clipRoundTip(x, y, stamp(size, { thickness, rotation, antiAlias }))));
      expect(area).toBeGreaterThan(Math.PI * (size - EDGE[antiAlias]!) * (size * thickness - EDGE[antiAlias]!));
      expect(area).toBeLessThan(Math.PI * size * size * thickness);
    }
  });
});

describe("가는 타원", () => {
  it("짧은 반지름이 가장자리 폭의 절반 + 2보다 작으면 돌린 직사각형으로 찍는다", () => {
    // 짧은 반지름 1.5 → 반폭 1, 긴 반지름 10 → 9.2. 가로로 누운 끝이라 x는 14.8에서 33.2까지이고, 오른쪽 끝에서 1을 뺀다.
    const plane = coverOf(clipRoundTip(24, 24.5, stamp(10, { thickness: 0.15, rotation: 90 })));
    const rows = Array.from({ length: SIDE }, (_value, row) => plane.subarray(row * SIDE, (row + 1) * SIDE).reduce((sum, value) => sum + value / FULL, 0));
    expect(rows.map((count, row) => [row, count]).filter(([, count]) => count! > 0)).toEqual([[23, 19], [24, 19], [25, 19]]);
  });

  it("가장자리가 옅은 끝은 옆의 화소를 걸친 만큼, 긴 쪽의 끝을 거리만큼 덮는다", () => {
    // 세로로 선 끝: 반폭 1 → x는 22.75에서 24.75, 세로는 24에서 위아래로 11.2까지이고 끝의 3px이 옅어진다.
    const plane = coverOf(clipRoundTip(23.75, 24.5, stamp(12, { thickness: 0.125, antiAlias: 1 })));
    const share = (x: number, y: number): number => Math.round((plane[y * SIDE + x]! / FULL) * 1000) / 1000;
    expect([21, 22, 23, 24, 25].map((x) => share(x, 24))).toEqual([0, 0.25, 1, 0.75, 0]);
    expect([24, 32, 33, 34, 35, 36].map((y) => share(23, y))).toEqual([1, 1, 0.733, 0.4, 0.067, 0]);
    expect([13, 14, 15, 16].map((y) => share(23, y))).toEqual([0.067, 0.4, 0.733, 1]);
  });

  it("짧은 끝은 옅어지는 길이를 반길이 − 0.75로 줄인다", () => {
    // 긴 반지름 4 → 3.2. 옅어지는 길이는 3이 아니라 2.45다.
    const plane = coverOf(clipRoundTip(24, 24.5, stamp(4, { thickness: 0.4, antiAlias: 1 })));
    const share = (y: number): number => Math.round((plane[y * SIDE + 24]! / FULL) * 1000) / 1000;
    expect([24, 25, 26, 27, 28].map(share)).toEqual([1, 2.2, 1.2, 0.2, 0].map((left, index) => (index === 0 ? 1 : Math.round((left / 2.45) * 1000) / 1000)));
    expect([23, 22, 21].map(share)).toEqual([25, 26, 27].map(share));
  });

  it("돌린 끝의 넓이는 반폭 × 반길이 × 4에서 옅어진 끝을 뺀 만큼이다", () => {
    const random = seededRandom(5);
    for (let round = 0; round < 80; round += 1) {
      const antiAlias = round % 4;
      const size = 8 + random() * 8;
      const short = 0.4 + random() * 1.5;
      const plane = coverOf(clipRoundTip(20 + random() * 8, 20 + random() * 8, stamp(size, { thickness: short / size, rotation: Math.floor(random() * 360), antiAlias })));
      const long = Math.max(size - 0.8, size * 0.8);
      const edge = Math.min(short, EDGE[antiAlias]!);
      const area = 4 * Math.max(short - 0.5, short / 2) * (long - (edge > 0 ? Math.min(edge + 1.5, long - 0.75) / 2 : 0));
      expect(Math.abs(total(plane) - area)).toBeLessThan(antiAlias === 0 ? area * 0.2 + 5 : area * 0.12 + 2);
    }
  });
});

describe("칠할 범위", () => {
  const cut = { left: 14, top: 17, right: 27, bottom: 30 };
  const inside = (index: number): boolean => index % SIDE >= cut.left && index % SIDE < cut.right && index >= cut.top * SIDE && index < cut.bottom * SIDE;

  it.each([0, 1, 2, 3])("안티에일리어싱 %s: 어떤 모양이든 범위 안의 화소는 잘라도 같다", (antiAlias) => {
    const random = seededRandom(antiAlias + 60);
    for (let round = 0; round < 150; round += 1) {
      const thickness = [1, 0.35 + random() * 0.6, 0.05 + random() * 0.2][round % 3]!;
      const tip = clipRoundTip(8 + random() * 24, 8 + random() * 24, stamp(5 + random() * 9, { thickness, rotation: Math.floor(random() * 360), antiAlias }));
      const whole = coverOf(tip);
      expect(coverOf(tip, cut)).toEqual(whole.map((value, index) => (inside(index) ? value : 0)));
    }
  });

  it("범위의 왼쪽과 위로 벗어난 가는 끝도 같은 모양이다", () => {
    const random = seededRandom(71);
    for (let round = 0; round < 120; round += 1) {
      const [x, y] = [random() * 8 - 6, random() * 8 - 6];
      const more = stamp(4 + random() * 8, { thickness: 0.05 + random() * 0.15, rotation: Math.floor(random() * 360), antiAlias: round % 4 });
      const near = coverOf(clipRoundTip(x, y, more));
      const moved = coverOf(clipRoundTip(x + 20, y + 20, more));
      for (let row = 0; row < 12; row += 1) for (let column = 0; column < 12; column += 1) expect(Math.abs(near[row * SIDE + column]! - moved[(row + 20) * SIDE + column + 20]!)).toBeLessThanOrEqual(1);
    }
  });
});

describe("clipSoftTipProfile", () => {
  const shadeOf = (distance: number, hardness: number): number => {
    const flat = hardness * 1.3 - 0.3;
    if (distance >= 1) return 0;
    if (distance < flat) return 1;
    const share = (distance - flat) / (1 - flat);
    return share < 0.5 ? 1 - 2 * share ** 2 : 2 * (1 - share) ** 2;
  };
  const rowOf = (tip: ClipRoundTip, hardness: number, y: number): readonly number[] => {
    const values = new Uint16Array(SIDE);
    clipSoftTipProfile(tip, hardness)!(0, SIDE - 1, y, values);
    return [...values];
  };

  it("굳은 끝이면 null이다", () => {
    expect(clipSoftTipProfile(clipRoundTip(0, 0, stamp(5))!, 1)).toBeNull();
    expect(clipSoftTipProfile(clipRoundTip(0, 0, stamp(5))!, 0.99999999)).toBeNull();
    expect(clipSoftTipProfile(clipRoundTip(0, 0, stamp(5))!, 0.9999)).not.toBeNull();
  });

  it.each([0, 1])("안티에일리어싱 %s: 가운데에서 잰 거리로 옅어진다. 켜져 있으면 화소의 가운데에서, 아니면 왼쪽 위에서 잰다", (antiAlias) => {
    const random = seededRandom(31 + antiAlias);
    const shift = antiAlias === 0 ? 0 : 0.5;
    for (let round = 0; round < 40; round += 1) {
      const [x, y, size, hardness] = [20 + random() * 8, 20 + random() * 8, 3 + random() * 15, Math.round(random() * 90) / 100];
      const degrees = Math.floor(random() * 360);
      const thickness = round % 2 === 0 ? 1 : 0.3 + random() * 0.65;
      const tip = clipRoundTip(x, y, stamp(size, { antiAlias, thickness, rotation: degrees }))!;
      const [cos, sin] = [Math.cos((degrees * Math.PI) / 180), Math.sin((degrees * Math.PI) / 180)];
      for (const row of [Math.floor(y), Math.floor(y + size * 0.6)]) {
        const expected = Array.from({ length: SIDE }, (_value, column) => {
          const [across, down] = [column + shift - x, row + shift - y];
          return shadeOf(Math.hypot((across * cos + down * sin) / (size * thickness), (-across * sin + down * cos) / size), hardness);
        });
        // 표의 칸(반지름의 1/1024)만큼 어긋날 수 있다. 기울기는 가장 가파른 곳에서도 2 ÷ (1 − 평평한 자리)다.
        const slack = (2 / (1 - Math.max(0, hardness * 1.3 - 0.3))) * (thickness === 1 ? 0.004 : 0.012) + 0.0001;
        rowOf(tip, hardness, row).forEach((value, column) => expect(Math.abs(value / FULL - expected[column]!)).toBeLessThan(slack));
      }
    }
  });

  it("굳기가 낮으면 가운데도 다 진하지 않다", () => {
    const tip = clipRoundTip(24.5, 24.5, stamp(10, { antiAlias: 1 }))!;
    expect(rowOf(tip, 0.5, 24)[24]).toBe(FULL);
    // 굳기 0: 평평한 자리가 −0.3이라 가운데가 1 − 2 × (0.3 ÷ 1.3)²이다.
    expect(rowOf(tip, 0, 24)[24]! / FULL).toBeCloseTo(1 - 2 * (0.3 / 1.3) ** 2, 3);
  });
});
