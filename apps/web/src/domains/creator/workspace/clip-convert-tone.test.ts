/** 레이어 효과 '톤'이 레이어의 종류마다 어떤 요소가 되는지 변환기 전체로 확인한다. */
import { describe, expect, it } from "vitest";
import type { ClipLayer, ClipLayerGradient, ClipVectorObject } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-document-types";
import { clipLayerTone, paintClipTone } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-tone-paint";
import type { ImageEl } from "../studio-element-model";
import { convertClipDocumentToStudioElements, type StudioClipConvertResult } from "./clip-convert";
import { clipBrushStyle, clipDocument, clipEdgeEffects, clipFillStyle, clipIds, clipLayer, clipMaterial, clipStroke, clipTextGroup, clipToneEffects, clipVectorList } from "./clip-convert-test-kit";

const STYLES = { brushStyles: new Map([[1, clipBrushStyle()]]), fillStyles: new Map([[1, clipFillStyle()]]) };
const NOTE_PAINTED = "톤 효과는 망점을 찍은 이미지로 가져왔어요. Studio에서는 농도나 선 수, 각도를 바꿀 수 없어요.";
const NOTE_MISSING = "톤 효과는 적용하지 않고 원본 그대로 가져왔어요.";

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

const EXTENT = { x: 100, y: 50, width: 20, height: 10 } as const;
type Rgba = readonly [r: number, g: number, b: number, a: number];
const flat = (color: Rgba, { width, height }: { readonly width: number; readonly height: number }): Uint8Array => Uint8Array.from({ length: width * height * 4 }, (_value, at) => color[at % 4]!);
/** 가로 20, 세로 10인 회색 래스터. 왼쪽 위는 (100, 50)이다. */
const raster = (partial: Partial<ClipLayer> = {}, color: Rgba = [120, 120, 120, 255]): ClipLayer =>
  clipLayer({ index: 0, kind: "raster", extent: EXTENT, pixels: flat(color, EXTENT), storedBlocks: 1, ...clipToneEffects(), ...partial });
const solidFill = (value: number): ClipLayerGradient => ({ version: 2, stops: [], blendMethod: 0, luminanceCorrection: null, shape: null, solidFill: { r: value, g: value, b: value }, dither: false });
const fill = (partial: Partial<ClipLayer> = {}, value = 120): ClipLayer => clipLayer({ index: 0, kind: "fill", gradient: solidFill(value), ...clipToneEffects(), ...partial });
/** 가로 `width`, 세로 10인 네모를 드러내는 마스크. 왼쪽 위는 (x, 50)이다. */
const maskAt = (x: number, width = 20, value = 255): NonNullable<ClipLayer["mask"]> =>
  ({ extent: { x, y: 50, width, height: 10 }, defaultValue: 0, values: new Uint8Array(width * 10).fill(value), storedBlocks: 1, enabled: true });

const imageAt = ({ elements }: Converted, index = 0): ImageEl => {
  const element = elements[index];
  if (element?.type !== "image") throw new Error(`이미지가 아니다: ${element?.type}`);
  return element;
};
/** 판독기의 함수로 바로 톤을 건 그림. */
const toned = (layer: ClipLayer, data: Uint8Array, extent: typeof EXTENT | { readonly x: number; readonly y: number; readonly width: number; readonly height: number } = EXTENT, mask?: Uint8Array): Promise<Uint8Array> =>
  paintClipTone(clipLayerTone(layer)!, { extent, data, mask }, async () => {});
/** 그림에 든 색과 알파의 가짓수. */
const colorsOf = ({ rgba }: Encoded): ReadonlySet<string> => new Set(Array.from({ length: rgba.length / 4 }, (_value, at) => rgba.subarray(at * 4, at * 4 + 4).join(",")));

