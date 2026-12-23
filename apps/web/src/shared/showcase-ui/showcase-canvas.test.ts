// @vitest-environment jsdom

import { describe, expect, it, vi } from "vitest";

import { createSpectacleOverlayCanvas, pickSpectacle } from "./showcase-canvas";

describe("pickSpectacle", () => {
  it("목록 안에서 원소를 고른다", () => {
    const list = ["a", "b", "c"] as const;
    let s = 11;
    const random = () => {
      s = (s * 1664525 + 1013904223) % 4294967296;
      return s / 4294967296;
    };
    for (let i = 0; i < 30; i++) {
      expect(list).toContain(pickSpectacle(random, list));
    }
  });

  it("결정적 시드로 재현 가능하다", () => {
    const make = () => {
      let s = 5;
      return () => {
        s = (s * 1664525 + 1013904223) % 4294967296;
        return s / 4294967296;
      };
    };
    const list = [1, 2, 3, 4, 5];
    expect(pickSpectacle(make(), list)).toBe(pickSpectacle(make(), list));
  });
});

describe("createSpectacleOverlayCanvas", () => {
  it("2D 컨텍스트가 없으면 null을 반환하고 예외를 던지지 않는다", () => {
    // node-canvas가 깔린 환경에서는 jsdom도 2D를 주므로, 못 받는 상황을 직접 만든다
    const getContext = vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
    const overlay = createSpectacleOverlayCanvas();
    expect(getContext).toHaveBeenCalledWith("2d");
    getContext.mockRestore();
    expect(overlay).toBeNull();
    expect(document.querySelector(".spectacle-confetti-canvas")).toBeNull();
  });
});
