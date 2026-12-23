/** 레이어 효과 '테두리'가 레이어의 종류마다 어떤 요소가 되는지 변환기 전체로 확인한다. */
import { describe, expect, it } from "vitest";
import type { ClipLayer, ClipTextGroup, ClipVectorObject } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-document-types";
import { studioElementToCrdtSceneElement } from "../live/studio-crdt-page-bridge";
import type { El, ImageEl, TextEl } from "../studio-element-model";
import { convertClipDocumentToStudioElements, type StudioClipConvertResult } from "./clip-convert";
import {
  clipBalloon,
  clipBox,
  clipBrushStyle,
  clipCompositePathOf,
  clipDocument,
  clipEdgeEffects,
  clipFillStyle,
  clipIds,
  clipLayer,
  clipStroke,
  clipTextGroup,
  clipVectorList,
  clipWithinDeepFolders,
} from "./clip-convert-test-kit";
import { CLIP_EDGE_NOTE } from "./clip-edge-convert";

const STYLES = { brushStyles: new Map([[1, clipBrushStyle()]]), fillStyles: new Map([[1, clipFillStyle()]]) };
const RED = { r: 255, g: 0, b: 0 };
const EDGE = clipEdgeEffects({ width: 4, color: RED });

interface Encoded {
  readonly width: number;
  readonly height: number;
  readonly rgba: Uint8Array;
}
interface Converted extends StudioClipConvertResult {
  /** `src`나 `maskSrc`가 가리키는 그림. */
  readonly pictureOf: (src: string | undefined) => Encoded;
  readonly reasons: readonly string[];
}

/** 캔버스(1,000px)와 같은 너비의 페이지로 옮긴다. 만든 그림은 `#순번`으로 가리킨다. */
async function convert(layers: readonly ClipLayer[], canvasWidth = 1000): Promise<Converted> {
  const pictures: Encoded[] = [];
  const result = await convertClipDocumentToStudioElements(clipDocument(layers, STYLES), {
    canvasWidth,
    createId: clipIds(),
    mediaByLayerIndex: new Map(),
    encodeRgba: async (rgba, width, height) => `#${pictures.push({ rgba: rgba.slice(), width, height }) - 1}`,
  });
  return { ...result, pictureOf: (src) => pictures[Number(src?.slice(1))]!, reasons: result.skipped.map(({ reason }) => reason) };
}

/** 가로 20, 세로 10인 파란 래스터. 왼쪽 위는 (100, 50)이다. */
const raster = (index: number, partial: Partial<ClipLayer> = {}): ClipLayer =>
  clipLayer({
    index,
    kind: "raster",
    extent: { x: 100, y: 50, width: 20, height: 10 },
    pixels: Uint8Array.from({ length: 800 }, (_value, at) => (at % 4 >= 2 ? 255 : 0)),
    storedBlocks: 1,
    ...partial,
  });
const vector = (index: number, strokes: readonly ClipVectorObject[], partial: Partial<ClipLayer> = {}): ClipLayer =>
  clipLayer({ index, kind: "vector", vector: { vectorType: 0, source: "index", lists: [clipVectorList("stroke", strokes)], listsTruncated: false }, ...partial });
/** 반지름이 5인 가로 획. */
const line = (y: number): ClipVectorObject => clipStroke([{ x: 200, y }, { x: 300, y }], 5);
/** 가로 20, 세로 10인 네모를 드러내는 마스크. 왼쪽 위는 (x, 50)이다. */
const maskAt = (x: number): NonNullable<ClipLayer["mask"]> => ({ extent: { x, y: 50, width: 20, height: 10 }, defaultValue: 0, values: new Uint8Array(200).fill(255), storedBlocks: 1, enabled: true });
const adjustment = (index: number, partial: Partial<ClipLayer> = {}): ClipLayer =>
  clipLayer({ index, kind: "adjustment", adjustment: { typeCode: 6, kind: "invert", settings: null, parameters: { kind: "invert" } }, ...partial });

