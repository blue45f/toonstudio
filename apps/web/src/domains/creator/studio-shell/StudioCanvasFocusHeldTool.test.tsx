// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";
import {
  installStudioCommandExecutionBindings,
  resetStudioCommandExecutionBindingsForTests,
} from "../hardware/command-execution-registry";
import { defaultStudioShortcuts, matchStudioShortcut } from "../studio-app-settings";
import { StudioDocumentLayoutContext } from "../studio-router/studio-document-layout-context";
import { StudioCanvasFocusBar, StudioCanvasFocusHost } from "./StudioCanvasFocusBar";
import { StudioMobileThumbArcBar } from "./StudioMobileThumbArcBar";
import { setStudioCanvasFocusMode } from "./studio-canvas-focus-mode";
import {
  mountStudioFocusQuickControlsOwner,
  resolveStudioFocusActiveTool,
  studioFocusDrawingBlocked,
  type StudioCanvasFocusActiveTool,
  type StudioFocusQuickControlsOwnerHandle,
} from "./studio-focus-quick-controls-bridge";

const owners: StudioFocusQuickControlsOwnerHandle[] = [];
type Signals = Parameters<typeof resolveStudioFocusActiveTool>[0];
type Owner = Parameters<typeof mountStudioFocusQuickControlsOwner>[0];

function controls(activeTool: StudioCanvasFocusActiveTool, blocked = false, select = vi.fn()): Owner {
  return {
    drawingTools: { activeTool, blocked, select },
    color: "#16100c",
    strokeWidth: 6,
    setColor: vi.fn(),
    setStrokeWidth: vi.fn(),
    addBubble: vi.fn(),
  };
}

function mount(value: Owner): StudioFocusQuickControlsOwnerHandle {
  const handle = mountStudioFocusQuickControlsOwner(value);
  owners.push(handle);
  return handle;
}

function showHost() {
  return render(
    <StudioDocumentLayoutContext.Provider value={{
      documentKey: "canvas",
      documentId: null,
      documentWorkspace: "draw",
      draftId: null,
      draftSessionEpoch: 0,
      instantWorkId: "draft",
      liveInviteRoleParam: null,
      liveRoomParam: null,
      projectId: null,
      remixId: null,
      workId: null,
    }}>
      <StudioCanvasFocusHost />
    </StudioDocumentLayoutContext.Provider>,
  );
}

function button(name: "펜" | "지우개") {
  return screen.getByRole<HTMLButtonElement>("button", { name });
}

function expectHeld(tool: StudioCanvasFocusActiveTool) {
  expect(button("펜").getAttribute("aria-pressed")).toBe(String(tool === "pen"));
  expect(button("지우개").getAttribute("aria-pressed")).toBe(String(tool === "eraser"));
}

beforeEach(() => {
  window.localStorage.clear();
  setStudioCanvasFocusMode("focus");
  useI18n.setState({ lang: "ko" });
});

afterEach(() => {
  cleanup();
  for (const owner of owners.splice(0)) owner.dispose();
  resetStudioCommandExecutionBindingsForTests();
  window.localStorage.clear();
});

