import { describe, expect, it } from "vitest";

import { buildTextPathData, textPathAdvanceWidth, type TextPathShape } from "../lettering/studio-text-path";

import { exportPageToSvg, type SvgExportEl } from "./studio-svg-export";

const SHAPES: TextPathShape[] = ["arcUp", "arcDown", "wave", "circleUp", "circleDown"];

describe("SVG 경로 글자의 시작 위치와 글자 예산", () => {
  it.each(SHAPES)("%s를 화면과 같은 진행 폭으로 내보내고 긴 한글 원문을 보존한다", (shape) => {
    for (const start of [0, 50, 100]) {
      for (const align of ["left", "center", "right"] as const) {
        const el: Extract<SvgExportEl, { type: "text" }> = {
          id: "path-text",
          type: "text",
          text: "시작을 옮겨도 마지막 한글과 & 기호까지",
          x: 20,
          y: 100,
          width: 220,
          fontSize: 40,
          font: "Pretendard, sans-serif",
          fontStyle: "bold italic",
          letterSpacing: 4,
          fill: "#172554",
          rotation: 0,
          align,
          textPath: { shape, curve: 60, start },
        };
        const advance = textPathAdvanceWidth({ ...el, fontFamily: el.font });
        const expected = buildTextPathData({ shape, curve: 60, start }, el.width, el.fontSize, advance);
        const { svg } = exportPageToSvg({ width: 2400, height: 1000, bg: "#ffffff", elements: [el] });
        expect(svg).toContain('d="' + expected + '"');
        expect(svg).toContain("시작을 옮겨도 마지막 한글과 &amp; 기호까지</textPath>");
        const startOffset = align === "left" ? "0" : align === "center" ? "50%" : "100%";
        const anchor = align === "left" ? "start" : align === "center" ? "middle" : "end";
        expect(svg).toContain('startOffset="' + startOffset + '" text-anchor="' + anchor + '"');
      }
    }
  });
});
