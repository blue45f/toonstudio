import { describe, expect, it } from "vitest";
import { bodyWithPin, pinFromPointer, splitPinnedBody } from "./mobile-review-pin";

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

  it("본문 앞에 적힌 자리를 다시 읽어 글과 나눈다", () => {
    expect(splitPinnedBody("[핀 위치 가로 50% · 세로 25%] 손 모양 확인\n둘째 줄"))
      .toEqual({ pin: { xRatio: 0.5, yRatio: 0.25 }, text: "손 모양 확인\n둘째 줄" });
    expect(splitPinnedBody("그냥 의견")).toEqual({ pin: null, text: "그냥 의견" });
    // 서버가 앞뒤 빈칸을 다듬어 자리만 남은 의견.
    expect(splitPinnedBody("[핀 위치 가로 0% · 세로 100%]")).toEqual({ pin: { xRatio: 0, yRatio: 1 }, text: "" });
  });

  it("그림 밖을 가리키거나 글 가운데 있는 표시는 사람이 쓴 글로 둔다", () => {
    for (const body of ["[핀 위치 가로 130% · 세로 10%] 위쪽", "여기 [핀 위치 가로 10% · 세로 10%] 확인", "[핀 위치 가로 -5% · 세로 10%] 왼쪽"]) {
      expect(splitPinnedBody(body)).toEqual({ pin: null, text: body });
    }
  });

  it("긴 페이지에서도 자리가 어긋나지 않게 소수 한 자리까지 적는다", () => {
    const sent = bodyWithPin("여기", { xRatio: 0.3333, yRatio: 0.1234 });
    expect(sent).toBe("[핀 위치 가로 33.3% · 세로 12.3%] 여기");
    const { pin } = splitPinnedBody(sent);
    // 10,000px 페이지에서 1% 단위는 50px까지 어긋난다.
    expect(Math.abs((pin?.yRatio ?? 0) * 10_000 - 1_234)).toBeLessThanOrEqual(5);
  });
});
