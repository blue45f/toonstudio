import { describe, expect, it } from "vitest";
import { clipColorPatch, clipColorPatchElement, coverClipArt } from "./clip-art-cover";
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
      patch: { color: { r: 10, g: 100, b: 255 }, opacity: 0.5, alpha: new Uint8Array(10 * 4).fill(255), column: 20, row: 4, width: 10, height: 4, density: 2 },
    });
  });

  it("계산 횟수가 모자라면 자르지 않고 알린다", async () => {
    expect(await cover([ink], right, 1)).toEqual({ pieces: [ink], notes: ["가리는 모양이 복잡해 일부 획은 자르지 못하고 그대로 가져왔어요."] });
  });

  it("쉬다가 던진 오류를 넘긴다", async () => {
    const stopped = new Error("취소");
    await expect(cover([ink], right, 1e7, () => Promise.reject(stopped))).rejects.toBe(stopped);
  });
});

describe("clipColorPatch", () => {
  it("모양이 있는 네모만 오려 낸다", () => {
    const plane = planeOf((column, row) => (column === 7 && row === 3 ? 9 : column === 5 && row === 6 ? 200 : 0));
    const patch = clipColorPatch({ grid, plane }, { r: 1, g: 2, b: 3 }, 1)!;
    expect(patch).toMatchObject({ column: 5, row: 3, width: 3, height: 4 });
    expect([...patch.alpha]).toEqual([0, 0, 9, 0, 0, 0, 0, 0, 0, 200, 0, 0]);
    expect(clipColorPatch({ grid, plane: planeOf(() => 0) }, { r: 1, g: 2, b: 3 }, 1)).toBeNull();
  });

  it("색 한 점에 모양을 마스크로 붙인 이미지 요소가 된다", async () => {
    const encoded: (readonly number[])[] = [];
    const encode = async (rgba: Uint8Array, width: number, height: number): Promise<string> => {
      encoded.push([...rgba]);
      return `${width}x${height}`;
    };
    const patch = { color: { r: 1, g: 2, b: 3 }, opacity: 0.5, alpha: Uint8Array.of(0, 255), column: 5, row: 4, width: 2, height: 1, density: 2 };
    expect(await clipColorPatchElement(patch, { createId: clipIds(), meta: { name: "바닥", opacity: 0.5, clipBelow: true } }, encode)).toEqual({
      id: "id-1", type: "image", name: "바닥", opacity: 0.25, clipBelow: true, src: "1x1", maskSrc: "2x1", x: 2.5, y: 2, width: 1, height: 0.5, rotation: 0,
    });
    expect(encoded).toEqual([[1, 2, 3, 255], [255, 255, 255, 0, 255, 255, 255, 255]]);
  });
});
