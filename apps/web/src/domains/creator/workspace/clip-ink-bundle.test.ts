import { describe, expect, it } from "vitest";
import type { ClipCoveredPiece } from "./clip-art-cover";
import { clipInkDrawFields, type ClipInk } from "./clip-ink";
import { bundleClipInk, CLIP_BUNDLE_POINTS } from "./clip-ink-bundle";
import { planStudioPerfectFreehandRender } from "./outline-stroke-contract";

type InkPiece = Extract<ClipCoveredPiece, { readonly kind: "ink" }>;
type Vertex = readonly [x: number, y: number, radius: number];

const BLACK = "#000000";

const line = (vertices: readonly Vertex[], opacity = 1, color = BLACK): InkPiece => ({
  kind: "ink",
  ink: { x: vertices.map(([x]) => x), y: vertices.map(([, y]) => y), radius: vertices.map(([, , radius]) => radius) },
  color,
  opacity,
});
const shape: ClipCoveredPiece = { kind: "shape", shape: { points: [0, 0, 10, 0, 10, 10], color: BLACK, opacity: 1 } as never };

const bundle = (pieces: readonly ClipCoveredPiece[], maxPoints = CLIP_BUNDLE_POINTS): Promise<readonly ClipCoveredPiece[]> => bundleClipInk(pieces, maxPoints, async () => undefined);
const inkOf = (piece: ClipCoveredPiece | undefined): InkPiece => {
  if (piece?.kind !== "ink") throw new Error("선이 아니다");
  return piece;
};

/** 점이 선의 안에 드는지. 이웃한 두 점의 원을 감싸는 모양은 그 사이를 곧게 옮겨 가는 원들이 덮는 곳이다. */
function covers({ x, y, radius }: ClipInk, px: number, py: number): boolean {
  for (let index = 0; index < x.length; index += 1) {
    const from = Math.max(0, index - 1);
    if (radius[from]! <= 0 && radius[index]! <= 0) continue;
    for (let step = 0; step <= 64; step += 1) {
      const share = step / 64;
      const at = (values: readonly number[]): number => values[from]! * (1 - share) + values[index]! * share;
      if (Math.hypot(px - at(x), py - at(y)) <= at(radius)) return true;
    }
  }
  return false;
}

/** 요소로 만든 다음 실제 렌더러가 그리는 닫힌 고리의 수. */
function rings(piece: ClipCoveredPiece): number {
  const { points, pressures, strokeWidth, outlineStroke } = clipInkDrawFields(inkOf(piece).ink);
  const plan = planStudioPerfectFreehandRender({ contract: outlineStroke, stroker: null, points, pressures, strokeWidth });
  if (plan.kind !== "outline") throw new Error(`윤곽이 아니다: ${plan.kind}`);
  return plan.pathData.split("M").length - 1;
}

