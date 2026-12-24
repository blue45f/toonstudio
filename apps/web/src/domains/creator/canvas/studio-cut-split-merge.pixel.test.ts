import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";

import { beforeAll, describe, expect, it } from "vitest";

import { planStudioSplitFrameSelected } from "../cuttoon-edit/studio-host-canvas-element-helpers";
import { exportPageToSvg } from "../export/studio-svg-export";
import { loadPolygonClipping } from "../vector/studio-polygon-union";
import { planPanelSplit, type PanelSplitLine } from "./panel-split";
import { replaceStudioSplitPanel, studioSplitPanelHalf } from "./panel-split-links";
import { inStudioReadingOrder } from "./studio-cut-reading-order";
import { planStudioCutMerge } from "./studio-cut-merge";

import type { El } from "../studio-element-model";
import type { StudioPolygonClipping } from "./studio-cut-outline";

type Cut = Extract<El, { type: "frame" }>;

const SIZE = 200;
let resvgModule: typeof import("@resvg/resvg-wasm");
let clipping: StudioPolygonClipping;

beforeAll(async () => {
  clipping = await loadPolygonClipping();
  resvgModule = await import("@resvg/resvg-wasm");
  await resvgModule.initWasm(await readFile(createRequire(import.meta.url).resolve("@resvg/resvg-wasm/index_bg.wasm")));
});

const box = (id: string, fill: string, points: number[]): El => ({ id, type: "draw", kind: "rect", points, stroke: fill, strokeWidth: 0, fill });
const cut: Cut = { id: "cut", type: "frame", x: 10, y: 10, width: 180, height: 180, stroke: "#000000", strokeWidth: 4 };

/** 페이지를 실제 내보내기로 그린 픽셀. 종이는 초록이라 컷 밖이 바로 보인다. */
function pixelsOf(elements: readonly El[]): Uint8Array {
  const { svg } = exportPageToSvg({ width: SIZE, height: SIZE, bg: "#00ff00", elements: elements.filter((element) => element.type !== "adjustment"), groups: [] });
  const renderer = new resvgModule.Resvg(svg, { shapeRendering: 2, font: { loadSystemFonts: false } });
  const rendered = renderer.render();
  const pixels = new Uint8Array(rendered.pixels);
  rendered.free();
  renderer.free();
  return pixels;
}

/** 점 하나의 색을 읽는다. */
function painted(elements: readonly El[]) {
  const pixels = pixelsOf(elements);
  return (x: number, y: number) => `#${[...pixels.subarray((y * SIZE + x) * 4, (y * SIZE + x) * 4 + 3)].map((value) => value.toString(16).padStart(2, "0")).join("")}`;
}

function splitCut(elements: readonly El[]): El[] {
  let count = 0;
  const planned = planStudioSplitFrameSelected({
    frame: cut, orientation: "horizontal", panelSplitRatio: 50, panelGutter: 20, elements, groups: [], allocateId: () => `half-${++count}`,
  });
  return planned?.elements ?? [];
}

function splitAcross(elements: readonly El[], line: PanelSplitLine): El[] {
  const plan = planPanelSplit({ frame: cut, line, gutterPx: 20 });
  if (!plan) throw new Error("나누지 못한 줄");
  let count = 0;
  const [first, second] = inStudioReadingOrder([plan.shapeA, plan.shapeB]);
  return replaceStudioSplitPanel({
    page: { elements: [...elements] }, makeId: () => `copy-${++count}`, first: studioSplitPanelHalf(cut, first, "cut"), second: studioSplitPanelHalf(cut, second, "half-1"),
  }).elements;
}

function mergeCuts(elements: readonly El[]): El[] {
  const result = planStudioCutMerge({ id: "A", elements: [...elements], bg: "#00ff00", bgGrad: null, canvasH: SIZE }, { selectedIds: elements.filter(({ type }) => type === "frame").map(({ id }) => id), teamThreads: [], clipping });
  if (!result.ok) throw new Error(result.reason);
  return result.merge.move.elements;
}

describe("컷을 나눈 뒤의 화면", () => {
  it("안의 그림이 그대로 보이고, 두 컷 사이에는 페이지가 보인다", () => {
    const pixel = painted(splitCut([cut, box("upper", "#0000ff", [40, 40, 80, 80]), box("lower", "#ff0000", [40, 130, 80, 160])]));
    expect([pixel(60, 60), pixel(60, 145), pixel(150, 60), pixel(100, 100)]).toEqual(["#0000ff", "#ff0000", "#ffffff", "#00ff00"]);
  });
});

describe("컷을 가득 채운 그림이 있을 때", () => {
  /** 위쪽은 파랗고 아래쪽은 빨간 그림. 컷보다 커서 사방으로 넘친다. */
  const TWO_TONE = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAEElEQVR4nGNgYPgPQmCCAQAb8gP90GEIIgAAAABJRU5ErkJggg==";

  it("나누어도 두 컷이 저마다 제 부분을 보이고, 간격과 컷 밖에는 페이지가 보인다", () => {
    const cover: El = { id: "cover", type: "image", src: TWO_TONE, x: -20, y: -20, width: 240, height: 240, rotation: 0 };
    const before = painted([cut, cover]), after = painted(splitCut([cut, cover]));
    const spots = [[100, 40], [100, 160], [100, 100], [3, 40], [197, 160]] as const;
    const [top, bottom] = [before(100, 40), before(100, 160)];
    expect(top).not.toBe(bottom);
    expect(spots.map(([x, y]) => after(x, y))).toEqual([top, bottom, "#00ff00", "#00ff00", "#00ff00"]);
  });
});

describe("나눈 컷을 다시 합친 화면", () => {
  // 두 컷에 걸친 그림, 한쪽에만 있는 그림, 컷 밖까지 나간 그림.
  const contents = [box("across", "#0000ff", [30, 60, 90, 150]), box("low", "#ff0000", [120, 140, 170, 175]), box("out", "#ff00ff", [150, 20, 230, 60])];

  it.each([
    { name: "가로로 나눈", split: (elements: El[]) => splitCut(elements) },
    { name: "비스듬히 나눈", split: (elements: El[]) => splitAcross(elements, { a: { x: 0, y: 70 }, b: { x: 200, y: 130 } }) },
    { name: "세로로 비스듬히 나눈", split: (elements: El[]) => splitAcross(elements, { a: { x: 80, y: 0 }, b: { x: 120, y: 200 } }) },
  ])("$name 컷을 합치면 나누기 전과 픽셀까지 같다", ({ split }) => {
    const whole: El[] = [box("under", "#00ffff", [0, 90, 200, 110]), cut, ...contents];
    const divided = split(whole);
    expect(Buffer.compare(pixelsOf(divided), pixelsOf(whole))).not.toBe(0);
    expect(Buffer.compare(pixelsOf(mergeCuts(divided)), pixelsOf(whole))).toBe(0);
  });

  it("간격은 컷의 바탕으로 메워지고, 컷 밖까지 걸친 소리 글자는 잘리지 않는다", () => {
    const halves: El[] = [{ ...cut, id: "half-1", height: 80 }, { ...cut, id: "half-2", y: 110, height: 80 }];
    const sound = box("sound", "#ff8800", [0, 94, 60, 106]);
    const before = painted([...halves, sound]), after = painted(mergeCuts([...halves, sound]));
    expect([before(150, 100), after(150, 100)]).toEqual(["#00ff00", "#ffffff"]);
    expect([before(3, 100), after(3, 100), after(40, 100)]).toEqual(["#ff8800", "#ff8800", "#ff8800"]);
  });
});
