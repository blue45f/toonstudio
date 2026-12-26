import {
  getStudioTactileReliefMode,
  resolveStudioTactileReliefProfileForBrush,
  type StudioTactileReliefMode,
} from "./brush/studio-tactile-physical-relief-runtime";

/**
 * Retained dynamic strokes are redrawn whenever Konva repaints their layer. Rebuilding every
 * unchanged stroke into fresh coverage tiles on each cursor frame is both redundant and extremely
 * expensive: one short G-pen stroke previously expanded into ~23k offscreen ellipse calls during
 * the following stroke. Keep a bounded LRU of immutable committed tile rasters instead.
 *
 * The cache is intentionally separate from the per-stroke 64 MiB admission budget. It holds about
 * 480 ordinary 258×258 RGBA tiles on desktop and 180 on mobile/low-memory devices, and is reclaimed
 * eagerly on eviction or Studio document teardown; active drafts never enter it, so pointer input
 * cannot fill the cache with one-frame previews.
 */
export const STUDIO_DYNAMIC_COVERAGE_COMMITTED_CACHE_BYTE_BUDGET =
  128 * 1024 * 1024;
export const STUDIO_DYNAMIC_COVERAGE_COMMITTED_CACHE_MOBILE_BYTE_BUDGET =
  48 * 1024 * 1024;

export interface StudioDynamicCoverageCommittedCacheDeviceProfile {
  readonly coarsePointer: boolean;
  readonly deviceMemoryGb: number | null;
}

export function resolveStudioDynamicCoverageCommittedCacheByteBudget(
  profile: StudioDynamicCoverageCommittedCacheDeviceProfile,
): number {
  const lowMemory = profile.deviceMemoryGb !== null
    && Number.isFinite(profile.deviceMemoryGb)
    && profile.deviceMemoryGb > 0
    && profile.deviceMemoryGb <= 4;
  return profile.coarsePointer || lowMemory
    ? STUDIO_DYNAMIC_COVERAGE_COMMITTED_CACHE_MOBILE_BYTE_BUDGET
    : STUDIO_DYNAMIC_COVERAGE_COMMITTED_CACHE_BYTE_BUDGET;
}

export function runtimeCommittedCoverageCacheByteBudget(): number {
  const browserNavigator = typeof globalThis.navigator === "undefined"
    ? null
    : globalThis.navigator as Navigator & { readonly deviceMemory?: number };
  const deviceMemory = browserNavigator?.deviceMemory;
  return resolveStudioDynamicCoverageCommittedCacheByteBudget({
    coarsePointer:
      globalThis.matchMedia?.("(pointer: coarse)").matches ?? false,
    deviceMemoryGb:
      typeof deviceMemory === "number" && Number.isFinite(deviceMemory)
        ? deviceMemory
        : null,
  });
}

/** Only media that actually receives the relief pass changes when the user toggles it.
 * Keep untouched line-art tiles in the bounded cache across such toggles.
 */
export function resolveCommittedCoverageReliefMode(brushId?: string): StudioTactileReliefMode {
  const mode = getStudioTactileReliefMode();
  if (mode === "off" || !brushId || resolveStudioTactileReliefProfileForBrush(brushId) === "none") {
    return "off";
  }
  return mode;
}