const namesOf = ({ elements }: Converted): readonly (string | undefined)[] => elements.map(({ name }: El) => name);
/** 요소마다 이름, 불투명도, 합성 모드. */
const laidOf = ({ elements }: Converted) => elements.map(({ name, opacity, blendMode }) => [name, opacity, blendMode]);
const indexOf = (result: Converted, name: string): number => namesOf(result).indexOf(name);
const imageAt = ({ elements }: Converted, index: number): ImageEl => {
  const element = elements[index];
  if (element?.type !== "image") throw new Error(`이미지가 아니다: ${element?.type}`);
  return element;
};
/** 그림의 한 점(페이지 좌표)의 색과 알파. 마스크가 있으면 알파에 곱한다. */
const pixelAt = (result: Converted, image: ImageEl, x: number, y: number): readonly number[] => {
  const of = (src: string | undefined): readonly number[] => {
    const { rgba, width, height } = result.pictureOf(src);
    const at = Math.floor(((y - image.y) / image.height) * height) * width + Math.floor(((x - image.x) / image.width) * width);
    return [...rgba.subarray(at * 4, at * 4 + 4)];
  };
  const [r = 0, g = 0, b = 0, alpha = 0] = of(image.src);
  return [r, g, b, Math.round((alpha * (image.maskSrc === undefined ? 255 : of(image.maskSrc)[3]!)) / 255)];
};

