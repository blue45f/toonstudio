import { describe, expect, it } from "vitest";

import { followStudioMarquee, planStudioMarqueeSelection } from "./studio-marquee-selection";
import { startStudioLasso } from "./studio-object-lasso";

import type { El } from "../studio-element-model";
import type { GroupSelectionState } from "../workspace/group-selection";

/** 한 글자가 글자 크기만큼 넓은 글꼴. */
const MEASURER = { measureWidth: (text: string, px: number) => Array.from(text).length * px, baselineEm: () => 0.35 };
const NONE: GroupSelectionState = { selectedId: null, marqueeIds: [], activeGroupId: null };
const text = (id: string, y: number, extra: object = {}): El =>
  ({ id, type: "text", text: "가나다 라마바 사아자", x: 100, y, width: 70, fontSize: 20, lineHeight: 1.5, fill: "#111111", rotation: 0, ...extra }) as El;
/** 사각형으로 끌어 고른 결과. */
function drag(elements: El[], from: readonly [number, number], to: readonly [number, number], current = NONE, additive = false) {
  const area = followStudioMarquee({ x: from[0], y: from[1] }, { x: to[0], y: to[1] });
  return planStudioMarqueeSelection({ area, elements, groups: [{ id: "g", name: "폴더" }], current, additive, measurer: MEASURER });
}

describe("사각형으로 고르기", () => {
  it("왼쪽에서 오른쪽으로 끌면 여러 줄 글의 모든 줄이 들어와야 고른다", () => {
    // 세 줄이라 높이는 90px이다. 첫 줄만 담은 사각형으로는 고르지 않는다.
    expect(drag([text("글", 100)], [80, 80], [200, 140]).selectedId).toBeNull();
    expect(drag([text("글", 100)], [80, 80], [200, 200]).selectedId).toBe("글");
  });

  it("오른쪽에서 왼쪽으로 끌면 아랫줄에만 닿아도 고른다", () => {
    expect(drag([text("글", 100)], [200, 190], [80, 165]).selectedId).toBe("글");
  });

  it("돌린 요소는 돌린 자리로 고른다", () => {
    const turned = { id: "그림", type: "image", src: "data:,", x: 300, y: 100, width: 100, height: 20, rotation: 90 } as El;
    // 왼쪽 위를 축으로 돌면 x 280~300, y 100~200에 선다.
    expect(drag([turned], [270, 90], [310, 210]).selectedId).toBe("그림");
    expect(drag([turned], [390, 118], [330, 102]).selectedId).toBeNull();
  });

  it("Shift를 누르면 문서 차례대로 더하고, 들어간 그룹 밖의 것을 더하면 그룹에서 나온다", () => {
    const elements = [text("a", 100, { groupId: "g" }), text("b", 300, { groupId: "g" }), text("c", 500)];
    expect(drag(elements, [80, 480], [200, 600], { ...NONE, selectedId: "b", activeGroupId: "g" }, true)).toEqual({ selectedId: null, marqueeIds: ["b", "c"], activeGroupId: null });
    expect(drag(elements, [80, 80], [200, 200], { ...NONE, selectedId: "c" }, true).marqueeIds).toEqual(["a", "b", "c"]);
  });
});

describe("올가미의 자리", () => {
  it("끄는 동안 길을 이어 붙이고, 그 길을 감싸는 네모를 함께 알려 준다", () => {
    const start = { x: 10, y: 10, path: startStudioLasso(10, 10) };
    followStudioMarquee(start, { x: 40, y: 5 });
    expect(followStudioMarquee(start, { x: 30, y: 50 })).toEqual({ x: 10, y: 5, w: 30, h: 45, path: [10, 10, 40, 5, 30, 50] });
  });
});
