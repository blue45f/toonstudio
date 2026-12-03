// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { createRef } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { StudioDrawingTabletPenPrompt } from "./StudioDrawingTabletPenPrompt";

const ASKED_KEY = "toonstudio-studio-tablet-pen-finger-asked";

function pointer(target: EventTarget, type: string, pointerType: string) {
  const event = new Event(type, { bubbles: true, cancelable: true }) as Event & { pointerType: string };
  Object.defineProperty(event, "pointerType", { value: pointerType });
  act(() => { target.dispatchEvent(event); });
}

function mount(oneFingerDrag: "draw" | "pan" | "none" = "draw") {
  const rootRef = createRef<HTMLDivElement>();
  const onUseFingerPan = vi.fn();
  const view = render(
    <div ref={rootRef} data-testid="root">
      <button type="button" data-studio-canvas-viewport data-testid="viewport"><canvas data-testid="canvas" /></button>
      <StudioDrawingTabletPenPrompt rootRef={rootRef} oneFingerDrag={oneFingerDrag} onUseFingerPan={onUseFingerPan} />
    </div>,
  );
  return { ...view, onUseFingerPan, canvas: screen.getByTestId("canvas") };
}

beforeEach(() => { localStorage.clear(); });
afterEach(() => { cleanup(); localStorage.clear(); });

describe("태블릿 펜 첫 입력 질문", () => {
  it("펜이 처음 닿았다 떨어진 뒤에 한 번 묻고, '바꾸기'를 눌러야만 손가락을 화면 이동으로 바꾼다", () => {
    const { canvas, onUseFingerPan } = mount();
    expect(screen.queryByRole("dialog")).toBeNull();
    pointer(canvas, "pointerdown", "pen");
    // 그리는 동안에는 띄우지 않는다.
    expect(screen.queryByRole("dialog")).toBeNull();
    pointer(window, "pointerup", "pen");
    const dialog = screen.getByRole("dialog", { name: "손가락은 화면 이동으로 바꿀까요?" });
    expect(dialog.getAttribute("aria-modal")).toBe("false");
    expect(onUseFingerPan).not.toHaveBeenCalled();
    expect(document.activeElement).not.toBe(screen.getByRole("button", { name: "바꾸기" }));
    fireEvent.click(screen.getByRole("button", { name: "바꾸기" }));
    expect(onUseFingerPan).toHaveBeenCalledOnce();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(localStorage.getItem(ASKED_KEY)).toBe("1");
  });

  it("'그대로 두기'나 Esc는 설정을 바꾸지 않고 닫으며, 다시 열어도 또 묻지 않는다", () => {
    const first = mount();
    pointer(first.canvas, "pointerdown", "pen");
    pointer(window, "pointerup", "pen");
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(first.onUseFingerPan).not.toHaveBeenCalled();
    cleanup();

    const second = mount();
    pointer(second.canvas, "pointerdown", "pen");
    pointer(window, "pointerup", "pen");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(second.onUseFingerPan).not.toHaveBeenCalled();
  });

  it("손가락·마우스 입력에는 묻지 않고, 손가락이 이미 화면 이동이면 묻지 않는다", () => {
    const touch = mount();
    pointer(touch.canvas, "pointerdown", "touch");
    pointer(window, "pointerup", "touch");
    pointer(touch.canvas, "pointerdown", "mouse");
    pointer(window, "pointerup", "mouse");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(localStorage.getItem(ASKED_KEY)).toBeNull();
    cleanup();

    const pan = mount("pan");
    pointer(pan.canvas, "pointerdown", "pen");
    pointer(window, "pointerup", "pen");
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("'그대로 두기'를 누르면 닫히고 설정 변경을 부르지 않는다", () => {
    const { canvas, onUseFingerPan } = mount();
    pointer(canvas, "pointerdown", "pen");
    pointer(window, "pointerup", "pen");
    fireEvent.click(screen.getByRole("button", { name: "그대로 두기" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(onUseFingerPan).not.toHaveBeenCalled();
  });

  it("뜰 때 알림 자리로 한 번 읽히고, 카드 안에서 닫으면 초점이 body가 아니라 캔버스로 돌아간다", () => {
    const { canvas } = mount();
    const status = screen.getByRole("status");
    expect(status.getAttribute("aria-live")).toBe("polite");
    expect(status.textContent).toBe("");
    pointer(canvas, "pointerdown", "pen");
    pointer(window, "pointerup", "pen");
    expect(status.textContent).toBe("손가락은 화면 이동으로 바꿀까요?");
    const keep = screen.getByRole("button", { name: "그대로 두기" });
    keep.focus();
    fireEvent.click(keep);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(screen.getByTestId("viewport"));
  });

  it("카드를 열 때 초점이 있던 곳으로 '바꾸기' 뒤 초점을 돌려놓는다", () => {
    const { canvas, onUseFingerPan } = mount();
    const opener = document.createElement("button");
    document.body.append(opener);
    opener.focus();
    pointer(canvas, "pointerdown", "pen");
    pointer(window, "pointerup", "pen");
    const pan = screen.getByRole("button", { name: "바꾸기" });
    pan.focus();
    fireEvent.click(pan);
    expect(onUseFingerPan).toHaveBeenCalledOnce();
    expect(document.activeElement).toBe(opener);
    opener.remove();
  });

  it("Esc는 카드만 닫고 다른 Esc 처리(선택 해제 등)로 번지지 않는다", () => {
    const { canvas } = mount();
    const other = vi.fn();
    document.addEventListener("keydown", other);
    pointer(canvas, "pointerdown", "pen");
    pointer(window, "pointerup", "pen");
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(other).not.toHaveBeenCalled();
    // 카드가 닫힌 뒤의 Esc는 원래대로 다른 처리로 간다.
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(other).toHaveBeenCalledOnce();
    document.removeEventListener("keydown", other);
  });

  it("'바꾸기'는 강조색 테두리를 쓰지 않는다(화면의 강조색은 손에 든 도구 한 곳)", () => {
    const { canvas } = mount();
    pointer(canvas, "pointerdown", "pen");
    pointer(window, "pointerup", "pen");
    const pan = screen.getByRole("button", { name: "바꾸기" });
    expect(pan.className).not.toMatch(/(^|\s)border-accent(\s|$)/);
    expect(pan.className).toContain("border-line-strong");
  });
});
