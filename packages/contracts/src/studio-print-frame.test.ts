import { describe, expect, it } from "vitest";

import { STUDIO_PRINT_FRAME_MAX_PIXELS, isStudioPrintFrames } from "./studio-print-frame";

const box = { x: 65.75, y: 93.8, width: 588.5, height: 832.09 };
const frame = { trim: box, bleed: 8.4, inner: { x: 107.9, y: 134.5, width: 504.2, height: 750.8 } };

describe("isStudioPrintFrames", () => {
  it("한 쪽과 펼침면을 받는다. 도련과 기본 틀은 없을 수 있다", () => {
    expect(isStudioPrintFrames([frame])).toBe(true);
    expect(isStudioPrintFrames([frame, { ...frame, trim: { ...box, x: 700 } }])).toBe(true);
    expect(isStudioPrintFrames([{ trim: box, bleed: 0, inner: null }])).toBe(true);
  });

  it("자리는 페이지 밖으로 나갈 수 있고, 크기와 함께 한도까지만 받는다", () => {
    const max = STUDIO_PRINT_FRAME_MAX_PIXELS;
    const withTrim = (change: Partial<typeof box>) => [{ ...frame, trim: { ...box, ...change } }];
    expect(isStudioPrintFrames(withTrim({ x: -max, y: max, width: max, height: 0.01 }))).toBe(true);
    for (const change of [{ x: -max - 1 }, { y: max + 1 }, { width: max + 1 }, { height: max + 1 }]) expect(isStudioPrintFrames(withTrim(change))).toBe(false);
    expect(isStudioPrintFrames([{ ...frame, bleed: max }])).toBe(true);
    expect(isStudioPrintFrames([{ ...frame, bleed: max + 1 }])).toBe(false);
  });

  it.each([
    ["목록이 아닌 값", frame],
    ["빈 값", null],
    ["빈 목록", []],
    ["셋", [frame, frame, frame]],
    ["빈 자리", [null]],
    ["배열로 적은 상자", [{ ...frame, trim: [0, 0, 10, 10] }]],
    ["재단선 없음", [{ bleed: 0, inner: null }]],
    ["빈 재단선", [{ ...frame, trim: null }]],
    ["도련 없음", [{ trim: box, inner: null }]],
    ["기본 틀 칸 없음", [{ trim: box, bleed: 0 }]],
    ["비워 둔 기본 틀", [{ trim: box, bleed: 0, inner: undefined }]],
    ["모르는 칸", [{ ...frame, safe: 3 }]],
    ["상자의 모르는 칸", [{ ...frame, trim: { ...box, rotation: 0 } }]],
    ["상자의 모자란 칸", [{ ...frame, inner: { x: 0, y: 0, width: 10 } }]],
    ["글자로 적은 자리", [{ ...frame, trim: { ...box, x: "65" } }]],
    ["수가 아닌 자리", [{ ...frame, trim: { ...box, y: Number.NaN } }]],
    ["끝없는 크기", [{ ...frame, trim: { ...box, width: Number.POSITIVE_INFINITY } }]],
    ["너비 0", [{ ...frame, trim: { ...box, width: 0 } }]],
    ["높이 0", [{ ...frame, inner: { ...box, height: 0 } }]],
    ["음수 크기", [{ ...frame, inner: { ...box, width: -1 } }]],
    ["음수 도련", [{ ...frame, bleed: -0.01 }]],
    ["수가 아닌 도련", [{ ...frame, bleed: Number.NaN }]],
    ["뒤에 섞인 잘못된 상자", [frame, { ...frame, bleed: "3" }]],
  ])("%s은(는) 받지 않는다", (_name, value) => {
    expect(isStudioPrintFrames(value)).toBe(false);
  });
});
