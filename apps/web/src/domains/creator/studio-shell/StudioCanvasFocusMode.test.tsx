// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { useRef, useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { STUDIO_MENU_BASE_STATE } from "../__fixtures__/studio-main-menu.test-fixture";
import { renderStudioCanvasStageHud, type StudioCanvasStageHudContext } from "../canvas/StudioCanvasStageHud";
import {
  getStudioRecentColorsSnapshot,
  resetStudioRecentColorsBridgeForTests,
} from "../workspace/recent-colors-bridge";
import {
  createEmptyOperationJournal,
  createJournalCheckpoint,
} from "../workspace/operation-recovery-coordinator";
import { createStudioSaveSyncSignalStore } from "../workspace/save-sync-signals";
import { buildStudioWindowMenuItems } from "../workspace/main-menu-items-workspace";
import { defaultStudioAppSettings, type StudioAppSettings } from "../studio-app-settings";
import { useStudioUiDensityPreference } from "../studio-cuttoon-editor/runtime/useStudioUiDensityPreference";
import { StudioSaveSyncStatusCenter } from "../StudioSaveSyncStatusCenter";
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
  StudioLivePressureHudPill: () => null,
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
  Reflect.deleteProperty(globalThis, "Konva");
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
    const { container, rerender } = render(<StudioCanvasFocusBar {...callbacks} />);

    const bar = container.querySelector<HTMLElement>('[data-studio-canvas-focus-bar="true"]');
    expect(bar).not.toBeNull();
    expect(bar?.hasAttribute("data-studio-focus-pinned")).toBe(false);
    rerender(<StudioCanvasFocusBar {...callbacks} pinned />);
    expect(bar?.getAttribute("data-studio-focus-pinned")).toBe("true");
    expect(bar?.getAttribute("data-studio-single-bar-height")).toBe("44");
    expect(bar?.className).toContain("h-11");
    expect(bar?.className).toContain("min-h-11");

    const coreButtons = [...container.querySelectorAll<HTMLButtonElement>("[data-studio-focus-action]")];
    expect(coreButtons.map((button) => button.dataset.studioFocusAction)).toEqual([
      ...STUDIO_CANVAS_FOCUS_CORE_ACTIONS,
    ]);
    expect(coreButtons).toHaveLength(6);

    const allButtons = screen.getAllByRole("button");
    expect(allButtons).toHaveLength(8);
    for (const button of allButtons) {
      expect(button.className).toContain("min-h-11");
      expect(button.className).toContain("min-w-11");
      expect(button.className).toContain("px-0");
      expect(button.className).not.toMatch(/\bmin-h-(?:6|7|8|9|10)\b/u);
      expect(button.className).not.toContain("transition-all");
      expect(button.className).not.toContain("backdrop-blur");
      expect(button.className).not.toContain("animate-pulse");
      // 375px 모바일에서 8개 44px 버튼(374px <= 375px)이 클리핑 없이 수용되도록 라벨은 sm/md 이상에서만 노출한다.
      for (const span of button.querySelectorAll("span:not([data-studio-proof-sync-dot])")) {
        expect(span.className).toMatch(/\bhidden\s+(?:sm|md):inline\b/u);
      }
    }

    const proofTrigger = screen.getByRole("button", { name: "보기 교정 · 로컬 저장됨" });
    expect(proofTrigger.getAttribute("aria-expanded")).toBe("false");
    expect(proofTrigger.querySelector('[data-studio-proof-sync-dot="true"]')?.className).toContain("size-1.5");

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
    expect(screen.getByRole("button", { name: "View proof · Saved locally" })).toBeTruthy();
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
      drawingTools: { activeTool: "pen", blocked: false, select: vi.fn() },
      color: "#16100c",
      strokeWidth: 6,
      setColor, setStrokeWidth, addBubble,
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

  it("focus 모드에서 .studio-drawing-clarity-context-row가 숨겨져도 전체 뷰포트가 아니라 실시간 선택 bounds로 앵커링한다 (#4173)", () => {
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
        return this.dataset?.studioSelectionContextBar === "true" ? 236 : 800;
      },
    });
    Object.defineProperty(HTMLElement.prototype, "offsetHeight", {
      configurable: true,
      get() {
        return this.dataset?.studioSelectionContextBar === "true" ? 52 : 600;
      },
    });

    try {
      setStudioCanvasFocusMode("focus");
      const { rerender } = render(
        <StudioDocumentLayoutContext.Provider value={createLayoutValue("draw")}>
          <div data-studio-editor="true">
            <div className="studio-drawing-clarity-context-row" style={{ display: "none" }}>
              <div data-studio-selection-command-lane="true">1개 선택 · 말풍선</div>
            </div>
            <div
              data-studio-canvas-viewport="true"
              ref={(el) => {
                if (el) {
                  el.getBoundingClientRect = () =>
                    ({ left: 0, top: 44, width: 1440, height: 856, right: 1440, bottom: 900, x: 0, y: 44, toJSON: () => ({}) }) as DOMRect;
                }
              }}
            >
              <div
                data-testid="live-selected-el"
                data-studio-selected="true"
                ref={(el) => {
                  if (el) {
                    el.getBoundingClientRect = () =>
                      ({ left: 500, top: 420, width: 120, height: 80, right: 620, bottom: 500, x: 500, y: 420, toJSON: () => ({}) }) as DOMRect;
                  }
                }}
              />
            </div>
          </div>
          <StudioCanvasFocusHost />
        </StudioDocumentLayoutContext.Provider>,
      );

      for (const callback of rafQueue.splice(0)) callback(0);
      const bar = document.body.querySelector<HTMLElement>('[data-studio-selection-context-bar="true"]');
      expect(bar).not.toBeNull();
      expect(bar?.style.visibility).toBe("visible");
      const match = /translate3d\([^,]+,\s*(\d+)px/u.exec(bar?.style.transform ?? "");
      expect(match).not.toBeNull();
      expect(Number(match?.[1])).toBeGreaterThan(280);

      const selectedEl = screen.getByTestId("live-selected-el");
      selectedEl.removeAttribute("data-studio-selected");
      (globalThis as Record<string, unknown>).Konva = undefined;
      rerender(
        <StudioDocumentLayoutContext.Provider value={createLayoutValue("draw")}>
          <div data-studio-editor="true">
            <div className="studio-drawing-clarity-context-row" style={{ display: "none" }}>
              <div data-studio-selection-command-lane="true">1개 선택 · 말풍선</div>
            </div>
            <div
              data-studio-canvas-viewport="true"
              ref={(el) => {
                if (el) {
                  el.getBoundingClientRect = () =>
                    ({ left: 0, top: 44, width: 1440, height: 856, right: 1440, bottom: 900, x: 0, y: 44, toJSON: () => ({}) }) as DOMRect;
                }
              }}
            />
          </div>
          <StudioCanvasFocusHost />
        </StudioDocumentLayoutContext.Provider>,
      );
      window.dispatchEvent(new Event("resize"));
      for (const callback of rafQueue.splice(0)) callback(0);
      expect(document.body.querySelector<HTMLElement>('[data-studio-selection-context-bar="true"]')?.style.visibility).toBe("hidden");
    } finally {
      vi.unstubAllGlobals();
      if (prevWidth) Object.defineProperty(HTMLElement.prototype, "offsetWidth", prevWidth);
      if (prevHeight) Object.defineProperty(HTMLElement.prototype, "offsetHeight", prevHeight);
    }
  });
});

