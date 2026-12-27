import {
  AlertTriangle,
  CheckCircle2,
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
  lazy,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type MouseEvent,
} from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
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
import type { StudioSurfaceRect } from "../studio-oncanvas-command-surfaces";
import type { StudioQuickActionId } from "../studio-quick-actions";
import {
  getStudioReliabilityStatusSnapshot,
  subscribeStudioReliabilityStatus,
} from "../studio-reliability-status-store";
import { useStudioDocumentLayout } from "../studio-router/studio-document-layout-context";
import {
  DEFAULT_STUDIO_CANVAS_FOCUS_MODE,
  STUDIO_CANVAS_FOCUS_CORE_ACTIONS,
  STUDIO_CANVAS_FOCUS_MODE_STORAGE_KEY,
  isStudio2dCanvasFocusWorkspace,
  normalizeStudioCanvasFocusMode,
  readStudioCanvasFocusMode,
  setStudioCanvasFocusMode,
  useStudioCanvasFocusMode,
  writeStudioCanvasFocusMode,
  type StudioCanvasFocusCoreActionId,
  type StudioCanvasFocusMode,
} from "./studio-canvas-focus-mode";
import type {
  StudioFocusQuickBubbleVariant,
  StudioFocusQuickPaletteSection,
} from "./studio-focus-quick-controls-bridge";

type StudioCanvasFocusSaveState = "saved" | "saving" | "attention";
type StudioCanvasFocusActiveTool = "pen" | "eraser" | "other";

const LazyStudioFocusQuickPalette = lazy(() =>
  import("./StudioFocusQuickPalette").then((module) => ({
    default: module.StudioFocusQuickPalette,
  })),
);

interface StudioCanvasFocusBarProps {
  readonly activeTool?: StudioCanvasFocusActiveTool;
  readonly bubbleOpen?: boolean;
  readonly undoDisabled?: boolean;
  readonly saveState?: StudioCanvasFocusSaveState;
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
}

const FOCUS_ACTION_BTN_BASE = cn(
  "inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center gap-1.5 rounded-lg border px-0 sm:px-2.5",
  "text-xs font-semibold whitespace-nowrap [word-break:keep-all] tabular-nums",
  "transition-colors duration-150 motion-reduce:transition-none",
  "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
  "disabled:cursor-not-allowed disabled:opacity-45",
);

/**
 * 집중 캔버스 기본 모드용 단일 44px 상단 바.
 * 핵심 동작 6종(펜·지우개·말풍선·실행취소·보관 상태·내보내기)과 '모든 도구 보기' 1클릭 전환만 노출해
 * 캔버스 가시 면적을 90% 이상으로 유지한다.
 */
