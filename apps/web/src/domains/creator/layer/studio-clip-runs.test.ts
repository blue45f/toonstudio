import { describe, expect, it } from "vitest";

import { buildStudioLiveAdjustmentRenderTree, type StudioLiveAdjustmentRenderTree } from "../live/live-adjustment";
import { foldStudioClipRuns } from "./studio-clip-runs";

import type { El } from "../studio-element-model";
import type { LayerGroup } from "./layers";

type Extra = Readonly<Record<string, unknown>>;
const element = (id: string, extra: Extra = {}) => ({ id, type: "image", src: "", x: 0, y: 0, width: 1, height: 1, ...extra }) as unknown as El;
const clipped = (id: string, extra: Extra = {}) => element(id, { clipBelow: true, ...extra });
/** 묶음은 `기준[클리핑된 것…]`으로, 떨어져 남은 것은 `(클리핑된 것…)`으로, 나머지는 이름만 적는다. */
const names = (nodes: readonly StudioLiveAdjustmentRenderTree[], isDrawn: (item: El) => boolean = () => true) => foldStudioClipRuns(nodes, isDrawn)
  .map((node) => {
    if (node.kind !== "clip-run" && node.kind !== "clip-run-rest") return node.id;
    const clipped = node.clipped.map(({ id }) => id).join(" ");
    return node.kind === "clip-run" ? `${node.base.id}[${clipped}]` : `(${clipped})`;
  });
const fold = (elements: readonly El[], { groups = [], hidden = [], elsewhere = [] }: {
  groups?: readonly LayerGroup[]; hidden?: readonly string[]; elsewhere?: readonly string[];
} = {}) => {
  const tree = buildStudioLiveAdjustmentRenderTree(elements, ({ id }) => !hidden.includes(id), { groups });
  return names(tree, ({ id }) => !hidden.includes(id) && !elsewhere.includes(id));
};

