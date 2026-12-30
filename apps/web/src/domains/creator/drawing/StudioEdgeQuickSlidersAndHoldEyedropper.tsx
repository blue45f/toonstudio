import { Pipette } from "lucide-react";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
} from "react";

import {
  computeStylusHoverCursorProjection,
  evaluateEdgeQuickSlider,
  findCanvasesWithoutArtwork,
  TouchHoldEyedropperController,
  type EyedropperLoupeState,
  type StylusHoverCursorProjection,
} from "./studio-hover-eyedropper-and-assist";
import { STUDIO_PIXEL_PENCIL_MAX_STROKE_WIDTH } from "../workspace/pixel-pencil";
import { StudioTouchGestureGuard, type TouchPointerType } from "./studio-touch-gesture-guard";
import { showStudioLayersInOwnColor } from "../layer/studio-layer-view-color";
import { studioKonvaRuntime } from "../render/studio-konva-runtime";
import { useStudioStableHandlers } from "../workspace/stable-handlers";
import { resolveStudioTouchTapAction } from "../studio-cuttoon-editor/studio-touch-gesture-policy";

import type { StudioTouchTapPreferences } from "../studio-cuttoon-editor/studio-touch-gesture-policy";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

export interface StudioEdgeQuickSlidersAndHoldEyedropperProps {
  readonly visible: boolean;
  readonly pixelPen?: boolean;
  readonly strokeWidth: number;
  /** 0.05 ~ 1 */
  readonly brushOpacity: number;
  readonly currentColor: string;
  /** 화면에 보이는 원고 배율(맞춤 배율 × 확대). 끄는 동안의 점을 실제 획과 같은 크기로 그린다. */
  readonly viewScale?: number;
  readonly handedness?: "left" | "right";
  readonly palmRejectionEnabled?: boolean;
  readonly holdDelayMs?: number;
  /** Konva `StudioBrushCursor`가 이미 마운트된 캔버스에서는 중복 DOM 스타일러스 호버 원을 비활성화한다. */
  readonly showStylusHoverCursor?: boolean;
  readonly canvasHostRef: RefObject<HTMLElement | null>;
  readonly onStrokeWidthChange: (next: number) => void;
  readonly onOpacityChange: (next: number) => void;
  readonly onPickColor: (hex: string) => void;
  /** 길게 눌러 색을 뽑기 시작했다. 같은 손가락이 그리던 획을 거둔다. */
  readonly onSamplingStart?: () => void;
  readonly onUndo?: () => void;
  readonly onRedo?: () => void;
  /**
   * 사용자 손가락 설정. 두·세 손가락을 누르고 있으면 그 손가락 수의 톡 동작(되돌리기·다시)을
   * 이어서 반복한다. 톡이 꺼져 있거나 반복할 수 없는 동작(화면 넓게)이면 반복하지 않는다.
   * 넘기지 않으면 두 손가락=되돌리기, 세 손가락=다시로 반복한다.
   */
  readonly touchTapPreferences?: StudioTouchTapPreferences;
  /** 테스트 또는 커스텀 스테이지용 픽셀 샘플러 (미지정 시 호스트 내부 canvas에서 직접 채집). */
  readonly sampleColorAtClientPoint?: (clientX: number, clientY: number) => string | null;
}

interface ActiveEdgeDrag {
  readonly pointerId: number;
  readonly startX: number;
  readonly startY: number;
  readonly baseSize: number;
  readonly baseOpacity: number;
  /** 처음 크게 움직인 축으로 고정한다: 세로 = 굵기, 가로 = 진하기. */
  axis: "brush-size" | "brush-opacity" | null;
}

/** 막대 안의 미리보기 점이 넘지 않는 지름. */
const PREVIEW_DOT_MAX_PX = 30;
/** 이만큼 움직여야 끌기 축이 정해진다. */
const AXIS_LOCK_PX = 6;
/** 가로로 이만큼 끌면 진하기가 끝에서 끝까지 바뀐다. */
const OPACITY_TRACK_PX = 160;

