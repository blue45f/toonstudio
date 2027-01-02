/**
 * Committed coverage tile LRU cache, tile post-processing, offscreen surface preparation, and
 * streaming/cached tile compositing onto destination contexts.
 */

import { resetStudioBrushR8GrainRegistry } from "../studio-brush-r8-grain-runtime";
import { clearStudioBrushSoftFalloffStampCache } from "../studio-brush-soft-falloff-stamp";
import {
  clearStudioBrushTextureStampCache,
  parseStudioBrushTextureStampColor,
} from "../studio-brush-textured-stamp";
import { resolveCommittedCoverageReliefMode, runtimeCommittedCoverageCacheByteBudget } from "../studio-dynamic-coverage-cache-policy";
import { acquireTileCanvas, releaseTileCanvas, trimTileCanvasPool } from "../studio-dynamic-brush-tile-pool";
import {
  applyStudioTactileReliefToImageData,
  getStudioTactileReliefMode,
  resolveStudioTactileReliefProfileForBrush,
  type StudioTactileReliefMode,
} from "../studio-tactile-physical-relief-runtime";
import {
  applyVividWatercolorEdgeToImageData,
  getPhysicalMediaBridgeRuntime,
  isPhysicalMediaBridgePin,
  preloadPhysicalMediaBridgeRuntime,
  resolveRecommendedEnhancementsForBrushId,
} from "../studio-watercolor-and-bristle-enhancements";
import {
  STUDIO_DYNAMIC_COVERAGE_ACTIVE_BYTE_BUDGET,
  STUDIO_DYNAMIC_COVERAGE_ACTIVE_TILE_MARK_REFERENCE_BUDGET,
  STUDIO_DYNAMIC_COVERAGE_COMMITTED_BYTE_BUDGET,
  STUDIO_DYNAMIC_COVERAGE_COMMITTED_TILE_MARK_REFERENCE_BUDGET,
  STUDIO_DYNAMIC_COVERAGE_TILE_BLEED_PIXELS,
  STUDIO_DYNAMIC_COVERAGE_TILE_PIXEL_SIZE,
  clampAlpha,
  defaultSurfaceFactory,
  markIsValid,
  markSubObjectIsImmutable,
  type PreparedTile,
  type StudioCoverageSurface,
  type StudioCoverageSurfaceContext,
  type StudioCoverageSurfaceFactory,
  type StudioDynamicBrushCoverageDestinationContext,
  type StudioDynamicBrushCoverageMark,
  type StudioDynamicBrushCoverageRenderOptions,
  type StudioDynamicBrushCoverageRenderResult,
  type StudioDynamicCoverageCommittedCacheKey,
  type TileBin,
  type TilePlan,
  type TilePostProcessOptions,
} from "./contracts";
import { renderStudioDynamicBrushCoverageMark } from "./mark-compositor";
import {
  candidateScales,
  planCommittedStreamingTilesAtScale,
  planTilesAtScale,
} from "./tile-planner";

export interface CommittedCoverageCacheEntry {
  readonly key: StudioDynamicCoverageCommittedCacheKey;
  readonly marks: readonly StudioDynamicBrushCoverageMark[];
  readonly scale: number;
  readonly tactileReliefMode: StudioTactileReliefMode;
  readonly plan: TilePlan;
  readonly prepared: readonly PreparedTile[];
  verifiedMarks: WeakSet<readonly StudioDynamicBrushCoverageMark[]> | null;
}

const committedCoverageCache = new Map<
  StudioDynamicCoverageCommittedCacheKey,
  Map<number, CommittedCoverageCacheEntry>
>();
/** Insertion-ordered O(1) LRU index across all committed coverage entries for multi-hour sessions. */
const committedCoverageLru = new Map<CommittedCoverageCacheEntry, true>();
let committedCoverageCacheBytes = 0;

const TILE_BASE_TRANSFORM_SCRATCH = new Float64Array(6);

export function releasePreparedTiles(tiles: readonly PreparedTile[]): void {
  for (const tile of tiles) releaseTileCanvas(tile.surface);
}

