import { describe, expect, it } from "vitest";
import type { ClipGradientStop, ClipLayer, ClipLayerGradient } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-document-types";
import type { DrawEl, ImageEl } from "../studio-element-model";
import { convertClipDocumentToStudioElements, type StudioClipConvertResult } from "./clip-convert";
import { clipCompositePathOf, clipDocument, clipIds, clipLayer, clipWithinDeepFolders } from "./clip-convert-test-kit";
import { clipFillArt, clipFillPainter, clipFillPlane, type ClipFillSite } from "./clip-fill-layer-convert";
import { clipPlaneGrid } from "./clip-plane";
import type { StudioGradientSpec } from "./gradient-engine";
import { canvasGradientParams } from "./gradient-editing";

type Shape = NonNullable<ClipLayerGradient["shape"]>;
type Rgba = readonly [number, number, number, number?];

const NOTE_FITTED = "채움 그라데이션은 Studio의 그라데이션으로 바꿨어요. 색이 바뀌는 곡선은 색 단계로 나눠 맞췄어요.";
const NOTE_PICTURE = "채움 그라데이션은 Studio의 그라데이션으로 같은 색을 낼 수 없어 이미지로 가져왔어요. 색과 방향은 Studio에서 바꿀 수 없어요.";
const NOTE_PATCH = "마스크나 클리핑으로 가린 단색 채움은 보이는 모양의 이미지로 가져왔어요. 도형처럼 채움 색을 고를 수는 없어요.";

/** 400×300 캔버스를 200×150 페이지에 놓는다. 칸은 1px이다. */
const CANVAS = { width: 400, height: 300 };
const SCALE = 0.5;
const GRID = clipPlaneGrid(CANVAS, SCALE);

const stop = (position: number, [r, g, b, a = 255]: Rgba): ClipGradientStop => ({ color: { r, g, b, a }, flags: 0, position, positionRaw: position * 32_768, curve: [] });
const TWO = [stop(0, [0, 0, 0]), stop(1, [255, 255, 255])];
const FADE = [stop(0, [10, 20, 30]), stop(1, [10, 20, 30, 0])];
const gradient = (stops: readonly ClipGradientStop[], partial: Partial<Shape> = {}, rest: Partial<ClipLayerGradient> = {}): ClipLayerGradient => ({
  version: 2, stops, blendMethod: 0, luminanceCorrection: 3, solidFill: null, dither: true,
  shape: { kind: "linear", code: 0, repeat: "clamp", repeatCode: 0, antiAlias: true, ellipseWidth: 100, ellipseHeight: 100, rotation: 0, start: { x: 0, y: 0 }, end: { x: 400, y: 0 }, ...partial },
  ...rest,
});
const solid = (r: number, g: number, b: number): ClipLayerGradient => ({ ...gradient([]), shape: null, solidFill: { r, g, b } });
const fillLayer = (index: number, own: ClipLayerGradient | null, partial: Partial<ClipLayer> = {}): ClipLayer => clipLayer({ index, kind: "fill", gradient: own, ...partial });
const painterOf = (own: ClipLayerGradient) => clipFillPainter(fillLayer(0, own))!;

interface Picture { readonly rgba: Uint8Array; readonly width: number; readonly height: number }
/** 그림을 이름으로 돌려주고 내용을 모으는 인코더. */
const encoder = () => {
  const pictures = new Map<string, Picture>();
  const encodeRgba = async (rgba: Uint8Array, width: number, height: number): Promise<string> => {
    const name = `그림 ${pictures.size + 1}`;
    pictures.set(name, { rgba: rgba.slice(), width, height });
    return name;
  };
  return { pictures, encodeRgba };
};
const artOf = async (own: ClipLayerGradient, partial: Partial<ClipFillSite> = {}) => {
  const { pictures, encodeRgba } = encoder();
  const { fields, note } = await clipFillArt(painterOf(own), { grid: GRID, plane: null, scale: SCALE, page: { width: 200, height: 150 }, encodeRgba, ...partial });
  const image = fields as ImageEl;
  return { fields, note, src: pictures.get(image.src), mask: pictures.get(image.maskSrc ?? ""), draw: fields as DrawEl };
};
/** 세로로 `from`부터 `to` 앞까지의 칸만 보이는 모양. */
const columns = (from: number, to: number): Uint8Array => Uint8Array.from({ length: GRID.width * GRID.height }, (_value, cell) => (cell % GRID.width >= from && cell % GRID.width < to ? 255 : 0));