describe("foldStudioClipRuns", () => {
  it("기준과 그 위에 잇달아 클리핑된 요소를 하나로 묶고 나머지는 그대로 둔다", () => {
    const elements = [element("바탕"), element("인물"), clipped("그림자"), clipped("빛"), element("글자"), clipped("무늬")];
    expect(fold(elements)).toEqual(["바탕", "인물[그림자 빛]", "글자[무늬]"]);
    expect(foldStudioClipRuns(buildStudioLiveAdjustmentRenderTree(elements, () => true), () => true)[1]).toMatchObject({ kind: "clip-run", id: "인물:clip-run" });
  });

  it("숨긴 요소는 빼고 묶음을 잇는다", () => {
    expect(fold([element("인물"), clipped("그림자"), clipped("빛")], { hidden: ["그림자"] })).toEqual(["인물[빛]"]);
    expect(fold([element("인물"), clipped("그림자")], { hidden: ["그림자"] })).toEqual(["인물"]);
  });

  it("기준을 숨겼거나 다른 캔버스가 그리면 기준과 묶지 않는다", () => {
    expect(fold([element("바탕"), element("인물"), clipped("그림자"), clipped("빛")], { hidden: ["인물"] })).toEqual(["바탕", "그림자", "빛"]);
    expect(fold([element("바탕"), element("인물"), clipped("그림자"), clipped("빛")], { elsewhere: ["인물"] })).toEqual(["바탕", "(그림자 빛)"]);
  });

  it("기준이 다른 요소는 잇달아 있어도 한 묶음에 넣지 않는다", () => {
    // 클리핑 요소의 그룹이 바뀌면 바로 아래 요소가 새 기준이 된다.
    expect(fold([element("바탕"), clipped("가", { groupId: "한" }), clipped("나", { groupId: "한" }), clipped("다", { groupId: "두" }), clipped("라", { groupId: "두" })]))
      .toEqual(["바탕[가 나]", "(다 라)"]);
  });

  it("지우개 획은 기준도 묶음의 일부도 되지 않고, 끼면 거기서 끊는다", () => {
    const eraser = (extra: Extra = {}) => element("지우개", { type: "draw", mode: "eraser", points: [0, 0], ...extra });
    expect(fold([element("인물"), clipped("그림자"), eraser({ clipBelow: true }), clipped("빛")])).toEqual(["인물[그림자]", "지우개", "빛"]);
    expect(fold([eraser(), clipped("그림자")])).toEqual(["지우개", "그림자"]);
  });

  it("보정 레이어가 접어 넣은 결과로 자르는 요소는 묶지 않는다", () => {
    const tone = (clipToBelow: boolean) => element("색", { type: "adjustment", clipToBelow });
    expect(fold([element("인물"), tone(true), clipped("그림자")])).toEqual(["색", "그림자"]);
    expect(fold([element("인물"), tone(false), clipped("그림자")])).toEqual(["색", "그림자"]);
  });

  it("끊긴 뒤에 잇달아 남은 것은 한 번에 자르도록 모은다", () => {
    const eraser = element("지우개", { type: "draw", mode: "eraser", points: [0, 0], clipBelow: true });
    const elements = [element("인물"), clipped("그림자"), eraser, clipped("빛"), clipped("결"), clipped("점")];
    expect(fold(elements)).toEqual(["인물[그림자]", "지우개", "(빛 결 점)"]);
    const tree = buildStudioLiveAdjustmentRenderTree(elements, () => true);
    expect(foldStudioClipRuns(tree, () => true).at(-1)).toMatchObject({ kind: "clip-run-rest", id: "빛:clip-run-rest", clipBase: tree[0] });
    // 보정한 한 장이 기준일 때도, 클리핑된 폴더도 같다.
    const tone = element("색", { type: "adjustment", clipToBelow: true });
    const groups: LayerGroup[] = [{ id: "빛", name: "빛", compositePath: [{ id: "light", clipBelow: true }] }];
    expect(fold([element("인물"), tone, clipped("그림자"), element("가", { groupId: "빛" }), clipped("결")], { groups })).toEqual(["색", "(그림자 light 결)"]);
  });

  it("바탕과 섞는 것은 모으지 않고, 끼면 거기서 끊는다", () => {
    const eraser = (id: string) => element(id, { type: "draw", mode: "eraser", points: [0, 0], clipBelow: true });
    const multiply = clipped("곱하기", { blendMode: "multiply" });
    expect(fold([element("인물"), eraser("지우개"), clipped("빛"), clipped("결"), multiply, clipped("점"), clipped("선"), eraser("지우개 둘"), clipped("끝")]))
      .toEqual(["인물", "지우개", "(빛 결)", "곱하기", "(점 선)", "지우개 둘", "끝"]);
  });

  it("남은 것에 다시 클리핑된 것이 있으면 그것과 묶고, 기준이 다른 것끼리는 모으지 않는다", () => {
    const [person, shade, light, dot, late] = buildStudioLiveAdjustmentRenderTree(["인물", "그림자", "빛", "점", "끝"].map((id) => element(id)), () => true);
    const onto = (node: StudioLiveAdjustmentRenderTree | undefined, clipBase: StudioLiveAdjustmentRenderTree | undefined) =>
      ({ ...node, clipBase }) as StudioLiveAdjustmentRenderTree;
    const floor: StudioLiveAdjustmentRenderTree = { kind: "underlay", id: "바닥" };
    const lit = onto(light, person);
    expect(names([person!, floor, onto(shade, person), lit, onto(dot, lit), onto(late, person)])).toEqual(["인물", "바닥", "그림자", "빛[점]", "끝"]);
    expect(names([person!, late!, floor, onto(shade, person), onto(light, late), onto(dot, late)])).toEqual(["인물", "끝", "바닥", "그림자", "(빛 점)"]);
  });

  it("요소가 아닌 노드가 끼면 기준이 같아도 거기서 끊고, 낀 노드를 지우지 않는다", () => {
    const [person, shade] = buildStudioLiveAdjustmentRenderTree([element("인물"), clipped("그림자")], () => true);
    expect(names([person!, { kind: "underlay", id: "바닥" }, shade!])).toEqual(["인물", "바닥", "그림자"]);
  });

  it("합성 폴더를 합친 한 장도 기준이 되고, 클리핑된 폴더도 묶음에 든다", () => {
    const groups: LayerGroup[] = [
      { id: "선화", name: "선화", compositePath: [{ id: "lines" }] },
      { id: "빛", name: "빛", compositePath: [{ id: "light", clipBelow: true }] },
    ];
    const line = (id: string) => element(id, { groupId: "선화" });
    const light = (id: string) => element(id, { groupId: "빛" });
    expect(fold([line("펜"), line("먹"), clipped("색"), light("가"), light("나"), clipped("결")], { groups })).toEqual(["lines[색 light 결]"]);
    expect(fold([element("인물"), light("가")], { groups })).toEqual(["인물[light]"]);
    // 폴더의 내용을 모두 숨기면 기준이 없어져, 클리핑된 것을 자르지 않고 그린다.
    expect(fold([line("펜"), clipped("색")], { groups, hidden: ["펜"] })).toEqual(["색"]);
  });
});
