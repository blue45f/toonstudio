import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  Clock,
  Download,
  Eraser,
  Focus,
  MessageCircle,
  PanelTopOpen,
  PenTool,
  Undo2,
} from "lucide-react";
import {
  Suspense,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type MouseEvent,
} from "react";

import { ActionIcon } from "@/shared/components/icons/ActionIcon";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { lazyRetry } from "@/shared/lib/lazy-retry";
import { cn } from "@/shared/lib/utils";

import {
  getStudioCommandExecutionBindings,
  subscribeStudioCommandExecutionBindings,
} from "../hardware/command-execution-registry";
import {
  StudioSelectionContextBar,
  type StudioSelectionAlignMode,
  type StudioSelectionContextBarHandlers,
  type StudioSelectionKind,
  type StudioSelectionReorderDirection,
} from "../selection/StudioSelectionContextBar";
import type { CvdMode } from "../studio-color-vision-model";
import type { StudioQuickActionId } from "../studio-quick-actions";
import { useStudioDocumentLayout } from "../studio-router/studio-document-layout-context";
import { focusToolIndicator } from "./studio-focus-tool-indicators";
import type { StudioSaveSyncSignalStore } from "../workspace/save-sync-signals";
import { StudioCanvasQuickProofPopover } from "./StudioCanvasQuickProofPopover";
import {
  DEFAULT_STUDIO_CANVAS_FOCUS_MODE,
  STUDIO_CANVAS_FOCUS_CORE_ACTIONS,
  STUDIO_CANVAS_FOCUS_MODE_STORAGE_KEY,
  hasMenubarFocusBarOwner,
  isStudio2dCanvasFocusWorkspace,
  normalizeStudioCanvasFocusMode,
  readStudioCanvasFocusMode,
  setStudioCanvasFocusMode,
  subscribeMenubarFocusBarOwner,
  useStudioCanvasFocusMode,
  writeStudioCanvasFocusMode,
  type StudioCanvasFocusCoreActionId,
  type StudioCanvasFocusMode,
} from "./studio-canvas-focus-mode";
import {
  getStudioFocusQuickControlsSnapshot,
  subscribeStudioFocusQuickControls,
  type StudioCanvasFocusActiveTool,
  type StudioFocusQuickBubbleVariant,
  type StudioFocusQuickPaletteSection,
} from "./studio-focus-quick-controls-bridge";
import {
  readFocusCanvasSelectionSnapshot,
  readSelectionRectFromCanvas,
  rectFromElement,
  SELECTION_BOUNDS_MUTATION_ATTRIBUTES,
  syncUiDensityFromFocusMode,
  useStudioFocusBarSaveState,
  type StudioCanvasFocusSaveState,
} from "./studio-canvas-focus-save-state";

export type { StudioCanvasFocusSaveState };

const LazyStudioFocusQuickPalette = lazyRetry(
  () => import("./StudioFocusQuickPalette").then((module) => ({ default: module.StudioFocusQuickPalette })),
  "StudioFocusQuickPalette",
);

interface StudioCanvasFocusBarProps {
  readonly activeTool?: StudioCanvasFocusActiveTool;
  readonly penDisabled?: boolean;
  readonly eraserDisabled?: boolean;
  readonly bubbleOpen?: boolean;
  readonly undoDisabled?: boolean;
  readonly saveState?: StudioCanvasFocusSaveState;
  readonly resolveLiveSaveState?: boolean;
  readonly saving?: boolean;
  readonly saveSyncStore?: StudioSaveSyncSignalStore;
  readonly exporting?: boolean;
  readonly pinned?: boolean;
  readonly onPen: () => void;
  readonly onEraser: () => void;
  readonly onBubble: () => void;
  readonly onUndo: () => void;
  readonly onOpenSaveStatus: () => void;
  readonly onExport: () => void;
  readonly onShowAllTools: () => void;
  readonly onSelectColor?: (hex: string) => void;
  readonly onSelectStrokeWidth?: (width: number) => void;
  readonly onSelectBubbleVariant?: (variant: StudioFocusQuickBubbleVariant) => void;
  readonly isOffline?: boolean;
  readonly flippedHorizontal?: boolean;
  readonly rotationDegrees?: number;
  readonly colorVisionMode?: CvdMode;
  readonly onToggleFlipHorizontal?: () => void;
  readonly onResetRotation?: () => void;
  readonly onChangeColorVisionMode?: (mode: CvdMode) => void;
}

