/** 폴더의 마스크·클리핑·불투명도·합성 모드와 클리핑 묶음이 요소와 합성 폴더에 나뉘어 적히는지 변환기 전체로 확인한다. */
import { describe, expect, it } from "vitest";
import type { ClipLayer, ClipVectorContent, ClipVectorObject } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-document-types";
import type { DrawEl, El, ImageEl } from "../studio-element-model";
import { convertClipDocumentToStudioElements, type StudioClipConvertResult } from "./clip-convert";
import {
  CLIP_DEEP_GROUND,
  clipBalloon,
  clipBox,
  clipBrushStyle,
  clipCompositePathOf,
  clipDocument,
  clipFillStyle,
  clipIds,
  clipLayer,
  clipStroke,
  clipTextGroup,
  clipVectorList,
  clipWithinDeepFolders,
} from "./clip-convert-test-kit";

const STYLES = { brushStyles: new Map([[1, clipBrushStyle()]]), fillStyles: new Map([[1, clipFillStyle()]]) };
const WIDTH = 8;
const EXTENT = { x: 0, y: 0, width: WIDTH, height: 1 };

/** 알파를 0~9로 줄인 글자(9가 255)로 돌려주는 인코더. */
const encodeAlpha = async (rgba: Uint8Array, width: number, height: number): Promise<string> =>
  `${width}x${height}:${Array.from({ length: Math.min(16, width * height) }, (_value, index) => Math.round(rgba[index * 4 + 3]! / 28.4)).join("")}`;

/** 캔버스(1,000px)와 같은 너비의 페이지로 옮긴다. */
const convert = (layers: readonly ClipLayer[]): Promise<StudioClipConvertResult> =>
  convertClipDocumentToStudioElements(clipDocument(layers, STYLES), { canvasWidth: 1000, createId: clipIds(), mediaByLayerIndex: new Map(), encodeRgba: encodeAlpha });
/** 더 합칠 수 없을 만큼 깊은 곳에서 옮긴다. 폴더마다 깔아 둔 그림은 결과에서 뺀다. */
const convertDeep = async (layers: readonly ClipLayer[]): Promise<StudioClipConvertResult> => {
  const result = await convert(clipWithinDeepFolders(layers));
  return { ...result, elements: result.elements.filter(({ name }) => name !== CLIP_DEEP_GROUND) };
};

/** `from`부터 `to` 앞까지 불투명한 래스터. */
const bar = (index: number, from: number, to: number, partial: Partial<ClipLayer> = {}): ClipLayer => {
  const pixels = Uint8Array.from({ length: WIDTH * 4 }, (_value, at) => (at % 4 === 3 && at >> 2 >= from && at >> 2 < to ? 255 : 0));
  return clipLayer({ index, kind: "raster", extent: EXTENT, pixels, storedBlocks: 1, ...partial });
};
const maskOf = (from: number, to: number): NonNullable<ClipLayer["mask"]> =>
  ({ extent: { x: from, y: 0, width: to - from, height: 1 }, defaultValue: 0, values: new Uint8Array(to - from).fill(255), storedBlocks: 1, enabled: true });
const onto = (clipBase: number | null): Partial<ClipLayer> => ({ clipToBelow: true, clipBase });
const vectorContent = (strokes: readonly ClipVectorObject[]): ClipVectorContent => ({ vectorType: 0, source: "index", lists: [clipVectorList("stroke", strokes)], listsTruncated: false });
const line = (y: number, length = 100): ClipVectorObject => clipStroke([{ x: 0, y }, { x: length, y }], 1);
const adjustment = (index: number, partial: Partial<ClipLayer> = {}): ClipLayer =>
  clipLayer({ index, kind: "adjustment", adjustment: { typeCode: 4, kind: "hue-saturation-value", settings: null, parameters: { kind: "hue-saturation-value", hue: 10, saturation: 0, value: 0 } }, ...partial });

/** 요소마다 이름, Studio 클리핑 여부, 마스크. 뒤에 놓인 것부터 온다. */
const summary = ({ elements }: StudioClipConvertResult): readonly (readonly [string | undefined, boolean, string | undefined])[] =>
  elements.map((element: El) => [element.name, element.clipBelow === true, (element as ImageEl).maskSrc]);
/** 요소마다, 든 그룹의 합성 폴더. */
const paths = (result: StudioClipConvertResult) => result.elements.map((element) => clipCompositePathOf(result, element));
const reasons = ({ skipped }: StudioClipConvertResult): readonly string[] => skipped.map(({ reason }) => reason);

