// @vitest-environment jsdom
import "konva/napi-backend";
import { describe, expect, it } from "vitest";

import { DEFAULT_PAGE_GRADE } from "../project/page-grade";
import { drawStudioWatermarkOnCanvas } from "../publishing/draw-studio-watermark";
import { DEFAULT_WATERMARK } from "../publishing/watermark";
import { bakeStudioPageGradeIntoCanvas } from "../render/studio-page-grade-bake";
import { finishStudioExportedPage } from "./studio-exported-page-finish";

const SIGNED = { ...DEFAULT_WATERMARK, enabled: true, text: "서명", opacity: 1, size: 0.08 };
const GRADE = { ...DEFAULT_PAGE_GRADE, brightness: 0.8, saturation: 0.3, vignette: 0.6 };

/** 위는 파랗고 아래는 비친 그림. */
function page(width: number, height: number): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  [canvas.width, canvas.height] = [width, height];
  const context = canvas.getContext("2d")!;
  context.fillStyle = "#3366cc";
  context.fillRect(0, 0, width, height / 2);
  return canvas;
}
const pixels = (canvas: HTMLCanvasElement) => canvas.getContext("2d")!.getImageData(0, 0, canvas.width, canvas.height).data;
/** 흰 서명이 놓인 자리. 그림의 크기에 대한 비율로 준다. */
function signature(canvas: HTMLCanvasElement) {
  const { width, height } = canvas;
  const data = pixels(canvas);
  let [left, top, right, bottom] = [width, height, 0, 0];
  for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) {
    if (data[(y * width + x) * 4]! < 200) continue;
    [left, top, right, bottom] = [Math.min(left, x), Math.min(top, y), Math.max(right, x), Math.max(bottom, y)];
  }
  return [left / width, top / height, right / width, bottom / height];
}

describe("내보낼 그림의 마무리", () => {
  it("내보내기와 같은 순서로 색보정을 입히고 서명을 얹는다", () => {
    const exported = bakeStudioPageGradeIntoCanvas(page(400, 300), GRADE);
    drawStudioWatermarkOnCanvas(exported, SIGNED);
    const shown = document.createElement("canvas");
    finishStudioExportedPage(shown, page(400, 300), { grade: GRADE, watermark: SIGNED, width: 400, height: 300 });
    expect([shown.width, shown.height]).toEqual([400, 300]);
    expect(pixels(shown)).toEqual(pixels(exported));
  });

  it("줄여 보여도 서명은 내보낼 크기에서 정한 자리와 크기를 지킨다", () => {
    const [exported, shown] = [page(300, 300), document.createElement("canvas")];
    // 폭이 좁은 파일은 서명의 여백과 글자가 최소 크기에 걸린다. 줄인 크기로 다시 계산하면 자리가 어긋난다.
    const small = { ...SIGNED, size: 0.03 };
    drawStudioWatermarkOnCanvas(exported, small);
    finishStudioExportedPage(shown, page(900, 900), { grade: undefined, watermark: small, width: 300, height: 300 });
    signature(shown).forEach((edge, index) => { expect(Math.abs(edge - signature(exported)[index]!)).toBeLessThan(0.01); });
  });

  it("다시 그리면 앞서 그린 것이 남지 않는다", () => {
    const shown = document.createElement("canvas");
    finishStudioExportedPage(shown, page(200, 200), { grade: undefined, watermark: SIGNED, width: 200, height: 200 });
    finishStudioExportedPage(shown, page(200, 200), { grade: undefined, watermark: DEFAULT_WATERMARK, width: 200, height: 200 });
    expect(pixels(shown)).toEqual(pixels(page(200, 200)));
  });
});