/** Studio의 그라데이션이 페이지의 점에서 내는 색. 캔버스 2D가 색 단계를 곧게 잇는 식이다. */
const studioColor = (spec: StudioGradientSpec, x: number, y: number): readonly number[] => {
  const params = canvasGradientParams(spec, { x: 0, y: 0, width: 200, height: 150 });
  if (params.type !== "linear") throw new Error("직선이 아니다");
  const [across, down] = [params.x1 - params.x0, params.y1 - params.y0];
  const share = Math.min(1, Math.max(0, ((x - params.x0) * across + (y - params.y0) * down) / (across * across + down * down)));
  const after = params.stops.findIndex(({ offset }) => offset > share);
  const [from, to] = [params.stops[Math.max(0, (after < 0 ? params.stops.length : after) - 1)]!, params.stops[after < 0 ? params.stops.length - 1 : after]!];
  const part = to.offset > from.offset ? Math.max(0, (share - from.offset) / (to.offset - from.offset)) : 0;
  const channels = ({ color }: { readonly color: string }): readonly number[] => [1, 3, 5].map((at) => Number.parseInt(color.slice(at, at + 2), 16));
  return channels(from).map((value, index) => value + (channels(to)[index]! - value) * part);
};
/** Studio의 그라데이션과 원본이 페이지에서 가장 크게 벌어지는 정도. */
const farthest = (spec: StudioGradientSpec, own: ClipLayerGradient): number => {
  const { colors, indexAt } = painterOf(own);
  let worst = 0;
  for (let y = 0.5; y < 150; y += 7) {
    for (let x = 0.5; x < 200; x += 1) {
      const at = indexAt(x / SCALE, y / SCALE) * 4;
      studioColor(spec, x, y).forEach((value, channel) => { worst = Math.max(worst, Math.abs(value - colors[at + channel]!)); });
    }
  }
  return worst;
};

describe("clipFillArt: 단색", () => {
  it("가리는 것이 없으면 페이지를 덮는 사각형이다", async () => {
    const { fields, note } = await artOf(solid(0, 128, 255));
    expect(fields).toEqual({ type: "draw", kind: "rect", points: [0, 0, 200, 150], fill: "#0080ff", stroke: "transparent", strokeWidth: 1 });
    expect(note).toBeNull();
  });

  it("가려지면 보이는 곳만 오려 낸 이미지가 되고, 모두 가려지면 보이지 않게 남긴다", async () => {
    const shown = await artOf(solid(1, 2, 3), { plane: columns(100, 140) });
    expect(shown.fields).toMatchObject({ type: "image", x: 50, y: 0, width: 20, height: 150, rotation: 0 });
    expect(shown.src).toEqual({ rgba: Uint8Array.of(1, 2, 3, 255), width: 1, height: 1 });
    expect(shown.mask).toMatchObject({ width: 40, height: 300 });
    expect(shown.mask?.rgba.every((value) => value === 255)).toBe(true);
    expect(shown.note).toBe(NOTE_PATCH);
    const hidden = await artOf(solid(1, 2, 3), { plane: columns(0, 0) });
    expect(hidden.fields).toMatchObject({ type: "image", x: 0, y: 0, width: 200, height: 150 });
    expect(hidden.mask).toEqual({ rgba: Uint8Array.of(255, 255, 255, 0), width: 1, height: 1 });
  });
});

