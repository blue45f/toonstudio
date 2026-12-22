import { describe, expect, it } from "vitest";

import { createStudioClipBaseResolver } from "./studio-clip-base";
import { foldStudioClipRuns } from "./studio-clip-runs";

import type { StudioLiveAdjustmentRenderTree } from "../live/live-adjustment";
import type { El } from "../studio-element-model";

type Extra = Readonly<Record<string, unknown>>;
const element = (id: string, extra: Extra = {}) => ({ id, type: "image", src: "", x: 0, y: 0, width: 1, height: 1, ...extra }) as unknown as El;
const clipped = (id: string, extra: Extra = {}) => element(id, { clipBelow: true, ...extra });
const content = (elements: readonly El[]): StudioLiveAdjustmentRenderTree[] =>
  elements.map((item, index) => ({ kind: "content", id: item.id, element: item, index }));
/** 묶음은 `기준[클리핑된 것…]`으로, 나머지는 이름만 적는다. */
const fold = (elements: readonly El[], { nodes = content(elements), hidden = [], elsewhere = [] }: {
  nodes?: readonly StudioLiveAdjustmentRenderTree[]; hidden?: readonly string[]; elsewhere?: readonly string[];
} = {}) => {
  const isShown = ({ id }: El) => !hidden.includes(id);
  return foldStudioClipRuns(nodes, createStudioClipBaseResolver(elements, isShown), (item) => isShown(item) && !elsewhere.includes(item.id))
    .map((node) => (node.kind === "clip-run" ? `${node.base.id}[${node.clipped.map(({ id }) => id).join(" ")}]` : node.id));
};

describe("foldStudioClipRuns", () => {
  it("기준과 그 위에 잇달아 클리핑된 요소를 하나로 묶고 나머지는 그대로 둔다", () => {
    expect(fold([element("바탕"), element("인물"), clipped("그림자"), clipped("빛"), element("글자"), clipped("무늬")]))
      .toEqual(["바탕", "인물[그림자 빛]", "글자[무늬]"]);
    expect(foldStudioClipRuns(content([element("인물"), clipped("빛")]), () => ({ index: 0 }), () => true)[0]).toMatchObject({ kind: "clip-run", id: "인물:clip-run" });
  });

  it("숨긴 요소는 빼고 묶음을 잇는다", () => {
    expect(fold([element("인물"), clipped("그림자"), clipped("빛")], { hidden: ["그림자"] })).toEqual(["인물[빛]"]);
    expect(fold([element("인물"), clipped("그림자")], { hidden: ["그림자"] })).toEqual(["인물"]);
  });

  it("기준을 숨겼거나 다른 캔버스가 그리면 묶지 않는다", () => {
    expect(fold([element("바탕"), element("인물"), clipped("그림자"), clipped("빛")], { hidden: ["인물"] })).toEqual(["바탕", "그림자", "빛"]);
    expect(fold([element("바탕"), element("인물"), clipped("그림자"), clipped("빛")], { elsewhere: ["인물"] })).toEqual(["바탕", "그림자", "빛"]);
  });

  it("기준이 다른 요소는 잇달아 있어도 묶지 않는다", () => {
    // 클리핑 요소의 그룹이 바뀌면 바로 아래 요소가 새 기준이 된다.
    expect(fold([element("바탕"), clipped("가", { groupId: "한" }), clipped("나", { groupId: "한" }), clipped("다", { groupId: "두" }), clipped("라", { groupId: "두" })]))
      .toEqual(["바탕[가 나]", "다", "라"]);
  });

  it("지우개 획은 기준도 묶음의 일부도 되지 않고, 끼면 거기서 끊는다", () => {
    const eraser = (extra: Extra = {}) => element("지우개", { type: "draw", mode: "eraser", points: [0, 0], ...extra });
    expect(fold([element("인물"), clipped("그림자"), eraser({ clipBelow: true }), clipped("빛")])).toEqual(["인물[그림자]", "지우개", "빛"]);
    expect(fold([eraser(), clipped("그림자")])).toEqual(["지우개", "그림자"]);
  });

  it("보정 레이어가 접어 넣은 결과로 자르는 요소는 묶지 않는다", () => {
    const elements = [element("인물"), element("색", { type: "adjustment", clipToBelow: true }), clipped("그림자")];
    const [person, , shade] = content(elements);
    const folded = { kind: "adjustment-el", id: "색", index: 1, element: elements[1], isolatedSource: true, children: [person] } as unknown as StudioLiveAdjustmentRenderTree;
    expect(fold(elements, { nodes: [folded, shade!] })).toEqual(["색", "그림자"]);
    expect(fold(elements, { nodes: [person!, { ...shade, clipBase: folded } as StudioLiveAdjustmentRenderTree] })).toEqual(["인물", "그림자"]);
  });

  it("요소가 아닌 노드가 끼면 기준이 같아도 거기서 끊고, 낀 노드를 지우지 않는다", () => {
    const [person, shade] = content([element("인물"), clipped("그림자")]);
    const nodes = [person!, { kind: "underlay", id: "바닥" } as StudioLiveAdjustmentRenderTree, shade!];
    expect(foldStudioClipRuns(nodes, () => ({ index: 0 }), () => true).map(({ id }) => id)).toEqual(["인물", "바닥", "그림자"]);
  });
});
