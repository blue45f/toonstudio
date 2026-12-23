/** 리본 브러시의 획이 레이어의 자리·색·마스크·클리핑을 따라 이미지 요소가 되는지 변환기 전체로 확인한다. */
import { describe, expect, it } from "vitest";
import type { ClipLayer } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-document-types";
import type { ClipVectorObject } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-vector-types";
import type { ImageEl } from "../studio-element-model";
import { convertClipDocumentToStudioElements, type StudioClipConvertResult } from "./clip-convert";
import {
  CLIP_DEEP_GROUND,
  clipBrushStyle,
  clipCompositePathOf,
  clipDocument,
  clipIds,
  clipLayer,
  clipRibbonStyle,
  clipStroke,
  clipTipImage,
  clipTipPictures,
  clipVectorList,
  clipWithinDeepFolders,
} from "./clip-convert-test-kit";

/** 1번은 펜, 2번은 리본이다. 그림은 폭 4, 길이 10의 검은 네모라, 반지름 2로 그으면 화소 하나가 캔버스 1px이다. */
const STYLES = { brushStyles: new Map([[1, clipBrushStyle()], [2, clipRibbonStyle()]]), brushPictures: clipTipPictures(clipTipImage(4, 10)) };
/** 화소를 그대로 적는 인코더. */
const encodePixels = async (rgba: Uint8Array, width: number, height: number): Promise<string> => `${width}x${height}:${[...rgba].join(",")}`;
const convert = (layers: readonly ClipLayer[], canvasWidth = 1000): Promise<StudioClipConvertResult> =>
  convertClipDocumentToStudioElements(clipDocument(layers, STYLES), { canvasWidth, createId: clipIds(), mediaByLayerIndex: new Map(), encodeRgba: encodePixels });

/** 캔버스의 (`x`, 0)에서 아래로 `length`px 가는 리본. 마지막 점 앞의 4px까지 그려진다. */
const ribbon = (x: number, length: number, overrides: Parameters<typeof clipStroke>[2] = {}) => clipStroke([{ x, y: 0 }, { x, y: length }], 2, { brushStyleId: 2, ...overrides });
const pen = (y: number) => clipStroke([{ x: 0, y }, { x: 100, y }], 2);
const vector = (index: number, objects: readonly ClipVectorObject[], partial: Partial<ClipLayer> = {}): ClipLayer =>
  clipLayer({ index, kind: "vector", vector: { vectorType: 0, source: "index", lists: [clipVectorList("stroke", objects)], listsTruncated: false }, ...partial });

const images = ({ elements }: StudioClipConvertResult): readonly ImageEl[] => elements.filter((element): element is ImageEl => element.type === "image");
/** 그림의 화소마다 알파. */
const alphasOf = ({ src }: ImageEl): readonly number[] => src.slice(src.indexOf(":") + 1).split(",").flatMap((value, index) => (index % 4 === 3 ? [Number(value)] : []));
const firstPixelOf = ({ src }: ImageEl): string => src.slice(src.indexOf(":") + 1).split(",").slice(0, 4).join(",");

describe("리본 브러시의 획", () => {
  it("획의 차례에 끼운 이미지가 되고, 레이어의 자리와 메타를 따른다", async () => {
    const placement = { ...clipLayer({ index: 0, kind: "vector" }).placement, layerOffsetX: 100, layerOffsetY: 60 };
    const result = await convert([vector(0, [pen(0), ribbon(50, 14, { opacity: 0.5 }), pen(9)], { name: "털", placement, opacity: 0.8, compositeMode: "multiply" })], 500);
    expect(result.elements.map(({ type }) => type)).toEqual(["draw", "image", "draw"]);
    // 이미지에는 획의 불투명도만 있다. 레이어의 불투명도와 합성 모드는 획을 모두 합친 한 장에 건다.
    expect(images(result)[0]).toMatchObject({ x: 74, y: 30, width: 2, height: 5, rotation: 0, name: "털", opacity: 0.5 });
    expect(result.elements.map((element) => [element.blendMode, clipCompositePathOf(result, element)])).toEqual(Array.from({ length: 3 }, () => [undefined, [{ blendMode: "multiply", opacity: 0.8 }]]));
    expect(result.summary.vector).toBe(3);
  });

  it("레이어 컬러와 모노크롬 표현색을 입힌다", async () => {
    const tinted = await convert([vector(0, [ribbon(50, 14)], { drawColorEnabled: true, drawColor: { r: 0, g: 0, b: 255 }, drawSubColor: { r: 255, g: 255, b: 255 } })]);
    expect(firstPixelOf(images(tinted)[0]!)).toBe("0,0,255,255");
    const edgesWith = async (expressionColor: ClipLayer["expressionColor"]): Promise<readonly number[]> => alphasOf(images(await convert([vector(0, [ribbon(50.5, 14)], { expressionColor })]))[0]!).slice(0, 5);
    expect(await edgesWith(null)).toEqual([128, 255, 255, 255, 128]);
    expect(await edgesWith({ index: 2, mode: "monochrome", black: true, white: true })).toEqual([255, 255, 255, 255, 0]);
  });

  it("마스크가 가린 화소는 투명하고, 모두 가려지면 가져오지 않는다", async () => {
    const mask = (left: number): NonNullable<ClipLayer["mask"]> => ({ extent: { x: left, y: 0, width: 100, height: 800 }, defaultValue: 0, values: new Uint8Array(100 * 800).fill(255), storedBlocks: 1, enabled: true });
    const [half] = images(await convert([vector(0, [ribbon(50, 14)], { mask: mask(50) })]));
    expect(alphasOf(half!).slice(0, 8)).toEqual([0, 0, 255, 255, 0, 0, 255, 255]);
    expect(images(await convert([vector(0, [ribbon(50, 14)], { mask: mask(200) })]))).toEqual([]);
  });

  it("리본 하나만 있는 레이어를 기준으로 삼은 클리핑은 Studio의 클리핑으로 남는다", async () => {
    const clipped = clipLayer({ index: 0, kind: "raster", clipToBelow: true, clipBase: 1, extent: { x: 0, y: 0, width: 1, height: 1 }, pixels: Uint8Array.of(255, 0, 0, 255), storedBlocks: 1 });
    const [base, above] = images(await convert([clipped, vector(1, [ribbon(50, 14)])]));
    expect([base?.clipBelow, above?.clipBelow, above?.src]).toEqual([undefined, true, "1x1:255,0,0,255"]);
  });

  it("묶는 획은 리본을 넘어 묶이지 않는다", async () => {
    const result = await convert(clipWithinDeepFolders([vector(0, [pen(0), pen(20), ribbon(50, 14, { opacity: 0.5 }), pen(40), pen(60)], { compositeMode: "multiply", opacity: 0.8 })]));
    const made = result.elements.filter(({ name }) => name !== CLIP_DEEP_GROUND);
    expect(made.map(({ type, opacity, blendMode }) => [type, opacity, blendMode])).toEqual([["draw", 0.8, "multiply"], ["image", 0.4, "multiply"], ["draw", 0.8, "multiply"]]);
  });
});
