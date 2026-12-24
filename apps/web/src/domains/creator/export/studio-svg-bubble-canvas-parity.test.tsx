import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";

import { beforeAll, describe, expect, it, vi } from "vitest";

import { createStudioKonvaPixels } from "../__fixtures__/studio-konva-pixels.test-support";
import { StudioKonvaBubbleNode } from "../workspace/StudioKonvaBubbleNode";
import { exportPageToSvg } from "./studio-svg-export";

import type { ComponentProps } from "react";
import type { SvgExportEl } from "./studio-svg-export";

type Bubble = Extract<SvgExportEl, { type: "bubble" }>;
const SIZE = 220;
const VARIANTS = ["speech", "double", "thought", "shout", "box", "whisper", "scared", "system", "heart", "phone", "angry"] as const;
const LOOKS: Readonly<Record<string, Partial<Bubble>>> = {
  "그대로": {},
  "반투명하게": { opacity: 0.5 },
  "그림자를 켜고 돌려서": { shadowColor: "#000000", shadowBlur: 6, shadowOffsetX: 12, shadowOffsetY: 8, shadowOpacity: 0.6, rotation: 40 },
  "반투명하게 색 있는 그림자를 켜고 돌려서": { shadowColor: "#c02040", shadowBlur: 4, shadowOffsetX: -9, shadowOffsetY: 7, shadowOpacity: 0.7, opacity: 0.4, rotation: 200, x: 130, y: 150 },
};
let resvg: typeof import("@resvg/resvg-wasm");

beforeAll(async () => {
  resvg = await import("@resvg/resvg-wasm");
  await resvg.initWasm(await readFile(createRequire(import.meta.url).resolve("@resvg/resvg-wasm/index_bg.wasm")));
});

/** 흰 종이 위의 붉은·초록·파란 칸. */
type Reader = (x: number, y: number) => readonly [number, number, number];

function onCanvas(el: Bubble): Reader {
  const pixels = createStudioKonvaPixels(SIZE, SIZE);
  pixels.render(
    <StudioKonvaBubbleNode
      el={el as ComponentProps<typeof StudioKonvaBubbleNode>["el"]} theme="classic" selected={false} exporting effectiveScale={1} draggable={false}
      innerRef={vi.fn()} dragBoundFunc={(position) => position} onSelect={vi.fn()} onEdit={vi.fn()} onChange={vi.fn()}
    />,
  );
  pixels.layer.draw();
  const { data } = pixels.layer.getNativeCanvasElement().getContext("2d")!.getImageData(0, 0, SIZE, SIZE);
  return (x, y) => {
    const at = (y * SIZE + x) * 4, alpha = data[at + 3]! / 255, over = (channel: number) => Math.round(data[at + channel]! * alpha + 255 * (1 - alpha));
    return [over(0), over(1), over(2)];
  };
}

function inSvg(el: Bubble): Reader {
  const { svg } = exportPageToSvg({ width: SIZE, height: SIZE, bg: "#ffffff", elements: [el] });
  const renderer = new resvg.Resvg(svg, { font: { loadSystemFonts: false } }), rendered = renderer.render(), pixels = new Uint8ClampedArray(rendered.pixels);
  rendered.free();
  renderer.free();
  return (x, y) => { const at = (y * SIZE + x) * 4; return [pixels[at]!, pixels[at + 1]!, pixels[at + 2]!]; };
}

const AROUND = [-2, 0, 2].flatMap((dx) => [-2, 0, 2].map((dy) => [dx, dy] as const));
const apart = (a: readonly number[], b: readonly number[]) => Math.max(...a.map((value, index) => Math.abs(value - b[index]!)));

/** 가장자리는 엔진마다 다르게 다듬으므로, 둘레와 색이 이어지는 자리만 견준다. */
function differences(el: Bubble): { readonly compared: number; readonly different: readonly string[] } {
  const canvas = onCanvas(el), svg = inSvg(el), different: string[] = [];
  let compared = 0;
  for (let y = 4; y < SIZE - 4; y += 4) for (let x = 4; x < SIZE - 4; x += 4) {
    const color = canvas(x, y);
    if (AROUND.some(([dx, dy]) => apart(canvas(x + dx, y + dy), color) > 12 || apart(svg(x + dx, y + dy), svg(x, y)) > 12)) continue;
    compared += 1;
    if (apart(color, svg(x, y)) > 6) different.push(`(${x}, ${y}) 캔버스 ${color} · SVG ${svg(x, y)}`);
  }
  return { compared, different };
}

describe("SVG로 내보낸 말풍선은 캔버스와 같은 색이다", () => {
  it.each(Object.entries(LOOKS))("%s", (_name, look) => {
    for (const variant of VARIANTS) {
      const { compared, different } = differences({
        id: "say", type: "bubble", variant, text: "", fill: "#90a0d0", textFill: "#111111", stroke: "#a04020", strokeWidth: 4,
        x: 90, y: 70, width: 90, height: 60, rotation: 0, ...look,
      });
      expect(compared, variant).toBeGreaterThan(1_800);
      expect(different, variant).toEqual([]);
    }
  }, 60_000);
});
