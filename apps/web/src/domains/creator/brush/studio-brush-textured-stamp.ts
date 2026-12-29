/**
 * Full-resolution alpha-tip raster cache for the Canvas dynamic-brush authority.
 *
 * Immutable alpha masks are cached by map revision. Colours seen repeatedly are promoted into an
 * exact-colour surface cache, while high-cardinality colour dynamics use one mutable tint scratch.
 * The destination hot path therefore stays at one affine `drawImage` call per textured tip layer;
 * it never expands an alpha map into a grid of circular dabs and never allocates pixels per dab.
 */

import {
  STUDIO_BRUSH_TIP_ALPHA_MAP_SIZE_RANGE,
  type StudioBrushTipAlphaMap,
} from "./studio-brush-tip-stamp";

export const STUDIO_BRUSH_TEXTURE_STAMP_CACHE_BYTE_BUDGET = 32 * 1024 * 1024;
export const STUDIO_BRUSH_TEXTURE_STAMP_CACHE_ENTRY_LIMIT = 1024;
export const STUDIO_BRUSH_TEXTURE_STAMP_TINT_ENTRY_LIMIT = 512;
export const STUDIO_BRUSH_TEXTURE_STAMP_SCRATCH_ENTRY_LIMIT = 32;
const STUDIO_BRUSH_TEXTURE_STAMP_TINT_PROMOTION_HITS = 2;
const STUDIO_BRUSH_TEXTURE_STAMP_TINT_CANDIDATE_LIMIT = 2_048;

export interface StudioBrushTextureStampSurfaceContext {
  createImageData(width: number, height: number): ImageData;
  putImageData(imageData: ImageData, dx: number, dy: number): void;
  globalAlpha?: number;
  globalCompositeOperation?: GlobalCompositeOperation;
  fillStyle?: string | CanvasGradient | CanvasPattern;
  drawImage?(
    image: CanvasImageSource,
    sx: number,
    sy: number,
    sourceWidth: number,
    sourceHeight: number,
    destinationX: number,
    destinationY: number,
    destinationWidth: number,
    destinationHeight: number,
  ): void;
  fillRect?(x: number, y: number, width: number, height: number): void;
}

export type StudioBrushTextureStampSurface = CanvasImageSource & {
  width: number;
  height: number;
  getContext(
    contextId: "2d",
    options?: CanvasRenderingContext2DSettings,
  ): StudioBrushTextureStampSurfaceContext | null;
};

export type StudioBrushTextureStampSurfaceFactory = (
  width: number,
  height: number,
) => StudioBrushTextureStampSurface | null;

interface StudioBrushTextureMaskCacheEntry {
  readonly cacheKey: string;
  readonly factory: StudioBrushTextureStampSurfaceFactory;
  readonly surface: StudioBrushTextureStampSurface;
  readonly bytes: number;
  lastUsed: number;
  pinCount: number;
}

interface StudioBrushTextureTintCacheEntry {
  readonly cacheKey: string;
  readonly factory: StudioBrushTextureStampSurfaceFactory;
  readonly surface: StudioBrushTextureStampSurface;
  readonly bytes: number;
  lastUsed: number;
}

interface StudioBrushTextureTintScratchEntry {
  readonly size: number;
  readonly factory: StudioBrushTextureStampSurfaceFactory;
  readonly surface: StudioBrushTextureStampSurface;
  readonly context: StudioBrushTextureStampSurfaceContext;
  readonly bytes: number;
  /** Pixels a deferred map is written into; kept so a stroke never allocates them per dab. */
  pixels?: ImageData;
  /** Last deferred revision/color uploaded to `surface` so identical consecutive dabs skip `putImageData`. */
  lastDeferredRevision?: string | number;
  lastDeferredColor?: string;
  lastUsed: number;
}

interface StudioBrushTextureTintCandidateState {
  generation: number;
  readonly candidates: Map<string, { hits: number; lastUsed: number }>;
}

const textureMaskCache = new Set<StudioBrushTextureMaskCacheEntry>();
const textureMaskCacheByFactory = new WeakMap<
  StudioBrushTextureStampSurfaceFactory,
  Map<string, StudioBrushTextureMaskCacheEntry>
>();
const textureTintCache = new Set<StudioBrushTextureTintCacheEntry>();
const textureTintCacheByFactory = new WeakMap<
  StudioBrushTextureStampSurfaceFactory,
  Map<string, StudioBrushTextureTintCacheEntry>