function removeCommittedCoverageCacheEntry(entry: CommittedCoverageCacheEntry): void {
  committedCoverageLru.delete(entry);
  const variants = committedCoverageCache.get(entry.key);
  if (variants?.get(entry.scale) === entry) {
    variants.delete(entry.scale);
    if (variants.size === 0) committedCoverageCache.delete(entry.key);
  }
  committedCoverageCacheBytes = Math.max(0, committedCoverageCacheBytes - entry.plan.allocatedBytes);
  releasePreparedTiles(entry.prepared);
}

function evictCommittedCoverageCacheToBudget(byteBudget = runtimeCommittedCoverageCacheByteBudget()): void {
  while (committedCoverageCacheBytes > byteBudget) {
    const oldest = committedCoverageLru.keys().next().value;
    if (!oldest) { committedCoverageCacheBytes = 0; return; }
    removeCommittedCoverageCacheEntry(oldest);
  }
}

function singleCoverageMarkEqual(
  leftMark: StudioDynamicBrushCoverageMark,
  rightMark: StudioDynamicBrushCoverageMark,
): boolean {
  if (leftMark === rightMark) return true;
  if (
    leftMark.x !== rightMark.x || leftMark.y !== rightMark.y
    || leftMark.radiusX !== rightMark.radiusX || leftMark.radiusY !== rightMark.radiusY
    || leftMark.angleRadians !== rightMark.angleRadians || leftMark.alpha !== rightMark.alpha
    || leftMark.color !== rightMark.color
    || leftMark.falloff?.kind !== rightMark.falloff?.kind
    || leftMark.falloff?.exponent !== rightMark.falloff?.exponent
    || leftMark.falloff?.tone !== rightMark.falloff?.tone
    || leftMark.texture?.kind !== rightMark.texture?.kind
  ) return false;
  const leftTextureMap = leftMark.texture?.alphaMap, rightTextureMap = rightMark.texture?.alphaMap;
  if (
    leftTextureMap !== rightTextureMap
    && !(
      leftTextureMap?.revision !== undefined && rightTextureMap?.revision !== undefined
      && Object.is(leftTextureMap.revision, rightTextureMap.revision)
      && leftTextureMap.size === rightTextureMap.size
    )
  ) return false;
  const leftRibbon = leftMark.ribbon, rightRibbon = rightMark.ribbon;
  if (leftRibbon === rightRibbon) return true;
  if (
    !leftRibbon || !rightRibbon
    || leftRibbon.kind !== rightRibbon.kind || leftRibbon.version !== rightRibbon.version
    || leftRibbon.role !== rightRibbon.role || leftRibbon.polygons.length !== rightRibbon.polygons.length
  ) return false;
  for (let pIdx = 0; pIdx < leftRibbon.polygons.length; pIdx += 1) {
    const lPts = leftRibbon.polygons[pIdx]!, rPts = rightRibbon.polygons[pIdx]!;
    if (lPts !== rPts) {
      if (lPts.length !== rPts.length) return false;
      for (let i = 0; i < lPts.length; i += 1) if (lPts[i] !== rPts[i]) return false;
    }
  }
  return true;
}

function committedCoverageMarksEqual(
  left: readonly StudioDynamicBrushCoverageMark[],
  right: readonly StudioDynamicBrushCoverageMark[],
): boolean {
  if (left === right) return true;
  const len = left.length;
  if (len !== right.length) return false;
  if (len === 0) return true;
  if (!singleCoverageMarkEqual(left[0]!, right[0]!)) return false;
  if (len > 1 && !singleCoverageMarkEqual(left[len - 1]!, right[len - 1]!)) return false;
  for (let index = 1; index < len - 1; index += 1) {
    if (!singleCoverageMarkEqual(left[index]!, right[index]!)) return false;
  }
  return true;
}

export function readCommittedCoverageCache(
  key: StudioDynamicCoverageCommittedCacheKey,
  marks: readonly StudioDynamicBrushCoverageMark[],
  scale: number,
  tactileReliefMode: StudioTactileReliefMode,
): CommittedCoverageCacheEntry | null {
  const variants = committedCoverageCache.get(key);
  const entry = variants?.get(scale);
  if (!entry) return null;
  if (entry.tactileReliefMode !== tactileReliefMode) {
    removeCommittedCoverageCacheEntry(entry);
    return null;
  }
  if (entry.marks !== marks && !entry.verifiedMarks?.has(marks)) {
    if (!committedCoverageMarksEqual(entry.marks, marks)) {
      removeCommittedCoverageCacheEntry(entry);
      return null;
    }
    (entry.verifiedMarks ??= new WeakSet()).add(marks);
  }
  committedCoverageLru.delete(entry);
  committedCoverageLru.set(entry, true);
  return entry;
}

