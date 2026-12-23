import { describe, expect, it } from "vitest";
import type { ClipAdjustmentParameters, ClipLayer } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-document-types";
import type { ClipRgb } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-layer-color";
import { convertClipDocumentToStudioElements, type StudioClipConvertResult } from "./clip-convert";
import { clipBalloon, clipBox, clipBrushStyle, clipDocument, clipFillStyle, clipIds, clipLayer, clipStroke, clipVectorList, stubEncoder } from "./clip-convert-test-kit";
import { findClipPaper, isClipPaperMixed, recolorsClipPaper } from "./clip-paper-convert";

const WHITE: ClipRgb = { r: 255, g: 255, b: 255 }, CREAM: ClipRgb = { r: 250, g: 240, b: 220 }, NEUTRAL = { r: 0, g: 0, b: 0 };
const FULL = 65_535;
const PLAIN = { inputBlack: 0, gamma: 0x7fff, inputWhite: FULL, outputBlack: 0, outputWhite: FULL };
const maskOf = (enabled: boolean): NonNullable<ClipLayer["mask"]> => ({ extent: { x: 0, y: 0, width: 1, height: 1 }, defaultValue: 0, values: Uint8Array.of(255), storedBlocks: 1, enabled });

const paper = (index: number, partial: Partial<ClipLayer> = {}): ClipLayer => clipLayer({ index, kind: "paper", name: "용지", ...partial });
const picture = (index: number, partial: Partial<ClipLayer> = {}): ClipLayer =>
  clipLayer({ index, kind: "raster", extent: { x: 0, y: 0, width: 4, height: 4 }, pixels: new Uint8Array(64).fill(200), storedBlocks: 1, ...partial });
const folder = (index: number, partial: Partial<ClipLayer> = {}): ClipLayer => clipLayer({ index, kind: "folder", ...partial });
const passing = (index: number, partial: Partial<ClipLayer> = {}): ClipLayer => folder(index, { passThrough: true, compositeMode: "pass-through", ...partial });
const correction = (index: number, parameters: ClipAdjustmentParameters, partial: Partial<ClipLayer> = {}): ClipLayer =>
  clipLayer({ index, kind: "adjustment", adjustment: { typeCode: 0, kind: parameters.kind, settings: null, parameters }, ...partial });
const invert = (index: number, partial: Partial<ClipLayer> = {}): ClipLayer => correction(index, { kind: "invert" }, partial);

describe("페이지의 배경이 되는 용지", () => {
  const colorOf = (layers: readonly ClipLayer[]): ClipRgb | undefined => findClipPaper(layers)?.color;

  it("맨 아래에 깔린 용지의 색을 쓴다. 색이 적히지 않았으면 흰색이다", () => {
    expect(colorOf([picture(0), paper(1, { drawColor: CREAM })])).toEqual(CREAM);
    expect(colorOf([paper(0)])).toEqual(WHITE);
    expect(colorOf([picture(0)])).toBeUndefined();
  });

  it("용지 아래에 있어도 숨었거나 그린 것이 없으면 세지 않고, 그린 것이 있으면 배경이 아니다", () => {
    const beneath: readonly ClipLayer[] = [picture(1, { visible: false, effectiveVisible: false }), picture(1, { storedBlocks: 0 }), folder(1), invert(1), paper(1, { visible: false, effectiveVisible: false })];
    for (const layer of beneath) expect(findClipPaper([paper(0, { drawColor: CREAM }), layer])?.layer.index, layer.kind).toBe(0);
    expect(findClipPaper([paper(0), picture(1)])).toBeNull();
    // 용지가 겹쳐 있으면 아래의 것이 배경이다.
    expect(findClipPaper([paper(0), paper(1)])?.layer.index).toBe(1);
  });

  it.each<readonly [string, Partial<ClipLayer>]>([
    ["숨은", { visible: false, effectiveVisible: false }],
    ["비치는", { opacity: 0.5 }],
    ["섞이는", { compositeMode: "multiply" }],
    ["마스크로 가린", { mask: maskOf(true) }],
  ])("%s 용지는 배경으로 옮기지 못한다", (_name, partial) => {
    expect(findClipPaper([paper(0, partial)])).toBeNull();
  });

  it("마스크를 껐으면 배경으로 옮기고, 폴더에 들었거나 클리핑됐으면 옮기지 못한다", () => {
    expect(findClipPaper([paper(0, { mask: maskOf(false) })])).not.toBeNull();
    expect(findClipPaper([folder(0), paper(1, { parentIndex: 0 })])).toBeNull();
    expect(findClipPaper([paper(0, { clipToBelow: true, clipBase: 1 }), picture(1, { storedBlocks: 0 })])).toBeNull();
  });
});