>();
const textureTintScratchCache = new Set<StudioBrushTextureTintScratchEntry>();
const textureTintScratchByFactory = new WeakMap<
  StudioBrushTextureStampSurfaceFactory,
  Map<number, StudioBrushTextureTintScratchEntry>
>();
const textureTintCandidatesByFactory = new WeakMap<
  StudioBrushTextureStampSurfaceFactory,
  StudioBrushTextureTintCandidateState
>();
let textureStampCacheBytes = 0;
let textureStampCacheClock = 0;
let textureStampCacheGeneration = 0;
let textureStampSurfaceAllocations = 0;
let textureStampMaskHits = 0;
let textureStampMaskMisses = 0;
let textureStampTintHits = 0;
let textureStampTintPasses = 0;

function clampByte(value: number): number {
  if (!Number.isFinite(value) || value <= 0) return 0;
  if (value >= 255) return 255;
  return Math.round(value);
}

function isLowerHexDigit(code: number): boolean {
  return (code >= 48 && code <= 57) || (code >= 97 && code <= 102);
}

function canonicalHexColor(value: string): string | null {
  if (
    value.length === 7
    && value.charCodeAt(0) === 35
    && isLowerHexDigit(value.charCodeAt(1))
    && isLowerHexDigit(value.charCodeAt(2))
    && isLowerHexDigit(value.charCodeAt(3))
    && isLowerHexDigit(value.charCodeAt(4))
    && isLowerHexDigit(value.charCodeAt(5))
    && isLowerHexDigit(value.charCodeAt(6))
  ) {
    return value;
  }
  const match = /^#([\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/iu.exec(value.trim());
  if (!match) return null;
  const source = match[1]!.toLowerCase();
  const expanded = source.length <= 4
    ? [...source].map((channel) => `${channel}${channel}`).join("")
    : source;
  return `#${expanded}`;
}

/** Exact-colour stamps take hex only; anything else has no pixels. */
export function parseStudioBrushTextureStampColor(
  value: string,
): readonly [red: number, green: number, blue: number, alpha: number] | null {
  const canonical = canonicalHexColor(value);
  if (!canonical) return null;
  const expanded = canonical.slice(1);
  return [
    Number.parseInt(expanded.slice(0, 2), 16),
    Number.parseInt(expanded.slice(2, 4), 16),
    Number.parseInt(expanded.slice(4, 6), 16),
    expanded.length === 8
      ? Number.parseInt(expanded.slice(6, 8), 16)
      : 255,
  ];
}

export function studioBrushTextureAlphaMapIsValid(
  map: StudioBrushTipAlphaMap,
): boolean {
  return Number.isSafeInteger(map.size)
    && map.size > 0
    && map.size <= STUDIO_BRUSH_TIP_ALPHA_MAP_SIZE_RANGE.max
    && (map.deferred === true || (map.alphas instanceof Float32Array && map.alphas.length === map.size * map.size));
}

/**
 * Pure R8-alpha → white RGBA expansion used only on immutable-mask cache misses.
 * RGB remains white at alpha zero to avoid dark bilinear fringes after browser premultiplication.
 */
export function rasterizeStudioBrushTextureMaskRgba(
  map: StudioBrushTipAlphaMap,
): Uint8ClampedArray | null {
  return rasterizeStudioBrushTextureStampRgba(map, "#ffffff");
}

/** Reads the map once and overwrites every texel of `pixels` with the exact colour. */
function writeStampRgba(
  map: StudioBrushTipAlphaMap,
  color: string,
  pixels: Uint8ClampedArray,
): boolean {
  const rgba = parseStudioBrushTextureStampColor(color);
  const { alphas } = map;
  if (!rgba || !(alphas instanceof Float32Array) || alphas.length * 4 !== pixels.length) return false;
  const [red, green, blue, sourceAlpha] = rgba;
  for (let index = 0, offset = 0; index < alphas.length; index += 1, offset += 4) {
    const alpha = alphas[index]!;
    if (!Number.isFinite(alpha)) return false;
    const coverage = clampByte(Math.min(1, Math.max(0, alpha)) * 255);
    pixels[offset] = red;
    pixels[offset + 1] = green;
    pixels[offset + 2] = blue;
    pixels[offset + 3] = clampByte(coverage * sourceAlpha / 255);
  }
  return true;
}

