// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";

import { STUDIO_TACTILE_TICK_MS, triggerTactileTick } from "./studio-tactile-feedback";

const originalVibrateDescriptor = Object.getOwnPropertyDescriptor(navigator, "vibrate");
const originalMatchMedia = window.matchMedia;

function mockReducedMotion(matches: boolean): void {
  window.matchMedia = vi.fn().mockImplementation((query: string) => ({
    matches: query === "(prefers-reduced-motion: reduce)" ? matches : false,
    media: query,
    onchange: null,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    addListener: vi.fn(),
    removeListener: vi.fn(),
    dispatchEvent: vi.fn(),
  })) as unknown as typeof window.matchMedia;
}

function setNavigatorVibrate(value: unknown): void {
  Object.defineProperty(navigator, "vibrate", {
    configurable: true,
    writable: true,
    value,
  });
}

afterEach(() => {
  window.matchMedia = originalMatchMedia;
  if (originalVibrateDescriptor) {
    Object.defineProperty(navigator, "vibrate", originalVibrateDescriptor);
  } else {
    Reflect.deleteProperty(navigator, "vibrate");
  }
  vi.restoreAllMocks();
});

describe("triggerTactileTick", () => {
  it("모션 축소가 꺼져 있고 navigator.vibrate가 있으면 8ms 미세 진동을 보낸다", () => {
    mockReducedMotion(false);
    const vibrate = vi.fn().mockReturnValue(true);
    setNavigatorVibrate(vibrate);

    expect(STUDIO_TACTILE_TICK_MS).toBe(8);
    expect(triggerTactileTick()).toBe(true);
    expect(vibrate).toHaveBeenCalledOnce();
    expect(vibrate).toHaveBeenCalledWith(8);
  });

  it("prefers-reduced-motion: reduce가 켜져 있으면 진동하지 않는다", () => {
    mockReducedMotion(true);
    const vibrate = vi.fn().mockReturnValue(true);
    setNavigatorVibrate(vibrate);

    expect(triggerTactileTick()).toBe(false);
    expect(vibrate).not.toHaveBeenCalled();
  });

  it("navigator.vibrate가 없거나 예외를 던져도 안전하게 false를 반환한다", () => {
    mockReducedMotion(false);
    setNavigatorVibrate(undefined);
    expect(triggerTactileTick()).toBe(false);

    setNavigatorVibrate(vi.fn(() => {
      throw new DOMException("blocked", "SecurityError");
    }));
    expect(() => triggerTactileTick()).not.toThrow();
    expect(triggerTactileTick()).toBe(false);
  });

  it("잘못된 지속 시간은 무시하고 지나치게 긴 값은 20ms 이하로 제한한다", () => {
    mockReducedMotion(false);
    const vibrate = vi.fn().mockReturnValue(true);
    setNavigatorVibrate(vibrate);

    expect(triggerTactileTick(0)).toBe(false);
    expect(triggerTactileTick(-4)).toBe(false);
    expect(triggerTactileTick(Number.NaN)).toBe(false);
    expect(vibrate).not.toHaveBeenCalled();

    expect(triggerTactileTick(120)).toBe(true);
    expect(vibrate).toHaveBeenCalledWith(20);
  });
});
