/** 레이어 효과 '오버레이 텍스처'를 켠 레이어가 어떤 요소가 되는지 변환기 전체로 확인한다. */
import { describe, expect, it } from "vitest";
import type { ClipLayer } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-document-types";
import type { ImageEl } from "../studio-element-model";
import { convertClipDocumentToStudioElements, type StudioClipConvertResult } from "./clip-convert";
import { clipBrushStyle, clipDocument, clipFillStyle, clipIds, clipLayer, clipStroke, clipTextureEffects, clipToneEffects, clipVectorList } from "./clip-convert-test-kit";

const STYLES = { brushStyles: new Map([[1, clipBrushStyle()]]), fillStyles: new Map([[1, clipFillStyle()]]) };
const NOTE_SPLIT = "오버레이 텍스처 효과는 어두운 결과 밝은 결의 이미지로 나눠 가져왔어요. 두 이미지의 불투명도로 세기를 바꿀 수 있어요.";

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

interface Box { readonly x: number; readonly y: number; readonly width: number; readonly height: number }
const flat = (level: number, { width, height }: Box): Uint8Array => Uint8Array.from({ length: width * height * 4 }, (_value, at) => (at % 4 === 3 ? 255 : level));
const ART: Box = { x: 100, y: 50, width: 40, height: 20 };
/** 결의 두 절반에 걸친 자리. */
const MIDDLE: Box = { ...ART, x: 480 };
const GRAIN: Box = { x: 0, y: 0, width: 1000, height: 800 };
/** 왼쪽 위가 (100, 50)이고 40 × 20px인 회색 그림. */
const art = (partial: Partial<ClipLayer> = {}): ClipLayer => clipLayer({ index: 0, kind: "raster", name: "그림", extent: ART, pixels: flat(120, ART), storedBlocks: 1, ...partial });
/** 캔버스를 다 덮는 결. 왼쪽 절반은 짙은 정도가 178(+25), 오른쪽 절반은 88(−20)이다. */
const grain = (partial: Partial<ClipLayer> = {}): ClipLayer =>
  clipLayer({ index: 0, kind: "raster", name: "종이", extent: GRAIN, pixels: flat(77, GRAIN).map((value, at) => (at % 4 !== 3 && (at >> 2) % 1000 >= 500 ? 167 : value)), storedBlocks: 1, ...clipTextureEffects(), ...partial });
const paper = (index: number, color: { readonly r: number; readonly g: number; readonly b: number }): ClipLayer => clipLayer({ index, kind: "paper", drawColorEnabled: true, drawColor: color });
const WHITE = { r: 255, g: 255, b: 255 };

const imagesOf = ({ elements }: Converted): readonly ImageEl[] => elements.filter((element): element is ImageEl => element.type === "image");
const pixelAt = ({ rgba, width }: Encoded, x: number, y: number): readonly number[] => [...rgba.subarray((y * width + x) * 4, (y * width + x) * 4 + 4)];
/** 마스크 그림에서 자리 (x, y)를 보여 주는 정도. */
const shownAt = (mask: Encoded, x: number, y: number): number => pixelAt(mask, Math.floor((x * mask.width) / 1000), Math.floor((y * mask.height) / 800))[3]!;

describe("붓으로 그린 참조 레이어", () => {
  it("그림이 된 획에도 채우기 참조를 켜고, 선으로 남은 획과 참조가 아닌 레이어는 그대로 둔다", async () => {
    // 1번은 끝이 부드러운 붓이라 그림이 되고, 2번은 굳은 펜이라 선으로 남는다.
    const brushStyles = new Map([[1, clipBrushStyle({}, { Hardness: 0.5 })], [2, clipBrushStyle()]]);
    const inked = (index: number, brushStyleId: number, fillReference: boolean): ClipLayer => clipLayer({
      index, kind: "vector", name: `${index}`, fillReference,
      vector: { vectorType: 0, source: "index", listsTruncated: false, lists: [clipVectorList("stroke", [clipStroke([{ x: 100, y: 100 }, { x: 200, y: 160 }], 20, { brushStyleId })])] },
    });
    const { elements } = await convertClipDocumentToStudioElements(clipDocument([inked(0, 1, true), inked(1, 2, true), inked(2, 1, false)], { brushStyles }), {
      canvasWidth: 1000, createId: clipIds(), mediaByLayerIndex: new Map(), encodeRgba: async () => "#",
    });
    expect(elements.map((element) => [element.name, element.type, "fillReference" in element])).toEqual([["2", "image", false], ["1", "draw", false], ["0", "image", true]]);
  });
});