describe("그림으로 옮기는 레이어의 톤", () => {
  it("그림을 망점으로 바꿔 같은 자리에 놓고, 바꾼 것을 알린다", async () => {
    const layer = raster({ opacity: 0.5 });
    const result = await convert(layer);
    const image = imageAt(result);
    expect(image).toMatchObject({ x: 100, y: 50, width: 20, height: 10, opacity: 0.5 });
    const picture = result.pictureOf(image.src);
    expect([picture.width, picture.height]).toEqual([20, 10]);
    expect(picture.rgba).toEqual(await toned(layer, layer.pixels!));
    expect(colorsOf(picture)).toEqual(new Set(["0,0,0,255", "255,255,255,255"]));
    expect(result.reasons).toEqual([NOTE_PAINTED]);
  });

  it("노이즈 망점도 같은 식으로 건다", async () => {
    const layer = raster(clipToneEffects({ dotShape: 7 }));
    const result = await convert(layer);
    expect(result.pictureOf(imageAt(result).src).rgba).toEqual(await toned(layer, layer.pixels!));
    expect(result.reasons).toEqual([NOTE_PAINTED]);
  });

  it("망점의 격자는 레이어의 그림 칸에서 시작한다", async () => {
    const at = (x: number): ClipLayer => raster({ placement: { ...raster().placement, layerOffsetX: x } });
    const [first, moved, whole] = [await convert(at(0)), await convert(at(2)), await convert(at(5))];
    const rgbaOf = (result: Converted): Uint8Array => result.pictureOf(imageAt(result).src).rgba;
    expect(rgbaOf(moved)).not.toEqual(rgbaOf(first));
    // 간격이 5px이어도 칸을 네 개씩 묶으므로 20px마다 같은 무늬다.
    expect(rgbaOf(whole)).not.toEqual(rgbaOf(first));
    expect(rgbaOf(await convert(at(20)))).toEqual(rgbaOf(first));
  });

  it("레이어 컬러는 망점에 건다. 바깥 폴더의 것도 이어서 건다", async () => {
    const own = await convert(raster({ drawColorEnabled: true, drawColor: { r: 200, g: 0, b: 0 }, drawSubColor: { r: 255, g: 255, b: 0 } }));
    expect(colorsOf(own.pictureOf(imageAt(own).src))).toEqual(new Set(["200,0,0,255", "255,255,0,255"]));
    const folder = clipLayer({ index: 0, kind: "folder", drawColorEnabled: true, drawColor: { r: 0, g: 0, b: 90 }, drawSubColor: { r: 0, g: 0, b: 90 } });
    const inside = await convert(folder, raster({ index: 1, parentIndex: 0 }));
    expect(colorsOf(inside.pictureOf(imageAt(inside).src))).toEqual(new Set(["0,0,90,255"]));
  });

  it("불투명도를 톤에 넣는 레이어는 옅은 만큼 점을 줄이고 불투명하게 얹는다", async () => {
    const layer = raster({ opacity: 0.5, ...clipToneEffects({ reflectLayerOpacity: true }) });
    const result = await convert(layer);
    expect(imageAt(result).opacity).toBeUndefined();
    const picture = result.pictureOf(imageAt(result).src);
    expect(picture.rgba).toEqual(await toned(layer, layer.pixels!));
    expect(colorsOf(picture)).toEqual(new Set(["0,0,0,255", "255,255,255,255", "0,0,0,0"]));
  });

  it("마스크는 보통 망점을 자르고, 먼저 거는 설정이면 망점의 크기에 넣는다", async () => {
    const mask = maskAt(100, 20, 128);
    const cut = await convert(raster({ mask }));
    expect(imageAt(cut).maskSrc).toBeDefined();
    expect(cut.pictureOf(imageAt(cut).src).rgba).toEqual(await toned(raster(), raster().pixels!));
    const layer = raster({ mask, masksBeforeEffects: true });
    const inside = await convert(layer);
    expect(imageAt(inside).maskSrc).toBeUndefined();
    expect(inside.pictureOf(imageAt(inside).src).rgba).toEqual(await toned(layer, layer.pixels!, EXTENT, new Uint8Array(200).fill(128)));
    // 바깥 폴더가 가리는 모양에도 마스크를 다시 곱하지 않는다.
    const folder = clipLayer({ index: 0, kind: "folder", mask: maskAt(90, 20) });
    const nested = await convert(folder, raster({ index: 1, parentIndex: 0, mask, masksBeforeEffects: true }));
    expect([...new Set(nested.pictureOf(imageAt(nested).maskSrc).rgba.filter((_value, at) => at % 4 === 3))].sort()).toEqual([0, 255]);
  });

  it("테두리는 톤을 걸기 전의 그림에 두른다", async () => {
    const edge = clipEdgeEffects({ width: 2, color: { r: 255, g: 0, b: 0 } }).effects;
    const layer = raster({ effects: { ...clipToneEffects({ densitySource: 2, fixedDensity: 30 }).effects, enabled: ["edge", "tone"], edge: edge.edge } });
    const result = await convert(layer);
    const picture = result.pictureOf(imageAt(result).src);
    // 테두리는 그림의 네모를 두르고, 점 사이에는 테두리의 색이 비친다. 점마다 테두리가 생기지 않는다.
    expect([picture.width, picture.height]).toEqual([26, 16]);
    expect(colorsOf(picture)).toContain("0,0,0,255");
    const inner = (x: number, y: number): string => picture.rgba.subarray(((y + 3) * 26 + x + 3) * 4, ((y + 3) * 26 + x + 3) * 4 + 4).join(",");
    const dots = await toned(layer, layer.pixels!);
    for (let y = 0; y < 10; y += 1) for (let x = 0; x < 20; x += 1) expect(inner(x, y)).toBe(dots[(y * 20 + x) * 4 + 3] === 0 ? "255,0,0,255" : "0,0,0,255");
    expect(result.reasons).toHaveLength(2);
    expect(result.reasons).toContain(NOTE_PAINTED);
  });

  it("톤을 건 레이어의 테두리는 표현색 미리보기를 걸기 전의 그림에 딱 자른 모양으로 두른다", async () => {
    // 오른쪽 절반은 옅어서 흑백 미리보기에서 사라진다.
    const pixels = Uint8Array.from({ length: 800 }, (_value, at) => (at % 4 < 3 ? 0 : (at >> 2) % 20 < 10 ? 255 : 100));
    const previewColor = { mode: "monochrome", black: true, white: true, colorToAlpha: false, applyOpacity: false, imageThreshold: 128, alphaThreshold: 128 } as const;
    const edgeFor = async (follows: boolean) => {
      const { edge } = clipEdgeEffects({ width: 2, color: { r: 0, g: 0, b: 0 }, followsPreviewColor: follows, followsOpacity: follows }).effects;
      const result = await convert(raster({ pixels, previewColor, effects: { ...clipToneEffects({ densitySource: 2, fixedDensity: 5 }).effects, enabled: ["edge", "tone"], edge } }));
      return { image: imageAt(result), picture: result.pictureOf(imageAt(result).src) };
    };
    const [followed, whole] = [await edgeFor(true), await edgeFor(false)];
    expect([followed.image.x + followed.image.width, whole.image.x + whole.image.width]).toEqual([123, 123]);
    expect(followed.picture).toEqual(whole.picture);
    expect(new Set(whole.picture.rgba.filter((_value, at) => at % 4 === 3))).toEqual(new Set([0, 255]));
  });

  it("이미지 소재는 놓은 크기로 그린 다음 톤을 건다", async () => {
    const still = { center: { x: 0, y: 0 }, position: { x: 100, y: 50 }, scaleX: 2, scaleY: 2, rotationDegrees: 0 };
    const material = clipMaterial({ width: 20, height: 10, original: { origin: { x: 0, y: 0 }, placement: still } });
    const layer = raster({ kind: "image-material", extent: { ...EXTENT, x: 0, y: 0 }, material });
    const result = await convert(layer);
    expect(imageAt(result)).toMatchObject({ x: 100, y: 50, width: 40, height: 20 });
    // 부드럽게 키운 그림의 둘레는 옅어서 비는 화소가 있다.
    expect(colorsOf(result.pictureOf(imageAt(result).src))).toEqual(new Set(["0,0,0,255", "255,255,255,255", "0,0,0,0"]));
    expect(result.pictureOf(imageAt(result).src)).toMatchObject({ width: 40, height: 20 });
  });
});

