// @vitest-environment jsdom
import { cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  openStudioInspectorRouteSurface, requestStudioInspectorPanelOpen, STUDIO_INSPECTOR_PANEL_OPEN_EVENT,
  useStudioCompactInspectorOpen,
} from "./studio-inspector-route-open";

import type { DrawingClarityState } from "../studio-cuttoon-editor/StudioDrawingClarityContext";
import type { StudioMobileSheet } from "../StudioMobileEditingDock";

function clarity(): DrawingClarityState {
  return {
    active: true, available: true, panel: null,
    open: vi.fn(), reveal: vi.fn(), close: vi.fn(), chooseSimple: vi.fn(), showSavedLayout: vi.fn(),
  };
}
function editor() {
  const root = document.createElement("div");
  const trigger = document.createElement("button");
  trigger.dataset.studioSelectionPropertiesTrigger = "true";
  root.append(trigger); document.body.append(root);
  return { root, trigger, ref: { current: root } };
}
function input(root: HTMLElement, mobileSheetTarget: StudioMobileSheet | null) {
  return {
    editor: root, route: { primary: "properties", image: "quick" } as const, mobileSheetTarget,
    selectRoute: vi.fn(), setRightPanelOpen: vi.fn(), setSelectionReturnFocus: vi.fn(),
    scheduleMobileSheet: vi.fn((_sheet: StudioMobileSheet, beforeOpen?: () => void) => beforeOpen?.()),
  };
}

afterEach(() => { cleanup(); document.body.replaceChildren(); });

describe("호스트 인스펙터 경로와 실제 작업면 소유자", () => {
  it("검색에서 직접 고른 패널만 첫 입력 전에도 열고 뒤따른 자동 요청은 억제한다", () => {
    const owner = editor(), panel = clarity();
    renderHook(() => useStudioCompactInspectorOpen(owner.ref, true, panel));
    const handlers = input(owner.root, "props");
    openStudioInspectorRouteSurface({ ...handlers, fromSearch: true });
    expect(panel.reveal).toHaveBeenCalledOnce();
    expect(handlers.scheduleMobileSheet).not.toHaveBeenCalled();
    openStudioInspectorRouteSurface(handlers);
    expect(panel.reveal).toHaveBeenCalledOnce();
  });

  it("간결한 셸의 layers 작업면을 열고 요청을 처리했음을 돌려준다", () => {
    const owner = editor(), panel = clarity();
    renderHook(() => useStudioCompactInspectorOpen(owner.ref, true, panel));
    expect(requestStudioInspectorPanelOpen(owner.root, owner.trigger)).toBe(true);
    expect(panel.reveal).toHaveBeenCalledWith("layers", owner.trigger);
    expect(panel.open).not.toHaveBeenCalled();
  });

  it("열려 있는 패널을 다시 요청해도 토글로 닫지 않는다", () => {
    const owner = editor(), panel = { ...clarity(), panel: "layers" as const };
    renderHook(() => useStudioCompactInspectorOpen(owner.ref, true, panel));
    requestStudioInspectorPanelOpen(owner.root, owner.trigger);
    requestStudioInspectorPanelOpen(owner.root, owner.trigger);
    expect(panel.reveal).toHaveBeenCalledTimes(2);
    expect(panel.close).not.toHaveBeenCalled();
  });

  it("다른 편집기의 패널 상태를 건드리지 않는다", () => {
    const first = editor(), second = editor(), firstPanel = clarity(), secondPanel = clarity();
    renderHook(() => {
      useStudioCompactInspectorOpen(first.ref, true, firstPanel);
      useStudioCompactInspectorOpen(second.ref, true, secondPanel);
    });
    expect(requestStudioInspectorPanelOpen(first.root, first.trigger)).toBe(true);
    expect(firstPanel.reveal).toHaveBeenCalledTimes(1);
    expect(secondPanel.reveal).not.toHaveBeenCalled();
  });

  it("일반 데스크톱과 휴대전화에서는 기존 호스트와 시트 경로로 넘긴다", () => {
    const owner = editor(), panel = clarity();
    renderHook(() => useStudioCompactInspectorOpen(owner.ref, false, panel));
    // 사용자가 한 번 누른 뒤의 요청(첫 입력 전 요청은 아래 '처음 열 때'에서 다룬다).
    window.dispatchEvent(new Event("pointerdown"));
    expect(requestStudioInspectorPanelOpen(owner.root, owner.trigger)).toBe(false);
    const desktop = input(owner.root, null);
    openStudioInspectorRouteSurface(desktop);
    expect(desktop.selectRoute).toHaveBeenCalledWith(desktop.route);
    expect(desktop.setRightPanelOpen).toHaveBeenCalledWith(true);
    expect(desktop.scheduleMobileSheet).not.toHaveBeenCalled();
    owner.trigger.focus();
    const mobile = input(owner.root, "props");
    openStudioInspectorRouteSurface(mobile);
    expect(mobile.scheduleMobileSheet).toHaveBeenCalledWith("props", expect.any(Function));
    expect(mobile.setSelectionReturnFocus).toHaveBeenCalledWith(true);
    expect(panel.reveal).not.toHaveBeenCalled();
  });

  it("간결한 태블릿 패널이 열리면 같은 속성을 모바일 모달로 중복해서 열지 않는다", () => {
    const owner = editor(), panel = clarity();
    renderHook(() => useStudioCompactInspectorOpen(owner.ref, true, panel));
    owner.trigger.focus();
    const handlers = input(owner.root, "props");
    openStudioInspectorRouteSurface(handlers);
    expect(panel.reveal).toHaveBeenCalledWith("layers", owner.trigger);
    expect(handlers.selectRoute).toHaveBeenCalledWith(handlers.route);
    expect(handlers.setRightPanelOpen).toHaveBeenCalledWith(true);
    expect(handlers.scheduleMobileSheet).not.toHaveBeenCalled();
  });

  it("revealCompactClarity=false 는 경로만 선택하고 간결한 패널을 열거나 덮어쓰지 않는다", () => {
    const owner = editor(), panel = clarity();
    renderHook(() => useStudioCompactInspectorOpen(owner.ref, true, panel));
    owner.root.dataset.studioDrawingClarity = "true";
    const handlers = { ...input(owner.root, null), revealCompactClarity: false };
    openStudioInspectorRouteSurface(handlers);
    expect(handlers.selectRoute).toHaveBeenCalledWith(handlers.route);
    expect(panel.reveal).not.toHaveBeenCalled();
    expect(handlers.setRightPanelOpen).not.toHaveBeenCalled();
  });

  it("revealCompactClarity=false 여도 사람이 한 번 입력한 뒤의 일반 데스크톱 편집기는 오른쪽 인스펙터를 연다", () => {
    const owner = editor(), panel = clarity();
    renderHook(() => useStudioCompactInspectorOpen(owner.ref, false, panel));
    const handlers = { ...input(owner.root, null), revealCompactClarity: false };
    // 첫 입력 전(편집기가 스스로 보낸 요청)에는 경로만 고르고 판을 펴지 않는다.
    openStudioInspectorRouteSurface(handlers);
    expect(handlers.selectRoute).toHaveBeenCalledWith(handlers.route);
    expect(handlers.setRightPanelOpen).not.toHaveBeenCalled();
    // 키 입력 한 번 뒤에는 연다.
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "v" }));
    openStudioInspectorRouteSurface(handlers);
    expect(handlers.selectRoute).toHaveBeenCalledTimes(2);
    expect(handlers.setRightPanelOpen).toHaveBeenCalledWith(true);
    expect(panel.reveal).not.toHaveBeenCalled();
  });

  it("팝오버 단추가 사라졌으면 같은 편집기 루트를 복귀 대상으로 사용한다", () => {
    const owner = editor(), panel = clarity();
    renderHook(() => useStudioCompactInspectorOpen(owner.ref, true, panel));
    owner.trigger.remove();
    expect(requestStudioInspectorPanelOpen(owner.root, owner.trigger)).toBe(true);
    expect(panel.reveal).toHaveBeenCalledWith("layers", owner.root);
  });

  it("잘못된 이벤트와 마운트 해제 후의 요청은 처리하지 않는다", () => {
    const owner = editor(), panel = clarity();
    const { unmount } = renderHook(() => useStudioCompactInspectorOpen(owner.ref, true, panel));
    window.dispatchEvent(new CustomEvent(STUDIO_INSPECTOR_PANEL_OPEN_EVENT, { detail: { editor: owner.root } }));
    expect(panel.reveal).not.toHaveBeenCalled();
    unmount();
    expect(requestStudioInspectorPanelOpen(owner.root, owner.trigger)).toBe(false);
    expect(requestStudioInspectorPanelOpen(null, owner.trigger)).toBe(false);
  });
});

