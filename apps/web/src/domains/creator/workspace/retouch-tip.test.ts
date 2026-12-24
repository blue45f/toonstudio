import { describe, expect, it } from "vitest";

import { createRetouchDabPath, type RetouchDabPoint } from "./retouch-dab-path";
import { isRetouchTip, openRetouchTip, RETOUCH_TIP_SIDE, type RetouchTip } from "./retouch-tip";

const W = 420, H = 420, SIDE = RETOUCH_TIP_SIDE;

/** 자리마다의 진하기로 붓끝을 만든다. u 는 획이 가는 쪽, v 는 그 오른쪽이고, 붓의 반지름이 1이다. */
function tipOf(at: (u: number, v: number) => number, turn: Partial<RetouchTip> = {}): RetouchTip {
  const middle = (SIDE - 1) / 2;
  const cells = Uint8Array.from({ length: SIDE * SIDE }, (_, index) => {
    const u = ((index % SIDE) - middle) / (middle - 0.5), v = (Math.floor(index / SIDE) - middle) / (middle - 0.5);
    return Math.hypot(u, v) <= 0.98 ? Math.round(255 * at(u, v)) : 0;
  });
  return { cells, follows: true, rest: 0, angle: 0, wander: 0, layers: [], ...turn };
}

/** 획을 가로로 막아선 가는 날, 획을 따라 줄이 나는 빗, 앞쪽만 찬 촉, 왼쪽 절반만 찬 촉. */
const blade = tipOf((u) => (Math.abs(u) < 0.06 ? 1 : 0));
const comb = tipOf((_u, v) => (Math.floor((v + 1) * 6) % 2 === 0 ? 1 : 0));
const front = tipOf((u) => (u > 0.4 ? 1 : 0));
const leftHalf = tipOf((_u, v) => (v < 0 ? 1 : 0));

function open(tip: RetouchTip, points: readonly RetouchDabPoint[], radius: number) {
  const gap = radius * 0.35, path = createRetouchDabPath(gap, 100_000);
  path.extend(points);
  path.end();
  return { path, brush: openRetouchTip(tip, path.dabs, { radius, gap, width: W, height: H }) };
}

/** 획의 도장들이 남긴 진하기를 자리마다 더한다. */
function laid(tip: RetouchTip, points: readonly RetouchDabPoint[], radius: number): (x: number, y: number) => number {
  const { path, brush } = open(tip, points, radius), sums = new Float64Array(W * H);
  for (let index = brush.start(true)!; index < path.dabs.length; index += 1) {
    const { minX, minY, maxX, maxY, weights, travel } = brush.lay(index);
    let at = 0;
    for (let y = minY; y <= maxY; y += 1) for (let x = minX; x <= maxX; x += 1, at += 1) sums[y * W + x]! += weights[at]! * travel;
  }
  return (x, y) => sums[y * W + x]!;
}

/** 남긴 진하기의 합과, 가로와 세로로 퍼진 정도(표준편차). */
function spreadOf(ink: (x: number, y: number) => number) {
  let total = 0, meanX = 0, meanY = 0, squareX = 0, squareY = 0;
  for (let y = 0; y < H; y += 1) for (let x = 0; x < W; x += 1) {
    const value = ink(x, y);
    total += value;
    meanX += value * x;
    meanY += value * y;
    squareX += value * x * x;
    squareY += value * y * y;
  }
  meanX /= total;
  meanY /= total;
  return { total, meanX, meanY, wide: Math.sqrt(squareX / total - meanX ** 2), tall: Math.sqrt(squareY / total - meanY ** 2) };
}