export function writeCommittedCoverageCache(
  key: StudioDynamicCoverageCommittedCacheKey,
  marks: readonly StudioDynamicBrushCoverageMark[],
  plan: TilePlan,
  prepared: readonly PreparedTile[],
  tactileReliefMode: StudioTactileReliefMode,
): CommittedCoverageCacheEntry | null {
  const byteBudget = runtimeCommittedCoverageCacheByteBudget();
  if (plan.allocatedBytes <= 0 || plan.allocatedBytes > byteBudget) return null;
  const variants = committedCoverageCache.get(key) ?? new Map();
  const previous = variants.get(plan.scale);
  if (previous) removeCommittedCoverageCacheEntry(previous);
  committedCoverageCache.set(key, variants);
  const entry: CommittedCoverageCacheEntry = {
    key, marks, scale: plan.scale, tactileReliefMode, plan, prepared, verifiedMarks: null,
  };
  variants.set(plan.scale, entry);
  committedCoverageLru.set(entry, true);
  committedCoverageCacheBytes += plan.allocatedBytes;
  evictCommittedCoverageCacheToBudget(byteBudget);
  return variants.get(plan.scale) === entry ? entry : null;
}

/**
 * Releases every retained coverage surface owned by the current Studio JavaScript realm.
 * Studio's editor instance is the lifecycle owner and calls this synchronously during work/auth
 * scope teardown, before a replacement document can retain the previous document's backing store.
 */
export function disposeStudioDynamicCoverageCommittedCache(): void {
  const entries = [...committedCoverageLru.keys()];
  committedCoverageCache.clear();
  committedCoverageLru.clear();
  committedCoverageCacheBytes = 0;
  for (const entry of entries) releasePreparedTiles(entry.prepared);
  trimTileCanvasPool();
  clearStudioBrushTextureStampCache();
  clearStudioBrushSoftFalloffStampCache();
  resetStudioBrushR8GrainRegistry();
}

/** Test/debug alias retained for focused renderer isolation. */
export function clearStudioDynamicCoverageCommittedCache(): void {
  disposeStudioDynamicCoverageCommittedCache();
}

export function studioDynamicCoverageCommittedCacheStats(): Readonly<{
  bytes: number;
  entries: number;
  tiles: number;
}> {
  let entries = 0;
  let tiles = 0;
  for (const variants of committedCoverageCache.values()) {
    entries += variants.size;
    for (const entry of variants.values()) tiles += entry.prepared.length;
  }
  return Object.freeze({
    bytes: committedCoverageCacheBytes,
    entries,
    tiles,
  });
}

function willReadTilePixels(options: TilePostProcessOptions): boolean {
  if (!options.brushId) return false;
  if (options.enablePhysicalMedia || isPhysicalMediaBridgePin(options.physicalMediaProgram)) return true;
  return getStudioTactileReliefMode() !== "off" && resolveStudioTactileReliefProfileForBrush(options.brushId) !== "none";
}

type ResolvedTilePostProcess = {
  readonly brushId: string;
  readonly wantRelief: boolean;
  readonly rt: ReturnType<typeof getPhysicalMediaBridgeRuntime>;
  readonly vividStrength: number;
};

function resolveTilePostProcess(options: TilePostProcessOptions, surfacePixels: number): ResolvedTilePostProcess | null {
  const { brushId } = options;
  if (!brushId) return null;
  const wantRelief = surfacePixels >= 3 && getStudioTactileReliefMode() !== "off" && resolveStudioTactileReliefProfileForBrush(brushId) !== "none";
  const physicalEnabled = Boolean(options.enablePhysicalMedia || isPhysicalMediaBridgePin(options.physicalMediaProgram));
  const rt = physicalEnabled ? getPhysicalMediaBridgeRuntime() : null;
  if (physicalEnabled && !rt) void preloadPhysicalMediaBridgeRuntime();
  const vividStrength = physicalEnabled ? resolveRecommendedEnhancementsForBrushId(brushId).vividEdgeStrength01 : 0;
  return wantRelief || rt || vividStrength > 0 ? { brushId, wantRelief, rt, vividStrength } : null;
}

