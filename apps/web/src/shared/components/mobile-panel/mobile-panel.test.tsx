// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { GestureHint } from "./GestureHint";
import { MobileBottomSheet } from "./MobileBottomSheet";
import { useMobilePanelSwipe } from "./use-mobile-panel-swipe";
import {
  collapseMobilePanelSnap,
  decideMobilePanelSwipe,
  hasSeenMobilePanelHint,
  markMobilePanelHintSeen,
  mobilePanelDragOffset,
  mobilePanelSizeStyle,
  nextMobilePanelSnap,
} from "./mobile-panel-model";

afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

describe("모바일 패널 스와이프 판정", () => {
  it("헤더 여백은 끌 수 있고 그 안의 링크와 닫기 아이콘은 직접 누를 수 있다", () => {
    const dismiss = vi.fn();
    const capture = vi.fn();
    function SwipableHeader() {
      const swipe = useMobilePanelSwipe({ snap: "full", dismissOnly: true, onDismiss: dismiss });
      return <header {...swipe.handlers}>
        <span>전체 메뉴</span>
        <a href="/help">도움말</a>
        <button type="button"><svg data-testid="close-icon" /></button>
      </header>;
    }
    render(<SwipableHeader />);
    const header = screen.getByRole("banner");
    header.setPointerCapture = capture;
    const drag = (target: Element) => {
      fireEvent.pointerDown(target, { pointerId: 1, clientY: 20, isPrimary: true, button: 0 });
      fireEvent.pointerUp(target, { pointerId: 1, clientY: 180, isPrimary: true, button: 0 });
    };
    drag(screen.getByTestId("close-icon"));
    drag(screen.getByRole("link"));
    expect(capture).not.toHaveBeenCalled();
    expect(dismiss).not.toHaveBeenCalled();
    drag(screen.getByText("전체 메뉴"));
    expect(capture).toHaveBeenCalledTimes(1);
    expect(dismiss).toHaveBeenCalledTimes(1);
  });

  it("거리나 속도 중 하나만 넘어도 확정한다", () => {
    expect(decideMobilePanelSwipe({ deltaY: 90, velocityY: 0.1, snap: "medium" })).toBe("collapse");
    expect(decideMobilePanelSwipe({ deltaY: 30, velocityY: 0.8, snap: "medium" })).toBe("collapse");
    expect(decideMobilePanelSwipe({ deltaY: -90, velocityY: 0, snap: "medium" })).toBe("expand");
  });

  it("compact에서 아래로 밀 때만 닫히고, 닫기 전용 패널은 바로 닫힌다", () => {
    expect(decideMobilePanelSwipe({ deltaY: 90, velocityY: 0, snap: "compact" })).toBe("dismiss");
    expect(decideMobilePanelSwipe({ deltaY: 90, velocityY: 0, snap: "full", dismissOnly: true })).toBe("dismiss");
    expect(decideMobilePanelSwipe({ deltaY: -90, velocityY: 0, snap: "full" })).toBe("stay");
  });

  it("슬롭 미만은 탭, 임계값 미만은 원래 단계로 돌아간다", () => {
    expect(decideMobilePanelSwipe({ deltaY: 3, velocityY: 0.05, snap: "medium" })).toBe("tap");
    expect(decideMobilePanelSwipe({ deltaY: 40, velocityY: 0.2, snap: "medium" })).toBe("stay");
    expect(decideMobilePanelSwipe({ deltaY: Number.NaN, velocityY: 0, snap: "medium" })).toBe("stay");
  });

  it("단계 순환과 축소 규칙이 편집기 시트와 같다", () => {
    expect(nextMobilePanelSnap("compact")).toBe("medium");
    expect(nextMobilePanelSnap("full")).toBe("compact");
    expect(collapseMobilePanelSnap("compact")).toBeNull();
    expect(mobilePanelSizeStyle("medium").height).toContain("58dvh");
    expect(mobilePanelDragOffset(-100)).toBe(-35);
    expect(mobilePanelDragOffset(50)).toBe(50);
  });
});