describe("붓끝을 획을 따라 쓸고 간 진하기", () => {
  it.each([4, 8, 30])("빗 모양 붓끝(반지름 %i px)의 찬 줄은 도장 사이에서 끊기지 않는다", (radius) => {
    const ink = laid(comb, [{ x: 60, y: 200.3 }, { x: 360, y: 200.3 }], radius);
    let filled = 0;
    for (let y = Math.ceil(200 - radius * 0.9); y <= 200 + radius * 0.9; y += 1) {
      const row = Array.from({ length: 180 }, (_, x) => ink(120 + x, y)), strongest = Math.max(...row);
      if (strongest < 0.3) continue;
      filled += 1;
      expect(Math.min(...row) / strongest).toBeGreaterThan(0.85);
    }
    expect(filled).toBeGreaterThan(radius * 0.6);
  });

  it("빗의 빈 줄은 끝까지 비어 있다", () => {
    const ink = laid(comb, [{ x: 60, y: 200.3 }, { x: 360, y: 200.3 }], 30);
    const rows = Array.from({ length: 54 }, (_, index) => ink(200, 173 + index));
    expect(rows.filter((value) => value === 0).length).toBeGreaterThan(12);
    expect(rows.filter((value) => value > 1).length).toBeGreaterThan(12);
  });

  it.each<[string, number, number]>([["오른쪽", 1, 0], ["왼쪽", -1, 0], ["아래", 0, 1], ["위", 0, -1], ["대각선", 0.6, -0.8]])(
    "%s으로 그으면 붓끝의 앞이 그쪽을 본다",
    (_name, stepX, stepY) => {
      const { path, brush } = open(front, [{ x: 210, y: 210 }, { x: 210 + stepX * 120, y: 210 + stepY * 120 }], 30);
      let last = brush.lay(1);
      for (let index = 2; index < path.dabs.length; index += 1) last = brush.lay(index);
      const { x: middleX, y: middleY } = path.dabs.at(-1)!;
      let ahead = 0, aside = 0, total = 0, at = 0;
      for (let y = last.minY; y <= last.maxY; y += 1) for (let x = last.minX; x <= last.maxX; x += 1, at += 1) {
        const weight = last.weights[at]!;
        total += weight;
        ahead += weight * ((x - middleX) * stepX + (y - middleY) * stepY);
        aside += weight * ((y - middleY) * stepX - (x - middleX) * stepY);
      }
      expect(ahead / total).toBeGreaterThan(10);
      expect(Math.abs(aside / total)).toBeLessThan(0.6);
    },
  );

  it("온 길을 되짚어도 붓끝은 손안에서 뒤집히지 않는다", () => {
    const ink = laid(leftHalf, [{ x: 100, y: 200 }, { x: 320, y: 200 }, { x: 100, y: 200 }], 30);
    expect(ink(210, 185)).toBeGreaterThan(1);
    expect(ink(210, 215)).toBe(0);
  });

  it("돌지 않는 붓끝은 어느 쪽으로 그어도 브러시에 적힌 각도를 지킨다", () => {
    const upright = { ...blade, follows: false, angle: Math.PI / 2 };
    for (const end of [{ x: 330, y: 200 }, { x: 200, y: 330 }]) {
      const { path, brush } = open(upright, [{ x: 200, y: 200 }, end], 30);
      let last = brush.lay(1);
      for (let index = 2; index < path.dabs.length; index += 1) last = brush.lay(index);
      const { x, y } = path.dabs.at(-1)!, columns = last.maxX - last.minX + 1;
      const at = (dx: number, dy: number) => last.weights[(Math.round(y + dy) - last.minY) * columns + Math.round(x + dx) - last.minX]!;
      expect(at(-20, 0) + at(20, 0)).toBeGreaterThan(at(0, -20) + at(0, 20));
    }
  });

  it("굽은 획에서도 가는 붓끝이 부챗살 자국을 남기지 않는다", () => {
    for (const [radius, turn] of [[12, 1], [30, 1], [30, 1.5], [60, 1.5], [30, 3]] as const) {
      const circle = radius * turn;
      const points = Array.from({ length: 300 }, (_, index) => ({ x: 210 + circle * Math.cos(index / 45), y: 210 + circle * Math.sin(index / 45) }));
      const ink = laid(blade, points, radius);
      // 자국은 붓 가운데가 아니라 굽은 길의 바깥쪽에서 벌어진다.
      for (const far of [circle, circle + radius * 0.4]) {
        const ring = Array.from({ length: 700 }, (_, index) => {
          const angle = 1.2 + index * 0.0062, x = 210 + far * Math.cos(angle), y = 210 + far * Math.sin(angle);
          const left = Math.floor(x), top = Math.floor(y), tx = x - left, ty = y - top;
          return (ink(left, top) * (1 - tx) + ink(left + 1, top) * tx) * (1 - ty) + (ink(left, top + 1) * (1 - tx) + ink(left + 1, top + 1) * tx) * ty;
        });
        const mean = ring.reduce((a, b) => a + b, 0) / ring.length;
        expect(Math.max(...ring.map((value) => Math.abs(value - mean))) / mean).toBeLessThan(0.2);
      }
    }
  });

  it("펜을 덜 누른 도장은 그만큼 작다", () => {
    const full = spreadOf(laid(tipOf(() => 1), [{ x: 200, y: 200 }], 40));
    const light = spreadOf(laid(tipOf(() => 1), [{ x: 200, y: 200, size: 0.5 }], 40));
    expect(light.wide / full.wide).toBeCloseTo(0.5, 1);
    expect(light.total / full.total).toBeCloseTo(0.25, 1);
  });

  it("그림 밖으로 나간 도장은 그림 안쪽만 덮는다", () => {
    const { brush } = open(comb, [{ x: 4, y: 5 }, { x: 24, y: 5 }], 30);
    expect(brush.lay(1)).toMatchObject({ minX: 0, minY: 0 });
    const outside = open(comb, [{ x: -200, y: -200 }], 30).brush.lay(0);
    expect(outside.maxX < outside.minX || outside.maxY < outside.minY).toBe(true);
  });
});