describe("그림으로 옮기는 레이어의 테두리", () => {
  it("테두리를 합쳐 요소 하나로 두고, 자리와 크기를 테두리만큼 넓힌다", async () => {
    const result = await convert([raster(0, EDGE)]);
    expect(namesOf(result)).toEqual(["레이어 1"]);
    const image = imageAt(result, 0);
    // 반지름은 4.5라서 다섯 칸씩 넓어지고, 마지막 칸은 절반이다.
    expect(image).toMatchObject({ x: 95, y: 45, width: 30, height: 20, opacity: undefined });
    expect(pixelAt(result, image, 110, 55)).toEqual([0, 0, 255, 255]);
    expect(pixelAt(result, image, 97, 55)).toEqual([255, 0, 0, 255]);
    expect(pixelAt(result, image, 95, 55)).toEqual([255, 0, 0, 127]);
    expect(result.reasons).toEqual([CLIP_EDGE_NOTE.joined]);
  });

  it("보통은 불투명도를 그림에 미리 걸어 테두리가 옅은 그림에 비치게 하고, 불투명도를 따르는 테두리는 요소의 불투명도로 남긴다", async () => {
    const faded = await convert([raster(0, { ...EDGE, opacity: 0.5 })]);
    expect(imageAt(faded, 0).opacity).toBeUndefined();
    // 그림 0.5와 그 아래로 비치는 테두리 0.25.
    expect(pixelAt(faded, imageAt(faded, 0), 110, 55)).toEqual([85, 0, 170, 191]);
    const once = await convert([raster(0, { ...clipEdgeEffects({ width: 4, color: RED, followsOpacity: true }), opacity: 0.5 })]);
    expect(imageAt(once, 0)).toMatchObject({ opacity: 0.5, x: 96, width: 28 });
    expect(pixelAt(once, imageAt(once, 0), 110, 55)).toEqual([0, 0, 255, 255]);
  });

  it("클리핑의 기준이면 테두리까지 합친 그림이 기준이 되고, 불투명도는 요소에 남는다", async () => {
    const result = await convert([raster(0, { clipToBelow: true, clipBase: 1 }), raster(1, { ...EDGE, opacity: 0.5 })]);
    expect(result.elements.map(({ name, clipBelow, opacity }) => [name, clipBelow === true, opacity])).toEqual([["레이어 2", false, 0.5], ["레이어 1", true, undefined]]);
    expect(pixelAt(result, imageAt(result, 0), 97, 55)).toEqual([255, 0, 0, 255]);
  });

  it("레이어의 마스크는 넓어진 칸에 맞춰 테두리까지 가리고, 마스크를 먼저 거는 레이어는 그림에 걸어 마스크를 남기지 않는다", async () => {
    const after = await convert([raster(0, { ...EDGE, mask: maskAt(110) })]);
    const masked = imageAt(after, 0);
    expect(masked).toMatchObject({ x: 95, width: 30 });
    expect([105, 112, 122].map((x) => pixelAt(after, masked, x, 55)[3])).toEqual([0, 255, 255]);
    expect(pixelAt(after, masked, 112, 48)[3]).toBe(0);

    const before = await convert([raster(0, { ...EDGE, mask: maskAt(110), masksBeforeEffects: true })]);
    const cut = imageAt(before, 0);
    expect(cut).toMatchObject({ x: 105, width: 20, maskSrc: undefined });
    expect(pixelAt(before, cut, 112, 55)).toEqual([0, 0, 255, 255]);
    expect(pixelAt(before, cut, 107, 55)).toEqual([255, 0, 0, 255]);
    expect(pixelAt(before, cut, 112, 48)).toEqual([255, 0, 0, 255]);
  });

  it("먼저 건 마스크가 그림을 모두 가리면 아무것도 보이지 않는다", async () => {
    const result = await convert([raster(0, { ...EDGE, mask: maskAt(400), masksBeforeEffects: true })]);
    const image = imageAt(result, 0);
    expect(image).toMatchObject({ x: 100, width: 20, maskSrc: undefined });
    expect(result.pictureOf(image.src).rgba.every((value, at) => at % 4 !== 3 || value === 0)).toBe(true);
    expect(result.reasons).toEqual([]);
  });

  it("바깥 폴더가 가리면 그 모양을 테두리까지 넓어진 칸의 마스크로 적는다. 먼저 건 마스크는 다시 걸지 않는다", async () => {
    const folder = clipLayer({ index: 1, kind: "folder", mask: maskAt(107) });
    const plain = await convert([raster(0, { ...EDGE, parentIndex: 1 }), folder]);
    expect([100, 108, 122].map((x) => pixelAt(plain, imageAt(plain, 0), x, 55)[3])).toEqual([0, 255, 255]);
    // 자른 그림은 110부터이고 테두리는 105부터다. 108은 레이어의 마스크 밖이지만 폴더의 마스크(107~127) 안이라 보인다.
    const first = await convert([raster(0, { ...EDGE, parentIndex: 1, mask: maskAt(110), masksBeforeEffects: true }), folder]);
    expect([106, 108, 112].map((x) => pixelAt(first, imageAt(first, 0), x, 55)[3])).toEqual([0, 255, 255]);
  });

  it("합성 모드가 걸린 레이어는 CSP와 다르게 합치는 때만 색이 다를 수 있다고 알린다", async () => {
    const reasonsOf = async (followsOpacity: boolean, compositeMode: string) => (await convert([raster(0, { ...clipEdgeEffects({ followsOpacity }), compositeMode })])).reasons;
    expect(await reasonsOf(false, "multiply")).toEqual([CLIP_EDGE_NOTE.joined, CLIP_EDGE_NOTE.blended]);
    expect(await reasonsOf(true, "multiply")).toEqual([CLIP_EDGE_NOTE.joined]);
    expect(await reasonsOf(false, "normal")).toEqual([CLIP_EDGE_NOTE.joined]);
  });
});