function applyTilePostProcesses(
  surfaceContext: StudioCoverageSurfaceContext, surfacePixels: number,
  worldOriginX: number, worldOriginY: number, worldScale: number, postProcess: ResolvedTilePostProcess | null,
  leadMark?: StudioDynamicBrushCoverageMark,
): void {
  if (!postProcess) return;
  if (typeof surfaceContext.getImageData !== "function" || typeof surfaceContext.putImageData !== "function") return;
  const { brushId, wantRelief, rt, vividStrength } = postProcess;
  let img: ImageData;
  try { img = surfaceContext.getImageData(0, 0, surfacePixels, surfacePixels); } catch { return; /* 보안 오염/스텁 캔버스 보호 */ }
  let dirty = false;
  if (wantRelief) {
    try {
      if (applyStudioTactileReliefToImageData(img, { width: surfacePixels, height: surfacePixels, brushIdOrFamily: brushId, worldOriginX, worldOriginY, worldScale })) dirty = true;
    } catch { /* 실물 질감 후처리 실패 시 원본 유지 */ }
  }
  if (rt) {
    try {
      const adapter = { getImageData: () => img, putImageData: (next: ImageData) => { if (next !== img) img.data.set(next.data); dirty = true; } };
      const parsed = leadMark ? parseStudioBrushTextureStampColor(leadMark.color) : null;
      rt.applyPhysicalMediaTileToContext2d(adapter, {
        width: surfacePixels, height: surfacePixels, brushId, worldOriginX, worldOriginY,
        ...(parsed ? { pigmentRgb: [parsed[0], parsed[1], parsed[2]] as const } : leadMark ? { brushColor: leadMark.color } : {}),
        ...(leadMark ? { brushRadiusPx: Math.max(leadMark.radiusX, leadMark.radiusY) * worldScale } : {}),
      });
    } catch { /* 물리 매체 후처리 실패 시 이전 단계 결과 유지 */ }
  }
  if (vividStrength > 0) { try { if (applyVividWatercolorEdgeToImageData(img, vividStrength) > 0) dirty = true; } catch { /* 수채 경계 실패 시 이전 단계 결과 유지 */ } }
  if (dirty) { try { surfaceContext.putImageData(img, 0, 0); } catch { /* 원본 스트로크 보존 */ } }
}

function renderTileMarksToSurfaceContext(
  surfaceContext: StudioCoverageSurfaceContext, bin: TileBin, plan: TilePlan, marks: readonly StudioDynamicBrushCoverageMark[],
  factory: StudioCoverageSurfaceFactory, surfacePixels: number, tilePixels: number, bleedPixels: number,
  postProcess: ResolvedTilePostProcess | null,
): void {
  surfaceContext.setTransform(1, 0, 0, 1, 0, 0);
  surfaceContext.clearRect(0, 0, surfacePixels, surfacePixels);
  if (surfaceContext.globalCompositeOperation !== "source-over") surfaceContext.globalCompositeOperation = "source-over";
  const tx = bleedPixels - bin.tileX * tilePixels, ty = bleedPixels - bin.tileY * tilePixels;
  surfaceContext.setTransform(plan.scale, 0, 0, plan.scale, tx, ty);
  const canDirectTransform = typeof (surfaceContext as { getTransform?: unknown }).getTransform === "function";
  let tileBase: Float64Array | null = null, prevSmooth: boolean | undefined, prevQuality: ImageSmoothingQuality | undefined, dirtyTransform = false;
  const markIndexes = bin.markIndexes, idxCount = markIndexes.length;
  try {
    if (canDirectTransform) {
      TILE_BASE_TRANSFORM_SCRATCH[0] = plan.scale; TILE_BASE_TRANSFORM_SCRATCH[1] = 0;
      TILE_BASE_TRANSFORM_SCRATCH[2] = 0; TILE_BASE_TRANSFORM_SCRATCH[3] = plan.scale;
      TILE_BASE_TRANSFORM_SCRATCH[4] = tx; TILE_BASE_TRANSFORM_SCRATCH[5] = ty;
      tileBase = TILE_BASE_TRANSFORM_SCRATCH;
      if (idxCount > 0) dirtyTransform = true;
      if ("imageSmoothingEnabled" in surfaceContext && surfaceContext.imageSmoothingEnabled !== true) {
        prevSmooth = surfaceContext.imageSmoothingEnabled; surfaceContext.imageSmoothingEnabled = true;
      }
      if ("imageSmoothingQuality" in surfaceContext && surfaceContext.imageSmoothingQuality !== "high") {
        prevQuality = surfaceContext.imageSmoothingQuality; surfaceContext.imageSmoothingQuality = "high";
      }
    }
    for (let i = 0; i < idxCount; i += 1) {
      if (renderStudioDynamicBrushCoverageMark(surfaceContext, marks[markIndexes[i]!]!, 1, factory, tileBase)) dirtyTransform = true;
    }
  } finally {
    if (dirtyTransform) surfaceContext.setTransform(plan.scale, 0, 0, plan.scale, tx, ty);
    if (prevSmooth !== undefined) surfaceContext.imageSmoothingEnabled = prevSmooth;
    if (prevQuality !== undefined) surfaceContext.imageSmoothingQuality = prevQuality;
  }
  applyTilePostProcesses(surfaceContext, surfacePixels, (bin.tileX * tilePixels - bleedPixels) / plan.scale, (bin.tileY * tilePixels - bleedPixels) / plan.scale, plan.scale, postProcess, idxCount > 0 ? marks[markIndexes[0]!] : undefined);
}

