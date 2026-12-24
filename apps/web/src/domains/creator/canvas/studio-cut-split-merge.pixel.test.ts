import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";

import { beforeAll, describe, expect, it } from "vitest";

import { planStudioSplitFrameSelected } from "../cuttoon-edit/studio-host-canvas-element-helpers";
import { exportPageToSvg } from "../export/studio-svg-export";

import type { El } from "../studio-element-model";

type Cut = Extract<El, { type: "frame" }>;

const SIZE = 200;
let resvgModule: typeof import("@resvg/resvg-wasm");

beforeAll(async () => {
  resvgModule = await import("@resvg/resvg-wasm");
  await resvgModule.initWasm(await readFile(createRequire(import.meta.url).resolve("@resvg/resvg-wasm/index_bg.wasm")));
});

const box = (id: string, fill: string, points: number[]): El => ({ id, type: "draw", kind: "rect", points, stroke: fill, strokeWidth: 0, fill });
const cut: Cut = { id: "cut", type: "frame", x: 10, y: 10, width: 180, height: 180, stroke: "#000000", strokeWidth: 4 };

/** 페이지를 실제 내보내기로 그린 뒤 점 하나의 색을 읽는다. 종이는 초록이라 컷 밖이 바로 보인다. */
function painted(elements: readonly El[]) {
  const { svg } = exportPageToSvg({ width: SIZE, height: SIZE, bg: "#00ff00", elements: elements.filter((element) => element.type !== "adjustment"), groups: [] });
  const renderer = new resvgModule.Resvg(svg, { shapeRendering: 2, font: { loadSystemFonts: false } });
  const rendered = renderer.render();
  const pixels = new Uint8Array(rendered.pixels);
  rendered.free();
  renderer.free();
  return (x: number, y: number) => `#${[...pixels.subarray((y * SIZE + x) * 4, (y * SIZE + x) * 4 + 3)].map((value) => value.toString(16).padStart(2, "0")).join("")}`;
}

function splitCut(elements: readonly El[]): El[] {
  let count = 0;
  const planned = planStudioSplitFrameSelected({
    frame: cut, orientation: "horizontal", panelSplitRatio: 50, panelGutter: 20, elements, groups: [], allocateId: () => `half-${++count}`,
  });
  return planned?.elements ?? [];
}

describe("컷을 나눈 뒤의 화면", () => {
  it("안의 그림이 그대로 보이고, 두 컷 사이에는 페이지가 보인다", () => {
    const pixel = painted(splitCut([cut, box("upper", "#0000ff", [40, 40, 80, 80]), box("lower", "#ff0000", [40, 130, 80, 160])]));
    expect([pixel(60, 60), pixel(60, 145), pixel(150, 60), pixel(100, 100)]).toEqual(["#0000ff", "#ff0000", "#ffffff", "#00ff00"]);
  });
});

describe("컷을 가득 채운 그림이 있을 때", () => {
  it("나누어도 그림이 두 컷 사이의 간격을 덮지 않는다", () => {
    const pixel = painted(splitCut([cut, box("cover", "#0000ff", [0, 0, 200, 200])]));
    expect([pixel(100, 100), pixel(3, 100)]).toEqual(["#00ff00", "#00ff00"]);
    expect([pixel(100, 50), pixel(100, 150)]).toContain("#0000ff");
  });
});
