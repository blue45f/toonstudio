import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";

import { beforeAll, describe, expect, it } from "vitest";

import { exportPageToSvg, type SvgExportEl } from "./studio-svg-export";
import { projectStudioPendingStrokes } from "../workspace/pending-stroke-durability";
import { studioErasedLayerPatch } from "../layer/studio-layer-erase-scope";

import type { LayerGroup } from "../layer/layers";

let resvgModule: typeof import("@resvg/resvg-wasm");

beforeAll(async () => {
  resvgModule = await import("@resvg/resvg-wasm");
  await resvgModule.initWasm(await readFile(createRequire(import.meta.url).resolve("@resvg/resvg-wasm/index_bg.wasm")));
});

const rect = (id: string, fill: string, groupId?: string, extra: Partial<Extract<SvgExportEl, { type: "draw" }>> = {}): SvgExportEl => ({
  id, type: "draw", kind: "rect", points: [0, 0, 32, 32], stroke: fill, strokeWidth: 0, fill, groupId, ...extra,
});
const eraser = (id: string, groupId?: string, y = 16): SvgExportEl => ({
  id, type: "draw", kind: "freehand", mode: "eraser", points: [0, y, 32, y], stroke: "#000000", strokeWidth: 12, groupId,
});

function exported(elements: SvgExportEl[], groups: LayerGroup[]) {
  const { svg, skipped } = exportPageToSvg({ width: 32, height: 32, bg: "#ffffff", elements, groups });
  const renderer = new resvgModule.Resvg(svg, { shapeRendering: 2, font: { loadSystemFonts: false } });
  const rendered = renderer.render();
  const pixels = new Uint8Array(rendered.pixels);
  rendered.free();
  renderer.free();
  return { svg, skipped, pixel: (x: number, y: number) => [...pixels.subarray((y * 32 + x) * 4, (y * 32 + x) * 4 + 3)] };
}

describe("SVG에 옮기는 합성 폴더", () => {
  it("폴더 안을 한 장으로 합친 뒤에 합성 모드와 불투명도를 한 번만 적용한다", () => {
    const elements = [rect("paper", "#ff8000"), rect("gray", "#808080", "g"), rect("white", "#ffffff", "g")];
    const folder = (extra: object) => [{ id: "g", name: "폴더", compositePath: [{ id: "f", ...extra }] }];
    // 흰색이 회색을 덮은 한 장을 곱하므로 바탕이 그대로다. 요소마다 곱하면 회색이 남아 어두워진다.
    expect(exported(elements, folder({ blendMode: "multiply" })).pixel(8, 8)).toEqual([255, 128, 0]);
    // 흰 한 장을 반만 얹는다. 요소마다 반씩 얹으면 회색이 비친다.
    const [red = 0, green = 0, blue = 0] = exported(elements, folder({ opacity: 0.5 })).pixel(8, 8);
    expect(red).toBe(255);
    expect(Math.abs(green - 192)).toBeLessThanOrEqual(1);
    expect(Math.abs(blue - 128)).toBeLessThanOrEqual(1);
  });

  it("폴더 안 요소의 합성 모드는 폴더 밖에 닿지 않는다", () => {
    const { pixel } = exported(
      [rect("paper", "#ff0000"), rect("blue", "#0000ff", "g", { blendMode: "multiply" })],
      [{ id: "g", name: "폴더", compositePath: [{ id: "f" }] }],
    );
    expect(pixel(8, 8)).toEqual([0, 0, 255]);
  });

  it("지우개가 여럿이면 저마다 먼저 그린 것만 지운다", () => {
    const { pixel } = exported([
      rect("red", "#ff0000"), eraser("first", undefined, 6), rect("blue", "#0000ff", undefined, { points: [16, 0, 32, 32] }), eraser("second", undefined, 26),
    ], []);
    expect(pixel(8, 6)).toEqual([255, 255, 255]);
    expect(pixel(8, 16)).toEqual([255, 0, 0]);
    // 파랑은 첫 지우개보다 나중에 그렸으므로 둘째 지우개만 지운다.
    expect(pixel(24, 6)).toEqual([0, 0, 255]);
    expect(pixel(24, 26)).toEqual([255, 255, 255]);
  });

  it("첫 지우개 획의 비상 저장 투영도 아래 채색 픽셀을 정상 확정과 똑같이 보존한다", () => {
    const groups: LayerGroup[] = [{ id: "color", name: "채색" }, { id: "line", name: "선화" }];
    const elements = [rect("blue", "#0000ff", "color"), rect("black", "#000000", "line")];
    const pending = eraser("first-erase", "line");
    const normalGroups = studioErasedLayerPatch(groups, elements, [pending])?.groups;
    expect(normalGroups).toBeDefined();
    const normal = exported([...elements, pending], normalGroups!);
    expect(normal.pixel(16, 16)).toEqual([0, 0, 255]);
    const projected = projectStudioPendingStrokes([{ id: "p", elements, groups }], { pageId: "p", strokes: [pending] });
    const recovered = projected.pagesList[0]!;
    expect(exported(recovered.elements, recovered.groups).pixel(16, 16)).toEqual(normal.pixel(16, 16));
    expect(recovered.groups).toEqual(normalGroups);
  });

  it("보이는 것이 없는 폴더는 적지 않는다", () => {
    const { svg, skipped } = exported(
      [rect("paper", "#ff0000"), rect("blue", "#0000ff", "g", { hidden: true })], [{ id: "g", name: "폴더", compositePath: [{ id: "f", clipBelow: true }] }],
    );
    expect(svg).not.toContain("isolation");
    expect(skipped).toEqual([]);
  });

  it("폴더 안의 지우개는 그 폴더에 먼저 그린 것만 지운다", () => {
    const { pixel, skipped } = exported(
      [rect("paper", "#ff0000"), rect("blue", "#0000ff", "g"), eraser("erase", "g"), rect("dot", "#00ff00", "g", { points: [0, 0, 8, 32] })],
      [{ id: "g", name: "폴더", compositePath: [{ id: "f" }] }],
    );
    expect(pixel(20, 4)).toEqual([0, 0, 255]);
    expect(pixel(20, 16)).toEqual([255, 0, 0]);
    expect(pixel(4, 16)).toEqual([0, 255, 0]);
    expect(skipped).toEqual([]);
  });

  it("바깥 지우개는 합성 폴더까지 함께 지운다", () => {
    const { pixel } = exported(
      [rect("paper", "#ff0000"), rect("blue", "#0000ff", "g"), eraser("erase")],
      [{ id: "g", name: "폴더", compositePath: [{ id: "f" }] }],
    );
    expect(pixel(20, 4)).toEqual([0, 0, 255]);
    expect(pixel(20, 16)).toEqual([255, 255, 255]);
  });

  it("클리핑한 합성 폴더는 자르지 못했다고 맨 아래 요소로 알린다", () => {
    const groups = [{ id: "g", name: "폴더", compositePath: [{ id: "f", clipBelow: true }] }];
    const { skipped } = exported([rect("paper", "#ff0000"), rect("hidden", "#0000ff", "g", { hidden: true }), rect("blue", "#0000ff", "g")], groups);
    expect(skipped).toMatchObject([{ id: "blue", mode: "approximated" }]);
    expect(exported([rect("paper", "#ff0000"), rect("hidden", "#0000ff", "g", { hidden: true })], groups).skipped).toEqual([]);
  });
});