export function prepareTileSurfaces(
  plan: TilePlan, marks: readonly StudioDynamicBrushCoverageMark[], factory: StudioCoverageSurfaceFactory,
  options: TilePostProcessOptions,
): readonly PreparedTile[] | null {
  const tilePixels = STUDIO_DYNAMIC_COVERAGE_TILE_PIXEL_SIZE;
  const bleedPixels = STUDIO_DYNAMIC_COVERAGE_TILE_BLEED_PIXELS;
  const surfacePixels = tilePixels + bleedPixels * 2;
  const postProcess = resolveTilePostProcess(options, surfacePixels);
  const needsReadback = postProcess !== null || willReadTilePixels(options);
  const usePool = factory === defaultSurfaceFactory;
  const ctxOpts = needsReadback ? { alpha: true, willReadFrequently: true } : { alpha: true };
  const prepared: PreparedTile[] = [];
  try {
    for (let i = 0; i < plan.bins.length; i += 1) {
      const bin = plan.bins[i]!;
      const surface = usePool ? acquireTileCanvas(surfacePixels, surfacePixels, { willReadFrequently: needsReadback }) : factory(surfacePixels, surfacePixels);
      if (!surface) { releasePreparedTiles(prepared); return null; }
      // Track ownership before any context or rendering operation can fail.
      prepared.push({ tileX: bin.tileX, tileY: bin.tileY, markIndexes: bin.markIndexes, surface });
      const context = surface.getContext("2d", ctxOpts);
      if (!context) { releasePreparedTiles(prepared); return null; }
      renderTileMarksToSurfaceContext(context, bin, plan, marks, factory, surfacePixels, tilePixels, bleedPixels, postProcess);
    }
    return prepared;
  } catch { releasePreparedTiles(prepared); return null; }
}

export function compositePreparedTileSurfaces(
  context: StudioDynamicBrushCoverageDestinationContext, prepared: readonly PreparedTile[], plan: TilePlan, opacity: number,
): "rendered" | "partial" | "failed" {
  const tileLogicalSize = STUDIO_DYNAMIC_COVERAGE_TILE_PIXEL_SIZE / plan.scale;
  const inheritedAlpha = clampAlpha(context.globalAlpha);
  let destinationStarted = false;
  try {
    context.save();
    context.globalAlpha = inheritedAlpha * opacity;
    for (const tile of prepared) {
      destinationStarted = true;
      context.drawImage(tile.surface, STUDIO_DYNAMIC_COVERAGE_TILE_BLEED_PIXELS, STUDIO_DYNAMIC_COVERAGE_TILE_BLEED_PIXELS, STUDIO_DYNAMIC_COVERAGE_TILE_PIXEL_SIZE, STUDIO_DYNAMIC_COVERAGE_TILE_PIXEL_SIZE, tile.tileX * tileLogicalSize, tile.tileY * tileLogicalSize, tileLogicalSize, tileLogicalSize);
    }
    context.restore();
    return "rendered";
  } catch {
    try { context.restore(); } catch { /* preserve fail-closed result if restore throws */ }
    return destinationStarted ? "partial" : "failed";
  }
}

