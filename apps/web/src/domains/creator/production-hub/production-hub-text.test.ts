import { describe, expect, it, vi } from "vitest";

import { hubLabelText } from "./production-hub-text";

describe("hubLabelText", () => {
  it("자리표시 값을 번역한 형식 문자열에 채운다", () => {
    const bt = vi.fn((ko: string) => ko);
    expect(
      hubLabelText(bt, { ko: "필수 수정 {v0}개", en: "Resolve {v0}", values: { v0: 2 } }),
    ).toBe("필수 수정 2개");
    expect(bt).toHaveBeenCalledWith("필수 수정 {v0}개", "Resolve {v0}");
  });

  it("ko와 en이 같은 데이터값은 번역 등록 없이 그대로 보여 준다", () => {
    const bt = vi.fn((ko: string) => ko);
    expect(hubLabelText(bt, { ko: "심야의 추격전", en: "심야의 추격전" })).toBe("심야의 추격전");
    expect(bt).not.toHaveBeenCalled();
  });
});
