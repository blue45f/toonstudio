/** `.clip`의 재단 설정을 페이지의 재단 안내선으로: 크기 맞추기, 반올림, 적을 수 없는 값. */
import { isStudioPrintFrames, STUDIO_PRINT_FRAME_MAX_PIXELS } from "@toonstudio/contracts/studio-print-frame";
import { describe, expect, it } from "vitest";

import { CLIP_PRINT_FRAME_MAX_PIXELS, type ClipPrintFrame } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-print-frame";
import { clipDocument } from "./clip-convert-test-kit";
import { convertClipPrintFrames } from "./clip-print-frame-convert";

const box = (x: number, y: number, width: number, height: number) => ({ x, y, width, height });
/** 시험 원고는 1000x800이다. */
const convert = (printFrames: readonly ClipPrintFrame[] | null, canvasWidth: number) => convertClipPrintFrames({ ...clipDocument([]), printFrames }, { canvasWidth });

describe("convertClipPrintFrames", () => {
  it("페이지의 폭에 맞춰 줄이고 100분의 1px로 반올림한다", () => {
    const frames = [{ trim: box(93.111, 60, 813.777, 680), bleed: 41.339, inner: box(150, -0.001, 700, 560.05) }];
    expect(convert(frames, 720)).toEqual([{ trim: box(67.04, 43.2, 585.92, 489.6), bleed: 29.76, inner: box(108, 0, 504, 403.24) }]);
    // 페이지보다 작은 원고는 키우지 않는다.
    expect(convert(frames, 4000)).toEqual([{ trim: box(93.11, 60, 813.78, 680), bleed: 41.34, inner: box(150, 0, 700, 560.05) }]);
  });

  it("펼침면은 두 쪽을 차례대로 옮기고, 기본 틀이 없으면 없는 대로 둔다", () => {
    const pages = [40, 540].map((x) => ({ trim: box(x, 100, 420, 600), bleed: 0, inner: null }));
    expect(convert(pages, 500)).toEqual([20, 270].map((x) => ({ trim: box(x, 50, 210, 300), bleed: 0, inner: null })));
  });

  it("재단 설정이 없거나, 줄이면 크기가 남지 않으면 두지 않는다", () => {
    expect(convert(null, 720)).toBeNull();
    expect(convert([], 720)).toBeNull();
    expect(convert([{ trim: box(0, 0, 0.004, 800), bleed: 0, inner: null }], 720)).toBeNull();
    expect(convert([{ trim: box(0, 0, 900, 700), bleed: 0, inner: box(0, 0, 900, 0.004) }], 720)).toBeNull();
  });

  it("판독기가 받는 값의 한도는 페이지에 적는 한도와 같다", () => {
    expect(CLIP_PRINT_FRAME_MAX_PIXELS).toBe(STUDIO_PRINT_FRAME_MAX_PIXELS);
    const max = CLIP_PRINT_FRAME_MAX_PIXELS;
    const largest = convert([{ trim: box(-max, max, max, max), bleed: max, inner: box(max, -max, max, max) }], 1000);
    expect(isStudioPrintFrames(largest)).toBe(true);
  });
});