const FOCUS_ACTION_BTN_BASE = cn(
  "inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center gap-1.5 rounded-lg border px-0 sm:px-2.5",
  "text-xs font-semibold whitespace-nowrap [word-break:keep-all] tabular-nums",
  "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
  "disabled:cursor-not-allowed disabled:border-dashed disabled:border-line disabled:bg-raised disabled:text-(--color-disabled-fg)",
);

/**
 * 집중 캔버스 기본 모드용 단일 44px 상단 바.
 * 핵심 동작 6종(펜·지우개·말풍선·실행취소·보관 상태·내보내기)과 '모든 도구 보기' 1클릭 전환만 노출해
 * 캔버스 가시 면적을 90% 이상으로 유지한다.
 */
export function StudioCanvasFocusBar({
  activeTool: fallbackTool,
  penDisabled = false,
  eraserDisabled = false,
  bubbleOpen = false,
  undoDisabled = false,
  saveState: explicitSaveState,
  resolveLiveSaveState = false,
  saving = false,
  saveSyncStore,
  exporting = false,
  pinned = false,
  onPen,
  onEraser,
  onBubble,
  onUndo,
  onOpenSaveStatus,
  onExport,
  onShowAllTools,
  onSelectColor,
  onSelectStrokeWidth,
  onSelectBubbleVariant,
  isOffline,
  flippedHorizontal,
  rotationDegrees,
  colorVisionMode,
  onToggleFlipHorizontal,
  onResetRotation,
  onChangeColorVisionMode,
}: StudioCanvasFocusBarProps) {
  const bt = useBilingual("studio.canvasFocus");
  const drawingTools = useSyncExternalStore(
    subscribeStudioFocusQuickControls,
    getStudioFocusQuickControlsSnapshot,
    () => null,
  )?.drawingTools;
  const activeTool = drawingTools?.activeTool ?? fallbackTool;
  const liveSaveState = useStudioFocusBarSaveState({
    saving,
    saveSyncStore,
    enabled: explicitSaveState === undefined && resolveLiveSaveState,
  });
  const saveState = explicitSaveState ?? (resolveLiveSaveState ? liveSaveState : "saved");
  const paletteId = useId();
  const penBtnRef = useRef<HTMLButtonElement>(null);
  const eraserBtnRef = useRef<HTMLButtonElement>(null);
  const bubbleBtnRef = useRef<HTMLButtonElement>(null);
  const lastPaletteTriggerRef = useRef<StudioFocusQuickPaletteSection>("ink");
  const [paletteSection, setPaletteSection] = useState<StudioFocusQuickPaletteSection | null>(null);
  const [activeColor, setActiveColor] = useState("#16100c");
  const [activeStrokeWidth, setActiveStrokeWidth] = useState(6);
  const [activeBubbleVariant, setActiveBubbleVariant] = useState<StudioFocusQuickBubbleVariant>("speech");

  useLayoutEffect(() => {
    setPaletteSection(section => {
      if (section === "ink" && (activeTool !== "pen" || penDisabled || drawingTools?.blocked)) return null;
      if (section === "eraser" && (activeTool !== "eraser" || eraserDisabled || !drawingTools?.eraser || drawingTools.blocked)) return null;
      return section;
    });
  }, [activeTool, penDisabled, eraserDisabled, drawingTools?.blocked, drawingTools?.eraser]);

  const closePaletteAndRestoreFocus = useCallback(() => {
    setPaletteSection(null);
    const trigger = { ink: penBtnRef, bubble: bubbleBtnRef, eraser: eraserBtnRef }[lastPaletteTriggerRef.current].current;
    trigger?.focus({ preventScroll: true });
  }, []);

  const openPalette = useCallback((section: StudioFocusQuickPaletteSection) => {
    lastPaletteTriggerRef.current = section;
    setPaletteSection((prev) => (prev === section ? null : section));
  }, []);

  const handlePenClick = () => {
    if (activeTool === "pen" || activeTool === undefined) openPalette("ink");
    else setPaletteSection(null);
    onPen();
  };

  const handlePenContextMenu = (event: MouseEvent<HTMLButtonElement>) => {
    event.preventDefault();
    if (!penDisabled && !drawingTools?.blocked) openPalette("ink");
  };

  const handleBubbleClick = () => {
    if (bubbleOpen) openPalette("bubble");
    else setPaletteSection(null);
    onBubble();
  };

  const handleBubbleContextMenu = (event: MouseEvent<HTMLButtonElement>) => {
    event.preventDefault();
    openPalette("bubble");
  };

  const saveLabel = saveState === "attention"
    ? bt("보관 확인", "Check save")
    : saveState === "saving"
      ? bt("보관 중", "Saving")
      : saveState === "unsaved"
        ? bt("저장 전", "Not saved yet")
        : bt("보관됨", "Saved");
  const saveStatusHeading = bt("보관 상태", "Save status");
  const showAllToolsLabel = bt("모든 도구 보기", "Show all tools");
  const indicator = focusToolIndicator(activeTool);
  const currentLabel = indicator && bt(indicator[1], indicator[2]);

  const renderCoreAction = (actionId: StudioCanvasFocusCoreActionId) => {
    switch (actionId) {
      case "pen": {
        const active = activeTool === "pen";
        const expanded = paletteSection === "ink";
        const label = bt("펜", "Pen");
        return (
          <button
            key={actionId}
            ref={penBtnRef}
            type="button"
            data-studio-focus-action="pen"
            disabled={penDisabled || drawingTools?.blocked}
            aria-label={label}
            aria-pressed={active}
            aria-haspopup="dialog"
            aria-expanded={expanded}
            aria-controls={expanded ? paletteId : undefined}
            onClick={handlePenClick}
            onContextMenu={handlePenContextMenu}
            className={cn(
              FOCUS_ACTION_BTN_BASE,
              active
                ? "border-accent bg-accent-soft text-accent"
                : "border-transparent bg-transparent text-fg-2 hover:border-line hover:bg-raised hover:text-fg",
            )}
          >
            <ActionIcon icon={PenTool} size={20} />
            <span className="hidden md:inline">{label}</span>
          </button>
        );
      }
      case "eraser": {
        const active = activeTool === "eraser";
        const ranges = active ? drawingTools?.eraser : undefined;
        const label = ranges?.intersection ? bt("교점 지우개", "Vector eraser") : bt("지우개", "Eraser");
        return (
          <button
            key={actionId}
            ref={eraserBtnRef}
            type="button"
            data-studio-focus-action="eraser"
            disabled={eraserDisabled || drawingTools?.blocked}
            aria-label={label}
            title={ranges ? bt("다시 눌러 지울 범위 선택", "Tap again to choose the erasing range") : label}
            aria-haspopup={ranges ? "dialog" : undefined}
            aria-expanded={ranges ? paletteSection === "eraser" : undefined}
            aria-controls={paletteSection === "eraser" ? paletteId : undefined}
            aria-pressed={active}
            onClick={() => {
              if (ranges) return openPalette("eraser");
              setPaletteSection(null);
              onEraser();
            }}
            className={cn(
              FOCUS_ACTION_BTN_BASE,
              active
                ? "border-accent bg-accent-soft text-accent"
                : "border-transparent bg-transparent text-fg-2 hover:border-line hover:bg-raised hover:text-fg",
            )}
          >
            <ActionIcon icon={Eraser} glyph={ranges?.intersection ? "scissors" : "eraser"} size={20} />
            <span className="hidden md:inline">{label}</span>
          </button>
        );
      }
      case "bubble": {
        const expanded = paletteSection === "bubble";
        const label = bt("말풍선", "Bubble");
        return (
          <button
            key={actionId}
            ref={bubbleBtnRef}
            type="button"
            data-studio-focus-action="bubble"
            aria-label={label}
            aria-pressed={bubbleOpen}
            aria-haspopup="dialog"
            aria-expanded={expanded}
            aria-controls={expanded ? paletteId : undefined}
            onClick={handleBubbleClick}
            onContextMenu={handleBubbleContextMenu}
            className={cn(
              FOCUS_ACTION_BTN_BASE,
              bubbleOpen
                ? "border-accent bg-accent-soft text-accent"
                : "border-transparent bg-transparent text-fg-2 hover:border-line hover:bg-raised hover:text-fg",
            )}
          >
            <ActionIcon icon={MessageCircle} glyph="bubble" size={20} />
            <span className="hidden md:inline">{label}</span>
          </button>
        );
      }
      case "undo": {
        const label = bt("실행취소", "Undo");
        return (
          <button
            key={actionId}
            type="button"
            data-studio-focus-action="undo"
            aria-label={label}
            disabled={undoDisabled}
            onClick={() => {
              setPaletteSection(null);
              onUndo();
            }}
            className={cn(
              FOCUS_ACTION_BTN_BASE,
              "border-transparent bg-transparent text-fg-2 hover:border-line hover:bg-raised hover:text-fg",
            )}
          >
            <ActionIcon icon={Undo2} size={20} />
            <span className="hidden md:inline">{label}</span>
          </button>
        );
      }
      case "save-status":
        return (
          <button
            key={actionId}
            type="button"
            data-studio-focus-action="save-status"
            data-studio-focus-save-state={saveState}
            aria-label={`${saveStatusHeading}: ${saveLabel}`}
            onClick={() => {
              setPaletteSection(null);
              onOpenSaveStatus();
            }}
            className={cn(
              FOCUS_ACTION_BTN_BASE,
              "border-line bg-card hover:bg-raised",
              saveState === "attention"
                ? "border-warn/60 text-warn"
                : saveState === "saving" || saveState === "unsaved"
                  ? "text-fg-2"
                  : "text-fg",
            )}
          >
            {saveState === "attention" ? (
              <AlertTriangle size={15} className="shrink-0 text-warn" aria-hidden="true" />
            ) : saveState === "saving" || saveState === "unsaved" ? (
              <Clock size={15} className="shrink-0 text-fg-2" aria-hidden="true" />
            ) : (
              <CheckCircle2 size={15} className="shrink-0 text-good" aria-hidden="true" />
            )}
            <span className="hidden sm:inline">{saveLabel}</span>
          </button>
        );
      case "export": {
        const label = bt("내보내기", "Export");
        return (
          <button
            key={actionId}
            type="button"
            data-studio-focus-action="export"
            aria-label={label}
            disabled={exporting}
            onClick={() => {
              setPaletteSection(null);
              onExport();
            }}
            className={cn(
              FOCUS_ACTION_BTN_BASE,
              "border-accent bg-accent text-on-accent hover:bg-accent/90",
            )}
          >
            <ActionIcon icon={Download} glyph="export" size={20} />
            <span className="hidden sm:inline">{label}</span>
          </button>
        );
      }
    }
  };

  return (
    <>
      <header
        role="region"
        aria-label={bt("집중 캔버스 도구 모음", "Focus canvas toolbar")}
        data-studio-canvas-focus-bar="true"
        data-studio-focus-pinned={pinned || undefined}
        data-studio-single-bar-height="44"
        data-studio-focus-core-count={STUDIO_CANVAS_FOCUS_CORE_ACTIONS.length}
        className={cn(
          "flex h-11 min-h-11 max-h-11 w-full min-w-0 items-center justify-between gap-0.5 sm:gap-1.5",
          "overflow-x-auto overscroll-x-contain border-b border-line bg-panel px-1 sm:px-2 text-fg",
          "[scrollbar-width:none] [&::-webkit-scrollbar]:hidden print:hidden",
          pinned && "fixed inset-x-0 top-0 z-[55]",
        )}
      >
        <div
          role="toolbar"
          aria-label={bt("핵심 작화 도구", "Core drawing tools")}
          className="flex min-w-0 shrink-0 items-center gap-0.5 sm:gap-1"
        >
          {STUDIO_CANVAS_FOCUS_CORE_ACTIONS.slice(0, 4).map(renderCoreAction)}
        </div>

        <div className="flex min-w-0 shrink-0 items-center gap-0.5 sm:gap-1.5">
          <StudioCanvasQuickProofPopover
            saveState={saveState}
            saving={saving}
            saveSyncStore={saveSyncStore}
            isOffline={isOffline}
            flippedHorizontal={flippedHorizontal}
            rotationDegrees={rotationDegrees}
            colorVisionMode={colorVisionMode}
            onToggleFlipHorizontal={onToggleFlipHorizontal}
            onResetRotation={onResetRotation}
            onChangeColorVisionMode={onChangeColorVisionMode}
            onOpenChange={(nextOpen) => {
              if (nextOpen) setPaletteSection(null);
            }}
          />
          {STUDIO_CANVAS_FOCUS_CORE_ACTIONS.slice(4).map(renderCoreAction)}
          <button
            type="button"
            data-studio-canvas-focus-toggle="show-all-tools"
            data-studio-focus-current={indicator ? activeTool : undefined}
            aria-label={currentLabel ? `${currentLabel} · ${showAllToolsLabel}` : showAllToolsLabel}
            title={currentLabel ? `${currentLabel} · ${showAllToolsLabel}` : showAllToolsLabel}
            onClick={() => {
              setPaletteSection(null);
              onShowAllTools();
            }}
            className={cn(
              FOCUS_ACTION_BTN_BASE,
              indicator ? "border-accent bg-accent-soft text-accent" : "border-line bg-card text-fg hover:border-line-strong hover:bg-raised",
            )}
          >
            <ActionIcon icon={PanelTopOpen} glyph={indicator?.[0] ?? "all-menu"} size={20} />
            <span className="hidden sm:inline">{currentLabel ?? showAllToolsLabel}</span>
            {indicator ? <ChevronDown aria-hidden="true" size={13} className="hidden shrink-0 sm:block" /> : null}
          </button>
        </div>
      </header>
      {paletteSection ? (
        <Suspense fallback={null}>
          <LazyStudioFocusQuickPalette
            id={paletteId}
            section={paletteSection}
            activeColor={activeColor}
            activeStrokeWidth={activeStrokeWidth}
            activeBubbleVariant={activeBubbleVariant}
            onEnsurePen={onPen}
            onSelectColor={
              onSelectColor
                ? (hex) => {
                    setActiveColor(hex);
                    onSelectColor(hex);
                  }
                : undefined
            }
            onSelectStrokeWidth={
              onSelectStrokeWidth
                ? (width) => {
                    setActiveStrokeWidth(width);
                    onSelectStrokeWidth(width);
                  }
                : undefined
            }
            onSelectBubbleVariant={
              onSelectBubbleVariant
                ? (variant) => {
                    setActiveBubbleVariant(variant);
                    onSelectBubbleVariant(variant);
                  }
                : undefined
            }
            onClose={closePaletteAndRestoreFocus}
          />
        </Suspense>
      ) : null}
    </>
  );
}