/**
 * Renderer-neutral exact-colour raster retained for SVG/export encoders and pixel tests. The
 * interactive Canvas path uses the mask cache plus compositing instead of allocating this per dab.
 */
export function rasterizeStudioBrushTextureStampRgba(
  map: StudioBrushTipAlphaMap,
  color: string,
): Uint8ClampedArray | null {
  if (!studioBrushTextureAlphaMapIsValid(map)) return null;
  const pixels = new Uint8ClampedArray(map.size * map.size * 4);
  return writeStampRgba(map, color, pixels) ? pixels : null;
}

function textureMaskCacheKey(map: StudioBrushTipAlphaMap): string | null {
  // Renderer-produced maps carry an immutable content revision. External editable maps omit it
  // and are never reusable, so in-place edits cannot read stale pixels.
  const rev = map.revision;
  if (rev === undefined) return null;
  return typeof rev === "number"
    ? `m2:${map.size}:n:${rev}`
    : `m2:${map.size}:s:${rev.length}:${rev}`;
}

function touchLruEntry<T extends { lastUsed: number }>(pool: Set<T>, entry: T): void {
  entry.lastUsed = ++textureStampCacheClock;
  pool.delete(entry);
  pool.add(entry);
}

function releaseTextureMaskEntry(entry: StudioBrushTextureMaskCacheEntry): void {
  textureMaskCache.delete(entry);
  textureMaskCacheByFactory.get(entry.factory)?.delete(entry.cacheKey);
  textureStampCacheBytes = Math.max(0, textureStampCacheBytes - entry.bytes);
  entry.surface.width = 1;
  entry.surface.height = 1;
}

function releaseTextureTintEntry(entry: StudioBrushTextureTintCacheEntry): void {
  textureTintCache.delete(entry);
  textureTintCacheByFactory.get(entry.factory)?.delete(entry.cacheKey);
  textureStampCacheBytes = Math.max(0, textureStampCacheBytes - entry.bytes);
  entry.surface.width = 1;
  entry.surface.height = 1;
}

function releaseTextureTintScratchEntry(
  entry: StudioBrushTextureTintScratchEntry,
): void {
  textureTintScratchCache.delete(entry);
  textureTintScratchByFactory.get(entry.factory)?.delete(entry.size);
  textureStampCacheBytes = Math.max(0, textureStampCacheBytes - entry.bytes);
  entry.surface.width = 1;
  entry.surface.height = 1;
}

function oldestUnpinnedMaskEntry(): StudioBrushTextureMaskCacheEntry | undefined {
  for (const entry of textureMaskCache) {
    if (entry.pinCount === 0) return entry;
  }
  return undefined;
}
function evictTextureStampCache(): void {
  while (textureMaskCache.size > STUDIO_BRUSH_TEXTURE_STAMP_CACHE_ENTRY_LIMIT) {
    const oldest = oldestUnpinnedMaskEntry();
    if (!oldest) break;
    releaseTextureMaskEntry(oldest);
  }
  while (textureTintCache.size > STUDIO_BRUSH_TEXTURE_STAMP_TINT_ENTRY_LIMIT) {
    const oldest = textureTintCache.values().next().value;
    if (!oldest) break;
    releaseTextureTintEntry(oldest);
  }
  while (textureTintScratchCache.size > STUDIO_BRUSH_TEXTURE_STAMP_SCRATCH_ENTRY_LIMIT) {
    const oldest = textureTintScratchCache.values().next().value;
    if (!oldest) break;
    releaseTextureTintScratchEntry(oldest);
  }
  while (textureStampCacheBytes > STUDIO_BRUSH_TEXTURE_STAMP_CACHE_BYTE_BUDGET) {
    const oldestMask = oldestUnpinnedMaskEntry();
    const oldestTint = textureTintCache.values().next().value;
    const oldestScratch = textureTintScratchCache.values().next().value;
    const oldestTime = Math.min(
      oldestMask?.lastUsed ?? Number.POSITIVE_INFINITY,
      oldestTint?.lastUsed ?? Number.POSITIVE_INFINITY,
      oldestScratch?.lastUsed ?? Number.POSITIVE_INFINITY,
    );
    if (!Number.isFinite(oldestTime)) break;
    if (oldestMask?.lastUsed === oldestTime) releaseTextureMaskEntry(oldestMask);
    else if (oldestTint?.lastUsed === oldestTime) releaseTextureTintEntry(oldestTint);
    else if (oldestScratch) releaseTextureTintScratchEntry(oldestScratch);
  }
}