describe("제스처 힌트", () => {
  it("처음 한 번만 보이고 닫으면 기억한다", () => {
    const view = render(<GestureHint panelId="test-panel" />);
    expect(screen.getByText(/손잡이를 위아래로 밀어/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "힌트 닫기" }));
    expect(screen.queryByText(/손잡이를 위아래로 밀어/)).toBeNull();
    expect(hasSeenMobilePanelHint("test-panel")).toBe(true);
    view.unmount();
    render(<GestureHint panelId="test-panel" />);
    expect(screen.queryByText(/손잡이를 위아래로 밀어/)).toBeNull();
  });

  it("제스처 성공 표시로도 숨길 수 있다", () => {
    markMobilePanelHintSeen("used-panel");
    render(<GestureHint panelId="used-panel" />);
    expect(screen.queryByText(/손잡이를 위아래로 밀어/)).toBeNull();
  });
});

describe("모바일 하단 시트", () => {
  it("손잡이 탭으로 크기가 순환하고 키보드로도 조절된다", () => {
    render(
      <MobileBottomSheet panelId="sheet-a" title="필터" open onClose={() => {}}>
        <p>본문</p>
      </MobileBottomSheet>,
    );
    const handle = screen.getByRole("slider", { name: /필터 크기 조절/ });
    expect(handle.getAttribute("aria-valuenow")).toBe("1");
    expect(handle.className).toContain("min-h-11");
    fireEvent.keyDown(handle, { key: "ArrowUp" });
    expect(screen.getByRole("slider", { name: /필터 크기 조절/ }).getAttribute("aria-valuenow")).toBe("2");
    fireEvent.keyDown(handle, { key: "ArrowDown" });
    fireEvent.keyDown(handle, { key: "ArrowDown" });
    expect(screen.getByRole("slider", { name: /필터 크기 조절/ }).getAttribute("aria-valuenow")).toBe("0");
  });

  it("배경 탭, X, Esc로 닫힌다", () => {
    const onClose = vi.fn();
    const view = render(
      <MobileBottomSheet panelId="sheet-b" title="필터" open onClose={onClose}>
        <p>본문</p>
      </MobileBottomSheet>,
    );
    fireEvent.pointerDown(view.container.querySelector("[data-mobile-panel-backdrop]")!);
    expect(onClose).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "필터 닫기" }));
    expect(onClose).toHaveBeenCalledTimes(2);
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(3);
  });

  it("아래로 길게 밀면 축소되고 compact에서는 닫힌다", () => {
    const onClose = vi.fn();
    render(
      <MobileBottomSheet panelId="sheet-c" title="필터" open onClose={onClose} initialSnap="compact">
        <p>본문</p>
      </MobileBottomSheet>,
    );
    const handle = screen.getByRole("slider", { name: /필터 크기 조절/ });
    fireEvent.pointerDown(handle, { pointerId: 1, clientY: 100, isPrimary: true, button: 0, timeStamp: 0 });
    fireEvent.pointerMove(handle, { pointerId: 1, clientY: 220, timeStamp: 100 });
    fireEvent.pointerUp(handle, { pointerId: 1, clientY: 220, timeStamp: 120 });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("열리면 본문 스크롤을 잠그고 Tab을 시트 안에 가두며, 닫으면 포커스를 돌려준다", () => {
    const opener = document.createElement("button");
    opener.textContent = "열기";
    document.body.append(opener);
    opener.focus();
    const view = render(
      <MobileBottomSheet panelId="sheet-focus" title="필터" open onClose={() => {}}>
        <button type="button">본문 버튼</button>
      </MobileBottomSheet>,
    );
    expect(document.body.style.overflow).toBe("hidden");
    const close = screen.getByRole("button", { name: "필터 닫기" });
    const bodyButton = screen.getByRole("button", { name: "본문 버튼" });
    bodyButton.focus();
    fireEvent.keyDown(document, { key: "Tab" });
    expect(document.activeElement).toBe(screen.getByRole("slider", { name: /필터 크기 조절/ }));
    fireEvent.keyDown(document, { key: "Tab", shiftKey: true });
    expect(document.activeElement).toBe(bodyButton);
    expect(close).toBeTruthy();
    view.unmount();
    expect(document.body.style.overflow).toBe("");
    expect(document.activeElement).toBe(opener);
    opener.remove();
  });

  it("닫혀 있으면 아무것도 그리지 않는다", () => {
    render(
      <MobileBottomSheet panelId="sheet-d" title="필터" open={false} onClose={() => {}}>
        <p>본문</p>
      </MobileBottomSheet>,
    );
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
