import { describe, expect, it, vi } from "vitest";
import { clipPictureElement, coverClipPicture, eraseClipPicture, paintClipPicture, type ClipPagePicture } from "./clip-page-picture";
import type { ClipPlane, ClipPlaneGrid } from "./clip-plane";

/** 알파만 정한 그림. 색은 자리마다 다르다. */
const pictureOf = (width: number, height: number, alphas: readonly number[], place: Partial<ClipPagePicture> = {}): ClipPagePicture => ({
  width,
  height,
  data: Uint8Array.from(alphas.flatMap((alpha, index) => [index, index + 50, index + 100, alpha])),
  x: 0,
  y: 0,
  pixel: 1,
  ...place,
});
const alphasOf = (picture: ClipPagePicture | null): number[] | null => (picture === null ? null : [...picture.data.filter((_value, index) => index % 4 === 3)]);
const gridOf = (width: number, height: number, density = 1): ClipPlaneGrid => ({ step: 1, width, height, density });

describe("coverClipPicture", () => {
  it("화소마다 그 가운데가 놓인 칸의 값만큼 남기고 색은 그대로 둔다", () => {
    const picture = pictureOf(2, 2, [255, 255, 200, 100], { x: 1, y: 1 });
    const cover = { grid: gridOf(4, 4), plane: Uint8Array.of(9, 9, 9, 9, 9, 255, 128, 9, 9, 0, 51, 9, 9, 9, 9, 9) };
    const covered = coverClipPicture(picture, cover);
    expect(covered).toEqual({ ...picture, data: Uint8Array.of(0, 50, 100, 255, 1, 51, 101, 128, 2, 52, 102, 0, 3, 53, 103, 20) });
    expect(alphasOf(picture)).toEqual([255, 255, 200, 100]);
  });

  it("칸이 화소보다 크거나 작아도 자리로 찾고, 캔버스 밖은 가장 가까운 칸을 따른다", () => {
    const wide = pictureOf(4, 1, [255, 255, 255, 255], { x: -2, y: -5 });
    // 칸 하나가 페이지 2px이다. 화소의 가운데는 −1.5, −0.5, 0.5, 1.5다.
    expect(alphasOf(coverClipPicture(wide, { grid: gridOf(2, 1, 0.5), plane: Uint8Array.of(10, 20) }))).toEqual([10, 10, 10, 10]);
    expect(alphasOf(coverClipPicture({ ...wide, x: 2 }, { grid: gridOf(2, 1, 0.5), plane: Uint8Array.of(10, 20) }))).toEqual([20, 20, 20, 20]);
    expect(alphasOf(coverClipPicture({ ...wide, x: 0, y: 0, pixel: 0.5 }, { grid: gridOf(2, 1), plane: Uint8Array.of(10, 20) }))).toEqual([10, 10, 20, 20]);
  });

  it("모두 가려지면 null이다", () => {
    expect(coverClipPicture(pictureOf(2, 1, [255, 3]), { grid: gridOf(2, 1), plane: Uint8Array.of(0, 0) })).toBeNull();
    expect(coverClipPicture(pictureOf(2, 1, [0, 3]), { grid: gridOf(2, 1), plane: Uint8Array.of(255, 1) })).toBeNull();
  });
});

describe("eraseClipPicture", () => {
  it("화소와 맞는 칸에 칠한 만큼 지운다", () => {
    const picture = pictureOf(3, 1, [255, 200, 100], { x: 40, y: 50, pixel: 0.25 });
    const paint = vi.fn((plane: ClipPlane, _grid: ClipPlaneGrid) => plane.set([255, 51, 0]));
    expect(alphasOf(eraseClipPicture(picture, paint))).toEqual([0, 160, 100]);
    expect(paint.mock.calls[0]?.[1]).toEqual({ step: 1, width: 3, height: 1, density: 4 });
    expect(alphasOf(picture)).toEqual([255, 200, 100]);
  });

  it("모두 지워지면 null이다", () => {
    expect(eraseClipPicture(pictureOf(2, 1, [255, 9]), (plane) => plane.fill(255))).toBeNull();
  });
});

describe("paintClipPicture", () => {
  const painted = (picture: ClipPagePicture, grid: ClipPlaneGrid, opacity = 1, start = 0): number[] => {
    const plane = new Uint8Array(grid.width * grid.height).fill(start);
    paintClipPicture(plane, grid, picture, opacity);
    return [...plane];
  };

  it("칸과 화소가 맞으면 알파를 그대로 칠하고, 이미 있는 값과 큰 쪽을 남긴다", () => {
    expect(painted(pictureOf(2, 1, [255, 60], { x: 1, y: 1 }), gridOf(4, 3))).toEqual([0, 0, 0, 0, 0, 255, 60, 0, 0, 0, 0, 0]);
    expect(painted(pictureOf(2, 1, [255, 60], { x: 1, y: 1 }), gridOf(4, 3), 1, 100)).toEqual([100, 100, 100, 100, 100, 255, 100, 100, 100, 100, 100, 100]);
    expect(painted(pictureOf(2, 1, [255, 60]), gridOf(2, 1), 0.5)).toEqual([128, 30]);
  });

  it("칸 하나에 화소가 여럿이면 평균하고, 화소가 칸보다 크면 되풀이한다", () => {
    expect(painted(pictureOf(4, 2, [255, 255, 0, 0, 255, 0, 0, 100], { pixel: 0.5 }), gridOf(2, 1))).toEqual([Math.round(765 / 4), 25]);
    expect(painted(pictureOf(2, 1, [10, 20], { pixel: 2 }), gridOf(4, 2))).toEqual([10, 10, 20, 20, 10, 10, 20, 20]);
    // 칸 하나가 화소 1.5개면 반올림한 자리까지의 화소를 평균한다: 첫 칸은 0과 1, 둘째 칸은 2.
    expect(painted(pictureOf(3, 3, [255, 0, 255, 255, 0, 255, 255, 0, 255]), gridOf(2, 2, 2 / 3))).toEqual([128, 255, 128, 255]);
  });

  it("그림이 반만 걸친 칸은 반만 덮이고, 칸 밖은 잘린다", () => {
    expect(painted(pictureOf(2, 2, [200, 200, 200, 200], { x: 0.5, y: 0, pixel: 0.5 }), gridOf(3, 1))).toEqual([100, 100, 0]);
    expect(painted(pictureOf(3, 1, [10, 20, 30], { x: -1 }), gridOf(1, 1))).toEqual([20]);
    expect(painted(pictureOf(1, 1, [10], { x: 5, y: 5 }), gridOf(2, 2))).toEqual([0, 0, 0, 0]);
  });
});

describe("clipPictureElement", () => {
  it("그림을 0.001px 단위의 자리에 곧게 놓는 이미지 요소를 만든다", async () => {
    const encode = vi.fn(async (_rgba: Uint8Array, width: number, height: number) => `png:${width}x${height}`);
    const picture = pictureOf(3, 2, [1, 2, 3, 4, 5, 6], { x: 10.12345, y: -0.0004, pixel: 0.142857 });
    const element = await clipPictureElement(picture, 0.5, { createId: () => "그림", meta: { name: "레이어", opacity: 0.5, blendMode: "multiply" } }, encode);
    expect(element).toEqual({ id: "그림", type: "image", src: "png:3x2", x: 10.123, y: -0, width: 0.429, height: 0.286, rotation: 0, name: "레이어", opacity: 0.25, blendMode: "multiply" });
    expect(encode.mock.calls[0]?.[0]).toBe(picture.data);
  });
});
