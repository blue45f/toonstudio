// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { STUDIO_FILTER_DIALOG_CATALOG } from "./filter/studio-filter-catalog";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { runMobileDockLateNotice } from "./brush/studio-mobile-brush-readiness.test.helper";
import { isStudioTransparentColorActive } from "./brush/studio-transparent-color-store";
import { StudioColorWorkspaceProvider } from "./color/StudioColorWorkspaceContext";
import { DEFAULT_STUDIO_LIVING_INK_MATERIAL_CONTROLS } from "./brush/living-ink-gpu-protocol";
import { STUDIO_MOBILE_DRAW_SHEET_DEFAULT_SNAP, STUDIO_MOBILE_PAGES_SHEET_ID } from "./hardware/mobile-sheet-snap";
import {
  StudioBrushLibraryPanel,
  StudioBrushStudio,
  StudioShapePickerGrid,
  StudioUnifiedBrushPicker,
  loadStudioBrushStudio,
} from "./studio-page-lazy-ui";
import { StudioMobileEditingDock, type StudioMobileEditingDockHandlers, type StudioMobileEditingDockProps } from "./StudioMobileEditingDock";
import { StudioMobileSheetHandle } from "./hardware/StudioMobileSheetHandle";
import { studioTouchGestureHint } from "./studio-cuttoon-editor/studio-palm-rejection";
import { DrawingClarityContext, type DrawingClarityState } from "./studio-cuttoon-editor/StudioDrawingClarityContext";
import { StudioDrawingClarityMore } from "./studio-cuttoon-editor/StudioDrawingClarityMore";
import type { NormalizedStudioBrushDynamicsSettings } from "./brush/studio-brush-dynamics";
import type { StudioBrushSnapshot } from "./brush/studio-brush-library";
import type { StudioProDrawPrefs } from "./workspace/draw-prefs";
import type { StudioWorkspaceState } from "./studio-workspaces";
import { i18nDict, registerI18nLocaleEntries, useI18n } from "@/shared/lib/i18n";

