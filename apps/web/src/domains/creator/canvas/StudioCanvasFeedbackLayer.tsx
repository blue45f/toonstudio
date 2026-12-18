import { ImagePlus, Redo2, Undo2 } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { STUDIO_ZOOM_PREVIEW_EVENT } from "./studio-canvas-feedback-events";
import { STUDIO_CANVAS_HISTORY_EVENT } from "./studio-canvas-history-feedback";
import type { StudioCanvasHistoryDirection } from "./studio-canvas-history-feedback";

import type { RefObject } from "react";
import "./studio-canvas-feedback.css";

const ZOOM_BADGE_HIDE_MS = 800;
const HISTORY_FLASH_MS = 400;
/** 편집기를 연 직후 자동 맞춤으로 바뀌는 배율에는 표시를 띄우지 않는다. */
const ZOOM_BADGE_MOUNT_QUIET_MS = 900;

/**
 * 캔버스 위 손맛 표시 세 가지. 모두 DOM을 직접 바꾸거나 이 부품만 다시 그려 쪽 전체 렌더를 만들지 않는다.
 * - 배율: 바꾸는 동안만 크게 보이고 0.8초 뒤 사라진다. 누르면 화면 맞춤.
 * - 되감기/앞감기: 되돌리기·다시하기 순간 가운데에 0.4초 뜬다. 화면 읽기에는 한 번만 알린다.
 * - 끌어다 놓기: 그림 파일·소재를 끌면 놓일 자리에 반투명 미리보기가 손을 따라온다.
 */
export function StudioCanvasFeedbackLayer({
  viewportRef,
  zoom,
  onFitCanvasToViewport,
}: {
  readonly viewportRef: RefObject<HTMLDivElement | null>;
  readonly zoom: number;
  readonly onFitCanvasToViewport: () => void;
}) {
  const bt = useBilingual("studio.canvasFeedback");
  const layerRef = useRef<HTMLDivElement>(null);
  const zoomRef = useRef<HTMLButtonElement>(null);
  const zoomTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mountedAt = useRef(0);
  const ghostRef = useRef<HTMLDivElement>(null);
  const [flash, setFlash] = useState<{ action: StudioCanvasHistoryDirection; key: number } | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const fitLabel = bt("화면 맞춤", "Fit to screen");

  const showZoom = useCallback((scale: number) => {
    const badge = zoomRef.current;
    if (!badge || !Number.isFinite(scale)) return;
    const text = `${Math.max(1, Math.round(scale * 100))}%`;
    const value = badge.firstElementChild;
    if (value) value.textContent = text;
    badge.setAttribute("aria-label", `${text} · ${fitLabel}`);
    badge.dataset.visible = "true";
    if (zoomTimer.current) clearTimeout(zoomTimer.current);
    zoomTimer.current = setTimeout(() => {
      delete badge.dataset.visible;
      zoomTimer.current = null;
    }, ZOOM_BADGE_HIDE_MS);
  }, [fitLabel]);

  useEffect(() => {
    mountedAt.current = globalThis.performance.now();
    return () => {
      if (zoomTimer.current) clearTimeout(zoomTimer.current);
    };
  }, []);

  useEffect(() => {
    if (globalThis.performance.now() - mountedAt.current < ZOOM_BADGE_MOUNT_QUIET_MS) return;
    showZoom(zoom);
  }, [zoom, showZoom]);

  useEffect(() => {
    const node = viewportRef.current;
    if (!node) return;
    const onPreview = (event: Event) => showZoom((event as CustomEvent<number>).detail);
    node.addEventListener(STUDIO_ZOOM_PREVIEW_EVENT, onPreview);
    return () => node.removeEventListener(STUDIO_ZOOM_PREVIEW_EVENT, onPreview);
  }, [viewportRef, showZoom]);

  useEffect(() => {
    const node = viewportRef.current;
    if (!node) return;
    let key = 0;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const onHistory = (event: Event) => {
      const action = (event as CustomEvent<StudioCanvasHistoryDirection>).detail;
      if (action !== "undo" && action !== "redo") return;
      key += 1;
      setFlash({ action, key });
      setAnnouncement(action === "undo" ? bt("되돌림", "Undone") : bt("다시 함", "Redone"));
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => setFlash(null), HISTORY_FLASH_MS);
    };
    node.addEventListener(STUDIO_CANVAS_HISTORY_EVENT, onHistory);
    return () => {
      node.removeEventListener(STUDIO_CANVAS_HISTORY_EVENT, onHistory);
      if (timer) clearTimeout(timer);
    };
  }, [bt, viewportRef]);

  // 놓일 자리 미리보기: 기존 놓기 처리기가 받아들인 끌기(뷰포트에 drop-active 표시)만 따라간다.
  useEffect(() => {
    const node = viewportRef.current;
    const ghost = ghostRef.current;
    const layer = layerRef.current;
    if (!node || !ghost || !layer) return;
    let frame = 0;
    let point = { x: 0, y: 0 };
    const hide = () => {
      if (frame) cancelAnimationFrame(frame);
      frame = 0;
      delete ghost.dataset.visible;
    };
    const paint = () => {
      frame = 0;
      if (node.dataset.studioAssetDropActive !== "true") {
        delete ghost.dataset.visible;
        return;
      }
      const rect = layer.getBoundingClientRect();
      ghost.style.transform = `translate3d(${point.x - rect.left}px, ${point.y - rect.top}px, 0)`;
      ghost.dataset.visible = "true";
    };
    const onDragOver = (event: DragEvent) => {
      point = { x: event.clientX, y: event.clientY };
      if (!frame) frame = requestAnimationFrame(paint);
    };
    const onDragLeave = (event: DragEvent) => {
      const next = event.relatedTarget;
      if (next instanceof Node && node.contains(next)) return;
      hide();
    };
    node.addEventListener("dragover", onDragOver);
    node.addEventListener("dragleave", onDragLeave);
    node.addEventListener("drop", hide);
    globalThis.addEventListener("dragend", hide);
    return () => {
      hide();
      node.removeEventListener("dragover", onDragOver);
      node.removeEventListener("dragleave", onDragLeave);
      node.removeEventListener("drop", hide);
      globalThis.removeEventListener("dragend", hide);
    };
  }, [viewportRef]);

  const FlashIcon = flash?.action === "redo" ? Redo2 : Undo2;
  return (
    <div ref={layerRef} className="studio-canvas-feedback-layer" data-studio-canvas-feedback="true">
      <button
        ref={zoomRef}
        type="button"
        tabIndex={-1}
        className="studio-canvas-zoom-badge"
        data-studio-zoom-badge="true"
        data-tooltip={fitLabel}
        aria-label={`${Math.max(1, Math.round((Number.isFinite(zoom) ? zoom : 1) * 100))}% · ${fitLabel}`}
        onClick={() => {
          onFitCanvasToViewport();
          if (zoomRef.current) delete zoomRef.current.dataset.visible;
        }}
      >
        <span>{`${Math.max(1, Math.round((Number.isFinite(zoom) ? zoom : 1) * 100))}%`}</span>
      </button>
      {flash ? (
        <div key={flash.key} className="studio-canvas-history-flash" data-studio-history-flash={flash.action} aria-hidden="true">
          <FlashIcon size={40} strokeWidth={2} />
        </div>
      ) : null}
      <span className="sr-only" role="status" aria-live="polite" data-studio-history-announcer="true">{announcement}</span>
      <div ref={ghostRef} className="studio-canvas-drop-ghost" data-studio-drop-ghost="true" aria-hidden="true">
        <ImagePlus size={28} strokeWidth={1.75} />
      </div>
    </div>
  );
}
