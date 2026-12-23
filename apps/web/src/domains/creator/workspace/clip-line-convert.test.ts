/** `.clip` 레이어 효과 '선 추출'을 걸 레이어와, 이미지 소재에서 달라지는 규칙. */
import { describe, expect, it } from "vitest";
import type { ClipLayer } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-document-types";
import { clipLayerLine } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-line-paint";
import { clipLayer, clipLineEffects } from "./clip-convert-test-kit";
import type { ClipLayerPicture } from "./clip-layer-picture";
import { clipLineNotes, clipShownLine, paintClipPictureLine } from "./clip-line-convert";

const pace = async (): Promise<void> => {};
const CANVAS = { width: 40, height: 20 };
const STILL = { center: { x: 0, y: 0 }, position: { x: 0, y: 0 }, scaleX: 1, scaleY: 1, rotationDegrees: 0 };
const isLined = (kind: ClipLayer["kind"], partial: Partial<ClipLayer> = {}): boolean => {
  const layer = clipLayer({ index: 0, kind, ...clipLineEffects(), ...partial });
  return clipShownLine([layer], layer, CANVAS) !== null;
};

describe("clipShownLine", () => {
  it("그림이 있거나 새로 칠하는 레이어에 걸고, 채움과 글자와 폴더에는 걸지 않는다", () => {
    expect((["raster", "model3d", "image-material", "vector", "fill", "text", "folder"] as const).map((kind) => isLined(kind))).toEqual([true, true, true, true, false, false, false]);
    expect(isLined("raster", clipLineEffects({ enabled: false }))).toBe(false);
    // 새로 칠하는 레이어에는 키프레임의 변환을 걸지 않는다.
    expect([isLined("vector", { transform: STILL }), isLined("raster", { transform: STILL })]).toEqual([false, true]);
  });
});

describe("clipLineNotes", () => {
  it("캐니의 선을 다듬는 설정이면 거칠 수 있다고 더 알린다", () => {
    const notesOf = (settings: Parameters<typeof clipLineEffects>[0]) => clipLineNotes(clipLineEffects(settings)).length;
    expect([notesOf({}), notesOf({ smooths: true }), notesOf({ algorithm: 1 }), notesOf({ algorithm: 1, smooths: true })]).toEqual([1, 1, 1, 2]);
    expect(clipLineNotes({ effects: null })).toHaveLength(1);
  });
});