function allocateTextureMaskSurface(
  map: StudioBrushTipAlphaMap,
  factory: StudioBrushTextureStampSurfaceFactory,
): Readonly<{
  surface: StudioBrushTextureStampSurface;
  bytes: number;
}> | null {
  const pixels = rasterizeStudioBrushTextureMaskRgba(map);
  if (!pixels) return null;
  const bytes = pixels.byteLength;
  if (bytes > STUDIO_BRUSH_TEXTURE_STAMP_CACHE_BYTE_BUDGET) return null;

  let surface: StudioBrushTextureStampSurface | null = null;
  try {
    surface = factory(map.size, map.size);
    const context = surface?.getContext("2d", { alpha: true });
    if (!surface || !context) return null;
    const imageData = context.createImageData(map.size, map.size);
    if (
      imageData.width !== map.size
      || imageData.height !== map.size
      || imageData.data.length !== pixels.length
    ) {
      surface.width = 1;
      surface.height = 1;
      return null;
    }
    imageData.data.set(pixels);
    context.putImageData(imageData, 0, 0);
  } catch {
    if (surface) {
      surface.width = 1;
      surface.height = 1;
    }
    return null;
  }
  textureStampSurfaceAllocations += 1;
  return { surface, bytes };
}

function acquireTextureMaskSurface(
  map: StudioBrushTipAlphaMap,
  factory: StudioBrushTextureStampSurfaceFactory,
): Readonly<{
  surface: StudioBrushTextureStampSurface;
  entry: StudioBrushTextureMaskCacheEntry | null;
  transient: boolean;
}> | null {
  const cacheKey = textureMaskCacheKey(map);
  const cached = cacheKey === null
    ? undefined
    : textureMaskCacheByFactory.get(factory)?.get(cacheKey);
  if (cached) {
    touchLruEntry(textureMaskCache, cached);
    cached.pinCount += 1;
    textureStampMaskHits += 1;
    return { surface: cached.surface, entry: cached, transient: false };
  }

  textureStampMaskMisses += 1;
  const allocated = allocateTextureMaskSurface(map, factory);
  if (!allocated) return null;
  if (cacheKey === null) {
    return { surface: allocated.surface, entry: null, transient: true };
  }

  const entry: StudioBrushTextureMaskCacheEntry = {
    cacheKey,
    factory,
    surface: allocated.surface,
    bytes: allocated.bytes,
    lastUsed: ++textureStampCacheClock,
    pinCount: 1,
  };
  textureMaskCache.add(entry);
  const factoryCache = textureMaskCacheByFactory.get(factory) ?? new Map();
  factoryCache.set(cacheKey, entry);
  textureMaskCacheByFactory.set(factory, factoryCache);
  textureStampCacheBytes += allocated.bytes;
  evictTextureStampCache();
  if (!textureMaskCache.has(entry)) {
    entry.pinCount = 0;
    return null;
  }
  return { surface: allocated.surface, entry, transient: false };
}

function contextCanTint(
  context: StudioBrushTextureStampSurfaceContext,
): boolean {
  return typeof context.drawImage === "function"
    && typeof context.fillRect === "function"
    && "globalAlpha" in context
    && "globalCompositeOperation" in context
    && "fillStyle" in context;
}

function tintTextureSurface(
  mask: StudioBrushTextureStampSurface,
  target: StudioBrushTextureTintScratchEntry,
  color: string,
): boolean {
  try {
    target.context.globalAlpha = 1;
    target.context.globalCompositeOperation = "copy";
    target.context.drawImage!(
      mask,
      0,
      0,
      target.size,
      target.size,
      0,
      0,
      target.size,
      target.size,
    );
    target.context.globalCompositeOperation = "source-in";
    target.context.fillStyle = color;
    target.context.fillRect!(0, 0, target.size, target.size);
    target.context.globalCompositeOperation = "source-over";
    target.lastDeferredRevision = undefined;
    target.lastDeferredColor = undefined;
    target.lastUsed = ++textureStampCacheClock;
    textureStampTintPasses += 1;
    return true;
  } catch {
    return false;
  }
}

