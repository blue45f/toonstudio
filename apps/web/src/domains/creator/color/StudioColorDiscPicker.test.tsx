// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n-core";

import { StudioColorDiscPicker } from "./StudioColorDiscPicker";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  useI18n.getState().setLang("ko");
});

function disc() {
  const change = vi.fn();
  render(<StudioColorDiscPicker value="#ff0000" onChange={change} size={168} />);
  const box = screen.getByRole("slider", { name: "명도 및 채도 선택기" });
  const hue = screen.getByRole("slider", { name: "색상환 색조 각도" });
  vi.spyOn(box, "getBoundingClientRect").mockReturnValue(new DOMRect(20, 30, 80, 80));
  return { change, box, hue };
}

describe("색상환과 채도·명도 선택", () => {
  it.each([
    [20, 30, "0%", "0%", "#ffffff"],
    [100, 30, "100%", "0%", "#ff0000"],
    [20, 110, "0%", "100%", "#000000"],
    [100, 110, "100%", "100%", "#000000"],
    [60, 70, "50%", "50%", "#804040"],
  ] as const)("좌표 (%i, %i)의 색과 표시 중심을 같은 비율로 계산한다", (clientX, clientY, left, top, hex) => {
    const { box, change } = disc();
    fireEvent.pointerDown(box, { pointerId: 3, button: 0, clientX, clientY });
    fireEvent.pointerUp(box, { pointerId: 3 });
    const marker = box.querySelector<HTMLElement>(".studio-color-marker");
    expect([marker?.style.left, marker?.style.top]).toEqual([left, top]);
    expect(box.classList.contains("overflow-hidden")).toBe(false);
    expect(change).toHaveBeenCalledExactlyOnceWith(hex);
  });

  it("창에서 줄어든 원의 실제 중심과 반지름을 기준으로 색조를 고른다", () => {
    const { hue, change } = disc();
    vi.spyOn(hue, "getBoundingClientRect").mockReturnValue(new DOMRect(16, 22, 128, 128));
    fireEvent.pointerDown(hue, { pointerId: 1, button: 0, clientX: 80, clientY: 150 });
    expect(hue.getAttribute("aria-valuenow")).toBe("90");
    expect(change).toHaveBeenLastCalledWith("#80ff00");
    fireEvent.pointerMove(hue, { pointerId: 1, clientX: 16, clientY: 86 });
    expect(change).toHaveBeenLastCalledWith("#00ffff");
    fireEvent.pointerUp(hue, { pointerId: 1 });
    fireEvent.lostPointerCapture(hue, { pointerId: 1 });
    expect(change).toHaveBeenCalledTimes(2);
  });

  it("다른 손가락을 무시하고 경계 밖에서는 끝 색을 유지하며 캡처를 잃으면 원래 색으로 복구한다", () => {
    const { box, hue, change } = disc();
    fireEvent.pointerDown(box, { pointerId: 9, button: 2, clientX: 90, clientY: 90 });
    expect(change).not.toHaveBeenCalled();
    fireEvent.pointerDown(box, { pointerId: 1, button: 0, clientX: 60, clientY: 70 });
    expect(box.hasPointerCapture(1)).toBe(true);
    fireEvent.pointerDown(hue, { pointerId: 2, button: 0 });
    fireEvent.pointerMove(box, { pointerId: 2, clientX: 20, clientY: 30 });
    fireEvent.pointerUp(box, { pointerId: 2 });
    expect(change).toHaveBeenCalledExactlyOnceWith("#804040");
    fireEvent.pointerMove(box, { pointerId: 1, clientX: -25, clientY: -25 });
    expect(change).toHaveBeenLastCalledWith("#ffffff");
    fireEvent.lostPointerCapture(box, { pointerId: 1 });
    expect(box.hasPointerCapture(1)).toBe(false);
    expect(change).toHaveBeenLastCalledWith("#ff0000");
    fireEvent.pointerDown(box, { pointerId: 4, button: 0, clientX: 80, clientY: 98 });
    fireEvent.pointerCancel(box, { pointerId: 4 });
    expect(change).toHaveBeenLastCalledWith("#ff0000");
    expect(change).toHaveBeenCalledTimes(5);
  });

  it("방향키와 Shift로 미세·큰 조절을 구분하고 한글 조합은 가로채지 않는다", () => {
    const { box, hue, change } = disc();
    fireEvent.keyDown(hue, { key: "ArrowLeft", isComposing: true });
    fireEvent.keyDown(box, { key: "End", keyCode: 229 });
    expect(change).not.toHaveBeenCalled();
    fireEvent.keyDown(hue, { key: "ArrowLeft", shiftKey: true });
    expect(hue.getAttribute("aria-valuenow")).toBe("345");
    fireEvent.keyDown(box, { key: "ArrowLeft" });
    fireEvent.keyDown(box, { key: "ArrowDown", shiftKey: true });
    expect(box.getAttribute("aria-valuetext")).toBe("채도 98%, 명도 90%");
  });

  it("영어 화면에서 키보드 조작법과 현재값을 함께 알려 준다", () => {
    useI18n.getState().setLang("en");
    render(<StudioColorDiscPicker value="#ffffff" onChange={vi.fn()} />);
    const box = screen.getByRole("slider", { name: "Brightness and saturation", description: /Left and right/u });
    expect(box.getAttribute("aria-valuetext")).toBe("Saturation 0%, brightness 100%");
    expect(screen.getByRole("slider", { name: "Hue on the wheel" })).toBeTruthy();
  });
});
