import { describe, expect, it } from "vitest";

import { formatCount, formatNumber } from "./format";

describe("format", () => {
  it("formatNumber는 항상 ko-KR 천 단위 구분을 적용한다", () => {
    expect(formatNumber(1234567)).toBe("1,234,567");
    expect(formatNumber(0)).toBe("0");
  });

  it("formatCount는 만·억·천 단위로 축약한다", () => {
    expect(formatCount(980)).toBe("980");
    expect(formatCount(1200)).toBe("1.2천");
    expect(formatCount(12345)).toBe("1.2만");
    expect(formatCount(123456789)).toBe("1.2억");
  });
});
