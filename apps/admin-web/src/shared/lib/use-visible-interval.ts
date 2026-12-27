import { useEffect, useRef } from "react";

export interface UseVisibleIntervalOptions {
  readonly enabled?: boolean;
  readonly refreshOnFocus?: boolean;
  readonly refreshImmediatelyOnVisible?: boolean;
}

/**
 * 문서가 보이는 동안에만 주기 콜백을 실행하고, 다시 보일 때 주기가 지났거나
 * 즉시 갱신 옵션이 켜져 있으면 바로 한 번 실행한다.
 */
export function useVisibleInterval(
  callback: () => void,
  intervalMs: number,
  options: UseVisibleIntervalOptions = {},
): void {
  const { enabled = true, refreshOnFocus = false, refreshImmediatelyOnVisible = false } = options;
  const callbackRef = useRef(callback);

  useEffect(() => {
    callbackRef.current = callback;
  }, [callback]);

  useEffect(() => {
    if (!enabled || intervalMs <= 0) return;

    let timer: ReturnType<typeof globalThis.setInterval> | null = null;
    let lastTickAt = Date.now();
    const isVisible = () => typeof document === "undefined" || document.visibilityState === "visible";

    const stopTimer = () => {
      if (timer !== null) {
        globalThis.clearInterval(timer);
        timer = null;
      }
    };

    const tick = () => {
      lastTickAt = Date.now();
      callbackRef.current();
    };

    const startTimer = () => {
      if (timer !== null) return;
      timer = globalThis.setInterval(() => {
        if (!isVisible()) {
          stopTimer();
          return;
        }
        tick();
      }, intervalMs);
    };

    const handleVisibility = () => {
      if (!isVisible()) {
        stopTimer();
        return;
      }
      if (refreshImmediatelyOnVisible || Date.now() - lastTickAt >= intervalMs) {
        tick();
      }
      startTimer();
    };

    const handleFocus = () => {
      if (isVisible()) tick();
    };

    if (isVisible()) startTimer();
    if (typeof document !== "undefined") {
      document.addEventListener("visibilitychange", handleVisibility);
    }
    if (refreshOnFocus && typeof window !== "undefined") {
      window.addEventListener("focus", handleFocus);
    }

    return () => {
      stopTimer();
      if (typeof document !== "undefined") {
        document.removeEventListener("visibilitychange", handleVisibility);
      }
      if (refreshOnFocus && typeof window !== "undefined") {
        window.removeEventListener("focus", handleFocus);
      }
    };
  }, [enabled, intervalMs, refreshOnFocus, refreshImmediatelyOnVisible]);
}