export type StudioCommittedCoverageStreamingResult =
  | Readonly<{ status: "rendered"; peakAllocatedBytes: number }>
  | Readonly<{ status: "failed" | "partial"; reason: "surface-render-failed" | "destination-composite-failed" }>;

/**
 * Renders an arbitrarily large committed tile plan through one reusable tile surface.
 *
 * Tile cores do not overlap at the destination, so setting inherited alpha × element opacity once
 * for the complete loop preserves the stroke-local bounded-flow contract. The bleed area remains
 * source-only antialias padding and is cropped from every draw. No dab is replayed directly and no
 * per-dab element opacity is introduced.
 */
export function compositeCommittedCoverageStreaming(
  context: StudioDynamicBrushCoverageDestinationContext, marks: readonly StudioDynamicBrushCoverageMark[],
  plan: TilePlan, opacity: number, factory: StudioCoverageSurfaceFactory, options: TilePostProcessOptions,
): StudioCommittedCoverageStreamingResult {
  const tilePixels = STUDIO_DYNAMIC_COVERAGE_TILE_PIXEL_SIZE;
  const bleedPixels = STUDIO_DYNAMIC_COVERAGE_TILE_BLEED_PIXELS;
  const surfacePixels = tilePixels + bleedPixels * 2;
  const peakAllocatedBytes = surfacePixels * surfacePixels * 4;
  const postProcess = resolveTilePostProcess(options, surfacePixels);
  const needsReadback = postProcess !== null || willReadTilePixels(options);
  let [destinationStarted, destinationSaved] = [false, false];
  let phase: "surface" | "destination" = "surface";
  let surface: StudioCoverageSurface | null = null;
  try {
    surface = factory === defaultSurfaceFactory ? acquireTileCanvas(surfacePixels, surfacePixels, { willReadFrequently: needsReadback }) : factory(surfacePixels, surfacePixels);
    const surfaceContext = surface?.getContext("2d", needsReadback ? { alpha: true, willReadFrequently: true } : { alpha: true });
    if (!surface || !surfaceContext) return { status: "failed", reason: "surface-render-failed" };
    phase = "destination";
    context.save();
    destinationSaved = true;
    context.globalAlpha = clampAlpha(context.globalAlpha) * opacity;
    const tileLogicalSize = tilePixels / plan.scale;
    for (let i = 0; i < plan.bins.length; i += 1) {
      const bin = plan.bins[i]!;
      phase = "surface";
      renderTileMarksToSurfaceContext(surfaceContext, bin, plan, marks, factory, surfacePixels, tilePixels, bleedPixels, postProcess);
      phase = "destination";
      destinationStarted = true;
      context.drawImage(surface, bleedPixels, bleedPixels, tilePixels, tilePixels, bin.tileX * tileLogicalSize, bin.tileY * tileLogicalSize, tileLogicalSize, tileLogicalSize);
    }
    context.restore();
    destinationSaved = false;
    return { status: "rendered", peakAllocatedBytes };
  } catch {
    if (destinationSaved) try { context.restore(); } catch { /* preserve fail-closed result */ }
    const reason = phase === "destination" ? "destination-composite-failed" : "surface-render-failed";
    return destinationStarted ? { status: "partial", reason } : { status: "failed", reason };
  } finally {
    if (surface) releaseTileCanvas(surface);
  }
}

const validatedFrozenMarksCache = new WeakMap<readonly StudioDynamicBrushCoverageMark[], number>();

/**
 * Renders v2 coverage. Rejected/unavailable results are returned before destination mutation.
 * They deliberately do not authorize a same-operation renderer substitution: the caller keeps
 * the immutable source and may select a different renderer only for a later operation. A partial
 * destination failure remains explicit so a completed prefix cannot be double-painted.
 */
