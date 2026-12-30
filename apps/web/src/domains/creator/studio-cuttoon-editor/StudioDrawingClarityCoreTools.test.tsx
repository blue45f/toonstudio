// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { setStudioTransparentColorActive } from "../brush/studio-transparent-color-store";
import { StudioDrawingClarityCoreTools, StudioDrawingClarityHistory, type StudioDrawingClarityCoreSession } from "./StudioDrawingClarityCoreTools";

const copy = vi.hoisted(() => { const labels: Record<string, string> = {}; return { labels }; });
vi.mock("@/shared/lib/i18n-bilingual-copy", () => ({ useBilingual: () => (ko: string) => copy.labels[ko] ?? ko }));
afterEach(() => { cleanup(); copy.labels = {}; });
function session(): StudioDrawingClarityCoreSession {
  return {
    activeSurfaceReviewLocked: false, pageEditLocked: false, canvasInteractionBlocked: false,
    scopedCanvasDrawingAvailable: false, tool: "draw", drawMode: "pen", color: "#7c5cfc", colorWheelOpen: false,
    activatePrimaryCanvasTool: vi.fn(), setColorWheelOpen: vi.fn(), menuEditUndoDisabled: false, menuEditRedoDisabled: false,
    studioMenubarContentHandlers: { undo: vi.fn(), redo: vi.fn() },
  };
}
describe("간단한 그리기의 실제 핵심 도구 연결", () => {
  it("펜·지우개는 기존 전환 명령, 되돌리기·다시는 기존 통합 기록 명령을 호출한다", () => {
    const value = session();
    render(<><StudioDrawingClarityCoreTools session={value} /><StudioDrawingClarityHistory session={value} /></>);
    fireEvent.click(screen.getByRole("button", { name: "펜" }));
    fireEvent.click(screen.getByRole("button", { name: "지우개" }));
    expect(value.activatePrimaryCanvasTool).toHaveBeenNthCalledWith(1, "draw", "pen");
    expect(value.activatePrimaryCanvasTool).toHaveBeenNthCalledWith(2, "draw", "eraser");
    fireEvent.click(screen.getByRole("button", { name: "되돌리기 · 실행취소" }));
    fireEvent.click(screen.getByRole("button", { name: "다시 · 다시실행" }));
    expect(value.studioMenubarContentHandlers.undo).toHaveBeenCalledOnce();
    expect(value.studioMenubarContentHandlers.redo).toHaveBeenCalledOnce();
    expect(document.getElementById("studio-drawing-clarity-desktop-more-slot")).not.toBeNull();
  });
  it("색상 단추 이름은 유지하고 현재 주 색과 색상 창의 상태를 알린다", () => {
    const value = session();
    const { rerender } = render(<StudioDrawingClarityCoreTools session={value} compact />);
    const color = screen.getByRole<HTMLButtonElement>("button", { name: "색상" });
    expect(color.tabIndex).toBe(0);
    expect(color.getAttribute("aria-haspopup")).toBe("dialog");
    expect(color.getAttribute("aria-description")).toBe("주 색 #7C5CFC");
    fireEvent.click(color);
    expect(value.setColorWheelOpen).toHaveBeenCalledOnce();
    expect(value.activatePrimaryCanvasTool).not.toHaveBeenCalled();
    rerender(<StudioDrawingClarityCoreTools session={{ ...value, colorWheelOpen: true, color: "#ffffff" }} compact />);
    expect(color.getAttribute("aria-expanded")).toBe("true");
    expect(color.getAttribute("aria-description")).toBe("주 색 #FFFFFF");
    rerender(<StudioDrawingClarityCoreTools session={{ ...value, pageEditLocked: true }} compact />);
    expect(color.hasAttribute("aria-description")).toBe(false);
    expect(color.getAttribute("aria-describedby")).toBeTruthy();
    fireEvent.click(color);
    expect(value.setColorWheelOpen).toHaveBeenCalledOnce();
  });
  it("투명색으로 칠하는 동안 색상 단추의 작은 색 점을 바둑판으로 보이고, 색 값은 그대로 둔다", () => {
    render(<StudioDrawingClarityCoreTools session={session()} />);
    const dot = document.querySelector<HTMLElement>('[data-studio-rail-tool-id="color"] .studio-drawing-clarity-swatch');
    const checkered = () => dot?.querySelector("[data-studio-transparent-color-chip]") ?? null;
    expect(checkered()).toBeNull();
    act(() => setStudioTransparentColorActive(true));
    expect(checkered()).not.toBeNull();
    expect(dot?.style.backgroundColor).toBe("rgb(124, 92, 252)");
    act(() => setStudioTransparentColorActive(false));
    expect(checkered()).toBeNull();
  });
  it("레이어 직접 접근은 실제 진입점을 기존 inspector 명령에 전달한다", () => {
    const open = vi.fn(); render(<StudioDrawingClarityCoreTools session={session()} onOpenLayers={open} />);
    const button = screen.getByRole("button", { name: "레이어" }); fireEvent.click(button);
    expect(open).toHaveBeenCalledExactlyOnceWith(button);
    expect(document.getElementById("studio-drawing-clarity-desktop-more-slot")).toBeTruthy();
  });
  it("현재 캔버스 동작만 선택 표시하고 열린 레이어와 색상 패널은 따로 알린다", () => {
    const actions = {
      onSelectTool: vi.fn(), onOpenFill: vi.fn(), onOpenCutSplit: vi.fn(), onOpenBubble: vi.fn(),
      onToggleBg3d: vi.fn(), onPlacePinComment: vi.fn(), onOpenAllTools: vi.fn(),
    };
    const base: StudioDrawingClarityCoreSession = { ...session(), clarityPanel: "layers", colorWheelOpen: true };
    const row = (state: StudioDrawingClarityCoreSession) =>
      <StudioDrawingClarityCoreTools session={state} onOpenLayers={vi.fn()} v4Actions={actions} />;
    const { rerender } = render(row(base));
    const selected = () => screen.queryAllByRole("button", { pressed: true });
    const byName = (name: string) => screen.getByRole("button", { name });
    expect(selected()).toEqual([byName("펜")]);
    expect(byName("색상").getAttribute("aria-expanded")).toBe("true");
    expect(byName("레이어").getAttribute("aria-expanded")).toBe("true");
    const stage = byName("3D 배경");
    expect(stage.dataset.studioRailToolId).toBe("bg3d");
    expect(stage.getAttribute("data-tooltip")).toContain("3D 배경");
    expect(stage.hasAttribute("title")).toBe(false);
    stage.focus();
    expect(document.activeElement).toBe(stage);
    fireEvent.click(stage);
    expect(actions.onToggleBg3d).toHaveBeenCalledOnce();
    const firstTools = screen.getAllByRole("button").slice(0, 5);
    expect(firstTools).toEqual(["선택", "펜", "지우개", "색상", "레이어"].map(byName));
    rerender(row({ ...base, tool: "select", advancedFillActive: true, advancedFillArmed: false }));
    expect(selected()).toEqual([byName("선택")]);
    rerender(row({ ...base, tool: "select", advancedFillActive: true, advancedFillArmed: true }));
    expect(selected()).toEqual([byName("채우기")]);
    rerender(row({ ...base, commentPinArmed: true }));
    expect(selected()).toEqual([byName("핀 댓글")]);
    rerender(row({ ...base, drawMode: "shape" }));
    expect(selected()).toHaveLength(0);
  });
  it("재지정한 키를 툴팁 키캡·접근성·레일 키캡에 반영하고 해제된 키를 안내하지 않는다", () => {
    const state = { ...session(), appSettings: { shortcuts: { "tool-pen": "K", "tool-eraser": "", undo: "Mod+Shift+Y" } } };
    render(<><StudioDrawingClarityCoreTools session={state} /><StudioDrawingClarityHistory session={state} /></>);
    const pen = screen.getByRole("button", { name: "펜" });
    expect(pen.getAttribute("aria-keyshortcuts")).toBe("K");
    // 이름과 키캡을 따로 둔다(" · K" 중복 없음). 브라우저 기본 title 풍선은 쓰지 않는다.
    expect(pen.getAttribute("data-tooltip")).toBe("펜");
    expect(pen.getAttribute("data-tooltip-shortcut")).toBe("K");
    expect(pen.hasAttribute("data-tooltip-description")).toBe(false); // 풍선은 이름과 키캡만
    expect(pen.hasAttribute("title")).toBe(false);
    expect(pen.querySelector("kbd")?.textContent).toBe("K");
    const eraser = screen.getByRole("button", { name: "지우개" });
    expect(eraser.hasAttribute("aria-keyshortcuts")).toBe(false);
    expect(eraser.querySelector("kbd")).toBeNull();
    expect(eraser.getAttribute("data-tooltip")).toBe("지우개");
    expect(eraser.hasAttribute("data-tooltip-shortcut")).toBe(false);
    expect(screen.getByRole("button", { name: /되돌리기/ }).getAttribute("aria-keyshortcuts")).toBe("Control+Shift+Y Meta+Shift+Y");
  });
  it("기존 비활성 권한과 기록 상태를 우회하지 않고 사유(툴팁·aria-describedby)와 더보기 자리를 유지한다", () => {
    const value = { ...session(), canvasInteractionBlocked: true, menuEditUndoDisabled: true, menuEditRedoDisabled: true };
    render(<><StudioDrawingClarityCoreTools session={value} /><StudioDrawingClarityHistory session={value} /></>);
    for (const name of ["펜", "지우개", "색상", "되돌리기 · 실행취소", "다시 · 다시실행"]) {
      const button = screen.getByRole("button", { name });
      expect(button.matches(":disabled")).toBe(true);
      expect(button.getAttribute("data-tooltip")).toBeTruthy();
      expect(button.hasAttribute("title")).toBe(false);
      // 쓸 수 없을 때는 설명 대신 이유가 툴팁 설명이 된다.
      expect(button.hasAttribute("data-tooltip-description")).toBe(false);
      expect(button.getAttribute("data-studio-disabled-reason")).toBeTruthy();
      const descId = button.getAttribute("aria-describedby");
      expect(descId).toBeTruthy();
      expect(document.getElementById(descId!)?.textContent?.trim()).toBeTruthy();
      fireEvent.click(button);
    }
    expect(value.activatePrimaryCanvasTool).not.toHaveBeenCalled();
    expect(value.studioMenubarContentHandlers.undo).not.toHaveBeenCalled();
    expect(document.getElementById("studio-drawing-clarity-desktop-more-slot")).not.toBeNull();
  });
  it("9개 핵심 도구 그룹과 하단 유틸리티 구분선을 정확히 구성한다", () => {
    const actions = {
      onSelectTool: vi.fn(), onOpenFill: vi.fn(), onOpenCutSplit: vi.fn(), onOpenBubble: vi.fn(),
      onToggleBg3d: vi.fn(), onPlacePinComment: vi.fn(), onOpenAllTools: vi.fn(),
    };
    render(<StudioDrawingClarityCoreTools session={session()} onOpenLayers={vi.fn()} v4Actions={actions} />);
    const toolbar = screen.getByRole("toolbar", { name: "그리기 도구" });
    expect(toolbar.getAttribute("data-studio-rail-group-count")).toBe("9");
    expect(toolbar.querySelectorAll('[data-studio-rail-core-group="true"]')).toHaveLength(9);
  });
  it("누르는 순간 data-pressed로 표시하고 떼면 지운다(크기 변화 없이 색·테두리만)", () => {
    render(<StudioDrawingClarityCoreTools session={session()} />);
    const pen = screen.getByRole("button", { name: "펜" });
    fireEvent.pointerDown(pen);
    expect(pen.dataset.pressed).toBe("true");
    fireEvent.pointerUp(pen);
    expect(pen.dataset.pressed).toBeUndefined();
    fireEvent.pointerDown(pen);
    fireEvent.pointerCancel(pen);
    expect(pen.dataset.pressed).toBeUndefined();
  });
  // 실제 브라우저의 마우스·첫 손가락 누름(jsdom의 PointerEvent는 isPrimary 기본값이 false다).
  const primary = { button: 0, isPrimary: true } as const;
  it("누르는 순간 레일이 먼저 손에 든 도구를 칠하고, 호스트가 거부하면 다음 프레임에 되돌린다", () => {
    vi.useFakeTimers({ toFake: ["requestAnimationFrame", "cancelAnimationFrame"] });
    try {
      const value = session();
      const { rerender } = render(<StudioDrawingClarityCoreTools session={value} />);
      const pen = screen.getByRole("button", { name: "펜" });
      const eraser = screen.getByRole("button", { name: "지우개" });
      expect(pen.getAttribute("aria-pressed")).toBe("true");
      // pointerdown: 호스트 반영 전인데도 지우개가 바로 선택으로 보인다(호스트 렌더 없이 레일만).
      fireEvent.pointerDown(eraser, primary);
      expect(eraser.getAttribute("aria-pressed")).toBe("true");
      expect(pen.getAttribute("aria-pressed")).toBe("false");
      expect(value.activatePrimaryCanvasTool).not.toHaveBeenCalled();
      // 클릭은 지금처럼 동기로 호스트 전환을 부른다. 이 시험의 호스트는 바꾸지 않는다(거부).
      fireEvent.pointerUp(eraser);
      fireEvent.click(eraser);
      expect(value.activatePrimaryCanvasTool).toHaveBeenCalledExactlyOnceWith("draw", "eraser");
      act(() => { vi.advanceTimersByTime(16); });
      expect(pen.getAttribute("aria-pressed")).toBe("true");
      expect(eraser.getAttribute("aria-pressed")).toBe("false");
      // 호스트가 받아들이면 다음 프레임 뒤에도 그대로 지우개다.
      fireEvent.pointerDown(eraser, primary);
      fireEvent.click(eraser);
      rerender(<StudioDrawingClarityCoreTools session={{ ...value, drawMode: "eraser" }} />);
      act(() => { vi.advanceTimersByTime(16); });
      expect(eraser.getAttribute("aria-pressed")).toBe("true");
      expect(screen.queryAllByRole("button", { pressed: true })).toEqual([eraser]);
      // 누른 채 레일 밖으로 나가 취소하면 원래 도구로 돌아온다.
      fireEvent.pointerDown(pen, primary);
      expect(pen.getAttribute("aria-pressed")).toBe("true");
      fireEvent.pointerCancel(pen);
      act(() => { vi.advanceTimersByTime(16); });
      expect(eraser.getAttribute("aria-pressed")).toBe("true");
    } finally {
      vi.useRealTimers();
    }
  });
  it("오른쪽·가운데 버튼 누름은 손에 든 도구 표시를 바꾸지 않는다(click이 오지 않아 되돌릴 때가 없다)", () => {
    vi.useFakeTimers({ toFake: ["requestAnimationFrame", "cancelAnimationFrame"] });
    try {
      const value = session();
      render(<StudioDrawingClarityCoreTools session={value} />);
      const pen = screen.getByRole("button", { name: "펜" });
      const eraser = screen.getByRole("button", { name: "지우개" });
      fireEvent.pointerDown(eraser, { button: 2 });
      expect(eraser.getAttribute("aria-pressed")).toBe("false");
      expect(pen.getAttribute("aria-pressed")).toBe("true");
      fireEvent.contextMenu(eraser);
      fireEvent.pointerDown(eraser, { button: 1 });
      fireEvent.pointerUp(eraser, { button: 1 });
      expect(eraser.getAttribute("aria-pressed")).toBe("false");
      // 두 번째 손가락(주 포인터가 아님)도 click이 없다.
      fireEvent.pointerDown(eraser, { button: 0, isPrimary: false });
      expect(eraser.getAttribute("aria-pressed")).toBe("false");
      expect(value.activatePrimaryCanvasTool).not.toHaveBeenCalled();
      // click 없이 끝난 왼쪽 누름(길게 눌러 메뉴 등)도 다음 프레임에 원래 도구로 돌아온다.
      fireEvent.pointerDown(eraser, primary);
      expect(eraser.getAttribute("aria-pressed")).toBe("true");
      fireEvent.pointerUp(eraser, { button: 0 });
      act(() => { vi.advanceTimersByTime(16); });
      expect(pen.getAttribute("aria-pressed")).toBe("true");
      expect(eraser.getAttribute("aria-pressed")).toBe("false");
    } finally {
      vi.useRealTimers();
    }
  });
  it("도구 아이콘은 설정·위치와 상관없이 선 글리프만 그리고 그림 <img>와 <html> 아이콘 속성을 만들지 않는다", () => {
    const root = document.documentElement;
    const glyphs = (host: HTMLElement) => host.querySelectorAll(".studio-tool-art > svg").length;
    const imgs = (host: HTMLElement) => host.querySelectorAll(".studio-tool-art img").length;
    // 예전에 '그림'을 저장한 설정이 남아 있어도 선 글리프다.
    const illustrated = { ...session(), appSettings: { shortcuts: {}, general: { confirmBeforeClearLayer: false, toolIconStyle: "illustrated" } } };
    const { container, rerender } = render(<div data-studio-editor="true"><StudioDrawingClarityCoreTools session={illustrated} /></div>);
    expect(glyphs(container)).toBeGreaterThan(0);
    expect(imgs(container)).toBe(0);
    expect(root.hasAttribute("data-studio-icon-style")).toBe(false);
    rerender(<StudioDrawingClarityCoreTools session={illustrated} />);
    expect(glyphs(container)).toBeGreaterThan(0);
    expect(imgs(container)).toBe(0);
    for (const art of container.querySelectorAll(".studio-tool-art")) {
      expect(art.getAttribute("aria-hidden")).toBe("true");
      expect(art.querySelector("svg")?.getAttribute("stroke-width")).toBe("1.75");
    }
    expect(root.hasAttribute("data-studio-icon-style")).toBe(false);
  });
  it("간단히 6칸은 선택·펜·지우개·색·채우기·컷·말풍선이고, 풍선은 이름과 단축키만 쓴다", () => {
    const actions = {
      onSelectTool: vi.fn(), onOpenFill: vi.fn(), onOpenCutSplit: vi.fn(), onOpenBubble: vi.fn(),
      onToggleBg3d: vi.fn(), onPlacePinComment: vi.fn(), onOpenAllTools: vi.fn(),
    };
    render(<StudioDrawingClarityCoreTools session={session()} v4Actions={actions} compact />);
    const toolbar = screen.getByRole("toolbar", { name: "그리기 도구" });
    expect(toolbar.getAttribute("data-studio-rail-group-count")).toBe("6");
    const buttons = [...toolbar.querySelectorAll("button")];
    expect(buttons.map((b) => b.querySelector(".studio-drawing-rail-label")?.textContent)).toEqual(
      ["선택", "펜", "지우개", "색상", "채우기", "컷·말풍선"],
    );
    const glyphs = buttons.map((b) => b.querySelector(".studio-tool-art > svg")?.getAttribute("class") ?? "");
    expect(new Set(glyphs).size).toBe(6);
    // 모든 도구는 메뉴 서랍으로 옮겼다. 레일에는 없다.
    expect(toolbar.querySelector("[data-studio-rail-all-tools]")).toBeNull();
    for (const b of buttons) {
      expect(b.getAttribute("data-tooltip")).toBeTruthy();
      expect(b.hasAttribute("data-tooltip-description")).toBe(false);
    }
    // 컷·말풍선 칸은 눌러야 펴지고, 고르면 접힌다. Esc는 칸으로 초점을 돌려준다.
    const panel = screen.getByRole("button", { name: "컷·말풍선" });
    expect(panel.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(panel);
    expect(panel.getAttribute("aria-expanded")).toBe("true");
    // 창을 여는 순간 초점이 칸에 있어야 창이 초점을 받고, 닫힐 때 칸으로 돌려준다.
    actions.onOpenBubble.mockImplementation(() => { expect(document.activeElement).toBe(panel); });
    fireEvent.click(screen.getByRole("button", { name: "말풍선" }));
    expect(actions.onOpenBubble).toHaveBeenCalledWith(panel);
    expect(document.activeElement).toBe(panel);
    expect(panel.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(panel);
    const cut = screen.getByRole("button", { name: "컷" });
    expect(document.activeElement).toBe(cut);
    fireEvent.keyDown(cut, { key: "ArrowDown" });
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "말풍선" }));
    fireEvent.keyDown(document.activeElement ?? cut, { key: "Escape" });
    expect(panel.getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(panel);
    fireEvent.click(panel);
    fireEvent.click(screen.getByRole("button", { name: "컷" }));
    expect(actions.onOpenCutSplit).toHaveBeenCalledWith(panel);
  });
  it("제한된 담당 획이 허용되는 경우에도 기존 tool 전환을 사용한다", () => {
    const value = { ...session(), canvasInteractionBlocked: true, scopedCanvasDrawingAvailable: true };
    render(<StudioDrawingClarityCoreTools session={value} />);
    fireEvent.click(screen.getByRole("button", { name: "펜" }));
    expect(value.activatePrimaryCanvasTool).toHaveBeenCalledWith("draw", "pen");
  });
  it("별도 번역된 보이는 이름도 음성 조작 이름에 연속으로 포함한다", () => {
    copy.labels = { "되돌리기": "Undo caption", "실행취소": "Undo purpose", "다시": "Redo caption", "다시실행": "Redo purpose" };
    render(<StudioDrawingClarityHistory session={session()} />);
    expect(screen.getByRole("button", { name: "Undo caption · Undo purpose" }).textContent).toBe("Undo caption");
    expect(screen.getByRole("button", { name: "Redo caption · Redo purpose" }).textContent).toBe("Redo caption");
  });
});
