import { describe, expect, it } from "vitest";

import { formatTrashDate, formatTrashDaysLeft } from "./studio-team-trash-api";

describe("formatTrashDaysLeft", () => {
  it("남은 일수를 읽기 쉽게 표기한다", () => {
    expect(formatTrashDaysLeft(30)).toBe("30일 남았어요");
    expect(formatTrashDaysLeft(1)).toBe("1일 남았어요");
    expect(formatTrashDaysLeft(0)).toBe("오늘 삭제돼요");
    expect(formatTrashDaysLeft(-3)).toBe("오늘 삭제돼요");
  });
});

describe("formatTrashDate", () => {
  it("ISO 날짜를 한국어 날짜로 표기한다", () => {
    expect(formatTrashDate("2026-12-31T10:00:00.000Z")).toContain("2026년");
    expect(formatTrashDate("not-a-date")).toBe("not-a-date");
  });
});