describe("획과 채움의 테두리", () => {
  it("한 가지 색의 이미지로 획 아래에 놓는다", async () => {
    const result = await convert([vector(0, [line(100)], EDGE)]);
    expect(namesOf(result)).toEqual(["레이어 1 테두리", "레이어 1"]);
    const edge = imageAt(result, 0);
    expect([...result.pictureOf(edge.src).rgba]).toEqual([255, 0, 0, 255]);
    // 획은 95~105를 덮고 테두리는 4.5px 밖까지 간다.
    expect(edge).toMatchObject({ y: 90, height: 20 });
    expect([90, 92, 100, 109].map((y) => pixelAt(result, edge, 250, y)[3])).toEqual([127, 255, 255, 127]);
    expect(result.reasons).toContain(CLIP_EDGE_NOTE.beneath);
    expect(result.summary).toMatchObject({ converted: 2, vector: 1 });
  });

  it("레이어의 불투명도·합성 모드·숨김을 획과 똑같이 적어 획과 하나씩 얹는다", async () => {
    const result = await convert([vector(0, [line(100)], { ...EDGE, opacity: 0.5, compositeMode: "multiply", visible: false, effectiveVisible: false })]);
    expect(result.elements.map(({ opacity, blendMode, hidden }) => [opacity, blendMode, hidden])).toEqual([[0.5, "multiply", true], [0.5, "multiply", true]]);
    expect(result.groups).toEqual([]);
    expect(result.reasons).not.toContain(CLIP_EDGE_NOTE.blended);
  });

  it("획이 여럿이면 획끼리만 한 장으로 합치고, 테두리는 그 아래에 따로 얹는다", async () => {
    const result = await convert([vector(0, [line(100), line(104)], { ...EDGE, opacity: 0.5 })]);
    expect(laidOf(result)).toEqual([["레이어 1 테두리", 0.5, undefined], ["레이어 1", undefined, undefined], ["레이어 1", undefined, undefined]]);
    expect(result.elements.map((element) => clipCompositePathOf(result, element))).toEqual([[], [{ opacity: 0.5 }], [{ opacity: 0.5 }]]);
  });

  it("불투명도를 따르는 테두리는 획과 한 장으로 합쳐 얹는다", async () => {
    const edge = clipEdgeEffects({ width: 4, color: RED, followsOpacity: true });
    const result = await convert([vector(0, [line(100)], { ...edge, opacity: 0.5, compositeMode: "multiply" }), raster(1)]);
    expect(laidOf(result)).toEqual([["레이어 2", undefined, undefined], ["레이어 1 테두리", undefined, undefined], ["레이어 1", undefined, undefined]]);
    expect(result.elements.map((element) => clipCompositePathOf(result, element))).toEqual([[], [{ blendMode: "multiply", opacity: 0.5 }], [{ blendMode: "multiply", opacity: 0.5 }]]);
    expect(result.groups).toHaveLength(1);
    // 획에 덮인 테두리는 합친 그림에서 이미 가려져 비치지 않는다.
    expect([100, 93].map((y) => pixelAt(result, imageAt(result, 1), 250, y)[3])).toEqual([255, 255]);
    expect(result.reasons).not.toContain(CLIP_EDGE_NOTE.blended);
  });

  it("색을 뒤집어 옮기는 합성 모드에서는 테두리의 색도 뒤집는다", async () => {
    const result = await convert([vector(0, [line(100)], { ...EDGE, compositeMode: "subtract" })]);
    expect(result.elements.map(({ blendMode }) => blendMode)).toEqual(["multiply", "multiply"]);
    expect([...result.pictureOf(imageAt(result, 0).src).rgba]).toEqual([0, 255, 255, 255]);
  });

  it("더 합칠 수 없는 깊이에서는, 한 번에 얹은 것처럼 옅은 획 아래의 테두리를 지운다. 합성 모드까지 걸렸으면 알린다", async () => {
    const deep = (partial: Partial<ClipLayer>): Promise<Converted> => convert(clipWithinDeepFolders([vector(0, [line(100)], partial)]));
    const alphaAt = async (followsOpacity: boolean): Promise<readonly (number | undefined)[]> => {
      const result = await deep({ ...clipEdgeEffects({ width: 4, followsOpacity }), opacity: 0.5 });
      const edge = indexOf(result, "레이어 1 테두리");
      expect(laidOf(result).slice(edge)).toEqual([["레이어 1 테두리", 0.5, undefined], ["레이어 1", 0.5, undefined]]);
      return [100, 93].map((y) => pixelAt(result, imageAt(result, edge), 250, y)[3]);
    };
    expect(await alphaAt(false)).toEqual([255, 255]);
    expect(await alphaAt(true)).toEqual([0, 255]);
    const blended = async (followsOpacity: boolean) => (await deep({ ...clipEdgeEffects({ followsOpacity }), compositeMode: "multiply" })).reasons.includes(CLIP_EDGE_NOTE.blended);
    expect([await blended(false), await blended(true)]).toEqual([false, true]);
  });

  it("폴더의 불투명도에서도 테두리가 옅은 폴더에 비치지 않는다", async () => {
    const layers = [clipLayer({ index: 0, kind: "folder", opacity: 0.5 }), vector(1, [line(100)], { ...EDGE, parentIndex: 0 })];
    const result = await convert(layers);
    expect(result.elements.map(({ opacity }) => opacity)).toEqual([undefined, undefined]);
    expect(result.elements.map((element) => clipCompositePathOf(result, element))).toEqual([[{ opacity: 0.5 }], [{ opacity: 0.5 }]]);
    expect([100, 93].map((y) => pixelAt(result, imageAt(result, 0), 250, y)[3])).toEqual([255, 255]);
    // 더 합칠 수 없으면 폴더의 불투명도를 하나씩 건다. 그때는 획이 덮은 곳의 테두리를 지워 둔다.
    const deep = await convert(clipWithinDeepFolders(layers));
    const edge = indexOf(deep, "레이어 2 테두리");
    expect(laidOf(deep).slice(edge)).toEqual([["레이어 2 테두리", 0.5, undefined], ["레이어 2", 0.5, undefined]]);
    expect([100, 93].map((y) => pixelAt(deep, imageAt(deep, edge), 250, y)[3])).toEqual([0, 255]);
  });

  it("다른 레이어를 자르는 획은 테두리까지 한 장으로 합쳐 기준으로 삼는다. 합칠 수 없으면 테두리까지 덮는 모양을 마스크로 적는다", async () => {
    const layers = [raster(0, { extent: { x: 240, y: 86, width: 20, height: 10 }, clipToBelow: true, clipBase: 1 }), vector(1, [line(100)], EDGE)];
    const result = await convert(layers);
    expect(namesOf(result)).toEqual(["레이어 2 테두리", "레이어 2", "레이어 1"]);
    expect(result.elements.map((element) => clipCompositePathOf(result, element))).toEqual([[{}], [{}], []]);
    expect(imageAt(result, 2)).toMatchObject({ clipBelow: true, maskSrc: undefined });
    const deep = await convert(clipWithinDeepFolders(layers));
    const clipped = imageAt(deep, indexOf(deep, "레이어 1"));
    expect(clipped.clipBelow).toBeUndefined();
    // 획은 95부터지만 테두리가 90.5부터 있다.
    expect([87, 90, 93].map((y) => pixelAt(deep, clipped, 250, y)[3])).toEqual([0, 127, 255]);
  });

  it("클리핑된 획의 테두리는 획과 함께 기준에 잘린다", async () => {
    const result = await convert([vector(0, [line(55)], { ...EDGE, clipToBelow: true, clipBase: 1 }), raster(1, { extent: { x: 200, y: 50, width: 20, height: 10 } })]);
    expect(result.elements.map(({ name, clipBelow }) => [name, clipBelow === true])).toEqual([["레이어 2", false], ["레이어 1 테두리", true], ["레이어 1", true]]);
    // 자르는 일은 Studio가 한다. 미리 잘라 두면 기준의 옅은 가장자리가 두 번 걸린다.
    expect(imageAt(result, 1)).toMatchObject({ x: 190, width: 120 });
  });

  it("마스크로 모양을 낸 채움은 마스크 안쪽에만 테두리가 있으므로 두지 않고, 마스크를 먼저 거는 채움은 둘레에 둔다", async () => {
    const gradient = { version: 2, stops: [], blendMethod: 0, luminanceCorrection: null, shape: null, solidFill: { r: 0, g: 255, b: 0 }, dither: false };
    const fill = clipLayer({ index: 0, kind: "fill", gradient, mask: maskAt(100), ...EDGE });
    expect(namesOf(await convert([fill]))).toEqual(["레이어 1"]);
    const result = await convert([{ ...fill, masksBeforeEffects: true }]);
    expect(namesOf(result)).toEqual(["레이어 1 테두리", "레이어 1"]);
    expect(imageAt(result, 0)).toMatchObject({ x: 95, y: 45, width: 30, height: 20 });
  });
});

