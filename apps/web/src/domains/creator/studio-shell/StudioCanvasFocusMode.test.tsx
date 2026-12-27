// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import {
  getStudioRecentColorsSnapshot,
  resetStudioRecentColorsBridgeForTests,
} from "../workspace/recent-colors-bridge";
import { registerStudioFocusQuickControlsOwner } from "./studio-focus-quick-controls-bridge";
import {
  installStudioCommandExecutionBindings,
  resetStudioCommandExecutionBindingsForTests,
} from "../hardware/command-execution-registry";
import {
  StudioSelectionContextBar,
  type StudioSelectionContextBarHandlers,
} from "../selection/StudioSelectionContextBar";
import {
  reportStudioReliabilitySignal,
  resetStudioReliabilityStatus,
} from "../studio-reliability-status-store";
import { StudioDocumentLayoutContext } from "../studio-router/studio-document-layout-context";
import { StudioMenubarContent } from "../StudioMenubarContent";
import { createHandlers, createProps } from "../inspector/StudioMenubarContent.test-fixture";
import {
  StudioCanvasFocusBar,
  StudioCanvasFocusHost,
} from "./StudioCanvasFocusBar";
import { StudioMenubarStatusSlots } from "./StudioMenubarStatusSlots";
import {
  DEFAULT_STUDIO_CANVAS_FOCUS_MODE,
  STUDIO_CANVAS_FOCUS_CORE_ACTIONS,
  STUDIO_CANVAS_FOCUS_MODE_STORAGE_KEY,
  isStudio2dCanvasFocusWorkspace,
  normalizeStudioCanvasFocusMode,
  readStudioCanvasFocusMode,
  setStudioCanvasFocusMode,
  writeStudioCanvasFocusMode,
} from "./studio-canvas-focus-mode";

vi.mock("../workspace/tool-belt-lazy-ui", () => ({
  preloadStudioAssetToolPopoverBody: vi.fn(),
}));
vi.mock("../studio-page-lazy-ui", () => ({
  StudioExportMenuPanel: () => <div data-studio-export-menu-panel="true" />,
  StudioMainMenu: () => <nav data-studio-main-menu="true" />,
  preloadStudioExportMenuPanel: vi.fn(),
}));
vi.mock("../StudioWorkspaceMenuGate", () => ({
  StudioWorkspaceMenuGate: () => <button type="button">작업공간</button>,
}));

const HANGUL_RE = /[가-힣]/u;

function createLayoutValue(documentWorkspace: "draw" | "comic" | "3d" = "draw") {
  return {
    documentKey: "doc-key-1",
    documentId: "doc-1",
    documentWorkspace,
    draftId: null,
    draftSessionEpoch: 0,
    instantWorkId: "instant-1",
    liveInviteRoleParam: null,
    liveRoomParam: null,
    projectId: "proj-1",
    remixId: null,
    workId: null,
  };
}

function createSelectionHandlers(
  overrides: Partial<StudioSelectionContextBarHandlers> = {},
): StudioSelectionContextBarHandlers {
  return {
    onQuickAction: vi.fn(),
    onReorder: vi.fn(),
    onAlign: vi.fn(),
    getSelectionRect: () => ({ left: 500, top: 360, width: 140, height: 90 }),
    getCanvasRect: () => ({ left: 0, top: 44, width: 1440, height: 856 }),
    ...overrides,
  };
}

beforeEach(() => {
  window.localStorage.clear();
  setStudioCanvasFocusMode(DEFAULT_STUDIO_CANVAS_FOCUS_MODE);
  useI18n.setState({ lang: "ko" });
  resetStudioCommandExecutionBindingsForTests();
  resetStudioReliabilityStatus();
});

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  document.documentElement.removeAttribute("data-studio-canvas-focus-mode");
  resetStudioCommandExecutionBindingsForTests();
  resetStudioReliabilityStatus();
  resetStudioRecentColorsBridgeForTests();
  vi.restoreAllMocks();
});

