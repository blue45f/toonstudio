/** 레이어 효과 '수채 경계'가 레이어의 종류마다 어떤 요소가 되는지 변환기 전체로 확인한다. */
import { describe, expect, it } from "vitest";
import type { ClipLayer, ClipVectorObject } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-document-types";
import { clipLayerWaterEdge, paintClipWaterEdge } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-water-edge-paint";
import type { ImageEl } from "../studio-element-model";
import { convertClipDocumentToStudioElements, type StudioClipConvertResult } from "./clip-convert";
import { clipBrushStyle, clipDocument, clipFillStyle, clipIds, clipLayer, clipStroke, clipTextGroup, clipToneEffects, clipVectorList, clipWaterEdgeEffects } from "./clip-convert-test-kit";

const STYLES = { brushStyles: new Map([[1, clipBrushStyle()]]), fillStyles: new Map([[1, clipFillStyle()]]) };
const NOTE_JOINED = "수채 경계 효과는 그림에 합쳐 가져왔어요. Studio에서는 끄거나 세기를 바꿀 수 없어요.";
const NOTE_MISSING = "수채 경계 효과는 적용하지 않고 원본 그대로 가져왔어요.";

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

/** 캔버스(1,000 × 800px)와 같은 크기의 페이지로 옮긴다. 만든 그림은 `#순번`으로 가리킨다. */
async function convert(...layers: readonly ClipLayer[]): Promise<Converted> {
  const pictures: Encoded[] = [];
  const result = await convertClipDocumentToStudioElements(clipDocument(layers, STYLES), {
    canvasWidth: 1000,
    createId: clipIds(),
    mediaByLayerIndex: new Map(),
    encodeRgba: async (rgba, width, height) => `#${pictures.push({ rgba: rgba.slice(), width, height }) - 1}`,
  });
  return { ...result, pictureOf: (src) => pictures[Number(src?.slice(1))]!, reasons: result.skipped.map(({ reason }) => reason) };
}

type Rgba = readonly [r: number, g: number, b: number, a: number];
interface Box { readonly x: number; readonly y: number; readonly width: number; readonly height: number }
const EXTENT: Box = { x: 100, y: 50, width: 20, height: 10 };
const flat = (color: Rgba, { width, height }: Box): Uint8Array => Uint8Array.from({ length: width * height * 4 }, (_value, at) => color[at % 4]!);
/** 가로 20, 세로 10인 옅은 붉은 래스터. 왼쪽 위는 (100, 50)이다. */
const raster = (partial: Partial<ClipLayer> = {}): ClipLayer =>
  clipLayer({ index: 0, kind: "raster", extent: EXTENT, pixels: flat([200, 80, 60, 90], EXTENT), storedBlocks: 1, ...clipWaterEdgeEffects(), ...partial });
/** 가로 `width`, 세로 10인 네모를 드러내는 마스크. 왼쪽 위는 (x, 50)이다. */
const maskAt = (x: number, width: number): NonNullable<ClipLayer["mask"]> =>
  ({ extent: { x, y: 50, width, height: 10 }, defaultValue: 0, values: new Uint8Array(width * 10).fill(255), storedBlocks: 1, enabled: true });

const imageAt = ({ elements }: Converted, index = 0): ImageEl => {
  const element = elements[index];
  if (element?.type !== "image") throw new Error(`이미지가 아니다: ${element?.type}`);
  return element;
};
/** 판독기의 함수로 바로 수채 경계를 건 그림. */
const edged = async (layer: ClipLayer, data: Uint8Array, extent = EXTENT): Promise<Uint8Array> =>
  (await paintClipWaterEdge({ width: extent.width, height: extent.height, data }, clipLayerWaterEdge(layer)!, { scale: 1, canvas: { x: -extent.x, y: -extent.y, width: 1000, height: 800 } }, async () => {})).data;