describe("글자의 테두리", () => {
  const text = (groups: readonly ClipTextGroup[], objects: readonly ClipVectorObject[] = [], partial: Partial<ClipLayer> = {}): ClipLayer =>
    clipLayer({
      index: 0,
      kind: "text",
      text: { groups },
      vector: objects.length === 0 ? null : { vectorType: 1, source: "index", lists: [clipVectorList("balloon", objects)], listsTruncated: false },
      ...EDGE,
      ...partial,
    });
  const strokeOf = (element: El | undefined) => {
    const { stroke, strokeWidth } = element as TextEl;
    return { stroke, strokeWidth };
  };

  it("말풍선에 들지 않은 글자는 글자의 테두리로 옮긴다. 선의 절반은 글자에 가리므로 두 배로 긋는다", async () => {
    const result = await convert([text([clipTextGroup("쾅")])], 500);
    expect(result.elements).toHaveLength(1);
    expect(strokeOf(result.elements[0])).toEqual({ stroke: "#ff0000", strokeWidth: 4.5 });
    // 글자의 외곽선 순서(`paintOrder`)를 적으면 실시간 공동 편집이 요소를 거부한다.
    expect(() => studioElementToCrdtSceneElement("p", result.elements[0]!)).not.toThrow();
    expect(result.reasons).toEqual([CLIP_EDGE_NOTE.lettering]);
  });

  it("말풍선에는 테두리를 따로 놓고, 말풍선에 든 글자에는 두르지 않는다", async () => {
    const result = await convert([text([clipTextGroup("안녕", { balloonIndex: 1 })], [clipBalloon(clipBox(300, 200, 500, 300), 0)])]);
    expect(namesOf(result)).toEqual(["레이어 1 테두리", "레이어 1"]);
    expect(result.elements[1]).toMatchObject({ type: "bubble", text: "안녕" });
    // 말풍선은 300~500을 덮고 테두리는 4.5px 밖까지 간다.
    expect(imageAt(result, 0)).toMatchObject({ x: 295, y: 195, width: 210, height: 110 });
    expect(result.reasons).toContain(CLIP_EDGE_NOTE.beneath);
    expect(result.reasons).not.toContain(CLIP_EDGE_NOTE.lettering);
  });
});

