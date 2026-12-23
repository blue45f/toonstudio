import { describe, expect, it } from "vitest";
import { drawTodayFortune, ZODIAC_ELEMENT_COLOR } from "@toonstudio/contracts/fortune";

import { QUICK_TODAY_COLORS, QUICK_TODAY_DIRECTIONS, QUICK_TODAY_TIME_SLOTS } from "./fortune-quick-today";
import { clockWedge, luckyBearing, luckyHours, luckySwatch } from "./fortune-lucky";

describe("행운 값 그림", () => {
  it("비개인화 풀과 별자리 색 모두에 그림이 있다", () => {
    for (const color of [...QUICK_TODAY_COLORS, ...Object.values(ZODIAC_ELEMENT_COLOR)]) expect(luckySwatch(color), color).not.toBeNull();
    for (const direction of QUICK_TODAY_DIRECTIONS) expect(luckyBearing(direction), direction).not.toBeNull();
    for (const time of QUICK_TODAY_TIME_SLOTS) expect(luckyHours(time), time).not.toBeNull();
  });

  it("사주로 고른 다섯 기운의 색·방향에도 그림이 있다", async () => {
    const elements = new Set<string>();
    for (let index = 0; index < 60; index += 1) {
      const birthDate = `${1970 + index}-${String((index % 12) + 1).padStart(2, "0")}-14`;
      const { today, luckyElement } = await drawTodayFortune([], "ara", birthDate);
      if (luckyElement) elements.add(luckyElement);
      expect(luckySwatch(today.color), today.color).not.toBeNull();
      expect(luckyBearing(today.direction), today.direction).not.toBeNull();
      expect(luckyHours(today.time), today.time).not.toBeNull();
    }
    expect([...elements].sort()).toEqual(["earth", "fire", "metal", "water", "wood"]);
  });

  it("북쪽을 위로 두고 시계 방향으로 각도를 센다", () => {
    expect(luckyBearing("북쪽")).toBe(0);
    expect(luckyBearing("동쪽")).toBe(90);
    expect(luckyBearing("남서쪽")).toBe(225);
  });

  it("시간대를 읽고 시계판 부채꼴로 바꾼다", () => {
    expect(luckyHours("오후 07시 ~ 09시")).toEqual({ half: "오후", from: 7, to: 9 });
    expect(clockWedge(12, 3, 24, 20)).toBe("M24 24L24.00 4.00A20 20 0 0 1 44.00 24.00Z");
  });

  it("모르는 값은 지어내지 않는다", () => {
    expect(luckySwatch("무지개색")).toBeNull();
    expect(luckyBearing("위쪽")).toBeNull();
    expect(luckyHours("새벽")).toBeNull();
    expect(luckyHours("오후 19시 ~ 21시")).toBeNull();
  });
});
