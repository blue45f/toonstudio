import {
  AlignCenter,
  AlignCenterHorizontal,
  AlignCenterVertical,
  AlignEndHorizontal,
  AlignEndVertical,
  AlignHorizontalSpaceAround,
  AlignLeft,
  AlignRight,
  AlignStartHorizontal,
  AlignStartVertical,
  AlignVerticalSpaceAround,
  ArrowDown,
  ArrowDownLeft,
  ArrowDownRight,
  ArrowUp,
  ArrowUpLeft,
  ArrowUpRight,
  BringToFront,
  Check,
  CopyPlus,
  EyeOff,
  ListOrdered,
  MessageSquareText,
  PenLine,
  SlidersHorizontal,
  Trash2,
  type LucideIcon,
} from "lucide-react";
import { memo, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";

import {
  getStudioFocusQuickControlsSnapshot,
  subscribeStudioFocusQuickControls,
} from "../studio-shell/studio-focus-quick-controls-bridge";

import {
  planStudioSelectionContextBarPlacement,
  studioOnCanvasSafeArea,
  type StudioSurfaceRect,
} from "../studio-oncanvas-command-surfaces";

import type { StudioQuickActionId } from "../studio-quick-actions";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

export type StudioSelectionAlignMode =
  | "left"
  | "hcenter"
  | "right"
  | "top"
  | "vcenter"
  | "bottom"
  | "distributeH"
  | "distributeV";

export type StudioSelectionReorderDirection = "front" | "back" | "forward" | "backward";
export type StudioSelectionKind = "object" | "bubble" | "stroke";
type StudioBubbleInlineTextAlign = "left" | "center" | "right";
export type StudioBubbleTailCorner =
  | "top-left"
  | "top-right"
  | "bottom-left"
  | "bottom-right"
  | "none";

export interface StudioBubbleInlineState {
  readonly text: string;
  readonly fontSize: number;
  readonly textAlign: StudioBubbleInlineTextAlign;
  readonly tail?: "left" | "right" | "none";
  readonly tailDirection?: "top" | "bottom" | "left" | "right";
  readonly tailXRatio?: number;
  readonly tailSupported?: boolean;
}

export type StudioBubbleInlinePatch = Partial<Omit<StudioBubbleInlineState, "tailSupported">>;

function resolveStudioBubbleTailCorner(
  state: Pick<StudioBubbleInlineState, "tail" | "tailDirection" | "tailXRatio">,
): StudioBubbleTailCorner {
  if (state.tail === "none") return "none";
  const tail = state.tail ?? "left";
  const direction = state.tailDirection ?? "bottom";
  const rawRatio = typeof state.tailXRatio === "number" && Number.isFinite(state.tailXRatio)
    ? state.tailXRatio
    : 0.35;
  if (direction === "left" || direction === "right") {
    return `${rawRatio < 0.5 ? "top" : "bottom"}-${direction}`;
  }
  const effectiveX = tail === "right" ? 1 - rawRatio : rawRatio;
  const horizontal = effectiveX > 0.5 || (effectiveX === 0.5 && tail === "right") ? "right" : "left";
  return `${direction}-${horizontal}`;
}

export interface StudioSelectionContextBarHandlers {
  /**
   * Runs the shared quick-action dispatcher — the same entry point the radial
   * menu, the mobile deck and the keyboard use, so 복제/삭제/맨 앞으로/속성 keep
   * exactly one implementation (V5 §15 "명령 일관성 — 중복 구현 금지").
   */
  onQuickAction: (action: StudioQuickActionId) => void;
  onReorder: (direction: StudioSelectionReorderDirection) => void;
  onAlign: (mode: StudioSelectionAlignMode) => void;
  /** Optional contextual action when a speech bubble is selected. */
  onEditBubbleText?: () => void;
  /** Optional inline speech-bubble state and mutation hook for in-place editing. */
  bubbleInlineState?: StudioBubbleInlineState;
  onChangeBubbleInline?: (patch: StudioBubbleInlinePatch) => void;
  /** Optional reading-order overlay toggle for inspecting 1 -> 2 -> 3 bubble gaze flow. */
  bubbleReadingOrderOpen?: boolean;
  onToggleBubbleReadingOrder?: () => void;
  /** Optional contextual action when a drawn stroke is selected. */
  onAdjustStroke?: () => void;
  /** Selection bounding box in client coordinates, or null when unavailable. */
  getSelectionRect: () => StudioSurfaceRect | null;
  /** Canvas host client rect, used to build the safe area. */
  getCanvasRect: () => StudioSurfaceRect | null;
}

export interface StudioSelectionContextBarProps {
  visible: boolean;
  selectionCount: number;
  readOnly: boolean;
  canDelete: boolean;
  selectionKind?: StudioSelectionKind;
  compactCoreOnly?: boolean;
  stableHandlers: StudioSelectionContextBarHandlers;
}

interface BarCommand {
  readonly key: string;
  readonly label: string;
  readonly Icon: LucideIcon;
  readonly run: (handlers: StudioSelectionContextBarHandlers) => void;
  readonly destructive?: boolean;
}

/**
 * 핵심 선택 속성 4종(복제·맨 앞으로·속성·삭제)을 컴팩트 플로팅 필에 배치한다.
 * 집중 캔버스(compactCoreOnly)에서는 이 3~5개 핵심 동작만 노출한다.
 */
const CORE_COMMANDS: readonly BarCommand[] = Object.freeze([
  {
    key: "duplicate",
    label: "복제",
    Icon: CopyPlus,
    run: (handlers) => handlers.onQuickAction("duplicate"),
  },
  {
    key: "bring-front",
    label: "맨 앞으로",
    Icon: BringToFront,
    run: (handlers) => handlers.onQuickAction("bring-front"),
  },
  {
    key: "properties",
    label: "속성",
    Icon: SlidersHorizontal,
    run: (handlers) => handlers.onQuickAction("properties"),
  },
  {
    key: "delete",
    label: "삭제",
    Icon: Trash2,
    destructive: true,
    run: (handlers) => handlers.onQuickAction("delete"),
  },
]);

const STEP_REORDER_COMMANDS: readonly BarCommand[] = Object.freeze([
  {
    key: "forward",
    label: "앞으로",
    Icon: ArrowUp,
    run: (handlers) => handlers.onReorder("forward"),
  },
  {
    key: "backward",
    label: "뒤로",
    Icon: ArrowDown,
    run: (handlers) => handlers.onReorder("backward"),
  },
]);

const ALIGN_COMMANDS: readonly {
  readonly mode: StudioSelectionAlignMode;
  readonly label: string;
  readonly Icon: LucideIcon;
}[] = Object.freeze([
  { mode: "left", label: "왼쪽 정렬", Icon: AlignStartVertical },
  { mode: "hcenter", label: "가로 가운데 정렬", Icon: AlignCenterVertical },
  { mode: "right", label: "오른쪽 정렬", Icon: AlignEndVertical },
  { mode: "top", label: "위 정렬", Icon: AlignStartHorizontal },
  { mode: "vcenter", label: "세로 가운데 정렬", Icon: AlignCenterHorizontal },
  { mode: "bottom", label: "아래 정렬", Icon: AlignEndHorizontal },
  { mode: "distributeH", label: "가로 분배", Icon: AlignHorizontalSpaceAround },
  { mode: "distributeV", label: "세로 분배", Icon: AlignVerticalSpaceAround },
]);

const BUBBLE_SIZE_CHIPS: readonly {
  readonly value: number;
  readonly ko: string;
  readonly en: string;
  readonly sampleClass: string;
}[] = Object.freeze([
  { value: 18, ko: "작게", en: "Small", sampleClass: "text-[11px]" },
  { value: 24, ko: "보통", en: "Normal", sampleClass: "text-xs" },
  { value: 32, ko: "크게", en: "Large", sampleClass: "text-sm" },
  { value: 40, ko: "강조", en: "Bold", sampleClass: "text-base font-bold" },
]);

const BUBBLE_ALIGN_CHIPS: readonly {
  readonly value: StudioBubbleInlineTextAlign;
  readonly ko: string;
  readonly en: string;
  readonly Icon: LucideIcon;
}[] = Object.freeze([
  { value: "left", ko: "왼쪽", en: "Left", Icon: AlignLeft },
  { value: "center", ko: "가운데", en: "Center", Icon: AlignCenter },
  { value: "right", ko: "오른쪽", en: "Right", Icon: AlignRight },
]);

const BUBBLE_TAIL_CHIPS: readonly {
  readonly corner: StudioBubbleTailCorner;
  readonly ko: string;
  readonly en: string;
  readonly Icon: LucideIcon;
  readonly patch: Pick<StudioBubbleInlinePatch, "tail" | "tailDirection" | "tailXRatio">;
}[] = Object.freeze([
  { corner: "top-left", ko: "좌상", en: "Top left", Icon: ArrowUpLeft, patch: { tail: "left", tailDirection: "top", tailXRatio: 0.35 } },
  { corner: "top-right", ko: "우상", en: "Top right", Icon: ArrowUpRight, patch: { tail: "right", tailDirection: "top", tailXRatio: 0.35 } },
  { corner: "bottom-left", ko: "좌하", en: "Bottom left", Icon: ArrowDownLeft, patch: { tail: "left", tailDirection: "bottom", tailXRatio: 0.35 } },
  { corner: "bottom-right", ko: "우하", en: "Bottom right", Icon: ArrowDownRight, patch: { tail: "right", tailDirection: "bottom", tailXRatio: 0.35 } },
  { corner: "none", ko: "꼬리 숨김", en: "Hide tail", Icon: EyeOff, patch: { tail: "none" } },
]);

function viewportRect(): StudioSurfaceRect {
  const visual = globalThis.visualViewport;
  return {
    left: visual?.offsetLeft ?? 0,
    top: visual?.offsetTop ?? 0,
    width: visual?.width ?? globalThis.innerWidth ?? 0,
    height: visual?.height ?? globalThis.innerHeight ?? 0,
  };
}

/**
 * Selection context bar — the §15.1 `Canvas + Context Bar` row, finally on canvas.
 *
 * The audit measured 사각 선택 495px, 올가미 522px and 선택 후 변형 556px from the
 * canvas centre, two of them scrolled clean off a 1440×900 viewport. This bar
 * parks the six commands that actually follow a selection against the selection
 * box itself, inside the 180px budget.
 *
 * Position is written imperatively for the same reason as the brush HUD: dragging
 * a selected element fires `pointermove` at frame rate, and publishing that
 * through React would re-render the editor shell every frame.
 */
export const StudioSelectionContextBar = memo(function StudioSelectionContextBar({
  visible,
  selectionCount,
  readOnly,
  canDelete,
  selectionKind = "object",
  compactCoreOnly = false,
  stableHandlers,
}: StudioSelectionContextBarProps) {
  const bt = useBilingual("studio.selectionContextBar");
  const barRef = useRef<HTMLDivElement | null>(null);
  const bubbleInputRef = useRef<HTMLInputElement | null>(null);
  const schedulePositionRef = useRef<(() => void) | null>(null);
  const stableHandlersRef = useRef(stableHandlers);
  stableHandlersRef.current = stableHandlers;
  const [bubbleEditorOpen, setBubbleEditorOpen] = useState(false);
  const quickOwner = useSyncExternalStore(
    subscribeStudioFocusQuickControls,
    getStudioFocusQuickControlsSnapshot,
    getStudioFocusQuickControlsSnapshot,
  );
  const multiple = selectionCount > 1;
  const hasInlineBubble = selectionKind === "bubble" && Boolean(stableHandlers.onChangeBubbleInline && stableHandlers.bubbleInlineState);
  const showBubbleEditor = hasInlineBubble && bubbleEditorOpen;
  const readingOrderOpen = stableHandlers.bubbleReadingOrderOpen ?? quickOwner?.bubbleReadingOrderOpen ?? false;
  const onToggleReadingOrder = stableHandlers.onToggleBubbleReadingOrder ?? quickOwner?.onToggleBubbleReadingOrder;

  useEffect(() => {
    if (!visible || !hasInlineBubble) setBubbleEditorOpen(false);
  }, [visible, hasInlineBubble]);

  useEffect(() => {
    if (showBubbleEditor) {
      bubbleInputRef.current?.focus({ preventScroll: true });
    }
  }, [showBubbleEditor]);

  useEffect(() => {
    if (!visible) return;
    const node = barRef.current;
    if (!node) return;

    let frame = 0;
    let disposed = false;

    const hide = () => {
      node.style.visibility = "hidden";
      node.style.pointerEvents = "none";
    };

    // 프레임마다 독 rect를 재측정하지 않는다 — 브러시 HUD의 장애물 갱신과 같은 250ms TTL.
    // 독은 뷰포트 상단 고정이라 rect 변동이 드물고, paint는 pointermove마다 rAF로 돈다.
    const DOCK_OBSTACLE_REFRESH_MS = 250;
    let dockObstacle: StudioSurfaceRect | null = null;
    let dockObstacleAt = -Infinity;

    const paint = () => {
      frame = 0;
      if (disposed) return;
      const selection = stableHandlersRef.current.getSelectionRect();
      const canvasRect = stableHandlersRef.current.getCanvasRect();
      if (!selection || !canvasRect || node.offsetWidth === 0) {
        hide();
        return;
      }
      // 라이브 협업 프레즌스 독(저장 상태 필, z-[56])이 캔버스 우상단에 떠 있다.
      // 장애물로 알려줘야 명령 바가 그 아래에 깔려 버튼이 가려지는 일이 없다.
      const now = performance.now();
      if (now - dockObstacleAt >= DOCK_OBSTACLE_REFRESH_MS) {
        dockObstacleAt = now;
        const rect = globalThis.document
          .querySelector('[data-studio-presence-dock="true"]')
          ?.getBoundingClientRect();
        dockObstacle = rect && rect.width > 0 && rect.height > 0
          ? { left: rect.left, top: rect.top, width: rect.width, height: rect.height }
          : null;
      }
      const obstacles = dockObstacle ? [dockObstacle] : [];
      const placement = planStudioSelectionContextBarPlacement({
        selection,
        bar: { width: node.offsetWidth, height: node.offsetHeight },
        safeArea: studioOnCanvasSafeArea(canvasRect, viewportRect()),
        obstacles,
      });
      node.style.visibility = "visible";
      node.style.pointerEvents = "auto";
      node.style.transform = `translate3d(${Math.round(placement.rect.left)}px, ${Math.round(placement.rect.top)}px, 0)`;
      node.dataset.studioSelectionBarSide = placement.side;
      node.dataset.studioSelectionBarWithinBudget = placement.withinBudget ? "true" : "false";
    };

    const schedule = () => {
      if (frame !== 0) return;
      frame = globalThis.requestAnimationFrame(paint);
    };
    schedulePositionRef.current = schedule;

    const passive = { passive: true, capture: true } as const;
    globalThis.addEventListener("pointermove", schedule, passive);
    globalThis.addEventListener("pointerup", schedule, passive);
    globalThis.addEventListener("wheel", schedule, passive);
    globalThis.addEventListener("scroll", schedule, passive);
    globalThis.addEventListener("resize", schedule, { passive: true });
    globalThis.visualViewport?.addEventListener("resize", schedule);
    globalThis.visualViewport?.addEventListener("scroll", schedule);
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(schedule);
    observer?.observe(node);

    hide();
    schedule();
    return () => {
      disposed = true;
      schedulePositionRef.current = null;
      if (frame !== 0) globalThis.cancelAnimationFrame(frame);
      observer?.disconnect();
      globalThis.removeEventListener("pointermove", schedule, passive);
      globalThis.removeEventListener("pointerup", schedule, passive);
      globalThis.removeEventListener("wheel", schedule, passive);
      globalThis.removeEventListener("scroll", schedule, passive);
      globalThis.removeEventListener("resize", schedule);
      globalThis.visualViewport?.removeEventListener("resize", schedule);
      globalThis.visualViewport?.removeEventListener("scroll", schedule);
    };
  }, [visible, multiple, compactCoreOnly, selectionKind]);

  useEffect(() => {
    if (visible) schedulePositionRef.current?.();
  }, [visible, showBubbleEditor, stableHandlers]);

  if (!visible || typeof globalThis.document === "undefined") return null;

  const contextualCommand: BarCommand | null =
    selectionKind === "bubble" && (hasInlineBubble || stableHandlers.onEditBubbleText)
      ? {
          key: "edit-bubble-text",
          label: bt("대사 편집", "Edit text"),
          Icon: MessageSquareText,
          run: (handlers) => {
            if (handlers.onChangeBubbleInline && handlers.bubbleInlineState) {
              setBubbleEditorOpen((prev) => !prev);
              return;
            }
            handlers.onEditBubbleText?.();
          },
        }
      : selectionKind === "stroke" && stableHandlers.onAdjustStroke
        ? {
            key: "stroke-style",
            label: bt("획 굵기", "Stroke width"),
            Icon: PenLine,
            run: (handlers) => handlers.onAdjustStroke?.(),
          }
        : null;

  const coreCommands: readonly BarCommand[] = contextualCommand
    ? [contextualCommand, ...CORE_COMMANDS]
    : CORE_COMMANDS;

  const showAlignRow = multiple && !compactCoreOnly;
  const activeBubble = stableHandlers.bubbleInlineState;
  const activeTailCorner = activeBubble ? resolveStudioBubbleTailCorner(activeBubble) : "bottom-left";
  const tailControlDisabled = readOnly || activeBubble?.tailSupported === false;
  const nearestBubbleSize = activeBubble
    ? BUBBLE_SIZE_CHIPS.reduce((best, item) =>
        Math.abs(item.value - activeBubble.fontSize) < Math.abs(best.value - activeBubble.fontSize) ? item : best,
      ).value
    : 24;
  const pillButtonClass = cn(
    "grid min-h-11 min-w-11 shrink-0 place-items-center rounded-full text-fg-2",
    "transition-colors duration-150 motion-reduce:transition-none [word-break:keep-all] tabular-nums",
    "hover:bg-raised hover:text-fg disabled:cursor-not-allowed disabled:opacity-35",
    "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent",
  );
  const chipButtonClass = (active: boolean) => cn(
    "inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center gap-1 rounded-lg px-2.5 text-xs font-medium",
    "transition-colors duration-150 motion-reduce:transition-none [word-break:keep-all] tabular-nums",
    "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent",
    "disabled:cursor-not-allowed disabled:opacity-35",
    active ? "bg-accent font-semibold text-on-accent" : "text-fg-2 hover:text-fg",
  );

  const renderCommandButton = (command: BarCommand) => (
    <button
      key={command.key}
      type="button"
      data-studio-selection-command={command.key}
      aria-label={command.label}
      aria-expanded={command.key === "edit-bubble-text" && hasInlineBubble ? showBubbleEditor : undefined}
      title={command.label}
      disabled={readOnly || (command.destructive && !canDelete)}
      onPointerDown={(event) => event.stopPropagation()}
      onClick={(event) => {
        event.stopPropagation();
        command.run(stableHandlers);
      }}
      className={cn(
        pillButtonClass,
        command.key === "edit-bubble-text" && showBubbleEditor && "bg-accent-soft text-accent",
        command.destructive && "hover:bg-bad/15 hover:text-bad",
      )}
    >
      <command.Icon size={16} aria-hidden="true" />
    </button>
  );

  return createPortal(
    <div
      ref={barRef}
      role="toolbar"
      aria-label={multiple ? `선택 ${selectionCount}개 명령` : "선택 명령"}
      data-studio-selection-context-bar="true"
      data-studio-selection-pill="true"
      data-studio-selection-kind={selectionKind}
      data-studio-selection-compact={compactCoreOnly ? "true" : "false"}
      data-studio-selection-count={selectionCount}
      data-studio-shortcut-boundary="true"
      style={{
        position: "fixed",
        left: 0,
        top: 0,
        transform: "translate3d(-9999px, -9999px, 0)",
        visibility: "hidden",
      }}
      className={cn(
        "z-[47] flex w-max max-w-[calc(100vw-1rem)] flex-col gap-1 border border-line bg-card p-1 text-fg shadow-[var(--elevation-2)]",
        showAlignRow || showBubbleEditor ? "rounded-2xl" : "rounded-full",
      )}
    >
      <div className="flex items-center gap-0.5">
        <div
          data-studio-selection-core-group="true"
          className="flex items-center gap-0.5"
        >
          {coreCommands.map(renderCommandButton)}
        </div>
        {!compactCoreOnly ? (
          <div
            data-studio-selection-order-group="true"
            className="flex items-center gap-0.5 border-l border-line pl-0.5"
          >
            {STEP_REORDER_COMMANDS.map(renderCommandButton)}
          </div>
        ) : null}
      </div>
      {showBubbleEditor && activeBubble ? (
        <div
          data-studio-selection-inline-bubble="true"
          onPointerDown={(event) => event.stopPropagation()}
          className="flex flex-col gap-2 border-t border-line p-2"
        >
          <div className="flex items-center gap-1.5">
            <input
              ref={bubbleInputRef}
              type="text"
              value={activeBubble.text}
              disabled={readOnly}
              aria-label={bt("말풍선 대사", "Bubble text")}
              placeholder={bt("대사 입력", "Type dialogue")}
              onChange={(event) => stableHandlers.onChangeBubbleInline?.({ text: event.currentTarget.value })}
              onKeyDown={(event) => {
                if (event.nativeEvent.isComposing || event.keyCode === 229) return;
                if (event.key === "Enter" || event.key === "Escape") {
                  event.preventDefault();
                  event.stopPropagation();
                  setBubbleEditorOpen(false);
                }
              }}
              className="min-h-11 min-w-0 flex-1 rounded-xl bg-raised px-3 text-xs text-fg outline-none placeholder:text-fg-3 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-45"
            />
            <button
              type="button"
              aria-label={bt("대사 편집 닫기", "Close text editor")}
              onClick={(event) => {
                event.stopPropagation();
                setBubbleEditorOpen(false);
              }}
              className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-xl bg-accent-soft px-2.5 text-xs font-semibold text-accent transition-colors duration-150 motion-reduce:transition-none [word-break:keep-all] focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
            >
              <Check size={15} aria-hidden="true" />
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div
              role="group"
              aria-label={bt("글자 크기", "Text size")}
              className="flex items-center gap-0.5 rounded-xl bg-raised p-0.5"
            >
              {BUBBLE_SIZE_CHIPS.map((chip) => {
                const active = nearestBubbleSize === chip.value;
                return (
                  <button
                    key={chip.value}
                    type="button"
                    disabled={readOnly}
                    aria-pressed={active}
                    onClick={(event) => {
                      event.stopPropagation();
                      stableHandlers.onChangeBubbleInline?.({ fontSize: chip.value });
                    }}
                    className={chipButtonClass(active)}
                  >
                    <span aria-hidden="true" className={chip.sampleClass}>Aa</span>
                    <span>{bt(chip.ko, chip.en)}</span>
                  </button>
                );
              })}
            </div>
            <div
              role="group"
              aria-label={bt("글자 정렬", "Text alignment")}
              className="flex items-center gap-0.5 rounded-xl bg-raised p-0.5"
            >
              {BUBBLE_ALIGN_CHIPS.map((chip) => {
                const active = activeBubble.textAlign === chip.value;
                return (
                  <button
                    key={chip.value}
                    type="button"
                    disabled={readOnly}
                    aria-label={bt(chip.ko, chip.en)}
                    aria-pressed={active}
                    onClick={(event) => {
                      event.stopPropagation();
                      stableHandlers.onChangeBubbleInline?.({ textAlign: chip.value });
                    }}
                    className={chipButtonClass(active)}
                  >
                    <chip.Icon size={15} aria-hidden="true" />
                  </button>
                );
              })}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div
              role="group"
              aria-label={bt("꼬리 방향", "Tail direction")}
              className="flex flex-wrap items-center gap-0.5 rounded-xl bg-raised p-0.5"
            >
              {BUBBLE_TAIL_CHIPS.map((chip) => {
                const active = activeTailCorner === chip.corner;
                const label = bt(chip.ko, chip.en);
                return (
                  <button
                    key={chip.corner}
                    type="button"
                    data-studio-bubble-tail-corner={chip.corner}
                    disabled={tailControlDisabled}
                    aria-pressed={active}
                    title={label}
                    onPointerDown={(event) => event.stopPropagation()}
                    onClick={(event) => {
                      event.stopPropagation();
                      stableHandlers.onChangeBubbleInline?.(chip.patch);
                    }}
                    className={chipButtonClass(active)}
                  >
                    <chip.Icon size={14} aria-hidden="true" />
                    <span>{label}</span>
                  </button>
                );
              })}
            </div>
            {onToggleReadingOrder ? (
              <button
                type="button"
                data-studio-bubble-reading-order-toggle="true"
                aria-pressed={readingOrderOpen}
                onPointerDown={(event) => event.stopPropagation()}
                onClick={(event) => {
                  event.stopPropagation();
                  onToggleReadingOrder();
                }}
                className={cn(
                  chipButtonClass(readingOrderOpen),
                  !readingOrderOpen && "border border-line bg-raised",
                )}
              >
                <ListOrdered size={14} aria-hidden="true" />
                <span>{bt("시선 순서 1→2→3", "Reading order 1→2→3")}</span>
              </button>
            ) : null}
          </div>
        </div>
      ) : null}
      {showAlignRow ? (
        <div
          role="group"
          aria-label="선택 정렬"
          className="flex items-center gap-0.5 rounded-xl bg-raised/70 p-0.5"
        >
          {ALIGN_COMMANDS.map((command) => (
            <button
              key={command.mode}
              type="button"
              data-studio-selection-command={`align-${command.mode}`}
              aria-label={command.label}
              title={command.label}
              disabled={readOnly}
              onPointerDown={(event) => event.stopPropagation()}
              onClick={(event) => {
                event.stopPropagation();
                stableHandlers.onAlign(command.mode);
              }}
              className={pillButtonClass}
            >
              <command.Icon size={15} aria-hidden="true" />
            </button>
          ))}
        </div>
      ) : null}
    </div>,
    document.body
  );
});
