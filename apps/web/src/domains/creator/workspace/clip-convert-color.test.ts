/** 레이어 컬러와 표현색이 이미지·획·채움·글자의 색에 입혀지는지 변환기 전체로 확인한다. */
import { describe, expect, it } from "vitest";
import type { ClipLayer, ClipLayerGradient, ClipVectorContent } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-document-types";
import type { ClipPreviewColor } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-layer-color";
import type { DrawEl, El, ImageEl, TextEl } from "../studio-element-model";
import { convertClipDocumentToStudioElements, type StudioClipConvertResult } from "./clip-convert";
import { clipBrushStyle, clipDocument, clipIds, clipLayer, clipStroke, clipVectorList } from "./clip-convert-test-kit";

const STYLES = { brushStyles: new Map([[1, clipBrushStyle()]]) };
const NOTE_FOLDER = "레이어 컬러는 폴더 안의 레이어에 입혀 가져왔어요. Studio에서는 끄거나 바꿀 수 없어요.";
const NOTE_LAYER = "레이어 컬러는 레이어에 입혀 가져왔어요. Studio에서는 끄거나 바꿀 수 없어요.";
const TINT: Partial<ClipLayer> = { drawColorEnabled: true, drawColor: { r: 0, g: 0, b: 255 }, drawSubColor: { r: 255, g: 255, b: 255 } };
const PREVIEW: ClipPreviewColor = { mode: "monochrome", black: true, white: true, colorToAlpha: false, applyOpacity: true, imageThreshold: 128, alphaThreshold: 128 };

/** 화소를 그대로 적는 인코더. */
const encodePixels = async (rgba: Uint8Array): Promise<string> => [...rgba].join(",");
const convert = (layers: readonly ClipLayer[]): Promise<StudioClipConvertResult> =>
  convertClipDocumentToStudioElements(clipDocument(layers, STYLES), { canvasWidth: 1000, createId: clipIds(), mediaByLayerIndex: new Map(), encodeRgba: encodePixels });

/** 검정 화소와 흰 화소가 나란한 그림. */
const pair = (index: number, partial: Partial<ClipLayer> = {}): ClipLayer =>
  clipLayer({ index, kind: "raster", extent: { x: 0, y: 0, width: 2, height: 1 }, pixels: Uint8Array.of(0, 0, 0, 255, 255, 255, 255, 200), storedBlocks: 1, ...partial });
const vector = (index: number, partial: Partial<ClipLayer> = {}): ClipLayer => {
  const content: ClipVectorContent = { vectorType: 0, source: "index", lists: [clipVectorList("stroke", [clipStroke([{ x: 0, y: 0 }, { x: 50, y: 0 }])])], listsTruncated: false };
  return clipLayer({ index, kind: "vector", vector: content, ...partial });
};
const fill = (index: number, color: ClipLayerGradient["solidFill"], partial: Partial<ClipLayer> = {}): ClipLayer =>
  clipLayer({ index, kind: "fill", gradient: { version: 2, stops: [], blendMethod: 0, luminanceCorrection: null, shape: null, solidFill: color, dither: false }, ...partial });
const text = (index: number, partial: Partial<ClipLayer> = {}): ClipLayer =>
  clipLayer({
    index,
    kind: "text",
    text: {
      groups: [{
        text: "글", textTruncated: false, fontSizePt: 10, fontName: "Pretendard", fontPostScriptName: null, bounds: { left: 0, top: 0, right: 9, bottom: 9 }, balloonIndex: 0,
        renderedOffscreenId: null, size: null, cornersCentipixels: null, records: [], layout: null, imageOrigin: null,
      }],
      groupsTruncated: false,
    } as unknown as ClipLayer["text"],
    ...partial,
  });

const colors = ({ elements }: StudioClipConvertResult): readonly unknown[] =>
  elements.map((element: El) => {
    if (element.type === "image") return (element as ImageEl).src;
    return element.type === "text" ? (element as TextEl).fill : [(element as DrawEl).stroke, (element as DrawEl).fill];
  });
const reasons = ({ skipped }: StudioClipConvertResult): readonly string[] => skipped.filter(({ kind }) => kind === "레이어 컬러").map(({ reason }) => reason);

