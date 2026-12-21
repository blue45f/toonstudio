import { useEffect, useLayoutEffect, useRef } from "react";

import {
  clearStudioWetRibbonCanvasCache,
  trimStudioWetRibbonCanvasCache,
} from "../../brush/studio-wet-ribbon-canvas-cache";
import { disposeStudioDynamicCoverageCommittedCache } from "../../studio-dynamic-brush-coverage-renderer";

const STUDIO_TRANSIENT_BRUSH_CACHE_IDLE_MS = 30_000;

/**
 * Serializes raster publications and owns their cancellation boundary.
 * The actor-local tail preserves Lamport ordering while unmount cleanup and 30s idle soft-recycle
 * (paused throughout active pointer strokes and armed on pointer release) prevent cross-document
 * uploads or unbounded offscreen brush backing stores.
 */
export function useStudioRasterPublicationRuntime() {
  const studioRasterPublicationTailRef = useRef<Promise<void>>(Promise.resolve());
  const studioRasterPublicationControllersRef = useRef(new Set<AbortController>());
  const studioFilterMaskPublicationClockRef = useRef(0);
  const studioFilterMaskPublicationGenerationRef = useRef(new Map<string, number>());

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.addEventListener !== "function") {
      return undefined;
    }
    let idleTimer: ReturnType<typeof setTimeout> | null = null;
    const activePointerIds = new Set<number>();
    const clearIdleTrim = (): void => {
      if (idleTimer !== null) {
        clearTimeout(idleTimer);
        idleTimer = null;
      }
    };
    const armIdleTrim = (): void => {
      clearIdleTrim();
      if (activePointerIds.size > 0) return;
      idleTimer = setTimeout(() => {
        idleTimer = null;
        if (activePointerIds.size === 0) {
          trimStudioWetRibbonCanvasCache();
        }
      }, STUDIO_TRANSIENT_BRUSH_CACHE_IDLE_MS);
    };
    const handlePointerDown = (event: PointerEvent): void => {
      activePointerIds.add(typeof event.pointerId === "number" ? event.pointerId : 0);
      clearIdleTrim();
    };
    const handlePointerEnd = (event: PointerEvent): void => {
      if (typeof event.pointerId === "number") {
        activePointerIds.delete(event.pointerId);
      } else {
        activePointerIds.clear();
      }
      if (activePointerIds.size === 0) armIdleTrim();
    };
    const handleWindowBlur = (): void => {
      activePointerIds.clear();
      armIdleTrim();
    };
    armIdleTrim();
    window.addEventListener("pointerdown", handlePointerDown, { passive: true });
    window.addEventListener("pointerup", handlePointerEnd, { passive: true });
    window.addEventListener("pointercancel", handlePointerEnd, { passive: true });
    window.addEventListener("blur", handleWindowBlur);
    return () => {
      clearIdleTrim();
      activePointerIds.clear();
      window.removeEventListener("pointerdown", handlePointerDown);
      window.removeEventListener("pointerup", handlePointerEnd);
      window.removeEventListener("pointercancel", handlePointerEnd);
      window.removeEventListener("blur", handleWindowBlur);
    };
  }, []);

  useLayoutEffect(() => () => {
    studioFilterMaskPublicationClockRef.current += 1;
    studioFilterMaskPublicationGenerationRef.current.clear();
    for (const controller of studioRasterPublicationControllersRef.current) {
      controller.abort(new DOMException("래스터 편집 세션이 종료됐어요.", "AbortError"));
    }
    studioRasterPublicationControllersRef.current.clear();
    disposeStudioDynamicCoverageCommittedCache();
    clearStudioWetRibbonCanvasCache();
  }, []);

  return {
    studioFilterMaskPublicationClockRef,
    studioFilterMaskPublicationGenerationRef,
    studioRasterPublicationControllersRef,
    studioRasterPublicationTailRef,
  } as const;
}
