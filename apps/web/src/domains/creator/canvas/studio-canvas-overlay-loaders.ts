import { lazyRetry } from "@/shared/lib/lazy-retry";

/** 캔버스가 필요할 때만 부르는 레이어. 캔버스를 짓는 파일은 여기서 가져다 쓰고 직접 부르지 않는다. */
export const LazyStudioOffscreenPaintRasterLayer = lazyRetry(
  () => import("../render/StudioOffscreenPaintRasterLayer").then((mod) => ({
    default: mod.StudioOffscreenPaintRasterLayer,
  })),
  "StudioOffscreenPaintRasterLayer",
);

export const LazyStudioPrintFrameLayer = lazyRetry(
  () => import("./StudioPrintFrameLayer").then((mod) => ({ default: mod.StudioPrintFrameLayer })),
  "StudioPrintFrameLayer",
);

export const LazyStudioCanvasStatusRail = lazyRetry(
  () => import("./StudioCanvasStatusRail").then((mod) => ({ default: mod.StudioCanvasStatusRail })),
  "StudioCanvasStatusRail",
);

export const LazyStudioCanvasGuideOverlayLayers = lazyRetry(
  () => import("./StudioCanvasGuideLayers").then((mod) => ({ default: mod.StudioCanvasGuideOverlayLayers })),
  "StudioCanvasGuideOverlayLayers",
);

export const LazyStudioCinematicCanvasWelcome = lazyRetry(
  () => import("./StudioCinematicCanvasWelcome").then((mod) => ({ default: mod.StudioCinematicCanvasWelcome })),
  "StudioCinematicCanvasWelcome",
);
