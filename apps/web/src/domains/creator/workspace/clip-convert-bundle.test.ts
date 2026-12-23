import { describe, expect, it } from "vitest";
import type { ClipLayer } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-document-types";
import type { ClipVectorObject } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-vector-types";
import type { DrawEl } from "../studio-element-model";
import { convertClipDocumentToStudioElements, type StudioClipConvertResult } from "./clip-convert";
import {
  clipBrushStyle,
  clipCompositePathOf,
  clipDocument,
  clipIds,
  clipLayer,
  clipStroke,
  clipVectorList,
  clipWithinDeepFolders,
  stubEncoder,
} from "./clip-convert-test-kit";

const convert = (layers: readonly ClipLayer[]): Promise<StudioClipConvertResult> =>
  convertClipDocumentToStudioElements(clipDocument(layers, { brushStyles: new Map([[1, clipBrushStyle()]]) }), {
    canvasWidth: 1000,
    createId: clipIds(),
    mediaByLayerIndex: new Map(),
    encodeRgba: stubEncoder,
  });

const strokes = (count: number): readonly ClipVectorObject[] =>
  Array.from({ length: count }, (_value, index) => {
    const [x, y] = [20 + 24 * (index % 40), 10 + 14 * Math.floor(index / 40)];
    return clipStroke([{ x, y }, { x: x + 15, y }], 2);
  });
const vector = (index: number, objects: readonly ClipVectorObject[], partial: Partial<ClipLayer> = {}): ClipLayer =>
  clipLayer({ index, kind: "vector", vector: { vectorType: 0, source: "index", lists: [clipVectorList("stroke", objects)], listsTruncated: false }, ...partial });
const draws = ({ elements }: StudioClipConvertResult): readonly DrawEl[] => elements.filter((element): element is DrawEl => element.type === "draw");
const bundleNotes = ({ skipped }: StudioClipConvertResult): readonly string[] => skipped.map(({ reason }) => reason).filter((reason) => reason.includes("묶어 가져왔어요"));

/** 아래 레이어까지 이어지는 가로획과 세로획. 겹치는 곳이 있다. */
const CROSS = [clipStroke([{ x: 100, y: 200 }, { x: 300, y: 200 }], 4), clipStroke([{ x: 200, y: 100 }, { x: 200, y: 300 }], 4)];

describe("벡터 레이어의 획 묶기", () => {
  it("획이 적은 페이지에서는 획마다 요소 하나로 두어 하나씩 고칠 수 있다", async () => {
    const result = await convert([vector(0, strokes(1_000))]);
    expect(draws(result)).toHaveLength(1_000);
    expect(bundleNotes(result)).toEqual([]);
  });

  it("획이 많은 페이지에서는 묶고, 몇 개를 묶었는지 알린다", async () => {
    const result = await convert([vector(0, strokes(1_001))]);
    const made = draws(result);
    // 획 하나가 네 점이라 300점에는 75개가 들어간다.
    expect(made).toHaveLength(Math.ceil(1_001 / 75));
    expect(made.every(({ points }) => points.length <= 600)).toBe(true);
    expect(result.summary.vector).toBe(made.length);
    expect(bundleNotes(result)).toEqual(["색이 같은 획을 묶어 가져왔어요(획 1,001개 → 요소 14개). 묶인 획은 함께 움직이고 하나씩 고칠 수 없어요."]);
  });

  it("페이지의 획 수는 레이어를 모두 더해 센다", async () => {
    const result = await convert([vector(0, strokes(600), { name: "위" }), vector(1, strokes(500), { name: "아래" })]);
    expect(draws(result).map(({ name }) => name)).toEqual([...Array.from({ length: 7 }, () => "아래"), ...Array.from({ length: 8 }, () => "위")]);
  });

  it.each([
    { name: "불투명도가 낮은 레이어", partial: { opacity: 0.5, opacityRaw: 128 }, own: [{ opacity: 0.5 }] },
    { name: "섞는 레이어", partial: { compositeMode: "multiply" }, own: [{ blendMode: "multiply" }] },
    { name: "보통 레이어", partial: {}, own: [] },
  ] satisfies readonly { name: string; partial: Partial<ClipLayer>; own: readonly object[] }[])("$name: 겹친 곳이 두 번 칠해지지 않아야 하면 획을 한 장으로 합쳐 얹는다. 합칠 수 없으면 묶는다", async ({ partial, own }) => {
    const result = await convert([vector(0, CROSS, partial)]);
    expect(draws(result).map((element) => [element.opacity, element.blendMode])).toEqual([[undefined, undefined], [undefined, undefined]]);
    expect(draws(result).map((element) => clipCompositePathOf(result, element))).toEqual([own, own]);
    expect(bundleNotes(result)).toEqual([]);
    const deep = await convert(clipWithinDeepFolders([vector(0, CROSS, partial)]));
    expect(draws(deep)).toHaveLength(own.length === 0 ? 2 : 1);
    expect(draws(deep)[0]).toMatchObject(partial.compositeMode === undefined ? {} : { blendMode: "multiply" });
    expect(bundleNotes(deep)).toHaveLength(own.length);
  });

  it("불투명도가 낮은 폴더 안의 획도, 폴더를 합칠 수 없으면 묶는다", async () => {
    const layers = [clipLayer({ index: 0, kind: "folder", opacity: 0.5, opacityRaw: 128 }), vector(1, CROSS, { parentIndex: 0, depth: 1 })];
    expect(draws(await convert(layers))).toHaveLength(2);
    expect(draws(await convert(clipWithinDeepFolders(layers)))).toHaveLength(1);
  });

  it("한 장으로 합치는 레이어도 획이 많은 페이지에서는 묶는다", async () => {
    const result = await convert([vector(0, strokes(1_001), { opacity: 0.5 })]);
    expect(draws(result)).toHaveLength(Math.ceil(1_001 / 75));
    expect(clipCompositePathOf(result, draws(result)[0])).toEqual([{ opacity: 0.5 }]);
  });

  it("색이 번갈아 나오는 획은 겹치는 차례를 지키느라 묶지 않는다", async () => {
    const striped = strokes(1_001).map((stroke, index) => ({ ...stroke, mainColor: { r: index % 2 === 0 ? 0 : 255, g: 0, b: 0 } }));
    const result = await convert([vector(0, striped)]);
    expect(draws(result)).toHaveLength(1_001);
    expect(bundleNotes(result)).toEqual([]);
  });

  it("획이 여럿인 레이어는 한 장으로 합쳐 위 레이어를 자르는 기준이 된다. 합칠 수 없으면 요소 하나로 묶였을 때만 기준이 된다", async () => {
    const above = vector(0, [clipStroke([{ x: 150, y: 200 }, { x: 250, y: 200 }], 9)], { clipToBelow: true, clipBase: 1 });
    const result = await convert([above, vector(1, CROSS)]);
    expect(draws(result).map(({ clipBelow }) => clipBelow)).toEqual([undefined, undefined, true]);
    expect(draws(result).map((element) => clipCompositePathOf(result, element))).toEqual([[{}], [{}], []]);
    const native = await convert(clipWithinDeepFolders([above, vector(1, CROSS, { compositeMode: "multiply" })]));
    expect(draws(native).map(({ clipBelow }) => clipBelow)).toEqual([undefined, true]);
    const separate = await convert(clipWithinDeepFolders([above, vector(1, CROSS)]));
    expect(draws(separate).map(({ clipBelow }) => clipBelow)).toEqual([undefined, undefined, undefined]);
  });
});
