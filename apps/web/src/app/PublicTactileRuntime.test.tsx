// @vitest-environment jsdom
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { setMuted, setSfxEnabled } from "@toonstudio/core/fx";
import { StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { PublicTactileRuntime } from "./PublicTactileRuntime";

import * as tactile from "@/shared/lib/tactile-touch-audio/touch-drag-physics";

function createTestSynthesizer(enabled = false) {
  return {
    isEnabled: () => enabled,
    setEnabled: vi.fn((next: boolean) => { enabled = next; }),
    play: vi.fn(() => true),
    dispose: vi.fn(),
  };
}

const instances: ReturnType<typeof createTestSynthesizer>[] = [];
const originalVibrate = Object.getOwnPropertyDescriptor(navigator, "vibrate");
const vibrate = vi.fn(() => true);

function pointerDown(target: Element, pointerType: "touch" | "pen" | "mouse") {
  const event = new Event("pointerdown", { bubbles: true });
  Object.defineProperty(event, "pointerType", { value: pointerType });
  fireEvent(target, event);
}

function appendButton() {
  const button = document.createElement("button");
  button.textContent = "다음 장면";
  document.body.append(button);
  return button;
}

beforeEach(() => {
  instances.length = 0;
  vibrate.mockClear();
  setMuted(false);
  setSfxEnabled(false);
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
  Object.defineProperty(navigator, "vibrate", { configurable: true, value: vibrate });
  vi.spyOn(tactile, "createTactileAudioSynthesizer").mockImplementation(({ enabled } = {}) => {
    const synth = createTestSynthesizer(enabled);
    instances.push(synth);
    return synth;
  });
});

afterEach(() => {
  cleanup();
  setMuted(false);
  setSfxEnabled(false);
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  if (originalVibrate) Object.defineProperty(navigator, "vibrate", originalVibrate);
  else Reflect.deleteProperty(navigator, "vibrate");
  document.body.replaceChildren();
});

describe("공개 셸 촉각 런타임", () => {
  it("설정 UI를 추가하지 않고 터치·펜의 마이크로 진동을 유지한다", () => {
    const { container } = render(<PublicTactileRuntime />);
    const button = appendButton();
    expect(container.childElementCount).toBe(0);
    pointerDown(button, "touch");
    pointerDown(button, "pen");
    pointerDown(button, "mouse");
    fireEvent.click(button);
    expect(vibrate).toHaveBeenCalledTimes(2);
    expect(vibrate).toHaveBeenCalledWith([...tactile.TACTILE_HAPTIC_PATTERNS.tap]);
    expect(instances[0]?.play).not.toHaveBeenCalled();
  });

  it("효과음 허용과 음소거 설정 변경을 같은 연결에 반영한다", () => {
    render(<PublicTactileRuntime />);
    const button = appendButton();
    const synth = instances[0];
    fireEvent.click(button);
    expect(synth?.play).not.toHaveBeenCalled();

    act(() => { setSfxEnabled(true); });
    fireEvent.click(button);
    expect(synth?.play).toHaveBeenCalledExactlyOnceWith("tap");

    act(() => { setMuted(true); });
    fireEvent.click(button);
    expect(synth?.play).toHaveBeenCalledTimes(1);

    act(() => { setMuted(false); });
    fireEvent.click(button);
    expect(synth?.play).toHaveBeenCalledTimes(2);

    act(() => { setSfxEnabled(false); });
    fireEvent.click(button);
    expect(synth?.play).toHaveBeenCalledTimes(2);
    expect(instances).toHaveLength(1);
  });

  it("공개 셸을 떠나면 이벤트 연결과 오디오 자원을 정리한다", () => {
    setSfxEnabled(true);
    const { unmount } = render(<PublicTactileRuntime />);
    const button = appendButton();
    const synth = instances[0];
    pointerDown(button, "touch");
    fireEvent.click(button);
    expect(vibrate).toHaveBeenCalledTimes(1);
    expect(synth?.play).toHaveBeenCalledTimes(1);

    unmount();
    pointerDown(button, "touch");
    fireEvent.click(button);
    expect(vibrate).toHaveBeenCalledTimes(1);
    expect(synth?.play).toHaveBeenCalledTimes(1);
    expect(synth?.dispose).toHaveBeenCalledTimes(1);
  });

  it("StrictMode 재마운트에서도 클릭 한 번에 한 연결만 반응한다", () => {
    setSfxEnabled(true);
    const { unmount } = render(<StrictMode><PublicTactileRuntime /></StrictMode>);
    const button = appendButton();
    expect(instances).toHaveLength(2);
    pointerDown(button, "touch");
    fireEvent.click(button);
    expect(vibrate).toHaveBeenCalledTimes(1);
    expect(instances[0]?.play).not.toHaveBeenCalled();
    expect(instances[0]?.dispose).toHaveBeenCalledTimes(1);
    expect(instances[1]?.play).toHaveBeenCalledExactlyOnceWith("tap");
    unmount();
    expect(instances[1]?.dispose).toHaveBeenCalledTimes(1);
  });
});