interface MockDockButtonProps {
  readonly "aria-controls"?: string;
  readonly "aria-describedby"?: string;
  readonly swatch?: import("react").ReactNode;
  readonly "aria-expanded"?: boolean;
  readonly "aria-haspopup"?: "dialog";
  readonly "aria-label"?: string;
  readonly "aria-pressed"?: boolean;
  readonly "data-studio-mobile-comment-trigger"?: string;
  readonly "data-studio-mobile-tool"?: string;
  readonly className?: string;
  readonly disabled?: boolean;
  readonly hintDescription?: string;
  readonly hintPreview?: string;
  readonly hintPreviewVariant?: string;
  readonly hintUnavailableReason?: string;
  readonly label: string;
  readonly caption?: string;
  readonly onClick?: () => void;
  readonly onFocus?: (event: import("react").FocusEvent<HTMLButtonElement>) => void;
  readonly onPointerDown?: import("react").PointerEventHandler<HTMLButtonElement>;
  readonly onPointerEnter?: import("react").PointerEventHandler<HTMLButtonElement>;
  readonly title?: string;
}
const renderMobileBrushEditor = vi.hoisted(() => vi.fn());
const mobileInspectorPreload = vi.hoisted(() => ({ drawingSurface: vi.fn(), assets: vi.fn() }));
vi.mock("./inspector/inspector-aside-loader", () => ({ preloadStudioInspectorDrawingSurface: mobileInspectorPreload.drawingSurface }));
vi.mock("./workspace/tool-belt-lazy-ui", () => ({ preloadStudioAssetToolPopoverBody: mobileInspectorPreload.assets }));
vi.mock("./workspace/chrome-tool-buttons", () => ({
  StudioContextActionButton: ({ label, caption, disabled, onClick, title }: MockDockButtonProps) => (
    <button type="button" aria-label={label} disabled={disabled} onClick={onClick} title={title}>{caption ?? label}</button>
  ),
  StudioDockButton: ({
    "aria-controls": ariaControls,
    "aria-describedby": ariaDescribedBy,
    swatch,
    "aria-expanded": ariaExpanded,
    "aria-label": ariaLabel,
    "aria-pressed": ariaPressed,
    "data-studio-mobile-tool": mobileTool,
    label,
    disabled,
    hintDescription,
    hintPreview,
    hintPreviewVariant,
    hintUnavailableReason,
    onClick,
    onFocus,
    title,
  }: MockDockButtonProps) => (
    <button
      type="button"
      aria-controls={ariaControls}
      aria-describedby={ariaDescribedBy}
      aria-expanded={ariaExpanded}
      aria-label={ariaLabel ?? label}
      aria-pressed={ariaPressed}
      data-hint-description={hintDescription}
      data-hint-preview={hintPreview}
      data-hint-preview-variant={hintPreviewVariant}
      data-hint-unavailable-reason={hintUnavailableReason}
      data-studio-mobile-tool={mobileTool}
      disabled={disabled}
      onClick={onClick}
      onFocus={onFocus}
      title={hintDescription ? undefined : title}
    >
      {swatch}{label}
    </button>
  ),
  StudioDockNavButton: ({
    "aria-controls": ariaControls,
    "aria-expanded": ariaExpanded,
    "aria-haspopup": ariaHasPopup,
    "aria-label": ariaLabel,
    "aria-pressed": ariaPressed,
    "data-studio-mobile-comment-trigger": mobileCommentTrigger,
    className,
    label,
    disabled,
    onClick,
    onFocus,
    onPointerDown,
    onPointerEnter,
    title,
  }: MockDockButtonProps) => (
    <button
      type="button"
      aria-controls={ariaControls}
      aria-expanded={ariaExpanded}
      aria-haspopup={ariaHasPopup}
      aria-label={ariaLabel ?? label}
      aria-pressed={ariaPressed}
      className={className}
      data-studio-mobile-comment-trigger={mobileCommentTrigger}
      disabled={disabled}
      onClick={onClick}
      onFocus={onFocus}
      onPointerDown={onPointerDown}
      onPointerEnter={onPointerEnter}
      title={title}
    >
      {label}
    </button>
  ),
}));
vi.mock("./studio-page-lazy-ui", async () => ({
  StudioColorPopoverContent: (await import("./StudioColorPopover")).StudioColorPopover,
  StudioBrushLibraryPanel: () => null,
  StudioBrushStudio: () => {
    renderMobileBrushEditor();
    return <div data-testid="brush-studio-contents" />;
  },
  StudioShapePickerGrid: () => null,
  StudioUnifiedBrushPicker: () => (
    <section data-studio-unified-brush-picker="mobile">
      <div data-studio-brush-tray="true">
        <div role="listbox" aria-label="기본 프리셋 빠른 선택" />
        <span data-studio-open-brush-library="true" />
      </div>
    </section>
  ),
  loadStudioBrushStudio: vi.fn(async () => undefined),
}));
const preloadStudioFilterDialog = vi.hoisted(() => vi.fn());
vi.mock("./filter/filter-dialog-intent", () => ({
  useStudioFilterDialogIntent: () => preloadStudioFilterDialog,
}));
vi.mock("./workspace/StudioLineCorrectionControls", () => ({
  StudioLineCorrectionControls: () => null,
}));
vi.mock("./workspace/StudioSavedBrushShelf", () => ({
  StudioSavedBrushShelf: () => null,
}));
function createHandlers(): StudioMobileEditingDockHandlers {
  return {
    activateCanvasTool: vi.fn(),
    applyBuiltInBrushPreset: vi.fn(),
    applyBrushDefaultRestoreTransaction: vi.fn(),
    applyDynamicsPreset: vi.fn(),
    applySavedBrush: vi.fn(),
    dismissBrushManager: vi.fn(),
    dismissMobileHint: vi.fn(),
    duplicateSelected: vi.fn(),
    editSelectionText: vi.fn(),
    fitCanvasToWidth: vi.fn(),
    openBrushManager: vi.fn(),
    openInspectorRoute: vi.fn(),
    openStudioFilter: vi.fn(),
    queueBrushDelete: vi.fn(),
    redo: vi.fn(),
    removeSelected: vi.fn(),
    reorder: vi.fn(),
    restoreBrushDefaults: vi.fn(),
    toggleAdvancedFill: vi.fn(),
    toggleSelectionLock: vi.fn(),
    toggleStudioCommentPinPlacement: vi.fn(),
    undo: vi.fn(),
  };
}
function createProps(
  overrides: Partial<StudioMobileEditingDockProps> = {},
): StudioMobileEditingDockProps {
  return {
    touchPreferences: { twoFinger: "pan-zoom", threeFinger: "undo" },
    activeCatalogBrushId: "gpen",
    activeCatalogBrushName: "G펜",
    activeSavedBrushId: null,
    activeSurfaceReviewLocked: false,
    advancedFillActive: false,
    advancedFillUnsupportedReason: null,
    brush: "gpen",
    brushCatalogHandlers: {
      close: vi.fn(),
      selectBrushId: vi.fn(),
      toggle: vi.fn(),
      toggleFavorite: vi.fn(),
    },
    brushCatalogItems: [],
    brushCatalogOpen: false,
    brushDefaultRestore: {
      sourceName: "G펜",
      modifiedCount: 0,
      loading: false,
      available: true,
      undoAvailable: false,
    },
    brushDynamics: {} as NormalizedStudioBrushDynamicsSettings,
    brushManagerSheetRef: { current: null },
    brushOpacity: 1,
    collaborationDocumentLocked: false,
    commentPinArmed: false,
    color: "#111111",
    colorBlindPreview: "none",
    colorVisionSheetRef: { current: null },
    currentBrushSnapshot: {} as StudioBrushSnapshot,
    drawMode: "pen",
    drawShape: "rect",
    drawSheetRef: { current: null },
    eraseToIntersection: false,
    filterMutationLocked: false,
    filterPreparationBusy: false,
    filterTargetLabel: "현재 페이지 합성본",
    filterUnavailableReason: null,
    undoDisabled: true,
    redoDisabled: false,
    isMobile: false,
    livingInk: {
      supported: false,
      physicalModeEnabled: false,
      onPhysicalModeEnabledChange: vi.fn(),
      state: "ready",
      mode: "ink",
      onModeChange: vi.fn(),
      scope: "all",
      onScopeChange: vi.fn(),
      selectionAvailable: false,
      busy: false,
      fixAvailable: false,
      onFix: vi.fn(),
      onClear: vi.fn(),
      material: DEFAULT_STUDIO_LIVING_INK_MATERIAL_CONTROLS,
      materialLocked: false,
      onMaterialChange: vi.fn(),
    },
    marqueeIds: [],
    mobileBrushDockButtonRef: { current: null },
    mobileKeyboardInset: 0,
    mobileQuickActionsButton: <button type="button">빠른 작업</button>,
    mobileSheet: null,
    postCorrection: 0,
    preserveCorners: true,
    pressureCurve: 1,
    proDrawPrefs: {} as StudioProDrawPrefs,
    quickActionsOpen: false,
    savedBrushes: [],
    selected: null,
    selectionLocked: false,
    selectionTextEditLabel: null,
    setBrushDynamics: vi.fn(),
    setBrushOpacity: vi.fn(),
    setColor: vi.fn(),
    setColorBlindPreview: vi.fn(),
    setDrawMode: vi.fn(),
    setDrawShape: vi.fn(),
    setEraseToIntersection: vi.fn(),
    setMarqueeIds: vi.fn(),
    setMenu: vi.fn(),
    setMobileSheet: vi.fn(),
    setPostCorrection: vi.fn(),
    setPreserveCorners: vi.fn(),
    setPressureCurve: vi.fn(),
    setQuickStartOpen: vi.fn(),
    setSavedBrushes: vi.fn(),
    setSelectedId: vi.fn(),
    setShapeFill: vi.fn(),
    setStabilizer: vi.fn(),
    setStabilizerMode: vi.fn(),
    setStampTuning: vi.fn(),
    setStrokeWidth: vi.fn(),
    setTiltEnabled: vi.fn(),
    setTipAngle: vi.fn(),
    setTipRoundness: vi.fn(),
    setTool: vi.fn(),
    setUseVelocityPressure: vi.fn(),
    setVelocitySensitivity: vi.fn(),
    setZoom: vi.fn(),
    shapeFill: false,
    showMobileHint: false,
    stabilizer: 0,
    stabilizerMode: "standard",
    stableHandlers: createHandlers(),
    stampTuning: null,
    strokeWidth: 4,
    tiltEnabled: false,
    tipAngle: 0,
    tipRoundness: 1,
    tool: "draw",
    ui: {
      StudioBrushLibraryPanel,
      StudioBrushStudio,
      StudioMobileSheetHandle,
      StudioShapePickerGrid,
      StudioUnifiedBrushPicker,
      loadStudioBrushStudio,
    },
    useVelocityPressure: false,
    velocitySensitivity: 1,
    workspaceState: { mobileControlSide: "right" } as StudioWorkspaceState,
    zoom: 1,
    ...overrides,
  };
}
// The dock's labels come from the locale packs now, so the locale has to be explicit: jsdom
// reports `en-US`, and these assertions are written against the Korean source copy.
beforeEach(() => {
  useI18n.getState().setLang("ko");
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});
describe("StudioMobileEditingDock", () => {
  it("브러시 설정은 처음 열 때 불러오고 시트를 닫아도 편집 상태를 유지한다", () => {
    const props = createProps({ isMobile: true, drawMode: "pen" });
    const view = render(<StudioMobileEditingDock {...props} />);
    expect(screen.queryByTestId("brush-studio-contents")).toBeNull();
    expect(loadStudioBrushStudio).not.toHaveBeenCalled();
    view.rerender(<StudioMobileEditingDock {...props} mobileSheet="draw" />);
    const contents = screen.getByTestId("brush-studio-contents");
    expect(renderMobileBrushEditor).toHaveBeenCalledTimes(1);
    view.rerender(<StudioMobileEditingDock {...props} />);
    expect(screen.getByTestId("brush-studio-contents")).toBe(contents);
    view.rerender(<StudioMobileEditingDock {...props} mobileSheet="draw" />);
    expect(screen.getByTestId("brush-studio-contents")).toBe(contents);
  });

  it.each(["?assetKind=brush", "?marketAuthoring=resume", "?marketResource=brush"])(
    "모바일 마켓 브러시 이어서 편집 진입은 설정 시트를 열기 전에도 브러시 편집기를 준비한다 (%s)",
    (query) => {
      const previousUrl = window.location.href;
      const previousState = window.history.state;
      try {
        window.history.replaceState(previousState, "", "/studio/canvas" + query);
        const props = createProps({ isMobile: true, drawMode: "pen" });
        render(<StudioMobileEditingDock {...props} />);
        expect(screen.getByTestId("brush-studio-contents")).toBeTruthy();
        expect(renderMobileBrushEditor).toHaveBeenCalledTimes(1);
      } finally {
        window.history.replaceState(previousState, "", previousUrl);
      }
    },
  );

  it("does not mount mobile dock chrome on a desktop surface", () => {
    const view = render(<StudioMobileEditingDock {...createProps()} />);
    expect(view.container.innerHTML).toBe("");
    expect(screen.queryByRole("navigation", { name: "스튜디오 모바일 도구막대" })).toBeNull();
  });
  it("dismisses the quick-start surface whenever a mobile editing sheet is active", () => {
    const setQuickStartOpen = vi.fn();
    render(
      <StudioMobileEditingDock
        {...createProps({
          isMobile: true,
          mobileSheet: "draw",
          setQuickStartOpen,
        })}
      />,
    );
    expect(setQuickStartOpen).toHaveBeenCalledOnce();
    expect(setQuickStartOpen).toHaveBeenCalledWith(false);
  });
  it("preserves a single essential row, safe-area placement, and history disabled semantics", () => {
    const props = createProps({ isMobile: true, mobileKeyboardInset: 18 });
    const view = render(<StudioMobileEditingDock {...props} />);
    let dock = screen.getByRole("navigation", { name: "스튜디오 모바일 도구막대" });
    expect(dock.getAttribute("data-studio-mobile-editing-dock")).toBe("true");
    expect(dock.className).toContain("env(safe-area-inset-bottom)");
    expect(dock.style.bottom).toBe("18px");
    expect(dock.getAttribute("data-studio-mobile-dock-expanded")).toBe("false");
    const drawingToolbar = within(dock).getByRole("toolbar", { name: "드로잉 도구" });
    expect(drawingToolbar).toBeTruthy();
    const workspaceToggle = within(dock).getByRole<HTMLButtonElement>("button", {
      name: "작업 메뉴",
    });
    expect(workspaceToggle.closest('[data-studio-mobile-dock-scroll="primary"]')).toBeNull();
    expect(drawingToolbar.className).toContain("grid-cols-6");
    expect(drawingToolbar.lastElementChild).toBe(workspaceToggle);
    expect(within(drawingToolbar).getAllByRole("button")).toHaveLength(6);
    expect(workspaceToggle.getAttribute("aria-controls")).toBe("studio-mobile-workspace-tools");
    expect(workspaceToggle.getAttribute("aria-expanded")).toBe("false");
    expect(workspaceToggle.textContent).toBe("작업 메뉴");
    expect(workspaceToggle.getAttribute("aria-label")).toContain(
      workspaceToggle.textContent,
    );
    expect(workspaceToggle.className).toContain("min-h-[44px]");
    expect(workspaceToggle.className).toContain("min-w-[44px]");
    expect(workspaceToggle.className).not.toContain("absolute");
    expect(dock.querySelector("#studio-mobile-workspace-tools")?.hasAttribute("hidden")).toBe(true);
    fireEvent.click(workspaceToggle);
    expect(dock.getAttribute("data-studio-mobile-dock-expanded")).toBe("true");
    const workspaceToolbar = within(dock).getByRole("toolbar", { name: "작업 공간" });
    expect(workspaceToolbar).toBeTruthy();
    expect(
      within(workspaceToolbar).getByRole("button", {
        name: "작업 패널",
      }).textContent,
    ).toBe("작업 패널");
    const workspacePanelButton = within(workspaceToolbar).getByRole("button", {
      name: "작업 패널",
    });
    expect(workspacePanelButton.getAttribute("aria-label")).toContain(
      workspacePanelButton.textContent,
    );
    const expandedWorkspaceToggle = within(dock).getByRole("button", {
      name: "접기 · 작업 메뉴",
    });
    expect(expandedWorkspaceToggle.getAttribute("aria-expanded")).toBe("true");
    expect(expandedWorkspaceToggle.getAttribute("aria-label")).toContain(
      expandedWorkspaceToggle.textContent,
    );
    expect(expandedWorkspaceToggle.getAttribute("title")).toBe(
      expandedWorkspaceToggle.getAttribute("aria-label"),
    );
    fireEvent.click(within(dock).getByRole("button", { name: "선택" }));
    expect(dock.getAttribute("data-studio-mobile-dock-expanded")).toBe("false");
    expect(within(dock).getByRole<HTMLButtonElement>("button", { name: "되돌리기 · 실행취소" }).disabled).toBe(true);
    expect(within(dock).getByRole<HTMLButtonElement>("button", { name: "다시 · 다시실행" }).disabled).toBe(false);
    expect(within(dock).getByRole("button", { name: "되돌리기 · 실행취소" }).getAttribute("data-hint-description")).toContain("한 단계 되돌려요");
    expect(within(dock).getByRole("button", { name: "다시 · 다시실행" }).getAttribute("data-hint-description")).toContain("다시 적용");
    expect(dock.querySelector("button button")).toBeNull();
    view.rerender(<StudioMobileEditingDock {...createProps({ isMobile: true, undoDisabled: false, redoDisabled: true })} />);
    dock = screen.getByRole("navigation", { name: "스튜디오 모바일 도구막대" });
    expect(within(dock).getByRole<HTMLButtonElement>("button", { name: "되돌리기 · 실행취소" }).disabled).toBe(false);
    expect(within(dock).getByRole<HTMLButtonElement>("button", { name: "다시 · 다시실행" }).disabled).toBe(true);
    expect(within(dock).getByRole("button", { name: "되돌리기 · 실행취소" }).getAttribute("data-hint-description")).toContain("한 단계 되돌려요");
    expect(within(dock).getByRole("button", { name: "다시 · 다시실행" }).getAttribute("data-hint-description")).toContain("다시 적용");
    view.rerender(
      <StudioMobileEditingDock
        {...createProps({ isMobile: true, collaborationDocumentLocked: true, undoDisabled: true, redoDisabled: true })}
      />,
    );
    dock = screen.getByRole("navigation", { name: "스튜디오 모바일 도구막대" });
    expect(within(dock).getByRole<HTMLButtonElement>("button", { name: "되돌리기 · 실행취소" }).disabled).toBe(true);
    expect(within(dock).getByRole<HTMLButtonElement>("button", { name: "다시 · 다시실행" }).disabled).toBe(true);
    expect(within(dock).getByRole("button", { name: "되돌리기 · 실행취소" }).getAttribute("data-hint-unavailable-reason")).toContain("문서 잠금");
    expect(within(dock).getByRole("button", { name: "다시 · 다시실행" }).getAttribute("data-hint-unavailable-reason")).toContain("문서 잠금");
  });
  it("opens tool properties first from the Panel launcher while drawing without a selection", () => {
    const stableHandlers = createHandlers();
    const view = render(
      <StudioMobileEditingDock
        {...createProps({
          isMobile: true,
          selected: null,
          tool: "draw",
          stableHandlers,
        })}
      />,
    );
    fireEvent.click(
      screen.getByRole("button", { name: "작업 메뉴" }),
    );
    const workspace = screen.getByRole("toolbar", { name: "작업 공간" });
    const panelLauncher = within(workspace).getByRole("button", {
      name: "작업 패널",
    });
    expect(panelLauncher.textContent).toBe("작업 패널");
    expect(
      panelLauncher.getAttribute("aria-haspopup"),
      panelLauncher.outerHTML,
    ).toBe("dialog");
    expect(panelLauncher.getAttribute("aria-expanded")).toBe("false");
    expect(panelLauncher.getAttribute("aria-pressed")).toBeNull();
    fireEvent.click(panelLauncher);
    expect(stableHandlers.openInspectorRoute).toHaveBeenLastCalledWith(
      { primary: "properties" },
      "props",
    );
    vi.mocked(stableHandlers.openInspectorRoute).mockClear();
    fireEvent.click(screen.getByRole("button", { name: "작업 메뉴" }));
    view.rerender(
      <StudioMobileEditingDock
        {...createProps({
          isMobile: true,
          selected: null,
          tool: "select",
          stableHandlers,
        })}
      />,
    );
    fireEvent.click(
      within(screen.getByRole("toolbar", { name: "작업 공간" })).getByRole(
        "button",
        { name: "작업 패널" },
      ),
    );
    expect(stableHandlers.openInspectorRoute).toHaveBeenLastCalledWith(
      { primary: "layers" },
      "props",
    );
  });
  it("distinguishes page management from the quick-start new-work action", () => {
    const setMobileSheet = vi.fn();
    const setQuickStartOpen = vi.fn();
    const view = render(
      <StudioMobileEditingDock
        {...createProps({
          isMobile: true,
          setMobileSheet,
          setQuickStartOpen,
        })}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "작업 메뉴" }));
    let workspace = screen.getByRole("toolbar", { name: "작업 공간" });
    const pages = within(workspace).getByRole("button", { name: "페이지 목록 열기" });
    expect(pages.textContent).toBe("페이지");
    expect(pages.getAttribute("aria-controls")).toBe(STUDIO_MOBILE_PAGES_SHEET_ID);
    expect(pages.getAttribute("aria-haspopup")).toBe("dialog");
    expect(pages.getAttribute("aria-expanded")).toBe("false");
    expect(pages.getAttribute("aria-pressed")).toBeNull();
    fireEvent.click(pages);
    expect(setMobileSheet).toHaveBeenCalledWith(expect.any(Function));
    fireEvent.click(screen.getByRole("button", { name: "작업 메뉴" }));
    const newWork = within(workspace).getByRole("button", {
      name: "빠른 시작 · 새 작업 열기",
    });
    expect(newWork.textContent).toBe("새 작업");
    expect(newWork.getAttribute("aria-haspopup")).toBe("dialog");
    expect(within(workspace).queryByRole("button", { name: "추가" })).toBeNull();
    fireEvent.click(newWork);
    expect(setMobileSheet).toHaveBeenLastCalledWith(null);
    expect(setQuickStartOpen).toHaveBeenCalledWith(true);
    view.rerender(
      <StudioMobileEditingDock
        {...createProps({
          isMobile: true,
          mobileSheet: "pages",
          setMobileSheet,
          setQuickStartOpen,
        })}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "작업 메뉴" }));
    workspace = screen.getByRole("toolbar", { name: "작업 공간" });
    const closePages = within(workspace).getByRole("button", { name: "페이지 목록 닫기" });
    expect(closePages.getAttribute("aria-expanded")).toBe("true");
  });
  it("warms the inspector and drawing palettes from both mobile panel intent paths", () => {
    mobileInspectorPreload.drawingSurface.mockClear();
    render(<StudioMobileEditingDock {...createProps({ isMobile: true })} />);
    const workspaceToggle = screen.getByRole("button", {
      name: "작업 메뉴",
    });
    fireEvent.pointerEnter(workspaceToggle);
    fireEvent.pointerDown(workspaceToggle);
    fireEvent.focus(workspaceToggle);

    expect(mobileInspectorPreload.drawingSurface).toHaveBeenCalledTimes(3);

    fireEvent.click(workspaceToggle);
    const workButton = within(
      screen.getByRole("toolbar", { name: "작업 공간" }),
    ).getByRole("button", { name: "작업 패널" });
    fireEvent.pointerEnter(workButton);
    fireEvent.pointerDown(workButton);
    fireEvent.focus(workButton);

    expect(mobileInspectorPreload.drawingSurface).toHaveBeenCalledTimes(6);
  });

  it("keeps drawing, color, history and the work menu reachable without horizontal scrolling", () => {
    const props = createProps({ isMobile: true });
    render(<StudioMobileEditingDock {...props} />);
    const row = screen.getByRole("toolbar", { name: "드로잉 도구" });
    expect(within(row).getAllByRole("button").map((button) => button.getAttribute("aria-label"))).toEqual([
      "펜", "지우개", "브러시 색상", "되돌리기 · 실행취소", "다시 · 다시실행", "작업 메뉴",
    ]);
    expect(row.className).toContain("grid-cols-6");
    expect(row.closest('[data-studio-mobile-dock-scroll]')).toBeNull();
    for (const name of ["도형", "주 색"]) expect(screen.queryByRole("button", { name })).toBeNull();
    expect(within(row).getByRole("button", { name: "브러시 색상" }).textContent).toBe("색상");
    fireEvent.click(within(row).getByRole("button", { name: "작업 메뉴" }));
    const tools = screen.getByRole("toolbar", { name: "작업 메뉴 · 드로잉 도구" });
    for (const name of ["선택", "픽셀", "채우기", "도형", "브러시 설정 (굵기·색·프리셋)", "레이어 열기", "소재 찾기", "전체 도구 열기"]) expect(within(tools).getByRole("button", { name })).toBeTruthy();
    expect(tools.className).toContain("grid-cols-4");
    for (const name of ["되돌리기 · 실행취소", "다시 · 다시실행"]) { const control = within(row).getByRole("button", { name }); expect(control.getAttribute("aria-label")).toContain(control.textContent); }
    fireEvent.click(within(tools).getByRole("button", { name: "소재 찾기" }));
    expect(props.setMenu).toHaveBeenCalledWith("asset");
    expect(props.setMobileSheet).toHaveBeenCalledWith(null);
    expect(mobileInspectorPreload.assets).toHaveBeenCalledOnce();
    expect(screen.queryByRole("region", { name: "작업 메뉴" })).toBeNull();
  });

  it("returns keyboard focus and dismisses expanded controls without hiding essential tools", () => {
    render(<StudioMobileEditingDock {...createProps({ isMobile: true })} />);
    const work = screen.getByRole("button", { name: "작업 메뉴" });
    fireEvent.click(work);
    const closeWork = screen.getByRole("button", { name: "작업 메뉴 · 접기" });
    expect(document.activeElement).toBe(closeWork);
    fireEvent.keyDown(closeWork, { key: "Escape" });
    expect(document.activeElement).toBe(work);
    expect(work.getAttribute("aria-expanded")).toBe("false");

    const color = screen.getByRole("button", { name: "브러시 색상" });
    fireEvent.click(color);
    const closeColor = screen.getByRole("button", { name: "브러시 색상 · 접기" });
    expect(document.activeElement).toBe(closeColor);
    expect(screen.queryByRole("region", { name: "작업 메뉴" })).toBeNull();
    fireEvent.keyDown(closeColor, { key: "Escape" });
    expect(document.activeElement).toBe(color);
    expect(color.getAttribute("aria-expanded")).toBe("false");

    fireEvent.click(work);
    fireEvent.pointerDown(document.body);
    expect(work.getAttribute("aria-expanded")).toBe("false");
    expect(screen.getByRole("button", { name: "되돌리기 · 실행취소" })).toBeTruthy();
    fireEvent.click(color);
    fireEvent.click(screen.getByRole("button", { name: "지우개" }));
    expect(color.getAttribute("aria-expanded")).toBe("false");
  });

  it("returns to a compact dock after switching through a desktop viewport", () => {
    const view = render(<StudioMobileEditingDock {...createProps({ isMobile: true })} />);
    for (const name of ["작업 메뉴", "브러시 색상"]) {
      fireEvent.click(screen.getByRole("button", { name }));
      expect(screen.getByRole("button", { name: name === "작업 메뉴" ? "접기 · 작업 메뉴" : name }).getAttribute("aria-expanded")).toBe("true");
      view.rerender(<StudioMobileEditingDock {...createProps({ isMobile: false })} />);
      expect(screen.queryByRole("navigation", { name: "스튜디오 모바일 도구막대" })).toBeNull();
      view.rerender(<StudioMobileEditingDock {...createProps({ isMobile: true })} />);
      expect(screen.getByRole("button", { name }).getAttribute("aria-expanded")).toBe("false");
    }
  });

  it("returns the all-tools dialog to the visible work-menu trigger", () => {
    render(<StudioMobileEditingDock {...createProps({ isMobile: true })} />);
    const trigger = screen.getByRole("button", { name: "작업 메뉴" });
    let requestedTrigger: HTMLElement | undefined;
    const onRequest = (event: Event) => {
      requestedTrigger = (event as CustomEvent<{ trigger: HTMLElement }>).detail.trigger;
    };
    document.addEventListener("studio:open-all-tools", onRequest);
    try {
      fireEvent.click(trigger);
      fireEvent.click(screen.getByRole("button", { name: "전체 도구 열기" }));
      expect(requestedTrigger).toBe(trigger);
      expect(trigger.getAttribute("aria-expanded")).toBe("false");
      expect(screen.queryByRole("region", { name: "작업 메뉴" })).toBeNull();
    } finally {
      document.removeEventListener("studio:open-all-tools", onRequest);
    }
  });

  it("keeps primary, secondary, swap and canvas sampling connected inside the color controls", async () => {
    const onPrimaryChange = vi.fn();
    const onSecondaryChange = vi.fn();
    const onRequestSample = vi.fn();
    render(
      <StudioColorWorkspaceProvider value={{
        ownerKey: "mobile-doc", selectionKey: "", primary: "#112233", secondary: "#abcdef",
        elements: [], pinned: false, isMobile: true, onPrimaryChange, onSecondaryChange,
        onPinnedChange: vi.fn(), onRevealDock: vi.fn(), onBeforePopupOpen: vi.fn(), onRequestSample,
      }}>
        <StudioMobileEditingDock {...createProps({ isMobile: true, color: "#112233", setColor: onPrimaryChange })} />
      </StudioColorWorkspaceProvider>,
    );
    expect(screen.queryByRole("button", { name: "주 색" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "브러시 색상" }));
    const controls = screen.getByRole("region", { name: "브러시 색상" });
    for (const name of ["주 색", "보조 색", "주 색과 보조 색 교체", "캔버스 스포이드"]) {
      expect(within(controls).getByRole("button", { name })).toBeTruthy();
    }
    fireEvent.click(within(controls).getByRole("button", { name: "주 색과 보조 색 교체" }));
    expect(onPrimaryChange).toHaveBeenCalledWith("#abcdef");
    expect(onSecondaryChange).toHaveBeenCalledWith("#112233");
    fireEvent.click(within(controls).getByRole("button", { name: "캔버스 스포이드" }));
    expect(onRequestSample).toHaveBeenCalledWith(expect.any(Function));
    // 색 창이 남아 있으면 첫 누름은 창을 닫는 데 쓰이고 색은 두 번째 누름에야 뽑힌다.
    const color = screen.getByRole("button", { name: "브러시 색상" });
    expect(color.getAttribute("aria-expanded")).toBe("false");
    await waitFor(() => expect(document.activeElement).toBe(color));
  });

  it("색 창 위에 뜬 주 색 창에서 스포이드를 켜도 초점이 '브러시 색상' 단추로 돌아온다", async () => {
    vi.stubGlobal("innerWidth", 390);
    vi.stubGlobal("innerHeight", 844);
    // jsdom은 잠긴(inert) 화면에도 초점을 준다. 브라우저처럼 막아야 초점이 문서로 떨어지는 순서가 드러난다.
    const focus = HTMLElement.prototype.focus;
    const focusSpy = vi.spyOn(HTMLElement.prototype, "focus").mockImplementation(function (this: HTMLElement, options) {
      if (!this.closest("[inert]")) focus.call(this, options);
    });
    try {
      const onRequestSample = vi.fn();
      render(
        <StudioColorWorkspaceProvider value={{
          ownerKey: "mobile-doc", selectionKey: "", primary: "#112233", secondary: "#abcdef",
          elements: [], pinned: false, isMobile: true, onPrimaryChange: vi.fn(), onSecondaryChange: vi.fn(),
          onPinnedChange: vi.fn(), onRevealDock: vi.fn(), onBeforePopupOpen: vi.fn(), onRequestSample,
        }}>
          <StudioMobileEditingDock {...createProps({ isMobile: true, color: "#112233" })} />
        </StudioColorWorkspaceProvider>,
      );
      const color = screen.getByRole("button", { name: "브러시 색상" });
      fireEvent.click(color);
      fireEvent.click(screen.getByRole("button", { name: "주 색" }));
      const pick = await screen.findByRole("button", { name: "캔버스에서 정밀 색 가져오기" });
      pick.focus();
      fireEvent.click(pick);
      expect(onRequestSample).toHaveBeenCalledWith(expect.any(Function));
      // 주 색 창은 닫히면서 자기를 연 단추로 초점을 돌리는데, 그 단추는 함께 닫힌 색 창 안에 있다.
      await waitFor(() => expect(document.activeElement).toBe(color));
      expect(color.getAttribute("aria-expanded")).toBe("false");
    } finally {
      focusSpy.mockRestore();
      vi.unstubAllGlobals();
    }
  });

  it("updates the first-use gesture guide when the actual touch settings change", () => {
    // 문구는 제스처 정책(studioTouchGestureHint)이 정한다. 도크는 그 결과를 그대로 보여 주는지만 본다.
    const guideText = (hint: string) => new RegExp(hint.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
    const panZoom = { twoFinger: "pan-zoom", threeFinger: "undo" } as const;
    const tapUndo = { twoFinger: "undo-redo", threeFinger: "toggle-ui" } as const;
    const view = render(<StudioMobileEditingDock {...createProps({ isMobile: true, showMobileHint: true })} />);
    expect(screen.getByText(guideText(studioTouchGestureHint(panZoom)))).toBeTruthy();
    view.rerender(<StudioMobileEditingDock {...createProps({
      isMobile: true, showMobileHint: true, touchPreferences: tapUndo,
    })} />);
    expect(studioTouchGestureHint(tapUndo)).not.toBe(studioTouchGestureHint(panZoom));
    expect(screen.getByText(guideText(studioTouchGestureHint(tapUndo)))).toBeTruthy();
    expect(screen.queryByText(guideText(studioTouchGestureHint(panZoom)))).toBeNull();
  });

  it("keeps the comment first and pins the quick menu beside it for a left-hand layout", () => {
    const stableHandlers = createHandlers();
    const setMobileSheet = vi.fn();
    const view = render(
      <StudioMobileEditingDock
        {...createProps({
          isMobile: true,
          collaborationDocumentLocked: true,
          setMobileSheet,
          stableHandlers,
          workspaceState: { mobileControlSide: "left" } as StudioWorkspaceState,
        })}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "작업 메뉴" }));
    const workspace = screen.getByRole("toolbar", { name: "작업 공간" });
    const comment = within(workspace).getByRole<HTMLButtonElement>("button", {
      name: "캔버스 위치 댓글",
    });
    const scrollLane = workspace.querySelector('[data-studio-mobile-workspace-items="true"]');
    const panelLauncher = within(scrollLane as HTMLElement).getByRole("button", {
      name: "작업 패널",
    });
    const quickSlot = workspace.querySelector('[data-studio-mobile-quick-actions-slot="left"]');
    expect(workspace.getAttribute("data-studio-mobile-control-side")).toBe("left");
    expect(workspace.className).toContain("grid-cols-4");
    expect(scrollLane?.className).not.toContain("overflow-x-auto");
    expect(workspace.firstElementChild).toBe(comment);
    expect(workspace.children.item(1)).toBe(quickSlot);
    expect(scrollLane?.firstElementChild).toBe(panelLauncher);
    expect(within(quickSlot as HTMLElement).getByRole("button", { name: "빠른 작업" })).not.toBeNull();
    expect(quickSlot?.className).toContain("size-11");
    expect(comment.className).toContain("min-h-11");
    expect(comment.className).toContain("min-w-11");
    expect(comment.getAttribute("data-studio-mobile-comment-trigger")).toBe("true");
    expect(comment.getAttribute("aria-pressed")).toBe("false");
    expect(comment.title).toBe("캔버스 위치 댓글");
    expect(comment.disabled).toBe(false);

    fireEvent.click(comment);
    expect(setMobileSheet).toHaveBeenCalledWith(null);
    expect(stableHandlers.toggleStudioCommentPinPlacement).toHaveBeenCalledOnce();
    expect(screen.queryByRole("toolbar", { name: "작업 공간" })).toBeNull();

    view.rerender(
      <StudioMobileEditingDock
        {...createProps({
          isMobile: true,
          commentPinArmed: true,
          setMobileSheet,
          stableHandlers,
        })}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "작업 메뉴" }));
    const cancel = within(
      screen.getByRole("toolbar", { name: "작업 공간" }),
    ).getByRole<HTMLButtonElement>("button", { name: "댓글 위치 선택 취소" });
    expect(cancel.textContent).toBe("취소");
    expect(cancel.getAttribute("aria-pressed")).toBe("true");
    expect(cancel.title).toBe("댓글 위치 선택 취소");

    fireEvent.click(cancel);
    expect(stableHandlers.toggleStudioCommentPinPlacement).toHaveBeenCalledTimes(2);
  });

  it("pins the quick menu to the opposite edge for a right-hand layout without moving the first comment action", () => {
    render(
      <StudioMobileEditingDock
        {...createProps({
          isMobile: true,
          workspaceState: { mobileControlSide: "right" } as StudioWorkspaceState,
        })}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "작업 메뉴" }));
    const workspace = screen.getByRole("toolbar", { name: "작업 공간" });
    const comment = within(workspace).getByRole("button", { name: "캔버스 위치 댓글" });
    const quickSlot = workspace.querySelector('[data-studio-mobile-quick-actions-slot="right"]');
    const scrollLane = workspace.querySelector('[data-studio-mobile-workspace-items="true"]');
    const panelLauncher = within(scrollLane as HTMLElement).getByRole("button", {
      name: "작업 패널",
    });

    expect(workspace.getAttribute("data-studio-mobile-control-side")).toBe("right");
    expect(workspace.firstElementChild).toBe(comment);
    expect(workspace.lastElementChild).toBe(quickSlot);
    expect(scrollLane?.firstElementChild).toBe(panelLauncher);
    expect(
      scrollLane?.parentElement?.nextElementSibling,
    ).toBe(quickSlot);
    expect(within(quickSlot as HTMLElement).getByRole("button", { name: "빠른 작업" })).not.toBeNull();
    expect(quickSlot?.className).toContain("size-11");
  });

  it("모바일 지우개에서 캔버스가 사용하는 실제 지우기 방식 한 개만 보여 준다", () => {
    const setEraseToIntersection = vi.fn();
    const setDrawMode = vi.fn();
    const setTool = vi.fn();
    const stableHandlers = createHandlers();
    const eraserProps = createProps({
      isMobile: true, tool: "draw", drawMode: "eraser", mobileSheet: "draw",
      eraseToIntersection: false, setEraseToIntersection, setDrawMode, setTool, stableHandlers,
    });
    const view = render(<StudioMobileEditingDock {...eraserProps} />);

    expect(document.querySelector('[data-studio-mobile-erase-to-intersection="true"]')).toBeTruthy();
    const toggle = screen.getByRole("button", { name: "교점까지 지우기" });
    expect(toggle.getAttribute("aria-pressed")).toBe("false");
    expect(toggle.getAttribute("data-studio-erase-to-intersection")).toBe("true");
    expect(toggle.querySelector('[data-visual-glyph="vector-eraser-touched"]')).toBeTruthy();
    expect(screen.queryByRole("button", { name: /획 전체 지우기/u })).toBeNull();
    expect(screen.queryByRole("group", { name: "벡터 교차점 지우개 방식" })).toBeNull();
    toggle.click();
    expect(toggle.getAttribute("aria-pressed")).toBe("false");
    expect(setTool).not.toHaveBeenCalled();
    expect(setDrawMode).not.toHaveBeenCalled();
    expect(stableHandlers.activateCanvasTool).not.toHaveBeenCalled();
    expect(setEraseToIntersection).toHaveBeenCalledOnce();
    const updater = setEraseToIntersection.mock.calls[0]?.[0];
    expect(typeof updater).toBe("function");
    expect(updater(false)).toBe(true);
    expect(updater(true)).toBe(false);

    view.rerender(<StudioMobileEditingDock {...eraserProps} eraseToIntersection />);
    const active = screen.getByRole("button", { name: "교점까지 지우기", pressed: true });
    expect(active.querySelector('[data-visual-glyph="vector-eraser-intersection"]')).toBeTruthy();
    expect(screen.getByText(/교점까지 지우기를 끄면 선택한 팁/u)).toBeTruthy();
    view.rerender(<StudioMobileEditingDock {...eraserProps} setEraseToIntersection={undefined} />);
    expect(screen.queryByRole("button", { name: "교점까지 지우기" })).toBeNull();
    view.rerender(<StudioMobileEditingDock {...eraserProps} eraseToIntersection={undefined} />);
    expect(screen.queryByRole("button", { name: "교점까지 지우기" })).toBeNull();

    // 펜으로 돌아가면 지우기 범위가 남지 않는다.
    view.rerender(
      <StudioMobileEditingDock
        {...createProps({
          isMobile: true,
          tool: "draw",
          drawMode: "pen",
          mobileSheet: "draw",
          eraseToIntersection: false,
          setEraseToIntersection,
        })}
      />,
    );
    expect(document.querySelector('[data-studio-mobile-erase-to-intersection="true"]')).toBeNull();
  });

  it("preserves the draw and brush-manager dialog contracts through stable handlers", () => {
    const stableHandlers = createHandlers();
    const view = render(
      <StudioMobileEditingDock
        {...createProps({ isMobile: true, mobileSheet: "draw", stableHandlers })}
      />,
    );

    const drawSheet = screen.getByRole("dialog", { name: "브러시 설정" });
    expect(drawSheet.getAttribute("data-studio-sheet-id")).toBe("draw");
    expect(drawSheet.getAttribute("aria-modal")).toBe("false");
    // The brush sheet floats over the canvas the artist is judging, so it must open at the
    // smallest snap. Opening at `medium` left 126 canvas rows (19.7%) on a 360×640 viewport.
    expect(drawSheet.getAttribute("data-studio-sheet-snap")).toBe("compact");
    expect(STUDIO_MOBILE_DRAW_SHEET_DEFAULT_SNAP).toBe("compact");

    view.rerender(
      <StudioMobileEditingDock
        {...createProps({
          isMobile: true,
          mobileKeyboardInset: 22,
          mobileSheet: "brushes",
          stableHandlers,
        })}
      />,
    );

    const brushManager = screen.getByRole("dialog", { name: "내 브러시 관리" });
    expect(brushManager.getAttribute("data-studio-sheet-id")).toBe("brushes");
    expect(brushManager.getAttribute("aria-modal")).toBe("true");
    expect(brushManager.getAttribute("data-studio-sheet-snap")).toBe("medium");
    expect(brushManager.style.bottom).toBe("22px");
    const quickBridgeBtn = within(brushManager).getByRole("button", { name: "기본 브러시 · 필압 · 굵기 설정 열기" });
    fireEvent.click(quickBridgeBtn);
    expect(stableHandlers.dismissBrushManager).toHaveBeenCalledTimes(1);
    within(brushManager).getByRole("button", { name: "브러시 관리 닫기" }).click();
    expect(stableHandlers.dismissBrushManager).toHaveBeenCalledTimes(2);
  });

  it("exposes the shared Living Ink Water, Fix, and Clear controls in the mobile brush sheet", () => {
    const onModeChange = vi.fn();
    const onFix = vi.fn();
    const onClear = vi.fn();

    render(
      <StudioMobileEditingDock
        {...createProps({
          isMobile: true,
          mobileSheet: "draw",
          livingInk: {
            ...createProps().livingInk,
            supported: true,
            physicalModeEnabled: true,
            fixAvailable: true,
            onModeChange,
            onFix,
            onClear,
          },
        })}
      />,
    );

    const sheet = screen.getByRole("dialog", { name: "브러시 설정" });
    expect(sheet.className).toContain("overflow-hidden");
    expect(sheet.querySelector("[data-studio-mobile-draw-scroll]")?.className).toContain("overflow-y-auto");
    expect(sheet.querySelector("[data-studio-mobile-draw-header]")?.className).toContain("shrink-0");
    const livingInk = within(sheet).getByRole("region", {
      name: "수채 번짐 빠른 도구",
    });
    expect(livingInk.getAttribute("data-studio-mobile-living-ink")).toBe("true");
    expect(document.querySelectorAll('[data-studio-living-ink-controls="true"]')).toHaveLength(1);

    within(livingInk).getByRole("button", { name: "수채 번짐 물" }).click();
    within(livingInk).getByRole("button", { name: "수채 번짐 정착" }).click();
    within(livingInk).getByRole("button", { name: "수채 번짐 지우기" }).click();

    expect(onModeChange).toHaveBeenCalledWith("water");
    expect(onFix).toHaveBeenCalledOnce();
    expect(onClear).toHaveBeenCalledOnce();
  });

  it("uses one touch-safe selected-brush restore action for modified, loading, unavailable, and undo states", () => {
    const stableHandlers = createHandlers();
    const setBrushOpacity = vi.fn();
    const setStrokeWidth = vi.fn();
    const view = render(
      <StudioMobileEditingDock
        {...createProps({
          isMobile: true,
          mobileSheet: "draw",
          brushDefaultRestore: {
            sourceName: "내 G펜",
            modifiedCount: 6,
            loading: false,
            available: true,
            undoAvailable: false,
          },
          setBrushOpacity,
          setStrokeWidth,
          stableHandlers,
        })}
      />,
    );

    const drawSheet = screen.getByRole("dialog", { name: "브러시 설정" });
    const restoreSurface = drawSheet.querySelector(
      '[data-studio-mobile-brush-default-restore="true"]',
    );
    const modifiedRestore = within(drawSheet).getByRole<HTMLButtonElement>(
      "button",
      { name: "내 G펜 기본값으로 복원, 변경된 설정 6개" },
    );
    expect(restoreSurface?.getAttribute("data-studio-brush-preset-modified")).toBe(
      "true",
    );
    expect(
      restoreSurface?.getAttribute("data-studio-brush-preset-modified-count"),
    ).toBe("6");
    expect(modifiedRestore.className).toContain("min-h-11");
    expect(modifiedRestore.textContent).toContain("기본값 복원");
    expect(
      within(drawSheet).getByRole<HTMLInputElement>("slider", {
        name: "브러시 불투명도 슬라이더",
      }).step,
    ).toBe("1");
    expect(
      within(drawSheet).getByRole<HTMLInputElement>("spinbutton", {
        name: "브러시 불투명도 숫자",
      }).step,
    ).toBe("1");
    expect(within(drawSheet).queryByRole("button", {
      name: "브러시 굵기 기본값으로 초기화",
    })).toBeNull();
    expect(within(drawSheet).queryByRole("button", {
      name: "브러시 투명도 100퍼센트로 초기화",
    })).toBeNull();

    fireEvent.click(modifiedRestore);
    expect(stableHandlers.restoreBrushDefaults).toHaveBeenCalledOnce();
    expect(setStrokeWidth).not.toHaveBeenCalled();
    expect(setBrushOpacity).not.toHaveBeenCalled();

    view.rerender(
      <StudioMobileEditingDock
        {...createProps({
          isMobile: true,
          mobileSheet: "draw",
          brushDefaultRestore: {
            sourceName: "내 G펜",
            modifiedCount: 0,
            loading: true,
            available: false,
            undoAvailable: false,
          },
          stableHandlers,
        })}
      />,
    );
    const loadingRestore = screen.getByRole<HTMLButtonElement>("button", {
      name: "내 G펜 기본값을 불러오는 중",
    });
    expect(loadingRestore.disabled).toBe(true);
    expect(loadingRestore.getAttribute("aria-busy")).toBe("true");
    expect(loadingRestore.textContent).toContain("확인 중");

    view.rerender(
      <StudioMobileEditingDock
        {...createProps({
          isMobile: true,
          mobileSheet: "draw",
          brushDefaultRestore: {
            sourceName: "내 G펜",
            modifiedCount: 0,
            loading: false,
            available: false,
            undoAvailable: false,
          },
          stableHandlers,
        })}
      />,
    );
    const unavailableRestore = screen.getByRole<HTMLButtonElement>("button", {
      name: "내 G펜 기본값 없음, 브러시를 다시 선택하세요",
    });
    expect(unavailableRestore.disabled).toBe(true);
    expect(unavailableRestore.textContent).toContain("기준 없음");

    view.rerender(
      <StudioMobileEditingDock
        {...createProps({
          isMobile: true,
          mobileSheet: "draw",
          brushDefaultRestore: {
            sourceName: "내 G펜",
            modifiedCount: 0,
            loading: false,
            available: true,
            undoAvailable: true,
          },
          stableHandlers,
        })}
      />,
    );
    const undoRestore = screen.getByRole<HTMLButtonElement>("button", {
      name: "내 G펜 기본값 복원 되돌리기",
    });
    expect(undoRestore.disabled).toBe(false);
    expect(undoRestore.textContent).toContain("복원 되돌리기");
    fireEvent.click(undoRestore);
    expect(stableHandlers.restoreBrushDefaults).toHaveBeenCalledTimes(2);

    view.rerender(
      <StudioMobileEditingDock
        {...createProps({
          isMobile: true,
          mobileSheet: "draw",
          brushDefaultRestore: {
            sourceName: "내 G펜",
            modifiedCount: 0,
            loading: false,
            available: true,
            undoAvailable: false,
          },
          stableHandlers,
        })}
      />,
    );
    const cleanRestore = screen.getByRole<HTMLButtonElement>("button", {
      name: "내 G펜 기본값, 변경된 설정 없음",
    });
    expect(cleanRestore.disabled).toBe(true);
    expect(cleanRestore.textContent).toContain("기본값");

    for (const drawMode of ["shape", "pixel", "eraser"] as const) {
      view.rerender(
        <StudioMobileEditingDock
          {...createProps({
            isMobile: true,
            mobileSheet: "draw",
            drawMode,
            brushDefaultRestore: {
              sourceName: "내 G펜",
              modifiedCount: 6,
              loading: false,
              available: true,
              undoAvailable: false,
            },
            stableHandlers,
          })}
        />,
      );
      expect(document.querySelector(
        '[data-studio-mobile-brush-default-restore="true"]',
      )).toBeNull();
    }
  });

  it("reserves a shrinkable mobile lane for brush chips beside the catalog exit", () => {
    render(
      <StudioMobileEditingDock
        {...createProps({ isMobile: true, mobileSheet: "draw" })}
      />,
    );

    const drawSheet = screen.getByRole("dialog", { name: "브러시 설정" });
    const layout = drawSheet.querySelector<HTMLElement>(
      '[data-studio-mobile-unified-brush-layout="true"]',
    );
    expect(layout).not.toBeNull();
    expect(layout?.classList.contains("min-w-0")).toBe(true);
    expect(layout?.className).toContain(
      "[&_[data-studio-brush-tray=true]>[role=listbox]]:flex-1",
    );
    expect(layout?.className).toContain(
      "[&_[data-studio-brush-tray=true]>[role=listbox]]:min-w-0",
    );
    expect(
      layout?.querySelector('[data-studio-brush-tray="true"] > [role="listbox"]'),
    ).not.toBeNull();
  });

  it("keeps launcher focus but suppresses the first rich hint for any draw tool after dismissing settings", () => {
    const onFocusWithin = vi.fn();
    const setMobileSheet = vi.fn();
    const view = render(
      <div onFocus={onFocusWithin}>
        <StudioMobileEditingDock
          {...createProps({
            isMobile: true,
            mobileSheet: "draw",
            setMobileSheet,
          })}
        />
      </div>,
    );

    fireEvent.click(screen.getByRole("button", { name: "브러시 설정 닫기" }));
    expect(setMobileSheet).toHaveBeenCalledWith(null);

    view.rerender(
      <div onFocus={onFocusWithin}>
        <StudioMobileEditingDock
          {...createProps({
            isMobile: true,
            mobileSheet: null,
            setMobileSheet,
          })}
        />
      </div>,
    );
    const launcher = screen.getByRole("button", { name: "펜" });
    launcher.focus();
    expect(document.activeElement).toBe(launcher);
    expect(onFocusWithin).not.toHaveBeenCalled();

    launcher.blur();
    launcher.focus();
    expect(onFocusWithin).toHaveBeenCalledOnce();
  });

  it("announces each mobile draw control's next settings-sheet action", () => {
    const view = render(
      <StudioMobileEditingDock
        {...createProps({ isMobile: true, tool: "select", drawMode: "pen" })}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "작업 메뉴" }));
    const drawingTools = () => within(screen.getByRole("navigation", { name: "스튜디오 모바일 도구막대" }));

    const inactivePen = drawingTools().getByRole("button", { name: "펜" });
    expect(inactivePen.getAttribute("data-hint-preview")).toBe("ink");
    expect(inactivePen.getAttribute("aria-expanded")).toBeNull();
    expect(inactivePen.getAttribute("aria-controls")).toBeNull();

    const inactiveShape = drawingTools().getByRole("button", { name: "도형" });
    expect(inactiveShape.getAttribute("data-hint-preview")).toBe("shape");
    expect(inactiveShape.getAttribute("data-hint-preview-variant")).toBe("rect");

    view.rerender(
      <StudioMobileEditingDock
        {...createProps({ isMobile: true, tool: "draw", drawMode: "pen", mobileSheet: null })}
      />,
    );
    const closedPen = drawingTools().getByRole("button", { name: "펜" });
    expect(closedPen.getAttribute("aria-expanded")).toBe("false");
    expect(closedPen.getAttribute("aria-controls")).toBe("studio-mobile-draw-settings");
    expect(closedPen.getAttribute("data-hint-preview")).toBe("draw-settings");
    expect(closedPen.getAttribute("data-hint-preview-variant")).toBe("expand");
    expect(closedPen.getAttribute("data-hint-description")).toContain("설정을 열어");

    view.rerender(
      <StudioMobileEditingDock
        {...createProps({ isMobile: true, tool: "draw", drawMode: "pen", mobileSheet: "draw" })}
      />,
    );
    const openPen = drawingTools().getByRole("button", { name: "펜" });
    expect(openPen.getAttribute("aria-expanded")).toBe("true");
    expect(openPen.getAttribute("data-hint-preview-variant")).toBe("collapse");
    expect(openPen.getAttribute("data-hint-description")).toContain("설정을 닫고");

    const openBrush = drawingTools().getByRole("button", { name: "브러시 설정 (굵기·색·프리셋)" });
    expect(openBrush.getAttribute("aria-expanded")).toBe("true");
    expect(openBrush.getAttribute("aria-controls")).toBe("studio-mobile-draw-settings");
    expect(openBrush.getAttribute("data-hint-preview-variant")).toBe("collapse");

    view.rerender(
      <StudioMobileEditingDock
        {...createProps({ isMobile: true, tool: "draw", drawMode: "shape", mobileSheet: null })}
      />,
    );
    const closedShape = drawingTools().getByRole("button", { name: "도형" });
    expect(closedShape.getAttribute("aria-expanded")).toBe("false");
    expect(closedShape.getAttribute("aria-controls")).toBe("studio-mobile-draw-settings");
    expect(closedShape.getAttribute("data-hint-preview")).toBe("draw-settings");
    expect(closedShape.getAttribute("data-hint-preview-variant")).toBe("expand");

    const closedBrush = drawingTools().getByRole("button", { name: "브러시 설정 (굵기·색·프리셋)" });
    expect(closedBrush.getAttribute("aria-expanded")).toBe("false");
    expect(closedBrush.getAttribute("data-hint-preview-variant")).toBe("expand");

    expect(document.getElementById("studio-mobile-draw-settings")).not.toBeNull();
  });

  it("exposes all color-vision coaches from the actual mobile dock", () => {
    const setColorBlindPreview = vi.fn();
    const setMobileSheet = vi.fn();
    const view = render(
      <StudioMobileEditingDock
        {...createProps({ isMobile: true, setColorBlindPreview, setMobileSheet })}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "작업 메뉴" }));
    setMobileSheet.mockClear();
    fireEvent.click(screen.getByRole("button", { name: "색각·명암 검수" }));
    expect(setMobileSheet).toHaveBeenCalledOnce();

    view.rerender(
      <StudioMobileEditingDock
        {...createProps({
          isMobile: true,
          mobileSheet: "color-vision",
          setColorBlindPreview,
          setMobileSheet,
        })}
      />,
    );
    const dialog = screen.getByRole("dialog", { name: "색각 검수" });
    expect(dialog.getAttribute("aria-modal")).toBe("true");
    expect(dialog.getAttribute("data-studio-mobile-sheet")).toBe("true");
    expect(dialog.getAttribute("data-studio-shortcut-boundary")).toBe("true");
    expect(dialog.tabIndex).toBe(-1);
    expect(within(dialog).getAllByRole("radio")).toHaveLength(5);

    fireEvent.click(within(dialog).getByRole("radio", { name: "흑백 명암 미리보기" }));
    expect(setColorBlindPreview).toHaveBeenCalledWith("grayscale");

    fireEvent.click(within(dialog).getByRole("button", { name: "색각 검수 닫기" }));
    expect(setMobileSheet).toHaveBeenLastCalledWith(null);
    view.rerender(
      <StudioMobileEditingDock
        {...createProps({ isMobile: true, setColorBlindPreview, setMobileSheet })}
      />,
    );
    expect(screen.queryByRole("dialog", { name: "색각 검수" })).toBeNull();
  });

  it("cycles draw sheet sizes, clamps keyboard resize at compact, and closes explicitly", () => {
    const setMobileSheet = vi.fn();
    render(
      <StudioMobileEditingDock
        {...createProps({
          isMobile: true,
          mobileKeyboardInset: 19.6,
          mobileSheet: "draw",
          setMobileSheet,
        })}
      />,
    );

    const drawSheet = screen.getByRole("dialog", { name: "브러시 설정" });
    const handle = screen.getByRole("slider", { name: /브러시 설정 크기 조절/ });
    expect(
      drawSheet.style.getPropertyValue("--studio-draw-sheet-reserved-bottom"),
    ).toContain("20px");
    expect(
      drawSheet.style.getPropertyValue("--studio-draw-sheet-reserved-bottom"),
    ).toContain("64px");
    // Opens compact so the canvas under it stays judgeable; the grabber promotes from there.
    expect(handle.getAttribute("aria-valuenow")).toBe("0");
    expect(drawSheet.getAttribute("data-studio-sheet-snap")).toBe("compact");

    fireEvent.click(handle);
    expect(drawSheet.getAttribute("data-studio-sheet-snap")).toBe("medium");
    expect(handle.getAttribute("aria-valuenow")).toBe("1");

    fireEvent.click(handle);
    expect(drawSheet.getAttribute("data-studio-sheet-snap")).toBe("full");
    expect(
      drawSheet.style.getPropertyValue("--studio-draw-sheet-height"),
    ).toContain("min(88dvh");
    expect(
      drawSheet.style.getPropertyValue("--studio-draw-sheet-height"),
    ).toContain("--studio-canvas-bottom-inset");

    fireEvent.keyDown(handle, { key: "ArrowDown" });
    fireEvent.keyDown(handle, { key: "ArrowDown" });
    expect(drawSheet.getAttribute("data-studio-sheet-snap")).toBe("compact");
    expect(setMobileSheet).not.toHaveBeenCalled();

    expect(fireEvent.keyDown(handle, { key: "ArrowDown" })).toBe(false);
    expect(setMobileSheet).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "브러시 설정 닫기" }));
    expect(setMobileSheet).toHaveBeenCalledWith(null);
  });

  it("isolates and visually clears the draw sheet while the full brush catalog is open", () => {
    const view = render(
      <StudioMobileEditingDock
        {...createProps({
          brushCatalogOpen: false,
          isMobile: true,
          mobileSheet: "draw",
        })}
      />,
    );

    const drawSheet = screen.getByRole("dialog", { name: "브러시 설정" });
    expect(drawSheet.hasAttribute("inert")).toBe(false);
    expect(drawSheet.getAttribute("aria-hidden")).toBeNull();
    expect(drawSheet.getAttribute("aria-modal")).toBe("false");
    expect(drawSheet.getAttribute("tabindex")).toBe("-1");

    view.rerender(
      <StudioMobileEditingDock
        {...createProps({
          brushCatalogOpen: true,
          isMobile: true,
          mobileSheet: "draw",
        })}
      />,
    );

    const isolatedSheet = document.querySelector<HTMLElement>('[data-studio-sheet-id="draw"]');
    expect(isolatedSheet?.hasAttribute("inert")).toBe(true);
    expect(isolatedSheet?.getAttribute("aria-hidden")).toBe("true");
    expect(isolatedSheet?.getAttribute("role")).toBeNull();
    expect(isolatedSheet?.getAttribute("aria-label")).toBeNull();
    expect(isolatedSheet?.getAttribute("aria-modal")).toBeNull();
    expect(isolatedSheet?.getAttribute("tabindex")).toBeNull();
    expect(isolatedSheet?.className).toContain("pointer-events-none");
    expect(isolatedSheet?.className).toContain("opacity-0");

    view.rerender(
      <StudioMobileEditingDock
        {...createProps({
          brushCatalogOpen: false,
          isMobile: true,
          mobileSheet: null,
        })}
      />,
    );

    const dormantSheet = document.querySelector<HTMLElement>('[data-studio-sheet-id="draw"]');
    expect(screen.queryByRole("dialog", { name: "브러시 설정" })).toBeNull();
    expect(dormantSheet?.hasAttribute("inert")).toBe(true);
    expect(dormantSheet?.getAttribute("aria-hidden")).toBe("true");
    expect(dormantSheet?.getAttribute("role")).toBeNull();
    expect(dormantSheet?.getAttribute("aria-label")).toBeNull();
    expect(dormantSheet?.getAttribute("tabindex")).toBeNull();
  });

  it("uses the same three snap levels for the mobile brush manager", () => {
    const stableHandlers = createHandlers();
    render(
      <StudioMobileEditingDock
        {...createProps({
          isMobile: true,
          mobileKeyboardInset: Number.NaN,
          mobileSheet: "brushes",
          stableHandlers,
        })}
      />,
    );

    const brushManager = screen.getByRole("dialog", { name: "내 브러시 관리" });
    const handle = screen.getByRole("slider", { name: /내 브러시 관리 크기 조절/ });
    expect(brushManager.style.bottom).toBe("0px");
    expect(brushManager.getAttribute("data-studio-sheet-snap")).toBe("medium");

    fireEvent.keyDown(handle, { key: "ArrowUp" });
    expect(brushManager.getAttribute("data-studio-sheet-snap")).toBe("full");

    fireEvent.keyDown(handle, { key: "ArrowDown" });
    fireEvent.keyDown(handle, { key: "ArrowDown" });
    expect(brushManager.getAttribute("data-studio-sheet-snap")).toBe("compact");

    expect(fireEvent.keyDown(handle, { key: "ArrowDown" })).toBe(false);
    expect(stableHandlers.dismissBrushManager).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "브러시 관리 닫기" }));
    expect(stableHandlers.dismissBrushManager).toHaveBeenCalledOnce();
  });

  it("움직이는 이미지 한 개를 고르면 쓸 수 없는 필터 자리에 프레임 편집을 보여 준다", () => {
    const openFrames = vi.fn();
    const props = createProps({
      isMobile: true,
      stableHandlers: { ...createHandlers(), openFrameAnimationForSelected: openFrames },
      selected: {
        id: "paper-plane", type: "image",
        frames: [{ id: "start", src: "one.png" }, { id: "end", src: "two.png" }],
      } as StudioMobileEditingDockProps["selected"],
      filterUnavailableReason: "애니메이션 이미지는 정적 프레임으로 만든 뒤 필터를 적용하세요.",
    });
    const { rerender } = render(<StudioMobileEditingDock {...props} />);
    const actions = within(screen.getByRole("toolbar", { name: "선택 항목 빠른 작업" }));
    expect(actions.queryByRole("button", { name: /필터/ })).toBeNull();
    const edit = () => screen.queryByRole("button", { name: "프레임 편집 · 2장" });
    expect(edit()?.textContent).toBe("프레임");
    fireEvent.click(actions.getByRole("button", { name: "프레임 편집 · 2장" }));
    expect(openFrames).toHaveBeenCalledOnce();
    rerender(<StudioMobileEditingDock {...props} selectionLocked />);
    expect(edit()).toBeNull();
    rerender(<StudioMobileEditingDock {...props} activeSurfaceReviewLocked />);
    expect(edit()).toBeNull();
    rerender(<StudioMobileEditingDock {...props} marqueeIds={["paper-plane", "sky"]} />);
    expect(edit()).toBeNull();
    rerender(<StudioMobileEditingDock {...props} selected={{ id: "still", type: "image" } as StudioMobileEditingDockProps["selected"]} />);
    expect(edit()).toBeNull();
  });

  it("그리던 획을 마친 뒤에만 선택 도구로 바꾸고 선택 속성을 연다", () => {
    let drawing = true;
    const props = createProps({
      isMobile: true, tool: "draw",
      selected: { id: "image-1", type: "image" } as StudioMobileEditingDockProps["selected"],
      stableHandlers: { ...createHandlers(), hasActiveDrawingPointerSession: () => drawing },
    });
    const { stableHandlers, setMobileSheet, setSelectedId, setMarqueeIds } = props;
    render(<StudioMobileEditingDock {...props} />);
    const actions = within(screen.getByRole("toolbar", { name: "선택 항목 빠른 작업" }));
    const details = actions.getByRole("button", { name: "속성" });
    fireEvent.click(details);
    expect(stableHandlers.activateCanvasTool).not.toHaveBeenCalled();
    expect(stableHandlers.openInspectorRoute).not.toHaveBeenCalled();
    expect(setMobileSheet).not.toHaveBeenCalled();
    drawing = false;
    fireEvent.click(details);
    expect(stableHandlers.activateCanvasTool).toHaveBeenCalledWith("select");
    expect(stableHandlers.activateCanvasTool).toHaveBeenCalledBefore(vi.mocked(stableHandlers.openInspectorRoute));
    expect(stableHandlers.openInspectorRoute).toHaveBeenCalledWith({ primary: "properties" }, "props");
    expect(setMobileSheet).toHaveBeenCalledWith("props");
    expect(actions.queryByRole("button", { name: "복제" })).toBeNull();
    for (const name of ["더보기", "복제", "맨 앞으로", "맨 뒤로", "삭제", "선택 해제"]) {
      fireEvent.click(actions.getByRole("button", { name }));
    }
    expect(stableHandlers.duplicateSelected).toHaveBeenCalledOnce();
    expect(stableHandlers.reorder).toHaveBeenNthCalledWith(1, "front");
    expect(stableHandlers.reorder).toHaveBeenNthCalledWith(2, "back");
    expect(stableHandlers.removeSelected).toHaveBeenCalledOnce();
    expect(setSelectedId).toHaveBeenCalledWith(null);
    expect(setMarqueeIds).toHaveBeenCalledWith([]);
  });

  it("대표 요소가 없는 다중 선택도 획·잠금·읽기 제한이 없을 때만 함께 앞뒤로 옮긴다", () => {
    let drawing = true;
    const props = createProps({
      isMobile: true, tool: "select", selected: null, marqueeIds: ["ink", "text"],
      stableHandlers: { ...createHandlers(), hasActiveDrawingPointerSession: () => drawing },
    });
    const { rerender } = render(<StudioMobileEditingDock {...props} />);
    const actions = within(screen.getByRole("toolbar", { name: "선택 항목 빠른 작업" }));
    fireEvent.click(actions.getByRole("button", { name: "더보기" }));
    const front = actions.getByRole("button", { name: "맨 앞으로" });
    const back = actions.getByRole("button", { name: "맨 뒤로" });
    fireEvent.click(front);
    fireEvent.click(back);
    drawing = false;
    for (const lock of [
      { selectionReorderLocked: true }, { selectionLocked: true },
      { activeSurfaceReviewLocked: true }, { collaborationDocumentLocked: true },
    ]) {
      rerender(<StudioMobileEditingDock {...props} {...lock} />);
      expect(front.hasAttribute("disabled")).toBe(true);
      expect(back.hasAttribute("disabled")).toBe(true);
      fireEvent.click(front);
      fireEvent.click(back);
    }
    expect(props.stableHandlers.reorder).not.toHaveBeenCalled();
    rerender(<StudioMobileEditingDock {...props} />);
    fireEvent.click(front);
    fireEvent.click(back);
    expect(vi.mocked(props.stableHandlers.reorder).mock.calls).toEqual([["front"], ["back"]]);
    fireEvent.click(actions.getByRole("button", { name: "속성" }));
    expect(props.stableHandlers.activateCanvasTool).not.toHaveBeenCalled();
    expect(props.stableHandlers.openInspectorRoute).toHaveBeenCalledWith({ primary: "properties" }, "props");
  });

  it("채우기를 켜면 선택 항목 줄 자리에 켜진 상태와 끄기만 두고, 시트가 열리면 비켜난다", () => {
    const stableHandlers = createHandlers();
    const props = createProps({
      advancedFillActive: true,
      isMobile: true,
      selected: { id: "draw-1", type: "draw" } as StudioMobileEditingDockProps["selected"],
      stableHandlers,
      tool: "select",
    });
    const { rerender } = render(<StudioMobileEditingDock {...props} />);
    const bar = screen.getByRole("group", { name: "채우기 켜짐" });
    expect(within(bar).getByRole("status").textContent).toContain("칠할 곳을 누르세요");
    expect(screen.queryByRole("toolbar", { name: "선택 항목 빠른 작업" })).toBeNull();
    within(bar).getByRole("button", { name: "끄기" }).click();
    expect(stableHandlers.toggleAdvancedFill).toHaveBeenCalledOnce();

    rerender(<StudioMobileEditingDock {...props} mobileSheet="props" />);
    expect(screen.queryByRole("group", { name: "채우기 켜짐" })).toBeNull();
    rerender(<StudioMobileEditingDock {...props} advancedFillActive={false} />);
    expect(screen.queryByRole("group", { name: "채우기 켜짐" })).toBeNull();
    expect(screen.getByRole("toolbar", { name: "선택 항목 빠른 작업" })).toBeTruthy();
  });

  it("선택을 잠그면 빠른 작업의 잠금 버튼이 잠금 해제로 바뀐다", () => {
    const props = createProps({
      isMobile: true,
      selected: { id: "image-1", type: "image" } as StudioMobileEditingDockProps["selected"],
    });
    const { rerender } = render(<StudioMobileEditingDock {...props} />);
    const actions = within(screen.getByRole("toolbar", { name: "선택 항목 빠른 작업" }));
    fireEvent.click(actions.getByRole("button", { name: "더보기" }));
    fireEvent.click(actions.getByRole("button", { name: "잠금" }));
    expect(props.stableHandlers.toggleSelectionLock).toHaveBeenCalledOnce();
    rerender(<StudioMobileEditingDock {...props} selectionLocked />);
    expect(actions.getByRole("button", { name: "잠금 해제" })).toBeTruthy();
    expect(actions.queryByRole("button", { name: "잠금" })).toBeNull();
  });

  /**
   * 대사 편집은 말풍선·글자에서만 뜻이 있다. 더블탭으로도 편집에 들어가지만 보이지 않는
   * 제스처라, 데스크톱 선택 옵션 바와 같은 라벨로 발견 가능한 자리를 하나 둔다.
   */
  it("exposes lettering edit only for elements that can be edited", () => {
    const stableHandlers = createHandlers();
    const { rerender } = render(
      <StudioMobileEditingDock
        {...createProps({
          isMobile: true,
          selected: { id: "bubble-1", type: "bubble" } as StudioMobileEditingDockProps["selected"],
          selectionTextEditLabel: "대사 편집",
          stableHandlers,
        })}
      />,
    );

    const toolbar = screen.getByRole("toolbar", { name: "선택 항목 빠른 작업" });
    const edit = within(toolbar).getByRole("button", { name: "대사 편집" });
    expect(edit.title).toContain("더블탭");
    edit.click();
    expect(stableHandlers.editSelectionText).toHaveBeenCalledOnce();

    // 잠금·검수 잠금이면 컨트롤러가 라벨을 null 로 내리고, 그러면 항목 자체가 사라진다.
    rerender(
      <StudioMobileEditingDock
        {...createProps({
          isMobile: true,
          selected: { id: "bubble-1", type: "bubble" } as StudioMobileEditingDockProps["selected"],
          selectionTextEditLabel: null,
          stableHandlers,
        })}
      />,
    );
    expect(
      within(screen.getByRole("toolbar", { name: "선택 항목 빠른 작업" })).queryByRole("button", {
        name: "대사 편집",
      }),
    ).toBeNull();
  });

  it("offers all five page-composite filters for a selected draw element", () => {
    const stableHandlers = createHandlers();
    render(
      <StudioMobileEditingDock
        {...createProps({
          isMobile: true,
          selected: { id: "draw-1", type: "draw" } as StudioMobileEditingDockProps["selected"],
          stableHandlers,
        })}
      />,
    );

    const toolbar = screen.getByRole("toolbar", { name: "선택 항목 빠른 작업" });
    const filter = within(toolbar).getByRole<HTMLSelectElement>("combobox", {
      name: "현재 페이지 합성본 필터 선택",
    });
    expect([...filter.options].map(option => option.value).sort()).toEqual([
      "", "filter-gallery", ...STUDIO_FILTER_DIALOG_CATALOG.map(({ kind }) => kind),
    ].sort());
    expect(within(toolbar).queryByRole("button", { name: "채우기" })).toBeNull();
    expect(filter.closest("label")?.className).toContain("min-h-[44px]");
    expect(filter.title).toContain("현재 페이지 합성본");
  });

  it.each(["focus", "pointerEnter", "pointerDown"] as const)(
    "preloads the filter dialog on %s in both mobile rows without selecting a filter",
    (intent) => {
      const stableHandlers = createHandlers();
      render(
        <StudioMobileEditingDock
          {...createProps({
            isMobile: true,
            selected: { id: "draw-1", type: "draw" } as StudioMobileEditingDockProps["selected"],
            stableHandlers,
          })}
        />,
      );
      const context = screen.getByRole("toolbar", { name: "선택 항목 빠른 작업" });
      const contextFilter = within(context).getByRole("combobox", {
        name: "현재 페이지 합성본 필터 선택",
      });
      expect(preloadStudioFilterDialog).not.toHaveBeenCalled();
      fireEvent[intent](contextFilter);
      expect(preloadStudioFilterDialog).toHaveBeenCalledTimes(1);

      fireEvent.click(screen.getByRole("button", { name: "작업 메뉴" }));
      const workspace = screen.getByRole("toolbar", { name: "작업 공간" });
      const workspaceFilter = within(workspace).getByRole("combobox", {
        name: "현재 페이지 합성본 필터 선택",
      });
      expect(preloadStudioFilterDialog).toHaveBeenCalledTimes(1);
      fireEvent[intent](workspaceFilter);
      expect(preloadStudioFilterDialog).toHaveBeenCalledTimes(2);
      expect(stableHandlers.openStudioFilter).not.toHaveBeenCalled();
    },
  );

  it("keeps the page-composite filter shortcut for non-drawing selections", () => {
    render(
      <StudioMobileEditingDock
        {...createProps({
          isMobile: true,
          selected: { id: "frame-1", type: "frame" } as StudioMobileEditingDockProps["selected"],
        })}
      />,
    );

    const filter =
      within(screen.getByRole("toolbar", { name: "선택 항목 빠른 작업" })).getByRole(
        "combobox",
        { name: "현재 페이지 합성본 필터 선택" },
      ) as HTMLSelectElement;
    expect(filter.disabled).toBe(false);
  });

  it("keeps page filters reachable from the expanded workspace without a selection", () => {
    const stableHandlers = createHandlers();
    render(
      <StudioMobileEditingDock
        {...createProps({ isMobile: true, selected: null, stableHandlers })}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "작업 메뉴" }));
    const workspace = screen.getByRole("toolbar", { name: "작업 공간" });
    const filter = within(workspace).getByRole<HTMLSelectElement>("combobox", {
      name: "현재 페이지 합성본 필터 선택",
    });
    expect(filter.disabled).toBe(false);
    expect(filter.closest("label")?.className).toContain("min-h-[44px]");
    expect(filter.closest("label")?.className).toContain("min-w-14");

    fireEvent.change(filter, { target: { value: "gaussian-blur" } });
    expect(stableHandlers.openStudioFilter).toHaveBeenCalledWith("gaussian-blur");
  });

  it("distinguishes filter preparation from edit locks in mobile guidance", () => {
    const view = render(
      <StudioMobileEditingDock
        {...createProps({
          isMobile: true,
          filterPreparationBusy: true,
          filterTargetLabel: "현재 페이지 합성본",
        })}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "작업 메뉴" }));
    let unavailableFilter = within(
      screen.getByRole("toolbar", { name: "작업 공간" }),
    ).getByRole<HTMLButtonElement>("button", {
      name: "현재 페이지 합성본 필터를 사용할 수 없음",
    });
    expect(unavailableFilter.getAttribute("aria-disabled")).toBe("true");
    expect(unavailableFilter.getAttribute("aria-busy")).toBe("true");
    expect(unavailableFilter.title).toBe("현재 페이지 합성본: 필터 미리보기를 준비하는 중이에요.");
    expect(unavailableFilter.tabIndex).toBe(0);

    view.rerender(
      <StudioMobileEditingDock
        {...createProps({
          isMobile: true,
          filterMutationLocked: true,
          filterTargetLabel: "선택 이미지",
          selected: { id: "image-1", type: "image" } as StudioMobileEditingDockProps["selected"],
        })}
      />,
    );
    unavailableFilter = within(
      screen.getByRole("toolbar", { name: "선택 항목 빠른 작업" }),
    ).getByRole<HTMLButtonElement>("button", { name: "선택 이미지 필터를 사용할 수 없음" });
    expect(unavailableFilter.getAttribute("aria-disabled")).toBe("true");
    expect(unavailableFilter.getAttribute("aria-busy")).toBe("false");
    expect(unavailableFilter.title).toBe("선택 이미지: 편집 잠금을 해제한 뒤 필터를 적용하세요.");
    expect(unavailableFilter.getAttribute("aria-describedby")).not.toBeNull();

    view.rerender(
      <StudioMobileEditingDock
        {...createProps({
          isMobile: true,
          filterUnavailableReason: "저장이 끝난 뒤 필터를 적용하세요.",
        })}
      />,
    );
    unavailableFilter = within(
      screen.getByRole("toolbar", { name: "작업 공간" }),
    ).getByRole<HTMLButtonElement>("button", {
      name: "현재 페이지 합성본 필터를 사용할 수 없음",
    });
    expect(unavailableFilter.title).toBe("현재 페이지 합성본: 저장이 끝난 뒤 필터를 적용하세요.");
    expect(unavailableFilter.getAttribute("aria-describedby")).not.toBeNull();
  });

  it("선택한 펜 레이어의 필터 메뉴가 실제 적용 범위와 현재 효과를 전달한다", () => {
    const props = createProps({
      isMobile: true, filterTargetLabel: "선택 레이어",
      selected: { id: "stroke", type: "draw" } as StudioMobileEditingDockProps["selected"],
    });
    render(<StudioMobileEditingDock {...props} />);
    const toolbar = screen.getByRole("toolbar", { name: "선택 항목 빠른 작업" });
    const control = within(toolbar).getByRole<HTMLSelectElement>("combobox", { name: "선택 레이어 필터 선택" });
    expect(control.title).toContain("선택 레이어");
    fireEvent.change(control, { target: { value: "motion-blur" } });
    expect(props.stableHandlers.openStudioFilter).toHaveBeenCalledWith("motion-blur");
  });

  it("routes every mobile filter kind through the stable handler", () => {
    const stableHandlers = createHandlers();
    render(
      <StudioMobileEditingDock
        {...createProps({
          isMobile: true,
          filterTargetLabel: "선택 이미지",
          selected: { id: "image-1", type: "image" } as StudioMobileEditingDockProps["selected"],
          stableHandlers,
        })}
      />,
    );

    const filter = within(
      screen.getByRole("toolbar", { name: "선택 항목 빠른 작업" }),
    ).getByRole<HTMLSelectElement>("combobox", { name: "선택 이미지 필터 선택" });
    const kinds = [
      "gaussian-blur",
      "motion-blur",
      "hue-saturation-brightness",
      "brightness-contrast",
      "color-curves",
    ] as const;
    kinds.forEach((kind) => fireEvent.change(filter, { target: { value: kind } }));

    expect(stableHandlers.openStudioFilter).toHaveBeenCalledTimes(5);
    kinds.forEach((kind, index) => {
      expect(stableHandlers.openStudioFilter).toHaveBeenNthCalledWith(index + 1, kind);
    });
  });

  it("keeps contextual fill clickable and exposes recovery guidance for an unsupported image", () => {
    const stableHandlers = createHandlers();
    render(
      <StudioMobileEditingDock
        {...createProps({
          isMobile: true,
          selected: { id: "image-1", type: "image" } as StudioMobileEditingDockProps["selected"],
          advancedFillUnsupportedReason: "잠긴 레이어는 채울 수 없어요.",
          stableHandlers,
        })}
      />,
    );

    const actions = within(screen.getByRole("toolbar", { name: "선택 항목 빠른 작업" }));
    fireEvent.click(actions.getByRole("button", { name: "더보기" }));
    const fill = actions.getByRole<HTMLButtonElement>("button", { name: "채우기" });
    expect(fill.disabled).toBe(false);
    expect(fill.title).toContain("잠긴 레이어는 채울 수 없어요.");
    expect(fill.title).toContain("조건을 확인");

    fireEvent.click(fill);
    expect(stableHandlers.toggleAdvancedFill).toHaveBeenCalledOnce();
  });

  it("keeps fill reachable from the work menu without requiring a selection", () => {
    const stableHandlers = createHandlers();
    const setMenu = vi.fn();
    const setMobileSheet = vi.fn();
    render(
      <StudioMobileEditingDock
        {...createProps({
          isMobile: true,
          selected: null,
          advancedFillUnsupportedReason: "래스터 이미지 레이어를 먼저 선택하세요.",
          setMenu,
          setMobileSheet,
          stableHandlers,
        })}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "작업 메뉴" }));
    const fill = within(
      screen.getByRole("toolbar", { name: "작업 메뉴 · 드로잉 도구" }),
    ).getByRole<HTMLButtonElement>("button", { name: "채우기" });
    expect(fill.disabled).toBe(false);
    expect(fill.getAttribute("data-hint-description")).toContain(
      "래스터 이미지 레이어를 먼저 선택하세요.",
    );
    expect(fill.getAttribute("data-hint-description")).toContain("채울 수 있는 래스터 이미지 하나");

    fireEvent.click(fill);
    expect(setMenu).toHaveBeenCalledWith(null);
    expect(setMobileSheet).toHaveBeenCalledWith(null);
    expect(stableHandlers.toggleAdvancedFill).toHaveBeenCalledOnce();
  });

  it("presents fill as the only pressed canvas owner while its internal selection target is armed", () => {
    render(
      <StudioMobileEditingDock
        {...createProps({
          advancedFillActive: true,
          isMobile: true,
          tool: "select",
        })}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "작업 메뉴" }));
    const drawingToolbar = screen.getByRole("toolbar", { name: "작업 메뉴 · 드로잉 도구" });
    expect(
      within(drawingToolbar).getByRole("button", { name: "선택" }).getAttribute("aria-pressed"),
    ).toBe("false");
    expect(
      within(drawingToolbar).getByRole("button", { name: "채우기" }).getAttribute("aria-pressed"),
    ).toBe("true");
  });

  it.each([
    [{ tool: "select" as const, drawMode: "pen" as const, advancedFillActive: false }, "선택"],
    [{ tool: "draw" as const, drawMode: "pen" as const, advancedFillActive: false }, "펜"],
    [{ tool: "draw" as const, drawMode: "pixel" as const, advancedFillActive: false }, "픽셀"],
    [{ tool: "draw" as const, drawMode: "eraser" as const, advancedFillActive: false }, "지우개"],
    [{ tool: "draw" as const, drawMode: "shape" as const, advancedFillActive: false }, "도형"],
    [{ tool: "select" as const, drawMode: "pen" as const, advancedFillActive: true }, "채우기"],
  ])("exposes exactly one pressed primary canvas owner for %s", (state, expectedLabel) => {
    render(<StudioMobileEditingDock {...createProps({ ...state, isMobile: true })} />);

    fireEvent.click(screen.getByRole("button", { name: "작업 메뉴" }));
    const toolbar = screen.getByRole("navigation", { name: "스튜디오 모바일 도구막대" });
    const pressed = [...toolbar.querySelectorAll<HTMLButtonElement>('button[aria-pressed="true"]')];
    expect(pressed).toHaveLength(1);
    expect(pressed[0]?.getAttribute("aria-label") ?? pressed[0]?.textContent).toContain(expectedLabel);
  });

  it("routes primary tool changes through the exclusive canvas transition owner", () => {
    const stableHandlers = createHandlers();
    render(
      <StudioMobileEditingDock
        {...createProps({ isMobile: true, tool: "select", stableHandlers })}
      />,
    );
    const toolbar = within(screen.getByRole("navigation", { name: "스튜디오 모바일 도구막대" }));

    fireEvent.click(toolbar.getByRole("button", { name: "펜" }));
    fireEvent.click(screen.getByRole("button", { name: "작업 메뉴" }));
    fireEvent.click(toolbar.getByRole("button", { name: "픽셀" }));
    fireEvent.click(toolbar.getByRole("button", { name: "지우개" }));
    fireEvent.click(screen.getByRole("button", { name: "작업 메뉴" }));
    fireEvent.click(toolbar.getByRole("button", { name: "도형" }));
    fireEvent.click(screen.getByRole("button", { name: "작업 메뉴" }));
    fireEvent.click(toolbar.getByRole("button", { name: "선택" }));

    expect(stableHandlers.activateCanvasTool).toHaveBeenNthCalledWith(1, "draw", "pen");
    expect(stableHandlers.activateCanvasTool).toHaveBeenNthCalledWith(2, "draw", "pixel");
    expect(stableHandlers.activateCanvasTool).toHaveBeenNthCalledWith(3, "draw", "eraser");
    expect(stableHandlers.activateCanvasTool).toHaveBeenNthCalledWith(4, "draw", "shape");
    expect(stableHandlers.activateCanvasTool).toHaveBeenNthCalledWith(5, "select");
  });

  it("opens eraser properties by tapping the active eraser again", () => {
    const stableHandlers = createHandlers();
    const setMobileSheet = vi.fn();
    render(<StudioMobileEditingDock {...createProps({
      isMobile: true, tool: "draw", drawMode: "eraser", stableHandlers, setMobileSheet,
    })} />);
    const eraser = screen.getByRole("button", { name: "지우개" });
    expect(eraser.getAttribute("aria-expanded")).toBe("false");
    expect(eraser.getAttribute("data-hint-description")).toContain("굵기, 강도, 종류");
    fireEvent.click(eraser);
    expect(stableHandlers.activateCanvasTool).not.toHaveBeenCalled();
    const update = setMobileSheet.mock.calls[0]?.[0];
    expect(update(null)).toBe("draw");
    expect(update("draw")).toBeNull();
  });

  it("opens brush settings without turning selection into a drawing tool", () => {
    const stableHandlers = createHandlers();
    const setDrawMode = vi.fn();
    const setMenu = vi.fn();
    const setMobileSheet = vi.fn();
    const setTool = vi.fn();
    render(
      <StudioMobileEditingDock
        {...createProps({
          isMobile: true,
          tool: "select",
          stableHandlers,
          setDrawMode,
          setMenu,
          setMobileSheet,
          setTool,
        })}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "작업 메뉴" }));
    setMobileSheet.mockClear();
    const settings = screen.getByRole("button", {
      name: "브러시 설정 (굵기·색·프리셋)",
    });
    expect(settings.getAttribute("aria-pressed")).toBeNull();
    fireEvent.click(settings);
    expect(setTool).not.toHaveBeenCalled();
    expect(setDrawMode).not.toHaveBeenCalled();
    expect(stableHandlers.activateCanvasTool).not.toHaveBeenCalled();
    expect(setMenu).toHaveBeenCalledWith(null);
    expect(setMobileSheet).toHaveBeenCalledOnce();
    const updater = setMobileSheet.mock.calls[0]?.[0];
    expect(typeof updater).toBe("function");
    expect(updater(null)).toBe("draw");
    expect(updater("draw")).toBeNull();
  });
  it("keeps the first-use coach close action at the 44px mobile target minimum", () => {
    const stableHandlers = createHandlers();
    render(
      <StudioMobileEditingDock
        {...createProps({ isMobile: true, showMobileHint: true, stableHandlers })}
      />,
    );
    const close = screen.getByRole<HTMLButtonElement>("button", { name: "안내 닫기" });
    expect(close.className).toContain("size-11");
    expect(close.closest('[data-studio-canvas-transient="coach"]')?.className).toContain("z-[66]");
    fireEvent.click(close);
    expect(stableHandlers.dismissMobileHint).toHaveBeenCalledOnce();
  });
  it("puts brush size and opacity above the presets so a compact sheet still exposes them", () => {
    render(<StudioMobileEditingDock {...createProps({ isMobile: true, mobileSheet: "draw" })} />);
    const sheet = screen.getByRole("dialog", { name: "브러시 설정" });
    const size = within(sheet).getByLabelText("브러시 굵기 슬라이더");
    const opacity = within(sheet).getByLabelText("브러시 불투명도 슬라이더");
    const modeSwitch = within(sheet).getByRole("group", { name: "그리기 모드" });
    const follows = Node.DOCUMENT_POSITION_FOLLOWING;
    // 360×640에서도 기본 조절이 프리셋 아래로 밀리지 않아야 한다.
    expect(size.compareDocumentPosition(opacity) & follows).toBe(follows);
    expect(opacity.compareDocumentPosition(modeSwitch) & follows).toBe(follows);
    for (const name of ["펜", "픽셀 펜", "지우개", "도형"]) {
      const button = within(modeSwitch).getByRole("button", { name });
      expect(button.textContent?.trim()).toBe(name);
    }
  });
  it.each(["Escape", "닫기"])("지우개에서 연 설정은 %s 후 같은 도크 버튼으로 초점을 돌린다", (method) => {
    const props = createProps({ isMobile: true, tool: "draw", drawMode: "eraser" });
    const view = render(<StudioMobileEditingDock {...props} />);
    const toolbar = screen.getByRole("toolbar", { name: "드로잉 도구" });
    const eraser = within(toolbar).getByRole("button", { name: "지우개" });
    fireEvent.click(eraser);
    view.rerender(<StudioMobileEditingDock {...props} mobileSheet="draw" />);
    const sheet = screen.getByRole("dialog", { name: "브러시 설정" });
    if (method === "Escape") {
      const number = within(sheet).getByRole<HTMLInputElement>("spinbutton", { name: "지우개 굵기 숫자" });
      number.focus();
      fireEvent.change(number, { target: { value: "12" } });
      fireEvent.keyDown(number, { key: "Escape" });
      expect(number.value).toBe(String(props.strokeWidth));
      expect(props.setStrokeWidth).not.toHaveBeenCalled();
      expect(props.setMobileSheet).not.toHaveBeenCalledWith(null);
      expect(document.activeElement).toBe(number);
      fireEvent.keyDown(number, { key: "Escape" });
    } else fireEvent.click(within(sheet).getByRole("button", { name: "브러시 설정 닫기" }));
    expect(props.setMobileSheet).toHaveBeenLastCalledWith(null);
    expect(document.activeElement).toBe(eraser);
  });
  it("떡지우개 이름과 낮은 강도를 표시하고 숫자 입력은 확정할 때만 반영한다", () => {
    const stableHandlers = createHandlers();
    const props = createProps({
      isMobile: true, mobileSheet: "draw", drawMode: "eraser", stableHandlers,
      brush: "kneaded-eraser", activeCatalogBrushId: "kneaded-eraser",
      activeCatalogBrushName: "떡지우개(저농도)", brushOpacity: 0.38, strokeWidth: 26,
    });
    render(<StudioMobileEditingDock {...props} />);
    const sheet = screen.getByRole("dialog", { name: "브러시 설정" });
    expect(within(sheet).getByText("떡지우개(저농도) 설정")).toBeTruthy();
    expect(within(sheet).getByLabelText<HTMLInputElement>("지우기 강도 슬라이더").value).toBe("38");
    const number = within(sheet).getByRole("spinbutton", { name: "지우기 강도 숫자" });
    fireEvent.change(number, { target: { value: "20" } });
    expect(props.setBrushOpacity).not.toHaveBeenCalled();
    fireEvent.blur(number);
    expect(props.setBrushOpacity).toHaveBeenCalledExactlyOnceWith(0.2);
    fireEvent.click(within(sheet).getByRole("button", { name: "지우개" }));
    expect(stableHandlers.activateCanvasTool).not.toHaveBeenCalled();
  });
  it.each([
    ["사용자 로케일 문구", "Step back", "Repeat", "Step back · Undo", "Repeat · Redo"],
    ["누락 키의 저작 문구", "studio.mobileDock.tool.undo", "studio.mobileDock.tool.redo", "되돌리기 · Undo", "다시 · Redo"],
  ])("%s도 보이는 이력 조작 이름과 기존 목적을 함께 읽는다", (_case, undoCaption, redoCaption, undoName, redoName) => {
    const keys = ["studio.mobileDock.tool.undo", "studio.mobileDock.tool.redo"] as const;
    const originals = keys.map(key => i18nDict.en?.[key]);
    useI18n.getState().setLang("en");
    registerI18nLocaleEntries("en", { [keys[0]]: undoCaption, [keys[1]]: redoCaption });
    try {
      const props = createProps({ isMobile: true, undoDisabled: false, redoDisabled: true });
      render(<StudioMobileEditingDock {...props} />);
      const toolbar = screen.getByRole("toolbar", { name: "Drawing tools" });
      const undo = within(toolbar).getByRole("button", { name: undoName });
      const redo = within(toolbar).getByRole("button", { name: redoName });
      for (const control of [undo, redo]) expect(control.getAttribute("aria-label")).toContain(control.textContent);
      fireEvent.click(undo); expect(props.stableHandlers.undo).toHaveBeenCalledOnce();
    } finally {
      cleanup();
      for (const [index, key] of keys.entries()) {
        const original = originals[index];
        if (original === undefined) delete i18nDict.en?.[key];
        else registerI18nLocaleEntries("en", { [key]: original });
      }
    }
  });
  it("renders the drawing tool row in the active locale instead of hardcoded Korean", () => {
    useI18n.getState().setLang("en");
    render(<StudioMobileEditingDock {...createProps({ isMobile: true })} />);
    const toolbar = screen.getByRole("toolbar", { name: "Drawing tools" });
    expect(screen.getByRole("navigation", { name: "Studio mobile toolbar" })).toBeTruthy();
    expect(within(toolbar).getByRole("button", { name: "Brush color" }).textContent).toBe("Color");
    for (const name of ["Pen", "Eraser", "Brush color", "Tools"]) {
      expect(within(toolbar).getByRole("button", { name })).toBeTruthy();
    }
    expect(
      within(toolbar).getByRole("button", { name: "Eraser" })
        .getAttribute("data-studio-mobile-tool"),
    ).toBe("eraser");
    for (const name of ["Undo", "Redo"]) { const control = within(toolbar).getByRole("button", { name }); expect(control.getAttribute("aria-label")).toBe(control.textContent); }
    fireEvent.click(within(toolbar).getByRole("button", { name: "Tools" }));
    const tools = screen.getByRole("toolbar", { name: "Tools · Drawing tools" });
    for (const name of ["Select", "Pixel", "Fill", "Shape", "Brush settings (size, color, presets)", "Find assets"]) {
      expect(within(tools).getByRole("button", { name })).toBeTruthy();
    }
    // No Hangul may survive anywhere in the tool row once a non-Korean locale is active.
    expect(toolbar.textContent ?? "").not.toMatch(/[가-힣]/u);
    for (const element of toolbar.querySelectorAll("[aria-label]")) {
      expect(element.getAttribute("aria-label") ?? "").not.toMatch(/[가-힣]/u);
    }
  });
});
describe("모바일 브러시 메뉴 재준비 회귀", () => {
  it("늦은 안내를 닫은 실제 outside-pointer가 접은 메뉴를 정상 토글로 다시 열고 클릭한다", async () => {
    vi.useFakeTimers();
    try {
      const result = await runMobileDockLateNotice(createProps, false);
      expect(result.outsidePointerClosed).toEqual([true]);
      expect(result.outcome).toEqual({ ok: true, error: null });
      expect(result.reopened).toBe(1);
      expect(result.normalTargetClicks).toBe(1);
      expect(result.setMobileSheet.mock.calls.filter(([value]) => typeof value === "function")).toHaveLength(1);
      expect(result.finishedAt).toBeLessThan(60_000);
    } finally { vi.useRealTimers(); }
  });
  it("안내가 계속 메뉴를 닫으면 성공 처리하지 않고 원래 60초 deadline에서 실패한다", async () => {
    vi.useFakeTimers();
    try {
      const result = await runMobileDockLateNotice(createProps, true);
      expect(result.outsidePointerClosed.length).toBeGreaterThan(0);
      expect(result.outsidePointerClosed.every(Boolean)).toBe(true);
      expect(result.outcome.ok).toBe(false);
      expect(String(result.outcome.error)).toContain("60000ms 초과");
      expect(result.normalTargetClicks).toBe(0);
      expect(result.setMobileSheet.mock.calls.filter(([value]) => typeof value === "function")).toHaveLength(0);
      expect(result.finishedAt).toBe(60_000);
    } finally { vi.useRealTimers(); }
  });
  it("색상 도구가 펼쳐지면 선택 빠른 작업바를 숨겨 캔버스 가림을 방지하고 Escape로 시트 닫기 및 포커스를 복원한다", () => {
    const setMobileSheet = vi.fn();
    const props = createProps({ isMobile: true, setMobileSheet });
    const { container, rerender } = render(<StudioMobileEditingDock {...props} marqueeIds={["el-1"]} mobileKeyboardInset={52} />);
    expect(container.querySelector('[data-studio-mobile-selection-actions="true"]')).not.toBeNull();
    const colorToggle = screen.getByRole("button", { name: "브러시 색상" });
    fireEvent.click(colorToggle);
    const colors = screen.getByRole("region", { name: "브러시 색상" });
    expect(colors.classList.contains("overflow-y-auto")).toBe(true);
    expect(colors.classList.contains("overscroll-contain")).toBe(true);
    expect(colors.style.maxHeight).toBe("var(--studio-color-sheet-height)");
    const availableHeight = colors.style.getPropertyValue("--studio-color-sheet-height");
    expect(availableHeight).toContain("100dvh - 100% - 52px");
    expect(availableHeight).toContain("env(safe-area-inset-top)");
    expect(document.activeElement).toBe(colors.querySelector("[data-studio-mobile-sheet-close]"));
    expect(container.querySelector('[data-studio-mobile-selection-actions="true"]')).toBeNull();
    fireEvent.click(colorToggle);
    expect(container.querySelector('[data-studio-mobile-selection-actions="true"]')).not.toBeNull();
    fireEvent.click(colorToggle);
    fireEvent.keyDown(colors, { key: "Escape" });
    expect(colors.hidden).toBe(true);
    expect(document.activeElement).toBe(colorToggle);
    rerender(<StudioMobileEditingDock {...props} mobileSheet="draw" />);
    const drawSheet = container.querySelector<HTMLElement>("#studio-mobile-draw-settings")!;
    const penButton = within(screen.getByRole("toolbar", { name: "드로잉 도구" })).getByRole("button", { name: "펜" });
    fireEvent.keyDown(drawSheet, { key: "Escape" });
    expect(setMobileSheet).toHaveBeenCalledWith(null);
    expect(document.activeElement).toBe(penButton);
    setMobileSheet.mockClear();
    rerender(<StudioMobileEditingDock {...props} mobileSheet="color-vision" />);
    const colorVisionSheet = container.querySelector<HTMLElement>('section[aria-label="색각 검수"]')!;
    const workspaceToggle = container.querySelector<HTMLButtonElement>('[data-studio-mobile-workspace-toggle="true"]')!;
    fireEvent.keyDown(colorVisionSheet, { key: "Escape" });
    expect(setMobileSheet).toHaveBeenCalledWith(null);
    expect(document.activeElement).toBe(workspaceToggle);
  });
});
describe("명료한 그리기의 기존 모바일 도크 재사용", () => {
  const clarity = (active: boolean): DrawingClarityState => ({ active, available: true, panel: null, open: vi.fn(), reveal: vi.fn(), close: vi.fn(), chooseSimple: vi.fn(), showSavedLayout: vi.fn() });
  function surface(props: StudioMobileEditingDockProps, active = true) {
    return <DrawingClarityContext.Provider value={clarity(active)}><div data-studio-editor="true">
      <StudioMobileEditingDock {...props} /><StudioDrawingClarityMore id="test-drawing-menu" hostId="studio-drawing-clarity-mobile-more-slot" purpose="도구와 도움말" actions={[]} /></div></DrawingClarityContext.Provider>;
  }
  it("독 한 줄 7칸 안에 되돌리기·다시가 늘 보이고 원고의 현재 기록 명령을 그대로 부른다", async () => {
    const props = createProps({ isMobile: true, undoDisabled: false, redoDisabled: false }); render(surface(props));
    await waitFor(() => expect(document.querySelector('#studio-drawing-clarity-mobile-more-slot summary')).not.toBeNull());
    const primary = document.querySelector<HTMLElement>('[data-studio-mobile-primary-actions="true"]'); if (!primary) throw new Error("모바일 기본 도구가 없습니다.");
    expect(primary.children).toHaveLength(7); expect(primary.className).toContain("grid-cols-7");
    expect(primary.closest("nav")?.getAttribute("data-studio-mobile-primary-layout")).toBe("simple");
    expect(screen.queryByRole("button", { name: "터치 제스처 안내" })).toBeNull();
    const tools = within(primary), names = [...primary.querySelectorAll("button, summary")].map((el) => el.getAttribute("aria-label") ?? el.textContent?.trim());
    expect(names.slice(0, 6)).toEqual(["펜", "지우개", "브러시 색상", "되돌리기", "다시 하기", "레이어 열기"]);
    expect(tools.queryByRole("button", { name: "브러시" })).toBeNull(); expect(document.getElementById("studio-drawing-clarity-history-slot")).toBeNull();
    const color = tools.getByRole("button", { name: "브러시 색상" });
    const more = primary.querySelector("summary");
    if (!more) throw new Error("더보기를 열 수 없습니다.");
    fireEvent.click(color); fireEvent.click(tools.getByRole("button", { name: "레이어 열기" }));
    expect(props.stableHandlers.openInspectorRoute).toHaveBeenCalledWith({ primary: "layers" }, "props"); expect(color.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(color); fireEvent.click(more);
    expect(color.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(more);
    fireEvent.click(color); expect(document.querySelector('[data-studio-mobile-color-controls="true"]')?.hasAttribute("hidden")).toBe(false);
    const undo = tools.getByRole("button", { name: "되돌리기" }); expect(undo.matches(":disabled")).toBe(false); expect(undo.textContent).toBe("되돌리기"); fireEvent.click(undo);
    expect(props.stableHandlers.undo).toHaveBeenCalledOnce(); expect(document.querySelector('[data-studio-mobile-color-controls="true"]')?.hasAttribute("hidden")).toBe(true);
    fireEvent.click(tools.getByRole("button", { name: "다시 하기" })); expect(props.stableHandlers.redo).toHaveBeenCalledOnce();
    expect(tools.getByRole("button", { name: "다시 하기" }).textContent).toBe("다시 하기");
  });
  it("공동 문서에서는 내 편집에 허용된 기록 버튼만 실행하고, 할 일이 없는 버튼도 자리를 지킨다", async () => {
    const props = createProps({ isMobile: true, collaborationDocumentLocked: true, undoDisabled: false, redoDisabled: true });
    render(surface(props));
    const undo = await screen.findByRole("button", { name: "되돌리기" });
    expect(undo.matches(":disabled")).toBe(false);
    fireEvent.click(undo);
    expect(props.stableHandlers.undo).toHaveBeenCalledOnce();
    expect(screen.getByRole("button", { name: "다시 하기" }).matches(":disabled")).toBe(true);
  });
  it("간단한 표시를 끝내면 기존6도구와 원래 작업 메뉴를 돌려준다", async () => {
    const props = createProps({ isMobile: true }), view = render(surface(props));
    await waitFor(() => expect(document.querySelector('[data-studio-mobile-primary-layout="simple"]')).not.toBeNull()); view.rerender(surface(props, false));
    expect(document.querySelector('[data-studio-mobile-primary-actions="true"]')?.children).toHaveLength(6);
    expect(document.querySelector('[data-studio-mobile-workspace-toggle="true"]')).not.toBeNull(); expect(document.getElementById("studio-drawing-clarity-mobile-more-slot")).toBeNull();
    expect(screen.getByRole("button", { name: "되돌리기 · 실행취소" })).toBeTruthy();
  });
  it("손가락이 닿는 순간 누름 표시를 붙이고, 팝오버를 닫는 캔버스 첫 탭은 캔버스로 넘기지 않는다", async () => {
    const props = createProps({ isMobile: true }); render(<>{surface(props)}<div data-studio-canvas-viewport="true"><canvas data-testid="ink" /></div></>);
    const eraser = screen.getByRole("button", { name: "지우개" });
    fireEvent.pointerDown(eraser, { button: 0, pointerType: "touch" }); expect(eraser.getAttribute("data-pressed")).toBe("true");
    fireEvent.pointerUp(eraser, { pointerType: "touch" }); expect(eraser.hasAttribute("data-pressed")).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "브러시 색상" })); const controls = () => document.querySelector('[data-studio-mobile-color-controls="true"]');
    await waitFor(() => expect(controls()?.hasAttribute("hidden")).toBe(false));
    const inked = vi.fn(); const ink = screen.getByTestId("ink"); ink.addEventListener("pointerdown", inked);
    fireEvent.pointerDown(ink, { button: 0, pointerType: "touch" });
    expect(inked).not.toHaveBeenCalled(); await waitFor(() => expect(controls()?.hasAttribute("hidden")).toBe(true));
    fireEvent.pointerDown(ink, { button: 0, pointerType: "touch" }); expect(inked).toHaveBeenCalledOnce();
  });
  it("활성 펜은 다시 누르면 브러시 설정이 열린다는 표시와 낭독 설명을 단다(시트 제목과 같은 이름)", () => {
    const props = createProps({ isMobile: true, tool: "draw", drawMode: "pen" }); render(surface(props));
    const pen = screen.getByRole("button", { name: "펜" }); expect(pen.querySelector('[data-studio-pen-retap-cue="true"]')).not.toBeNull();
    const description = document.getElementById(pen.getAttribute("aria-describedby")?.split(" ")[0] ?? ""); expect(description?.textContent).toBe("다시 누르면 브러시 설정");
    // 재탭으로 여는 시트의 첫 화면은 굵기·불투명도이고 제목은 "브러시 설정"이다. 안내가 다른 이름("브러시 고르기")을 쓰면 약속과 화면이 어긋난다.
    expect(description?.textContent).not.toContain("고르기");
  });
  it("상단 옵션 줄이 선택 명령을 보이는 화면(태블릿)에서는 엄지 막대를 또 띄우지 않는다", () => {
    const props = createProps({ isMobile: true, tool: "select", marqueeIds: ["el-1"] });
    const bar = () => document.querySelector('[data-studio-mobile-selection-actions="true"]');
    const editor = (selectionHost: HTMLDivElement | null) => <DrawingClarityContext.Provider value={{ ...clarity(true), selectionHost }}><StudioMobileEditingDock {...props} /></DrawingClarityContext.Provider>;
    const view = render(editor(null)); expect(bar()).not.toBeNull();
    view.rerender(editor(document.createElement("div"))); expect(bar()).toBeNull();
  });
  it("선택이 있을 때만 뜨는 선택 작업 줄이 문서 빠른 모드 포털 자리를 맡고, 선택이 풀리면 자리도 사라진다", async () => {
    const props = createProps({ isMobile: true, tool: "select", marqueeIds: ["el-1"] }), view = render(surface(props));
    const row = await screen.findByRole("toolbar", { name: "선택 항목 빠른 작업" });
    const slot = document.getElementById("studio-document-quick-mode-slot");
    expect(slot && row.contains(slot)).toBe(true);
    expect(document.querySelectorAll("#studio-document-quick-mode-slot")).toHaveLength(1);
    view.rerender(surface({ ...props, marqueeIds: [] }));
    expect(screen.queryByRole("toolbar", { name: "선택 항목 빠른 작업" })).toBeNull();
    expect(document.getElementById("studio-document-quick-mode-slot")).toBeNull();
    // 간단한 표시가 아니면 데스크톱식 상단 행이 그 자리를 갖고 있어 독은 같은 id를 만들지 않는다.
    view.rerender(surface(props, false));
    expect(screen.getByRole("toolbar", { name: "선택 항목 빠른 작업" })).toBeTruthy();
    expect(document.getElementById("studio-document-quick-mode-slot")).toBeNull();
  });
  it("색 칸의 주 색 칩은 어두운 먹색이어도 독 위에서 보이도록 글자색 테두리를 두른다", () => {
    render(surface(createProps({ isMobile: true, color: "#111111" })));
    const chip = screen.getByRole("button", { name: "브러시 색상" }).querySelector<HTMLElement>('[data-studio-dock-primary-chip="true"]');
    expect(chip?.style.backgroundColor).toBe("rgb(17, 17, 17)");
    // 바깥 링: 독 바탕색(--color-panel) 2px 틈 + 보조 글자색(--color-fg-2) 링. 먹색 칩도 독과 갈라지고, 주·보조 칩이 겹친 곳도 틈으로 나뉜다.
    // 옅은 선(line-strong)은 3:1을 넘지 못한다.
    expect(chip?.className).toContain("shadow-[0_0_0_2px_var(--color-panel),0_0_0_3.5px_var(--color-fg-2)]");
    expect(chip?.className).not.toContain("line-strong");
  });
  it("펜일 때 색 창에서 투명색으로 칠하기를 켜고, 창을 닫아도 색 칸 무늬로 켜진 것을 알 수 있다", () => {
    const view = render(surface(createProps({ isMobile: true, tool: "draw", drawMode: "pen" })));
    const color = screen.getByRole("button", { name: "브러시 색상" }), mark = () => color.querySelector("[data-studio-transparent-color-chip]");
    fireEvent.click(color); expect(mark()).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "투명색으로 칠하기" })); expect(isStudioTransparentColorActive()).toBe(true);
    fireEvent.click(color); expect(mark()).not.toBeNull();
    fireEvent.click(color); fireEvent.click(screen.getByRole("button", { name: "투명색으로 칠하기" }));
    expect(isStudioTransparentColorActive()).toBe(false); expect(mark()).toBeNull();
    view.rerender(surface(createProps({ isMobile: true, tool: "draw", drawMode: "eraser" })));
    expect(screen.queryByRole("button", { name: "투명색으로 칠하기", hidden: true })).toBeNull();
  });
  it("명료한 표시에서도 첫 펜 선택과 재탭 설정의 원래 차이를 유지한다", () => {
    const props = createProps({ isMobile: true, tool: "select", drawMode: "pen" }), view = render(surface(props)); fireEvent.click(screen.getByRole("button", { name: "펜" }));
    expect(props.stableHandlers.activateCanvasTool).toHaveBeenCalledExactlyOnceWith("draw", "pen");
    vi.mocked(props.setMobileSheet).mockClear(); view.rerender(surface({ ...props, tool: "draw" })); fireEvent.click(screen.getByRole("button", { name: "펜" }));
    expect(props.stableHandlers.activateCanvasTool).toHaveBeenCalledTimes(1); const update = vi.mocked(props.setMobileSheet).mock.calls[0]?.[0];
    expect(typeof update).toBe("function"); if (typeof update !== "function") throw new Error("원래 재탭 설정 명령 누락"); expect(update(null)).toBe("draw");
  });
});