describe("studio-canvas-focus-mode store", () => {
  it("opens in focus canvas mode by default and normalizes invalid stored values safely", () => {
    expect(DEFAULT_STUDIO_CANVAS_FOCUS_MODE).toBe("focus");
    expect(readStudioCanvasFocusMode(window.localStorage)).toBe("focus");
    expect(normalizeStudioCanvasFocusMode("invalid")).toBe("focus");
    expect(normalizeStudioCanvasFocusMode("full-tools")).toBe("full-tools");

    window.localStorage.setItem(STUDIO_CANVAS_FOCUS_MODE_STORAGE_KEY, "{not-json");
    expect(readStudioCanvasFocusMode(window.localStorage)).toBe("focus");

    window.localStorage.setItem(
      STUDIO_CANVAS_FOCUS_MODE_STORAGE_KEY,
      JSON.stringify({ mode: "full-tools" }),
    );
    expect(readStudioCanvasFocusMode(window.localStorage)).toBe("full-tools");
  });

  it("persists focus and full-tools transitions across localStorage reads", () => {
    expect(writeStudioCanvasFocusMode("full-tools", window.localStorage)).toBe(true);
    expect(window.localStorage.getItem(STUDIO_CANVAS_FOCUS_MODE_STORAGE_KEY)).toBe("full-tools");
    expect(readStudioCanvasFocusMode(window.localStorage)).toBe("full-tools");

    setStudioCanvasFocusMode("focus");
    expect(window.localStorage.getItem(STUDIO_CANVAS_FOCUS_MODE_STORAGE_KEY)).toBe("focus");
    expect(readStudioCanvasFocusMode(window.localStorage)).toBe("focus");
  });

  it("targets 2D canvas workspaces and excludes 3D stage workspaces", () => {
    expect(isStudio2dCanvasFocusWorkspace("draw")).toBe(true);
    expect(isStudio2dCanvasFocusWorkspace("comic")).toBe(true);
    expect(isStudio2dCanvasFocusWorkspace("3d")).toBe(false);
    expect(isStudio2dCanvasFocusWorkspace("audio")).toBe(false);
  });
});

describe("StudioCanvasFocusBar", () => {
  it("renders a single 44px bar with exactly 6 core actions plus Show all tools and >=44px hit targets", () => {
    const callbacks = {
      onPen: vi.fn(),
      onEraser: vi.fn(),
      onBubble: vi.fn(),
      onUndo: vi.fn(),
      onOpenSaveStatus: vi.fn(),
      onExport: vi.fn(),
      onShowAllTools: vi.fn(),
    };
    const { container } = render(<StudioCanvasFocusBar {...callbacks} />);

    const bar = container.querySelector<HTMLElement>('[data-studio-canvas-focus-bar="true"]');
    expect(bar).not.toBeNull();
    expect(bar?.getAttribute("data-studio-single-bar-height")).toBe("44");
    expect(bar?.className).toContain("h-11");
    expect(bar?.className).toContain("min-h-11");

    const coreButtons = [...container.querySelectorAll<HTMLButtonElement>("[data-studio-focus-action]")];
    expect(coreButtons.map((button) => button.dataset.studioFocusAction)).toEqual([
      ...STUDIO_CANVAS_FOCUS_CORE_ACTIONS,
    ]);
    expect(coreButtons).toHaveLength(6);

    const allButtons = screen.getAllByRole("button");
    expect(allButtons).toHaveLength(7);
    for (const button of allButtons) {
      expect(button.className).toContain("min-h-11");
      expect(button.className).toContain("min-w-11");
      expect(button.className).toContain("px-0");
      expect(button.className).not.toMatch(/\bmin-h-(?:6|7|8|9|10)\b/u);
      expect(button.className).not.toContain("transition-all");
      expect(button.className).not.toContain("backdrop-blur");
      expect(button.className).not.toContain("animate-pulse");
      // 375px 모바일에서 7개 44px 버튼(344px <= 375px)이 클리핑 없이 수용되도록 라벨은 sm/md 이상에서만 노출한다.
      for (const span of button.querySelectorAll("span")) {
        expect(span.className).toMatch(/\bhidden\s+(?:sm|md):inline\b/u);
      }
    }

    fireEvent.click(screen.getByRole("button", { name: "펜" }));
    fireEvent.click(screen.getByRole("button", { name: "지우개" }));
    fireEvent.click(screen.getByRole("button", { name: "말풍선" }));
    fireEvent.click(screen.getByRole("button", { name: "실행취소" }));
    fireEvent.click(screen.getByRole("button", { name: "보관 상태: 보관됨" }));
    fireEvent.click(screen.getByRole("button", { name: "내보내기" }));
    fireEvent.click(screen.getByRole("button", { name: "모든 도구 보기" }));

    expect(callbacks.onPen).toHaveBeenCalledOnce();
    expect(callbacks.onEraser).toHaveBeenCalledOnce();
    expect(callbacks.onBubble).toHaveBeenCalledOnce();
    expect(callbacks.onUndo).toHaveBeenCalledOnce();
    expect(callbacks.onOpenSaveStatus).toHaveBeenCalledOnce();
    expect(callbacks.onExport).toHaveBeenCalledOnce();
    expect(callbacks.onShowAllTools).toHaveBeenCalledOnce();
  });

  it("renders clean English copy with zero Hangul when switched to English locale", () => {
    useI18n.setState({ lang: "en" });
    const { container } = render(
      <StudioCanvasFocusBar
        onPen={vi.fn()}
        onEraser={vi.fn()}
        onBubble={vi.fn()}
        onUndo={vi.fn()}
        onOpenSaveStatus={vi.fn()}
        onExport={vi.fn()}
        onShowAllTools={vi.fn()}
      />,
    );

    expect(screen.getByRole("button", { name: "Pen" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Eraser" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Bubble" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Undo" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Save status: Saved" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Export" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Show all tools" })).toBeTruthy();
    expect(HANGUL_RE.test(container.textContent ?? "")).toBe(false);
  });
});