describe("clipFillArt: 그라데이션", () => {
  it.each([
    ["가로", {}, 90],
    ["세로로 페이지보다 짧은 것", { start: { x: 50, y: 60 }, end: { x: 50, y: 180 } }, 180],
    ["위로 올라가는 것", { start: { x: 0, y: 250 }, end: { x: 0, y: 20 } }, 0],
    ["비스듬하고 페이지보다 긴 것", { start: { x: -300, y: -300 }, end: { x: 700, y: 450 } }, 126.87],
    ["왼쪽 위로 가는 것", { start: { x: 380, y: 260 }, end: { x: 80, y: 160 } }, 288.435],
    ["페이지 밖에서 끝나는 것", { start: { x: -300, y: 0 }, end: { x: -100, y: 0 } }, 90],
  ])("%s은 Studio의 그라데이션으로 옮겨도 색이 크게 다르지 않다", async (_name, line, angle) => {
    const own = gradient(TWO, line);
    const { draw, note } = await artOf(own);
    expect(draw).toMatchObject({ type: "draw", kind: "rect", points: [0, 0, 200, 150], fill: "#000000", stroke: "transparent" });
    expect(draw.gradient?.type).toBe("linear");
    expect(draw.gradient?.angleDeg).toBeCloseTo(angle, 2);
    expect(draw.gradient!.stops.length).toBeLessThanOrEqual(5);
    expect(farthest(draw.gradient!, own)).toBeLessThan(7);
    expect(note).toBe(NOTE_FITTED);
  });

  it("시작점과 끝점이 같으면 그 자리에서 색이 끊어진다", async () => {
    const { draw } = await artOf(gradient(TWO, { start: { x: 200, y: 100 }, end: { x: 200, y: 100 } }));
    expect(draw.gradient?.angleDeg).toBe(180);
    expect([48, 52].map((y) => Math.round(studioColor(draw.gradient!, 100, y)[0]!))).toEqual([0, 255]);
  });

  it("레이어의 오프셋만큼 옮긴 자리에서 색을 본다", async () => {
    const moved = clipFillPainter(fillLayer(0, gradient(TWO, { end: { x: 100, y: 0 } }), { placement: { ...clipLayer({ index: 0, kind: "fill" }).placement, layerOffsetX: 200, layerOffsetY: 0 } }))!;
    expect(moved.indexAt(200, 0)).toBe(0);
    expect(moved.indexAt(301, 0)).toBe(moved.colors.length / 4 - 1);
  });

  it("지각적 혼색도 색 단계로 맞출 수 있으면 그라데이션으로, 색이 여럿이라 맞출 수 없으면 그림으로 옮긴다", async () => {
    const own = gradient(TWO, {}, { blendMethod: 1 });
    const { draw } = await artOf(own);
    expect(farthest(draw.gradient!, own)).toBeLessThan(7);
    const bands = [0, 0.2, 0.4, 0.6, 0.8, 1].map((position, index) => stop(position, index % 2 === 0 ? [255, 0, 0] : [0, 0, 255]));
    const banded = await artOf(gradient(bands));
    expect(banded.fields.type).toBe("image");
    expect(banded.note).toBe(NOTE_PICTURE);
  });

  it("투명도가 있으면 페이지를 덮는 그림이 된다. 화소마다 그 자리의 색이다", async () => {
    const own = gradient(FADE);
    const { fields, src, note } = await artOf(own);
    expect(fields).toMatchObject({ type: "image", x: 0, y: 0, width: 200, height: 150, rotation: 0 });
    expect((fields as ImageEl).maskSrc).toBeUndefined();
    expect(note).toBe(NOTE_PICTURE);
    const { rgba, width, height } = src!;
    expect([width, height]).toEqual([256, 192]);
    const { colors, indexAt } = painterOf(own);
    for (const [column, row] of [[0, 0], [100, 50], [255, 191]] as const) {
      const at = (row * width + column) * 4;
      const wanted = indexAt(((column + 0.5) * 400) / width, ((row + 0.5) * 300) / height) * 4;
      expect([...rgba.subarray(at, at + 4)]).toEqual([...colors.subarray(wanted, wanted + 4)]);
    }
  });

  it("색이 빠르게 바뀌면 그림을 촘촘하게 칠하되 칸보다 잘게 나누지는 않는다", async () => {
    // 36px를 곡선의 기울기(1.5625)로 나눈 길이에 16개가 들게 칠하면 한 칸이 1.44px이다.
    const short = await artOf(gradient(FADE, { end: { x: 36, y: 0 } }));
    expect(short.src).toMatchObject({ width: 278, height: 209 });
    const cut = await artOf(gradient(FADE, { repeat: "none", repeatCode: 3, start: { x: 100, y: 0 }, end: { x: 300, y: 0 } }));
    expect(cut.src).toMatchObject({ width: 400, height: 300 });
    const alphas = [98, 101, 200, 299, 302].map((column) => cut.src!.rgba[column * 4 + 3]);
    expect([alphas[0], alphas[4]]).toEqual([0, 0]);
    expect(alphas[1]).toBeGreaterThan(250);
    expect(alphas[2]).toBeCloseTo(128, -1);
  });

  it("원 모양은 그림으로 옮기고, 가려졌으면 보이는 곳만 칠해 마스크를 단다", async () => {
    const own = gradient(TWO, { kind: "circle", code: 1, start: { x: 200, y: 150 }, ellipseWidth: 200 });
    const { fields, src, mask } = await artOf(own, { plane: columns(200, 300) });
    expect(fields).toMatchObject({ type: "image", x: 100, y: 0, width: 50, height: 150 });
    expect(mask).toMatchObject({ width: 100, height: 300 });
    const { rgba, width, height } = src!;
    // 가운데 줄은 원의 중심에서 오른쪽으로 100px까지 밝아진다.
    const row = Math.floor(height / 2) * width;
    const line = [0, 0.5, 0.99].map((share) => rgba[(row + Math.floor(width * share)) * 4]!);
    expect(line[0]).toBeLessThan(10);
    expect(line[1]).toBeCloseTo(128, -1);
    expect(line[2]).toBeGreaterThan(245);
  });
});