describe("클리핑된 레이어", () => {
  it("기준이 이미지 하나면 묶음 전체를 Studio의 클리핑으로 옮긴다", async () => {
    const result = await convert([bar(0, 0, 8, onto(2)), bar(1, 0, 8, onto(2)), bar(2, 2, 6)]);
    expect(summary(result)).toEqual([["레이어 3", false, undefined], ["레이어 2", true, undefined], ["레이어 1", true, undefined]]);
    expect(reasons(result)).toEqual([]);
  });

  it("기준이 폴더면 폴더를 한 장으로 합쳐 기준으로 삼는다. 빈 폴더에 클리핑되면 보이지 않는다", async () => {
    const folder = clipLayer({ index: 1, kind: "folder" });
    const layers = [bar(0, 0, 8, onto(1)), folder, bar(2, 0, 2, { parentIndex: 1 }), bar(3, 5, 7, { parentIndex: 1 })];
    const result = await convert(layers);
    expect(summary(result)).toEqual([["레이어 4", false, undefined], ["레이어 3", false, undefined], ["레이어 1", true, undefined]]);
    expect(paths(result)).toEqual([[{}], [{}], []]);
    // 더 합칠 수 없으면 폴더가 덮는 모양을 마스크로 적는다.
    expect(summary(await convertDeep(layers))).toEqual([["레이어 4", false, undefined], ["레이어 3", false, undefined], ["레이어 1", false, "8x1:99000990"]]);
    expect(summary(await convert([bar(0, 0, 8, onto(1)), folder]))).toEqual([["레이어 1", false, "1x1:0"]]);
  });

  it("폴더에서 요소가 하나만 나오면 합치지 않고 그 요소를 기준으로 삼는다. 숨은 것까지 세어 여럿이면 합친다", async () => {
    const run = (partial: Partial<ClipLayer>) => convert([bar(0, 0, 8, onto(1)), clipLayer({ index: 1, kind: "folder" }), bar(2, 0, 2, { parentIndex: 1 }), bar(3, 5, 7, { parentIndex: 1, ...partial })]);
    const one = await run({ storedBlocks: 0, pixels: null });
    expect(summary(one)).toEqual([["레이어 3", false, undefined], ["레이어 1", true, undefined]]);
    expect(paths(one)).toEqual([[], []]);
    // 숨은 요소를 켜도 기준이 그대로여야 한다.
    const hidden = await run({ visible: false });
    expect(summary(hidden)).toEqual([["레이어 4", false, undefined], ["레이어 3", false, undefined], ["레이어 1", true, undefined]]);
    expect(paths(hidden)).toEqual([[{}], [{}], []]);
  });

  const reachOf = ({ points }: DrawEl): readonly [number, number] => {
    const xs = points.filter((_value, index) => index % 2 === 0);
    return [Math.min(...xs), Math.max(...xs)];
  };

  it("획이 여럿인 레이어가 끼어도 묶음을 이어 가고, 획을 자르지 않는다", async () => {
    const vector = clipLayer({ index: 1, kind: "vector", vector: vectorContent([line(0), line(0)]), ...onto(3) });
    const result = await convert([bar(0, 0, 8, onto(3)), vector, bar(2, 0, 8, onto(3)), bar(3, 2, 6)]);
    expect(summary(result)).toEqual([
      ["레이어 4", false, undefined],
      ["레이어 3", true, undefined],
      ["레이어 2", true, undefined],
      ["레이어 2", true, undefined],
      ["레이어 1", true, undefined],
    ]);
    expect((result.elements.slice(2, 4) as readonly DrawEl[]).map(reachOf)).toEqual([[0, 100], [0, 100]]);
  });

  it("그릴 것이 없는 레이어가 끼어도 묶음을 이어 간다", async () => {
    const empty = clipLayer({ index: 1, kind: "vector", vector: vectorContent([]), ...onto(2) });
    expect(summary(await convert([bar(0, 0, 8, onto(2)), empty, bar(2, 2, 6)]))).toEqual([["레이어 3", false, undefined], ["레이어 1", true, undefined]]);
  });

  it("기준을 한 장으로 합칠 수 없으면 획은 기준이 덮은 곳만 남기고 이미지는 마스크로 적는다", async () => {
    const vector = clipLayer({ index: 1, kind: "vector", vector: vectorContent([line(0), line(0)]), ...onto(2) });
    const result = await convertDeep([bar(0, 0, 8, onto(2)), vector, clipLayer({ index: 2, kind: "folder" }), bar(3, 2, 4, { parentIndex: 2 }), bar(4, 4, 6, { parentIndex: 2 })]);
    expect(summary(result).slice(2)).toEqual([["레이어 2", false, undefined], ["레이어 2", false, undefined], ["레이어 1", false, "8x1:00999900"]]);
    for (const [left, right] of (result.elements.slice(2, 4) as readonly DrawEl[]).map(reachOf)) {
      expect(left).toBeGreaterThan(1.9);
      expect(right).toBeLessThan(6.1);
    }
  });

  it("컷이나 보정이 사이에 놓이면 Studio의 클리핑으로 잇지 않는다", async () => {
    const frame = clipLayer({ index: 1, kind: "frame-folder", vector: { vectorType: 3, source: "index", lists: [clipVectorList("balloon", [clipBalloon(clipBox(0, 0, 90, 90), 0x10)])], listsTruncated: false }, ...onto(2) });
    expect(summary(await convert([bar(0, 0, 8, onto(2)), frame, bar(2, 2, 6)])).at(-1)).toEqual(["레이어 1", false, "8x1:00999900"]);
    const between = await convert([bar(0, 0, 8, onto(3)), adjustment(1, onto(3)), bar(2, 0, 8, onto(3)), bar(3, 2, 6)]);
    expect(summary(between).at(-1)).toEqual(["레이어 1", false, "8x1:00999900"]);
  });

  it("기준이 숨으면 함께 숨기고, 기준을 찾지 못하면 자르지 않는다", async () => {
    const hidden = await convert([bar(0, 0, 8, onto(1)), bar(1, 2, 6, { visible: false })]);
    expect(hidden.elements.map((element) => element.hidden)).toEqual([true, true]);
    // 기준을 켜면 클리핑도 함께 살아나야 하므로, 숨은 기준에도 Studio의 클리핑으로 잇는다.
    expect(summary(hidden)).toEqual([["레이어 2", false, undefined], ["레이어 1", true, undefined]]);
    const free = await convert([bar(0, 0, 8, onto(null)), bar(1, 2, 6)]);
    expect(summary(free)).toEqual([["레이어 2", false, undefined], ["레이어 1", false, undefined]]);
    expect(free.elements.map((element) => element.hidden)).toEqual([undefined, undefined]);
  });

  it("기준의 모양을 알 수 없으면 자르지 않고 알린다", async () => {
    const result = await convert([bar(0, 0, 8, onto(1)), clipLayer({ index: 1, kind: "text", text: { groups: [], truncated: false } as never })]);
    expect(summary(result)).toEqual([["레이어 1", false, undefined]]);
    expect(reasons(result)).toContain("클리핑의 기준이 된 레이어의 모양을 알 수 없어 자르지 않고 가져왔어요.");
  });

  it("Studio의 클리핑으로 옮긴 벡터도 자신의 마스크로는 자른다", async () => {
    const holed = { extent: EXTENT, defaultValue: 255, values: Uint8Array.of(255, 255, 255, 0, 0, 255, 255, 255), storedBlocks: 1, enabled: true };
    const vector = clipLayer({ index: 0, kind: "vector", vector: vectorContent([line(0)]), mask: holed, ...onto(1) });
    // 가운데가 가려져 둘로 나뉜다. 기준(1~7)으로는 자르지 않는다.
    const split = await convert([vector, bar(1, 1, 7)]);
    expect(summary(split)).toEqual([["레이어 2", false, undefined], ["레이어 1", true, undefined], ["레이어 1", true, undefined]]);
    const [left, right] = (split.elements.slice(1) as readonly DrawEl[]).map(reachOf);
    expect(left?.[0]).toBe(0);
    expect(right?.[1]).toBe(100);
  });

  it("기준의 합성 모드는 Studio의 클리핑으로 이은 획에 다시 걸지 않고, 잇지 못해 따로 얹는 획만 나눠 받는다", async () => {
    const vector = clipLayer({ index: 0, kind: "vector", vector: vectorContent([line(0)]), ...onto(1) });
    const strokeOf = ({ elements }: StudioClipConvertResult) => {
      const { blendMode, clipBelow } = elements.at(-1) as DrawEl;
      return { blendMode, clipBelow };
    };
    const subtract = { compositeMode: "subtract" } as const;
    expect(strokeOf(await convert([vector, bar(1, 0, 8, subtract)]))).toEqual({ blendMode: undefined, clipBelow: true });
    const folder = [vector, clipLayer({ index: 1, kind: "folder", ...subtract }), bar(2, 0, 8, { parentIndex: 1 })];
    expect(strokeOf(await convert(folder))).toEqual({ blendMode: undefined, clipBelow: true });
    // 폴더에서 요소가 여럿 나오면 한 장으로 합쳐 자른다.
    const many = [...folder, bar(3, 0, 8, { parentIndex: 1 })];
    const composed = await convert(many);
    expect(strokeOf(composed)).toEqual({ blendMode: undefined, clipBelow: true });
    expect(paths(composed)).toEqual([[{ blendMode: "subtract" }], [{ blendMode: "subtract" }], []]);
    expect(strokeOf(await convert(clipWithinDeepFolders(many)))).toEqual({ blendMode: "subtract", clipBelow: undefined });
  });

  it("보이는 것이 없는 기준에는 잇지 않는다. Studio는 기준이 숨으면 자르지 않고 보여 준다", async () => {
    // 폴더는 켜져 있지만 안에 든 것은 모두 보이지 않는다.
    const folder = clipLayer({ index: 1, kind: "folder" });
    const off = { parentIndex: 1, visible: false };
    const run = async (...inside: readonly ClipLayer[]) => summary(await convert([bar(0, 0, 8, onto(1)), folder, ...inside])).at(-1);
    expect(await run(bar(2, 0, 2, off), bar(3, 5, 7, off))).toEqual(["레이어 1", false, "1x1:0"]);
    expect(await run(bar(2, 0, 2, off))).toEqual(["레이어 1", false, "1x1:0"]);
    // 안쪽 폴더의 숨김은 요소가 아니라 그룹에 적힌다.
    expect(await run(clipLayer({ index: 2, kind: "folder", ...off }), bar(3, 0, 2, { parentIndex: 2 }))).toEqual(["레이어 1", false, "1x1:0"]);
    // 모두 가려진 글자는 숨겨 둔다. 글자는 요소가 여럿 나올 수 있어 폴더를 한 장으로 합치지만, 거기에도 보이는 것이 없다.
    const covered = clipLayer({ index: 2, kind: "text", text: { groups: [clipTextGroup("글")] }, mask: { ...maskOf(0, 1), values: Uint8Array.of(0) }, parentIndex: 1 });
    expect(await run(covered)).toEqual(["레이어 1", false, "1x1:0"]);
  });

  it("아무것도 나오지 않은 합성 폴더는 묶음에 놓은 것으로 세지 않는다", async () => {
    const empty = { kind: "vector", vector: vectorContent([]), parentIndex: 1 } as const;
    const result = await convert([adjustment(0, onto(4)), clipLayer({ index: 1, kind: "folder", opacity: 0.5, ...onto(4) }), clipLayer({ index: 2, ...empty }), clipLayer({ index: 3, ...empty }), bar(4, 2, 6)]);
    expect(result.elements.map(({ name }) => name)).toEqual(["레이어 5", "레이어 1"]);
    expect(result.elements[1]).toMatchObject({ clipToBelow: true, clipBelow: true });
  });
});

