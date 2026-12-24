import "konva/napi-backend";
import { describe, expect, it } from "vitest";

import { studioKonvaRuntime } from "../render/studio-konva-runtime";
import { sampleCutSheetInk } from "./cut-sheet-ink";

/** 칠한 네모들만 있는 그림. 좌표는 그림의 너비와 높이를 1로 본 값이다. */
function paint(width: number, height: number, rects: readonly (readonly [number, number, number, number])[]): HTMLCanvasElement {
  const canvas = studioKonvaRuntime.Util.createCanvasElement(), context = canvas.getContext("2d")!;
  canvas.width = width;
  canvas.height = height;
  context.fillStyle = "#335577";
  for (const [x, y, w, h] of rects) context.fillRect(x * width, y * height, w * width, h * height);
  return canvas;
}
const measure = (image: HTMLCanvasElement, mask: HTMLCanvasElement | null) =>
  sampleCutSheetInk({ image, width: image.width, height: image.height, mask }, studioKonvaRuntime.Util.createCanvasElement());

describe("레이어 마스크로 가린 페이지 크기의 그림", () => {
  it("마스크 밖은 칠하지 않은 것으로 재고, 다 칠한 그림도 바탕으로 보지 않는다", () => {
    const full = paint(120, 400, [[0, 0, 1, 1]]), half = paint(120, 400, [[0, 0, 1, 0.5]]), window = paint(60, 200, [[0.1, 0.4, 0.5, 0.2]]);
    expect(measure(full, null)).toEqual({ left: 0, top: 0, right: 1, bottom: 1, filled: true });
    const seen = measure(full, window)!;
    expect(seen.filled).toBe(false);
    for (const [value, expected] of [[seen.left, 0.1], [seen.top, 0.4], [seen.right, 0.6], [seen.bottom, 0.6]] as const) expect(Math.abs(value - expected)).toBeLessThan(0.03);
    expect(measure(half, paint(120, 400, [[0, 0.7, 1, 0.2]]))).toMatchObject({ right: 0, bottom: 0, filled: false });
  });
});
