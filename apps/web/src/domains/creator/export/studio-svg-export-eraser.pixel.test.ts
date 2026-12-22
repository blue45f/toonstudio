import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";

import { beforeAll, describe, expect, it } from "vitest";

import { isStudioBrushEraseStroke, toStudioBrushEraseStroke } from "../brush/studio-brush-erase-stroke";
import { planStudioDrawPointerStart } from "../brush/studio-draw-pointer-start-plan";
import { exportPageToSvg } from "./studio-svg-export";

import type { DrawEl } from "../studio-element-model";
import type { SvgExportEl } from "./studio-svg-export";

const WIDTH = 64;
const HEIGHT = 64;
let resvgModule: typeof import("@resvg/resvg-wasm");

beforeAll(async () => {
  resvgModule = await import("@resvg/resvg-wasm");
  const require = createRequire(import.meta.url);
  await resvgModule.initWasm(
    await readFile(require.resolve("@resvg/resvg-wasm/index_bg.wasm")),
  );
});

function rect(id: string, fill: string, points: number[]): Extract<SvgExportEl, { type: "draw" }> {
  return {
    id,
    type: "draw",
    kind: "rect",
    points,
    stroke: fill,
    strokeWidth: 0,
    fill,
  };
}

function eraser(
  id: string,
  opacity = 1,
): Extract<SvgExportEl, { type: "draw" }> {
  return {
    id,
    type: "draw",
    kind: "freehand",
    mode: "eraser",
    points: [0, 32, 64, 32],
    stroke: "#5ac8fa",
    strokeWidth: 12,
    opacity,
  };
}

function render(elements: SvgExportEl[], transparentBg = false): Uint8ClampedArray {
  const result = exportPageToSvg({
    width: WIDTH,
    height: HEIGHT,
    bg: "#ffffff",
    transparentBg,
    elements,
  });
  expect(result.skipped).toEqual([]);
  const renderer = new resvgModule.Resvg(result.svg, {
    shapeRendering: 2,
    font: { loadSystemFonts: false },
  });
  const rendered = renderer.render();
  try {
    return new Uint8ClampedArray(rendered.pixels);
  } finally {
    rendered.free();
    renderer.free();
  }
}

function rgba(pixels: Uint8ClampedArray, x: number, y: number): readonly number[] {
  const offset = (y * WIDTH + x) * 4;
  return [...pixels.slice(offset, offset + 4)];
}

describe("SVG causal eraser pixel parity", () => {
  it("keeps the page background, removes earlier ink, and lets later ink repaint", () => {
    const pixels = render([
      rect("ink", "#ff0000", [8, 8, 56, 56]),
      eraser("erase"),
      rect("repaint", "#0000ff", [26, 26, 38, 38]),
    ]);

    expect(rgba(pixels, 16, 16)).toEqual([255, 0, 0, 255]);
    expect(rgba(pixels, 16, 32)).toEqual([255, 255, 255, 255]);
    expect(rgba(pixels, 32, 32)).toEqual([0, 0, 255, 255]);
  });

  it("preserves transparent-background alpha and fractional eraser opacity", () => {
    const fullyErased = render([
      rect("ink", "#ff0000", [8, 8, 56, 56]),
      eraser("erase"),
    ], true);
    expect(rgba(fullyErased, 16, 32)).toEqual([0, 0, 0, 0]);

    const halfErased = render([
      rect("ink", "#ff0000", [8, 8, 56, 56]),
      eraser("erase-half", 0.5),
    ], true);
    const partiallyTransparent = rgba(halfErased, 16, 32);
    // resvg exposes premultiplied RGBA: a half-alpha red pixel therefore carries R ≈ A ≈ 127.
    expect(partiallyTransparent[0]).toBeGreaterThanOrEqual(126);
    expect(partiallyTransparent[0]).toBeLessThanOrEqual(129);
    expect(partiallyTransparent[1]).toBe(0);
    expect(partiallyTransparent[2]).toBe(0);
    expect(partiallyTransparent[3]).toBeGreaterThanOrEqual(126);
    expect(partiallyTransparent[3]).toBeLessThanOrEqual(129);
  });

  it("preserves cream panel paper underneath destination-out erasing instead of leaving an opaque white streak", () => {
    const creamPanel: Extract<SvgExportEl, { type: "frame" }> = {
      id: "panel-cream",
      type: "frame",
      x: 4,
      y: 4,
      width: 56,
      height: 56,
      bgColor: "#FAF8F3",
      stroke: "#16100c",
      strokeWidth: 0,
    };

    const pixels = render([
      creamPanel,
      rect("ink", "#ff0000", [12, 12, 52, 52]),
      eraser("erase", 1),
    ]);

    // Non-erased ink inside the cream panel remains red.
    expect(rgba(pixels, 20, 18)).toEqual([255, 0, 0, 255]);
    // Erased band inside the cream panel reveals the cream panel paper (#FAF8F3), NOT white (#FFFFFF).
    expect(rgba(pixels, 20, 32)).toEqual([250, 248, 243, 255]);
    // Area outside the panel remains page background white.
    expect(rgba(pixels, 1, 1)).toEqual([255, 255, 255, 255]);

    // Fractional kneaded eraser over blank cream panel keeps the cream color intact.
    const halfOnBlankCream = render([creamPanel, eraser("erase-half", 0.5)]);
    expect(rgba(halfOnBlankCream, 20, 32)).toEqual([250, 248, 243, 255]);
  });
});

