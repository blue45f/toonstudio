import { describe, expect, it } from "vitest";
import { clipColorPatchElement, clipCutout, clipRingVisibility, coverClipArt } from "./clip-art-cover";
import { clipIds } from "./clip-convert-test-kit";
import type { ClipPlane } from "./clip-plane";
import type { ClipArtPiece } from "./clip-vector-convert";

const WIDTH = 40;
const HEIGHT = 20;
/** 페이지 1px이 칸 두 개인 그림. */
const grid = { step: 1, width: WIDTH, height: HEIGHT, density: 2 };
const planeOf = (value: (column: number, row: number) => number): ClipPlane => Uint8Array.from({ length: WIDTH * HEIGHT }, (_cell, index) => value(index % WIDTH, Math.floor(index / WIDTH)));
const right = planeOf((column) => (column < 20 ? 0 : 255));

const cover = (pieces: readonly ClipArtPiece[], plane: ClipPlane, checks = 1e7, pace: () => Promise<void> = async () => {}) => coverClipArt(pieces, { grid, plane }, { checks }, pace);
/** 왼쪽 위 (left, top)에서 오른쪽 아래까지 칠한 사각형(페이지 px). */
const box = (left: number, top: number, end: number, bottom: number, opacity = 1): ClipArtPiece =>
  ({ kind: "shape", shape: { points: [left, top, end, top, end, bottom, left, bottom], color: "#0a64ff", opacity } });
const ink: ClipArtPiece = { kind: "ink", ink: { x: [2, 18], y: [5, 5], radius: [1, 1] }, color: "#112233", opacity: 0.5 };

describe("coverClipArt", () => {
  it("선은 가려진 곳을 잘라 내고, 색과 차례를 지킨다", async () => {
    const { pieces, notes } = await cover([ink, box(12, 1, 18, 9), ink], right);
    expect(pieces.map(({ kind }) => kind)).toEqual(["ink", "shape", "ink"]);
    const [first] = pieces;
    expect(first).toMatchObject({ kind: "ink", color: "#112233", opacity: 0.5 });
    expect(first?.kind === "ink" && Math.min(...first.ink.x.map((x, index) => x - first.ink.radius[index]!))).toBeGreaterThan(9.7);
    expect(notes).toEqual([]);
  });

  it("고르게 연한 곳에서는 진하기만 곱하고, 모두 가려진 것은 뺀다", async () => {
    expect((await cover([ink], planeOf(() => 51))).pieces).toEqual([{ ...ink, opacity: 0.1 }]);
    expect((await cover([ink, box(1, 1, 9, 9)], planeOf(() => 0))).pieces).toEqual([]);
  });

  it("가려지지 않은 도형은 그대로 두고, 일부가 가려진 도형만 오려 낸 그림으로 바꾼다", async () => {
    const whole = box(12, 1, 18, 9);
    const { pieces } = await cover([whole, box(5, 2, 15, 4, 0.5)], right);
    expect(pieces[0]).toBe(whole);
    // 가로 10~15, 세로 2~4 px이 남는다. 칸으로는 두 배다.
    expect(pieces[1]).toEqual({
      kind: "patch",
      patch: { color: { r: 10, g: 100, b: 255 }, opacity: 0.5, cutout: { alpha: new Uint8Array(10 * 4).fill(255), columns: 10, rows: 4, box: { x: 10, y: 2, width: 5, height: 2 } } },
    });
  });

  it("그림은 가려진 화소를 지우고, 모두 가려지면 뺀다", async () => {
    const picture = (x: number): ClipArtPiece => ({ kind: "picture", picture: { x, y: 2, pixel: 1, width: 2, height: 1, data: Uint8Array.of(1, 2, 3, 255, 4, 5, 6, 200) }, opacity: 0.5 });
    // 페이지의 가로 10부터 보인다.
    const { pieces, notes } = await cover([picture(9), picture(12), picture(2)], right);
    expect(pieces).toEqual([
      { kind: "picture", picture: { x: 9, y: 2, pixel: 1, width: 2, height: 1, data: Uint8Array.of(1, 2, 3, 0, 4, 5, 6, 200) }, opacity: 0.5 },
      picture(12),
    ]);
    expect(notes).toEqual([]);
  });

  it("계산 횟수가 모자라면 자르지 않고 알린다", async () => {
    expect(await cover([ink], right, 1)).toEqual({ pieces: [ink], notes: ["가리는 모양이 복잡해 일부 획은 자르지 못하고 그대로 가져왔어요."] });
  });

  it("쉬다가 던진 오류를 넘긴다", async () => {
    const stopped = new Error("취소");
    await expect(cover([ink], right, 1e7, () => Promise.reject(stopped))).rejects.toBe(stopped);
  });
});