describe("그림으로 옮기는 레이어의 수채 경계", () => {
  it.each([["표준", { style: 0 }], ["비비드", { style: 1 }]] as const)("%s: 그림에 합쳐 같은 자리에 놓고, 합친 것을 알린다", async (_name, settings) => {
    const layer = raster({ opacity: 0.5, ...clipWaterEdgeEffects(settings) });
    const result = await convert(layer);
    const image = imageAt(result);
    expect(image).toMatchObject({ x: 100, y: 50, width: 20, height: 10, opacity: 0.5 });
    expect(result.elements).toHaveLength(1);
    const { rgba } = result.pictureOf(image.src);
    expect(rgba).toEqual(await edged(layer, layer.pixels!));
    expect(rgba).not.toEqual(layer.pixels);
    expect(result.reasons).toEqual([NOTE_JOINED]);
  });

  it("흐린 경계가 번진 만큼 이미지가 넓어진다", async () => {
    const result = await convert(raster(clipWaterEdgeEffects({ blurWidth: 4 })));
    expect(imageAt(result)).toMatchObject({ x: 96, y: 46, width: 28, height: 18 });
    expect(result.pictureOf(imageAt(result).src)).toMatchObject({ width: 28, height: 18 });
  });

  it("레이어 컬러는 수채 경계를 건 그림에 건다", async () => {
    const layer = raster({ drawColorEnabled: true, drawColor: { r: 200, g: 0, b: 0 }, drawSubColor: { r: 200, g: 0, b: 0 } });
    const { pictureOf, elements } = await convert(layer);
    const { rgba } = pictureOf((elements[0] as ImageEl).src);
    const expected = await edged(layer, layer.pixels!);
    expect(rgba.filter((_value, at) => at % 4 === 3)).toEqual(expected.filter((_value, at) => at % 4 === 3));
    expect(new Set(Array.from({ length: 200 }, (_value, at) => rgba.subarray(at * 4, at * 4 + 3).join(",")))).toEqual(new Set(["200,0,0"]));
  });

  it("마스크는 보통 수채 경계를 자르고, 먼저 거는 설정이면 마스크의 둘레에 물감이 고인다", async () => {
    const mask = maskAt(100, 10);
    const cut = await convert(raster({ mask }));
    expect(imageAt(cut).maskSrc).toBeDefined();
    expect(cut.pictureOf(imageAt(cut).src).rgba).toEqual(await edged(raster(), raster().pixels!));

    const layer = raster({ mask, masksBeforeEffects: true });
    const inside = await convert(layer);
    expect(imageAt(inside).maskSrc).toBeUndefined();
    const half = layer.pixels!.map((value, at) => (at % 4 === 3 && (at >> 2) % 20 >= 10 ? 0 : value));
    expect(inside.pictureOf(imageAt(inside).src).rgba).toEqual(await edged(layer, half));
  });

  it("톤을 켠 레이어에는 톤만 건다", async () => {
    const { effects } = clipWaterEdgeEffects();
    const both = await convert(raster({ effects: { ...effects, enabled: ["water-edge", "tone"], tone: clipToneEffects().effects.tone } }));
    const only = await convert(raster(clipToneEffects()));
    expect(both.pictureOf(imageAt(both).src)).toEqual(only.pictureOf(imageAt(only).src));
    expect(both.reasons).toEqual(only.reasons);
  });
});

describe("새로 칠하는 레이어의 수채 경계", () => {
  const solid = { version: 2, stops: [], blendMethod: 0, luminanceCorrection: null, shape: null, solidFill: { r: 90, g: 120, b: 200 }, dither: false } as const;

  it("캔버스를 빈틈없이 덮은 채움에는 바뀌는 곳이 없어, 편집할 수 있는 도형으로 남긴다", async () => {
    const plain = await convert(clipLayer({ index: 0, kind: "fill", gradient: solid }));
    const result = await convert(clipLayer({ index: 0, kind: "fill", gradient: solid, ...clipWaterEdgeEffects() }));
    expect(result.elements).toEqual(plain.elements);
    expect(result.reasons).toEqual([]);
  });

  it("마스크로 먼저 자른 채움은 마스크만큼 칠해 이미지로 옮긴다", async () => {
    const layer = clipLayer({ index: 0, kind: "fill", gradient: solid, mask: maskAt(100, 20), masksBeforeEffects: true, ...clipWaterEdgeEffects() });
    const result = await convert(layer);
    expect(imageAt(result)).toMatchObject({ x: 100, y: 50, width: 20, height: 10 });
    expect(imageAt(result).maskSrc).toBeUndefined();
    expect(result.pictureOf(imageAt(result).src).rgba).toEqual(await edged(layer, flat([90, 120, 200, 255], EXTENT)));
    expect(result.reasons).toEqual([NOTE_JOINED]);
  });

  it("벡터 레이어는 원본 해상도로 칠해 이미지로 옮긴다", async () => {
    const stroke: ClipVectorObject = clipStroke([{ x: 100, y: 100 }, { x: 160, y: 100 }]);
    const layer = clipLayer({ index: 0, kind: "vector", vector: { vectorType: 0, source: "index", lists: [clipVectorList("stroke", [stroke])], listsTruncated: false }, ...clipWaterEdgeEffects({ blurWidth: 3 }) });
    const result = await convert(layer);
    const plain = await convert({ ...layer, effects: null, effectsAttached: false });
    expect(plain.elements.map(({ type }) => type)).not.toContain("image");
    expect(result.elements.map(({ type }) => type)).toEqual(["image"]);
    expect(imageAt(result).x).toBeLessThan(100);
    expect(result.reasons).toEqual([NOTE_JOINED]);
  });

  it("글자와 폴더는 수채 경계 없이 옮기고, 그렇다고 알린다", async () => {
    const text = clipLayer({ index: 0, kind: "text", text: { groups: [clipTextGroup("가나다")] }, ...clipWaterEdgeEffects() });
    const lettering = await convert(text);
    expect(lettering.elements.map(({ type }) => type)).toEqual(["text"]);
    expect(lettering.reasons).toContain(NOTE_MISSING);
    const folder = await convert(clipLayer({ index: 0, kind: "folder", ...clipWaterEdgeEffects() }), raster({ index: 1, parentIndex: 0, effects: null, effectsAttached: false }));
    expect(folder.reasons).toEqual([NOTE_MISSING]);
  });
});
