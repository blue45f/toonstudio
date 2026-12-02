import { useCallback, useEffect, useRef, type PointerEvent as ReactPointerEvent, type RefObject } from "react";

export interface UsePointerTiltOptions {
  /** 최대 3D 기울기 각도(deg). 표지 카드는 5~6, 대형 무대는 3.5~4.5 권장. */
  readonly maxTilt?: number;
  /** 외부 정지 상태(예: useAtelierMotion paused/calm)일 때 틸트와 시차를 비활성화한다. */
  readonly disabled?: boolean;
  /** 터치 기기 탭 다운 시 적용할 미세 침강 비율(0~1). 기본 0.45. */
  readonly touchTiltRatio?: number;
  /** 3D 원근 거리(px). 설정 시 `--stage-perspective` CSS 변수를 주입한다. */
  readonly perspectivePx?: number;
  /** 포인터 위치 기반 스페큘러 림 광택(`--sheen-x`/`--sheen-y`) 활성화 여부. 기본 true. */
  readonly enableSpecularRim?: boolean;
}

export interface PointerTiltBinding<T extends HTMLElement> {
  readonly ref: RefObject<T | null>;
  readonly handlers: {
    readonly onPointerEnter: (event: ReactPointerEvent<T>) => void;
    readonly onPointerDown: (event: ReactPointerEvent<T>) => void;
    readonly onPointerMove: (event: ReactPointerEvent<T>) => void;
    readonly onPointerUp: (event: ReactPointerEvent<T>) => void;
    readonly onPointerLeave: (event: ReactPointerEvent<T>) => void;
    readonly onPointerCancel: (event: ReactPointerEvent<T>) => void;
  };
  readonly reset: () => void;
}

function matchesMedia(query: string): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
  try {
    return window.matchMedia(query).matches;
  } catch {
    return false;
  }
}

function isMotionBlockedByEnvironment(): boolean {
  if (typeof window === "undefined") return true;
  if (typeof document !== "undefined" && document.documentElement.getAttribute("data-design-theme") === "contrast") {
    return true;
  }
  return matchesMedia("(prefers-reduced-motion: reduce)") || matchesMedia("(forced-colors: active)");
}

const supportsFineHover = (): boolean => matchesMedia("(hover: hover) and (pointer: fine)");

function writeTiltVariables(
  el: HTMLElement | null,
  active: boolean,
  rx: number,
  ry: number,
  xPct: string | null,
  yPct: string | null,
  px: string,
  py: string,
  rim = true,
  perspective?: number,
): void {
  if (!el) return;
  const s = el.style;
  const set = (k: string, v: string) => s.setProperty(k, v);
  el.dataset.tiltActive = String(active);
  el.dataset.specularRim = String(rim);
  set("--tilt-rx", active ? `${rx.toFixed(2)}deg` : "0deg");
  set("--tilt-ry", active ? `${ry.toFixed(2)}deg` : "0deg");
  if (rim && xPct && yPct) {
    set("--sheen-x", xPct);
    set("--sheen-y", yPct);
  } else {
    s.removeProperty("--sheen-x");
    s.removeProperty("--sheen-y");
  }
  if (typeof perspective === "number" && Number.isFinite(perspective) && perspective > 0) {
    set("--stage-perspective", `${Math.round(perspective)}px`);
  }
  set("--stage-px", px);
  set("--stage-py", py);
}

function canTrackHoverTilt(disabled: boolean, pointerType: string): boolean {
  return !disabled && pointerType !== "touch" && !isMotionBlockedByEnvironment() && supportsFineHover();
}

function readTiltRect(element: HTMLElement): DOMRect | null {
  const rect = element.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0 ? rect : null;
}

function clampUnit(value: number): number {
  return Math.max(0, Math.min(1, value));
}

/**
 * 프레임당 1회 rAF 쓰로틀로 3D 원근 틸트(`--tilt-rx`/`--tilt-ry`), 방향성 광택(`--sheen-x`/`--sheen-y`),
 * 멀티 레이어 시차(`--stage-px`/`--stage-py`) CSS 변수만 갱신하는 경량 촉각 훅.
 * React 리렌더와 레이아웃 스래싱을 일으키지 않으며, 모션 감소·고대비·강제 색상 환경에서는 무동작한다.
 */
