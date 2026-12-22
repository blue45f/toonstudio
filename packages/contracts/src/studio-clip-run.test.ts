import { describe, expect, it } from "vitest";

import { studioClipBaseIndexes } from "./studio-clip-run";

/** `-` 클리핑 안 함, `c` 클리핑. 뒤에 붙은 글자는 그룹이다. */
const bases = (...items: string[]) => studioClipBaseIndexes(items.map((item) => ({
  clipped: item.startsWith("c"), groupId: item.slice(1) || null,
})));

describe("studioClipBaseIndexes", () => {
  it("잇달아 놓인 클리핑 요소는 모두 묶음 바로 아래 요소를 기준으로 삼는다", () => {
    expect(bases("-", "c", "c", "c", "-", "c")).toEqual([null, 0, 0, 0, null, 4]);
  });

  it("맨 아래에서 시작한 묶음에는 기준이 없다", () => {
    expect(bases("c", "c", "-", "c")).toEqual([null, null, null, 2]);
  });

  it("묶음은 그룹 경계를 넘지 않고, 경계 아래에 클리핑 요소가 있으면 그 요소가 기준이다", () => {
    expect(bases("-a", "ca", "cb", "cb")).toEqual([null, 0, 1, 1]);
    expect(bases("-", "ca", "ca", "c")).toEqual([null, 0, 0, 2]);
  });

  it("요소가 많아도 한 번만 훑는다", () => {
    const items = Array.from({ length: 20_000 }, (_, index) => ({ clipped: index > 0, groupId: null }));
    const result = studioClipBaseIndexes(items);
    expect(result[0]).toBeNull();
    expect(new Set(result.slice(1))).toEqual(new Set([0]));
  });
});