describe("편집기를 처음 열 때", () => {
  it("사용자가 누르기 전 편집기가 스스로 보낸 열기 요청은 패널을 펴지 않고, 누른 뒤에는 연다", () => {
    const owner = editor(), panel = clarity();
    renderHook(() => useStudioCompactInspectorOpen(owner.ref, true, panel));
    // 첫 도구 고르기: 초점이 문서 몸통이나 작업 영역(main)에 있을 때 온 요청
    const main = document.createElement("main");
    main.tabIndex = -1;
    document.body.append(main);
    expect(requestStudioInspectorPanelOpen(owner.root, document.body)).toBe(true);
    expect(requestStudioInspectorPanelOpen(owner.root, main)).toBe(true);
    expect(requestStudioInspectorPanelOpen(owner.root, null)).toBe(true);
    expect(panel.reveal).not.toHaveBeenCalled();
    // 단추에서 온 요청은 첫 누름 전이라도 연다(화면 읽기 프로그램의 click 등).
    expect(requestStudioInspectorPanelOpen(owner.root, owner.trigger)).toBe(true);
    expect(panel.reveal).toHaveBeenCalledWith("layers", owner.trigger);
    vi.mocked(panel.reveal).mockClear();
    window.dispatchEvent(new Event("pointerdown"));
    expect(requestStudioInspectorPanelOpen(owner.root, document.body)).toBe(true);
    expect(panel.reveal).toHaveBeenCalledWith("layers", document.body);
  });
});

describe("편집기를 처음 열 때 — 일반 데스크톱", () => {
  it("첫 입력 전 작업 영역에서 온 요청은 경로만 고르고 오른쪽 패널을 펴지 않는다", () => {
    const owner = editor(), panel = clarity();
    renderHook(() => useStudioCompactInspectorOpen(owner.ref, false, panel));
    const main = document.createElement("main");
    main.tabIndex = -1;
    document.body.append(main);
    main.focus();
    const desktop = input(owner.root, null);
    openStudioInspectorRouteSurface(desktop);
    expect(desktop.selectRoute).toHaveBeenCalledWith(desktop.route);
    expect(desktop.setRightPanelOpen).not.toHaveBeenCalled();
    window.dispatchEvent(new Event("pointerdown"));
    openStudioInspectorRouteSurface(desktop);
    expect(desktop.setRightPanelOpen).toHaveBeenCalledWith(true);
  });
});