interface SamplingOverlayState {
  readonly x: number;
  readonly y: number;
  readonly sampledColor: string;
}

function normalizeTouchPointerType(raw: string): TouchPointerType {
  return raw === "pen" || raw === "touch" ? raw : "mouse";
}

function rgbToHex(r: number, g: number, b: number): string {
  const hex = (n: number) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, "0");
  return `#${hex(r)}${hex(g)}${hex(b)}`;
}

function sampleCanvasColorAt(host: HTMLElement | null, clientX: number, clientY: number): string | null {
  if (!host) return null;
  const stage = studioKonvaRuntime.stages.find((candidate) => host.contains(candidate.container()));
  const withoutArtwork = findCanvasesWithoutArtwork(stage?.getLayers() ?? []);
  const canvases = Array.from(host.querySelectorAll("canvas")).filter((canvas) => !withoutArtwork.has(canvas));
  for (let i = canvases.length - 1; i >= 0; i -= 1) {
    const canvas = canvases[i]!;
    const rect = canvas.getBoundingClientRect();
    if (
      rect.width <= 0 ||
      rect.height <= 0 ||
      clientX < rect.left ||
      clientX > rect.right ||
      clientY < rect.top ||
      clientY > rect.bottom
    ) {
      continue;
    }
    try {
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      if (!ctx) continue;
      const sx = Math.floor(((clientX - rect.left) / rect.width) * canvas.width);
      const sy = Math.floor(((clientY - rect.top) / rect.height) * canvas.height);
      const pixel = ctx.getImageData(
        Math.max(0, Math.min(canvas.width - 1, sx)),
        Math.max(0, Math.min(canvas.height - 1, sy)),
        1,
        1,
      ).data;
      if ((pixel[3] ?? 0) > 0) {
        return rgbToHex(pixel[0] ?? 0, pixel[1] ?? 0, pixel[2] ?? 0);
      }
    } catch {
      // 보안 오염 캔버스 또는 모의 환경은 안전하게 폴백
    }
  }
  return null;
}

/**
 * 모바일/태블릿 Procreate급 드로잉 엣지 오버레이 (T1 · T4 · T5 · T12):
 * - T12: 화면 가장자리 굵기(1~200px 비선형)/불투명도(5~100%) 퀵 슬라이더 (`evaluateEdgeQuickSlider`)
 * - T12: 400ms 터치-홀드 스포이드 루페 (`TouchHoldEyedropperController`)
 * - T1/T5: 2/3손가락 홀드 스크럽(연속 되돌리기·다시) + 팜 리젝션 가드 (`StudioTouchGestureGuard`).
 *   짧은 톡은 여기서 처리하지 않는다 — `studio-mobile-history-touch-gesture-host`가 유일한 톡 처리기다.
 * - T4: 펜촉 호버 각도·기울기 커서 투영 (`computeStylusHoverCursorProjection`)
 */