describe("density/focus mode sync & honest save state (#4173, #4178)", () => {
  it("useStudioUiDensityPreference·StudioMenubarStatusSlots·StudioCanvasFocusHost·StageHud·window.all-tools가 양방향 동기화된다", () => {
    const initial = defaultStudioAppSettings();
    const { result } = renderHook(() => {
      const ref = useRef<StudioAppSettings>(initial);
      const [settings, setSettings] = useState(initial);
      ref.current = settings;
      return useStudioUiDensityPreference({
        launchDensity: null,
        appSettingsRef: ref,
        replaceAppSettings: setSettings,
        persistAppSettings: vi.fn(),
        closeRightPanelForFocusModeRef: useRef(() => undefined),
      });
    });

    act(() => result.current.setStudioUiDensity("focus"));
    expect(readStudioCanvasFocusMode(window.localStorage)).toBe("focus");

    const setUiSpy = vi.fn();
    const menuItems = buildStudioWindowMenuItems({
      state: { ...STUDIO_MENU_BASE_STATE, uiDensityMode: "focus" },
      editor: { setStudioUiDensity: setUiSpy } as never,
      ui: { collapseSidePanels: vi.fn(), expandSidePanels: vi.fn(), toggleLeftPanel: vi.fn() } as never,
    });
    const allTools = menuItems.find((item) => item.commandId === "window.all-tools");
    allTools?.onSelect();
    expect(setUiSpy).toHaveBeenCalledWith("simple");
    expect(readStudioCanvasFocusMode(window.localStorage)).toBe("full-tools");

    const slotsView = render(<StudioMenubarStatusSlots />);
    fireEvent.click(document.querySelector<HTMLButtonElement>('[data-studio-canvas-focus-toggle="enter-focus"]')!);
    expect(readStudioCanvasFocusMode(window.localStorage)).toBe("focus");
    expect(result.current.uiDensityMode).toBe("focus");
    slotsView.unmount();

    const focusHostView = render(
      <StudioDocumentLayoutContext.Provider value={createLayoutValue("draw")}>
        <StudioCanvasFocusHost />
      </StudioDocumentLayoutContext.Provider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "모든 도구 보기" }));
    expect(readStudioCanvasFocusMode(window.localStorage)).toBe("full-tools");
    expect(result.current.uiDensityMode).toBe("simple");
    focusHostView.unmount();

    cleanup();
    const hudSetDensity = vi.fn();
    render(
      <>
        {renderStudioCanvasStageHud({
          activeCatalogBrushName: "펜",
          activePage: { id: "p1", elements: [] },
          activePageIndex: 0,
          appSettings: initial,
          brushOpacity: 1,
          canvasOnlyMode: false,
          drawMode: "pen",
          drawShape: "rect",
          enterCanvasOnlyMode: vi.fn(),
          eraserPresetActive: false,
          fitCanvasToWidth: vi.fn(),
          isMobile: false,
          liveDrawPressureStore: {},
          mobileImmersive: false,
          pageSequenceOpen: false,
          pressureCurve: 1,
          quickShapeActive: false,
          scale: 1,
          selected: null,
          setCanvasOnlyMode: vi.fn(),
          setPageSequenceOpen: vi.fn(),
          setStudioUiDensity: hudSetDensity,
          setZoom: vi.fn(),
          setZoomLocked: vi.fn(),
          shapeFill: false,
          stabilizer: 0,
          stabilizerMode: "standard",
          strokeWidth: 4,
          symmetryType: "none",
          t: (_k: string, fb?: string) => fb ?? _k,
          toggleWheelCanvasMode: vi.fn(),
          tool: "draw",
          uiDensityMode: "simple",
          viewBusyReason: undefined,
          viewTransformSuppressed: false,
          zoom: 1,
          zoomInAtLimit: false,
          zoomInUnavailableReason: undefined,
          zoomLocked: false,
          zoomOutAtLimit: false,
          zoomOutUnavailableReason: undefined,
        } as unknown as StudioCanvasStageHudContext)}
      </>,
    );
    fireEvent.click(screen.getByRole("button", { name: /집중/u }));
    expect(hudSetDensity).toHaveBeenCalledWith("focus");
    expect(readStudioCanvasFocusMode(window.localStorage)).toBe("focus");
  });

  it("점(.studio-drawing-save-dot)이 없어도 첫 저장 전·대기 작업 중에는 '보관됨'을 절대 표시하지 않는다", () => {
    const store = createStudioSaveSyncSignalStore();
    const view = render(
      <StudioMenubarContent
        {...createProps({ uiDensityMode: "focus", saving: false, saveSyncStore: store })}
      />,
    );

    const saveBtn = () => document.querySelector<HTMLButtonElement>('[data-studio-focus-action="save-status"]')!;
    expect(saveBtn().getAttribute("data-studio-focus-save-state")).toBe("unsaved");
    expect(saveBtn().getAttribute("aria-label")).toBe("보관 상태: 저장 전");

    act(() => {
      store.noteBaseline(1);
      store.noteDurableGeneration(1);
      store.noteDurableReceipt({ savedAtMs: 1_000, authority: "opfs-journal", sequence: 1, revision: 1, generation: 1 });
      store.noteEditGeneration(2);
    });
    expect(saveBtn().getAttribute("data-studio-focus-save-state")).toBe("saving");
    expect(saveBtn().getAttribute("aria-label")).toBe("보관 상태: 보관 중");

    act(() => {
      store.noteDurableGeneration(2);
      store.noteDurableReceipt({ savedAtMs: 2_000, authority: "opfs-journal", sequence: 2, revision: 2, generation: 2 });
    });
    expect(saveBtn().getAttribute("data-studio-focus-save-state")).toBe("saved");
    expect(saveBtn().getAttribute("aria-label")).toBe("보관 상태: 보관됨");

    view.unmount();
    const centerView = render(
      <StudioDocumentLayoutContext.Provider value={createLayoutValue("draw")}>
        <StudioSaveSyncStatusCenter journal={createEmptyOperationJournal("focus-empty")} />
        <StudioCanvasFocusHost />
      </StudioDocumentLayoutContext.Provider>,
    );
    expect(saveBtn().getAttribute("data-studio-focus-save-state")).toBe("unsaved");

    const savedJournal = createJournalCheckpoint(createEmptyOperationJournal("focus-pending"), {});
    centerView.rerender(
      <StudioDocumentLayoutContext.Provider value={createLayoutValue("draw")}>
        <StudioSaveSyncStatusCenter
          journal={savedJournal}
          statusOverride={{
            documentId: "focus-pending",
            localDurable: true,
            pendingOperationsCount: 2,
            lastSavedAt: 1_000,
            lastCheckpointAt: 1_000,
            cloudSyncStatus: "pending",
            summaryText: "",
          }}
        />
        <StudioCanvasFocusHost />
      </StudioDocumentLayoutContext.Provider>,
    );
    expect(saveBtn().getAttribute("data-studio-focus-save-state")).toBe("saving");

    centerView.rerender(
      <StudioDocumentLayoutContext.Provider value={createLayoutValue("draw")}>
        <StudioSaveSyncStatusCenter journal={savedJournal} />
        <StudioCanvasFocusHost />
      </StudioDocumentLayoutContext.Provider>,
    );
    expect(saveBtn().getAttribute("data-studio-focus-save-state")).toBe("saved");

    centerView.rerender(
      <StudioDocumentLayoutContext.Provider value={createLayoutValue("draw")}>
        <StudioSaveSyncStatusCenter readOnlyTab journal={savedJournal} />
        <StudioCanvasFocusHost />
      </StudioDocumentLayoutContext.Provider>,
    );
    expect(saveBtn().getAttribute("data-studio-focus-save-state")).toBe("attention");
  });

  it("데스크톱 집중 모드에서 Menubar와 Host가 함께 마운트돼도 단일 집중 바만 그리고 activeTool·saveSyncStore를 정확히 반영한다", () => {
    const store = createStudioSaveSyncSignalStore();
    const stableHandlers = createHandlers();
    render(
      <StudioDocumentLayoutContext.Provider value={createLayoutValue("draw")}>
        <StudioCanvasFocusHost />
        <StudioMenubarContent
          {...createProps({
            uiDensityMode: "focus",
            activeTool: "eraser",
            saving: false,
            saveSyncStore: store,
            stableHandlers,
          })}
        />
      </StudioDocumentLayoutContext.Provider>,
    );

    expect(document.querySelectorAll('[data-studio-canvas-focus-bar="true"]')).toHaveLength(1);
    const eraserBtn = screen.getByRole("button", { name: "지우개" });
    const penBtn = screen.getByRole("button", { name: "펜" });
    expect(eraserBtn.getAttribute("aria-pressed")).toBe("true");
    expect(penBtn.getAttribute("aria-pressed")).toBe("false");

    // 지우개 활성 상태에서 펜으로 전환 시 첫 클릭에서 퀵 팔레트를 열지 않고 도구만 전환한다.
    fireEvent.click(penBtn);
    expect(document.querySelector('[data-studio-focus-quick-palette="ink"]')).toBeNull();
    expect(screen.getByRole("button", { name: /보관 상태:/ }).getAttribute("data-studio-focus-save-state")).toBe("unsaved");
  });

  it("연결된 편집기 소유자가 선택 말풍선을 제공하면 StudioCanvasFocusHost에서 대사 인라인 편집을 연다", () => {
    setStudioCanvasFocusMode("focus");
    const rafQueue: FrameRequestCallback[] = [];
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
      rafQueue.push(cb);
      return rafQueue.length;
    });
    vi.stubGlobal("cancelAnimationFrame", () => undefined);
    const prevWidth = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "offsetWidth");
    const prevHeight = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "offsetHeight");
    Object.defineProperty(HTMLElement.prototype, "offsetWidth", {
      configurable: true,
      get() { return this.dataset?.studioSelectionContextBar === "true" ? 280 : 0; },
    });
    Object.defineProperty(HTMLElement.prototype, "offsetHeight", {
      configurable: true,
      get() { return this.dataset?.studioSelectionContextBar === "true" ? 120 : 0; },
    });

    const onChangeBubbleInline = vi.fn();
    const disposeOwner = registerStudioFocusQuickControlsOwner({
      color: "#16100c",
      strokeWidth: 4,
      setColor: vi.fn(),
      setStrokeWidth: vi.fn(),
      addBubble: vi.fn(),
      bubbleInlineState: { text: "처음 대사", fontSize: 24, textAlign: "center" },
      onChangeBubbleInline,
    });

    try {
      render(
        <StudioDocumentLayoutContext.Provider value={createLayoutValue("draw")}>
          <div data-studio-editor="true">
            <div
              data-studio-canvas-viewport="true"
              ref={(el) => {
                if (el) {
                  el.getBoundingClientRect = () =>
                    ({ left: 0, top: 44, width: 1440, height: 856, right: 1440, bottom: 900, x: 0, y: 44, toJSON: () => ({}) }) as DOMRect;
                }
              }}
            >
              <div
                data-studio-selected="true"
                ref={(el) => {
                  if (el) {
                    el.getBoundingClientRect = () =>
                      ({ left: 500, top: 420, width: 120, height: 80, right: 620, bottom: 500, x: 500, y: 420, toJSON: () => ({}) }) as DOMRect;
                  }
                }}
              />
            </div>
          </div>
          <StudioCanvasFocusHost />
        </StudioDocumentLayoutContext.Provider>,
      );

      for (const callback of rafQueue.splice(0)) callback(0);
      const editBubbleBtn = screen.getByRole("button", { name: "대사 편집" });
      fireEvent.click(editBubbleBtn);
      for (const callback of rafQueue.splice(0)) callback(0);
      const panel = document.body.querySelector<HTMLElement>('[data-studio-selection-inline-bubble="true"]');
      expect(panel).not.toBeNull();

      const textbox = panel!.querySelector<HTMLInputElement>('input[aria-label="말풍선 대사"]');
      expect(textbox?.value).toBe("처음 대사");
      fireEvent.change(textbox!, { target: { value: "바뀐 대사" } });
      expect(onChangeBubbleInline).toHaveBeenCalledWith({ text: "바뀐 대사" });
    } finally {
      disposeOwner();
      vi.unstubAllGlobals();
      if (prevWidth) Object.defineProperty(HTMLElement.prototype, "offsetWidth", prevWidth);
      if (prevHeight) Object.defineProperty(HTMLElement.prototype, "offsetHeight", prevHeight);
    }
  });
});
