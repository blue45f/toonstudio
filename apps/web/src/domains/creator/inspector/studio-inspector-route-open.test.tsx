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

  it("revealCompactClarity=false 여도 일반 데스크톱 편집기는 오른쪽 인스펙터를 연다", () => {
    const owner = editor(), panel = clarity();
    renderHook(() => useStudioCompactInspectorOpen(owner.ref, false, panel));
    const handlers = { ...input(owner.root, null), revealCompactClarity: false };
    openStudioInspectorRouteSurface(handlers);
    expect(handlers.selectRoute).toHaveBeenCalledWith(handlers.route);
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