describe("폴더가 가리는 레이어", () => {
  const FOLDER_NOTE = "폴더의 마스크와 클리핑은 폴더에 남지 않고, 안에 든 이미지마다 마스크로 나눠 적었어요.";

  it("폴더의 마스크를 안의 이미지마다 적고, 레이어 자신의 마스크와 곱한다", async () => {
    const inside = { parentIndex: 0 };
    const result = await convert([
      clipLayer({ index: 0, kind: "folder", mask: maskOf(1, 5) }),
      bar(1, 0, 8, inside),
      bar(2, 0, 8, { ...inside, mask: maskOf(3, 8) }),
      bar(3, 0, 8),
    ]);
    expect(summary(result)).toEqual([["레이어 4", false, undefined], ["레이어 3", false, "8x1:00099000"], ["레이어 2", false, "8x1:09999000"]]);
    expect(reasons(result)).toEqual([FOLDER_NOTE]);
  });

  it("Studio의 클리핑으로 자른 레이어에는 폴더의 마스크를 다시 적지 않는다", async () => {
    const inside = { parentIndex: 0 };
    const result = await convert([clipLayer({ index: 0, kind: "folder", mask: maskOf(1, 5) }), bar(1, 0, 8, { ...inside, ...onto(2), mask: maskOf(0, 4) }), bar(2, 2, 8, inside)]);
    // 기준이 이미 폴더의 마스크로 잘렸다. 레이어 자신의 마스크만 적는다.
    expect(summary(result)).toEqual([["레이어 3", false, "8x1:09999000"], ["레이어 2", true, "8x1:99990000"]]);
  });

  it("클리핑된 폴더는 한 장으로 합쳐 기준에 잇는다. 합칠 수 없으면 안의 레이어를 모두 기준의 모양으로 자른다", async () => {
    const inside = { parentIndex: 0 };
    const vector = clipLayer({ index: 2, kind: "vector", vector: vectorContent([line(0)]), ...inside });
    const layers = [clipLayer({ index: 0, kind: "folder", opacity: 0.4, ...onto(3) }), bar(1, 0, 8, inside), vector, bar(3, 2, 6)];
    const result = await convert(layers);
    expect(summary(result)).toEqual([["레이어 4", false, undefined], ["레이어 3", false, undefined], ["레이어 2", false, undefined]]);
    expect(paths(result)).toEqual([[], [{ opacity: 0.4, clipBelow: true }], [{ opacity: 0.4, clipBelow: true }]]);
    expect(Math.max(...(result.elements[1] as DrawEl).points)).toBe(100);
    expect(reasons(result)).toEqual([]);
    const deep = await convertDeep(layers);
    const [, stroke, image] = deep.elements;
    expect((image as ImageEl).maskSrc).toBe("8x1:00999900");
    expect(Math.max(...(stroke as DrawEl).points)).toBeLessThan(6.1);
    expect(reasons(deep)).toContain(FOLDER_NOTE);
    // 기준이 옅어도 폴더가 기준에 이어져 있으므로, 안의 레이어가 기준의 불투명도를 나눠 받지 않는다.
    expect(reasons(await convert([...layers.slice(0, 3), bar(3, 2, 6, { opacity: 0.5 })]))).toEqual([]);
  });

  it("컷 틀의 테두리도 바깥 폴더의 마스크로 자른다", async () => {
    const frame = clipLayer({
      index: 1, kind: "frame-folder", parentIndex: 0,
      vector: { vectorType: 3, source: "index", lists: [clipVectorList("balloon", [clipBalloon(clipBox(10, 10, 90, 50), 0x10)])], listsTruncated: false },
    });
    const mask = { extent: { x: 0, y: 0, width: 50, height: 100 }, defaultValue: 0, values: new Uint8Array(5000).fill(255), storedBlocks: 1, enabled: true };
    const { elements } = await convert([clipLayer({ index: 0, kind: "folder", mask }), frame]);
    const borders = elements.filter((element): element is DrawEl => element.type === "draw");
    expect(borders.length).toBeGreaterThan(0);
    for (const { points } of borders) expect(Math.max(...points.filter((_value, index) => index % 2 === 0))).toBeLessThan(50.5);
  });

  it("꺼 둔 마스크는 폴더의 마스크와 함께 적을 수 없다고 알린다", async () => {
    const own = { ...maskOf(3, 8), enabled: false };
    const alone = await convert([bar(0, 0, 8, { mask: own })]);
    expect(alone.elements[0]).toMatchObject({ maskSrc: "8x1:00099999", maskEnabled: false });
    const inside = await convert([clipLayer({ index: 0, kind: "folder", mask: maskOf(1, 5) }), bar(1, 0, 8, { parentIndex: 0, mask: own })]);
    expect(inside.elements[0]).toMatchObject({ maskSrc: "8x1:09999000" });
    expect((inside.elements[0] as ImageEl).maskEnabled).toBeUndefined();
    expect(reasons(inside)).toContain("꺼 둔 레이어 마스크는 폴더의 마스크나 클리핑과 함께 적을 수 없어 빼고 가져왔어요.");
  });
});