describe("용지의 색을 바꾸는 보정", () => {
  const recolors = (parameters: ClipAdjustmentParameters, drawColor: ClipRgb = WHITE, partial: Partial<ClipLayer> = {}): boolean => {
    const layers = [correction(0, parameters, partial), paper(1, { drawColor })], ground = findClipPaper(layers);
    if (ground === null) throw new Error("용지를 찾지 못했다.");
    return recolorsClipPaper(layers, ground, layers[0]!);
  };
  const levels = (master: Partial<typeof PLAIN>): ClipAdjustmentParameters => ({ kind: "levels", channels: [{ ...PLAIN, ...master }, PLAIN, PLAIN, PLAIN] });
  const curve = (end: number): ClipAdjustmentParameters => ({ kind: "tone-curve", curves: [[{ x: 0, y: 0 }, { x: 30_000, y: 20_000 }, { x: FULL, y: end }]] });

  it.each<readonly [string, ClipAdjustmentParameters, boolean]>([
    ["밝게", { kind: "brightness-contrast", brightness: 30, contrast: 0 }, false],
    ["어둡게", { kind: "brightness-contrast", brightness: -30, contrast: 0 }, true],
    ["가운데 밝기만 옮긴 레벨", levels({ gamma: 41_000 }), false],
    ["흰색을 낮춘 레벨", levels({ outputWhite: 50_000 }), true],
    ["끝을 둔 톤 커브", curve(FULL), false],
    ["끝을 내린 톤 커브", curve(50_000), true],
    ["색상만 돌리기", { kind: "hue-saturation-value", hue: 40, saturation: -30, value: 0 }, false],
    ["명도 내리기", { kind: "hue-saturation-value", hue: 0, saturation: 0, value: -20 }, true],
    ["중간 색을 옮긴 컬러 밸런스", { kind: "color-balance", preserveLuminosity: false, shadows: NEUTRAL, midtones: { r: 50, g: 0, b: -50 }, highlights: NEUTRAL }, false],
    ["포스터리제이션", { kind: "posterize", levels: 4 }, false],
    ["2값화", { kind: "threshold", threshold: 127 }, false],
    ["그레이스케일", { kind: "grayscale" }, false],
    ["계조 반전", { kind: "invert" }, true],
    // Studio 조정으로 옮기지 않는 보정이다.
    ["텍스처 맵", { kind: "texture-map" }, false],
  ])("흰 용지: %s", (_name, parameters, expected) => {
    expect(recolors(parameters)).toBe(expected);
  });

  it("색이 있는 용지는 흰 용지를 그대로 두는 보정에도 바뀐다", () => {
    expect(recolors({ kind: "hue-saturation-value", hue: 40, saturation: -30, value: 0 }, CREAM)).toBe(true);
    expect(recolors({ kind: "grayscale" }, CREAM)).toBe(true);
    expect(recolors(levels({}), CREAM)).toBe(false);
    // 한 단계까지는 옮기며 생기는 차이로 본다.
    expect(recolors(levels({ outputWhite: FULL - 257 }))).toBe(false);
    expect(recolors(levels({ outputWhite: FULL - 257 * 2 }))).toBe(true);
    // 빨강만 낮추는 레벨은 빨강이 든 용지만 바꾼다.
    const redOnly: ClipAdjustmentParameters = { kind: "levels", channels: [PLAIN, { ...PLAIN, outputWhite: 50_000 }, PLAIN, PLAIN] };
    expect(recolors(redOnly, { r: 100, g: 0, b: 0 })).toBe(true);
    expect(recolors(redOnly, { r: 0, g: 0, b: 100 })).toBe(false);
  });

  it("보정에 합성 모드가 있거나 값을 읽지 못했을 때", () => {
    expect(recolors({ kind: "grayscale" }, WHITE, { compositeMode: "difference" })).toBe(true);
    const unread = clipLayer({ index: 0, kind: "adjustment", adjustment: { typeCode: 99, kind: null, settings: null, parameters: null } });
    const ground = findClipPaper([unread, paper(1)]);
    expect(ground !== null && recolorsClipPaper([unread, paper(1)], ground, unread)).toBe(false);
  });
});

