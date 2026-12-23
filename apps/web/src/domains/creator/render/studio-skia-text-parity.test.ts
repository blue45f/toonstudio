import { describe, expect, it } from "vitest";

import { isStudioSkiaDocumentElement } from "./studio-skia-document-plan";
import { studioSkiaTextDrawsAlike } from "./studio-skia-text-parity";

import type { TextEl } from "../studio-element-model";

const TEXT: TextEl = { id: "t", type: "text", text: "새벽", x: 0, y: 0, width: 220, fontSize: 32, fill: "#111111", rotation: 0 };

describe("빠른 문서 그리기에 맡겨도 되는 글자", () => {
  it.each<[string, Partial<TextEl>]>([
    ["짧은 글", {}], ["Enter로 나눈 글", { text: "새벽\n네 시" }], ["가운데 맞춘 글", { align: "center" }], ["자간을 넓힌 글", { letterSpacing: 6 }],
    ["제자리에 둔 글자", { glyphOffsets: [{ dx: 0, dy: 0 }] }], ["빈 도형 연결", { flowShapeId: "" }],
  ])("%s은 맡긴다", (_name, patch) => {
    expect(studioSkiaTextDrawsAlike({ ...TEXT, ...patch })).toBe(true);
    expect(isStudioSkiaDocumentElement({ ...TEXT, ...patch })).toBe(true);
  });

  it.each<[string, Partial<TextEl>]>([
    ["저절로 접히는 글", { text: "비가 내리는 골목에서 우산도 없이 서 있던 사람" }], ["자간 때문에 접히는 글", { text: "새벽 네 시", letterSpacing: 30 }],
    ["상자 안 줄바꿈", { wrapInBox: true }], ["원 안에 흘린 글", { flowInsideCircle: true }], ["삼각형 안에 흘린 글", { flowInsideTriangle: true }],
    ["도형에 연결한 글", { flowShapeId: "cloud" }], ["글자를 옮긴 글", { glyphOffsets: [{ dx: 0, dy: -8 }] }], ["기준선을 올린 글", { baselineShift: 12 }],
    ["배경 상자가 있는 글", { textBackgroundEnabled: true }], ["장평을 줄인 글", { textHorizontalRatio: 80 }],
  ])("%s은 캔버스가 그린다", (_name, patch) => {
    expect(studioSkiaTextDrawsAlike({ ...TEXT, ...patch })).toBe(false);
    expect(isStudioSkiaDocumentElement({ ...TEXT, ...patch })).toBe(false);
  });
});
