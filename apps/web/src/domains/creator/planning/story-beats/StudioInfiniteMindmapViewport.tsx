import { Maximize2, Minus, Plus, RotateCcw, GitBranch } from "lucide-react";
import { useEffect, useRef, useState, type PointerEvent, type ReactElement, type ReactNode, type WheelEvent } from "react";
import type { SpatialBoardNode } from "../studio-spatial-story-board-canvas";
import {
  MINDMAP_ZOOM_STEP,
  computeMindmapFitViewport,
  zoomAroundPoint,
  type MindmapViewportTransform,
} from "./studio-infinite-mindmap-engine";

export interface StudioInfiniteMindmapViewportProps {
  readonly stageWidth: number;
  readonly stageHeight: number;
  readonly nodes?: readonly Pick<SpatialBoardNode, "x" | "y" | "width" | "height">[];
  readonly selectedNodeTitle?: string | null;
  readonly nodeCount: number;
  readonly onAutoLayout?: () => void;
  readonly onCompileToConti: () => void;
  readonly children: (viewport: MindmapViewportTransform) => ReactNode;
}

export function StudioInfiniteMindmapViewport({
  stageWidth,
  stageHeight,
  nodes = [],
  selectedNodeTitle,
  nodeCount,
  onAutoLayout,
  onCompileToConti,
  children,
}: StudioInfiniteMindmapViewportProps): ReactElement {
  const [viewport, setViewport] = useState<MindmapViewportTransform>({
    panX: 0,
    panY: 0,
    zoom: 1,
  });
  const [isPanning, setIsPanning] = useState(false);
  const stageRef = useRef<HTMLDivElement>(null);
  const nodesRef = useRef(nodes);
  nodesRef.current = nodes;

  const fitAllNodesInStage = () => {
    const el = stageRef.current;
    const cw = el?.clientWidth || 760;
    const ch = el?.clientHeight || 416;
    setViewport(computeMindmapFitViewport(nodesRef.current, cw, ch));
  };

  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if ((e.metaKey || e.ctrlKey) && e.key === "0") {
        e.preventDefault();
        setViewport({ panX: 0, panY: 0, zoom: 1 });
      } else if (e.key.toLowerCase() === "f" && !e.metaKey && !e.ctrlKey) {
        e.preventDefault();
        fitAllNodesInStage();
      } else if (e.key === "+" || e.key === "=") {
        e.preventDefault();
        setViewport((prev) => zoomAroundPoint(prev, prev.zoom + MINDMAP_ZOOM_STEP, 240, 160));
      } else if (e.key === "-") {
        e.preventDefault();
        setViewport((prev) => zoomAroundPoint(prev, prev.zoom - MINDMAP_ZOOM_STEP, 240, 160));
      }
    };
    el.addEventListener("keydown", onKey);
    return () => el.removeEventListener("keydown", onKey);
  }, []);

  const panAnchorRef = useRef<{
    readonly pointerId: number;
    readonly startX: number;
    readonly startY: number;
    readonly originPanX: number;
    readonly originPanY: number;
  } | null>(null);

  const handleStagePointerDown = (event: PointerEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement | null;
    if (target?.closest('[data-mindmap-interactive="true"]')) return;
    panAnchorRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      originPanX: viewport.panX,
      originPanY: viewport.panY,
    };
    setIsPanning(true);
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // jsdom 등 포인터 캡처 미지원 환경 폴백
    }
  };

  const handleStagePointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const anchor = panAnchorRef.current;
    if (!anchor || anchor.pointerId !== event.pointerId) return;
    const dx = event.clientX - anchor.startX;
    const dy = event.clientY - anchor.startY;
    setViewport((prev) => ({
      ...prev,
      panX: Math.round(anchor.originPanX + dx),
      panY: Math.round(anchor.originPanY + dy),
    }));
  };

  const handleStagePointerEnd = (event: PointerEvent<HTMLDivElement>) => {
    const anchor = panAnchorRef.current;
    if (!anchor || anchor.pointerId !== event.pointerId) return;
    panAnchorRef.current = null;
    setIsPanning(false);
    try {
      event.currentTarget.releasePointerCapture(event.pointerId);
    } catch {
      // noop
    }
  };

  const handleWheel = (event: WheelEvent<HTMLDivElement>) => {
    if (Math.abs(event.deltaY) < 0.5) return;
    event.preventDefault();
    const factor = event.deltaY < 0 ? 0.1 : -0.1;
    const rect = event.currentTarget.getBoundingClientRect();
    const anchorX = event.clientX - rect.left;
    const anchorY = event.clientY - rect.top;
    setViewport((prev) => zoomAroundPoint(prev, prev.zoom + factor, anchorX, anchorY));
  };

  const zoomPct = Math.round(viewport.zoom * 100);

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-card p-2 text-xs">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            data-testid="mindmap-zoom-out-btn"
            onClick={() => setViewport((prev) => zoomAroundPoint(prev, prev.zoom - MINDMAP_ZOOM_STEP, 240, 160))}
            className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg border border-line bg-panel px-2.5 text-fg-2 hover:bg-raised"
            aria-label="마인드맵 축소"
          >
            <Minus className="size-3.5" aria-hidden="true" />
          </button>
          <span
            data-testid="mindmap-zoom-pct"
            className="min-w-14 text-center font-semibold text-fg tabular-nums"
          >
            {zoomPct}%
          </span>
          <button
            type="button"
            data-testid="mindmap-zoom-in-btn"
            onClick={() => setViewport((prev) => zoomAroundPoint(prev, prev.zoom + MINDMAP_ZOOM_STEP, 240, 160))}
            className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg border border-line bg-panel px-2.5 text-fg-2 hover:bg-raised"
            aria-label="마인드맵 확대"
          >
            <Plus className="size-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            data-testid="mindmap-fit-view-btn"
            disabled={nodeCount === 0}
            onClick={fitAllNodesInStage}
            className="inline-flex min-h-11 items-center gap-1 rounded-lg border border-line bg-panel px-2.5 text-xs font-medium text-fg-2 hover:bg-raised disabled:opacity-45"
          >
            <Maximize2 className="size-3.5" aria-hidden="true" />
            전체 맞춤
          </button>
          <button
            type="button"
            data-testid="mindmap-zoom-reset-btn"
            onClick={() => setViewport({ panX: 0, panY: 0, zoom: 1 })}
            className="inline-flex min-h-11 items-center gap-1 rounded-lg border border-line bg-panel px-2.5 text-xs font-medium text-fg-2 hover:bg-raised"
          >
            <RotateCcw className="size-3.5" aria-hidden="true" />
            화면 초기화
          </button>
          {onAutoLayout ? (
            <button
              type="button"
              data-testid="mindmap-auto-layout-btn"
              disabled={nodeCount <= 1}
              onClick={onAutoLayout}
              className="inline-flex min-h-11 items-center gap-1 rounded-lg border border-accent/45 bg-accent-soft px-2.5 text-xs font-semibold text-accent disabled:opacity-45"
            >
              자동 계층 정렬
            </button>
          ) : null}
        </div>

        <button
          type="button"
          data-testid="mindmap-compile-conti-btn"
          disabled={nodeCount === 0}
          onClick={onCompileToConti}
          className="inline-flex min-h-11 items-center gap-1.5 rounded-lg bg-accent px-3 py-1.5 text-xs font-semibold text-on-accent transition-transform enabled:active:scale-[0.98] disabled:opacity-45"
        >
          <GitBranch className="size-3.5" aria-hidden="true" />
          {selectedNodeTitle
            ? `“${selectedNodeTitle}”에서 콘티 만들기`
            : "선택한 아이디어로 콘티 만들기"}
        </button>
      </div>

      <div
        ref={stageRef}
        data-testid="mindmap-pan-stage"
        onPointerDown={handleStagePointerDown}
        onPointerMove={handleStagePointerMove}
        onPointerUp={handleStagePointerEnd}
        onPointerCancel={handleStagePointerEnd}
        onWheel={handleWheel}
        className={`relative h-[26rem] overflow-hidden rounded-xl border border-line bg-panel select-none ${
          isPanning ? "cursor-grabbing" : "cursor-grab"
        }`}
        aria-label="무한 팬/줌 마인드맵 캔버스"
      >
        <div
          data-testid="mindmap-transform-layer"
          style={{
            width: `${stageWidth}px`,
            height: `${stageHeight}px`,
            transform: `translate(${viewport.panX}px, ${viewport.panY}px) scale(${viewport.zoom})`,
            transformOrigin: "0 0",
          }}
          className="relative"
        >
          {children(viewport)}
        </div>
      </div>
    </div>
  );
}
