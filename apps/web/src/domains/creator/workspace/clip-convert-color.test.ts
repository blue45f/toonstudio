/** 레이어 컬러와 표현색이 이미지·획·채움·글자의 색에 입혀지는지 변환기 전체로 확인한다. */
import { describe, expect, it } from "vitest";
import type { ClipLayer, ClipLayerGradient, ClipVectorContent } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-document-types";
import type { ClipPreviewColor } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-layer-color";
import type { DrawEl, El, ImageEl, TextEl } from "../studio-element-model";
import { convertClipDocumentToStudioElements, type StudioClipConvertResult } from "./clip-convert";
import {
  CLIP_DEEP_GROUND, clipBrushStyle, clipCompositePathOf, clipDocument, clipIds, clipLayer, clipStroke, clipTextGroup, clipVectorList, clipWithinDeepFolders,
} from "./clip-convert-test-kit";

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
    text: { groups: [clipTextGroup("글")] },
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

  it("Studio에 같은 모드가 있으면 레이어 컬러를 입힌 색 그대로 얹는다", async () => {
    const divide = { compositeMode: "divide", opacity: 0.5, ...TINT };
    const result = await convert([pair(0, divide), vector(1, divide), pair(2)]);

    expect(colors(result).slice(1)).toEqual([["#0000ff", undefined], "0,0,255,255,255,255,255,200"]);
    expect(blends(result)).toEqual([[undefined, undefined], ["divide", 0.5], ["divide", 0.5]]);
  });

  it("발광 닷지 레이어의 불투명도는 색에 넣고, 바깥 폴더의 불투명도만 요소에 남긴다", async () => {
    const glow = { compositeMode: "glow-dodge", opacity: 0.5 };
    // 합성 모드가 든 통과 폴더는 바탕과 섞여야 하므로 한 장으로 합치지 않는다.
    const folder = clipLayer({ index: 0, kind: "folder", opacity: 0.6, passThrough: true });
    const result = await convert([folder, pair(1, { ...glow, parentIndex: 0 }), pair(2, { parentIndex: 0 }), clipLayer({ index: 3, kind: "paper" })]);

    // 흰 화소는 255 × 200/255 × 0.5 = 100이 된다.
    expect(colors(result)).toEqual(["0,0,0,255,255,255,255,200", "0,0,0,255,100,100,100,255"]);
    expect(blends(result)).toEqual([[undefined, 0.6], ["color-dodge", 0.6]]);
  });

  it("용지가 없는 페이지에서는 먼저 그린 것이 있는 곳에서만 불투명도를 색에 넣는다", async () => {
    const [ground, glow] = colors(await convert([pair(0, { compositeMode: "glow-dodge", opacity: 0.5, pixels: Uint8Array.of(255, 255, 255, 200, 255, 255, 255, 200) }), pair(1, { pixels: Uint8Array.of(0, 0, 0, 255, 0, 0, 0, 0) })]));
    expect(ground).toBe("0,0,0,255,0,0,0,0");
    expect(glow).toBe("100,100,100,255,255,255,255,100");
  });

  describe("한 장으로 합치는 폴더의 발광 닷지", () => {
    const FOLDER = clipLayer({ index: 0, kind: "folder", opacity: 0.6 });
    const inside = { parentIndex: 0 };
    /** 왼쪽 화소만 있는 바닥. */
    const half = (index: number): ClipLayer => pair(index, { ...inside, pixels: Uint8Array.of(0, 0, 0, 255, 0, 0, 0, 0) });
    const glow = (index: number, partial: Partial<ClipLayer> = {}): ClipLayer =>
      pair(index, { ...inside, compositeMode: "glow-dodge", opacity: 0.5, pixels: Uint8Array.of(255, 255, 255, 200, 255, 255, 255, 200), ...partial });

    it("아래에 그린 것이 있는 곳만 불투명도를 색에 넣는다. 없는 곳에는 원래 색이 보인다", async () => {
      const result = await convert([FOLDER, glow(1), half(2)]);
      expect(colors(result)[1]).toBe("100,100,100,255,255,255,255,100");
      expect(blends(result)).toEqual([[undefined, undefined], ["color-dodge", undefined]]);
      expect(clipCompositePathOf(result, result.elements[1])).toEqual([{ opacity: 0.6 }]);
    });

    it("아래에 있는 획의 모양과 안쪽 폴더의 것도 센다. 위에 있거나 숨은 것은 세지 않는다", async () => {
      expect(colors(await convert([FOLDER, glow(1), vector(2, inside)]))[1]).toBe("100,100,100,255,100,100,100,255");
      const nested = await convert([FOLDER, glow(1), clipLayer({ index: 2, kind: "folder", ...inside }), pair(3, { parentIndex: 2, pixels: Uint8Array.of(0, 0, 0, 0, 0, 0, 0, 255) }), half(4)]);
      expect(colors(nested).at(-1)).toBe("100,100,100,255,100,100,100,255");
      const above = await convert([FOLDER, vector(1, inside), glow(2), vector(3, { ...inside, visible: false }), half(4)]);
      expect(colors(above)[2]).toBe("100,100,100,255,255,255,255,100");
    });

    it("기준에 이은 레이어는 기준이 투명한 곳에 보이지 않으므로 모두 색에 넣는다", async () => {
      const result = await convert([FOLDER, glow(1, { clipToBelow: true, clipBase: 2 }), half(2), pair(3, inside)]);
      expect(colors(result).at(-1)).toBe("100,100,100,255,100,100,100,255");
      expect(result.elements.at(-1)?.clipBelow).toBe(true);
    });

    it("폴더가 다른 레이어를 자르는 기준이어도 폴더 안의 색은 똑같이 맞춘다", async () => {
      const over = pair(0, { clipToBelow: true, clipBase: 1 });
      const result = await convert([over, { ...FOLDER, index: 1 }, glow(2, { parentIndex: 1 }), { ...half(3), parentIndex: 1 }]);
      expect(colors(result)[1]).toBe("100,100,100,255,255,255,255,100");
      expect(result.elements.at(-1)?.clipBelow).toBe(true);
    });

    it("채움은 색이 하나라, 보이는 곳의 아래가 모두 차 있을 때만 불투명도를 색에 넣는다", async () => {
      const light = (index: number): ClipLayer => fill(index, { r: 255, g: 255, b: 255 }, { ...inside, compositeMode: "glow-dodge", opacity: 0.5 });
      const full = await convert([FOLDER, light(1), fill(2, { r: 0, g: 0, b: 0 }, inside)]);
      expect(colors(full)[1]).toEqual(["transparent", "#808080"]);
      expect(blends(full)[1]).toEqual(["color-dodge", undefined]);
      const partly = await convert([FOLDER, light(1), half(2)]);
      expect(colors(partly)[1]).toEqual(["transparent", "#ffffff"]);
      expect(blends(partly)[1]).toEqual(["color-dodge", 0.5]);
      // 비어 있는 곳을 채움의 마스크가 가리면 보이는 곳의 아래는 모두 차 있다.
      const mask = { extent: { x: 0, y: 0, width: 1, height: 1 }, defaultValue: 0, values: Uint8Array.of(255), storedBlocks: 1, enabled: true };
      const masked = await convert([FOLDER, { ...light(1), mask }, half(2)]);
      expect(blends(masked)[1]).toEqual(["color-dodge", undefined]);
    });

    it("다른 레이어를 자르는 폴더를 합칠 수 없어도, 기준에 이은 레이어는 폴더의 모양을 바꾸지 않으므로 불투명도를 색에 넣는다", async () => {
      const over = pair(0, { clipToBelow: true, clipBase: 1 });
      const layers = [over, clipLayer({ index: 1, kind: "folder" }), glow(2, { parentIndex: 1, clipToBelow: true, clipBase: 3 }), pair(3, { parentIndex: 1 }), pair(4)];
      const deep = await convert(clipWithinDeepFolders(layers));
      const result = { ...deep, elements: deep.elements.filter(({ name }) => name !== CLIP_DEEP_GROUND) };
      expect(result.elements.map(({ name, clipBelow }) => [name, clipBelow])).toEqual([["레이어 5", undefined], ["레이어 4", undefined], ["레이어 3", true], ["레이어 1", undefined]]);
      expect(colors(result)[2]).toBe("100,100,100,255,100,100,100,255");
    });
  });

  it("클리핑의 기준인 발광 닷지 레이어는 알파를 남긴다", async () => {
    const result = await convert([pair(0, { clipToBelow: true, clipBase: 1 }), pair(1, { compositeMode: "glow-dodge", opacity: 0.5 }), pair(2)]);

    expect(colors(result)[1]).toBe("0,0,0,255,255,255,255,200");
    expect(blends(result)[1]).toEqual(["color-dodge", 0.5]);
  });

  it("원본 화소는 바꾸지 않는다", async () => {
    const layer = pair(0, { compositeMode: "glow-dodge" });
    await convert([layer]);

    expect([...(layer.pixels ?? [])]).toEqual([0, 0, 0, 255, 255, 255, 255, 200]);
  });
});
