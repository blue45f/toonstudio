import { describe, expect, it } from "vitest";

import { studioTextNeedsEditDialog } from "./studio-text-edit-surface";

import type { BubbleEl, TextEl } from "../studio-element-model";

const TEXT: TextEl = { id: "t", type: "text", text: "대사", x: 0, y: 0, width: 200, fontSize: 24, fill: "#111111", rotation: 0 };
const BUBBLE: BubbleEl = { ...TEXT, type: "bubble", variant: "speech", height: 100, textFill: "#111111" };

describe("글자를 캔버스 위에서 고칠지, 창에서 고칠지", () => {
  it.each<[string, Partial<TextEl>]>([
    ["세로쓰기", { vertical: true }], ["곡선", { textPath: { shape: "arcUp", curve: 60 } }], ["루비", { rubySpans: [{ start: 0, end: 1, ruby: "루" }] }],
    ["구간 서식", { rangeFormats: [{ start: 0, end: 1, textColor: "#ff0000" }] }], ["글자 이동", { glyphOffsets: [{ dx: 0, dy: -8 }] }], ["다른 도형 안", { flowShapeId: "cloud" }],
  ])("%s 글자는 창에서 고친다", (_name, patch) => {
    expect(studioTextNeedsEditDialog({ ...TEXT, ...patch })).toBe(true);
  });

  it.each<[string, Partial<TextEl>]>([
    ["보통", {}], ["배경 상자와 장평", { textBackgroundEnabled: true, textHorizontalRatio: 80 }], ["펴 놓은 곡선", { textPath: { shape: "none", curve: 50 } }],
    ["지운 서식", { rubySpans: [], rangeFormats: [], glyphOffsets: [], flowShapeId: "" }], ["원 안", { flowInsideCircle: true }],
  ])("%s 글자는 캔버스 위에서 고친다", (_name, patch) => {
    expect(studioTextNeedsEditDialog({ ...TEXT, ...patch })).toBe(false);
  });

  it("말풍선은 글자를 나눠 그리는 대사만 창에서 고친다", () => {
    expect(studioTextNeedsEditDialog(BUBBLE)).toBe(false);
    expect(studioTextNeedsEditDialog({ ...BUBBLE, vertical: true })).toBe(true);
    expect(studioTextNeedsEditDialog({ ...BUBBLE, rubySpans: [{ start: 0, end: 1, ruby: "루" }] })).toBe(true);
    expect(studioTextNeedsEditDialog({ ...BUBBLE, rangeFormats: [{ start: 0, end: 1, fontSize: 30 }] })).toBe(true);
  });

  it("글자가 아닌 요소와 빈 자리에는 묻지 않는다", () => {
    expect(studioTextNeedsEditDialog(null)).toBe(false);
    expect(studioTextNeedsEditDialog({ ...TEXT, type: "sticker" })).toBe(false);
  });
});