describe("오버레이 텍스처를 켠 레이어", () => {
  it("그림 대신 어두운 결과 밝은 결을 페이지 전체에 얹는다", async () => {
    const result = await convert(grain({ opacity: 0.5 }), art({ index: 1 }), paper(2, WHITE));
    const [picture, dark, bright] = imagesOf(result);
    expect(picture).toMatchObject({ name: "그림", x: 100, y: 50 });
    const whole = { x: 0, y: 0, width: 1000, height: 800, opacity: 0.5 };
    expect(dark).toMatchObject({ ...whole, name: "종이 어두운 결", blendMode: "linear-burn" });
    expect(bright).toMatchObject({ ...whole, name: "종이 밝은 결", blendMode: "lighter" });
    expect([dark!.maskSrc, bright!.maskSrc]).toEqual([undefined, undefined]);
    // (178 − 128) × 128 ÷ 256 = +25, (88 − 128) × 128 ÷ 256 = −20.
    expect([pixelAt(result.pictureOf(dark!.src), 200, 9), pixelAt(result.pictureOf(dark!.src), 700, 9)]).toEqual([[0, 0, 0, 0], [235, 235, 235, 255]]);
    expect([pixelAt(result.pictureOf(bright!.src), 200, 9), pixelAt(result.pictureOf(bright!.src), 700, 9)]).toEqual([[255, 255, 255, 25], [0, 0, 0, 0]]);
    expect(result.reasons).toEqual([NOTE_SPLIT]);
  });

  it("용지가 흰색이어도 밝은 결이 불투명한 바탕에 더해지게 같은 색의 사각형을 놓는다", async () => {
    expect((await convert(grain(), paper(1, WHITE))).paper).toMatchObject({ color: "#ffffff", element: { type: "draw", kind: "rect", fill: "#ffffff", locked: true } });
    expect((await convert(art(), paper(1, WHITE))).paper?.element).toBeNull();
  });

  it("용지가 없으면 아래에 그려진 것이 있는 곳에만 비친다", async () => {
    const result = await convert(grain(), art({ index: 1, extent: MIDDLE }), art({ index: 2, extent: { ...MIDDLE, y: 90 } }));
    const sheets = imagesOf(result).filter(({ name }) => name?.startsWith("종이"));
    // 결의 칸은 보이는 곳을 감싼 만큼이고, 두 그림 사이는 마스크로 비운다.
    expect(sheets.map(({ name, x, y, width, height }) => [name, x, y, width, height])).toEqual([["종이 어두운 결", 480, 50, 40, 60], ["종이 밝은 결", 480, 50, 40, 60]]);
    for (const { maskSrc } of sheets) {
      const mask = result.pictureOf(maskSrc);
      expect([5, 30, 55].map((y) => pixelAt(mask, Math.floor(mask.width / 2), Math.floor((y * mask.height) / 60))[3])).toEqual([255, 0, 255]);
    }
  });

  it("따로 합치는 폴더에 든 결은 폴더 안의 그림에만 비친다", async () => {
    const folder = clipLayer({ index: 0, kind: "folder", passThrough: false });
    const result = await convert(folder, grain({ index: 1, parentIndex: 0 }), art({ index: 2, parentIndex: 0, extent: MIDDLE }), art({ index: 3, extent: { ...ART, x: 600 } }), paper(4, WHITE));
    const sheets = imagesOf(result).filter(({ name }) => name?.startsWith("종이"));
    expect(sheets).toHaveLength(2);
    for (const { x, width, maskSrc, groupId } of sheets) {
      expect([x, width, maskSrc]).toEqual([480, 40, undefined]);
      expect(result.groups.find(({ id }) => id === groupId)?.compositePath).toHaveLength(1);
    }
  });

  it("마스크는 결을 자르고, 클리핑한 결은 기준에 잇는다", async () => {
    const mask = { extent: { x: 0, y: 0, width: 400, height: 800 }, defaultValue: 0, values: new Uint8Array(400 * 800).fill(255), storedBlocks: 1, enabled: true };
    const masked = await convert(grain({ mask }), paper(1, WHITE));
    const [bright] = imagesOf(masked).filter(({ name }) => name === "종이 밝은 결");
    expect([200, 450].map((x) => shownAt(masked.pictureOf(bright!.maskSrc), x, 100))).toEqual([255, 0]);

    const clipped = await convert(grain({ clipBase: 1 }), art({ index: 1 }), paper(2, WHITE));
    expect(imagesOf(clipped).map(({ name, clipBelow }) => [name, clipBelow])).toEqual([["그림", undefined], ["종이 어두운 결", true], ["종이 밝은 결", true]]);
  });

  it("한쪽 결만 있으면 이미지 하나만, 결이 없으면 아무것도 놓지 않는다", async () => {
    const even = (level: number): ClipLayer => grain({ pixels: flat(level, GRAIN) });
    expect(imagesOf(await convert(even(77), paper(1, WHITE))).map(({ name }) => name)).toEqual(["종이 밝은 결"]);
    const blank = await convert(even(127), paper(1, WHITE));
    expect(blank.elements).toEqual([]);
    expect(blank.reasons).toEqual([NOTE_SPLIT, "오버레이 텍스처에 아래를 밝게 하거나 어둡게 할 결이 없어 가져오지 않았어요."]);
  });

  it("그림이 캔버스를 덮지 않으면 나머지는 투명한 곳처럼 어둡게 한다", async () => {
    const small = { x: 100, y: 100, width: 10, height: 10 };
    const result = await convert(grain({ extent: small, pixels: flat(77, small) }), paper(1, WHITE));
    const [dark, bright] = imagesOf(result);
    expect([pixelAt(result.pictureOf(dark!.src), 105, 105), pixelAt(result.pictureOf(dark!.src), 500, 500)]).toEqual([[0, 0, 0, 0], [191, 191, 191, 255]]);
    expect([pixelAt(result.pictureOf(bright!.src), 105, 105)[3], pixelAt(result.pictureOf(bright!.src), 500, 500)[3]]).toEqual([25, 0]);
  });

  it("레이어 컬러와 표현색 미리보기는 결의 값을 바꾸지 않는다", async () => {
    const previewColor = { mode: "monochrome", black: true, white: true, colorToAlpha: false, applyOpacity: false, imageThreshold: 128, alphaThreshold: 128 } as const;
    const sheetsOf = async (partial: Partial<ClipLayer>): Promise<readonly Encoded[]> => {
      const result = await convert(grain(partial), paper(1, WHITE));
      return imagesOf(result).map(({ src }) => result.pictureOf(src));
    };
    const red = { r: 200, g: 0, b: 0 };
    expect(await sheetsOf({ drawColorEnabled: true, drawColor: red, drawSubColor: red, previewColor })).toEqual(await sheetsOf({}));
  });

  it("톤을 함께 켜면 톤을 건 그림이 결이 된다", async () => {
    const effects = { ...clipToneEffects({ densitySource: 2, fixedDensity: 40 }).effects, enabled: ["tone", "texture-map"] as const, textureMap: clipTextureEffects().effects.textureMap };
    const result = await convert(grain({ effects }), paper(1, WHITE));
    // 점만 찍은 그림에서는 점이 옅고(짙은 정도 0) 사이가 짙다(255). 그래서 두 결이 서로의 자리를 채운다.
    const [dark, bright] = imagesOf(result).map(({ src }) => result.pictureOf(src).rgba.filter((_value, at) => at % 4 === 3));
    expect(new Set(dark)).toEqual(new Set([0, 255]));
    expect(dark!.every((value, at) => value === 0 === bright![at]! > 0)).toBe(true);
    expect(dark!.filter((value) => value > 0).length / dark!.length).toBeCloseTo(0.4, 1);
    expect(result.reasons).toEqual([NOTE_SPLIT]);
    // 그림의 색을 쓰는 톤은 점이 짙고 흰 사이가 옅다. 점은 짙은 정도(178과 88)만큼 채운다.
    const colored = await convert(grain({ effects: { ...effects, tone: clipToneEffects({ densitySource: 0 }).effects.tone } }), paper(1, WHITE));
    const [shadow] = imagesOf(colored).map(({ src }) => colored.pictureOf(src).rgba.filter((_value, at) => at % 4 === 3));
    expect(shadow!.filter((value) => value > 0).length / shadow!.length).toBeCloseTo(1 - (178 + 88) / 255 / 2, 1);
  });

  it("채움과 벡터도 원본 해상도로 칠해 결로 쓴다", async () => {
    const gradient = { version: 2, stops: [], blendMethod: 0, luminanceCorrection: null, shape: null, solidFill: { r: 77, g: 77, b: 77 }, dither: false } as const;
    const fill = await convert(clipLayer({ index: 0, kind: "fill", name: "종이", gradient, ...clipTextureEffects() }), paper(1, WHITE));
    expect(imagesOf(fill).map(({ name, width, height }) => [name, width, height])).toEqual([["종이 밝은 결", 1000, 800]]);
    const vector = await convert(
      clipLayer({ index: 0, kind: "vector", name: "선", vector: { vectorType: 0, source: "index", lists: [clipVectorList("stroke", [clipStroke([{ x: 100, y: 100 }, { x: 160, y: 100 }])])], listsTruncated: false }, ...clipTextureEffects() }),
      paper(1, WHITE),
    );
    expect(imagesOf(vector).map(({ name }) => name)).toEqual(["선 어두운 결", "선 밝은 결"]);
  });

  it("다른 레이어를 자르는 기준이 되면 아무것도 덮지 않은 것으로 본다", async () => {
    const result = await convert(art({ clipBase: 1 }), grain({ index: 1 }), paper(2, WHITE));
    const [cut] = imagesOf(result).filter(({ name }) => name === "그림");
    expect(cut!.clipBelow).toBeUndefined();
    expect(new Set(result.pictureOf(cut!.maskSrc).rgba.filter((_value, at) => at % 4 === 3))).toEqual(new Set([0]));
  });

  it("옮기지 못하는 결은 숨긴 이미지로 남긴다", async () => {
    const still = { center: { x: 0, y: 0 }, position: { x: 0, y: 0 }, scaleX: 1, scaleY: 1, rotationDegrees: 0 };
    const result = await convert(grain({ transform: still }), paper(1, WHITE));
    expect(imagesOf(result).map(({ name, hidden, blendMode }) => [name, hidden, blendMode])).toEqual([["종이", true, undefined]]);
    expect(result.reasons).toContain("오버레이 텍스처 효과를 옮기지 못했어요. 원본에서는 보이지 않는 그림이라 아래를 가리지 않게 숨겨 두었어요.");
  });
});