describe("bundleClipInk", () => {
  it("다 채운 선은 겹쳐도 하나로 묶고, 떨어진 선 사이에는 아무것도 그리지 않는다", async () => {
    const lines = [line([[10, 10, 2], [30, 10, 3]]), line([[20, 0, 1], [20, 30, 1]]), line([[60, 40, 4], [70, 50, 2], [60, 60, 1]])];
    const pieces = await bundle(lines);
    expect(pieces).toHaveLength(1);
    const { ink, opacity, color } = inkOf(pieces[0]);
    expect([opacity, color]).toEqual([1, BLACK]);
    let inside = 0;
    for (let y = -4; y < 70; y += 1.5) {
      for (let x = -4; x < 80; x += 1.5) {
        const expected = lines.some((own) => covers(own.ink, x, y));
        inside += Number(expected);
        expect(covers(ink, x, y), `${x},${y}`).toBe(expected);
      }
    }
    expect(inside).toBeGreaterThan(80);
  });

  it("묶은 선은 렌더러에서도 선의 구간과 양 끝의 원만 그린다", async () => {
    // 선마다 구간 하나와, 반지름 0인 점과 이어진 양 끝의 원 둘이다. 선과 선 사이는 두 반지름이 모두 0이라 고리가 없다.
    expect(rings(line([[10, 10, 2], [30, 10, 3]]))).toBe(1);
    const [piece] = await bundle([line([[10, 10, 2], [30, 10, 3]]), line([[60, 40, 4], [70, 50, 2]]), line([[5, 5, 2]])]);
    expect(rings(piece!)).toBe(3 + 3 + 2);
  });

  it("앞 선이 끝난 자리에서 다음 선이 시작해도 폭이 앞 선으로 번지지 않는다", async () => {
    const [piece] = await bundle([line([[0, 0, 1], [20, 0, 1]]), line([[20, 0, 6], [40, 0, 6]])]);
    const { ink } = inkOf(piece);
    expect(covers(ink, 5, 4)).toBe(false);
    expect(covers(ink, 13, 3)).toBe(false);
    expect(covers(ink, 30, 5)).toBe(true);
  });

  it("반투명한 선은 서로 닿지 않는 것끼리만 묶는다", async () => {
    const across = line([[0, 20, 1], [40, 20, 1]], 0.5);
    const crossing = line([[20, 0, 1], [20, 40, 1]], 0.5);
    const apart = line([[60, 0, 1], [60, 40, 1]], 0.5);
    const pieces = await bundle([across, crossing, apart]);
    expect(pieces).toHaveLength(2);
    // 떨어진 선은 나중에 연 묶음에 먼저 들어간다.
    expect(inkOf(pieces[0])).toBe(across);
    expect(inkOf(pieces[1]).ink.x).toEqual([20, 20, 20, 20, 60, 60, 60, 60]);
    expect(inkOf(pieces[1]).opacity).toBe(0.5);
  });

  it("꺾인 반투명한 선은 모든 구간을 본다", async () => {
    const bent = line([[10, 10, 1], [30, 10, 1], [30, 40, 1], [60, 40, 1]], 0.5);
    for (const crossing of [line([[20, 0, 1], [20, 20, 1]], 0.5), line([[20, 25, 1], [40, 25, 1]], 0.5), line([[45, 30, 1], [45, 50, 1]], 0.5)]) expect(await bundle([bent, crossing])).toHaveLength(2);
    expect(await bundle([bent, line([[80, 0, 1], [80, 50, 1]], 0.5)])).toHaveLength(1);
  });

  it("비스듬한 반투명한 선이 만나는 곳도 놓치지 않는다", async () => {
    expect(await bundle([line([[0, 0, 0.3], [100, 73, 0.3]], 0.4), line([[0, 73, 0.3], [100, 0, 0.3]], 0.4)])).toHaveLength(2);
    // 끝만 굵어 거기에서 닿는 선이다.
    expect(await bundle([line([[0, 0, 1], [40, 0, 9]], 0.4), line([[48, -20, 1], [48, 20, 1]], 0.4)])).toHaveLength(2);
    expect(await bundle([line([[0, 0, 1], [40, 0, 9]], 0.4), line([[60, -20, 1], [60, 20, 1]], 0.4)])).toHaveLength(1);
    // 제자리에서 굵어지기만 한 선도 굵어진 만큼 덮는다.
    expect(await bundle([line([[40, 0, 1], [40, 0, 9]], 0.4), line([[48, -20, 1], [48, 20, 1]], 0.4)])).toHaveLength(2);
  });

  it("진하기가 비슷하면 한 단계로 맞추고, 가는 선은 칠하는 양이 그대로가 되게 폭을 고친다", async () => {
    const [piece, ...rest] = await bundle([line([[0, 0, 0.5], [40, 0, 0.5]], 0.51), line([[0, 30, 0.5], [40, 30, 0.5]], 0.49)]);
    expect(rest).toHaveLength(0);
    const { ink, opacity } = inkOf(piece);
    expect(opacity).toBe(0.5);
    expect([ink.radius[1]! * opacity, ink.radius[5]! * opacity]).toEqual([expect.closeTo(0.5 * 0.51, 9), expect.closeTo(0.5 * 0.49, 9)]);
  });

  it("굵은 선은 폭을 바꾸지 않고, 진하기가 다른 선은 따로 묶는다", async () => {
    const lines = [line([[0, 0, 5], [40, 0, 5]], 0.51), line([[0, 30, 5], [40, 30, 5]], 0.6), line([[0, 60, 5], [40, 60, 5]], 0.49), line([[0, 90, 5], [40, 90, 5]], 0.61)];
    const pieces = (await bundle(lines)).map(inkOf);
    expect(pieces.map(({ opacity }) => opacity)).toEqual([0.5, 0.6]);
    expect(pieces.map(({ ink }) => ink.radius)).toEqual([[0, 5, 5, 0, 0, 5, 5, 0], [0, 5, 5, 0, 0, 5, 5, 0]]);
  });

  it("거의 보이지 않는 선도 진하기가 0이 되지 않는다", async () => {
    const [piece] = await bundle([line([[0, 0, 5], [40, 0, 5]], 0.01), line([[0, 30, 5], [40, 30, 5]], 0.01)]);
    expect(inkOf(piece).opacity).toBe(0.05);
  });

  it("혼자 남은 선은 받은 그대로 준다", async () => {
    const alone = line([[0, 0, 0.5], [40, 0, 0.5]], 0.512);
    expect((await bundle([alone]))[0]).toBe(alone);
    expect(await bundle([])).toEqual([]);
  });

  it("색이 바뀌거나 도형이 끼면 거기에서 끊고 차례를 지킨다", async () => {
    const red = "#ff0000";
    const row = (y: number, color?: string): InkPiece => line([[0, y, 1], [40, y, 1]], 1, color);
    const pieces = await bundle([row(0), row(10), row(20, red), row(30, red), row(40), shape, row(50), row(60)]);
    expect(pieces.map((piece) => (piece.kind === "ink" ? [piece.color, piece.ink.x.length] : piece.kind))).toEqual([[BLACK, 8], [red, 8], [BLACK, 2], "shape", [BLACK, 8]]);
    expect(pieces[3]).toBe(shape);
  });

  it("묶음의 점은 한도를 넘지 않고, 그보다 긴 선은 따로 둔다", async () => {
    const rows = Array.from({ length: 10 }, (_value, index) => line([[0, 10 * index, 1], [20, 10 * index, 1], [40, 10 * index, 1]]));
    const long = line(Array.from({ length: 14 }, (_value, index): Vertex => [index, 200, 1]));
    // 선 하나가 양 끝에 하나씩 더해 다섯 점이라 열다섯 점에는 셋이 들어간다.
    const pieces = await bundle([...rows.slice(0, 5), long, ...rows.slice(5)], 15);
    expect(pieces.map((piece) => inkOf(piece).ink.x.length)).toEqual([15, 15, 14, 15, 3]);
    expect(pieces[2]).toBe(long);
    expect(await bundle(rows, 16)).toHaveLength(4);
    expect(await bundle(rows, 50)).toHaveLength(1);
  });

  it("폭이 크게 다른 선은 따로 묶는다", async () => {
    const pieces = await bundle([line([[0, 0, 0.3], [40, 0, 0.3]]), line([[0, 100, 40], [40, 100, 40]]), line([[0, 10, 0.4], [40, 10, 0.4]]), line([[0, 200, 60], [40, 200, 60]])]);
    expect(pieces.map((piece) => Math.max(...inkOf(piece).ink.radius))).toEqual([0.4, 60]);
  });

  it("아주 넓게 칠한 반투명한 선은 묶지 않는다", async () => {
    const broad = line([[0, 0, 200], [400, 0, 200]], 0.5);
    const far = line([[2_000, 0, 200], [2_400, 0, 200]], 0.5);
    expect(await bundle([broad, far])).toEqual([broad, far]);
    expect(await bundle([{ ...broad, opacity: 1 }, { ...far, opacity: 1 }])).toHaveLength(1);
  });

  it("선마다 쉴 틈을 준다", async () => {
    let rests = 0;
    await bundleClipInk([line([[0, 0, 1], [9, 0, 1]]), line([[0, 9, 1], [9, 9, 1]]), shape], 300, async () => {
      rests += 1;
    });
    expect(rests).toBe(2);
  });
});
