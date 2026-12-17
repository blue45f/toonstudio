import { describe, expect, it } from "vitest";

import { addUtcMonths } from "./membership-wallet-service-helpers";

describe("addUtcMonths", () => {
  it("목표 달에 없는 말일은 그 달의 마지막 날로 클램프한다", () => {
    expect(addUtcMonths(new Date("2026-01-31T12:34:56.789Z"), 1).toISOString())
      .toBe("2026-02-28T12:34:56.789Z");
    expect(addUtcMonths(new Date("2026-08-31T00:00:00.000Z"), 6).toISOString())
      .toBe("2027-02-28T00:00:00.000Z");
    expect(addUtcMonths(new Date("2026-03-31T00:00:00.000Z"), -1).toISOString())
      .toBe("2026-02-28T00:00:00.000Z");
  });

  it("윤년의 2월 말일을 보존한다", () => {
    expect(addUtcMonths(new Date("2024-01-31T00:00:00.000Z"), 1).toISOString())
      .toBe("2024-02-29T00:00:00.000Z");
  });

  it("존재하는 날짜는 그대로 옮기고 입력 날짜를 바꾸지 않는다", () => {
    const date = new Date("2026-12-15T01:02:03.004Z");

    expect(addUtcMonths(date, 2).toISOString()).toBe("2027-02-15T01:02:03.004Z");
    expect(date.toISOString()).toBe("2026-12-15T01:02:03.004Z");
  });
});