function allocateTextureTintTarget(
  size: number,
  factory: StudioBrushTextureStampSurfaceFactory,
): StudioBrushTextureTintScratchEntry | null {
  const bytes = size * size * 4;
  if (bytes > STUDIO_BRUSH_TEXTURE_STAMP_CACHE_BYTE_BUDGET) return null;
  let surface: StudioBrushTextureStampSurface | null = null;
  try {
    surface = factory(size, size);
    const context = surface?.getContext("2d", { alpha: true });
    if (!surface || !context || !contextCanTint(context)) {
      if (surface) {
        surface.width = 1;
        surface.height = 1;
      }
      return null;
    }
    textureStampSurfaceAllocations += 1;
    return {
      size,
      factory,
      surface,
      context,
      bytes,
      lastUsed: ++textureStampCacheClock,
    };
  } catch {
    if (surface) {
      surface.width = 1;
      surface.height = 1;
    }
    return null;
  }
}

function acquireTextureTintScratch(
  size: number,
  factory: StudioBrushTextureStampSurfaceFactory,
): StudioBrushTextureTintScratchEntry | null {
  const cached = textureTintScratchByFactory.get(factory)?.get(size);
  if (cached) {
    touchLruEntry(textureTintScratchCache, cached);
    return cached;
  }
  const allocated = allocateTextureTintTarget(size, factory);
  if (!allocated) return null;
  textureTintScratchCache.add(allocated);
  const factoryCache = textureTintScratchByFactory.get(factory) ?? new Map();
  factoryCache.set(size, allocated);
  textureTintScratchByFactory.set(factory, factoryCache);
  textureStampCacheBytes += allocated.bytes;
  evictTextureStampCache();
  return textureTintScratchCache.has(allocated) ? allocated : null;
}

function noteTextureTintCandidate(
  factory: StudioBrushTextureStampSurfaceFactory,
  cacheKey: string,
): boolean {
  let state = textureTintCandidatesByFactory.get(factory);
  if (!state || state.generation !== textureStampCacheGeneration) {
    state = {
      generation: textureStampCacheGeneration,
      candidates: new Map(),
    };
    textureTintCandidatesByFactory.set(factory, state);
  }
  const existing = state.candidates.get(cacheKey);
  if (existing) {
    existing.hits += 1;
    existing.lastUsed = ++textureStampCacheClock;
    state.candidates.delete(cacheKey);
    state.candidates.set(cacheKey, existing);
    return existing.hits >= STUDIO_BRUSH_TEXTURE_STAMP_TINT_PROMOTION_HITS;
  }
  if (state.candidates.size >= STUDIO_BRUSH_TEXTURE_STAMP_TINT_CANDIDATE_LIMIT) {
    const oldestKey = state.candidates.keys().next().value;
    if (oldestKey !== undefined) state.candidates.delete(oldestKey);
  }
  state.candidates.set(cacheKey, {
    hits: 1,
    lastUsed: ++textureStampCacheClock,
  });
  return false;
}

function promoteTextureTintSurface(
  cacheKey: string,
  mask: StudioBrushTextureStampSurface,
  color: string,
  size: number,
  factory: StudioBrushTextureStampSurfaceFactory,
): StudioBrushTextureStampSurface | null {
  const target = allocateTextureTintTarget(size, factory);
  if (!target) return null;
  if (!tintTextureSurface(mask, target, color)) {
    target.surface.width = 1;
    target.surface.height = 1;
    return null;
  }
  const entry: StudioBrushTextureTintCacheEntry = {
    cacheKey,
    factory,
    surface: target.surface,
    bytes: target.bytes,
    lastUsed: target.lastUsed,
  };
  textureTintCache.add(entry);
  const factoryCache = textureTintCacheByFactory.get(factory) ?? new Map();
  factoryCache.set(cacheKey, entry);
  textureTintCacheByFactory.set(factory, factoryCache);
  textureStampCacheBytes += target.bytes;
  evictTextureStampCache();
  return textureTintCache.has(entry) ? target.surface : null;
}

/**
 * Deferred maps differ from dab to dab, so caching a mask and a tint for each would only allocate
 * and evict. The exact-colour pixels go straight into the shared scratch of that size instead.
 */