describe("StudioCanvasFocusHost & StudioMenubarStatusSlots round-trip", () => {
  it("opens 2D editor in focus mode by default, delegates live commands, toggles to full-tools and returns", () => {
    const pen = vi.fn();
    const eraser = vi.fn();
    const bubble = vi.fn();
    const undo = vi.fn();
    const exportCmd = vi.fn();
    const dispose = installStudioCommandExecutionBindings([
      { commandId: "tool.pen", label: "펜", execute: pen, disabled: false },
      { commandId: "tool.eraser", label: "지우개", execute: eraser, disabled: false },
      { commandId: "insert.balloon", label: "말풍선", execute: bubble, disabled: false },
      { commandId: "edit.undo", label: "실행취소", execute: undo, disabled: false },
      { commandId: "file.export", label: "내보내기", execute: exportCmd, disabled: false },
    ]);

    try {
      render(
        <StudioDocumentLayoutContext.Provider value={createLayoutValue("draw")}>
          <StudioCanvasFocusHost />
          <StudioMenubarStatusSlots />
        </StudioDocumentLayoutContext.Provider>,
      );

      expect(document.documentElement.getAttribute("data-studio-canvas-focus-mode")).toBe("focus");
      expect(document.querySelector('[data-studio-canvas-focus-bar="true"]')).not.toBeNull();
      expect(screen.queryByRole("button", { name: "집중 캔버스" })).toBeNull();

      fireEvent.click(screen.getByRole("button", { name: "펜" }));
      fireEvent.click(screen.getByRole("button", { name: "지우개" }));
      fireEvent.click(screen.getByRole("button", { name: "말풍선" }));
      fireEvent.click(screen.getByRole("button", { name: "실행취소" }));
      fireEvent.click(screen.getByRole("button", { name: "내보내기" }));

      expect(pen).toHaveBeenCalledOnce();
      expect(eraser).toHaveBeenCalledOnce();
      expect(bubble).toHaveBeenCalledOnce();
      expect(undo).toHaveBeenCalledOnce();
      expect(exportCmd).toHaveBeenCalledOnce();

      act(() => {
        reportStudioReliabilitySignal({
          channel: "save",
          level: "failed",
          title: "저장 확인 필요",
          at: 1_000,
        });
      });
      expect(screen.getByRole("button", { name: "보관 상태: 보관 확인" })).toBeTruthy();

      fireEvent.click(screen.getByRole("button", { name: "모든 도구 보기" }));
      expect(document.documentElement.getAttribute("data-studio-canvas-focus-mode")).toBe("full-tools");
      expect(document.querySelector('[data-studio-canvas-focus-bar="true"]')).toBeNull();
      expect(window.localStorage.getItem(STUDIO_CANVAS_FOCUS_MODE_STORAGE_KEY)).toBe("full-tools");

      // 데스크톱 메뉴바 복귀 버튼과 모바일(lg:hidden) 복귀 버튼 모두 44px로 존재한다.
      const desktopReturnButton = document.querySelector<HTMLButtonElement>(
        '[data-studio-canvas-focus-toggle="enter-focus"]',
      );
      const mobileReturnButton = document.querySelector<HTMLButtonElement>(
        '[data-studio-canvas-focus-toggle="enter-focus-mobile"]',
      );
      expect(desktopReturnButton?.className).toContain("min-h-11");
      expect(mobileReturnButton?.className).toContain("min-h-11");
      expect(mobileReturnButton?.className).toContain("lg:hidden");

      fireEvent.click(desktopReturnButton!);
      expect(document.documentElement.getAttribute("data-studio-canvas-focus-mode")).toBe("focus");
      expect(document.querySelector('[data-studio-canvas-focus-bar="true"]')).not.toBeNull();

      // 모바일 복귀 경로 1클릭 왕복 검증
      fireEvent.click(screen.getByRole("button", { name: "모든 도구 보기" }));
      const mobileReturnAgain = document.querySelector<HTMLButtonElement>(
        '[data-studio-canvas-focus-toggle="enter-focus-mobile"]',
      );
      expect(mobileReturnAgain).not.toBeNull();
      fireEvent.click(mobileReturnAgain!);
      expect(document.documentElement.getAttribute("data-studio-canvas-focus-mode")).toBe("focus");
      expect(document.querySelector('[data-studio-canvas-focus-bar="true"]')).not.toBeNull();
    } finally {
      dispose();
    }
  });

  it("completes focus -> full-tools -> focus -> full-tools in one click per transition with StudioMenubarContent", () => {
    const stableHandlers = createHandlers();
    render(
      <StudioDocumentLayoutContext.Provider value={createLayoutValue("draw")}>
        <StudioCanvasFocusHost />
        <StudioMenubarContent {...createProps({ uiDensityMode: "focus", stableHandlers })} />
      </StudioDocumentLayoutContext.Provider>,
    );

    // 1. 초기 집중 모드 → 1클릭 모든 도구 보기
    expect(document.documentElement.getAttribute("data-studio-canvas-focus-mode")).toBe("focus");
    fireEvent.click(screen.getAllByRole("button", { name: "모든 도구 보기" })[0]!);
    expect(document.documentElement.getAttribute("data-studio-canvas-focus-mode")).toBe("full-tools");
    expect(document.querySelector('[data-studio-canvas-focus-bar="true"]')).toBeNull();
    expect(document.querySelector('[data-studio-menubar-primary="true"]')).not.toBeNull();

    // 2. 1클릭 집중 캔버스 복귀
    const enterFocus = document.querySelector<HTMLButtonElement>(
      '[data-studio-canvas-focus-toggle="enter-focus"]',
    );
    expect(enterFocus).not.toBeNull();
    fireEvent.click(enterFocus!);
    expect(document.documentElement.getAttribute("data-studio-canvas-focus-mode")).toBe("focus");
    expect(document.querySelector('[data-studio-canvas-focus-bar="true"]')).not.toBeNull();

    // 3. 다시 1클릭 모든 도구 보기 — 2중 클릭 없이 즉시 전체 메뉴바 표시
    fireEvent.click(screen.getAllByRole("button", { name: "모든 도구 보기" })[0]!);
    expect(document.documentElement.getAttribute("data-studio-canvas-focus-mode")).toBe("full-tools");
    expect(document.querySelector('[data-studio-canvas-focus-bar="true"]')).toBeNull();
    expect(document.querySelector('[data-studio-menubar-primary="true"]')).not.toBeNull();
  });

  it("does not activate 2D focus bar on 3D workspace routes", () => {
    render(
      <StudioDocumentLayoutContext.Provider value={createLayoutValue("3d")}>
        <StudioCanvasFocusHost />
      </StudioDocumentLayoutContext.Provider>,
    );
    expect(document.documentElement.getAttribute("data-studio-canvas-focus-mode")).toBe("full-tools");
    expect(document.querySelector('[data-studio-canvas-focus-bar="true"]')).toBeNull();
    expect(document.querySelector('[data-studio-canvas-focus-return-mobile="true"]')).toBeNull();
  });

  it("renders the 1-click Focus canvas return toggle in StudioMenubarContent when in full-tools mode", () => {
    setStudioCanvasFocusMode("full-tools");
    render(<StudioMenubarContent {...createProps()} />);

    const focusToggle = screen.getByRole("button", { name: "집중 캔버스" });
    expect(focusToggle.className).toContain("min-h-11");
    fireEvent.click(focusToggle);
    expect(readStudioCanvasFocusMode(window.localStorage)).toBe("focus");
  });

  it("renders StudioCanvasFocusBar inside StudioMenubarContent when uiDensityMode is focus", () => {
    const setStudioUiDensity = vi.fn();
    const stableHandlers = { ...createHandlers(), setStudioUiDensity };
    render(
      <StudioMenubarContent
        {...createProps({ uiDensityMode: "focus", undoDisabled: false, stableHandlers })}
      />,
    );

    expect(document.querySelector('[data-studio-canvas-focus-bar="true"]')).not.toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "실행취소" }));
    expect(stableHandlers.undo).toHaveBeenCalledOnce();

    fireEvent.click(screen.getByRole("button", { name: "모든 도구 보기" }));
    expect(readStudioCanvasFocusMode(window.localStorage)).toBe("full-tools");
    expect(setStudioUiDensity).toHaveBeenCalledWith("simple");
  });
});