describe("paintClipPictureLine", () => {
  const LINE = clipLayerLine(clipLineEffects({ black: { enabled: false, threshold: 240 } }))!;
  const colored = clipLayer({ index: 0, kind: "raster" });
  /** 왼쪽 절반은 검고 오른쪽 절반은 흰 불투명한 그림. */
  const split = (width: number, height: number): Pick<ClipLayerPicture, "extent" | "data"> => ({
    extent: { x: 0, y: 0, width, height },
    data: Uint8Array.from({ length: width * height * 4 }, (_value, at) => (at % 4 === 3 || (at >> 2) % width >= width / 2 ? 255 : 0)),
  });
  const cornersOf = (width: number, height: number) => [{ x: 0, y: 0 }, { x: width, y: 0 }, { x: width, y: height }, { x: 0, y: height }];
  const rowOf = (painted: Uint8Array, width: number, row: number): readonly string[] =>
    Array.from({ length: width }, (_value, x) => [...painted.subarray((row * width + x) * 4, (row * width + x) * 4 + 4)].join(","));
  const [BLANK, WHITE, BLACK] = ["0,0,0,0", "255,255,255,255", "0,0,0,255"];

  it("그림을 흰 바탕의 검은 선으로 바꾼다", async () => {
    const painted = await paintClipPictureLine(LINE, colored, split(8, 3), false, pace);
    expect(rowOf(painted, 8, 1)).toEqual([WHITE, WHITE, WHITE, BLACK, BLACK, WHITE, WHITE, WHITE]);
    expect(rowOf(await paintClipPictureLine(LINE, colored, split(8, 3), true, pace), 8, 1)).toEqual([BLANK, BLANK, BLANK, BLACK, BLACK, BLANK, BLANK, BLANK]);
  });

  it("이미지 소재는 놓은 그림의 네 변에서 3px씩 비운다", async () => {
    const picture = { ...split(12, 8), frame: { corners: cornersOf(12, 8), enlargement: 1.9 } };
    const painted = await paintClipPictureLine(LINE, colored, picture, false, pace);
    expect(rowOf(painted, 12, 4).map((pixel) => pixel.endsWith(",255"))).toEqual([false, false, false, true, true, true, true, true, true, false, false, false]);
    expect(rowOf(painted, 12, 4).slice(3, 9)).toEqual([WHITE, WHITE, BLACK, BLACK, WHITE, WHITE]);
    expect([rowOf(painted, 12, 2), rowOf(painted, 12, 5)].map((row) => row.every((pixel) => pixel.endsWith(",0")))).toEqual([true, true]);
  });

  it("두 배 넘게 키운 소재는 줄인 그림에서 찾은 선을 키운다. 선이 두 배로 굵고 옅다", async () => {
    const picture = { ...split(24, 24), frame: { corners: cornersOf(24, 24), enlargement: 2 } };
    const painted = await paintClipPictureLine(LINE, colored, picture, false, pace);
    const levels = rowOf(painted, 24, 12).map((pixel) => Number(pixel.split(",")[0]));
    // 반으로 줄인 그림에서는 선의 세기도 반(127)이다. 검은 쪽의 5번 화소는 네 방향에서 겹쳐 16까지 진해지고, 흰 쪽의 6번 화소는 한 방향에서만 찾아 128이다.
    const mix = (from: number, to: number, share: number): number => Math.round(from * (1 - share) + to * share);
    expect(levels.slice(8, 16)).toEqual([255, mix(255, 16, 0.25), mix(255, 16, 0.75), mix(16, 128, 0.25), mix(16, 128, 0.75), mix(128, 255, 0.25), mix(128, 255, 0.75), 255]);
    // 위아래로 나뉜 그림에서는 두 번째 방향이 경계의 두 쪽을 찾고, 그 뒤의 두 방향에서 다시 겹쳐 32까지 진해진다.
    const stacked = Uint8Array.from({ length: 24 * 24 * 4 }, (_value, at) => (at % 4 === 3 || at >> 2 >= 24 * 12 ? 255 : 0));
    const tall = await paintClipPictureLine(LINE, colored, { ...picture, data: stacked }, false, pace);
    const downward = Array.from({ length: 24 }, (_value, y) => tall[(y * 24 + 12) * 4]);
    expect(downward.slice(8, 16)).toEqual([255, mix(255, 32, 0.25), mix(255, 32, 0.75), 32, 32, mix(32, 255, 0.25), mix(32, 255, 0.75), 255]);
    // 줄인 그림에서 2px씩 비운다.
    expect(rowOf(painted, 24, 12).slice(0, 3)).toEqual([BLANK, BLANK, BLANK]);
    // 네 배면 두 번 줄이고, 화소가 네모나게 남는다.
    const larger = await paintClipPictureLine(LINE, colored, { ...split(64, 64), frame: { corners: cornersOf(64, 64), enlargement: 4 } }, false, pace);
    expect(rowOf(larger, 64, 32).slice(27, 37).map((pixel) => Number(pixel.split(",")[0]))).toEqual([255, 82, 82, 82, 82, 192, 192, 192, 192, 255]);
  });

  it("덮은 정도만 남는 레이어는 바탕 없이 그 색으로 그린다", async () => {
    const picture = { extent: { x: 0, y: 0, width: 4, height: 1 }, data: Uint8Array.of(0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 255, 0, 0, 0, 255) };
    const drawn = async (black: boolean, white: boolean) => rowOf(await paintClipPictureLine(LINE, { expressionColor: { mode: "gray", index: 1, black, white } }, picture, false, pace), 4, 0);
    expect(await drawn(true, false)).toEqual([BLANK, BLACK, BLACK, BLANK]);
    expect(await drawn(false, true)).toEqual([BLANK, WHITE, WHITE, BLANK]);
    // 검정과 흰색을 모두 쓰면 색이 있는 그림이다. 빈 곳에는 선을 그리지 않는다.
    expect(await drawn(true, true)).toEqual([BLANK, BLANK, BLACK, WHITE]);
  });
});