function paintDeferredStamp(
  map: StudioBrushTipAlphaMap,
  color: string,
  factory: StudioBrushTextureStampSurfaceFactory,
): StudioBrushTextureStampSurface | null {
  const scratch = acquireTextureTintScratch(map.size, factory);
  if (!scratch) return null;
  const revision = map.revision;
  if (
    revision !== undefined
    && scratch.lastDeferredRevision === revision
    && scratch.lastDeferredColor === color
  ) {
    textureStampTintHits += 1;
    return scratch.surface;
  }
  try {
    scratch.pixels ??= scratch.context.createImageData(map.size, map.size);
    if (!writeStampRgba(map, color, scratch.pixels.data)) {
      scratch.lastDeferredRevision = undefined;
      scratch.lastDeferredColor = undefined;
      return null;
    }
    scratch.context.putImageData(scratch.pixels, 0, 0);
    scratch.lastDeferredRevision = revision;
    scratch.lastDeferredColor = color;
    return scratch.surface;
  } catch {
    releaseTextureTintScratchEntry(scratch);
    return null;
  }
}

/**
 * Returns an exact-colour full-tip surface. Repeated colours are immutable cached surfaces;
 * first-seen/high-cardinality colours share one mutable scratch and must be drawn synchronously.
 * The factory is part of cache identity because OffscreenCanvas, DOM canvas and host test surfaces
 * cannot safely be interchanged.
 */
export function acquireStudioBrushTextureStampSurface(
  map: StudioBrushTipAlphaMap,
  color: string,
  factory: StudioBrushTextureStampSurfaceFactory,
): StudioBrushTextureStampSurface | null {
  if (!studioBrushTextureAlphaMapIsValid(map)) return null;
  const resolvedColor = canonicalHexColor(color);
  if (!resolvedColor) return null;
  if (map.deferred) return paintDeferredStamp(map, resolvedColor, factory);
  const maskCacheKey = textureMaskCacheKey(map);
  const tintCacheKey = maskCacheKey === null
    ? null
    : `${resolvedColor}|${maskCacheKey}`;
  const cachedTint = tintCacheKey === null
    ? undefined
    : textureTintCacheByFactory.get(factory)?.get(tintCacheKey);
  if (cachedTint) {
    touchLruEntry(textureTintCache, cachedTint);
    textureStampTintHits += 1;
    return cachedTint.surface;
  }

  const mask = acquireTextureMaskSurface(map, factory);
  if (!mask) return null;
  let result: StudioBrushTextureStampSurface | null = null;
  try {
    if (tintCacheKey !== null && noteTextureTintCandidate(factory, tintCacheKey)) {
      result = promoteTextureTintSurface(tintCacheKey, mask.surface, resolvedColor, map.size, factory);
    }
    if (!result && mask.surface.width === map.size && mask.surface.height === map.size) {
      const scratch = acquireTextureTintScratch(map.size, factory);
      if (scratch && mask.surface.width === map.size && mask.surface.height === map.size) {
        if (tintTextureSurface(mask.surface, scratch, resolvedColor)) result = scratch.surface;
        else releaseTextureTintScratchEntry(scratch);
      }
    }
  } finally {
    if (mask.entry) {
      mask.entry.pinCount = Math.max(0, mask.entry.pinCount - 1);
      if (mask.entry.pinCount === 0) evictTextureStampCache();
    }
    if (mask.transient) {
      mask.surface.width = 1;
      mask.surface.height = 1;
    }
  }
  return result;
}

export function clearStudioBrushTextureStampCache(): void {
  for (const entry of [...textureMaskCache]) releaseTextureMaskEntry(entry);
  for (const entry of [...textureTintCache]) releaseTextureTintEntry(entry);
  for (const entry of [...textureTintScratchCache]) {
    releaseTextureTintScratchEntry(entry);
  }
  textureStampCacheClock = 0;
  textureStampCacheGeneration += 1;
  textureStampSurfaceAllocations = 0;
  textureStampMaskHits = 0;
  textureStampMaskMisses = 0;
  textureStampTintHits = 0;
  textureStampTintPasses = 0;
}

export function studioBrushTextureStampCacheStats(): Readonly<{
  entries: number;
  maskEntries: number;
  tintEntries: number;
  scratchSurfaces: number;
  bytes: number;
  surfaceAllocations: number;
  maskHits: number;
  maskMisses: number;
  tintHits: number;
  tintPasses: number;
}> {
  return Object.freeze({
    entries: textureMaskCache.size + textureTintCache.size,
    maskEntries: textureMaskCache.size,
    tintEntries: textureTintCache.size,
    scratchSurfaces: textureTintScratchCache.size,
    bytes: textureStampCacheBytes,
    surfaceAllocations: textureStampSurfaceAllocations,
    maskHits: textureStampMaskHits,
    maskMisses: textureStampMaskMisses,
    tintHits: textureStampTintHits,
    tintPasses: textureStampTintPasses,
  });
}
