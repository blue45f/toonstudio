import { describe, expect, it } from "vitest";
import type { ClipVectorList } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-document-types";
import type { DrawEl } from "../studio-element-model";
import {
  CLIP_PLAIN_PAINT,
  clipBalloon,
  clipBox,
  clipBrushStyle,
  clipTipPictures,
  clipFaintBrushStyle,
  clipFill,
  clipFillStyle,
  clipIds,
  clipRibbonStyle,
  clipStroke,
  clipTipImage,
  clipVectorList,
} from "./clip-convert-test-kit";
import { clipHexColor, type ClipElementMeta } from "./clip-element-meta";
import { createClipVectorBudget } from "./clip-stroke-convert";
import { clipDrawElement, clipVectorArt, type ClipVectorContext } from "./clip-vector-convert";

const META: ClipElementMeta = { name: "선", hidden: false, locked: false, opacity: 0.5, blendMode: "multiply" };

const CONTEXT: ClipVectorContext = {
  scale: 1,
  offsetX: 0,
  offsetY: 0,
  canvas: { width: 200, height: 100 },
  brushStyles: new Map([[1, clipBrushStyle()], [2, clipBrushStyle({ CompositeMode: 27 })], [3, clipFaintBrushStyle(0.5)]]),
  fillStyles: new Map([[1, clipFillStyle()]]),
  ...CLIP_PLAIN_PAINT,
  budget: createClipVectorBudget(),
  colorOf: clipHexColor,
  pace: async () => {},
};

/** 목록을 그림으로 풀고 그림마다 요소를 만든다. */
const convert = async (lists: readonly ClipVectorList[], context: Partial<ClipVectorContext> = {}): Promise<{ readonly elements: readonly DrawEl[]; readonly notes: readonly string[] }> => {
  const { pieces, notes } = await clipVectorArt(lists, { ...CONTEXT, budget: createClipVectorBudget(), ...context });
  const factory = { createId: clipIds(), meta: META };
  return { elements: pieces.flatMap((piece) => (piece.kind === "picture" ? [] : [clipDrawElement(piece, factory)])), notes };
};

const horizontal = [{ x: 0, y: 0 }, { x: 100, y: 0 }];
const vertical = [{ x: 50, y: -20 }, { x: 50, y: 20 }];

