import { describe, expect, it } from "vitest";

import { toggleDynamicText } from "./studio-dynamic-text";

describe("toggleDynamicText", () => {
  it("스위치를 켜고 꺼도 글꼴·크기·색·문장이 남는다", () => {
    const source = {
      text: "대사가 남는다",
      font: "Pretendard",
      fontSize: 22,
      fill: "#222222",
      fontStyle: "bold" as const,
      letterSpacing: 0.5,
      dynamicText: false,
    };
    const enabled = toggleDynamicText(source);
    expect(enabled.dynamicText).toBe(true);
    expect(enabled.text).toBe(source.text);
    expect(enabled.fontSize).toBe(22);
    expect(enabled.fill).toBe("#222222");
    expect(enabled.font).toBe("Pretendard");
    const disabled = toggleDynamicText(enabled);
    expect(disabled.dynamicText).toBe(false);
    expect(disabled).toMatchObject(source);
  });
});