function clickFirstMatchingSelector(selectors: readonly string[]): boolean {
  if (typeof document === "undefined") return false;
  for (const selector of selectors) {
    const button = document.querySelector<HTMLButtonElement>(selector);
    if (button && !button.disabled) {
      button.click();
      return true;
    }
  }
  return false;
}

/**
 * Studio 2D 문서 레이아웃에 마운트되어 기본 집중 캔버스 모드와 선택 맥락 바를 조율한다.
 */
export function StudioCanvasFocusHost() {
  const bt = useBilingual("studio.canvasFocus");
  const layout = useStudioDocumentLayout();
  const focusEligible = isStudio2dCanvasFocusWorkspace(layout.documentWorkspace);
  const { mode, isFocusMode, setMode } = useStudioCanvasFocusMode();
  const bindings = useSyncExternalStore(
    subscribeStudioCommandExecutionBindings,
    getStudioCommandExecutionBindings,
    getStudioCommandExecutionBindings,
  );
  const [bubbleOpen, setBubbleOpen] = useState(false);
  const [selectionState, setSelectionState] = useState<{
    readonly count: number;
    readonly kind: StudioSelectionKind;
  }>({ count: 0, kind: "object" });
  const menubarOwnsFocusBar = useSyncExternalStore(
    subscribeMenubarFocusBarOwner,
    hasMenubarFocusBarOwner,
    () => false,
  );
  const quickOwner = useSyncExternalStore(
    subscribeStudioFocusQuickControls,
    getStudioFocusQuickControlsSnapshot,
    getStudioFocusQuickControlsSnapshot,
  );
  const saveState = useStudioFocusBarSaveState({
    enabled: focusEligible && isFocusMode && !menubarOwnsFocusBar,
  });

  useLayoutEffect(() => {
    if (typeof document === "undefined") return undefined;
    const root = document.documentElement;
    const resolvedMode: StudioCanvasFocusMode = focusEligible
      ? normalizeStudioCanvasFocusMode(mode)
      : "full-tools";
    root.setAttribute("data-studio-canvas-focus-mode", resolvedMode);
    return () => {
      root.removeAttribute("data-studio-canvas-focus-mode");
    };
  }, [focusEligible, mode]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      const storage = window.localStorage;
      const persisted = storage.getItem(STUDIO_CANVAS_FOCUS_MODE_STORAGE_KEY);
      if (persisted !== null) {
        const read = readStudioCanvasFocusMode(storage);
        if (read !== mode) setStudioCanvasFocusMode(read);
      } else if (mode !== DEFAULT_STUDIO_CANVAS_FOCUS_MODE) {
        writeStudioCanvasFocusMode(mode, storage);
      }
    } catch {
      // 저장소 접근 제한 환경에서는 메모리 상태를 유지한다.
    }
  }, [mode]);

  useEffect(() => {
    if (!focusEligible || !isFocusMode || typeof document === "undefined") {
      setSelectionState((prev) => (prev.count === 0 ? prev : { count: 0, kind: "object" }));
      return undefined;
    }
    const syncSelection = () => {
      const next = readFocusCanvasSelectionSnapshot();
      setSelectionState((prev) =>
        prev.count === next.count && prev.kind === next.kind ? prev : next,
      );
    };
    syncSelection();
    const observer = typeof MutationObserver === "function"
      ? new MutationObserver(syncSelection)
      : null;
    const root = document.querySelector<HTMLElement>('[data-studio-editor="true"]')
      ?? document.querySelector<HTMLElement>("[data-studio-canvas-viewport]");
    if (root && observer) {
      observer.observe(root, {
        childList: true,
        subtree: true,
        characterData: true,
        attributes: true,
        attributeFilter: [...SELECTION_BOUNDS_MUTATION_ATTRIBUTES],
      });
    }
    return () => observer?.disconnect();
  }, [focusEligible, isFocusMode]);

  const selectDrawingTool = useCallback((mode: "pen" | "eraser") => {
    const tools = getStudioFocusQuickControlsSnapshot()?.drawingTools;
    const binding = getStudioCommandExecutionBindings().get(`tool.${mode}`);
    if (tools?.blocked || binding?.disabled) return;
    if (binding) binding.execute();
    else if (tools) tools.select(mode);
    else if (!clickFirstMatchingSelector(mode === "pen"
      ? ['[data-studio-rail-tool-id="pen"]', '[data-studio-primary-action="draw"]']
      : ['[data-studio-rail-tool-id="eraser"]'])) return;
    setBubbleOpen(false);
  }, []);

  const handleBubble = useCallback(() => {
    setBubbleOpen((open) => !open);
    const binding = bindings.get("insert.balloon") ?? bindings.get("text.add-balloon");
    if (binding && !binding.disabled) {
      binding.execute();
      return;
    }
    clickFirstMatchingSelector([
      '[data-studio-rail-tool-id="bubble"]',
      '[data-studio-command-bar-command="bubbles"]',
      '[data-studio-menubar-primary="true"] button[aria-label="말풍선"]',
    ]);
  }, [bindings]);

  const handleUndo = useCallback(() => {
    const binding = bindings.get("edit.undo");
    if (binding && !binding.disabled) {
      binding.execute();
      return;
    }
    clickFirstMatchingSelector([
      '[data-studio-command-bar-command="undo"]',
      'button[data-studio-primary-action="undo"]',
      'button[aria-label="실행취소"]',
    ]);
  }, [bindings]);

  const handleOpenSaveStatus = useCallback(() => {
    if (clickFirstMatchingSelector([
      'button[data-studio-drawing-save-summary="true"]',
      'button[data-studio-draft-save-trigger]',
    ])) {
      return;
    }
    const checkpoints = bindings.get("file.checkpoints");
    if (checkpoints && !checkpoints.disabled) checkpoints.execute();
  }, [bindings]);

  const handleExport = useCallback(() => {
    const binding = bindings.get("file.export");
    if (binding && !binding.disabled) {
      binding.execute();
      return;
    }
    clickFirstMatchingSelector([
      '[data-studio-clarity-export-btn="true"]',
      '[data-studio-command-bar-command="export-open"]',
      'button[aria-label="내보내기 옵션"]',
    ]);
  }, [bindings]);

  const handleShowAllTools = useCallback(() => {
    setMode("full-tools");
    syncUiDensityFromFocusMode("simple", true);
  }, [setMode]);

  const resolvedSelectionKind: StudioSelectionKind =
    selectionState.count === 1 && quickOwner?.bubbleInlineState
      ? "bubble"
      : selectionState.kind;

  const selectionHandlers: StudioSelectionContextBarHandlers = {
    onQuickAction: (action: StudioQuickActionId) => {
      if (action === "properties") {
        setMode("full-tools");
        syncUiDensityFromFocusMode("simple", true);
        return;
      }
      const commandMap: Partial<Record<StudioQuickActionId, string>> = {
        duplicate: "edit.duplicate",
        delete: "edit.delete",
        "bring-front": "layer.bring-front",
      };
      const commandId = commandMap[action];
      const binding = commandId ? bindings.get(commandId) : undefined;
      if (binding && !binding.disabled) binding.execute();
    },
    onReorder: (_direction: StudioSelectionReorderDirection) => {
      const binding = bindings.get("layer.bring-front");
      if (binding && !binding.disabled) binding.execute();
    },
    onAlign: (_mode: StudioSelectionAlignMode) => undefined,
    bubbleInlineState: resolvedSelectionKind === "bubble" ? (quickOwner?.bubbleInlineState ?? undefined) : undefined,
    onChangeBubbleInline: resolvedSelectionKind === "bubble" ? quickOwner?.onChangeBubbleInline : undefined,
    getSelectionRect: () => readSelectionRectFromCanvas(),
    getCanvasRect: () => {
      if (typeof document === "undefined") return null;
      return rectFromElement(document.querySelector("[data-studio-canvas-viewport]"));
    },
  };

  if (!focusEligible) return null;

  if (!isFocusMode) {
    const focusLabel = bt("집중 캔버스", "Focus canvas");
    return (
      <button
        type="button"
        data-studio-canvas-focus-return-mobile="true"
        data-studio-canvas-focus-toggle="enter-focus-mobile"
        aria-label={focusLabel}
        onClick={() => {
          setMode("focus");
          syncUiDensityFromFocusMode("focus");
        }}
        className={cn(
          "fixed bottom-[calc(max(var(--studio-canvas-bottom-inset,4.5rem),var(--studio-mobile-dock-measured-height,4rem))+0.5rem)] left-2 z-[62] lg:hidden print:hidden",
          "inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-full border border-line bg-card px-3",
          "text-xs font-semibold text-fg whitespace-nowrap [word-break:keep-all] shadow-[var(--elevation-2)]",
          "transition-colors duration-150 motion-reduce:transition-none hover:border-line-strong hover:bg-raised",
          "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
        )}
      >
        <ActionIcon icon={Focus} size={20} />
        <span>{focusLabel}</span>
      </button>
    );
  }

  const undoBinding = bindings.get("edit.undo");
  const undoDisabled = undoBinding ? undoBinding.disabled : false;

  return (
    <>
      {!menubarOwnsFocusBar ? (
        <StudioCanvasFocusBar
          pinned
          penDisabled={bindings.get("tool.pen")?.disabled}
          eraserDisabled={bindings.get("tool.eraser")?.disabled}
          bubbleOpen={bubbleOpen}
          undoDisabled={undoDisabled}
          saveState={saveState}
          onPen={() => selectDrawingTool("pen")}
          onEraser={() => selectDrawingTool("eraser")}
          onBubble={handleBubble}
          onUndo={handleUndo}
          onOpenSaveStatus={handleOpenSaveStatus}
          onExport={handleExport}
          onShowAllTools={handleShowAllTools}
        />
      ) : null}
      <StudioSelectionContextBar
        visible={selectionState.count > 0}
        selectionCount={selectionState.count}
        selectionKind={resolvedSelectionKind}
        compactCoreOnly
        readOnly={false}
        canDelete
        stableHandlers={selectionHandlers}
      />
    </>
  );
}
