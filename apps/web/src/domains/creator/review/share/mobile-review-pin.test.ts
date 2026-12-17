import { describe, expect, it } from "vitest";
import { bodyWithPin, pinFromPointer } from "./mobile-review-pin";

describe("모바일 검토 핀", () => {
  it("이미지 안 좌표만 핀으로 받는다", () => {
    const rect = { left: 10, top: 20, width: 200, height: 400 };
    expect(pinFromPointer({ clientX: 110, clientY: 120, rect })).toEqual({ xRatio: 0.5, yRatio: 0.25 });
    expect(pinFromPointer({ clientX: 5, clientY: 120, rect })).toBeNull();
  });

  it("핀 위치를 본문 앞에 적어 보낸다", () => {
    expect(bodyWithPin("손 모양 확인", { xRatio: 0.5, yRatio: 0.25 }))
      .toBe("[핀 위치 가로 50% · 세로 25%] 손 모양 확인");
    expect(bodyWithPin("그냥 의견", null)).toBe("그냥 의견");
  });
});