describe("집중 캔버스에서 실제로 쓰는 도구", () => {
  it("활성 지우개를 다시 누르면 지울 범위만 바꾸고, 화면 표시는 실제 모드를 따른다", async () => {
    const select = vi.fn();
    const setIntersection = vi.fn();
    const range = (intersection: boolean, blocked = false) => ({
      ...controls("eraser"),
      drawingTools: { activeTool: "eraser" as const, blocked, select, eraser: { intersection, setIntersection } },
    });
    const owner = mount(range(false));
    showHost();
    const button = screen.getByRole("button", { name: "지우개" });
    fireEvent.click(button);
    const dialog = await screen.findByRole("dialog", { name: "지울 범위" });
    expect(dialog.querySelector("[data-studio-focus-ink-swatch]")).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "닿은 부분만" }));
    fireEvent.click(screen.getByRole("button", { name: "교점까지" }));
    expect(select).not.toHaveBeenCalled();
    expect(setIntersection).toHaveBeenCalledExactlyOnceWith(true);
    expect(screen.queryByRole("dialog", { name: "지울 범위" })).toBeNull();
    expect(document.activeElement).toBe(button);
    expect(button.getAttribute("aria-label")).toBe("지우개");
    act(() => owner.update(range(true)));
    expect(button.getAttribute("aria-label")).toBe("교점 지우개");
    fireEvent.click(button);
    expect(screen.getByRole("button", { name: "교점까지" }).getAttribute("aria-pressed")).toBe("true");
    act(() => owner.update(range(true, true)));
    expect(screen.queryByRole("dialog", { name: "지울 범위" })).toBeNull();
    expect(setIntersection).toHaveBeenCalledOnce();
  });

  it.each([
    ["rect", "사각 선택"],
    ["ellipse", "타원 선택"],
    ["lasso", "올가미"],
    ["poly-lasso", "다각 선택"],
  ] as const)("%s 도구 이름은 대상 선택과 구분되고 다시 펜을 고르면 사라진다", (pixelTool, name) => {
    const active = resolveStudioFocusActiveTool({ tool: "select", drawMode: "pen", pixelToolArmed: true, pixelTool });
    const owner = mount(controls(active));
    showHost();
    expectHeld(active);
    const trigger = screen.getByRole("button", { name: name + " · 모든 도구 보기" });
    expect(trigger.getAttribute("data-studio-focus-current")).toBe(active);
    act(() => owner.update(controls("pen")));
    expectHeld("pen");
    expect(trigger.getAttribute("aria-label")).toBe("모든 도구 보기");
    expect(trigger.hasAttribute("data-studio-focus-current")).toBe(false);
  });

  it("한 손 메뉴는 반영된 도구만 표시하며 잠긴 동안 전환을 막는다", () => {
    const select = vi.fn();
    const owner = mount(controls("tool.lasso", false, select));
    const { container } = render(<StudioMobileThumbArcBar />);
    const trigger = screen.getByRole("button", { name: "올가미 · 빠른 도구 열기" });
    fireEvent.click(trigger);
    expectHeld("tool.lasso");
    act(() => owner.update(controls("eraser", false, select)));
    expectHeld("eraser");
    fireEvent.click(button("펜"));
    expect(select).toHaveBeenCalledExactlyOnceWith("pen");
    fireEvent.click(trigger);
    expectHeld("eraser");
    act(() => owner.update(controls("pen", true, select)));
    expect(container.querySelector("[data-studio-thumb-arc-action]")).toBeNull();
    act(() => owner.dispose());
    expect(container.querySelector("[data-studio-mobile-thumb-arc]")).toBeNull();
  });

  it("지우개로 연 원고와 단축키로 바꾼 도구를 바로 표시한다", () => {
    const current = (drawMode: "pen" | "eraser") =>
      controls(resolveStudioFocusActiveTool({ tool: "draw", drawMode }));
    const owner = mount(current("eraser"));
    showHost();
    expectHeld("eraser");

    const shortcuts = defaultStudioShortcuts();
    const onKey = (event: KeyboardEvent) => {
      if (matchStudioShortcut(shortcuts["tool-pen"], event)) owner.update(current("pen"));
      if (matchStudioShortcut(shortcuts["tool-eraser"], event)) owner.update(current("eraser"));
    };
    window.addEventListener("keydown", onKey);
    try {
      fireEvent.keyDown(window, { key: "b", code: "KeyB" });
      expectHeld("pen");
      fireEvent.click(button("펜"));
      expect(button("펜").getAttribute("aria-expanded")).toBe("true");
      fireEvent.keyDown(window, { key: "e", code: "KeyE" });
      expectHeld("eraser");
      expect(button("펜").getAttribute("aria-expanded")).toBe("false");
    } finally {
      window.removeEventListener("keydown", onKey);
    }
  });

  it("채우기·스포이드·선택·화면 이동 중에는 기억한 펜과 지우개를 끈다", () => {
    const pen: Signals = { tool: "draw", drawMode: "pen" };
    const alternate: Signals[] = [
      { ...pen, advancedFillArmed: true },
      { ...pen, eyedropperActive: true },
      { ...pen, commentPinArmed: true },
      { ...pen, commentPlacementActive: true },
      { ...pen, cropArmed: true },
      { ...pen, quickMaskArmed: true },
      { ...pen, layerMaskPaintArmed: true },
      { ...pen, pixelToolArmed: true, pixelTool: "lasso" },
      { ...pen, quickShapeActive: true },
      { ...pen, tool: "select" },
      { ...pen, tool: "hand" },
      { ...pen, drawMode: "pixel" },
      { ...pen, drawMode: "shape" },
      { ...pen, drawMode: "lasso-fill" },
      { ...pen, drawMode: "eraser", eyedropperActive: true },
    ];
    const owner = mount(controls("pen"));
    showHost();
    for (const signals of alternate) {
      act(() => owner.update(controls(resolveStudioFocusActiveTool(signals))));
      expectHeld("other");
      act(() => owner.update(controls(resolveStudioFocusActiveTool(pen))));
      expectHeld("pen");
    }
  });

  it("전환 명령이 실행돼도 편집기가 적용하지 않으면 표시나 팔레트가 바뀌지 않는다", () => {
    const select = vi.fn();
    const execute = vi.fn();
    installStudioCommandExecutionBindings([{ commandId: "tool.pen", label: "펜", execute, disabled: false }]);
    const owner = mount(controls("eraser", false, select));
    showHost();
    fireEvent.click(button("펜"));
    expect(execute).toHaveBeenCalledOnce();
    expect(select).not.toHaveBeenCalled();
    expectHeld("eraser");
    expect(button("펜").getAttribute("aria-expanded")).toBe("false");
    act(() => owner.update(controls("pen")));
    expectHeld("pen");
  });

  it("명령이 없으면 편집기를 한 번만 호출하고, 지우개를 다시 눌러 펜으로 돌아오는 결과도 따른다", () => {
    const select = vi.fn(() => owner.update(controls("pen")));
    const owner = mount(controls("eraser", false, select));
    showHost();
    fireEvent.click(button("지우개"));
    expect(select).toHaveBeenCalledExactlyOnceWith("eraser");
    expectHeld("pen");
  });

  it("잠금이나 비활성 명령을 레일 우회로 실행하지 않는다", () => {
    const select = vi.fn();
    const execute = vi.fn();
    const rail = vi.fn();
    const owner = mount(controls("pen", true, select));
    installStudioCommandExecutionBindings([
      { commandId: "tool.pen", label: "펜", execute, disabled: false },
      { commandId: "tool.eraser", label: "지우개", execute, disabled: true },
    ]);
    render(<button type="button" data-studio-rail-tool-id="eraser" onClick={rail}>보조 막대</button>);
    showHost();
    expect(button("펜").disabled).toBe(true);
    expect(button("지우개").disabled).toBe(true);
    fireEvent.click(button("펜"));
    fireEvent.contextMenu(button("펜"));
    expect(button("펜").getAttribute("aria-expanded")).toBe("false");
    act(() => owner.update(controls("pen", false, select)));
    expect(button("펜").disabled).toBe(false);
    expect(button("지우개").disabled).toBe(true);
    fireEvent.click(button("지우개"));
    expectHeld("pen");
    expect(execute).not.toHaveBeenCalled();
    expect(rail).not.toHaveBeenCalled();
    expect(select).not.toHaveBeenCalled();
  });

  it("한정된 편집 권한은 허용하되 검수 잠금과 페이지 잠금이 우선한다", () => {
    const session = { activeSurfaceReviewLocked: false, pageEditLocked: false, canvasInteractionBlocked: true };
    expect(studioFocusDrawingBlocked(session)).toBe(true);
    const scoped = { ...session, scopedCanvasDrawingAvailable: true };
    expect(studioFocusDrawingBlocked(scoped)).toBe(false);
    expect(studioFocusDrawingBlocked({ ...scoped, activeSurfaceReviewLocked: true })).toBe(true);
    expect(studioFocusDrawingBlocked({ ...scoped, pageEditLocked: true })).toBe(true);
  });

  it("늦게 연결된 편집기를 따르고 이전 편집기의 갱신과 해제를 무시한다", () => {
    showHost();
    fireEvent.click(button("지우개"));
    expectHeld("other");
    act(() => { mount(controls("pen")); });
    expectHeld("pen");
    const first = owners[0];
    act(() => { mount(controls("eraser")); });
    act(() => {
      first.update(controls("other"));
      first.dispose();
    });
    expectHeld("eraser");
    act(() => owners[1].dispose());
    expectHeld("other");
    const rail = vi.fn();
    render(<button type="button" data-studio-rail-tool-id="eraser" onClick={rail}>보조 막대</button>);
    fireEvent.click(button("지우개"));
    expect(rail).toHaveBeenCalledOnce();
    expectHeld("other");
  });

  it("메뉴 막대가 표시 중이면 편집기 연결 전후에 전달받은 도구를 사용한다", () => {
    render(
      <StudioCanvasFocusBar
        activeTool="eraser"
        onPen={vi.fn()}
        onEraser={vi.fn()}
        onBubble={vi.fn()}
        onUndo={vi.fn()}
        onOpenSaveStatus={vi.fn()}
        onExport={vi.fn()}
        onShowAllTools={vi.fn()}
      />,
    );
    expectHeld("eraser");
    act(() => { mount(controls("other")); });
    expectHeld("other");
    act(() => owners[0].dispose());
    expectHeld("eraser");
  });
});