describe("용지와 섞이는 레이어", () => {
  const isMixed = (layers: readonly ClipLayer[]): boolean => {
    const ground = findClipPaper(layers);
    if (ground === null) throw new Error("용지를 찾지 못했다.");
    return isClipPaperMixed(layers, ground);
  };

  it.each<readonly [string, boolean]>([["normal", false], ["multiply", false], ["darken", false], ["linear-burn", false], ["darker-color", false], ["screen", true], ["overlay", true], ["color-burn", true], ["divide", true]])(
    "흰 용지에 얹은 %s", (compositeMode, expected) => { expect(isMixed([picture(0, { compositeMode }), paper(1)])).toBe(expected); },
  );

  it("색이 있는 용지에는 곱하기도 섞인다", () => {
    for (const drawColor of [CREAM, { ...WHITE, r: 240 }, { ...WHITE, g: 240 }, { ...WHITE, b: 240 }]) expect(isMixed([picture(0, { compositeMode: "multiply" }), paper(1, { drawColor })])).toBe(true);
    expect(isMixed([picture(0), paper(1, { drawColor: CREAM })])).toBe(false);
  });

  it("용지를 보는 레이어만 센다: 통과 폴더 안은 보고, 따로 합치는 폴더 안과 다른 레이어에 클리핑된 것은 보지 못한다", () => {
    const screen = { compositeMode: "screen" };
    expect(isMixed([passing(0), picture(1, { parentIndex: 0, ...screen }), paper(2)])).toBe(true);
    expect(isMixed([folder(0), picture(1, { parentIndex: 0, ...screen }), paper(2)])).toBe(false);
    expect(isMixed([folder(0, screen), picture(1, { parentIndex: 0 }), paper(2)])).toBe(true);
    expect(isMixed([picture(0, { ...screen, clipToBelow: true, clipBase: 1 }), picture(1), paper(2)])).toBe(false);
    expect(isMixed([picture(0, { ...screen, clipToBelow: true, clipBase: 1 }), paper(1)])).toBe(true);
    expect(isMixed([passing(0, { clipToBelow: true, clipBase: 2 }), picture(1, { parentIndex: 0, ...screen }), picture(2), paper(3)])).toBe(false);
    expect(isMixed([picture(0, { ...screen, visible: false, effectiveVisible: false }), paper(1)])).toBe(false);
    expect(isMixed([folder(0), invert(1, { parentIndex: 0 }), picture(2, { parentIndex: 0 }), paper(3)])).toBe(false);
    expect(isMixed([invert(0), paper(1)])).toBe(true);
  });
});

