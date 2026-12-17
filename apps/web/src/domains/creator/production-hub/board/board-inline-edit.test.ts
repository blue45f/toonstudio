import { describe, expect, it } from "vitest";

import { dueAtFromSeoulDate, isSameSeoulDate, seoulDateInputValue } from "./board-inline-edit";

describe("카드 기한 날짜 입력 (서울 기준)", () => {
  it("UTC로는 전날이어도 서울 날짜로 주고받는다", () => {
    // 2026-12-17T15:30Z = 서울 12-18 00:30
    expect(seoulDateInputValue("2026-12-17T15:30:00Z")).toBe("2026-12-18");
    expect(dueAtFromSeoulDate("2026-12-18")).toBe("2026-12-18T14:59:59.999Z");
    expect(isSameSeoulDate("2026-12-17T15:30:00Z", "2026-12-18")).toBe(true);
  });

  it("윤년·없는 날짜·깨진 값을 가른다", () => {
    expect(dueAtFromSeoulDate("2028-02-29")).toBe("2028-02-29T14:59:59.999Z");
    expect(dueAtFromSeoulDate("2026-02-29")).toBeNull();
    expect(dueAtFromSeoulDate("2026-13-01")).toBeNull();
    expect(seoulDateInputValue("not-a-date")).toBe("");
    expect(seoulDateInputValue(null)).toBe("");
  });
});