describe("획의 처음과 끝", () => {
  const points = [{ x: 200, y: 200 }];

  it("톡 찍은 획만 첫 자리에 찍고, 이어지는 획은 첫 자리를 건너뛴다", () => {
    const tap = open(comb, points, 30).brush;
    expect(tap.start(false)).toBeNull();
    expect(tap.start(true)).toBe(0);
    expect(tap.lay(0).travel).toBe(1);
    const stroke = open(comb, [...points, { x: 260, y: 200 }], 30).brush;
    expect(stroke.start(false)).toBe(1);
    expect(stroke.start(true)).toBe(1);
  });

  it.each<[number, number]>([[0.6, 0.8], [-1, 0], [0, 1.5], [2, -2]])("톡 찍으며 (%d, %d)만큼 흔들려도 붓끝은 돌지 않고 같은 양을 남긴다", (dx, dy) => {
    const still = spreadOf(laid(blade, points, 30)), shaken = spreadOf(laid(blade, [...points, { x: 200 + dx, y: 200 + dy }], 30));
    expect(shaken.total / still.total).toBeGreaterThan(0.97);
    expect(shaken.total / still.total).toBeLessThan(1.03);
    expect(shaken.tall).toBeGreaterThan(shaken.wide * 4);
  });

  it("짧게 움직인 마지막 도장은 움직인 만큼만 친다", () => {
    const { path, brush } = open(comb, [{ x: 100, y: 200 }, { x: 100 + 10.5 * 4 + 2.1, y: 200 }], 30);
    expect(path.dabs).toHaveLength(6);
    const travels = [1, 2, 3, 4, 5].map((index) => brush.lay(index).travel);
    expect(travels.slice(0, 4).every((travel) => Math.abs(travel - 1) < 1e-6)).toBe(true);
    expect(travels[4]).toBeCloseTo(0.2, 5);
  });
});

describe("도장마다 아무렇게나 도는 붓끝", () => {
  const spinning = { ...blade, wander: Math.PI };
  const stroke = (left: number, top: number) => [{ x: 80.25 + left, y: 90.5 + top }, { x: 200.25 + left, y: 90.5 + top }];

  it("도장마다 다르게 돌지만, 같은 획은 언제나 같다", () => {
    const once = laid(spinning, stroke(0, 0), 24), again = laid(spinning, stroke(0, 0), 24), still = laid(blade, stroke(0, 0), 24);
    let same = true, different = false;
    for (let y = 60; y < 120; y += 1) for (let x = 60; x < 220; x += 1) {
      same &&= once(x, y) === again(x, y);
      different ||= Math.abs(once(x, y) - still(x, y)) > 0.1;
    }
    expect(same).toBe(true);
    expect(different).toBe(true);
  });

  it("그림의 일부만 떼어 계산해도 같은 각도로 돈다", () => {
    const whole = laid(spinning, stroke(0, 0), 24), moved = laid(spinning, stroke(37, 21), 24);
    let worst = 0;
    for (let y = 60; y < 120; y += 1) for (let x = 60; x < 220; x += 1) worst = Math.max(worst, Math.abs(whole(x, y) - moved(x + 37, y + 21)));
    expect(worst).toBeLessThan(1e-4);
  });
});

describe("온전한 붓끝인지", () => {
  it("Worker를 건너온 붓끝을 알아본다", () => {
    expect(isRetouchTip(structuredClone(comb))).toBe(true);
  });

  it.each<[string, unknown]>([
    ["없음", undefined], ["칸이 모자람", { ...comb, cells: new Uint8Array(100) }], ["보통 배열", { ...comb, cells: Array.from(comb.cells) }],
    ["쉬는 방향이 없음", { ...comb, rest: undefined }], ["각도가 수가 아님", { ...comb, angle: Number.NaN }], ["도는 폭이 음수", { ...comb, wander: -1 }], ["결이 없음", { ...comb, layers: undefined }],
    ["결이 너무 많음", { ...comb, layers: [{}, {}, {}] }], ["결의 칸 수가 어긋남", {
      ...comb,
      layers: [{ width: 4, height: 4, texels: new Uint8Array(15), kept: new Uint8Array(256), reads: [{ uX: 1, uY: 0, u0: 0, vX: 0, vY: 1, v0: 0, weight: 1 }] }],
    }],
  ])("%s: 받지 않는다", (_name, value) => {
    expect(isRetouchTip(value)).toBe(false);
  });
});
