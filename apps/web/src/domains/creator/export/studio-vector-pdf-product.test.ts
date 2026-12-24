// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest";

import { exportStudioCurrentPageVectorPdf, type StudioVectorPdfProductInput } from "./studio-vector-pdf-product";
import type { DrawEl } from "../studio-element-model";

afterEach(() => vi.restoreAllMocks());

const stroke: DrawEl = {
  id: "stroke-1",
  type: "draw",
  kind: "freehand",
  mode: "pen",
  points: [0, 0, 100, 100, 200, 200],
  stroke: "#336699",
  strokeWidth: 4,
  opacity: 0.8,
};

function exported(input: Pick<StudioVectorPdfProductInput, "drawElements" | "groups">) {
  const canvas = document.createElement("canvas");
  canvas.width = 200;
  canvas.height = 400;
  const jpeg = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0xff, 0xd9]);
  vi.spyOn(canvas, "toBlob").mockImplementation((callback) => {
    callback(new Blob([jpeg], { type: "image/jpeg" }));
  });
  return exportStudioCurrentPageVectorPdf({ canvas, logicalWidth: 200, logicalHeight: 400, title: "벡터 원고", ...input });
}

describe("Studio vector PDF product bridge", () => {
  it("emits the rendered page plus freehand strokes through the real PDF writer", async () => {
    const result = await exported({ drawElements: [stroke] });

    expect(new TextDecoder("latin1").decode(result.bytes.slice(0, 8))).toContain("%PDF-1.7");
    expect(result.vectorStrokeCount).toBe(1);
    expect(result.skippedStrokeCount).toBe(0);
    expect(result.warnings[0]).toContain("JPEG 배경");
  });

  it.each([
    ["합성 모드를 건 획", { blendMode: "multiply" }],
    ["캔버스에 없는 모드를 건 획", { blendMode: "linear-burn" }],
    ["모드를 고르지 않아도 아래에 곱해지는 형광펜", { brush: "highlighter" }],
    ["합성 모드를 건 폴더에 든 획", { groupId: "shade" }],
    ["그런 폴더 안의 폴더에 든 획", { groupId: "inner" }],
  ] satisfies [string, Partial<DrawEl>][])("%s은 제 색으로 다시 그리지 않는다. 섞인 모습이 페이지 그림에 이미 있다", async (_name, extra) => {
    const groups = [
      { id: "shade", name: "그림자", compositePath: [{ id: "f", blendMode: "multiply" }] },
      { id: "inner", name: "그림자 / 결", compositePath: [{ id: "f", blendMode: "multiply" }, { id: "g" }] },
    ];
    const result = await exported({ drawElements: [{ ...stroke, ...extra }], groups });
    expect(result).toMatchObject({ vectorStrokeCount: 0, skippedStrokeCount: 1 });
    expect(result.bytes).toEqual((await exported({ drawElements: [] })).bytes);
    expect(result.warnings).toContain("지우개·도형·혼합 모드를 쓴 획 등 1개 드로잉 요소는 화면 배경에만 포함돼요.");
  });

  it("보통으로 얹는 획은 폴더에 들어 있어도 벡터로 남긴다", async () => {
    const plain = await exported({ drawElements: [stroke] });
    const groups = [{ id: "ink", name: "선화", compositePath: [{ id: "f", blendMode: "source-over" }] }, { id: "pass", name: "묶음" }];
    for (const extra of [{ blendMode: "source-over" }, { groupId: "ink" }, { groupId: "pass" }]) {
      expect((await exported({ drawElements: [{ ...stroke, ...extra }], groups })).bytes).toEqual(plain.bytes);
    }
  });
});
