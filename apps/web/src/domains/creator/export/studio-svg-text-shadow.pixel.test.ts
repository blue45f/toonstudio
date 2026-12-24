import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";

import { beforeAll, describe, expect, it } from "vitest";

import { exportPageToSvg } from "./studio-svg-export";

import type { SvgExportEl } from "./studio-svg-export";

type Words = Extract<SvgExportEl, { type: "text" }>;
const SIZE = 240;
let resvg: typeof import("@resvg/resvg-wasm");
let font: Uint8Array;

beforeAll(async () => {
  resvg = await import("@resvg/resvg-wasm");
  await resvg.initWasm(await readFile(createRequire(import.meta.url).resolve("@resvg/resvg-wasm/index_bg.wasm")));
  font = await readFile(new URL("../../../../public/fonts/business-plan-noto-sans-kr-bold-subset.ttf", import.meta.url));
});

/** 흰 종이에 그린 글의 어두운 자리의 가운데와 넓이. */
function dark(look: Partial<Words>): { readonly x: number; readonly y: number; readonly area: number } {
  const element: Words = { id: "words", type: "text", text: "AB", x: 120, y: 110, width: 40, fontSize: 24, fill: "#000000", rotation: 0, ...look };
  const { svg } = exportPageToSvg({ width: SIZE, height: SIZE, bg: "#ffffff", elements: [element] });
  const renderer = new resvg.Resvg(svg, { font: { fontBuffers: [font], defaultFontFamily: "Noto Sans KR" } }), rendered = renderer.render();
  const pixels = new Uint8ClampedArray(rendered.pixels);
  rendered.free();
  renderer.free();
  let [x, y, area] = [0, 0, 0];
  for (let at = 0; at < pixels.length; at += 4) {
    const ink = (255 - pixels[at]!) / 255;
    x += ((at / 4) % SIZE) * ink;
    y += Math.floor(at / 4 / SIZE) * ink;
    area += ink;
  }
  return { x: x / area, y: y / area, area };
}

describe("SVG로 내보낸 글의 그림자", () => {
  it.each([
    ["그대로", {}],
    ["거꾸로 돌려서", { rotation: 180 }],
    ["옆으로 돌려서", { rotation: 90 }],
    ["비스듬히 돌려서", { rotation: -35 }],
    ["기울여서", { skewX: 20, rotation: 30 }],
    ["세로쓰기로 돌려서", { vertical: true, rotation: 90 }],
    ["흰 배경 상자를 켜고 돌려서", { textBackgroundEnabled: true, textBackgroundColor: "#ffffff", textBackgroundAlpha: 1, rotation: 90 }],
  ] as const)("%s: 캔버스처럼 원고의 같은 쪽에 온전히 진다", (_name, look) => {
    // 흰 글의 그림자만 남긴다. 그림자는 글과 겹치지 않을 만큼 멀리 진다.
    const words = dark(look), shadow = dark({ ...look, fill: "#ffffff", shadowColor: "#000000", shadowBlur: 0, shadowOffsetX: 52, shadowOffsetY: 40, shadowOpacity: 1 });
    expect(shadow.area / words.area).toBeCloseTo(1, 1);
    expect(shadow.x - words.x).toBeCloseTo(52, 0);
    // 기울이면 캔버스가 세로 배율로 보는 값이 달라져 조금 덜 내려간다.
    expect(Math.abs(shadow.y - words.y - 40)).toBeLessThan("skewX" in look ? 3 : 0.5);
  });

  it("가로·세로 비율을 늘린 글은 캔버스처럼 어긋남도 함께 늘어난다", () => {
    const look = { textHorizontalRatio: 150, textVerticalRatio: 100, rotation: 180 };
    const words = dark(look), shadow = dark({ ...look, fill: "#ffffff", shadowColor: "#000000", shadowBlur: 0, shadowOffsetX: 40, shadowOffsetY: 36, shadowOpacity: 1 });
    expect(shadow.x - words.x).toBeCloseTo(60, 0);
    expect(shadow.y - words.y).toBeCloseTo(36, 0);
  });
});
