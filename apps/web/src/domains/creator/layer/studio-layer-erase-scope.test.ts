import { describe, expect, it } from "vitest";

import { isStudioPlainEraseFolder, studioEraseScope, studioErasedLayerPatch } from "./studio-layer-erase-scope";
import { createLayerGroup, type LayerGroup } from "./layers";

import type { DrawEl, El } from "../studio-element-model";

const color = createLayerGroup("color", "채색");
const line = createLayerGroup("line", "선화");
const stroke = (id: string, groupId: string | undefined, patch: Partial<DrawEl> = {}): El =>
  ({ id, type: "draw", kind: "freehand", mode: "pen", brush: "pen", stroke: "#111111", strokeWidth: 4, points: [0, 0, 9, 9], groupId, ...patch }) as unknown as El;
const erase = (id: string, groupId: string | undefined): El => stroke(id, groupId, { mode: "eraser" });
/** 선화를 지울 때 선화 레이어를 어떻게 합성하는지. 따로 합성하지 못하면 null. */
const lineFolder = (elements: El[], groups: LayerGroup[] = [color, line]) => {
  const patch = studioErasedLayerPatch(groups, elements, [erase("지우개", "line")]);
  return patch?.groups.find(({ id }) => id === "line")?.compositePath?.at(-1) ?? null;
};

describe("지우개가 고른 레이어만 지우게 하는 설정", () => {
  it("레이어의 첫 지우개 획에서 그 레이어만 따로 합성하고, 다른 레이어는 그대로 둔다", () => {
    const elements = [stroke("a", "color"), stroke("b", "line")];
    const patch = studioErasedLayerPatch([color, line], elements, [erase("지우개", "line")]);
    expect(patch?.groups).toEqual([color, { ...line, compositePath: [{ id: "erase:line" }] }]);
    expect(studioErasedLayerPatch(patch!.groups, [...elements, erase("지우개", "line")], [erase("또", "line")])).toBeUndefined();
  });

  it("펜 획과 레이어 밖의 지우개는 아무것도 바꾸지 않는다", () => {
    expect(studioErasedLayerPatch([color, line], [stroke("b", "line")], [stroke("c", "line")])).toBeUndefined();
    expect(studioErasedLayerPatch([color, line], [stroke("b", "line")], [erase("지우개", undefined)])).toBeUndefined();
    expect(studioErasedLayerPatch(undefined, [], [erase("지우개", "line")])).toBeUndefined();
  });

  it("획이 모두 같은 방식으로 아래와 섞이면 레이어에 그 방식을 걸어 모습을 지킨다", () => {
    expect(lineFolder([stroke("a", "line", { brush: "highlighter" }), stroke("b", "line", { brush: "chisel-highlighter" })])).toEqual({ id: "erase:line", blendMode: "multiply" });
    expect(lineFolder([stroke("a", "line", { blendMode: "screen" })])).toEqual({ id: "erase:line", blendMode: "screen" });
    expect(lineFolder([stroke("a", "line", { blendMode: "normal" as never }), stroke("b", "line")])).toEqual({ id: "erase:line" });
  });

  it("같은 획 묶음으로 확정하는 그림이 섞이는 방식까지 본다", () => {
    const highlight = stroke("형광펜", "line", { brush: "highlighter" });
    const folderAfter = (elements: El[]) =>
      studioErasedLayerPatch([line], elements, [highlight, erase("지우개", "line")])?.groups[0]?.compositePath;
    expect(folderAfter([])).toEqual([{ id: "erase:line", blendMode: "multiply" }]);
    expect(folderAfter([stroke("펜", "line")])).toBeUndefined();
  });

  it("투명색으로 칠한 획과 지우개 브러시도 지우개로 본다", () => {
    const transparent = stroke("투명색", "line", { mode: "eraser", eraseWithBrush: { version: 1 } } as Partial<DrawEl>);
    for (const eraser of [transparent, stroke("떡지우개", "line", { brush: "kneaded-eraser" })]) {
      expect(studioErasedLayerPatch([line], [stroke("펜", "line")], [eraser])?.groups[0]?.compositePath).toEqual([{ id: "erase:line" }]);
    }
  });

  it("따로 합성하면 모습이 달라지는 레이어는 건드리지 않는다", () => {
    // 섞이는 방식이 여럿이거나, 획 안에서 여러 방식을 쓰는 브러시.
    expect(lineFolder([stroke("a", "line"), stroke("b", "line", { brush: "highlighter" })])).toBeNull();
    expect(lineFolder([stroke("a", "line", { brush: "oil" })])).toBeNull();
    expect(lineFolder([stroke("a", "line", { brush: "paint-tube" })])).toEqual({ id: "erase:line" });
    // 아래 레이어까지 지워진 모습으로 이미 본 예전 레이어. 바꾸면 지운 그림이 되살아난다.
    expect(lineFolder([stroke("a", "color"), stroke("b", "line"), erase("옛 지우개", "line")])).toBeNull();
    // 레이어 밖의 그림과 얽힌 클리핑과 보정.
    expect(lineFolder([stroke("a", "color"), stroke("b", "line", { clipBelow: true })])).toBeNull();
    expect(lineFolder([stroke("a", "line"), stroke("위에서 클리핑", "color", { clipBelow: true })])).toBeNull();
    expect(lineFolder([{ id: "보정", type: "adjustment", groupId: "line" } as unknown as El])).toBeNull();
    // 다른 레이어의 그림이 사이에 낀 레이어. 토막마다 따로 합쳐져 맨 위 토막만 지워진다.
    expect(lineFolder([stroke("b", "line"), stroke("a", "color"), stroke("c", "line")])).toBeNull();
    // 이미 따로 합성하는 폴더.
    expect(studioErasedLayerPatch([{ ...line, compositePath: [{ id: "folder" }] }], [stroke("a", "line")], [erase("지우개", "line")])).toBeUndefined();
  });
});

describe("지우는 동안 보여 줄 범위", () => {
  const elements = [stroke("a", "color"), stroke("b", "line")];

  it("아직 따로 합성하지 않는 레이어는 확정했을 때와 같은 폴더로 미리 그린다", () => {
    expect(studioEraseScope([color, line], elements, line)).toEqual({
      folderId: "erase:line", groups: [color, { ...line, compositePath: [{ id: "erase:line" }] }],
    });
  });

  it("이미 따로 합성하는 레이어는 가장 안쪽 폴더 안에서 지운다", () => {
    const groups = [color, { ...line, compositePath: [{ id: "outer" }, { id: "inner" }] }];
    expect(studioEraseScope(groups, elements, groups[1]!)).toEqual({ folderId: "inner", groups });
  });

  it("레이어를 고르지 않았거나 따로 합성할 수 없으면 범위가 없다", () => {
    expect(studioEraseScope([color, line], elements, null)).toBeNull();
    expect(studioEraseScope([color, line], [stroke("a", "line", { brush: "oil" })], line)).toBeNull();
  });
});

it("레이어 목록에는 작가가 고른 폴더 설정만 적는다", () => {
  expect(isStudioPlainEraseFolder({ id: "erase:line" })).toBe(true);
  expect(isStudioPlainEraseFolder({ id: "erase:line", blendMode: "multiply" })).toBe(false);
  expect(isStudioPlainEraseFolder({ id: "erase:line", opacity: 0.5 })).toBe(false);
  // 작가가 «보통»으로 바꾼 폴더는 통과와 다르다는 표시가 필요하다.
  expect(isStudioPlainEraseFolder({ id: "3f1c" })).toBe(false);
});