describe("용지가 든 원고의 변환", () => {
  const convert = (layers: readonly ClipLayer[]): Promise<StudioClipConvertResult> =>
    convertClipDocumentToStudioElements(clipDocument(layers, { brushStyles: new Map([[1, clipBrushStyle()]]), fillStyles: new Map([[1, clipFillStyle()]]) }), {
      canvasWidth: 500, createId: clipIds(), mediaByLayerIndex: new Map(), encodeRgba: stubEncoder,
    });

  it("섞이는 것이 없으면 배경의 색만 주고, 있으면 페이지를 덮는 잠긴 사각형도 준다", async () => {
    const plain = await convert([picture(0), paper(1, { drawColor: CREAM })]);
    expect(plain.paper).toEqual({ color: "#faf0dc", element: null });
    expect(plain.elements).toHaveLength(1);
    expect(plain.skipped).toEqual([]);
    const mixed = await convert([picture(0, { compositeMode: "screen" }), paper(1, { drawColor: CREAM, name: "크림색 종이" })]);
    expect(mixed.paper).toEqual({ color: "#faf0dc", element: { id: expect.any(String), type: "draw", kind: "rect", points: [0, 0, 500, 400], fill: "#faf0dc", stroke: "transparent", strokeWidth: 1, name: "크림색 종이", locked: true } });
    expect(mixed.elements.map(({ id }) => id)).not.toContain(mixed.paper?.element?.id);
    expect((await convert([picture(0)])).paper).toBeNull();
  });

  it("컷이 있는 원고의 사각형은 컷에 잘리지 않게 적는다", async () => {
    const panel = clipLayer({ index: 0, kind: "frame-folder", vector: { vectorType: 0, source: "index", lists: [clipVectorList("balloon", [clipBalloon(clipBox(100, 100, 300, 300), 0)])], listsTruncated: false } });
    const { paper: ground } = await convert([panel, picture(1, { parentIndex: 0 }), picture(2, { compositeMode: "screen" }), paper(3, { name: " " })]);
    expect(ground?.element).toMatchObject({ noClip: true, name: "용지" });
  });

  it("통과 폴더 안의 보정이 용지의 색을 바꾸면, 용지에 닿게 보정을 그룹 밖에 둔다", async () => {
    const stroke = clipLayer({ index: 2, kind: "vector", parentIndex: 0, vector: { vectorType: 0, source: "index", lists: [clipVectorList("stroke", [clipStroke([{ x: 10, y: 10 }, { x: 90, y: 90 }])])], listsTruncated: false } });
    const groupOf = async (parameters: ClipAdjustmentParameters): Promise<string | undefined> => {
      const { elements } = await convert([passing(0), correction(1, parameters, { parentIndex: 0 }), stroke, paper(3)]);
      return elements.find(({ type }) => type === "adjustment")?.groupId;
    };
    expect(await groupOf({ kind: "invert" })).toBeUndefined();
    expect(await groupOf({ kind: "grayscale" })).toBeDefined();
  });

  it("배경이 되지 못하는 용지는 같은 색의 사각형으로 제자리에 놓고, 숨긴 용지는 가져오지 않는다", async () => {
    const { paper: ground, elements, skipped } = await convert([picture(0), paper(1, { drawColor: CREAM, opacity: 0.5 }), picture(2)]);
    expect(ground).toBeNull();
    expect(elements.map(({ type }) => type)).toEqual(["image", "draw", "image"]);
    expect(elements[1]).toMatchObject({ kind: "rect", points: [0, 0, 500, 400], fill: "#faf0dc", opacity: 0.5, name: "용지" });
    expect(skipped).toEqual([]);
    const hidden = await convert([picture(0), paper(1, { visible: false, effectiveVisible: false })]);
    expect(hidden.paper).toBeNull();
    expect(hidden.elements).toHaveLength(1);
    expect(hidden.skipped).toEqual([{ layerName: "용지", kind: "용지", reason: "숨긴 용지는 가져오지 않았어요." }]);
  });

  it("용지의 레이어 컬러 자리에 적힌 색은 용지의 색일 뿐이라, 물들였다고 알리지 않는다", async () => {
    const { skipped } = await convert([paper(0, { drawColor: CREAM, drawColorEnabled: true })]);
    expect(skipped).toEqual([]);
  });
});
