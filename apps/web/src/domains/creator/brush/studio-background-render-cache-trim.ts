import { disposeStudioDynamicCoverageCommittedCache } from "../studio-dynamic-brush-coverage-renderer";
import { releaseStudioOilRibbonIncrementalCache } from "./studio-oil-live-paint";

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
  options.releaseIdlePostprocessWorker?.();
}
