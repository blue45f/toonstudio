import { useCallback, useEffect, useRef, type PointerEvent as ReactPointerEvent, type RefObject } from "react";

export interface UsePointerTiltOptions {
  /** 최대 3D 기울기 각도(deg). 표지 카드는 5~6, 대형 무대는 3.5~4.5 권장. */
  readonly maxTilt?: number;
  /** 외부 정지 상태(예: useAtelierMotion paused/calm)일 때 틸트와 시차를 비활성화한다. */
  readonly disabled?: boolean;
  /** 터치 기기 탭 다운 시 적용할 미세 침강 비율(0~1). 기본 0.45. */
  readonly touchTiltRatio?: number;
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

function isMotionBlockedByEnvironment(): boolean {
  if (typeof window === "undefined") return true;
  if (typeof document !== "undefined") {
    const theme = document.documentElement.getAttribute("data-design-theme");
    if (theme === "contrast") return true;
  }
  if (typeof window.matchMedia !== "function") return false;
  try {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return true;
    if (window.matchMedia("(forced-colors: active)").matches) return true;
  } catch {
    return false;
  }
  return false;
}

function supportsFineHover(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
  try {
    return window.matchMedia("(hover: hover) and (pointer: fine)").matches;
  } catch {
    return false;
  }
}

function resetTiltVariables(element: HTMLElement | null): void {
  if (!element) return;
  element.dataset.tiltActive = "false";
  element.style.setProperty("--tilt-rx", "0deg");
  element.style.setProperty("--tilt-ry", "0deg");
  element.style.setProperty("--sheen-x", "50%");
  element.style.setProperty("--sheen-y", "50%");
  element.style.setProperty("--stage-px", "0");
  element.style.setProperty("--stage-py", "0");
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
  const { maxTilt = 6, disabled = false, touchTiltRatio = 0.45 } = options;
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
    resetTiltVariables(ref.current);
  }, [cancelPendingFrame]);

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
      const rx = -ny * maxTilt * tiltScale;
      const ry = nx * maxTilt * tiltScale;

      element.dataset.tiltActive = "true";
      element.style.setProperty("--tilt-rx", `${rx.toFixed(2)}deg`);
      element.style.setProperty("--tilt-ry", `${ry.toFixed(2)}deg`);
      element.style.setProperty("--sheen-x", `${(xRatio * 100).toFixed(1)}%`);
      element.style.setProperty("--sheen-y", `${(yRatio * 100).toFixed(1)}%`);
      element.style.setProperty("--stage-px", nx.toFixed(3));
      element.style.setProperty("--stage-py", ny.toFixed(3));
    },
    [maxTilt],
  );

  const onPointerEnter = useCallback(
    (event: ReactPointerEvent<T>) => {
      if (disabled || event.pointerType === "touch" || isMotionBlockedByEnvironment() || !supportsFineHover()) {
        return;
      }
      const element = ref.current ?? event.currentTarget;
      const rect = element.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      rectRef.current = rect;
      element.dataset.tiltActive = "true";
    },
    [disabled],
  );

  const onPointerDown = useCallback(
    (event: ReactPointerEvent<T>) => {
      if (disabled || event.pointerType !== "touch" || isMotionBlockedByEnvironment()) return;
      const element = ref.current ?? event.currentTarget;
      const rect = element.getBoundingClientRect();
      applyFromPoint(element, rect, event.clientX, event.clientY, touchTiltRatio);
    },
    [applyFromPoint, disabled, touchTiltRatio],
  );

  const onPointerMove = useCallback(
    (event: ReactPointerEvent<T>) => {
      if (disabled || event.pointerType === "touch" || isMotionBlockedByEnvironment() || !supportsFineHover()) {
        return;
      }
      const element = ref.current ?? event.currentTarget;
      if (!rectRef.current) {
        const rect = element.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) return;
        rectRef.current = rect;
      }
      pointerRef.current = { x: event.clientX, y: event.clientY };
      if (frameRef.current !== null) return;

      if (typeof requestAnimationFrame !== "function") {
        if (rectRef.current) {
          applyFromPoint(element, rectRef.current, pointerRef.current.x, pointerRef.current.y, 1);
        }
        return;
      }

      frameRef.current = requestAnimationFrame(() => {
        frameRef.current = null;
        const currentEl = ref.current;
        const currentRect = rectRef.current;
        if (!currentEl || !currentRect) return;
        applyFromPoint(currentEl, currentRect, pointerRef.current.x, pointerRef.current.y, 1);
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