describe("폴더의 테두리", () => {
  const folder = (index: number, partial: Partial<ClipLayer> = {}): ClipLayer => clipLayer({ index, kind: "folder", ...EDGE, ...partial });

  it("안의 것을 모두 합친 모양에 두르고, 폴더의 내용 바로 아래에 놓는다", async () => {
    const result = await convert([folder(0), raster(1, { parentIndex: 0 }), raster(2, { parentIndex: 0, extent: { x: 115, y: 50, width: 20, height: 10 } }), raster(3)]);
    expect(namesOf(result)).toEqual(["레이어 4", "레이어 1 테두리", "레이어 3", "레이어 2"]);
    const edge = imageAt(result, 1);
    expect(edge).toMatchObject({ x: 95, y: 45, width: 45, height: 20 });
    expect(edge.groupId).toBe(result.elements[2]!.groupId);
    expect(result.groups).toHaveLength(1);
    expect(result.skipped.map(({ layerName, reason }) => [layerName, reason])).toEqual([["레이어 1", CLIP_EDGE_NOTE.beneath]]);
  });

  it("폴더 안의 폴더도 저마다 두르고, 바깥 폴더의 테두리가 더 아래에 온다", async () => {
    const result = await convert([folder(0), folder(1, { parentIndex: 0, ...clipEdgeEffects({ width: 1 }) }), raster(2, { parentIndex: 1 })]);
    expect(namesOf(result)).toEqual(["레이어 1 테두리", "레이어 2 테두리", "레이어 3"]);
    // 안쪽 테두리(반지름 1.5)까지 합친 모양에 바깥 테두리(반지름 4.5)를 두른다.
    expect(imageAt(result, 1)).toMatchObject({ x: 98, width: 24 });
    expect(imageAt(result, 0)).toMatchObject({ x: 93, width: 34 });
  });

  it("폴더의 숨김은 그룹에만 적고, 폴더의 불투명도와 합성 모드는 테두리에도 적는다", async () => {
    const result = await convert([folder(0, { opacity: 0.5, compositeMode: "multiply", visible: false, effectiveVisible: false }), raster(1, { parentIndex: 0, effectiveVisible: false }), raster(2)]);
    const edge = result.elements.find(({ name }) => name === "레이어 1 테두리")!;
    expect(edge).toMatchObject({ opacity: 0.5, blendMode: "multiply" });
    expect(edge.hidden).toBeUndefined();
    expect(result.groups.find(({ id }) => id === edge.groupId)).toMatchObject({ hidden: true });
  });

  it("획과 말풍선이 든 폴더도 그 모양에 두른다", async () => {
    const strokes = await convert([folder(0), vector(1, [line(100)], { parentIndex: 0 })]);
    expect(namesOf(strokes)).toEqual(["레이어 1 테두리", "레이어 2"]);
    expect(imageAt(strokes, 0)).toMatchObject({ x: 190, y: 90, width: 120, height: 20 });
    const balloon = clipLayer({
      index: 1,
      kind: "text",
      parentIndex: 0,
      text: { groups: [clipTextGroup("안녕", { balloonIndex: 1 })] },
      vector: { vectorType: 1, source: "index", lists: [clipVectorList("balloon", [clipBalloon(clipBox(300, 200, 500, 300), 0)])], listsTruncated: false },
    });
    const speech = await convert([folder(0), balloon]);
    expect(namesOf(speech)).toEqual(["레이어 1 테두리", "레이어 2"]);
    expect(imageAt(speech, 0)).toMatchObject({ x: 295, y: 195, width: 210, height: 110 });
  });

  it("폴더 안에 보정이 있으면 보정이 테두리를 바꾸지 않게 그룹 밖에 둔다", async () => {
    const result = await convert([folder(0), adjustment(1, { parentIndex: 0 }), raster(2, { parentIndex: 0 })]);
    expect(result.elements.map(({ name, type }) => [name, type])).toEqual([["레이어 1 테두리", "image"], ["레이어 3", "image"], ["레이어 2", "adjustment"]]);
    expect(result.elements[0]!.groupId).toBeUndefined();
    expect(result.elements[1]!.groupId).toBeDefined();
    // 보정이 안쪽 폴더의 것까지 바꾸면 폴더를 한 장으로 합친다. 그때도 테두리는 그 밖에 있다.
    const nested = [folder(0), adjustment(1, { parentIndex: 0 }), clipLayer({ index: 2, kind: "folder", parentIndex: 0 }), raster(3, { parentIndex: 2 })];
    const composed = await convert(nested);
    expect(composed.elements.map((element) => [element.name, clipCompositePathOf(composed, element)])).toEqual([["레이어 1 테두리", []], ["레이어 4", [{}]], ["레이어 2", [{}]]]);
    // 안쪽 통과 폴더에 든 보정도 폴더에서 아래에 있는 것을 모두 바꾼다.
    const passing = await convert([folder(0), clipLayer({ index: 1, kind: "folder", passThrough: true, parentIndex: 0 }), adjustment(2, { parentIndex: 1 }), raster(3, { parentIndex: 1 }), raster(4, { parentIndex: 0 })]);
    expect(passing.elements.map((element) => [element.name, clipCompositePathOf(passing, element)])).toEqual([["레이어 1 테두리", []], ["레이어 5", [{}]], ["레이어 4", [{}]], ["레이어 3", [{}]]]);
    // 합칠 수 없으면 보정이 폴더의 그룹 밖에 놓인다. 그러면 테두리는 폴더의 그룹에 남는다.
    const deep = await convert(clipWithinDeepFolders(nested));
    const groupOf = (name: string) => deep.groups.find(({ id }) => id === deep.elements[indexOf(deep, name)]!.groupId)!.name.split(" / ").length;
    expect([groupOf("레이어 1 테두리"), groupOf("레이어 4"), groupOf("레이어 2")]).toEqual([9, 10, 8]);
  });

  it("폴더를 한 장으로 합치면, 불투명도를 따르는 테두리는 그 안에 넣고 보통 테두리는 폴더와 똑같이 그 아래에 얹는다", async () => {
    const two = [raster(1, { parentIndex: 0 }), raster(2, { parentIndex: 0 }), raster(3)];
    const laid = { opacity: 0.5, compositeMode: "multiply" };
    const own = { blendMode: "multiply", opacity: 0.5 };
    const once = await convert([folder(0, { ...clipEdgeEffects({ followsOpacity: true }), ...laid }), ...two]);
    expect(laidOf(once)).toEqual([["레이어 4", undefined, undefined], ["레이어 1 테두리", undefined, undefined], ["레이어 3", undefined, undefined], ["레이어 2", undefined, undefined]]);
    expect(once.elements.map((element) => clipCompositePathOf(once, element))).toEqual([[], [own], [own], [own]]);
    const apart = await convert([folder(0, laid), ...two]);
    expect(laidOf(apart)).toEqual([["레이어 4", undefined, undefined], ["레이어 1 테두리", 0.5, "multiply"], ["레이어 3", undefined, undefined], ["레이어 2", undefined, undefined]]);
    expect(apart.elements.map((element) => clipCompositePathOf(apart, element))).toEqual([[], [], [own], [own]]);
    for (const { reasons } of [once, apart]) expect(reasons).not.toContain(CLIP_EDGE_NOTE.blended);
  });

  it("빈 폴더에는 두르지 않는다", async () => {
    const result = await convert([folder(0), raster(1)]);
    expect(namesOf(result)).toEqual(["레이어 2"]);
    expect(result.reasons).toEqual([]);
  });

  it("컷의 테두리 효과는 컷 안에서 내용 아래에 온다", async () => {
    const frame = clipLayer({
      index: 0,
      kind: "frame-folder",
      vector: { vectorType: 3, source: "index", lists: [clipVectorList("balloon", [clipBalloon(clipBox(97, 40, 180, 100), 0)])], listsTruncated: false },
      ...EDGE,
    });
    const result = await convert([frame, raster(1, { parentIndex: 0 })]);
    const names = namesOf(result);
    expect(names.indexOf("레이어 1 테두리")).toBeLessThan(names.indexOf("레이어 2"));
    const edge = result.elements.find((element): element is ImageEl => element.type === "image" && element.name === "레이어 1 테두리")!;
    // 테두리는 95부터 125까지지만 컷의 안쪽은 97부터다.
    expect(edge).toMatchObject({ x: 97, y: 45, width: 28, height: 20 });
  });
});

describe("옮기지 못한 레이어 효과", () => {
  it("켜진 효과 가운데 빠진 것만 폴더와 보정에서도 알린다", async () => {
    const { effects } = EDGE;
    const partial = { effectsAttached: true, effects: { ...effects, enabled: ["edge", "tone"] } } as const;
    const note = "톤 효과는 적용하지 않고 원본 그대로 가져왔어요.";
    expect((await convert([raster(0, partial)])).reasons).toEqual([note, CLIP_EDGE_NOTE.joined]);
    expect((await convert([clipLayer({ index: 0, kind: "folder", ...partial })])).reasons).toEqual([note]);
    expect((await convert([clipLayer({ index: 0, kind: "paper", ...partial })])).reasons).not.toContain(note);
  });
});
