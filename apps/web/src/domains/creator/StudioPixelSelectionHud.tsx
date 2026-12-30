import {
  Contrast,
  Maximize2,
  Minimize2,
  Minus,
  Plus,
  Compass,
  X,
} from "lucide-react";
import { memo, useEffect, useId, useMemo, useRef } from "react";
import { createPortal } from "react-dom";

import { selectionModeCopy } from "./selection/selection-tool-copy";
import { StudioSelectionOperationIcon } from "./selection/StudioSelectionOperationIcon";
import {
  planStudioSelectionContextBarPlacement,
  studioOnCanvasSafeArea,
  type StudioDocumentRectProjectionInput,
  type StudioSurfaceRect,
} from "./studio-oncanvas-command-surfaces";
import {
  SELECTION_FEATHER_RANGE,
  SELECTION_OPERATION_MODES,
  isSelectionUsable,
  normalizedPointToCanvas,
  selectionBoundsNorm,
  type PixelSelection,
  type SelectionFrame,
  type SelectionOperationMode,
} from "./studio-selection-tools";
import { ActionIcon } from "@/shared/components/icons/ActionIcon";
import { formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import "./selection/studio-pixel-selection-hud.css";

type DocumentBounds = StudioDocumentRectProjectionInput["rect"];

export interface StudioPixelSelectionHudPlacementHandlers {
  /** 점선의 원고 좌표를 화면으로 옮긴다. 프레임이 없을 때만 요소 경계를 쓴다. */
  getSelectionRect: (area?: DocumentBounds) => StudioSurfaceRect | null;
  /** Canvas host bounds in client coordinates. */
  getCanvasRect: () => StudioSurfaceRect | null;
}

export interface StudioPixelSelectionHudProps {
  readonly visible: boolean;
  readonly selection: PixelSelection | null;
  readonly frame?: SelectionFrame | null;
  readonly operation: SelectionOperationMode;
  readonly busy?: boolean;
  readonly readOnly?: boolean;
  readonly stableHandlers: StudioPixelSelectionHudPlacementHandlers;
  readonly onOperationChange: (operation: SelectionOperationMode) => void;
  readonly onExpand: () => void;
  readonly onContract: () => void;
  readonly onSmooth: () => void;
  readonly onFeatherChange: (featherPx: number) => void;
  readonly onInvert: () => void;
  readonly onClear: () => void;
}

function viewportRect(): StudioSurfaceRect {
  const visual = globalThis.visualViewport;
  return {
    left: visual?.offsetLeft ?? 0,
    top: visual?.offsetTop ?? 0,
    width: visual?.width ?? globalThis.innerWidth ?? 0,
    height: visual?.height ?? globalThis.innerHeight ?? 0,
  };
}

function selectedArea(bounds: DocumentBounds | null, frame?: SelectionFrame | null): DocumentBounds | undefined {
  if (!bounds || !frame) return;
  // 점선 레이어와 같은 원점으로 네 모서리를 회전한 뒤, 캔버스의 회전·반전은 투영기에 맡긴다.
  const { x, y, w, h } = bounds;
  const points = [{ x, y }, { x: x + w, y }, { x, y: y + h }, { x: x + w, y: y + h }]
    .map(point => normalizedPointToCanvas(point, frame));
  const xs = points.map(p => p.x);
  const ys = points.map(p => p.y);
  const left = Math.min(...xs);
  const top = Math.min(...ys);
  return { x: left, y: top, w: Math.max(...xs) - left, h: Math.max(...ys) - top };
}

function boundarySummary(selection: PixelSelection, bounds: DocumentBounds | null, bt: ReturnType<typeof useBilingual>): string {
  if (!bounds) return bt("선택 없음", "No selection");
  const width = Math.max(0, Math.round(bounds.w * 100));
  const height = Math.max(0, Math.round(bounds.h * 100));
  const count = selection.subpaths.length;
  if (selection.invert && !count) return bt("전체 이미지", "Entire image");
  const areas = count === 1 ? bt("1개", "1 area") : formatI18nTemplate(bt("{count}개", "{count} areas"), { count });
  return `${areas} · ${width}% × ${height}%`;
}

/**
 * Contextual command surface for pixel selections. It deliberately reuses the same
 * viewport/obstacle-aware placement policy as the element selection bar so neither
 * surface pushes the canvas or becomes hidden beneath collaboration chrome.
 */
export const StudioPixelSelectionHud = memo(function StudioPixelSelectionHud({
  visible,
  selection,
  frame: imageFrame,
  operation,
  busy = false,
  readOnly = false,
  stableHandlers,
  onOperationChange,
  onExpand,
  onContract,
  onSmooth,
  onFeatherChange,
  onInvert,
  onClear,
}: StudioPixelSelectionHudProps) {
  const bt = useBilingual("StudioPixelSelectionHud");
  const summaryId = useId();
  const shown = visible && isSelectionUsable(selection) && typeof globalThis.document !== "undefined";
  const hudRef = useRef<HTMLDivElement | null>(null);
  const scheduleRef = useRef<(() => void) | null>(null);
  const bounds = useMemo(() => selectionBoundsNorm(selection), [selection]);
  const areaRef = useRef<DocumentBounds | undefined>(undefined);

  useEffect(() => {
    if (!shown) return;
    const node = hudRef.current;
    if (!node) return;

    let frame = 0;
    let disposed = false;
    const hide = () => {
      node.style.visibility = "hidden";
      node.style.pointerEvents = "none";
    };

    const DOCK_OBSTACLE_REFRESH_MS = 250;
    let dockObstacle: StudioSurfaceRect | null = null;
    let dockObstacleAt = -Infinity;

    const paint = () => {
      frame = 0;
      if (disposed) return;
      const selectionRect = stableHandlers.getSelectionRect(areaRef.current);
      const canvasRect = stableHandlers.getCanvasRect();
      if (!selectionRect || !canvasRect) {
        hide();
        return;
      }

      // 확대하거나 옆 패널을 열면 화면보다 실제로 쓸 수 있는 캔버스가 좁아진다.
      const safeArea = studioOnCanvasSafeArea(canvasRect, viewportRect());
      const maxWidth = `${Math.floor(safeArea.width)}px`;
      if (node.style.maxWidth !== maxWidth) node.style.maxWidth = maxWidth;
      // 해제까지 여섯 칸씩 두 줄로 놓을 수 있으면 가로로 밀어 찾을 필요가 없다.
      node.toggleAttribute("data-pixel-tools-grid", safeArea.width >= 282 && safeArea.width < 740 && safeArea.height >= 152);
      const bar = { width: node.offsetWidth, height: node.offsetHeight };
      if (!bar.width || !bar.height || bar.width > safeArea.width || bar.height > safeArea.height) {
        hide();
        return;
      }

      const now = globalThis.performance?.now?.() ?? Date.now();
      if (now - dockObstacleAt >= DOCK_OBSTACLE_REFRESH_MS) {
        dockObstacleAt = now;
        const rect = globalThis.document
          .querySelector('[data-studio-presence-dock="true"]')
          ?.getBoundingClientRect();
        dockObstacle = rect && rect.width > 0 && rect.height > 0
          ? { left: rect.left, top: rect.top, width: rect.width, height: rect.height }
          : null;
      }

      const placement = planStudioSelectionContextBarPlacement({
        selection: selectionRect,
        bar,
        safeArea,
        // 협업 도구가 없을 때는 좁은 선택이 화면 상단에 가려지지 않도록 한다.
        obstacles: dockObstacle ? [dockObstacle] : [selectionRect],
      });
      node.style.visibility = "visible";
      node.style.pointerEvents = "auto";
      node.style.transform = `translate3d(${Math.round(placement.rect.left)}px, ${Math.round(placement.rect.top)}px, 0px)`;
      node.dataset.studioPixelSelectionHudSide = placement.side;
      node.dataset.studioPixelSelectionHudWithinBudget = placement.withinBudget ? "true" : "false";
    };

    const schedule = () => {
      if (frame !== 0) return;
      frame = globalThis.requestAnimationFrame(paint);
    };
    scheduleRef.current = schedule;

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
      scheduleRef.current = null;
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
  }, [stableHandlers, shown]);

  useEffect(() => {
    areaRef.current = selectedArea(bounds, imageFrame);
    if (shown) scheduleRef.current?.();
  }, [bounds, imageFrame, shown]);

  if (!shown || !selection) return null;

  const locked = busy || readOnly;
  const noVectorBoundary = selection.invert && selection.subpaths.length === 0;
  const lockedReason = readOnly
    ? bt("읽기 전용에서는 선택을 바꿀 수 없어요.", "Selections are locked in read-only mode.")
    : busy ? bt("작업을 마칠 때까지 기다려 주세요.", "Wait for the current action to finish.") : undefined;
  const boundaryReason = lockedReason ?? (noVectorBoundary
    ? bt("이미지 안에 영역을 그리면 경계를 조절할 수 있어요.", "Draw an area inside the image to adjust its boundary.")
    : undefined);
  const feather = Math.min(
    SELECTION_FEATHER_RANGE.max,
    Math.max(SELECTION_FEATHER_RANGE.min, Math.round(selection.featherPx)),
  );
  const changeFeather = (value: number) => {
    if (locked || !Number.isFinite(value)) return;
    const next = Math.min(
      SELECTION_FEATHER_RANGE.max,
      Math.max(SELECTION_FEATHER_RANGE.min, Math.round(value)),
    );
    if (next !== feather) onFeatherChange(next);
  };

  const summary = `${boundarySummary(selection, bounds, bt)} · ${bt("페더", "Feather")} ${feather}px`;
  const decreaseFeather = bt("선택 페더 2픽셀 줄이기", "Decrease feather by 2 pixels");
  const increaseFeather = bt("선택 페더 2픽셀 늘리기", "Increase feather by 2 pixels");

  return createPortal(
    <div
      ref={hudRef}
      role="toolbar"
      aria-label={bt("픽셀 선택 빠른 작업", "Pixel selection quick actions")}
      aria-describedby={summaryId}
      aria-busy={busy}
      title={lockedReason ?? summary}
      data-studio-pixel-selection-hud="true"
      data-studio-shortcut-boundary="true"
      style={{
        position: "fixed",
        left: 0,
        top: 0,
        transform: "translate3d(-9999px, -9999px, 0px)",
        visibility: "hidden",
      }}
      className="studio-pixel-selection-hud z-[48] rounded-xl border border-line bg-bg text-xs text-fg shadow-lg"
      onPointerDown={(event) => event.stopPropagation()}
      onClick={(event) => event.stopPropagation()}
      onKeyDown={(event) => event.stopPropagation()}
    >
      <span className="sr-only" id={summaryId}>{summary} {lockedReason}</span>
      <div className="studio-pixel-selection-actions">
        <div role="group" aria-label={bt("다음 선택 작업", "Next selection operation")}>
          {SELECTION_OPERATION_MODES.map(({ id, shortcut }) => {
            const { name, tip } = selectionModeCopy(bt, id);
            const description = lockedReason ?? (shortcut ? `${tip} (${shortcut})` : tip);
            return (
              <button
                key={id}
                type="button"
                aria-label={`${bt("다음 선택", "Next selection")}: ${name}`}
                aria-pressed={operation === id}
                aria-describedby={`${summaryId}-${id}`}
                title={description}
                disabled={locked}
                onClick={() => onOperationChange(id)}
              >
                <StudioSelectionOperationIcon operation={id} />
                {name}
                <span id={`${summaryId}-${id}`} hidden>{description}</span>
              </button>
            );
          })}
        </div>
        <button
          type="button"
          disabled={locked}
          onClick={onInvert}
          aria-label={bt("픽셀 선택 반전", "Invert pixel selection")}
          title={lockedReason ?? bt("선택한 곳과 선택하지 않은 곳을 맞바꿔요.", "Swap selected and unselected areas.")}
        >
          <ActionIcon icon={Contrast} />
          {bt("반전", "Invert")}
        </button>
        <div role="group" aria-label={bt("선택 경계 조절", "Adjust selection boundary")} aria-describedby={boundaryReason ? `${summaryId}-boundary` : undefined}>
          {boundaryReason && <span id={`${summaryId}-boundary`} hidden>{boundaryReason}</span>}
          <button
            type="button"
            disabled={locked || noVectorBoundary}
            onClick={onExpand}
            aria-label={bt("픽셀 선택 경계 확장", "Expand pixel selection")}
            title={boundaryReason ?? bt("선택 경계를 바깥으로 넓혀요.", "Move the selection edge outward.")}
          >
            <ActionIcon icon={Maximize2} />
            {bt("확장", "Expand")}
          </button>
          <button
            type="button"
            disabled={locked || noVectorBoundary}
            onClick={onContract}
            aria-label={bt("픽셀 선택 경계 축소", "Contract pixel selection")}
            title={boundaryReason ?? bt("선택 경계를 안쪽으로 좁혀요.", "Move the selection edge inward.")}
          >
            <ActionIcon icon={Minimize2} />
            {bt("축소", "Contract")}
          </button>
          <button
            type="button"
            disabled={locked || noVectorBoundary}
            onClick={onSmooth}
            aria-label={bt("픽셀 선택 경계 스무딩", "Smooth pixel selection")}
            title={boundaryReason ?? bt("울퉁불퉁한 경계를 부드럽게 다듬어요.", "Smooth out uneven selection edges.")}
          >
            <ActionIcon icon={Compass} />
            {bt("스무딩", "Smooth")}
          </button>
        </div>
        <div role="group" aria-label={bt("선택 페더 조절", "Adjust selection feather")}>
          <button
            type="button"
            disabled={locked || feather <= SELECTION_FEATHER_RANGE.min}
            onClick={() => changeFeather(feather - 2)}
            aria-label={decreaseFeather}
            title={lockedReason ?? decreaseFeather}
          >
            <ActionIcon icon={Minus} />
          </button>
          <label className="relative min-h-11 min-w-12 px-1 text-center">
            <span className="pointer-events-none relative z-10">{bt("페더", "Feather")}<span className="studio-feather-unit"> (px)</span></span>
            <input
              type="number" role="spinbutton"
              min={SELECTION_FEATHER_RANGE.min}
              max={SELECTION_FEATHER_RANGE.max}
              step={SELECTION_FEATHER_RANGE.step}
              value={feather}
              inputMode="numeric"
              disabled={locked}
              onChange={(event) => changeFeather(event.currentTarget.valueAsNumber)}
              aria-label={bt("선택 페더 픽셀", "Selection feather in pixels")}
              aria-valuetext={`${feather}px`}
              title={lockedReason ?? bt("가장자리가 번지는 폭을 조절해요.", "Set how far the edge fades.")}
              className="absolute inset-0 w-full rounded-md border border-line bg-card pt-4 text-center text-base tabular-nums"
            />
          </label>
          <button
            type="button"
            disabled={locked || feather >= SELECTION_FEATHER_RANGE.max}
            onClick={() => changeFeather(feather + 2)}
            aria-label={increaseFeather}
            title={lockedReason ?? increaseFeather}
          >
            <ActionIcon icon={Plus} />
          </button>
        </div>
      </div>
      <button
        type="button"
        disabled={locked}
        onClick={onClear}
        aria-label={bt("픽셀 선택 해제", "Clear pixel selection")}
        title={lockedReason ?? bt("그림은 그대로 두고 선택만 풀어요.", "Clear the selection without changing pixels.")}
      >
        <ActionIcon icon={X} />
        {bt("해제", "Clear")}
      </button>
    </div>,
    globalThis.document.body,
  );
});