export function usePointerTilt<T extends HTMLElement = HTMLDivElement>(
  options: UsePointerTiltOptions = {},
): PointerTiltBinding<T> {
  const {
    maxTilt = 6,
    disabled = false,
    touchTiltRatio = 0.45,
    perspectivePx,
    enableSpecularRim = true,
  } = options;
  const ref = useRef<T | null>(null);
  const rectRef = useRef<DOMRect | null>(null);
  const frameRef = useRef<number | null>(null);
  const pointerRef = useRef({ x: 0, y: 0 });

  const cancelPendingFrame = useCallback(() => {
    if (frameRef.current !== null && typeof cancelAnimationFrame === "function") {
      cancelAnimationFrame(frameRef.current);
      frameRef.current = null;
    }
  }, []);

  const reset = useCallback(() => {
    cancelPendingFrame();
    rectRef.current = null;
    writeTiltVariables(ref.current, false, 0, 0, "50%", "50%", "0", "0", enableSpecularRim, perspectivePx);
  }, [cancelPendingFrame, enableSpecularRim, perspectivePx]);

  useEffect(() => {
    if (disabled) reset();
  }, [disabled, reset]);

  useEffect(() => () => {
    cancelPendingFrame();
  }, [cancelPendingFrame]);

  const applyFromPoint = useCallback(
    (element: T, rect: DOMRect, clientX: number, clientY: number, tiltScale: number) => {
      if (rect.width <= 0 || rect.height <= 0) return;
      const xRatio = clampUnit((clientX - rect.left) / rect.width);
      const yRatio = clampUnit((clientY - rect.top) / rect.height);
      const nx = (xRatio - 0.5) * 2;
      const ny = (yRatio - 0.5) * 2;
      writeTiltVariables(
        element,
        true,
        -ny * maxTilt * tiltScale,
        nx * maxTilt * tiltScale,
        `${(xRatio * 100).toFixed(1)}%`,
        `${(yRatio * 100).toFixed(1)}%`,
        nx.toFixed(3),
        ny.toFixed(3),
        enableSpecularRim,
        perspectivePx,
      );
    },
    [enableSpecularRim, maxTilt, perspectivePx],
  );

  const onPointerEnter = useCallback(
    (event: ReactPointerEvent<T>) => {
      if (!canTrackHoverTilt(disabled, event.pointerType)) return;
      const element = ref.current ?? event.currentTarget;
      const rect = readTiltRect(element);
      if (!rect) return;
      rectRef.current = rect;
      element.dataset.tiltActive = "true";
    },
    [disabled],
  );

  const onPointerDown = useCallback(
    (event: ReactPointerEvent<T>) => {
      if (disabled || event.pointerType !== "touch" || isMotionBlockedByEnvironment()) return;
      const element = ref.current ?? event.currentTarget;
      applyFromPoint(element, element.getBoundingClientRect(), event.clientX, event.clientY, touchTiltRatio);
    },
    [applyFromPoint, disabled, touchTiltRatio],
  );

  const onPointerMove = useCallback(
    (event: ReactPointerEvent<T>) => {
      if (!canTrackHoverTilt(disabled, event.pointerType)) return;
      const element = ref.current ?? event.currentTarget;
      rectRef.current ??= readTiltRect(element);
      if (!rectRef.current) return;
      pointerRef.current = { x: event.clientX, y: event.clientY };
      if (frameRef.current !== null) return;

      if (typeof requestAnimationFrame !== "function") {
        applyFromPoint(element, rectRef.current, pointerRef.current.x, pointerRef.current.y, 1);
        return;
      }

      frameRef.current = requestAnimationFrame(() => {
        frameRef.current = null;
        if (ref.current && rectRef.current) {
          applyFromPoint(ref.current, rectRef.current, pointerRef.current.x, pointerRef.current.y, 1);
        }
      });
    },
    [applyFromPoint, disabled],
  );

  const onPointerUp = useCallback(
    (event: ReactPointerEvent<T>) => {
      if (event.pointerType === "touch") reset();
    },
    [reset],
  );

  const onPointerLeave = useCallback(() => {
    reset();
  }, [reset]);

  const onPointerCancel = useCallback(() => {
    reset();
  }, [reset]);

  return {
    ref,
    handlers: {
      onPointerEnter,
      onPointerDown,
      onPointerMove,
      onPointerUp,
      onPointerLeave,
      onPointerCancel,
    },
    reset,
  };
}