describe("clipVectorArt", () => {
  it("채움, 획, 말풍선 안쪽, 말풍선 테두리 차례로 요소를 만든다", async () => {
    const { elements, notes } = await convert([
      clipVectorList("balloon", [clipBalloon(clipBox(0, 0, 50, 50), 0x10), clipBalloon(clipBox(100, 0, 150, 50), 0x10)]),
      clipVectorList("stroke", [clipStroke(horizontal, 5, { mainColor: { r: 255, g: 0, b: 0 } })]),
      clipVectorList("fill", [clipFill(clipBox(0, 0, 9, 9), { mainColor: { r: 0, g: 255, b: 0 } })]),
    ]);
    expect(elements.map(({ id, type, stroke, fill }) => [id, type, stroke, fill])).toEqual([
      ["id-1", "draw", "transparent", "#00ff00"],
      ["id-2", "draw", "#ff0000", undefined],
      ["id-3", "draw", "transparent", "#ffffff"],
      ["id-4", "draw", "transparent", "#ffffff"],
      ["id-5", "draw", "#000000", undefined],
      ["id-6", "draw", "#000000", undefined],
    ]);
    expect(notes).toEqual([]);
  });

  it("레이어 메타를 붙이고 객체의 불투명도와 진하기를 레이어의 불투명도에 곱한다", async () => {
    const { elements } = await convert([
      clipVectorList("stroke", [clipStroke(horizontal, 20, { brushStyleId: 3, opacity: 0.5 })]),
      clipVectorList("fill", [clipFill(clipBox(0, 0, 9, 9), { opacity: 0.4 })]),
      clipVectorList("balloon", [clipBalloon(clipBox(0, 0, 90, 90), 0x10, { brushStyleId: 3, lineSize: 20 })]),
    ]);
    expect(elements.map((element) => element.opacity)).toEqual([0.2, 0.125, 0.5, 0.25]);
    for (const element of elements) expect(element).toMatchObject({ name: "선", hidden: false, locked: false, blendMode: "multiply" });
  });

  it("지우개가 있는 레이어의 채움은 획과 함께 그림 한 장이 된다", async () => {
    const eraser = clipVectorList("stroke", [clipStroke(vertical, 10, { brushStyleId: 2 })]);
    const fill = clipVectorList("fill", [clipFill(clipBox(0, 0, 90, 90), { mainColor: { r: 0, g: 255, b: 0 } })]);
    const { pieces, notes } = await clipVectorArt([eraser, fill, clipVectorList("stroke", [clipStroke(horizontal)])], CONTEXT);
    expect(pieces).toMatchObject([{ kind: "picture", picture: { x: 0, y: 0, width: 90, height: 90, pixel: 1 }, opacity: 1 }, { kind: "ink" }]);
    expect(notes).toEqual(["브러시 질감이나 지우개 자국이 있는 획은 보이는 모양 그대로 이미지로 가져왔어요. 획을 하나씩 고칠 수는 없어요."]);
  });

  it("칠할 양이 모자라 채움을 지우지 못하면 알린다", async () => {
    const strokes = clipVectorList("stroke", [clipStroke(vertical, 10, { brushStyleId: 2 })]);
    const notesWith = async (...fills: Parameters<typeof clipVectorList>[1]): Promise<readonly string[]> =>
      (await convert([strokes, clipVectorList("fill", fills)], { budget: { ...createClipVectorBudget(), sheet: { pixels: 0, stampedPixels: 0 } } })).notes;
    expect(await notesWith(clipFill(clipBox(0, 0, 9, 9)))).toEqual(["지우개가 채움을 지운 자리는 가져오지 못했어요."]);
    expect(await notesWith()).toEqual([]);
    // 칠하지 않는 채움은 지울 것이 없다.
    expect(await notesWith(clipFill(clipBox(0, 0, 9, 9), { opacity: 0 }))).toEqual([]);
  });

  it("여러 목록의 안내를 겹치지 않게 모은다", async () => {
    const textured = clipBrushStyle({ TexturePattern: 1, TextureFlag: 1 });
    const stroke = clipStroke(horizontal);
    const { elements, notes } = await convert([clipVectorList("stroke", [stroke]), clipVectorList("stroke", [stroke, clipStroke([{ x: Number.NaN, y: 0 }])])], { brushStyles: new Map([[1, textured]]) });
    expect(elements).toHaveLength(2);
    expect(notes).toEqual(["브러시 질감은 복원되지 않고 일반 선으로 가져왔어요.", "좌표가 잘못된 획은 가져오지 못했어요."]);
  });

  it("지우개로 나뉜 획은 조각마다 요소가 된다", async () => {
    const { elements } = await convert([clipVectorList("stroke", [clipStroke(horizontal, 2), clipStroke(vertical, 10, { brushStyleId: 2 })])]);
    expect(elements.map(({ id }) => id)).toEqual(["id-1", "id-2"]);
  });

  it("리본 브러시의 획은 객체의 불투명도를 따로 든 그림이 된다", async () => {
    const { pieces } = await clipVectorArt([clipVectorList("stroke", [clipStroke(horizontal), clipStroke([{ x: 50, y: 0 }, { x: 50, y: 40 }], 2, { brushStyleId: 4, opacity: 0.25 })])], {
      ...CONTEXT,
      brushStyles: new Map([[1, clipBrushStyle()], [4, clipRibbonStyle()]]),
      brushPictures: clipTipPictures(clipTipImage(4, 10)),
    });
    expect(pieces).toMatchObject([{ kind: "ink" }, { kind: "picture", picture: { x: 48, y: 0, width: 4, height: 38, pixel: 1 }, opacity: 0.25 }]);
  });

  it("채움과 말풍선 목록에서도 쉬다가 던진 오류를 넘긴다", async () => {
    const stopped = new Error("취소");
    const pace = () => Promise.reject(stopped);
    await expect(convert([clipVectorList("fill", [clipFill(clipBox(0, 0, 9, 9))])], { pace })).rejects.toBe(stopped);
    await expect(convert([clipVectorList("balloon", [clipBalloon(clipBox(0, 0, 9, 9), 0x10)])], { pace })).rejects.toBe(stopped);
  });
});
