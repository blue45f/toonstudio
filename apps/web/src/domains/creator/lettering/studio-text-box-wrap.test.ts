import { describe, expect, it } from "vitest";

import { lineWidths, wrapTextInBox } from "./studio-text-box-wrap";

describe("wrapTextInBox", () => {
  it("한글 문장을 상자 너비 안에서 글자 단위로 나눈다", () => {
    const wrapped = wrapTextInBox("하늘고래가바다를건넌다", 40, 16);
    expect(wrapped).toContain("\n");
    expect(wrapped.replaceAll("\n", "")).toBe("하늘고래가바다를건넌다");
    for (const width of lineWidths(wrapped, 16)) {
      expect(width).toBeLessThanOrEqual(40);
    }
  });

  it("라틴 낱말은 상자에 들어가면 쪼개지 않고, 이미 있는 줄바꿈은 유지한다", () => {
    const wrapped = wrapTextInBox("alpha beta\ngamma", 120, 16);
    expect(wrapped.startsWith("alpha beta")).toBe(true);
    expect(wrapped.endsWith("gamma")).toBe(true);
    expect(wrapped.split("\n").length).toBeGreaterThanOrEqual(2);
  });

  it("상자가 글자보다 좁으면 원문을 그대로 둔다", () => {
    expect(wrapTextInBox("가나다", 8, 16)).toBe("가나다");
  });
});
