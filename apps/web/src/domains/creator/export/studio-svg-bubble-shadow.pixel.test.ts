import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";

import { beforeAll, describe, expect, it } from "vitest";

import { exportPageToSvg } from "./studio-svg-export";

import type { SvgExportEl } from "./studio-svg-export";

type Bubble = Extract<SvgExportEl, { type: "bubble" }>;
const SIZE = 200;
let resvg: typeof import("@resvg/resvg-wasm");

beforeAll(async () => {
  resvg = await import("@resvg/resvg-wasm");
  await resvg.initWasm(await readFile(createRequire(import.meta.url).resolve("@resvg/resvg-wasm/index_bg.wasm")));
});

/** 흰 종이에 놓인 말풍선. 가운데가 (100, 100)이 되게 놓는다. */
function render(over: Partial<Bubble>): (x: number, y: number) => number {
  const { width = 80, height = 60, rotation = 0 } = over, turn = (rotation * Math.PI) / 180;
  const element: Bubble = {
    id: "say", type: "bubble", variant: "box", text: "", fill: "#ffffff", textFill: "#111111", stroke: "#ffffff", strokeWidth: 1, width, height, rotation,
    x: 100 - (width / 2) * Math.cos(turn) + (height / 2) * Math.sin(turn), y: 100 - (width / 2) * Math.sin(turn) - (height / 2) * Math.cos(turn), ...over,
  };
  const { svg, skipped } = exportPageToSvg({ width: SIZE, height: SIZE, bg: "#ffffff", elements: [element] });
  expect(skipped).toEqual([]);
  const renderer = new resvg.Resvg(svg, { font: { loadSystemFonts: false } }), rendered = renderer.render();
  const pixels = new Uint8ClampedArray(rendered.pixels);
  rendered.free();
  renderer.free();
  // 흰 종이라 붉은 칸 하나로 그림자의 짙기를 안다.
  return (x, y) => 255 - pixels[(y * SIZE + x) * 4]!;
}

const shadow = { shadowColor: "#000000", shadowBlur: 0, shadowOffsetX: 12, shadowOffsetY: 8, shadowOpacity: 0.5 } as const;

describe("SVG로 내보낸 말풍선의 그림자", () => {
  it("고른 쪽과 짙기로 지고, 켜지 않으면 지지 않는다", () => {
    const shaded = render(shadow), plain = render({});
    expect([shaded(148, 134), shaded(100, 100), shaded(52, 66)]).toEqual([128, 0, 0]);
    expect([plain(148, 134), plain(100, 100)]).toEqual([0, 0]);
  });

  it("말풍선을 돌려도 캔버스처럼 원고의 같은 쪽으로 진다", () => {
    const half = render({ ...shadow, rotation: 180 }), quarter = render({ ...shadow, rotation: 90 });
    expect([half(148, 134), half(52, 66)]).toEqual([128, 0]);
    // 90도로 돌린 말풍선은 가로 60, 세로 80이다.
    expect([quarter(138, 144), quarter(62, 56)]).toEqual([128, 0]);
  });

  it("반투명한 말풍선은 다 그린 뒤 옅어져 몸 아래의 그림자가 비치지 않고, 바탕색만 반투명하면 비친다", () => {
    const faded = render({ ...shadow, opacity: 0.5 }), sheer = render({ ...shadow, fill: "#ffffff80", stroke: "#ffffff00" });
    expect([faded(148, 134), faded(120, 110), faded(52, 66)]).toEqual([64, 0, 0]);
    // 그림자는 몸이 덮은 만큼만 지므로 0.5 × 0.5이고, 그 위에 흰 몸이 절반 덮인다.
    expect(sheer(120, 110)).toBeGreaterThan(28);
    expect(sheer(120, 110)).toBeLessThan(36);
  });

  it("작은 말풍선의 크게 번진 그림자도 자르지 않는다", () => {
    const wide = render({ width: 60, height: 50, shadowColor: "#000000", shadowBlur: 24, shadowOffsetX: 0, shadowOffsetY: 15, shadowOpacity: 1 });
    // 아래 끝은 125, 그림자는 140까지 짙고 그 아래로 옅어진다. 칸의 40%만 넓히면 145에서 끊긴다.
    expect(wide(100, 144)).toBeGreaterThan(60);
    expect(wide(100, 150)).toBeGreaterThan(30);
    expect(wide(100, 160)).toBeGreaterThan(4);
  });
});
