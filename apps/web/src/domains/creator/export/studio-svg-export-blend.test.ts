import { describe, expect, it } from "vitest";

import { exportPageToSvg, type SvgExportEl, type SvgExportPageInput } from "./studio-svg-export";
import { STUDIO_LAYER_BLEND_MODE_OPTIONS } from "../studio-blend-preview";
import { resolveSvgExportSkipLabel } from "../status-i18n/studio-producer-error-i18n-exports";
import { CSS_BLEND_MODES, studioSvgBlend, studioSvgCssBlendMode } from "./studio-svg-export-elements";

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

describe("SVG 내보내기의 CSS에 없는 합성 모드", () => {
  it("가장 가까운 모드로 바꾸고 알린다. 나누기는 가까운 것이 없어 보통으로 그린다", () => {
    const replaced = STUDIO_LAYER_BLEND_MODE_OPTIONS.map(({ id }) => ({ id, ...studioSvgBlend(id) })).filter(({ notice }) => notice !== null);
    expect(replaced.map(({ id, css }) => [id, css])).toEqual([
      ["linear-dodge", "plus-lighter"], ["linear-burn", "multiply"], ["vivid-light", "hard-light"], ["linear-light", "hard-light"], ["pin-light", "hard-light"],
      ["hard-mix", "hard-light"], ["darker-color", "darken"], ["lighter-color", "lighten"], ["subtract", "difference"], ["divide", null],
    ]);
    for (const { css } of replaced) expect(css === null || css === "plus-lighter" || CSS_BLEND_MODES.has(css)).toBe(true);
    expect(studioSvgBlend(undefined)).toEqual({ css: null, notice: null });
  });

  it("요소와 합성 폴더에 함께 쓰고, 무엇이 달라지는지 말해 준다", () => {
    const burned = exportPageToSvg(page([rectEl("linear-burn")]));
    expect(burned.svg).toContain('<g style="mix-blend-mode:multiply">');
    expect(burned.skipped.map(({ id, mode, label }) => [id, mode, resolveSvgExportSkipLabel(label)])).toEqual([
      ["d1", "approximated", "혼합 모드(linear-burn)는 SVG에 없어 가장 비슷한 모드로 바꿔 내보냈어요. 색이 화면과 조금 다를 수 있어요."],
    ]);

    const inFolder = { ...rectEl("source-over"), groupId: "g" };
    const folder = (blendMode: string) => exportPageToSvg({ ...page([inFolder]), groups: [{ id: "g", name: "폴더", compositePath: [{ id: "f", blendMode }] }] });
    expect(folder("subtract").svg).toContain('<g style="isolation:isolate;mix-blend-mode:difference">');
    expect(folder("subtract").skipped).toEqual([{ id: "d1", type: "draw", mode: "approximated", label: { code: "blendModeApproximated", params: { blend: "subtract" } } }]);
    expect(folder("divide").svg).toContain('<g style="isolation:isolate">');
    expect(folder("divide").skipped).toEqual([{ id: "d1", type: "draw", mode: "approximated", label: { code: "blendModeUnsupported", params: { blend: "divide" } } }]);
    expect(folder("multiply").skipped).toEqual([]);
  });
});