export function StudioEdgeQuickSlidersAndHoldEyedropper({
  visible,
  pixelPen = false,
  strokeWidth,
  brushOpacity,
  currentColor,
  viewScale = 1,
  handedness = "right",
  palmRejectionEnabled = true,
  holdDelayMs = 400,
  showStylusHoverCursor = true,
  canvasHostRef,
  onStrokeWidthChange,
  onOpacityChange,
  onPickColor,
  onSamplingStart,
  onUndo,
  onRedo,
  touchTapPreferences,
  sampleColorAtClientPoint,
}: StudioEdgeQuickSlidersAndHoldEyedropperProps) {
  const bt = useBilingual("studio.edgeQuickSliders");
  const dragRef = useRef<ActiveEdgeDrag | null>(null);
  const holdTimerRef = useRef<ReturnType<typeof globalThis.setTimeout> | null>(null);
  const scrubTimerRef = useRef<ReturnType<typeof globalThis.setInterval> | null>(null);
  const hudClearTimerRef = useRef<ReturnType<typeof globalThis.setTimeout> | null>(null);
  const eyedropperRef = useRef(new TouchHoldEyedropperController({ holdDelayMs, maxJitterPx: 10 }));
  const gestureGuardRef = useRef(new StudioTouchGestureGuard());
  const [draggingKind, setDraggingKind] = useState<"brush-size" | "brush-opacity" | null>(null);
  const [sampling, setSampling] = useState<SamplingOverlayState | null>(null);
  const [hoverCursor, setHoverCursor] = useState<StylusHoverCursorProjection | null>(null);
  const [gestureHud, setGestureHud] = useState<string | null>(null);

  const showGestureHud = useCallback((message: string) => {
    setGestureHud(message);
    if (hudClearTimerRef.current !== null) {
      globalThis.clearTimeout(hudClearTimerRef.current);
    }
    hudClearTimerRef.current = globalThis.setTimeout(() => {
      setGestureHud(null);
      hudClearTimerRef.current = null;
    }, 1400);
  }, []);

  const clearHoldTimer = useCallback(() => {
    if (holdTimerRef.current !== null) {
      globalThis.clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
  }, []);

  const clearScrubTimer = useCallback(() => {
    if (scrubTimerRef.current !== null) {
      globalThis.clearInterval(scrubTimerRef.current);
      scrubTimerRef.current = null;
    }
  }, []);

  /** 파랗게 보는 레이어도 누르고 있는 동안에는 원고의 색으로 보인다. 보이는 색과 뽑히는 색이 같다. */
  const restoreViewColorRef = useRef<(() => void) | null>(null);
  const stopSampling = useCallback(() => {
    restoreViewColorRef.current?.();
    restoreViewColorRef.current = null;
    setSampling(null);
  }, []);

  /**
   * 누르고 있는 동안에도 편집기는 여러 번 다시 그려진다. 듣는 함수를 그때마다 새로 붙이면 누르던 상태가 사라져
   * 색을 뽑지 못하므로 한 번만 붙이고, 바뀌는 값은 여기서 읽는다.
   */
  const latest = useStudioStableHandlers({
    sampleColor: (clientX: number, clientY: number): string =>
      sampleColorAtClientPoint?.(clientX, clientY) || (sampleCanvasColorAt(canvasHostRef.current, clientX, clientY) ?? currentColor),
    pickColor: (hex: string) => {
      onPickColor(hex);
      showGestureHud(`${bt("색을 가져왔어요", "Picked colour")} ${hex.toUpperCase()}`);
    },
    startSampling: () => onSamplingStart?.(),
    ignoredPalm: (rejected: boolean): boolean => {
      if (!palmRejectionEnabled || !rejected) return false;
      showGestureHud(bt("손바닥 터치를 무시했어요", "Ignored a palm touch"));
      return true;
    },
    /** 가드는 두 손가락=undo, 세 손가락=redo를 낸다. 실제 동작은 그 손가락 수의 톡 설정을 따른다. */
    repeatHistory: (action: "undo" | "redo") => {
      const repeat = touchTapPreferences ? resolveStudioTouchTapAction(action === "undo" ? 2 : 3, touchTapPreferences) : action;
      if (repeat === "undo") {
        onUndo?.();
        showGestureHud(bt("계속 되돌리는 중", "Undoing repeatedly"));
      } else if (repeat === "redo") {
        onRedo?.();
        showGestureHud(bt("계속 다시 하는 중", "Redoing repeatedly"));
      }
    },
    hoverPen: (event: PointerEvent) => {
      if (!showStylusHoverCursor) return;
      setHoverCursor(computeStylusHoverCursorProjection({
        x: event.clientX, y: event.clientY, brushDiameterPx: strokeWidth, tiltXDeg: event.tiltX, tiltYDeg: event.tiltY, twistDeg: event.twist,
      }));
    },
  });

  // T1(2/3손가락 홀드 스크럽) + T4(펜 호버 투영) + T5(팜 리젝션) + T12(400ms 터치-홀드 스포이드)
  useEffect(() => {
    if (!visible) {
      clearHoldTimer();
      clearScrubTimer();
      stopSampling();
      setHoverCursor(null);
      return;
    }
    const host = canvasHostRef.current;
    if (!host) return;
    eyedropperRef.current = new TouchHoldEyedropperController({ holdDelayMs, maxJitterPx: 10 });
    const guard = gestureGuardRef.current;
    const activeTouchIds = new Set<number>();

    let sampleFrame = 0;
    const showSample = ({ phase, x, y }: EyedropperLoupeState) => {
      if (phase === "sampling") setSampling({ x, y, sampledColor: latest.sampleColor(x, y) });
    };

    const readMonotonicNowMs = (): number =>
      typeof performance !== "undefined" && typeof performance.now === "function"
        ? performance.now()
        : Date.now();

    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Element | null;
      if (target?.closest("[data-studio-edge-quick-sliders], button, input, [role='dialog']")) {
        return;
      }
      const pointerType = normalizeTouchPointerType(event.pointerType);
      const nowMs = readMonotonicNowMs();
      const sample = {
        pointerId: event.pointerId,
        pointerType,
        x: event.clientX,
        y: event.clientY,
        width: event.width,
        height: event.height,
        timestampMs: nowMs,
      };
      if (latest.ignoredPalm(guard.onPointerDown(sample).rejected)) return;
      if (pointerType === "pen") {
        setHoverCursor(null);
        return;
      }
      if (pointerType !== "touch") return;

      activeTouchIds.add(event.pointerId);
      if (activeTouchIds.size === 1) {
        eyedropperRef.current.beginTouch(event.clientX, event.clientY, nowMs);
        clearHoldTimer();
        holdTimerRef.current = globalThis.setTimeout(() => {
          const state = eyedropperRef.current.updateTouch(
            event.clientX,
            event.clientY,
            readMonotonicNowMs(),
          );
          if (state.phase !== "sampling") return;
          latest.startSampling();
          restoreViewColorRef.current ??= showStudioLayersInOwnColor();
          showSample(state);
          // 거둔 획은 다음 화면에서 사라진다. 그 자리의 원고 색으로 다시 읽는다.
          sampleFrame = requestAnimationFrame(() => { sampleFrame = requestAnimationFrame(() => showSample(eyedropperRef.current.current())); });
        }, holdDelayMs);
      } else {
        // 멀티터치(2~3손가락) 진입 시 단일 터치 스포이드 취소 및 홀드 스크럽 폴링 시작
        // 모든 이벤트와 폴링이 동일한 단일 시계(readMonotonicNowMs)를 사용해 DOMHighResTimeStamp vs Epoch 불일치를 차단한다.
        clearHoldTimer();
        eyedropperRef.current.endTouch();
        stopSampling();
        if (scrubTimerRef.current === null) {
          scrubTimerRef.current = globalThis.setInterval(() => {
            const action = guard.pollHoldScrub(readMonotonicNowMs());
            if (action.type !== "none") latest.repeatHistory(action.type);
          }, 120);
        }
      }
    };

    const onPointerMove = (event: PointerEvent) => {
      if (event.pointerType === "pen" && event.buttons === 0) {
        latest.hoverPen(event);
        return;
      }
      if (event.pointerType !== "touch") return;
      const nowMs = readMonotonicNowMs();
      guard.onPointerMove({
        pointerId: event.pointerId,
        pointerType: "touch",
        x: event.clientX,
        y: event.clientY,
        timestampMs: nowMs,
      });
      if (activeTouchIds.size === 1) {
        const state = eyedropperRef.current.updateTouch(event.clientX, event.clientY, nowMs);
        if (state.phase === "idle") {
          clearHoldTimer();
          stopSampling();
        } else {
          showSample(state);
        }
      }
    };

    const onPointerUp = (event: PointerEvent) => {
      const pointerType = normalizeTouchPointerType(event.pointerType);
      const nowMs = readMonotonicNowMs();
      guard.onPointerUp({
        pointerId: event.pointerId,
        pointerType,
        x: event.clientX,
        y: event.clientY,
        timestampMs: nowMs,
      });
      if (pointerType === "touch") {
        activeTouchIds.delete(event.pointerId);
        if (activeTouchIds.size < 2) clearScrubTimer();
        clearHoldTimer();
        const prevEyedropper = eyedropperRef.current.endTouch();
        if (prevEyedropper.phase === "sampling") latest.pickColor(latest.sampleColor(prevEyedropper.x, prevEyedropper.y));
        stopSampling();
      }
    };

    const onPointerCancel = (event: PointerEvent) => {
      guard.onPointerCancel(event.pointerId);
      activeTouchIds.delete(event.pointerId);
      clearHoldTimer();
      clearScrubTimer();
      eyedropperRef.current.endTouch();
      stopSampling();
    };

    const onPointerLeave = () => {
      setHoverCursor(null);
    };

    host.addEventListener("pointerdown", onPointerDown);
    host.addEventListener("pointermove", onPointerMove);
    host.addEventListener("pointerup", onPointerUp);
    host.addEventListener("pointercancel", onPointerCancel);
    host.addEventListener("pointerleave", onPointerLeave);
    return () => {
      cancelAnimationFrame(sampleFrame);
      clearHoldTimer();
      clearScrubTimer();
      stopSampling();
      if (hudClearTimerRef.current !== null) globalThis.clearTimeout(hudClearTimerRef.current);
      host.removeEventListener("pointerdown", onPointerDown);
      host.removeEventListener("pointermove", onPointerMove);
      host.removeEventListener("pointerup", onPointerUp);
      host.removeEventListener("pointercancel", onPointerCancel);
      host.removeEventListener("pointerleave", onPointerLeave);
    };
  }, [canvasHostRef, clearHoldTimer, clearScrubTimer, holdDelayMs, latest, stopSampling, visible]);

  if (!visible) return null;

  const opacityPercent = Math.round(Math.max(0.05, Math.min(1, brushOpacity)) * 100);
  const maxSize = pixelPen ? STUDIO_PIXEL_PENCIL_MAX_STROKE_WIDTH : 200;
  const sizeRatio = Math.sqrt(Math.max(0, Math.min(maxSize, strokeWidth) - 1) / (maxSize - 1));

  const beginEdgeDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    dragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      baseSize: strokeWidth,
      baseOpacity: brushOpacity,
      axis: null,
    };
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // jsdom 안전 폴백
    }
  };

  const moveEdgeDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    const active = dragRef.current;
    if (!active || active.pointerId !== event.pointerId) return;
    event.preventDefault();
    const dx = event.clientX - active.startX;
    const dy = event.clientY - active.startY;
    if (active.axis === null) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) < AXIS_LOCK_PX) return;
      active.axis = Math.abs(dy) >= Math.abs(dx) ? "brush-size" : "brush-opacity";
      setDraggingKind(active.axis);
    }
    if (active.axis === "brush-size") {
      onStrokeWidthChange(evaluateEdgeQuickSlider({ kind: "brush-size", baseValue: active.baseSize, dragDeltaY: dy, trackHeightPx: 140, maxBrushSize: maxSize }));
    } else {
      // 오른쪽(왼손 배치면 왼쪽, 막대에서 종이 쪽)으로 끌면 진해진다.
      const towardPaper = handedness === "left" ? -dx : dx;
      onOpacityChange(evaluateEdgeQuickSlider({ kind: "brush-opacity", baseValue: active.baseOpacity, dragDeltaY: -towardPaper, trackHeightPx: OPACITY_TRACK_PX }));
    }
  };

  const endEdgeDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (dragRef.current?.pointerId !== event.pointerId) return;
    dragRef.current = null;
    setDraggingKind(null);
    try {
      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId);
      }
    } catch {
      // 안전 해제
    }
  };

  /** 위·아래 = 굵기, 왼쪽·오른쪽 = 진하기. Home/End는 굵기, Shift+Home/End는 진하기의 끝. */
  const handleSliderKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const step = event.shiftKey ? 28 : 12;
    const vertical = event.key === "ArrowUp" || event.key === "ArrowDown";
    const horizontal = event.key === "ArrowLeft" || event.key === "ArrowRight";
    if (event.key === "Home" || event.key === "End") {
      event.preventDefault();
      const toMax = event.key === "End";
      if (event.shiftKey) onOpacityChange(toMax ? 1 : 0.05);
      else onStrokeWidthChange(toMax ? maxSize : 1);
      return;
    }
    if (!vertical && !horizontal) return;
    event.preventDefault();
    const increase = event.key === "ArrowUp" || event.key === "ArrowRight";
    if (vertical) {
      onStrokeWidthChange(evaluateEdgeQuickSlider({ kind: "brush-size", baseValue: strokeWidth, dragDeltaY: increase ? -step : step, trackHeightPx: 140, maxBrushSize: maxSize }));
    } else {
      onOpacityChange(evaluateEdgeQuickSlider({ kind: "brush-opacity", baseValue: brushOpacity, dragDeltaY: increase ? -step : step, trackHeightPx: 140 }));
    }
  };

  const previewDot = Math.max(3, Math.min(PREVIEW_DOT_MAX_PX, strokeWidth));
  const liveDot = Math.max(1, strokeWidth * viewScale);
  const valueText = `${Math.round(strokeWidth)}px · ${opacityPercent}%`;

  return (
    <>
      {/* T12: 가장자리 막대 하나 — 세로로 끌면 굵기, 가로로 끌면 진하기. 끄는 동안 종이 위에 실제 굵기가 비친다. */}
      <aside
        aria-label={bt("가장자리 브러시 막대", "Edge brush bar")}
        data-studio-edge-quick-sliders="true"
        className={cn(
          "pointer-events-auto absolute top-1/2 z-[32] -translate-y-1/2 rounded-lg border border-line bg-panel p-1",
          handedness === "left" ? "right-2" : "left-2",
        )}
      >
        <div
          role="slider"
          tabIndex={0}
          aria-label={bt("브러시 굵기·진하기", "Brush size and opacity")}
          aria-keyshortcuts="ArrowUp ArrowDown ArrowLeft ArrowRight"
          aria-orientation="vertical"
          aria-valuemin={1}
          aria-valuemax={maxSize}
          aria-valuenow={Math.round(strokeWidth)}
          aria-valuetext={valueText}
          data-studio-edge-slider="brush"
          data-dragging={draggingKind ?? undefined}
          data-tooltip={bt("굵기·진하기", "Size · opacity")}
          data-tooltip-shortcut="↕ ↔"
          onPointerDown={beginEdgeDrag}
          onPointerMove={moveEdgeDrag}
          onPointerUp={endEdgeDrag}
          onPointerCancel={endEdgeDrag}
          onKeyDown={handleSliderKeyDown}
          className={cn(
            "relative flex h-40 min-w-11 w-12 cursor-move touch-none flex-col items-center justify-between rounded-md border px-1 py-2 transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
            draggingKind
              ? "border-accent bg-panel text-fg"
              : "border-transparent bg-panel text-fg-2 hover:border-line-strong hover:text-fg",
          )}
        >
          <span className="flex size-8 items-center justify-center" aria-hidden="true">
            <span
              data-studio-edge-preview-dot="true"
              className="block rounded-full ring-1 ring-line-strong"
              style={{ width: previewDot, height: previewDot, backgroundColor: currentColor, opacity: opacityPercent / 100 }}
            />
          </span>
          <span className="relative h-16 w-1 overflow-hidden rounded-full bg-line" aria-hidden="true">
            <span
              className="absolute inset-x-0 bottom-0 rounded-full bg-accent"
              style={{ height: `${Math.round(sizeRatio * 100)}%`, opacity: Math.max(0.35, opacityPercent / 100) }}
            />
          </span>
          <span className="flex flex-col items-center gap-1 text-xs font-semibold leading-none tabular-nums" aria-hidden="true">
            <span className={cn("whitespace-nowrap", draggingKind === "brush-size" && "text-accent")}>
              {Math.round(strokeWidth)}px
            </span>
            <span className={cn("whitespace-nowrap", draggingKind === "brush-opacity" && "text-accent")}>
              {opacityPercent}%
            </span>
          </span>
        </div>
      </aside>

      {/* 끄는 동안 종이 가운데에 실제 굵기·진하기 점을 비춘다. */}
      {draggingKind ? (
        <div
          aria-hidden="true"
          data-studio-edge-live-preview={draggingKind}
          className="pointer-events-none fixed left-1/2 top-1/2 z-[60] flex -translate-x-1/2 -translate-y-1/2 flex-col items-center gap-2"
        >
          <span
            className="block rounded-full ring-1 ring-line-strong"
            style={{ width: liveDot, height: liveDot, backgroundColor: currentColor, opacity: opacityPercent / 100 }}
          />
          <span className="rounded-full bg-panel/95 px-2.5 py-1 text-xs font-semibold tabular-nums text-fg">
            {draggingKind === "brush-size" ? `${Math.round(strokeWidth)}px` : `${opacityPercent}%`}
          </span>
        </div>
      ) : null}

      {/* T12: 400ms 터치-홀드 스포이드 루페 오버레이 */}
      {sampling ? (
        <div
          role="status"
          aria-live="polite"
          data-studio-touch-hold-eyedropper="true"
          style={{ left: `${sampling.x}px`, top: `${Math.max(56, sampling.y - 68)}px` }}
          className="pointer-events-none fixed z-[90] flex -translate-x-1/2 -translate-y-1/2 items-center gap-2 rounded-full border-2 border-line-strong bg-panel/95 px-3 py-1.5 text-xs font-semibold text-fg shadow-[var(--atelier-elevation-floating)]"
        >
          <span
            aria-hidden="true"
            className="size-6 rounded-full border border-line-strong"
            style={{ backgroundColor: sampling.sampledColor }}
          />
          <span className="flex flex-col leading-tight">
            <span className="inline-flex items-center gap-1 text-xs text-fg-3">
              <Pipette size={11} aria-hidden="true" />
              {bt("스포이드", "Eyedropper")}
            </span>
            <span className="font-mono text-xs uppercase tabular-nums">
              {sampling.sampledColor}
            </span>
          </span>
          <span
            aria-hidden="true"
            className="size-4 rounded-full border border-line"
            style={{ backgroundColor: currentColor }}
            title={bt("이전 색", "Previous colour")}
          />
        </div>
      ) : null}

      {/* T4: 스타일러스 호버 기울기·각도 미리보기 커서 */}
      {showStylusHoverCursor && hoverCursor ? (
        <div
          aria-hidden="true"
          data-studio-stylus-hover-cursor="true"
          style={{
            left: `${hoverCursor.cx}px`,
            top: `${hoverCursor.cy}px`,
            width: `${hoverCursor.majorAxisPx}px`,
            height: `${hoverCursor.minorAxisPx}px`,
            transform: `translate(-50%, -50%) rotate(${hoverCursor.rotationDeg}deg)`,
          }}
          className="pointer-events-none fixed z-[45] rounded-full border border-accent/80 bg-accent/10"
        />
      ) : null}

      {/* T1/T5 제스처 피드백 배지 */}
      {gestureHud ? (
        <div
          role="status"
          aria-live="polite"
          data-studio-touch-gesture-hud="true"
          className="pointer-events-none fixed bottom-20 left-1/2 z-[60] -translate-x-1/2 rounded-full border border-line-strong bg-panel/95 px-3.5 py-1.5 text-xs font-semibold text-fg shadow-[var(--atelier-elevation-dock)] break-keep"
        >
          {gestureHud}
        </div>
      ) : null}
    </>
  );
}
