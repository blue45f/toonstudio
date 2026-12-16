import { lazy } from "react";

export const LazyStudioOffscreenPaintRasterLayer = lazy(() =>
  import("../render/StudioOffscreenPaintRasterLayer").then((mod) => ({
    default: mod.StudioOffscreenPaintRasterLayer,
  })),
);
