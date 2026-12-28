import { disposeStudioDynamicCoverageCommittedCache } from "../studio-dynamic-brush-coverage-renderer";
import { trimStudioScreenPicturePoolForBackground } from "../render/studio-screen-picture-pool";
import { clearStudioBrushGrainTileCache } from "./studio-brush-grain-tile";
import { releaseStudioOilRibbonIncrementalCache } from "./studio-oil-live-paint";
import { clearStudioAngledNibCoverageIncrementalCache } from "./studio-stroke-local-coverage";
import { clearStudioWetRibbonCanvasCache } from "./studio-wet-ribbon-canvas-cache";

export interface StudioBackgroundRenderCacheTrimOptions {
  readonly releaseIdlePostprocessWorker?: () => void;
}

/**
 * Releases regenerable offscreen/tile render caches and warm idle Workers when the tab enters
 * background (`visibilitychange: hidden` / `pagehide`), lowering iOS Safari Jetsam pressure
 * without disturbing pending strokes or committed document authority.
 */
export function trimStudioBackgroundRenderCaches(
  options: StudioBackgroundRenderCacheTrimOptions = {},
): void {
  disposeStudioDynamicCoverageCommittedCache();
  releaseStudioOilRibbonIncrementalCache();
  clearStudioWetRibbonCanvasCache();
  clearStudioBrushGrainTileCache();
  clearStudioAngledNibCoverageIncrementalCache();
  trimStudioScreenPicturePoolForBackground();
  options.releaseIdlePostprocessWorker?.();
}
