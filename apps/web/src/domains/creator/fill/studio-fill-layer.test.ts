import { describe, expect, it } from "vitest";

import { carryStudioFill, isStudioFillLayer, STUDIO_FILL_LAYER_ID_PREFIX, studioFillBoundaryScope } from "./studio-fill-layer";

type Element = { readonly id: string; readonly type?: string; readonly src?: string; readonly x?: number };
const ids = (elements: readonly Element[]) => elements.map(({ id }) => id);
const FILL = `${STUDIO_FILL_LAYER_ID_PREFIX}page-1`;

describe("채우기가 만든 색 레이어", () => {
  it("색만 든 레이어에 다시 칠할 때는 «현재 레이어»로 두어도 보이는 선화를 경계로 쓴다", () => {
    expect(isStudioFillLayer(FILL)).toBe(true);
    expect(isStudioFillLayer("photo")).toBe(false);
    expect(studioFillBoundaryScope("current", FILL)).toBe("all-visible");
    // 작가가 고른 참조 범위와, 가져온 그림의 «현재 레이어»는 그대로 둔다.
    expect(studioFillBoundaryScope("reference", FILL)).toBe("reference");
    expect(studioFillBoundaryScope("current", "photo")).toBe("current");
    expect(studioFillBoundaryScope("current", null)).toBe("current");
  });
});

describe("적용하지 않은 채우기를 먼저 넣고 이어지는 편집을 얹기", () => {
  const lines: Element[] = [{ id: "a" }, { id: "b" }];
  const filled: Element[] = [{ id: FILL, type: "image", src: "color" }, ...lines];

  it("새 색 레이어를 다른 편집에도 같은 자리에 넣는다", () => {
    // 말풍선 넣기, 옮기기, 순서 바꾸기, 지우기는 모두 색 레이어가 없던 원고에서 만든 결과다.
    expect(ids(carryStudioFill([...lines, { id: "bubble" }], lines, filled))).toEqual([FILL, "a", "b", "bubble"]);
    expect(carryStudioFill([{ id: "a", x: 40 }, { id: "b" }], lines, filled)[1]).toEqual({ id: "a", x: 40 });
    const between: Element[] = [{ id: "a" }, { id: FILL }, { id: "b" }];
    expect(ids(carryStudioFill([{ id: "b" }, { id: "a" }], lines, between))).toEqual(["b", "a", FILL]);
    expect(ids(carryStudioFill([{ id: "b" }], lines, between))).toEqual([FILL, "b"]);
  });

  it("이미 있던 그림에 칠한 색은 그 그림에만 옮기고, 편집이 바꾼 그림은 덮지 않는다", () => {
    const before: Element[] = [{ id: "photo", src: "old" }, { id: "a" }];
    const after: Element[] = [{ id: "photo", src: "filled" }, { id: "a" }];
    expect(carryStudioFill([{ id: "photo", src: "old", x: 9 }, { id: "a" }], before, after)[0]).toEqual({ id: "photo", src: "filled", x: 9 });
    expect(carryStudioFill([{ id: "photo", src: "cropped" }, { id: "a" }], before, after)[0]).toEqual({ id: "photo", src: "cropped" });
    expect(ids(carryStudioFill([{ id: "a" }], before, after))).toEqual(["a"]);
  });

  it("채우기를 넣지 못했으면 편집을 그대로 둔다", () => {
    const next = [...lines, { id: "bubble" }];
    expect(carryStudioFill(next, lines, lines)).toBe(next);
  });
});