// The controls are exercised above with synthetic handlers. Keep the live editor
// projections connected as well so those tests cannot pass with an inert host.
it("connects mobile guards and menu import feedback to both live brush panels", () => {
  const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
  const options = read("./cuttoon-editor/slices/useOptionsBarsSlice.ts");
  const view = read("./cuttoon-editor/slices/useEditorSurfaceRenderSlice.tsx");
  const inspector = read("./studio-cuttoon-editor/StudioCuttoonEditorInspectorColumn.tsx");
  expect(options).toContain("hasActiveDrawingPointerSession: () => forwardSlots.hasActiveDrawingPointerSession()");
  expect(view).toContain("handleBrushPackImportFromMenu, brushImportFeedback,");
  expect(view).toContain("brushDynamics, brushImportFeedback, brushManagerSheetRef");
  expect(inspector).toContain("selectionLocked={mobileSelectionLocked} selectionReorderLocked={studioOptionsBarsSelectionModel.locked}");
  const providerStart = inspector.indexOf("<StudioBrushImportFeedbackContext.Provider value={s.brushImportFeedback}>");
  const providerEnd = inspector.indexOf("</StudioBrushImportFeedbackContext.Provider>");
  for (const panel of ["<LazyStudioInspectorAside", "<StudioMobileEditingDock"]) {
    expect(inspector.indexOf(panel)).toBeGreaterThan(providerStart);
    expect(inspector.indexOf(panel)).toBeLessThan(providerEnd);
  }
  expect(providerStart).toBeGreaterThan(-1);
});
