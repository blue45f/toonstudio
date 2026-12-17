import { describe, expect, it } from "vitest";

import {
  formatProductionDateTime,
  formatProductionDay,
  formatProductionDday,
  formatProductionRelative,
  formatProductionSeoulDate,
  formatProductionShortDateTime,
  nextProductionMidnight,
  productionDaysUntil,
  productionSeoulDateIso,
  productionReleaseSlot,
} from "./production-format";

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

describe("공통 날짜·시각 표기", () => {
  it("읽을 수 없는 값은 각 표기의 대체 문구를 쓴다", () => {
    expect(formatProductionShortDateTime("not-a-date")).toBe("—");
    expect(formatProductionDateTime(null, "미정")).toBe("미정");
    expect(formatProductionDateTime("not-a-date", "미정")).toBe("미정");
    expect(formatProductionSeoulDate(null)).toBe("-");
    expect(formatProductionSeoulDate("not-a-date")).toBe("-");
  });

  it("서울 달력일로 날짜를 보여 준다", () => {
    // UTC 12-17 16:00은 서울 12-18 새벽이다.
    expect(formatProductionSeoulDate("2026-12-17T16:00:00Z")).toContain("12. 18");
    expect(formatProductionShortDateTime("2026-12-17T00:00:00Z")).toContain("12");
    expect(formatProductionDateTime("2026-12-17T00:00:00Z", "미정")).toContain("2026");
  });

  it("서울 자정 경계에서 날짜 문자열이 하루 밀리지 않는다", () => {
    expect(productionSeoulDateIso(Date.parse("2026-12-17T14:59:59Z"))).toBe("2026-12-17");
    expect(productionSeoulDateIso(Date.parse("2026-12-17T15:00:00Z"))).toBe("2026-12-18");
    // 윤년 2월 29일 서울 자정 직전/직후
    expect(productionSeoulDateIso(Date.parse("2028-02-28T15:00:00Z"))).toBe("2028-02-29");
    expect(productionDaysUntil("2028-02-29", Date.parse("2028-02-28T15:00:00Z"))).toBe(0);
  });

  it("상대 시간 경계와 깨진·미래 값을 고정한다", () => {
    const now = Date.parse("2026-12-17T12:00:00+09:00");
    const ago = (ms: number) => formatProductionRelative(new Date(now - ms).toISOString(), now, ko);
    expect(ago(59_999)).toBe("방금");
    expect(ago(60_000)).toBe("1분 전");
    expect(ago(59 * 60_000)).toBe("59분 전");
    expect(ago(60 * 60_000)).toBe("1시간 전");
    expect(ago(23 * 3_600_000)).toBe("23시간 전");
    expect(ago(24 * 3_600_000)).toBe("1일 전");
    expect(ago(6 * 86_400_000)).toBe("6일 전");
    expect(ago(7 * 86_400_000)).toContain("10일");
    expect(formatProductionRelative("not-a-date", now, ko)).toBe("—");
    expect(formatProductionRelative(new Date(now + 60_000).toISOString(), now, ko)).toContain("17일");
  });
});