describe("레이어 컬러", () => {
  it("폴더의 색을 안의 이미지·획·채움·글자에 입히고 한 번만 알린다", async () => {
    const inside = { parentIndex: 0 };
    const result = await convert([clipLayer({ index: 0, kind: "folder", ...TINT }), pair(1, inside), vector(2, inside), fill(3, { r: 0, g: 0, b: 0 }, inside), text(4, inside), pair(5)]);

    expect(colors(result)).toEqual([
      "0,0,0,255,255,255,255,200",
      "#0000ff",
      ["transparent", "#0000ff"],
      ["#0000ff", undefined],
      "0,0,255,255,255,255,255,200",
    ]);
    expect(reasons(result)).toEqual([NOTE_FOLDER]);
  });

  it("클리핑의 기준에 걸린 색은 클리핑된 레이어로 넘어가지 않는다", async () => {
    const result = await convert([pair(0, { clipToBelow: true, clipBase: 1 }), pair(1, TINT)]);

    expect(colors(result)).toEqual(["0,0,255,255,255,255,255,200", "0,0,0,255,255,255,255,200"]);
    expect(reasons(result)).toEqual([NOTE_LAYER]);
  });

  it("보이지 않는 레이어의 색은 알리지 않는다", async () => {
    expect(reasons(await convert([pair(0, { ...TINT, visible: false, effectiveVisible: false })]))).toEqual([]);
  });
});

describe("표현색", () => {
  it("흰색만 쓰는 모노크롬 벡터는 흰 선으로 그린다", async () => {
    const result = await convert([vector(0, { expressionColor: { mode: "monochrome", index: 2, black: false, white: true } })]);

    expect(colors(result)).toEqual([["#ffffff", undefined]]);
  });

  it("흑백 미리보기는 불투명도를 문턱에 쓰고, 요소의 불투명도로 다시 곱하지 않는다", async () => {
    // 알파 255 × 0.75 = 191은 문턱 160을 넘고, 200 × 0.75 = 150은 못 미쳐 지워진다.
    const layer = pair(0, { previewColor: { ...PREVIEW, alphaThreshold: 160 }, opacity: 0.75, opacityRaw: 192 });
    const [alone] = (await convert([layer])).elements as readonly ImageEl[];
    expect(alone?.src).toBe("0,0,0,255,255,255,255,0");
    expect(alone?.opacity).toBeUndefined();

    const folder = clipLayer({ index: 0, kind: "folder", opacity: 0.4 });
    const [inside] = (await convert([folder, { ...layer, index: 1, parentIndex: 0 }])).elements as readonly ImageEl[];
    expect(inside?.opacity).toBe(0.4);
  });
});

describe("합성 모드에 맞춘 색", () => {
  const blends = ({ elements }: StudioClipConvertResult): readonly (readonly [string | undefined, number | undefined])[] => elements.map(({ blendMode, opacity }) => [blendMode, opacity]);

  it("나누기 레이어는 레이어 컬러를 입힌 다음 색을 뒤집어 색상 닷지로 얹는다", async () => {
    const divide = { compositeMode: "divide", opacity: 0.5, ...TINT };
    const result = await convert([pair(0, divide), vector(1, divide), pair(2)]);

    expect(colors(result).slice(1)).toEqual([["#ffff00", undefined], "255,255,0,255,0,0,0,200"]);
    expect(blends(result)).toEqual([[undefined, undefined], ["color-dodge", 0.5], ["color-dodge", 0.5]]);
  });

  it("발광 닷지 레이어의 불투명도는 색에 넣고, 바깥 폴더의 불투명도만 요소에 남긴다", async () => {
    const glow = { compositeMode: "glow-dodge", opacity: 0.5 };
    const folder = clipLayer({ index: 0, kind: "folder", opacity: 0.6 });
    const result = await convert([folder, pair(1, { ...glow, parentIndex: 0 }), pair(2, { parentIndex: 0 })]);

    // 흰 화소는 255 × 200/255 × 0.5 = 100이 된다.
    expect(colors(result)).toEqual(["0,0,0,255,255,255,255,200", "0,0,0,255,100,100,100,255"]);
    expect(blends(result)).toEqual([[undefined, 0.6], ["color-dodge", 0.6]]);
  });

  it("클리핑의 기준인 발광 닷지 레이어는 알파를 남긴다", async () => {
    const result = await convert([pair(0, { clipToBelow: true, clipBase: 1 }), pair(1, { compositeMode: "glow-dodge", opacity: 0.5 }), pair(2)]);

    expect(colors(result)[1]).toBe("0,0,0,255,255,255,255,200");
    expect(blends(result)[1]).toEqual(["color-dodge", 0.5]);
  });

  it("원본 화소는 바꾸지 않는다", async () => {
    const layer = pair(0, { compositeMode: "divide" });
    await convert([layer]);

    expect([...(layer.pixels ?? [])]).toEqual([0, 0, 0, 255, 255, 255, 255, 200]);
  });
});
