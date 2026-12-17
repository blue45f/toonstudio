// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";

import { preferredScrollBehavior } from "./preferred-scroll-behavior";

describe("preferredScrollBehavior", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("움직임 줄이기가 켜져 있으면 즉시 스크롤한다", () => {
    window.matchMedia = vi.fn(() => ({ matches: true }) as MediaQueryList);
    expect(preferredScrollBehavior()).toBe("auto");
  });

  it("움직임 줄이기가 꺼져 있으면 부드럽게 스크롤한다", () => {
    window.matchMedia = vi.fn(() => ({ matches: false }) as MediaQueryList);
    expect(preferredScrollBehavior()).toBe("smooth");
  });
});
