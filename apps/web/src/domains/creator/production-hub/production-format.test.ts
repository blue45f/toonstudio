import { describe, expect, it } from "vitest";

import { formatProductionDay, formatProductionDday, nextProductionMidnight, productionDaysUntil, productionReleaseSlot } from "./production-format";

const ko = (text: string) => text;
const en = (_ko: string, text: string) => text;

describe("D-day 표기", () => {
  it("남은 날짜는 D-N, 오늘은 오늘, 지난 마감은 N일 지남으로 쓴다", () => {
    expect(formatProductionDday(3, ko)).toBe("D-3");
    expect(formatProductionDday(1, ko)).toBe("D-1");
    expect(formatProductionDday(0, ko)).toBe("오늘");
    expect(formatProductionDday(-2, ko)).toBe("2일 지남");
    expect(formatProductionDday(null, ko)).toBe("마감 미정");
  });

  it("영문도 같은 문법을 쓴다", () => {
    expect(formatProductionDday(3, en)).toBe("D-3");
    expect(formatProductionDday(0, en)).toBe("Today");
    expect(formatProductionDday(-2, en)).toBe("2d overdue");
    expect(formatProductionDday(null, en)).toBe("No due date");
  });
});

describe("연재 일정의 한국 시각", () => {
  it("자정과 연말을 넘겨도 달력, 공개일과 남은 날짜가 같다", () => {
    const now = Date.parse("2026-12-31T14:59:59Z");
    const launch = "2026-12-31T15:00:00Z";
    expect(nextProductionMidnight(now)).toBe(Date.parse(launch));
    expect(productionDaysUntil(launch, now)).toBe(1);
    expect(productionDaysUntil("2027-01-01", now + 1000)).toBe(0);
    expect(productionDaysUntil("2026-12-31", now + 1000)).toBe(-1);
    expect(formatProductionDay(launch, "", "ko-KR")).toBe(formatProductionDay("2027-01-01", ""));
    expect(productionReleaseSlot(launch, "en-US")).toMatchObject({ day: "Jan 1", clock: "00:00" });
    expect(productionReleaseSlot("2027-01-01T00:00:00")?.time).toBe(Date.parse(launch));
    expect(productionReleaseSlot("2026-12-31T10:00:00-05:00")?.time).toBe(Date.parse(launch));
  });

  it("날짜만 지정하면 그날 내내 표시하고 없는 시각은 만들지 않는다", () => {
    expect(productionReleaseSlot("2027-01-01")).toMatchObject({
      clock: null, iso: "2027-01-01", through: Date.parse("2027-01-01T14:59:59.999Z"),
    });
    expect(productionReleaseSlot(null)).toBeNull();
    expect(productionReleaseSlot("2026-02-29")).toBeNull();
    expect(productionDaysUntil("2026-02-30", 0)).toBeNull();
    expect(formatProductionDay("2026-02-30", "미정")).toBe("미정");
  });
});