export function StudioCanvasFocusBar({
  activeTool = "pen",
  bubbleOpen = false,
  undoDisabled = false,
  saveState = "saved",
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
}: StudioCanvasFocusBarProps) {
  const bt = useBilingual("studio.canvasFocus");
  const paletteId = useId();
  const penBtnRef = useRef<HTMLButtonElement>(null);
  const bubbleBtnRef = useRef<HTMLButtonElement>(null);
  const lastPaletteTriggerRef = useRef<StudioFocusQuickPaletteSection>("ink");
  const [paletteSection, setPaletteSection] = useState<StudioFocusQuickPaletteSection | null>(null);
  const [activeColor, setActiveColor] = useState("#16100c");
  const [activeStrokeWidth, setActiveStrokeWidth] = useState(6);
  const [activeBubbleVariant, setActiveBubbleVariant] = useState<StudioFocusQuickBubbleVariant>("speech");

  const closePaletteAndRestoreFocus = useCallback(() => {
    setPaletteSection(null);
    const trigger = lastPaletteTriggerRef.current === "bubble" ? bubbleBtnRef.current : penBtnRef.current;
    trigger?.focus({ preventScroll: true });
  }, []);

  const openPalette = useCallback((section: StudioFocusQuickPaletteSection) => {
    lastPaletteTriggerRef.current = section;
    setPaletteSection((prev) => (prev === section ? null : section));
  }, []);

  const handlePenClick = () => {
    if (activeTool === "pen") openPalette("ink");
    else setPaletteSection(null);
    onPen();
  };

  const handlePenContextMenu = (event: MouseEvent<HTMLButtonElement>) => {
    event.preventDefault();
    openPalette("ink");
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
      : bt("보관됨", "Saved");
  const saveStatusHeading = bt("보관 상태", "Save status");
  const showAllToolsLabel = bt("모든 도구 보기", "Show all tools");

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
            <PenTool size={16} aria-hidden="true" />
            <span className="hidden md:inline">{label}</span>
          </button>
        );
      }
      case "eraser": {
        const active = activeTool === "eraser";
        const label = bt("지우개", "Eraser");
        return (
          <button
            key={actionId}
            type="button"
            data-studio-focus-action="eraser"
            aria-label={label}
            aria-pressed={active}
            onClick={() => {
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
            <Eraser size={16} aria-hidden="true" />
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
            <MessageCircle size={16} aria-hidden="true" />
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
            <Undo2 size={16} aria-hidden="true" />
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
                : saveState === "saving"
                  ? "text-fg-2"
                  : "text-fg",
            )}
          >
            {saveState === "attention" ? (
              <AlertTriangle size={15} className="shrink-0 text-warn" aria-hidden="true" />
            ) : saveState === "saving" ? (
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
            <Download size={15} aria-hidden="true" />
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
        data-studio-single-bar-height="44"
        data-studio-focus-core-count={STUDIO_CANVAS_FOCUS_CORE_ACTIONS.length}
        className={cn(
          "flex h-11 min-h-11 max-h-11 w-full min-w-0 items-center justify-between gap-1 sm:gap-1.5",
          "overflow-x-auto overscroll-x-contain border-b border-line bg-panel px-1.5 sm:px-2 text-fg",
          "[scrollbar-width:none] [&::-webkit-scrollbar]:hidden print:hidden",
          pinned && "fixed inset-x-0 top-0 z-[55]",
        )}
      >
        <div
          role="toolbar"
          aria-label={bt("핵심 작화 도구", "Core drawing tools")}
          className="flex min-w-0 shrink-0 items-center gap-1"
        >
          {STUDIO_CANVAS_FOCUS_CORE_ACTIONS.slice(0, 4).map(renderCoreAction)}
        </div>

        <div className="flex min-w-0 shrink-0 items-center gap-1 sm:gap-1.5">
          {STUDIO_CANVAS_FOCUS_CORE_ACTIONS.slice(4).map(renderCoreAction)}
          <button
            type="button"
            data-studio-canvas-focus-toggle="show-all-tools"
            aria-label={showAllToolsLabel}
            onClick={() => {
              setPaletteSection(null);
              onShowAllTools();
            }}
            className={cn(
              FOCUS_ACTION_BTN_BASE,
              "border-line bg-card text-fg hover:border-line-strong hover:bg-raised",
            )}
          >
            <PanelTopOpen size={15} aria-hidden="true" />
            <span className="hidden sm:inline">{showAllToolsLabel}</span>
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
            onRequestBubbleMenu={onBubble}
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

function rectFromElement(element: Element | null): StudioSurfaceRect | null {
  if (!element) return null;
  const rect = element.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return null;
  return { left: rect.left, top: rect.top, width: rect.width, height: rect.height };
}

function readSelectionSnapshot(): {
  readonly count: number;
  readonly kind: StudioSelectionKind;
} {
  if (typeof document === "undefined") return { count: 0, kind: "object" };
  const lane = document.querySelector<HTMLElement>(
    '[data-studio-selection-command-lane="true"], [data-studio-select-options="true"]',
  );
  if (!lane) return { count: 0, kind: "object" };
  const text = lane.textContent ?? "";
  const match = /(\d+)\s*(?:개\s*선택|selected)/iu.exec(text);
  const count = match ? Number(match[1]) : 0;
  if (!Number.isFinite(count) || count <= 0) return { count: 0, kind: "object" };
  if (/말풍선|bubble|대사/iu.test(text)) return { count, kind: "bubble" };
  if (/획|stroke|펜/iu.test(text)) return { count, kind: "stroke" };
  return { count, kind: "object" };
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
  const reliability = useSyncExternalStore(
    subscribeStudioReliabilityStatus,
    getStudioReliabilityStatusSnapshot,
    getStudioReliabilityStatusSnapshot,
  );
  const [activeTool, setActiveTool] = useState<StudioCanvasFocusActiveTool>("pen");
  const [bubbleOpen, setBubbleOpen] = useState(false);
  const [selectionState, setSelectionState] = useState<{
    readonly count: number;
    readonly kind: StudioSelectionKind;
  }>({ count: 0, kind: "object" });
  const [saveDotState, setSaveDotState] = useState<string | null>(null);
  useEffect(() => {
    if (typeof document === "undefined") return undefined;
    const read = () => setSaveDotState(document.querySelector(".studio-drawing-save-dot")?.getAttribute("data-state") ?? null);
    read();
    const observer = new MutationObserver(read);
    observer.observe(document.documentElement, { subtree: true, attributes: true, attributeFilter: ["data-state"], childList: true });
    return () => observer.disconnect();
  }, []);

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
      const next = readSelectionSnapshot();
      setSelectionState((prev) =>
        prev.count === next.count && prev.kind === next.kind ? prev : next,
      );
    };
    syncSelection();
    const observer = typeof MutationObserver === "function"
      ? new MutationObserver(syncSelection)
      : null;
    const editor = document.querySelector<HTMLElement>('[data-studio-editor="true"]');
    if (editor && observer) {
      observer.observe(editor, { childList: true, subtree: true, characterData: true });
    }
    return () => observer?.disconnect();
  }, [focusEligible, isFocusMode]);

  const handlePen = useCallback(() => {
    setActiveTool("pen");
    setBubbleOpen(false);
    const binding = bindings.get("tool.pen");
    if (binding && !binding.disabled) {
      binding.execute();
      return;
    }
    clickFirstMatchingSelector([
      '[data-studio-rail-tool-id="pen"]',
      '[data-studio-primary-action="draw"]',
    ]);
  }, [bindings]);

  const handleEraser = useCallback(() => {
    setActiveTool("eraser");
    setBubbleOpen(false);
    const binding = bindings.get("tool.eraser");
    if (binding && !binding.disabled) {
      binding.execute();
      return;
    }
    clickFirstMatchingSelector(['[data-studio-rail-tool-id="eraser"]']);
  }, [bindings]);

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
  }, [setMode]);

  const selectionHandlers: StudioSelectionContextBarHandlers = {
    onQuickAction: (action: StudioQuickActionId) => {
      if (action === "properties") {
        setMode("full-tools");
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
    getSelectionRect: () => {
      if (typeof document === "undefined") return null;
      return rectFromElement(document.querySelector('[data-studio-selection-bounds="true"]'))
        ?? rectFromElement(document.querySelector('[data-studio-selection-command-lane="true"]'))
        ?? rectFromElement(document.querySelector("[data-studio-canvas-viewport]"));
    },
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
        onClick={() => setMode("focus")}
        className={cn(
          "fixed bottom-[calc(max(var(--studio-canvas-bottom-inset,4.5rem),var(--studio-mobile-dock-measured-height,4rem))+0.5rem)] left-2 z-[62] lg:hidden print:hidden",
          "inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-full border border-line bg-card px-3",
          "text-xs font-semibold text-fg whitespace-nowrap [word-break:keep-all] shadow-[var(--elevation-2)]",
          "transition-colors duration-150 motion-reduce:transition-none hover:border-line-strong hover:bg-raised",
          "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
        )}
      >
        <Focus size={15} aria-hidden="true" />
        <span>{focusLabel}</span>
      </button>
    );
  }

  const undoBinding = bindings.get("edit.undo");
  const undoDisabled = undoBinding ? undoBinding.disabled : false;
  const hasAttention = reliability.save?.level === "failed"
    || reliability.save?.level === "degraded"
    || reliability.storage?.level === "failed"
    || reliability.storage?.level === "degraded";
  const saveState: StudioCanvasFocusSaveState = hasAttention || saveDotState === "problem" || saveDotState === "pending"
    ? "attention"
    : saveDotState === "saving"
      ? "saving"
      : "saved";

  return (
    <>
      <StudioCanvasFocusBar
        pinned
        activeTool={activeTool}
        bubbleOpen={bubbleOpen}
        undoDisabled={undoDisabled}
        saveState={saveState}
        onPen={handlePen}
        onEraser={handleEraser}
        onBubble={handleBubble}
        onUndo={handleUndo}
        onOpenSaveStatus={handleOpenSaveStatus}
        onExport={handleExport}
        onShowAllTools={handleShowAllTools}
      />
      <StudioSelectionContextBar
        visible={selectionState.count > 0}
        selectionCount={selectionState.count}
        selectionKind={selectionState.kind}
        compactCoreOnly
        readOnly={false}
        canDelete
        stableHandlers={selectionHandlers}
      />
    </>
  );
}
