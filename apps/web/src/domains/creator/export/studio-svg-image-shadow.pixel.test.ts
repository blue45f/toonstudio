import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";

import { beforeAll, describe, expect, it } from "vitest";

import { exportPageToSvg } from "./studio-svg-export";

import type { SvgExportEl } from "./studio-svg-export";

type Picture = Extract<SvgExportEl, { type: "image" }>;
const SIZE = 200;
/** 흰 점 하나를 늘려 쓴다. 흰 종이에 놓으면 보이는 어두운 자리는 모두 그림자다. */
const WHITE = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVR4nGP4DwQACfsD/fteaysAAAAASUVORK5CYII=";
let resvg: typeof import("@resvg/resvg-wasm");

beforeAll(async () => {
  resvg = await import("@resvg/resvg-wasm");
  await resvg.initWasm(await readFile(createRequire(import.meta.url).resolve("@resvg/resvg-wasm/index_bg.wasm")));
});

/** 흰 종이에 놓인 흰 이미지의 그림자 짙기. 이미지의 가운데가 (100, 100)이 되게 놓는다. */
function render(over: Partial<Picture>): (x: number, y: number) => number {
  const { width = 80, height = 60, rotation = 0 } = over, turn = (rotation * Math.PI) / 180;
  const element: Picture = {
    id: "picture", type: "image", src: WHITE, width, height, rotation,
    x: 100 - (width / 2) * Math.cos(turn) + (height / 2) * Math.sin(turn), y: 100 - (width / 2) * Math.sin(turn) - (height / 2) * Math.cos(turn), ...over,
  };
  const { svg, skipped } = exportPageToSvg({ width: SIZE, height: SIZE, bg: "#ffffff", elements: [element] });
  expect(skipped).toEqual([]);
  const renderer = new resvg.Resvg(svg, { font: { loadSystemFonts: false } }), rendered = renderer.render();
  const pixels = new Uint8ClampedArray(rendered.pixels);
  rendered.free();
  renderer.free();
  return (x, y) => 255 - pixels[(y * SIZE + x) * 4]!;
}

const shadow = { shadowColor: "#000000", shadowBlur: 0, shadowOffsetX: 12, shadowOffsetY: 8, shadowOpacity: 0.5 } as const;

describe("SVG로 내보낸 이미지의 그림자", () => {
  it("모서리를 둥글린 이미지에도 지고, 그림자의 모서리도 둥글다", () => {
    const square = render(shadow), round = render({ ...shadow, cornerRadius: 18 });
    expect([square(148, 108), square(150, 136), square(100, 100)]).toEqual([128, 128, 0]);
    expect([round(148, 108), round(150, 136), round(100, 100)]).toEqual([128, 0, 0]);
  });

  it("이미지를 돌려도 캔버스처럼 원고의 같은 쪽으로 진다", () => {
    const half = render({ ...shadow, rotation: 180 }), quarter = render({ ...shadow, rotation: 90, cornerRadius: 6 });
    expect([half(148, 134), half(100, 134), half(52, 66)]).toEqual([128, 128, 0]);
    // 90도로 돌린 이미지는 가로 60, 세로 80이다.
    expect([quarter(138, 120), quarter(62, 80)]).toEqual([128, 0]);
  });

  it("작은 이미지의 크게 번진 그림자도 자르지 않는다", () => {
    const wide = render({ width: 60, height: 50, shadowColor: "#000000", shadowBlur: 24, shadowOffsetX: 0, shadowOffsetY: 15, shadowOpacity: 1 });
    expect(wide(100, 144)).toBeGreaterThan(60);
    expect(wide(100, 150)).toBeGreaterThan(30);
    expect(wide(100, 160)).toBeGreaterThan(4);
  });

  it("반투명한 이미지는 캔버스처럼 아래의 그림자가 비쳐 보인다", () => {
    const half = render({ ...shadow, opacity: 0.5 });
    // 그림자는 0.5 × 0.5로 옅어지고, 그 위에 이미지가 절반만 덮인다.
    expect(half(148, 108)).toBeCloseTo(64, -0.5);
    expect(half(110, 108)).toBeCloseTo(32, -0.5);
  });
});
