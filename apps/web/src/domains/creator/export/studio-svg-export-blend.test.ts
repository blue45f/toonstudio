import { describe, expect, it } from "vitest";

import { exportPageToSvg, type SvgExportEl, type SvgExportPageInput } from "./studio-svg-export";
import { studioSvgCssBlendMode } from "./studio-svg-export-elements";

function rectEl(blendMode: string): Extract<SvgExportEl, { type: "draw" }> {
  return {
    id: "d1",
    type: "draw",
    kind: "rect",
    points: [10, 20, 110, 80],
    stroke: "#111111",
    strokeWidth: 2,
    fill: "#ff0000",
    blendMode,
  };
}

function page(elements: SvgExportEl[]): SvgExportPageInput {
  return { width: 200, height: 200, bg: "#ffffff", elements };
}

describe("SVG 내보내기 더하기(발광)", () => {
  it("lighter 는 plus-lighter, CSS 혼합 모드는 그대로, 나머지는 null 로 옮긴다", () => {
    expect(studioSvgCssBlendMode("lighter")).toBe("plus-lighter");
    expect(studioSvgCssBlendMode("multiply")).toBe("multiply");
    expect(studioSvgCssBlendMode("luminosity")).toBe("luminosity");
    expect(studioSvgCssBlendMode("destination-out")).toBeNull();
    expect(studioSvgCssBlendMode("plus-lighter")).toBeNull();
  });

  it("lighter 요소를 mix-blend-mode:plus-lighter 그룹으로 내보내고 근사 고지를 남기지 않는다", () => {
    const { svg, skipped } = exportPageToSvg(page([rectEl("lighter")]));
    expect(svg).toContain('<g style="mix-blend-mode:plus-lighter">');
    expect(skipped.some((skip) => skip.id === "d1")).toBe(false);
  });
});