describe("채움 레이어의 톤", () => {
  it("캔버스를 원본 해상도로 칠해 톤을 건 이미지로 옮긴다", async () => {
    const layer = fill();
    const result = await convert(layer);
    expect(result.elements).toHaveLength(1);
    expect(imageAt(result)).toMatchObject({ x: 0, y: 0, width: 1000, height: 800 });
    const canvas = { x: 0, y: 0, width: 1000, height: 800 };
    expect(result.pictureOf(imageAt(result).src).rgba).toEqual(await toned(layer, flat([120, 120, 120, 255], canvas), canvas));
    expect(result.reasons).toEqual([NOTE_PAINTED]);
  });

  it("마스크로 가리면 보이는 곳만 칠하고, 망점은 제자리에 있다", async () => {
    const layer = fill({ mask: maskAt(203), ...clipToneEffects({ densitySource: 2, fixedDensity: 40 }) });
    const result = await convert(layer);
    const image = imageAt(result);
    const extent = { x: 203, y: 50, width: 20, height: 10 };
    expect(image).toMatchObject(extent);
    expect(image.maskSrc).toBeDefined();
    const picture = result.pictureOf(image.src);
    expect(picture.rgba).toEqual(await toned(layer, flat([120, 120, 120, 255], extent), extent));
    // 정해 둔 농도의 점 사이는 비어 있다.
    expect(colorsOf(picture)).toEqual(new Set(["0,0,0,255", "0,0,0,0"]));
  });

  it("레이어 컬러는 채운 색이 아니라 망점에 건다", async () => {
    const result = await convert(fill({ mask: maskAt(200), drawColorEnabled: true, drawColor: { r: 0, g: 80, b: 0 }, drawSubColor: { r: 255, g: 255, b: 255 } }));
    const plain = await convert(fill({ mask: maskAt(200) }));
    // 점의 자리와 크기는 레이어 컬러가 없을 때와 같다.
    expect(result.pictureOf(imageAt(result).src).rgba).toEqual(plain.pictureOf(imageAt(plain).src).rgba.map((value, at, all) => (at % 4 === 1 && value === 0 && all[at + 2] === 255 ? 80 : value)));
    expect(colorsOf(result.pictureOf(imageAt(result).src))).toEqual(new Set(["0,80,0,255", "255,255,255,255"]));
  });

  it("클리핑의 기준이면 위에 클리핑한 그림이 점에만 얹힌다", async () => {
    const clipped = clipLayer({ index: 0, kind: "raster", clipToBelow: true, clipBase: 1, extent: EXTENT, pixels: flat([9, 9, 9, 255], EXTENT), storedBlocks: 1 });
    const { elements } = await convert(clipped, fill({ index: 1, mask: maskAt(100), ...clipToneEffects({ densitySource: 2 }) }));
    expect(elements.map(({ type, clipBelow }) => [type, clipBelow])).toEqual([["image", undefined], ["image", true]]);
  });

  it("표현색은 톤보다 먼저 건다. 회색으로 바꾼 진하기로 점을 찍는다", async () => {
    // 빨강의 밝기는 76이라 회색이면 농도가 70%다. 빨강 그대로면 89%다.
    const red = { r: 255, g: 0, b: 0 };
    const gray = { mode: "gray", index: 1, black: true, white: true } as const;
    const mask = maskAt(200);
    const extent = { x: 200, y: 50, width: 20, height: 10 };
    for (const expressionColor of [gray, null]) {
      const layer = fill({ mask, expressionColor, gradient: { ...solidFill(0), solidFill: red } });
      const result = await convert(layer);
      const source: Rgba = expressionColor === null ? [255, 0, 0, 255] : [76, 76, 76, 255];
      expect(result.pictureOf(imageAt(result).src).rgba).toEqual(await toned(layer, flat(source, extent), extent));
    }
  });

  it("모두 가려졌으면 톤 없이 원래대로 옮긴다", async () => {
    const hidden = await convert(fill({ mask: { ...maskAt(100), values: new Uint8Array(200) } }));
    expect(hidden.elements).toHaveLength(1);
    expect(hidden.reasons).not.toContain(NOTE_PAINTED);
  });

  it("톤이 없는 채움은 그대로 도형이다", async () => {
    const { elements } = await convert(fill({ effects: null, effectsAttached: false }));
    expect(elements.map(({ type }) => type)).toEqual(["draw"]);
  });
});