describe("StudioSelectionContextBar compact floating pill", () => {
  it("shows 4-5 core properties with >=44px hit targets and semantic tokens in compact mode", () => {
    const rafQueue: FrameRequestCallback[] = [];
    vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
      rafQueue.push(callback);
      return rafQueue.length;
    });
    vi.stubGlobal("cancelAnimationFrame", () => undefined);
    const prevWidth = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "offsetWidth");
    const prevHeight = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "offsetHeight");
    Object.defineProperty(HTMLElement.prototype, "offsetWidth", {
      configurable: true,
      get() {
        return this.dataset?.studioSelectionContextBar === "true" ? 236 : 0;
      },
    });
    Object.defineProperty(HTMLElement.prototype, "offsetHeight", {
      configurable: true,
      get() {
        return this.dataset?.studioSelectionContextBar === "true" ? 52 : 0;
      },
    });

    try {
      const onEditBubbleText = vi.fn();
      const bag = createSelectionHandlers({ onEditBubbleText });
      render(
        <StudioSelectionContextBar
          visible
          selectionCount={1}
          selectionKind="bubble"
          compactCoreOnly
          readOnly={false}
          canDelete
          stableHandlers={bag}
        />,
      );
      for (const callback of rafQueue.splice(0)) callback(0);

      const bar = document.body.querySelector<HTMLElement>('[data-studio-selection-context-bar="true"]');
      expect(bar).not.toBeNull();
      expect(bar?.style.visibility).toBe("visible");
      expect(bar?.getAttribute("data-studio-selection-pill")).toBe("true");
      expect(bar?.getAttribute("data-studio-selection-kind")).toBe("bubble");
      expect(bar?.className).toContain("rounded-full");
      expect(bar?.className).toContain("bg-card");
      expect(bar?.className).toContain("border-line");
      expect(bar?.className).not.toContain("oklch(");

      const buttons = screen.getAllByRole("button");
      expect(buttons).toHaveLength(5);
      for (const button of buttons) {
        expect(button.className).toContain("min-h-11");
        expect(button.className).toContain("min-w-11");
      }

      fireEvent.click(screen.getByRole("button", { name: "대사 편집" }));
      expect(onEditBubbleText).toHaveBeenCalledOnce();
      expect(screen.queryByRole("button", { name: "앞으로" })).toBeNull();
    } finally {
      vi.unstubAllGlobals();
      if (prevWidth) Object.defineProperty(HTMLElement.prototype, "offsetWidth", prevWidth);
      if (prevHeight) Object.defineProperty(HTMLElement.prototype, "offsetHeight", prevHeight);
    }
  });
});

