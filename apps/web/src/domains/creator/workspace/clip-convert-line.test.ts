/** 레이어 효과 '선 추출'을 켠 레이어가 어떤 요소가 되는지 변환기 전체로 확인한다. */
import { describe, expect, it } from "vitest";
import type { ClipLayer } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-document-types";
import { clipLayerLine, paintClipLine } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-line-paint";
import type { ImageEl } from "../studio-element-model";
import { convertClipDocumentToStudioElements, type StudioClipConvertResult } from "./clip-convert";
import { clipBrushStyle, clipDocument, clipEdgeEffects, clipFillStyle, clipIds, clipLayer, clipLineEffects, clipStroke, clipToneEffects, clipVectorList, clipWaterEdgeEffects } from "./clip-convert-test-kit";

const STYLES = { brushStyles: new Map([[1, clipBrushStyle()]]), fillStyles: new Map([[1, clipFillStyle()]]) };
const NOTE_DRAWN = "선 추출 효과는 찾은 선을 그린 이미지로 가져왔어요. Studio에서는 끄거나 세기를 바꿀 수 없어요.";

interface Encoded {
  readonly width: number;
  readonly height: number;
  readonly rgba: Uint8Array;
}
interface Converted extends StudioClipConvertResult {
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

const EXTENT = { x: 100, y: 50, width: 20, height: 12 };
/** 왼쪽 절반은 짙은 파랑, 오른쪽 절반은 옅은 노랑인 그림. */
const PIXELS = Uint8Array.from({ length: 20 * 12 * 4 }, (_value, at) => ((at >> 2) % 20 < 10 ? [20, 30, 120, 255] : [250, 240, 180, 255])[at % 4]!);
const picture = (partial: Partial<ClipLayer> = {}): ClipLayer => clipLayer({ index: 0, kind: "raster", name: "사진", extent: EXTENT, pixels: PIXELS, storedBlocks: 1, ...clipLineEffects(), ...partial });
const imageOf = ({ elements }: Converted): ImageEl => elements.find((element): element is ImageEl => element.type === "image")!;
/** 그림의 가운데 줄을 이룬 화소들. */
const middleOf = ({ rgba, width, height }: Encoded): readonly string[] =>
  Array.from({ length: width }, (_value, x) => { const at = (Math.floor(height / 2) * width + x) * 4; return rgba.subarray(at, at + 4).join(","); });
const lined = async (layer: ClipLayer, data: Uint8Array = PIXELS, isBare = false): Promise<Uint8Array> =>
  paintClipLine({ width: 20, height: 12, data }, clipLayerLine(layer)!, { coverage: null, isBare, halvings: 0 }, async () => {});

describe("선 추출을 켠 레이어", () => {
  it("그림 대신 흰 바탕의 검은 선을 옮기고 알린다", async () => {
    const result = await convert(picture());
    const image = imageOf(result);
    expect(image).toMatchObject({ name: "사진", x: 100, y: 50, width: 20, height: 12 });
    expect(result.pictureOf(image.src).rgba).toEqual(await lined(picture()));
    expect(middleOf(result.pictureOf(image.src)).slice(7, 13)).toEqual(["255,255,255,255", "255,255,255,255", "0,0,0,255", "0,0,0,255", "255,255,255,255", "255,255,255,255"]);
    expect(result.reasons).toEqual([NOTE_DRAWN]);
  });

  it("레이어 컬러와 불투명도는 선 그림에 걸린다", async () => {
    const result = await convert(picture({ opacity: 0.5, drawColorEnabled: true, drawColor: { r: 200, g: 0, b: 0 }, drawSubColor: { r: 0, g: 0, b: 200 } }));
    expect(imageOf(result).opacity).toBe(0.5);
    expect(new Set(middleOf(result.pictureOf(imageOf(result).src)))).toEqual(new Set(["200,0,0,255", "0,0,200,255"]));
  });

  it("마스크는 선 그림을 자르고, 먼저 거는 마스크면 자른 그림에서 선을 찾는다", async () => {
    const mask = { extent: { x: 0, y: 0, width: 108, height: 800 }, defaultValue: 0, values: new Uint8Array(108 * 800).fill(255), storedBlocks: 1, enabled: true };
    const after = await convert(picture({ mask }));
    expect(after.pictureOf(imageOf(after).src).rgba).toEqual(await lined(picture()));
    expect(imageOf(after).maskSrc).toBeDefined();
    const before = await convert(picture({ mask, masksBeforeEffects: true }));
    expect(imageOf(before).maskSrc).toBeUndefined();
    const cut = PIXELS.map((value, at) => (at % 4 === 3 && (at >> 2) % 20 >= 8 ? 0 : value));
    expect(before.pictureOf(imageOf(before).src).rgba).toEqual(await lined(picture(), cut));
    // 자른 자리가 선이 된다.
    expect(middleOf(before.pictureOf(imageOf(before).src)).slice(6, 9)).toEqual(["255,255,255,255", "0,0,0,255", "0,0,0,0"]);
  });

  it("톤과 함께 켜면 망점 위에 바탕 없는 선을 겹친다", async () => {
    const effects = { ...clipToneEffects({ densitySource: 1 }).effects, enabled: ["tone", "line"] as const, line: clipLineEffects().effects.line };
    const both = await convert(picture({ effects }));
    const toned = await convert(picture(clipToneEffects({ densitySource: 1 })));
    const [mixed, dots] = [both, toned].map((result) => result.pictureOf(imageOf(result).src).rgba);
    const lines = await lined(picture(), PIXELS, true);
    expect(mixed).toEqual(dots!.map((_value, at) => (at % 4 === 3 ? Math.max(dots![at]!, lines[at]!) : 0)));
    expect(mixed).not.toEqual(dots);
    expect(both.reasons).toHaveLength(2);
  });

  it("수채 경계와 함께 켜면 수채 경계는 선 아래에 남는다", async () => {
    // 왼쪽 절반만 칠한 옅은 그림. 흰 바탕은 그림만큼 옅어 수채 경계가 비친다.
    const pale = PIXELS.map((value, at) => (at % 4 !== 3 ? value : (at >> 2) % 20 < 10 ? 60 : 0));
    const effects = { ...clipWaterEdgeEffects().effects, enabled: ["water-edge", "line"] as const, line: clipLineEffects({ black: { enabled: false, threshold: 240 } }).effects.line };
    const both = await convert(picture({ pixels: pale, effects }));
    const edged = await convert(picture({ pixels: pale, ...clipWaterEdgeEffects() }));
    const [mixed, water] = [both, edged].map((result) => result.pictureOf(imageOf(result).src));
    const lines = await lined(picture({ effects }), pale);
    const at = (6 * 20 + 3) * 4;
    const over = lines[at + 3]!;
    const under = (water!.rgba[at + 3]! * (255 - over)) / 255;
    expect(mixed!.rgba[at + 3]).toBe(Math.round(over + under));
    expect(mixed!.rgba[at]).toBe(Math.round((lines[at]! * over + water!.rgba[at]! * under) / (over + under)));
  });

  it("테두리는 바꾸기 전의 그림에 두르고, 그 위에 선 그림을 얹는다", async () => {
    const effects = { ...clipEdgeEffects({ width: 3, color: { r: 0, g: 200, b: 0 } }).effects, enabled: ["edge", "line"] as const, line: clipLineEffects().effects.line };
    const result = await convert(picture({ effects }));
    const { rgba, width } = result.pictureOf(imageOf(result).src);
    expect(width).toBeGreaterThan(20);
    const row = middleOf(result.pictureOf(imageOf(result).src));
    const left = (width - 20) / 2;
    expect(row[left - 1]).toBe("0,200,0,255");
    expect(row.slice(left, left + 20)).toEqual(middleOf({ rgba: await lined(picture()), width: 20, height: 12 }));
    expect(rgba.length).toBe(width * 4 * (12 + left * 2));
  });

  it("벡터 레이어는 원본 해상도로 칠해 선을 찾는다", async () => {
    const vector = { vectorType: 0, source: "index", lists: [clipVectorList("stroke", [clipStroke([{ x: 100, y: 100 }, { x: 160, y: 100 }])])], listsTruncated: false } as const;
    const result = await convert(clipLayer({ index: 0, kind: "vector", name: "선", vector, ...clipLineEffects() }));
    expect(result.elements.map(({ type }) => type)).toEqual(["image"]);
    expect(result.reasons).toEqual([NOTE_DRAWN]);
  });

  it("CSP가 걸 수 없는 채움과, 옮기지 않는 글자에서는 효과가 빠졌다고 알린다", async () => {
    const gradient = { version: 2, stops: [], blendMethod: 0, luminanceCorrection: null, shape: null, solidFill: { r: 77, g: 77, b: 77 }, dither: false } as const;
    const fill = await convert(clipLayer({ index: 0, kind: "fill", gradient, ...clipLineEffects() }));
    expect(fill.elements.map(({ type }) => type)).toEqual(["draw"]);
    expect(fill.reasons).toEqual(["선 추출 효과는 적용하지 않고 원본 그대로 가져왔어요."]);
  });
});