export function renderStudioDynamicBrushCoverage(
  context: StudioDynamicBrushCoverageDestinationContext,
  marks: readonly StudioDynamicBrushCoverageMark[],
  options: StudioDynamicBrushCoverageRenderOptions,
): StudioDynamicBrushCoverageRenderResult {
  const opacity = clampAlpha(options.opacity);
  if (marks.length === 0 || opacity <= 0) return { status: "empty" };
  const frozenMarks = Object.isFrozen(marks);
  if (!frozenMarks || validatedFrozenMarksCache.get(marks) !== marks.length) {
    let allImmutable = frozenMarks;
    for (let i = 0; i < marks.length; i += 1) {
      const candidate = marks[i]!;
      if (!markIsValid(candidate)) return { status: "rejected", reason: "invalid-mark" };
      if (allImmutable && !markSubObjectIsImmutable(candidate)) allImmutable = false;
    }
    if (allImmutable) validatedFrozenMarksCache.set(marks, marks.length);
  }
  const cacheKey = !options.activeDraft ? options.committedCacheKey : undefined;
  const tactileReliefMode = cacheKey ? resolveCommittedCoverageReliefMode(options.brushId) : "off";
  const scales = candidateScales(context, options.activeDraft);
  let selectedPlan: TilePlan | null = null;
  let selectedCacheEntry: CommittedCoverageCacheEntry | null = null;
  if (cacheKey) {
    for (const scale of scales) {
      const cached = readCommittedCoverageCache(cacheKey, marks, scale, tactileReliefMode);
      if (cached) { selectedCacheEntry = cached; selectedPlan = cached.plan; break; }
    }
  }
  const byteBudget = options.activeDraft ? STUDIO_DYNAMIC_COVERAGE_ACTIVE_BYTE_BUDGET : STUDIO_DYNAMIC_COVERAGE_COMMITTED_BYTE_BUDGET;
  const tileMarkReferenceBudget = options.activeDraft ? STUDIO_DYNAMIC_COVERAGE_ACTIVE_TILE_MARK_REFERENCE_BUDGET : STUDIO_DYNAMIC_COVERAGE_COMMITTED_TILE_MARK_REFERENCE_BUDGET;
  const factory = options.surfaceFactory ?? defaultSurfaceFactory;
  let lastFailure: "surface-budget" | "tile-mark-budget" = "surface-budget";
  for (const scale of scales) {
    if (selectedCacheEntry) break;
    if (!options.activeDraft) {
      const committedPlan = planCommittedStreamingTilesAtScale(marks, scale);
      if (!committedPlan) return { status: "rejected", reason: "planning-failed" };
      if (committedPlan.allocatedBytes <= byteBudget && committedPlan.tileMarkReferences <= tileMarkReferenceBudget) {
        selectedPlan = committedPlan; break;
      }
      const streamed = compositeCommittedCoverageStreaming(context, marks, committedPlan, opacity, factory, options);
      if (streamed.status !== "rendered") {
        return streamed.status === "partial" ? { status: "partial", reason: streamed.reason } : { status: "unavailable", reason: "surface-render-failed" };
      }
      return { status: "rendered", scale: committedPlan.scale, tileCount: committedPlan.bins.length, allocatedBytes: streamed.peakAllocatedBytes, tileMarkReferences: committedPlan.tileMarkReferences };
    }
    const candidate = planTilesAtScale(marks, scale, byteBudget, tileMarkReferenceBudget);
    if (candidate === "surface-budget" || candidate === "tile-mark-budget") { lastFailure = candidate; continue; }
    selectedPlan = candidate; break;
  }
  if (!selectedPlan) return { status: "rejected", reason: lastFailure };
  const prepared = selectedCacheEntry?.prepared ?? prepareTileSurfaces(selectedPlan, marks, factory, options);
  if (!prepared) return { status: "unavailable", reason: options.surfaceFactory ? "surface-render-failed" : "surface-unavailable" };
  let retainedByCache = selectedCacheEntry !== null;
  if (!retainedByCache && cacheKey) retainedByCache = writeCommittedCoverageCache(cacheKey, marks, selectedPlan, prepared, tactileReliefMode) !== null;
  const composite = compositePreparedTileSurfaces(context, prepared, selectedPlan, opacity);
  if (!retainedByCache) releasePreparedTiles(prepared);
  if (composite !== "rendered") return composite === "partial" ? { status: "partial", reason: "destination-composite-failed" } : { status: "unavailable", reason: "surface-render-failed" };
  return { status: "rendered", scale: selectedPlan.scale, tileCount: selectedPlan.bins.length, allocatedBytes: selectedPlan.allocatedBytes, tileMarkReferences: selectedPlan.tileMarkReferences };
}