describe("clipFillPlane", () => {
  it("불투명한 채움은 전체를 덮고, 투명한 그라데이션은 자리마다 불투명도만큼 덮는다", () => {
    expect(clipFillPlane(painterOf(solid(1, 2, 3)), GRID)).toBeNull();
    expect(clipFillPlane(painterOf(gradient(TWO)), GRID)).toBeNull();
    const plane = clipFillPlane(painterOf(gradient(FADE)), GRID)!;
    expect([0, 200, 399].map((column) => plane[column])).toEqual([255, 127, 0]);
    const cut = clipFillPlane(painterOf(gradient(TWO, { repeat: "none", repeatCode: 3, end: { x: 200, y: 0 } })), GRID)!;
    expect([0, 199, 202].map((column) => cut[column])).toEqual([255, 255, 0]);
  });
});

describe("채움 레이어의 변환", () => {
  const convert = async (layers: readonly ClipLayer[]): Promise<StudioClipConvertResult & { readonly pictures: ReadonlyMap<string, Picture> }> => {
    const { pictures, encodeRgba } = encoder();
    // 시험 문서의 캔버스는 1000×800이다.
    const result = await convertClipDocumentToStudioElements(clipDocument(layers), { canvasWidth: 1000, createId: clipIds(), mediaByLayerIndex: new Map(), encodeRgba });
    return { ...result, pictures };
  };
  const maskOf = (from: number, to: number): NonNullable<ClipLayer["mask"]> =>
    ({ extent: { x: from, y: 0, width: to - from, height: 800 }, defaultValue: 0, values: new Uint8Array((to - from) * 800).fill(255), storedBlocks: 1, enabled: true });

  it("설정을 읽지 못했으면 만들지 않고 알린다", async () => {
    const { elements, skipped, summary } = await convert([fillLayer(0, null)]);
    expect(elements).toEqual([]);
    expect(skipped).toEqual([expect.objectContaining({ kind: "채움", reason: "채움 설정을 읽지 못해 가져오지 않았어요." })]);
    expect(summary.fill).toBe(0);
  });

  it("레이어의 마스크와 폴더의 마스크로 가린다", async () => {
    const { elements, summary, pictures } = await convert([
      clipLayer({ index: 0, kind: "folder", mask: maskOf(0, 600) }),
      fillLayer(1, solid(9, 8, 7), { parentIndex: 0, mask: maskOf(400, 1000) }),
    ]);
    expect(elements).toEqual([expect.objectContaining({ type: "image", x: 400, width: 200, height: 800 })]);
    expect(pictures.get((elements[0] as ImageEl).src)?.rgba).toEqual(Uint8Array.of(9, 8, 7, 255));
    expect(summary.fill).toBe(1);
  });

  it("레이어 컬러를 그라데이션의 색에 입힌다", async () => {
    const tint: Partial<ClipLayer> = { drawColorEnabled: true, drawColor: { r: 0, g: 0, b: 200 }, drawSubColor: { r: 255, g: 255, b: 255 } };
    const [element] = (await convert([fillLayer(0, gradient(TWO), tint)])).elements as readonly DrawEl[];
    expect(element?.fill).toBe("#0000c8");
    expect(element?.gradient?.stops[0]?.color).toBe("#0000c8");
    expect(element?.gradient?.stops.at(-1)?.color).toBe("#ffffff");
  });

  it("발광 닷지면 불투명도를 색에 곱하고, 다른 합성 모드는 색을 그대로 둔다", async () => {
    const [divided] = (await convert([fillLayer(0, solid(255, 55, 0), { compositeMode: "divide", opacity: 0.5, opacityRaw: 128 }), clipLayer({ index: 1, kind: "paper" })])).elements as readonly DrawEl[];
    expect(divided).toMatchObject({ fill: "#ff3700", blendMode: "divide", opacity: 0.5 });
    const [glow] = (await convert([fillLayer(0, solid(200, 100, 0), { compositeMode: "glow-dodge", opacity: 0.5, opacityRaw: 128 }), clipLayer({ index: 1, kind: "paper" })])).elements as readonly DrawEl[];
    expect(glow).toMatchObject({ fill: "#643200", blendMode: "color-dodge" });
    expect(glow?.opacity).toBeUndefined();
  });

  it("요소 하나로 나오므로 Studio의 클리핑으로 자르거나 잘린다", async () => {
    const pixels = new Uint8Array(4 * 4 * 4).fill(255);
    const raster = (index: number, partial: Partial<ClipLayer> = {}): ClipLayer => clipLayer({ index, kind: "raster", extent: { x: 0, y: 0, width: 4, height: 4 }, pixels, storedBlocks: 1, ...partial });
    const over = await convert([raster(0, { clipToBelow: true, clipBase: 1 }), fillLayer(1, solid(1, 2, 3))]);
    expect(over.elements.map(({ type, clipBelow }) => [type, clipBelow])).toEqual([["draw", undefined], ["image", true]]);
    const under = await convert([fillLayer(0, gradient(FADE), { clipToBelow: true, clipBase: 1 }), raster(1)]);
    expect(under.elements.map(({ type, clipBelow }) => [type, clipBelow])).toEqual([["image", undefined], ["image", true]]);
    expect((under.elements[1] as ImageEl).maskSrc).toBeUndefined();
  });

  it("투명한 그라데이션에 폴더째 클리핑되면 폴더를 한 장으로 합쳐 잇는다. 합칠 수 없으면 그라데이션의 불투명도만큼 연하게 가린다", async () => {
    const pixels = new Uint8Array(1000 * 4).fill(255);
    const layers = [
      clipLayer({ index: 0, kind: "folder", clipToBelow: true, clipBase: 2 }),
      clipLayer({ index: 1, kind: "raster", parentIndex: 0, extent: { x: 0, y: 0, width: 1000, height: 1 }, pixels, storedBlocks: 1 }),
      fillLayer(2, gradient(FADE, { end: { x: 1000, y: 0 } })),
    ];
    const result = await convert(layers);
    expect(result.elements.map((element) => [element.name, clipCompositePathOf(result, element)])).toEqual([["레이어 3", []], ["레이어 2", [{ clipBelow: true }]]]);
    expect((result.elements[1] as ImageEl).maskSrc).toBeUndefined();
    const { elements, pictures } = await convert(clipWithinDeepFolders(layers));
    const mask = pictures.get((elements.at(-1) as ImageEl).maskSrc!)!;
    expect([0, 500, 999].map((column) => mask.rgba[column * 4 + 3])).toEqual([255, 127, 0]);
  });
});
