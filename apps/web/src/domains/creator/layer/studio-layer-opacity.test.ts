import { describe, expect, it } from "vitest";

import { setStudioLayerOpacity, studioLayerOpacity, studioOpacityTargets, studioSelectedLayer } from "./studio-layer-opacity";

import type { El } from "../studio-element-model";
import type { LayerGroup } from "./layers";

const item = (id: string, groupId: string | undefined, extra: object = {}): El =>
  ({ id, type: "draw", mode: "pen", brush: "pen", points: [0, 0, 1, 1], ...(groupId ? { groupId } : {}), ...extra }) as unknown as El;
const eraser = (id: string, groupId?: string): El => item(id, groupId, { mode: "eraser", brush: undefined });
const layer = (id: string, extra: Partial<LayerGroup> = {}): LayerGroup => ({ id, name: id, ...extra });

describe("레이어를 통째로 골랐는지", () => {
  const groups = [layer("line")];
  const line = [item("a", "line"), item("b", "line")];
  const selected = (chosen: readonly El[], elements: readonly El[] = chosen, all: readonly LayerGroup[] = groups) => studioSelectedLayer(chosen, elements, all)?.id ?? null;

  it("한 레이어의 요소를 모두 골랐을 때만 그 레이어다", () => {
    expect(selected(line, [...line, item("c", undefined)])).toBe("line");
    expect(selected(line, [...line, item("c", "line")])).toBeNull();
    expect(selected([...line, item("c", undefined)])).toBeNull();
    expect(selected([item("a", undefined), item("b", undefined)])).toBeNull();
    // 요소 하나면 그 요소에 건다.
    expect(selected([item("a", "line")])).toBeNull();
  });

  it("한 장으로 합치면 100%일 때의 모습부터 달라지는 레이어는 요소에 하나씩 건다", () => {
    // 아래까지 지우는 예전 지우개, 아래 전체에 거는 보정, 레이어의 안팎이 서로 자르는 그림.
    expect(selected([...line, eraser("e", "line")])).toBeNull();
    expect(selected([...line, item("보정", "line", { type: "adjustment" })])).toBeNull();
    expect(selected(line, [...line, item("명암", undefined, { type: "image", clipBelow: true })])).toBeNull();
    expect(selected([item("명암", "line", { type: "image", clipBelow: true }), item("b", "line")], [item("바탕", undefined), item("명암", "line", { type: "image", clipBelow: true }), item("b", "line")])).toBeNull();
    // 레이어 안에서만 자르면 합쳐도 같다.
    expect(selected([...line, item("명암", "line", { type: "image", clipBelow: true })])).toBe("line");
    // 혼합 모드가 섞이거나 다른 레이어가 사이에 끼면 합성 폴더로 옮기지 않는다.
    expect(selected([...line, item("형광펜", "line", { brush: "highlighter" })])).toBeNull();
    expect(selected(line, [line[0]!, item("다른 레이어", "other"), line[1]!])).toBeNull();
    expect(selected([...line, item("유화", "line", { brush: "oil" })])).toBeNull();
    // 컷은 불투명도를 쓰지 않는다.
    expect(selected([...line, item("컷", "line", { type: "frame" })])).toBeNull();
  });

  it("이미 한 장으로 합쳐 얹는 레이어는 지우개를 썼어도 레이어에 건다", () => {
    const erased = [layer("line", { compositePath: [{ id: "erase:line" }] })];
    expect(selected([...line, eraser("e", "line")], [...line, eraser("e", "line")], erased)).toBe("line");
  });
});

describe("레이어 한 장의 불투명도", () => {
  const line = [item("a", "line"), item("b", "line")];

  it("폴더를 만들어 걸고, 100%로 되돌리면 걷어 낸다", () => {
    const groups = [layer("line"), layer("다른 레이어")];
    const dimmed = setStudioLayerOpacity(groups, line, groups[0]!, 0.3);
    expect(dimmed).toEqual([layer("line", { compositePath: [{ id: "layer:line", opacity: 0.3 }] }), groups[1]]);
    expect(studioLayerOpacity(dimmed[0]!, dimmed)).toBe(0.3);
    expect(setStudioLayerOpacity(dimmed, line, dimmed[0]!, 1)).toEqual(groups);
    expect(studioLayerOpacity(groups[0]!, groups)).toBe(1);
  });

  it("형광펜만 쓴 레이어는 곱하기로 얹어 100%일 때의 모습을 지킨다", () => {
    const groups = [layer("marker")]; const strokes = [item("a", "marker", { brush: "highlighter" }), item("b", "marker", { brush: "highlighter" })];
    const dimmed = setStudioLayerOpacity(groups, strokes, groups[0]!, 0.5);
    expect(dimmed[0]!.compositePath).toEqual([{ id: "layer:marker", blendMode: "multiply", opacity: 0.5 }]);
    expect(setStudioLayerOpacity(dimmed, strokes, dimmed[0]!, 1)).toEqual(groups);
  });

  it("지우개가 만든 폴더와 작가가 고른 혼합 모드는 100%로 되돌려도 남긴다", () => {
    const erased = [layer("line", { compositePath: [{ id: "erase:line" }] })];
    expect(setStudioLayerOpacity(erased, line, erased[0]!, 0.4)[0]!.compositePath).toEqual([{ id: "erase:line", opacity: 0.4 }]);
    expect(setStudioLayerOpacity([layer("line", { compositePath: [{ id: "erase:line", opacity: 0.4 }] })], line, erased[0]!, 1)).toEqual(erased);
    const blended = [layer("line", { compositePath: [{ id: "layer:line", blendMode: "screen", opacity: 0.4 }] })];
    expect(setStudioLayerOpacity(blended, line, blended[0]!, 1)[0]!.compositePath).toEqual([{ id: "layer:line", blendMode: "screen" }]);
  });

  it("여러 레이어를 담은 폴더는 건드리지 않고 이 레이어만 담은 폴더를 안쪽에 만든다", () => {
    const shared = { id: "cast" };
    const groups = [layer("line", { compositePath: [shared] }), layer("color", { compositePath: [shared] })];
    expect(setStudioLayerOpacity(groups, line, groups[0]!, 0.3)).toEqual([layer("line", { compositePath: [shared, { id: "layer:line", opacity: 0.3 }] }), groups[1]]);
  });
});

describe("함께 옅게 할 요소", () => {
  it("지우개 획은 빼고, 지우개만 골랐으면 그대로 둔다", () => {
    const [a, e] = [item("a", "line"), eraser("e", "line")];
    expect(studioOpacityTargets([a, e])).toEqual([a]);
    expect(studioOpacityTargets([e])).toEqual([e]);
  });
});