describe("폴더의 불투명도와 합성 모드", () => {
  const composites = ({ elements }: StudioClipConvertResult) => elements.map((element) => [element.name, element.opacity, (element as ImageEl).blendMode]);
  const SPREAD_NOTE = "폴더의 불투명도와 합성 모드는 안에 든 레이어마다 나눠 적용했어요. 레이어끼리 겹친 곳의 색이 원본과 다를 수 있어요.";

  it("보이는 레이어가 여럿이면 한 장으로 합쳐 폴더째 얹는다. 요소에는 자기 값만 남는다", async () => {
    const result = await convert([
      clipLayer({ index: 0, kind: "folder", opacity: 0.5, compositeMode: "multiply" }),
      bar(1, 0, 8, { parentIndex: 0, compositeMode: "screen" }),
      bar(2, 0, 8, { parentIndex: 0, opacity: 0.4 }),
    ]);
    expect(composites(result)).toEqual([["레이어 3", 0.4, undefined], ["레이어 2", undefined, "screen"]]);
    expect(paths(result)).toEqual([[{ blendMode: "multiply", opacity: 0.5 }], [{ blendMode: "multiply", opacity: 0.5 }]]);
    expect(reasons(result)).toEqual([]);
  });

  it("합치지 않으면 안의 레이어마다 곱하고, 보이는 레이어가 여럿일 때만 알린다", async () => {
    const folder = clipLayer({ index: 0, kind: "folder", opacity: 0.5, compositeMode: "multiply" });
    const one = await convert([folder, bar(1, 0, 8, { parentIndex: 0, opacity: 0.4 }), bar(2, 0, 8, { parentIndex: 0, visible: false })]);
    expect(composites(one)).toEqual([["레이어 3", 0.5, "multiply"], ["레이어 2", 0.2, "multiply"]]);
    expect(reasons(one)).toEqual([]);
    expect(paths(one)).toEqual([[], []]);
    const layers = [folder, bar(1, 0, 8, { parentIndex: 0, compositeMode: "screen" }), bar(2, 0, 8, { parentIndex: 0 })];
    const two = await convertDeep(layers);
    expect(composites(two)).toEqual([["레이어 3", 0.5, "multiply"], ["레이어 2", 0.5, "screen"]]);
    expect(reasons(two)).toEqual([SPREAD_NOTE]);
    expect(reasons(await convert([{ ...folder, effectiveVisible: false, visible: false }, bar(1, 0, 8, { parentIndex: 0 }), bar(2, 0, 8, { parentIndex: 0 })]))).toEqual([]);
  });

  it("Studio의 클리핑으로 자른 레이어는 폴더의 불투명도를 기준에서 물려받는다", async () => {
    const inside = { parentIndex: 0, opacity: 0.8 };
    const run = [clipLayer({ index: 0, kind: "folder", opacity: 0.5 }), bar(1, 0, 8, { ...inside, ...onto(3) }), bar(2, 0, 8, { ...inside, ...onto(3) })];
    const native = await convertDeep([...run, bar(3, 0, 8, inside)]);
    expect(composites(native)).toEqual([["레이어 4", 0.4, undefined], ["레이어 3", 0.8, undefined], ["레이어 2", 0.8, undefined]]);
    // 기준을 합칠 수 없으면 마스크로 자르므로 폴더의 불투명도를 직접 곱한다.
    const base = [clipLayer({ index: 3, kind: "folder", ...inside }), bar(4, 0, 8, { parentIndex: 3 }), bar(5, 0, 8, { parentIndex: 3 })];
    const baked = await convertDeep([...run, ...base]);
    expect(composites(baked)).toEqual([["레이어 6", 0.4, undefined], ["레이어 5", 0.4, undefined], ["레이어 3", 0.4, undefined], ["레이어 2", 0.4, undefined]]);
    // 합칠 수 있으면 폴더와 기준이 저마다 자기 불투명도를 지닌다.
    const composed = await convert([...run, ...base]);
    expect(composites(composed)).toEqual([["레이어 6", undefined, undefined], ["레이어 5", undefined, undefined], ["레이어 3", 0.8, undefined], ["레이어 2", 0.8, undefined]]);
    expect(paths(composed)).toEqual([[{ opacity: 0.5 }, { opacity: 0.8 }], [{ opacity: 0.5 }, { opacity: 0.8 }], [{ opacity: 0.5 }], [{ opacity: 0.5 }]]);
  });

  it("Studio의 클리핑으로 이은 레이어는 기준의 합성 모드를 다시 적지 않는다. 화면이 묶음째 기준의 합성 모드로 얹는다", async () => {
    const result = await convert([bar(0, 0, 8, onto(1)), bar(1, 0, 8, { compositeMode: "overlay", opacity: 0.5 })]);
    expect(composites(result)).toEqual([["레이어 2", 0.5, "overlay"], ["레이어 1", undefined, undefined]]);
    expect(result.skipped).toEqual([]);
  });

  it("불투명도나 합성 모드가 있는 기준에 클리핑한 레이어를 따로 얹으면 기준마다 한 번 알린다", async () => {
    const note = "이 레이어에 클리핑한 레이어를 하나로 합치지 않고 따로 얹었어요. 이 레이어의 불투명도나 합성 모드 때문에 겹친 곳의 색이 원본과 다를 수 있어요.";
    const layersOf = (base: Partial<ClipLayer>, top: Partial<ClipLayer> = {}): readonly ClipLayer[] => [
      bar(0, 0, 8, { ...onto(2), ...top }),
      bar(1, 0, 8, { ...onto(2), ...top }),
      clipLayer({ index: 2, kind: "folder", ...base }),
      bar(3, 0, 8, { parentIndex: 2 }),
      bar(4, 0, 8, { parentIndex: 2 }),
    ];
    const run = (...layers: Parameters<typeof layersOf>) => convertDeep(layersOf(...layers));
    const result = await run({ compositeMode: "overlay" });
    expect(composites(result)).toEqual([["레이어 5", undefined, "overlay"], ["레이어 4", undefined, "overlay"], ["레이어 2", undefined, "overlay"], ["레이어 1", undefined, "overlay"]]);
    expect(result.skipped.filter(({ kind }) => kind === "클리핑")).toEqual([{ layerName: "레이어 3", kind: "클리핑", reason: note }]);
    const composed = await convert(layersOf({ compositeMode: "overlay" }));
    expect(composites(composed)).toEqual([["레이어 5", undefined, undefined], ["레이어 4", undefined, undefined], ["레이어 2", undefined, undefined], ["레이어 1", undefined, undefined]]);
    expect(paths(composed)).toEqual([[{ blendMode: "overlay" }], [{ blendMode: "overlay" }], [], []]);
    expect(reasons(composed)).toEqual([]);
    expect(reasons(await run({ opacity: 0.5 }))).toContain(note);
    expect(reasons(await run({}))).not.toContain(note);
    expect(reasons(await run({ opacity: 0.5 }, { visible: false }))).not.toContain(note);
    expect(reasons(await run({ opacity: 0.5 }, { effectiveVisible: false }))).not.toContain(note);
    expect(reasons(await run({ opacity: 0.5 }, { timelineHidden: true }))).not.toContain(note);
  });

  it("한 장으로 합치는 레이어의 요소에도 컷과 투명 픽셀 잠금을 적는다. 숨김과 잠금은 그룹에 적는다", async () => {
    const strokes = { kind: "vector", vector: vectorContent([line(0), line(0)]), opacity: 0.5, transparencyLocked: true, editLocked: true } as const;
    const frame = clipLayer({ index: 0, kind: "frame-folder", vector: { vectorType: 3, source: "index", lists: [clipVectorList("balloon", [clipBalloon(clipBox(0, 0, 90, 90), 0)])], listsTruncated: false } });
    const result = await convert([frame, clipLayer({ index: 1, ...strokes, parentIndex: 0 }), clipLayer({ index: 2, ...strokes, visible: false, effectiveVisible: false })]);
    const panel = result.elements.find(({ type }) => type === "frame")!;
    const marksOf = (name: string) => result.elements.filter((element) => element.name === name).map(({ frameClipId, noClip, alphaLocked, hidden, locked }) => ({ frameClipId, noClip, alphaLocked, hidden, locked }));
    const plain = { alphaLocked: true, hidden: undefined, locked: undefined };
    expect(marksOf("레이어 2")).toEqual(new Array(2).fill({ ...plain, frameClipId: panel.id, noClip: undefined }));
    expect(marksOf("레이어 3")).toEqual(new Array(2).fill({ ...plain, frameClipId: undefined, noClip: true }));
    expect(result.groups.map(({ name, hidden, locked }) => [name, hidden === true, locked === true])).toEqual([["레이어 3", true, true], ["레이어 1", false, false], ["레이어 1 / 레이어 2", false, true]]);
  });

  it("Studio에 없는 폴더의 합성 모드는 받은 레이어마다 알린다", async () => {
    const result = await convert([clipLayer({ index: 0, kind: "folder", compositeMode: "glow-dodge" }), bar(1, 0, 8, { parentIndex: 0 })]);
    expect(composites(result)).toEqual([["레이어 2", undefined, "color-dodge"]]);
    expect(result.skipped).toEqual([{ layerName: "레이어 2", kind: "합성 모드", reason: "합성 모드(발광 닷지)는 Studio에 없어, 투명도와 불투명도를 색에 넣으면 결과가 같은 '색상 닷지'로 가져왔어요." }]);
  });

  it("보이는 밑그림 레이어는 내보낼 때 뺄지 고를 수 있다고 알린다", async () => {
    const note = "밑그림으로 표시해 가져왔어요. 내보낼 때 뺄지 함께 낼지 고를 수 있어요.";
    expect(reasons(await convert([bar(0, 0, 8, { outputAttribute: 1 })]))).toEqual([note]);
    expect(reasons(await convert([bar(0, 0, 8, { outputAttribute: 1, visible: false, effectiveVisible: false })]))).toEqual([]);
    expect(reasons(await convert([bar(0, 0, 8, { outputAttribute: 3 })]))).toEqual([]);
  });

  it("밑그림 레이어와 밑그림 폴더에 든 레이어는 밑그림 역할로 가져와 한 번에 숨기고 뺄 수 있다", async () => {
    const result = await convert([
      clipLayer({ index: 0, kind: "folder", outputAttribute: 1 }), bar(1, 0, 8, { parentIndex: 0 }), bar(2, 0, 8, { outputAttribute: 1 }), bar(3, 0, 8),
    ]);
    expect(result.elements.map(({ name, layerRole }) => [name, layerRole])).toEqual([["레이어 4", undefined], ["레이어 3", "rough"], ["레이어 2", "rough"]]);
  });
});