describe("clipRingVisibility", () => {
  // 페이지는 20×10이고, 가로 10부터 보인다.
  const visibility = (left: number, top: number, end: number, bottom: number, plane: ClipPlane = right) => clipRingVisibility([left, top, end, top, end, bottom, left, bottom], { grid, plane });

  it("둘레 안이 얼마나 보이는지를 셋으로 나눈다", () => {
    expect(visibility(12, 1, 18, 9)).toBe("all");
    expect(visibility(10, 0, 20, 10)).toBe("all");
    expect(visibility(5, 2, 15, 4)).toBe("some");
    expect(visibility(1, 1, 10, 9)).toBe("none");
    expect(visibility(12, 1, 18, 9, planeOf(() => 254))).toBe("some");
    expect(clipRingVisibility([1, 1, 9, 1, 9, 9], null)).toBe("all");
  });

  it("둘레를 감싼 네모가 아니라 둘레 안만 본다", () => {
    // 오른쪽 아래를 비운 꺾인 모양. 비운 곳만 가린다.
    const plane = planeOf((column, row) => (column >= 10 && column < 20 && row >= 10 ? 0 : 255));
    expect(clipRingVisibility([0, 0, 10, 0, 10, 5, 5, 5, 5, 10, 0, 10], { grid, plane })).toBe("all");
    expect(visibility(0, 0, 10, 10, plane)).toBe("some");
    // 한 칸보다 작은 둘레도 그 칸으로 본다.
    expect(visibility(6.1, 6.1, 6.3, 6.3, plane)).toBe("none");
  });

  it("페이지를 벗어난 부분은 보지 않는다", () => {
    expect(visibility(12, -50, 90, 90)).toBe("all");
    expect(visibility(-50, -50, 5, 90)).toBe("none");
    for (const ring of [[], [-9, 1, -5, 1, -5, 5], [25, 1, 30, 1, 30, 5], [1, 11, 5, 11, 5, 15], [3, 3, 3, 3, 3, 3]]) expect(clipRingVisibility(ring, { grid, plane: planeOf(() => 0) })).toBe("all");
  });
});

describe("clipCutout", () => {
  it("모양이 있는 네모만 오려 낸다", () => {
    const plane = planeOf((column, row) => (column === 7 && row === 3 ? 9 : column === 5 && row === 6 ? 200 : 0));
    expect(clipCutout({ grid, plane })).toEqual({ alpha: Uint8Array.of(0, 0, 9, 0, 0, 0, 0, 0, 0, 200, 0, 0), columns: 3, rows: 4, box: { x: 2.5, y: 1.5, width: 1.5, height: 2 } });
    expect(clipCutout({ grid, plane: planeOf(() => 0) })).toBeNull();
    // 첫 칸 한 줄뿐이어도 오려 낸다.
    expect(clipCutout({ grid, plane: planeOf((x) => (x === 0 ? 7 : 0)) })).toMatchObject({ columns: 1, rows: grid.height, box: { x: 0, y: 0, width: 1 / grid.density } });
  });

  it("색 한 점에 모양을 마스크로 붙인 이미지 요소가 된다", async () => {
    const encoded: (readonly number[])[] = [];
    const encode = async (rgba: Uint8Array, width: number, height: number): Promise<string> => {
      encoded.push([...rgba]);
      return `${width}x${height}`;
    };
    const patch = { color: { r: 1, g: 2, b: 3 }, opacity: 0.5, cutout: { alpha: Uint8Array.of(0, 255), columns: 2, rows: 1, box: { x: 2.5, y: 2, width: 1, height: 0.5 } } };
    expect(await clipColorPatchElement(patch, { createId: clipIds(), meta: { name: "바닥", opacity: 0.5, clipBelow: true } }, encode)).toEqual({
      id: "id-1", type: "image", name: "바닥", opacity: 0.25, clipBelow: true, src: "1x1", maskSrc: "2x1", x: 2.5, y: 2, width: 1, height: 0.5, rotation: 0,
    });
    expect(encoded).toEqual([[1, 2, 3, 255], [255, 255, 255, 0, 255, 255, 255, 255]]);
  });
});
