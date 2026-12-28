import { useEffect, useId, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { isEffectivelyHidden, type LayerGroup } from "../layer/layers";
import type { BubbleEl, El } from "../studio-element-model";
import type { StudioSurfaceRect } from "../studio-oncanvas-command-surfaces";
import { projectStudioDocumentPointToView, type StudioViewRotation } from "../studio-view-controls";
import { collectSpatialFrames, inferredFrameRank } from "./studio-dialogue-batch";

export interface StudioBubbleReadingOrderOverlayProps {
  readonly elements: readonly El[];
  readonly groups?: readonly LayerGroup[];
  readonly localHiddenElementIds?: ReadonlySet<string>;
  readonly documentWidth: number;
  readonly documentHeight: number;
  readonly canvasFlipH?: boolean;
  readonly canvasRotation?: StudioViewRotation;
  readonly scale?: number;
  readonly getHostRect: () => StudioSurfaceRect | null;
  readonly getViewportRect?: () => StudioSurfaceRect | null;
}

const BADGE_RADIUS = 12;
const CAPTURE_EVENTS = ["scroll", "wheel", "pointermove", "pointerup"] as const;

const isValidRect = (r: StudioSurfaceRect | null | undefined): r is StudioSurfaceRect =>
  Boolean(r && Number.isFinite(r.left) && Number.isFinite(r.top) && Number.isFinite(r.width) && Number.isFinite(r.height) && r.width > 0 && r.height > 0);

const sameRect = (a: StudioSurfaceRect, b: StudioSurfaceRect): boolean =>
  Math.abs(a.left - b.left) < 0.25 && Math.abs(a.top - b.top) < 0.25 && Math.abs(a.width - b.width) < 0.25 && Math.abs(a.height - b.height) < 0.25;

/** 현재 페이지의 보이는 말풍선을 컷 → 위→아래 → 왼→오른쪽 읽기 순서로 정렬한다. */
function orderStudioBubblesForReading(
  elements: readonly El[],
  groups: readonly LayerGroup[] = [],
  localHiddenElementIds?: ReadonlySet<string>,
): readonly BubbleEl[] {
  const frames = collectSpatialFrames(elements);
  return elements
    .flatMap((el, sourceIndex) => {
      if (el.type !== "bubble" || isEffectivelyHidden(el, groups) || localHiddenElementIds?.has(el.id)) return [];
      if (!Number.isFinite(el.x) || !Number.isFinite(el.y) || !Number.isFinite(el.width) || !Number.isFinite(el.height) || el.width <= 0 || el.height <= 0) return [];
      return [{ el, sourceIndex, frameRank: inferredFrameRank(el, frames) }];
    })
    .sort((a, b) => a.frameRank - b.frameRank || a.el.y - b.el.y || a.el.x - b.el.x || a.sourceIndex - b.sourceIndex)
    .map((entry) => entry.el);
}

export function StudioBubbleReadingOrderOverlay({
  elements, groups = [], localHiddenElementIds, documentWidth, documentHeight,
  canvasFlipH = false, canvasRotation = 0, scale, getHostRect, getViewportRect,
}: StudioBubbleReadingOrderOverlayProps) {
  const markerId = `studio-gaze-arrow-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const getHostRectRef = useRef(getHostRect);
  const getViewportRectRef = useRef(getViewportRect);
  getHostRectRef.current = getHostRect;
  getViewportRectRef.current = getViewportRect;

  const orderedBubbles = useMemo(
    () => orderStudioBubblesForReading(elements, groups, localHiddenElementIds),
    [elements, groups, localHiddenElementIds],
  );
  const [rects, setRects] = useState<{ readonly host: StudioSurfaceRect; readonly viewport: StudioSurfaceRect } | null>(null);

  useEffect(() => {
    if (orderedBubbles.length === 0) { setRects(null); return; }
    let disposed = false;
    let frame = 0;
    const measure = () => {
      frame = 0;
      if (disposed) return;
      const host = getHostRectRef.current();
      const viewport = getViewportRectRef.current?.() ?? host;
      if (!isValidRect(host) || !isValidRect(viewport)) { setRects((prev) => (prev === null ? prev : null)); return; }
      setRects((prev) => (prev && sameRect(prev.host, host) && sameRect(prev.viewport, viewport) ? prev : { host, viewport }));
    };
    const schedule = () => { if (frame === 0) frame = globalThis.requestAnimationFrame(measure); };
    const passive = { passive: true, capture: true } as const;
    for (const type of CAPTURE_EVENTS) globalThis.addEventListener(type, schedule, passive);
    globalThis.addEventListener("resize", schedule, { passive: true });
    globalThis.visualViewport?.addEventListener("resize", schedule);
    globalThis.visualViewport?.addEventListener("scroll", schedule);
    measure();
    return () => {
      disposed = true;
      if (frame !== 0) globalThis.cancelAnimationFrame(frame);
      for (const type of CAPTURE_EVENTS) globalThis.removeEventListener(type, schedule, passive);
      globalThis.removeEventListener("resize", schedule);
      globalThis.visualViewport?.removeEventListener("resize", schedule);
      globalThis.visualViewport?.removeEventListener("scroll", schedule);
    };
  }, [orderedBubbles.length, documentWidth, documentHeight, canvasFlipH, canvasRotation, scale]);

  if (typeof globalThis.document === "undefined" || orderedBubbles.length === 0 || !rects) return null;

  const safeDocW = Math.max(1, Number.isFinite(documentWidth) ? documentWidth : 1);
  const safeDocH = Math.max(1, Number.isFinite(documentHeight) ? documentHeight : 1);
  const points = orderedBubbles.map((bubble, index) => {
    const projected = projectStudioDocumentPointToView({
      documentWidth: safeDocW, documentHeight: safeDocH, canvasFlipH, canvasRotation,
      x: bubble.x + Math.min(14, bubble.width / 2), y: bubble.y + Math.min(14, bubble.height / 2),
    });
    const clientX = rects.host.left + (projected.x / Math.max(1, projected.viewWidth)) * rects.host.width;
    const clientY = rects.host.top + (projected.y / Math.max(1, projected.viewHeight)) * rects.host.height;
    return { id: bubble.id, order: index + 1, x: Math.round((clientX - rects.viewport.left) * 10) / 10, y: Math.round((clientY - rects.viewport.top) * 10) / 10 };
  });

  return createPortal(
    <div
      data-studio-bubble-reading-order-overlay="true"
      aria-hidden="true"
      style={{ position: "fixed", left: `${Math.round(rects.viewport.left)}px`, top: `${Math.round(rects.viewport.top)}px`, width: `${Math.round(rects.viewport.width)}px`, height: `${Math.round(rects.viewport.height)}px` }}
      className="pointer-events-none z-[46] overflow-hidden select-none"
    >
      <svg className="pointer-events-none block size-full overflow-visible" aria-hidden="true">
        <defs>
          <marker id={markerId} viewBox="0 0 8 8" refX="6" refY="4" markerWidth="7" markerHeight="7" orient="auto">
            <path d="M 0 0.5 L 7 4 L 0 7.5 z" fill="var(--color-accent)" />
          </marker>
        </defs>
        {points.slice(0, -1).map((from, index) => {
          const to = points[index + 1]!;
          const dist = Math.hypot(to.x - from.x, to.y - from.y);
          if (dist <= BADGE_RADIUS * 2 + 8) return null;
          const ux = (to.x - from.x) / dist, uy = (to.y - from.y) / dist;
          const x1 = from.x + ux * (BADGE_RADIUS + 3), y1 = from.y + uy * (BADGE_RADIUS + 3);
          const x2 = to.x - ux * (BADGE_RADIUS + 6), y2 = to.y - uy * (BADGE_RADIUS + 6);
          return (
            <g key={`${from.id}-${to.id}`} data-studio-bubble-reading-order-arrow={`${from.order}-${to.order}`}>
              <line x1={x1} y1={y1} x2={x2} y2={y2} stroke="var(--color-card)" strokeOpacity="0.85" strokeWidth="3.5" strokeDasharray="5 4" strokeLinecap="round" />
              <line x1={x1} y1={y1} x2={x2} y2={y2} stroke="var(--color-accent)" strokeWidth="1.75" strokeDasharray="5 4" strokeLinecap="round" markerEnd={`url(#${markerId})`} />
            </g>
          );
        })}
      </svg>
      {points.map((point) => (
        <span key={point.id} data-studio-bubble-reading-order-badge={point.order} data-studio-bubble-id={point.id} style={{ left: `${point.x}px`, top: `${point.y}px` }} className="pointer-events-none absolute inline-flex size-6 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-accent text-[11px] font-bold leading-none text-on-accent ring-2 ring-card tabular-nums">
          {point.order}
        </span>
      ))}
    </div>,
    globalThis.document.body,
  );
}
