import { useCallback, useEffect, useRef, type PointerEvent as ReactPointerEvent } from "react";

const RIPPLE_DURATION_MS = 320;

function isRippleBlocked(): boolean {
  if (typeof window === "undefined") return true;
  if (typeof document !== "undefined" && document.documentElement.getAttribute("data-design-theme") === "contrast") {
    return true;
  }
  if (typeof window.matchMedia !== "function") return false;
  try {
    return (
      window.matchMedia("(prefers-reduced-motion: reduce)").matches ||
      window.matchMedia("(forced-colors: active)").matches
    );
  } catch {
    return false;
  }
}

/**
 * 클릭·터치 좌표를 `--ripple-x` / `--ripple-y`로 찍고 `.fx-ripple[data-ripple-active="true"]`
 * 컴포지터 잉크 파동을 1회 발화하는 경량 촉각 훅.
 */
export function useTactileRipple() {
  const timersRef = useRef<Map<HTMLElement, number>>(new Map());

  useEffect(() => {
    const activeTimers = timersRef.current;
    return () => {
      for (const timer of activeTimers.values()) {
        window.clearTimeout(timer);
      }
      activeTimers.clear();
    };
  }, []);

  const triggerRipple = useCallback((event: ReactPointerEvent<HTMLElement>) => {
    if (event.button > 0 || isRippleBlocked()) return;
    const target = event.currentTarget;
    const rect = target.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    const xPct = Math.max(0, Math.min(100, ((event.clientX - rect.left) / rect.width) * 100));
    const yPct = Math.max(0, Math.min(100, ((event.clientY - rect.top) / rect.height) * 100));

    const prevTimer = timersRef.current.get(target);
    if (prevTimer !== undefined) {
      window.clearTimeout(prevTimer);
    }

    const xFormatted = `${xPct.toFixed(1)}%`;
    const yFormatted = `${yPct.toFixed(1)}%`;
    target.style.setProperty("--ripple-x", xFormatted);
    target.style.setProperty("--ripple-y", yFormatted);
    target.style.setProperty("--fx-origin-x", xFormatted);
    target.style.setProperty("--fx-origin-y", yFormatted);
    target.dataset.rippleActive = "false";
    // 연속 탭 시에도 새 좌표에서 파동이 다시 시작되도록 다음 프레임에 활성화한다.
    const activate = () => {
      target.dataset.rippleActive = "true";
      const timer = window.setTimeout(() => {
        target.dataset.rippleActive = "false";
        timersRef.current.delete(target);
      }, RIPPLE_DURATION_MS);
      timersRef.current.set(target, timer);
    };

    if (typeof requestAnimationFrame === "function") {
      requestAnimationFrame(activate);
    } else {
      activate();
    }
  }, []);

  return { triggerRipple };
}