function penStroke(brush: string): DrawEl {
  const { element } = planStudioDrawPointerStart({
    id: `stroke-${brush}`,
    position: { x: 6, y: 20 },
    pointer: { pointerType: "pen", pressure: 0.2, tiltX: 0, tiltY: 0, twist: 0, timeStamp: 1 },
    drawMode: "pen", drawShape: "line", shapeFill: false, color: "#5ac8fa", strokeWidth: 14, brushOpacity: 0.8,
    brush, stampTuning: null, brushDynamics: {}, stabilizer: 0, stabilizerMode: "standard",
    velocitySensitivity: 0, pressureCurve: 1, positionScale: 1,
    brushTip: { tiltEnabled: false, angleDeg: 45, roundness: 0.32 },
    symmetry: { type: "none", centerX: 32, centerY: 32, radialCount: 6 },
  });
  const steps = Array.from({ length: 14 }, (_, index) => index);
  return {
    ...element,
    points: steps.flatMap((index) => [6 + index * 4, 20 + Math.round(18 * Math.sin(index / 4))]),
    pressures: steps.map((index) => 0.2 + index * 0.055),
    tiltXs: undefined, tiltYs: undefined, twists: undefined, speeds: undefined, tangentialPressures: undefined,
    altitudeAngles: undefined, azimuthAngles: undefined, contactWidths: undefined, contactHeights: undefined,
    sampleTimeOffsets: undefined,
  };
}

describe("브러시로 지운 획 내보내기", () => {
  // 사각형은 모서리가 둥글어서 화면보다 크게 깔아야 모든 칸이 꽉 찬다.
  const ink = rect("ink", "#ff0000", [-16, -16, 80, 80]);
  const alphas = (elements: SvgExportEl[]) => render(elements, true).filter((_, index) => index % 4 === 3);

  // 수채는 칠할 때도 둥근 선으로 내보내므로 지우기도 둥글다. 나머지는 저마다의 모양으로 지워야 한다.
  it.each([
    ["pen", true], ["gel-pen", true], ["ink-brush", true], ["oil", true], ["airbrush-fine", true],
    ["pencil-6b", true], ["charcoal", true], ["chisel-highlighter", true], ["watercolor", false],
  ] as const)(
    "%s: 같은 획을 칠했을 때 덮이는 만큼만 지워진다",
    (brush, ownShape) => {
      const pen = penStroke(brush);
      const erase = toStudioBrushEraseStroke(pen);
      expect(isStudioBrushEraseStroke(erase)).toBe(true);

      const painted = alphas([pen]);
      const left = alphas([ink, erase]);
      let largestGap = 0;
      for (let index = 0; index < painted.length; index += 1) {
        largestGap = Math.max(largestGap, Math.abs(255 - painted[index]! - left[index]!));
      }
      expect(Math.max(...painted)).toBeGreaterThan(60);
      expect(largestGap).toBeLessThanOrEqual(2);

      const round = alphas([ink, { ...erase, eraseWithBrush: undefined }]);
      expect(round.some((alpha, index) => Math.abs(alpha - left[index]!) > 40)).toBe(ownShape);
    },
  );
});
