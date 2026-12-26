import { useEffect, useMemo, useRef, useState } from "react";

import type { StudioUiDensityMode } from "../studio-ui-density";
import {
  DeferredChromeTransitionQueue,
  resolveStudioChromeBudget,
  type StudioChromeBudgetResult,
} from "./studio-chrome-layout";

export interface UseStudioCanvasBudgetOptions {
  readonly isMobile: boolean;
  readonly leftPanelOpen: boolean;
  readonly rightPanelOpen: boolean;
  readonly densityMode: StudioUiDensityMode;
  readonly contextRowRequested: boolean;
  readonly isDrawingStroke?: boolean;
}

export function useStudioCanvasBudget(options: UseStudioCanvasBudgetOptions): {
  readonly budget: StudioChromeBudgetResult;
  readonly scheduleChromeChange: (apply: () => void) => "applied" | "deferred-after-stroke";
} {
  const [viewport, setViewport] = useState<{ readonly width: number; readonly height: number }>(() => {
    if (typeof window === "undefined") return { width: 1440, height: 900 };
    return {
      width: window.innerWidth || 1440,
      height: window.innerHeight || 900,
    };
  });
  const queueRef = useRef<DeferredChromeTransitionQueue | null>(null);
  if (!queueRef.current) {
    queueRef.current = new DeferredChromeTransitionQueue();
  }

  useEffect(() => {
    queueRef.current?.setStrokeActive(options.isDrawingStroke === true);
  }, [options.isDrawingStroke]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    let disposed = false;
    const onResize = () => {
      const next = { width: window.innerWidth || 1440, height: window.innerHeight || 900 };
      queueRef.current?.schedule(() => {
        if (disposed) return;
        setViewport((prev) => (prev.width === next.width && prev.height === next.height ? prev : next));
      });
    };
    window.addEventListener("resize", onResize, { passive: true });
    return () => {
      disposed = true;
      window.removeEventListener("resize", onResize);
      // Flush pending closures as no-ops (disposed=true) so unmounted state/refs aren't retained.
      queueRef.current?.flushAfterStroke();
    };
  }, []);

  const budget = useMemo(
    () =>
      resolveStudioChromeBudget({
        viewportWidth: viewport.width,
        viewportHeight: viewport.height,
        isMobile: options.isMobile,
        leftPanelOpen: options.leftPanelOpen,
        rightPanelOpen: options.rightPanelOpen,
        densityMode: options.densityMode,
        contextRowRequested: options.contextRowRequested,
      }),
    [
      options.contextRowRequested,
      options.densityMode,
      options.isMobile,
      options.leftPanelOpen,
      options.rightPanelOpen,
      viewport.height,
      viewport.width,
    ],
  );

  return {
    budget,
    scheduleChromeChange: (apply) => queueRef.current!.schedule(apply),
  };
}