describe("색조 보정", () => {
  it("기준 바로 위의 보정은 Studio의 클리핑으로, 그 위의 보정은 기준의 모양을 마스크로 적는다", async () => {
    const result = await convert([adjustment(0, onto(3)), bar(1, 0, 8, onto(3)), adjustment(2, onto(3)), bar(3, 2, 6)]);
    const adjustments = result.elements.filter((element) => element.type === "adjustment");
    expect(adjustments.map((element) => [element.clipToBelow, element.clipBelow, element.maskSrc])).toEqual([
      [true, true, undefined],
      [false, undefined, "1000x800:0099990000000000"],
    ]);
    // 기준 바로 위의 보정은 묶음을 끊지 않는다.
    expect(summary(result)[2]).toEqual(["레이어 2", true, undefined]);
  });

  it("합성 모드가 걸린 폴더를 합칠 수 없으면 안의 보정을 폴더 밖에 두고, 폴더의 그림이 있는 곳에만 건다", async () => {
    const inside = { parentIndex: 0 };
    const result = await convertDeep([clipLayer({ index: 0, kind: "folder", compositeMode: "subtract" }), adjustment(1, inside), bar(2, 2, 6, inside), bar(3, 0, 8)]);
    const [, picture, element] = result.elements;
    const groupOf = (one: El | undefined): string | undefined => result.groups.find(({ id }) => id === one?.groupId)?.name.split(" / ").at(-1);
    expect([picture, element].map((one) => [one?.name, groupOf(one)])).toEqual([["레이어 3", "레이어 1"], ["레이어 2", "레이어 8"]]);
    expect(element).toMatchObject({ clipToBelow: false, maskSrc: "1000x800:0099990000000000" });
    expect(reasons(result)).toContain("아래에 있는 레이어에 모두 걸리도록 보정을 폴더 밖에 두었어요. 폴더를 숨기거나 옮겨도 이 보정은 따라가지 않아요.");
  });

  it("합성 폴더 안의 보정은 그 안에서 물려받은 불투명도까지 지닌다", async () => {
    // 통과 폴더의 보정이 폴더 밖의 레이어 5까지 바꾸므로, 바깥 폴더를 한 장으로 합친다.
    const passing = clipLayer({ index: 1, kind: "folder", passThrough: true, opacity: 0.5, parentIndex: 0 });
    const result = await convert([clipLayer({ index: 0, kind: "folder", opacity: 0.4 }), passing, adjustment(2, { parentIndex: 1, opacity: 0.8 }), bar(3, 0, 8, { parentIndex: 1 }), bar(4, 0, 8, { parentIndex: 0 })]);
    expect(result.elements.map(({ name, opacity }) => [name, opacity])).toEqual([["레이어 5", undefined], ["레이어 4", 0.5], ["레이어 3", 0.4]]);
    expect(paths(result)).toEqual(new Array(3).fill([{ opacity: 0.4 }]));
  });

  it("보정 자신의 마스크를 페이지 크기로 적는다", async () => {
    const [element] = (await convert([adjustment(0, { mask: maskOf(1, 3) })])).elements;
    expect(element).toMatchObject({ type: "adjustment", clipToBelow: false, maskSrc: "1000x800:0990000000000000" });
  });
});

it("오디오 레이어는 소리를 가져오지 않는다고 알린다", async () => {
  const result = await convert([clipLayer({ index: 0, kind: "audio", name: "효과음" })]);
  expect(result.elements).toEqual([]);
  expect(result.skipped).toEqual([{ layerName: "효과음", kind: "오디오", reason: "오디오 레이어의 소리는 가져오지 않았어요." }]);
});
