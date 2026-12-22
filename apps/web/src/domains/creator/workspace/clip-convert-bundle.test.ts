import { describe, expect, it } from "vitest";
import type { ClipLayer } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-document-types";
import type { ClipVectorObject } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-vector-types";
import type { DrawEl } from "../studio-element-model";
import { convertClipDocumentToStudioElements, type StudioClipConvertResult } from "./clip-convert";
import { clipBrushStyle, clipDocument, clipIds, clipLayer, clipStroke, clipVectorList, stubEncoder } from "./clip-convert-test-kit";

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
    { name: "불투명도가 낮은 레이어", partial: { opacity: 0.5, opacityRaw: 128 }, bundled: true },
    { name: "섞는 레이어", partial: { compositeMode: "multiply" }, bundled: true },
    { name: "보통 레이어", partial: {}, bundled: false },
  ] satisfies readonly { name: string; partial: Partial<ClipLayer>; bundled: boolean }[])("$name: 획이 적어도 겹친 곳이 두 번 칠해지지 않아야 하면 묶는다", async ({ partial, bundled }) => {
    const result = await convert([vector(0, CROSS, partial)]);
    expect(draws(result)).toHaveLength(bundled ? 1 : 2);
    expect(bundleNotes(result)).toHaveLength(bundled ? 1 : 0);
  });

  it("불투명도가 낮은 폴더 안의 획도 묶는다", async () => {
    const folder = clipLayer({ index: 0, kind: "folder", opacity: 0.5, opacityRaw: 128 });
    expect(draws(await convert([folder, vector(1, CROSS, { parentIndex: 0, depth: 1 })]))).toHaveLength(1);
  });

  it("묶지 못한 획이 저장 한도를 넘으면 알린다", async () => {
    // 색이 번갈아 나오면 차례를 바꿀 수 없어 묶이지 않는다.
    const striped = (count: number): readonly ClipVectorObject[] => strokes(count).map((stroke, index) => ({ ...stroke, mainColor: { r: index % 2 === 0 ? 0 : 255, g: 0, b: 0 } }));
    const limitNotes = ({ skipped }: StudioClipConvertResult): readonly string[] => skipped.filter(({ kind }) => kind === "요소 수").map(({ reason }) => reason);
    const over = await convert([vector(0, striped(10_001))]);
    expect(draws(over)).toHaveLength(10_001);
    expect(limitNotes(over)).toEqual(["가져온 요소가 10,001개라 프로젝트를 저장할 수 없어요. 한 페이지에 10,000개까지 저장되니 요소를 줄여 주세요."]);
    expect(limitNotes(await convert([vector(0, striped(10_000))]))).toEqual([]);
  });

  it("요소 하나로 묶인 레이어는 위 레이어를 자르는 기준이 된다", async () => {
    const above = vector(0, [clipStroke([{ x: 150, y: 200 }, { x: 250, y: 200 }], 9)], { clipToBelow: true, clipBase: 1 });
    const native = await convert([above, vector(1, CROSS, { compositeMode: "multiply" })]);
    expect(draws(native).map(({ clipBelow }) => clipBelow)).toEqual([undefined, true]);
    const separate = await convert([above, vector(1, CROSS)]);
    expect(draws(separate).map(({ clipBelow }) => clipBelow)).toEqual([undefined, undefined, undefined]);
  });
});
