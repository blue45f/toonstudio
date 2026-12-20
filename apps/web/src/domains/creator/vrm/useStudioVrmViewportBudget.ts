import { useCallback, useLayoutEffect, useRef, useState, useSyncExternalStore, type RefObject } from "react";
import { isStudioVrmLowEndHardwareDevice } from "./studio-vrm-gpu-capability";
import { resolveStudioVrmDisplayDpr, resolveStudioVrmStillPreviewDpr } from "./studio-vrm-render-policy";

function subscribeVisibility(notify: () => void): () => void {
  document.addEventListener("visibilitychange", notify);
  return () => document.removeEventListener("visibilitychange", notify);
}
function visibleSnapshot(): boolean {
  return typeof document === "undefined" || document.visibilityState !== "hidden";
}

function resolveInitialStudioVrmDisplayDpr(): number {
  if (typeof window === "undefined") return 1;
  const deviceDpr = Number.isFinite(window.devicePixelRatio) && window.devicePixelRatio > 0
    ? window.devicePixelRatio
    : 1;
  const coarse = typeof matchMedia === "function" ? matchMedia("(pointer: coarse)").matches : true;
  if (coarse && isStudioVrmLowEndHardwareDevice()) return Math.min(deviceDpr, 1);
  return Math.min(deviceDpr, 2);
}

/** 표시 예산만 조정하고 내보내기 중에는 기존 작업면 배율을 유지한다. */
export function useStudioVrmViewportBudget(
  ref: RefObject<HTMLElement | null> | undefined,
  captureActive: boolean,
  stillPreview = false,
) {
  const [dpr, setDpr] = useState(resolveInitialStudioVrmDisplayDpr);
  const [detailDpr, setDetailDpr] = useState<number>();
  const visible = useSyncExternalStore(subscribeVisibility, visibleSnapshot, () => true);
  const eligible = stillPreview && visible && !captureActive && detailDpr !== undefined;
  const [moving, setMoving] = useState(false);
  const settleTimer = useRef<number | undefined>(undefined);
  const listener = useRef<(() => void) | undefined>(undefined);
  // 카메라의 관성 이동까지 끝나면 한 번만 복원한다. 연속 이동 중에는 타이머만 갱신한다.
  const onCameraChange = useCallback(function changed() {
    if (!eligible || listener.current !== changed) return;
    if (settleTimer.current === undefined) setMoving(true);
    else window.clearTimeout(settleTimer.current);
    settleTimer.current = window.setTimeout(() => {
      settleTimer.current = undefined;
      setMoving(false);
    }, 180);
  }, [eligible]);
  useLayoutEffect(() => {
    if (!eligible) {
      setMoving(false);
      return;
    }
    // 캡처·탭 숨김·편집 모드 전환 뒤에는 이전 컨트롤의 늦은 change도 무시한다.
    listener.current = onCameraChange;
    return () => {
      listener.current = undefined;
      window.clearTimeout(settleTimer.current);
      settleTimer.current = undefined;
    };
  }, [eligible, onCameraChange]);

  useLayoutEffect(() => {
    const element = ref?.current;
    if (!element || captureActive) return;
    const query = typeof matchMedia === "function" ? matchMedia("(pointer: coarse)") : null;
    let frame = 0;
    const measure = () => {
      frame = 0;
      const rect = element.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) {
        setDetailDpr(undefined);
        return;
      }
      const coarse = query?.matches ?? true;
      const lowEndHardware = isStudioVrmLowEndHardwareDevice();
      const budget = {
        width: rect.width, height: rect.height, devicePixelRatio: window.devicePixelRatio,
        coarse, lowEndMobile: coarse && lowEndHardware,
      };
      setDpr(resolveStudioVrmDisplayDpr(budget));
      setDetailDpr(stillPreview ? resolveStudioVrmStillPreviewDpr(budget, lowEndHardware) : undefined);
    };
    const schedule = () => {
      if (!frame) frame = window.requestAnimationFrame(measure);
    };
    measure();
    const observer = typeof ResizeObserver === "function" ? new ResizeObserver(schedule) : null;
    observer?.observe(element);
    query?.addEventListener("change", schedule);
    window.addEventListener("resize", schedule);
    const visualViewport = window.visualViewport ?? null;
    visualViewport?.addEventListener("resize", schedule);
    return () => {
      window.cancelAnimationFrame(frame);
      observer?.disconnect();
      query?.removeEventListener("change", schedule);
      window.removeEventListener("resize", schedule);
      visualViewport?.removeEventListener("resize", schedule);
    };
  }, [captureActive, ref, stillPreview]);
  return {
    dpr, visible,
    stillDpr: eligible && !moving ? detailDpr : undefined,
    onCameraChange: eligible ? onCameraChange : undefined,
  };
}