describe("벡터 레이어의 톤", () => {
  /** 반지름이 5인 회색 가로 획. */
  const stroke: ClipVectorObject = clipStroke([{ x: 200, y: 100 }, { x: 300, y: 100 }], 5, { mainColor: { r: 120, g: 120, b: 120 } });
  const vector = (partial: Partial<ClipLayer> = {}): ClipLayer =>
    clipLayer({ index: 0, kind: "vector", vector: { vectorType: 0, source: "index", lists: [clipVectorList("stroke", [stroke])], listsTruncated: false }, ...clipToneEffects(), ...partial });

  it("획을 원본 해상도로 칠해 톤을 건 이미지로 옮긴다", async () => {
    const result = await convert(vector());
    expect(result.elements).toHaveLength(1);
    const image = imageAt(result);
    expect([image.x <= 195, image.y <= 95, image.x + image.width >= 305, image.y + image.height >= 105]).toEqual([true, true, true, true]);
    expect([image.width < 120, image.height < 20]).toEqual([true, true]);
    const colors = colorsOf(result.pictureOf(image.src));
    expect(colors).toEqual(new Set(["0,0,0,255", "255,255,255,255", "0,0,0,0"]));
    expect(result.reasons).toEqual([NOTE_PAINTED]);
  });

  it("레이어 컬러는 획의 색이 아니라 망점에 건다", async () => {
    const result = await convert(vector({ drawColorEnabled: true, drawColor: { r: 0, g: 0, b: 200 }, drawSubColor: { r: 255, g: 255, b: 255 } }));
    const plain = await convert(vector());
    // 점의 자리와 크기는 레이어 컬러가 없을 때와 같다.
    expect(result.pictureOf(imageAt(result).src).rgba).toEqual(plain.pictureOf(imageAt(plain).src).rgba.map((value, at, all) => (at % 4 === 2 && value === 0 && all[at + 1] === 255 ? 200 : value)));
    expect(colorsOf(result.pictureOf(imageAt(result).src))).toEqual(new Set(["0,0,200,255", "255,255,255,255", "0,0,0,0"]));
  });

  it("획을 옮기면서 달라진 것도 함께 알린다", async () => {
    const unknown = clipStroke([{ x: 200, y: 100 }, { x: 300, y: 100 }], 5, { brushStyleId: 99 });
    const { reasons } = await convert(vector({ vector: { vectorType: 0, source: "index", lists: [clipVectorList("stroke", [unknown])], listsTruncated: false } }));
    expect(reasons).toContain(NOTE_PAINTED);
    expect(reasons).toHaveLength(2);
  });

  it("표현색은 획의 색에 먼저 건다. 검정만 쓰는 레이어의 획은 모두 검정이다", async () => {
    const black = await convert(vector({ expressionColor: { mode: "gray", index: 1, black: true, white: false } }));
    expect(colorsOf(black.pictureOf(imageAt(black).src))).toEqual(new Set(["0,0,0,255", "0,0,0,0"]));
  });

  it("캔버스 안에 보이는 획이 없으면 만들지 않는다", async () => {
    const away = clipStroke([{ x: 2000, y: 100 }, { x: 2100, y: 100 }], 5);
    const { elements } = await convert(vector({ vector: { vectorType: 0, source: "index", lists: [clipVectorList("stroke", [away])], listsTruncated: false } }));
    expect(elements).toEqual([]);
  });
});

describe("톤을 옮기지 않는 레이어", () => {
  it("글자와 폴더, 키프레임으로 옮긴 채움은 원본 그대로 두고 알린다", async () => {
    const text = clipLayer({ index: 0, kind: "text", text: { groups: [clipTextGroup("글")] }, ...clipToneEffects() });
    const folder = clipLayer({ index: 0, kind: "folder", ...clipToneEffects() });
    const unspaced = raster(clipToneEffects({ resolution: Number.NaN }));
    const moved = fill({ transform: { center: { x: 0, y: 0 }, position: { x: 0, y: 0 }, scaleX: 1, scaleY: 1, rotationDegrees: 0 } });
    for (const layers of [[text], [folder, raster({ index: 1, parentIndex: 0, effects: null, effectsAttached: false })], [unspaced], [moved]]) {
      const { reasons } = await convert(...layers);
      expect(reasons).toContain(NOTE_MISSING);
      expect(reasons).not.toContain(NOTE_PAINTED);
    }
    const plain = await convert(unspaced);
    expect(colorsOf(plain.pictureOf(imageAt(plain).src))).toEqual(new Set(["120,120,120,255"]));
  });
});