describe("StudioFocusQuickPalette", () => {
  it("routes StudioCanvasFocusHost quick palette controls directly to the live editor owner without Provider or DOM chrome and restores focus on Escape", async () => {
    resetStudioRecentColorsBridgeForTests();
    const setColor = vi.fn();
    const setStrokeWidth = vi.fn();
    const addBubble = vi.fn();
    const pen = vi.fn();
    const disposeBindings = installStudioCommandExecutionBindings([
      { commandId: "tool.pen", label: "펜", execute: pen, disabled: false },
    ]);
    const disposeOwner = registerStudioFocusQuickControlsOwner({
      color: "#16100c",
      strokeWidth: 6,
      setColor,
      setStrokeWidth,
      addBubble,
    });

    try {
      render(
        <StudioDocumentLayoutContext.Provider value={createLayoutValue("draw")}>
          <StudioCanvasFocusHost />
        </StudioDocumentLayoutContext.Provider>,
      );

      const penButton = screen.getByRole("button", { name: "펜" });
      fireEvent.click(penButton);
      expect(pen).toHaveBeenCalledOnce();

      const dialog = await screen.findByRole("dialog", { name: "빠른 잉크 · 말풍선 팔레트" });
      expect(dialog.getAttribute("data-studio-focus-quick-section")).toBe("ink");
      expect(dialog.querySelectorAll("[data-studio-focus-ink-swatch]")).toHaveLength(6);
      expect(dialog.querySelectorAll("[data-studio-focus-stroke-width]")).toHaveLength(3);
      expect(dialog.querySelectorAll("[data-studio-focus-bubble-variant]")).toHaveLength(3);
      expect(dialog.querySelector("[data-studio-focus-quick-unavailable]")).toBeNull();

      for (const btn of dialog.querySelectorAll<HTMLButtonElement>("button")) {
        expect(btn.disabled).toBe(false);
        expect(btn.className).toContain("min-h-11");
        expect(btn.className).not.toContain("transition-all");
        expect(btn.className).not.toContain("backdrop-blur");
        expect(btn.className).not.toContain("bg-surface");
      }

      fireEvent.click(dialog.querySelector<HTMLButtonElement>('[data-studio-focus-ink-swatch="#9b3a2e"]')!);
      expect(setColor).toHaveBeenCalledWith("#9b3a2e");
      expect(getStudioRecentColorsSnapshot()).toContain("#9b3a2e");

      fireEvent.click(dialog.querySelector<HTMLButtonElement>('[data-studio-focus-stroke-width="12"]')!);
      expect(setStrokeWidth).toHaveBeenCalledWith(12);

      fireEvent.keyDown(dialog, { key: "Escape" });
      expect(screen.queryByRole("dialog", { name: "빠른 잉크 · 말풍선 팔레트" })).toBeNull();
      expect(document.activeElement).toBe(penButton);

      const bubbleButton = screen.getByRole("button", { name: "말풍선" });
      fireEvent.contextMenu(bubbleButton);
      const bubbleDialog = await screen.findByRole("dialog", { name: "빠른 잉크 · 말풍선 팔레트" });
      expect(bubbleDialog.getAttribute("data-studio-focus-quick-section")).toBe("bubble");

      fireEvent.click(bubbleDialog.querySelector<HTMLButtonElement>('[data-studio-focus-bubble-variant="shout"]')!);
      expect(addBubble).toHaveBeenCalledWith("shout");
      expect(screen.queryByRole("dialog", { name: "빠른 잉크 · 말풍선 팔레트" })).toBeNull();
      expect(document.activeElement).toBe(bubbleButton);
    } finally {
      disposeOwner();
      disposeBindings();
    }
  });

  it("disables quick palette controls honestly when no live editor owner is registered", async () => {
    render(
      <StudioDocumentLayoutContext.Provider value={createLayoutValue("draw")}>
        <StudioCanvasFocusHost />
      </StudioDocumentLayoutContext.Provider>,
    );

    fireEvent.click(screen.getByRole("button", { name: "펜" }));
    const dialog = await screen.findByRole("dialog", { name: "빠른 잉크 · 말풍선 팔레트" });
    expect(dialog.querySelector("[data-studio-focus-quick-unavailable]")).not.toBeNull();
    expect(dialog.querySelector<HTMLButtonElement>('[data-studio-focus-ink-swatch="#9b3a2e"]')?.disabled).toBe(true);
    expect(dialog.querySelector<HTMLButtonElement>('[data-studio-focus-stroke-width="12"]')?.disabled).toBe(true);
    expect(dialog.querySelector<HTMLButtonElement>('[data-studio-focus-bubble-variant="shout"]')?.disabled).toBe(true);
  });

  it("renders clean English quick palette copy with zero Hangul", async () => {
    useI18n.setState({ lang: "en" });
    render(
      <StudioDocumentLayoutContext.Provider value={createLayoutValue("draw")}>
        <StudioCanvasFocusHost />
      </StudioDocumentLayoutContext.Provider>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Pen" }));
    const dialog = await screen.findByRole("dialog", { name: "Quick ink and bubble palette" });
    expect(HANGUL_RE.test(dialog.textContent ?? "")).toBe(false);
    expect(HANGUL_RE.test(dialog.getAttribute("aria-label") ?? "")).toBe(false);
  });
});
