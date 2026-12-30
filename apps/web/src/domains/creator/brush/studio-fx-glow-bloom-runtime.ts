/**
 * Single-core mask & deterministic downsampled bloom renderer for `glow` / `soft-glow` on Canvas2D.
 *
 * Replaces 48 concentric `<Shape>` nodes and 48 retained `Path2D` instances with 1 retained core
 * ribbon `Path2D` plus a pooled, downsampled alpha-only 3-pass separable box-blur halo remapped
 * through a 256-entry LUT derived from `planGlowBrushPasses` (no `ctx.filter` dependency, so
 * Chromium, WebKit, Firefox, and headless Canvas match identically).
 *
 * Falls back cleanly to the compact 3-4 base rings derived from `planGlowBrushPasses` inside the
 * same single `<Shape>` whenever offscreen Canvas2D is unavailable or the surface exceeds budget.
 */

import {
  planGlowBrushPasses,
  planStudioFxBrushPressurePath,
  planStudioFxLuminousRibbonPass,
  studioFxLuminousRibbonPolygonCount,
  traceStudioFxLuminousRibbonPass,
  type StudioFxLuminousRibbonPassPlan,
  type StudioFxPressurePathPlan,
  type StudioIncrementalFxPressurePathBuilder,
} from "../workspace/fx-brush";

import { getFxLuminousPlanSlab } from "./studio-fx-luminous-polygon-slab";
import { tryWasmGlowBloomAlphaBlurLutRgba } from "./wasm64-glow-bloom-bridge";
import {
  fillStudioFxLuminousRibbonPass,
  resolveStudioFxLuminousRetainedFramePath,
  STUDIO_FX_GLOW_BLOOM_RETAINED_PASS_COUNT,
  type StudioFxLuminousRetainedPass,
} from "./studio-fx-luminous-retained-path";

import type { StudioCanvasContextLike } from "../canvas/studio-stage-handle-types";
import type { DrawEl } from "../studio-element-model";

export { STUDIO_FX_GLOW_BLOOM_RETAINED_PASS_COUNT };

/** Safe upper bound for the pooled/cached bloom RGBA surface (16 MiB). */
export const STUDIO_FX_GLOW_BLOOM_MAX_BYTES = 16 * 1024 * 1024;
/** Safe upper bound for any single bloom canvas edge in pixels. */
export const STUDIO_FX_GLOW_BLOOM_MAX_EDGE_PX = 4_096;

const BLOOM_CACHE_MAX_ENTRIES = 24;
const BLOOM_CACHE_MAX_BYTES = 16 * 1024 * 1024;
const COLOR_CACHE_MAX_ENTRIES = 64;
const MAX_EFFECTIVE_DPR = 4;
const SHRINK_POOL_TRIGGER_BYTES = 4 * 1024 * 1024;
const SHRINK_POOL_SMALL_BYTES = 1024 * 1024;
const HASH_F64 = new Float64Array(1);
const HASH_U32 = new Uint32Array(HASH_F64.buffer);

export interface StudioFxGlowBloomRing {
  readonly widthScale: number;
  readonly opacity: number;
  readonly cumulativeAlpha: number;
}

export interface StudioFxGlowBloomProfile {
  readonly key: string;
  readonly softGlow: boolean;
  readonly outerScale: number;
  readonly midScale: number;
  readonly coreScale: number;
  readonly outerAlpha: number;
  readonly coreAlpha: number;
  readonly outerHaloWeight: number;
  readonly maskExpandRatio: number;
  readonly sigmaRatio: number;
  /** Compact 3-4 base ring stack for clean fallback when bloom surface is refused. */
  readonly fallbackRings: readonly StudioFxGlowBloomRing[];
  /** Full 256-entry alpha LUT mapping blurred mask alpha [0..255] onto [0..coreAlpha*255]. */
  readonly alphaLut: Uint8Array;
}

export interface StudioFxGlowBloomPaintParams {
  readonly brushId: "glow" | "soft-glow";
  readonly points: readonly number[];
  readonly pressures: readonly number[] | undefined;
  readonly pressureModel: DrawEl["materialPressureModel"];
  readonly minimumDiameterRatio: number | undefined;
  readonly tension: number;
  readonly baseWidth: number;
  readonly strokeColor: string;
  readonly devicePixelsPerUnit: number;
  readonly producer: StudioIncrementalFxPressurePathBuilder | null;
  readonly retained: StudioFxLuminousRetainedPass | null;
  readonly cacheKey?: string;
}

export interface StudioFxGlowBloomPaintReceipt {
  readonly mode: "bloom" | "fallback-rings" | "empty";
  readonly passCount: number;
  readonly cacheHit: boolean;
  readonly surfaceWidth: number;
  readonly surfaceHeight: number;
  readonly surfaceBytes: number;
  readonly downsample: number;
}

type OffscreenSurface = OffscreenCanvas | HTMLCanvasElement;
type Offscreen2dContext = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
interface Bbox { minX: number; minY: number; maxX: number; maxY: number }
interface CachedBloomEntry {
  readonly signature: string;
  readonly surface: OffscreenSurface;
  readonly width: number;
  readonly height: number;
  readonly bytes: number;
  readonly originX: number;
  readonly originY: number;
  readonly blitW: number;
  readonly blitH: number;
  readonly downsample: number;
}

const PROFILE_CACHE = new Map<string, StudioFxGlowBloomProfile>();
const COLOR_CACHE = new Map<string, readonly [number, number, number, number]>();
const RETAINED_BLOOM_CACHE = new WeakMap<StudioFxLuminousRetainedPass, CachedBloomEntry>();
const COMMITTED_BLOOM_CACHE = new Map<string, CachedBloomEntry>();
let committedCacheBytes = 0;

let poolMaskCanvas: OffscreenSurface | null = null;
let poolMaskCtx: Offscreen2dContext | null = null;
let poolOutCanvas: OffscreenSurface | null = null;
let poolOutCtx: Offscreen2dContext | null = null;
let poolColorCanvas: OffscreenSurface | null = null;
let poolColorCtx: Offscreen2dContext | null = null;
let poolAlphaSrc = new Uint16Array(0);
let poolAlphaTmp = new Uint16Array(0);
let poolAlphaDst = new Uint16Array(0);
let poolImageData: ImageData | null = null;
let poolImageW = 0;
let poolImageH = 0;

const clampUnit = (v: number): number => (v <= 0 ? 0 : v >= 1 ? 1 : v);

function releaseSurface(surface: OffscreenSurface | null | undefined): void {
  if (!surface) return;
  try { surface.width = 0; surface.height = 0; } catch { /* ignore immutable host */ }
}

function maybeShrinkPools(w: number, h: number): void {
  if (w * h * 4 > SHRINK_POOL_SMALL_BYTES) return;
  if (poolMaskCanvas && poolMaskCanvas.width * poolMaskCanvas.height * 4 > SHRINK_POOL_TRIGGER_BYTES) { releaseSurface(poolMaskCanvas); poolMaskCanvas = null; poolMaskCtx = null; }
  if (poolOutCanvas && poolOutCanvas.width * poolOutCanvas.height * 4 > SHRINK_POOL_TRIGGER_BYTES) { releaseSurface(poolOutCanvas); poolOutCanvas = null; poolOutCtx = null; }
  if (poolAlphaSrc.byteLength * 3 > SHRINK_POOL_TRIGGER_BYTES && w * h * 6 <= SHRINK_POOL_SMALL_BYTES) { poolAlphaSrc = new Uint16Array(0); poolAlphaTmp = new Uint16Array(0); poolAlphaDst = new Uint16Array(0); }
  if (poolImageData && poolImageW * poolImageH * 4 > SHRINK_POOL_TRIGGER_BYTES) { poolImageData = null; poolImageW = 0; poolImageH = 0; }
}

function createSurface(width: number, height: number): OffscreenSurface | null {
  if (typeof OffscreenCanvas === "function") {
    try { return new OffscreenCanvas(width, height); } catch { /* fall through */ }
  }
  if (typeof document !== "undefined" && typeof document.createElement === "function") {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    return canvas;
  }
  return null;
}

function get2dContext(surface: OffscreenSurface, willReadFrequently = false): Offscreen2dContext | null {
  try {
    return surface.getContext("2d", willReadFrequently ? { willReadFrequently: true } : undefined) as Offscreen2dContext | null;
  } catch { return null; }
}

/** Reuse capacity only when combining both axes stays inside the actual backing-store budget. */
export function studioFxGlowBloomPoolFits(currentW: number, currentH: number, w: number, h: number): boolean {
  return Math.max(currentW, w) * Math.max(currentH, h) * 4 <= STUDIO_FX_GLOW_BLOOM_MAX_BYTES;
}

function ensurePooledCanvas(kind: "mask" | "out", w: number, h: number): { canvas: OffscreenSurface; ctx: Offscreen2dContext } | null {
  let canvas = kind === "mask" ? poolMaskCanvas : poolOutCanvas;
  let ctx = kind === "mask" ? poolMaskCtx : poolOutCtx;
  if (!canvas) {
    canvas = createSurface(w, h);
    if (!canvas) return null;
    ctx = get2dContext(canvas, kind === "mask");
  } else if (canvas.width < w || canvas.height < h) {
    if (!studioFxGlowBloomPoolFits(canvas.width, canvas.height, w, h)) {
      releaseSurface(canvas);
      if (kind === "mask") { poolMaskCanvas = null; poolMaskCtx = null; }
      else { poolOutCanvas = null; poolOutCtx = null; }
      canvas = createSurface(w, h);
      if (!canvas) return null;
    } else {
      canvas.width = Math.max(canvas.width, w);
      canvas.height = Math.max(canvas.height, h);
    }
    ctx = get2dContext(canvas, kind === "mask");
  } else if (!ctx) {
    ctx = get2dContext(canvas, kind === "mask");
  }
  if (!ctx) return null;
  if (kind === "mask") { poolMaskCanvas = canvas; poolMaskCtx = ctx; }
  else { poolOutCanvas = canvas; poolOutCtx = ctx; }
  return { canvas, ctx };
}

function ensureAlphaBuffers(pixelCount: number): void {
  if (poolAlphaSrc.length >= pixelCount) return;
  let cap = Math.max(4_096, poolAlphaSrc.length * 2);
  while (cap < pixelCount) cap *= 2;
  poolAlphaSrc = new Uint16Array(cap);
  poolAlphaTmp = new Uint16Array(cap);
  poolAlphaDst = new Uint16Array(cap);
}

function ensureImageData(ctx: Offscreen2dContext, w: number, h: number): ImageData | null {
  if (poolImageData && poolImageW === w && poolImageH === h) return poolImageData;
  if (typeof ctx.createImageData !== "function") return null;
  poolImageData = ctx.createImageData(w, h);
  poolImageW = w;
  poolImageH = h;
  return poolImageData;
}

/** Standard normal CDF (Abramowitz & Stegun 26.2.17) and bisection inverse. */
function normalCdf(z: number): number {
  const az = Math.abs(z);
  const t = 1 / (1 + 0.2316419 * az);
  const poly = t * (0.319381530 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
  const tail = Math.exp(-0.5 * az * az) * 0.3989422804014327 * poly;
  return z >= 0 ? 1 - tail : tail;
}

function inverseNormalCdf(p: number): number {
  let lo = -4;
  let hi = 4;
  const target = Math.max(1e-4, Math.min(1 - 1e-4, p));
  for (let i = 0; i < 18; i += 1) {
    const mid = (lo + hi) * 0.5;
    if (normalCdf(mid) < target) lo = mid;
    else hi = mid;
  }
  return (lo + hi) * 0.5;
}

function extractFallbackRings(
  curve: readonly { readonly widthScale: number; readonly alpha: number }[],
  softGlow: boolean,
): readonly StudioFxGlowBloomRing[] {
  const first = curve[0]!;
  const last = curve[curve.length - 1]!;
  const targets = softGlow ? [0, 0.33, 0.66, 1] : [0, 0.5, 1];
  const widthAt = (alpha: number): number => {
    for (let i = 0; i < curve.length; i += 1) {
      if (curve[i]!.alpha >= alpha) return curve[i]!.widthScale;
    }
    return last.widthScale;
  };
  const rings: StudioFxGlowBloomRing[] = [];
  let carried = 0;
  for (const frac of targets) {
    const targetAlpha = frac === 0 ? first.alpha : frac === 1 ? last.alpha : first.alpha + (last.alpha - first.alpha) * frac;
    const widthScale = frac === 0 ? first.widthScale : frac === 1 ? last.widthScale : widthAt(targetAlpha);
    rings.push({ widthScale, opacity: clampUnit((targetAlpha - carried) / Math.max(1e-6, 1 - carried)), cumulativeAlpha: targetAlpha });
    carried = targetAlpha;
  }
  return Object.freeze(rings);
}

/**
 * Builds a unified monotonic 256-entry alpha LUT mapping a blurred binary halo mask `[0..255]`
 * continuously from `0` outside the outer ring right up to `coreAlpha` inside the core, so the
 * core-to-halo gradient matches the 48-shell reference smoothly with zero hard edge step.
 */
export function buildStudioFxGlowBloomAlphaLut(
  curve: readonly { readonly widthScale: number; readonly alpha: number }[],
  outerScale: number,
  coreScale: number,
  maskExpandRatio: number,
  sigmaRatio: number,
  coreAlpha: number,
): Uint8Array {
  const lut = new Uint8Array(256);
  const span = Math.max(1e-4, outerScale - coreScale);
  const maskEdge = coreScale + span * maskExpandRatio;
  const sigma = Math.max(1e-4, span * sigmaRatio);
  const fadeOut = outerScale * 1.0;
  const fadeIn = outerScale * 0.93;

  const evalAt = (wScale: number): number => {
    if (wScale >= fadeOut) return 0;
    if (wScale <= coreScale) return coreAlpha;
    let raw = curve[0]!.alpha;
    for (let i = 1; i < curve.length; i += 1) {
      const prev = curve[i - 1]!;
      const curr = curve[i]!;
      if (wScale >= curr.widthScale) {
        const segSpan = prev.widthScale - curr.widthScale;
        const t = segSpan > 1e-6 ? (prev.widthScale - wScale) / segSpan : 1;
        raw = prev.alpha + (curr.alpha - prev.alpha) * clampUnit(t);
        break;
      }
      raw = curr.alpha;
    }
    if (wScale > fadeIn) {
      const t = (fadeOut - wScale) / Math.max(1e-4, fadeOut - fadeIn);
      raw *= t * t * (3 - 2 * t);
    }
    return Math.min(coreAlpha, raw);
  };

  for (let i = 1; i < 256; i += 1) {
    const blurAlpha = i / 255;
    if (blurAlpha <= 0.004) continue;
    const widthScale = maskEdge - inverseNormalCdf(blurAlpha) * sigma;
    lut[i] = Math.round(clampUnit(evalAt(widthScale)) * 255);
  }
  return lut;
}

/** Derives bloom & fallback parameters directly from `planGlowBrushPasses` (zero drift). */
export function resolveStudioFxGlowBloomProfile(baseWidth: number, softGlow: boolean): StudioFxGlowBloomProfile {
  const safeWidth = Number.isFinite(baseWidth) ? Math.max(0.5, baseWidth) : 12;
  const key = softGlow ? "soft-glow" : safeWidth < 6 ? "glow-thin" : "glow";
  const cached = PROFILE_CACHE.get(key);
  if (cached) return cached;

  const shells = planGlowBrushPasses(safeWidth, softGlow);
  const cumulative: Array<{ widthScale: number; alpha: number }> = [];
  let carried = 0;
  for (const shell of shells) {
    carried = 1 - (1 - carried) * (1 - clampUnit(shell.opacity));
    const prev = cumulative[cumulative.length - 1];
    if (prev && Math.abs(prev.widthScale - shell.widthScale) < 1e-6) prev.alpha = carried;
    else cumulative.push({ widthScale: shell.widthScale, alpha: carried });
  }
  const outerScale = cumulative[0]!.widthScale;
  const outerAlpha = cumulative[0]!.alpha;
  const coreScale = cumulative[cumulative.length - 1]!.widthScale;
  const coreAlpha = cumulative[cumulative.length - 1]!.alpha;
  const midTarget = coreAlpha * 0.45;
  let midScale = (outerScale + coreScale) * 0.5;
  for (let i = 1; i < cumulative.length; i += 1) {
    if (cumulative[i]!.alpha >= midTarget) { midScale = cumulative[i]!.widthScale; break; }
  }
  const outerHaloWeight = clampUnit((outerScale - 0.8) / 3.4);
  const maskExpandRatio = softGlow ? 0.38 : 0.36;
  const sigmaRatio = softGlow ? 0.3 : 0.27;
  const profile: StudioFxGlowBloomProfile = Object.freeze({
    key, softGlow, outerScale, midScale, coreScale, outerAlpha, coreAlpha, outerHaloWeight,
    maskExpandRatio, sigmaRatio,
    fallbackRings: extractFallbackRings(cumulative, softGlow),
    alphaLut: buildStudioFxGlowBloomAlphaLut(cumulative, outerScale, coreScale, maskExpandRatio, sigmaRatio, coreAlpha),
  });
  PROFILE_CACHE.set(key, profile);
  return profile;
}

function boxesForGauss(sigma: number, boxCount: number): readonly number[] {
  if (!(sigma > 0.1)) return Array.from({ length: boxCount }, () => 1);
  let wl = Math.floor(Math.sqrt((12 * sigma * sigma) / boxCount + 1));
  if (wl % 2 === 0) wl -= 1;
  wl = Math.max(1, wl);
  const wu = wl + 2;
  const m = Math.round((12 * sigma * sigma - boxCount * wl * wl - 4 * boxCount * wl - 3 * boxCount) / (-4 * wl - 4));
  return Array.from({ length: boxCount }, (_, i) => (i < m ? wl : wu));
}

function boxBlurPass(src: Uint16Array, dst: Uint16Array, w: number, h: number, radius: number, vertical: boolean): void {
  const diameter = radius + radius + 1;
  const half = diameter >> 1;
  const outerLen = vertical ? w : h;
  const innerLen = vertical ? h : w;
  const stride = vertical ? w : 1;
  for (let o = 0; o < outerLen; o += 1) {
    const base = vertical ? o : o * w;
    let sum = 0;
    for (let d = -radius; d <= radius; d += 1) {
      if (d >= 0 && d < innerLen) sum += src[base + d * stride]!;
    }
    for (let i = 0; i < innerLen; i += 1) {
      dst[base + i * stride] = (sum + half) / diameter;
      const outIdx = i - radius;
      const inIdx = i + radius + 1;
      if (outIdx >= 0) sum -= src[base + outIdx * stride]!;
      if (inIdx < innerLen) sum += src[base + inIdx * stride]!;
    }
  }
}

/** Deterministic 3-pass separable box blur over a single alpha channel (`[0..255]`, zero-padded). */
export function separableBoxBlurAlpha(
  src: Uint16Array, tmp: Uint16Array, dst: Uint16Array, w: number, h: number, sigma: number,
): void {
  const count = w * h;
  if (count === 0) return;
  let input = src;
  for (const size of boxesForGauss(sigma, 3)) {
    const radius = Math.max(0, Math.floor((size - 1) * 0.5));
    if (radius === 0) {
      if (input !== dst) dst.set(input.subarray(0, count));
      input = dst;
      continue;
    }
    boxBlurPass(input, tmp, w, h, radius, false);
    boxBlurPass(tmp, dst, w, h, radius, true);
    input = dst;
  }
}

function parseColorRgba(color: string): readonly [number, number, number, number] {
  const key = color.trim();
  const cached = COLOR_CACHE.get(key);
  if (cached) {
    COLOR_CACHE.delete(key);
    COLOR_CACHE.set(key, cached);
    return cached;
  }
  let parsed: readonly [number, number, number, number] | null = null;
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/iu.exec(key);
  if (hex) {
    const d = hex[1]!;
    const full = d.length <= 4 ? d.split("").map((c) => c + c).join("") : d;
    parsed = [
      Number.parseInt(full.slice(0, 2), 16), Number.parseInt(full.slice(2, 4), 16),
      Number.parseInt(full.slice(4, 6), 16), full.length === 8 ? Number.parseInt(full.slice(6, 8), 16) / 255 : 1,
    ];
  } else {
    const rgb = /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)$/iu.exec(key);
    if (rgb) {
      parsed = [
        Math.max(0, Math.min(255, Math.round(Number(rgb[1])))),
        Math.max(0, Math.min(255, Math.round(Number(rgb[2])))),
        Math.max(0, Math.min(255, Math.round(Number(rgb[3])))),
        rgb[4] === undefined ? 1 : clampUnit(Number(rgb[4])),
      ];
    }
  }
  if (!parsed) {
    if (!poolColorCanvas) {
      poolColorCanvas = createSurface(1, 1);
      poolColorCtx = poolColorCanvas ? get2dContext(poolColorCanvas, true) : null;
    }
    if (poolColorCtx && typeof poolColorCtx.getImageData === "function") {
      poolColorCtx.clearRect(0, 0, 1, 1);
      poolColorCtx.fillStyle = key;
      poolColorCtx.fillRect(0, 0, 1, 1);
      const px = poolColorCtx.getImageData(0, 0, 1, 1).data;
      parsed = [px[0]!, px[1]!, px[2]!, px[3]! / 255];
    } else parsed = [255, 255, 255, 1];
  }
  if (COLOR_CACHE.size >= COLOR_CACHE_MAX_ENTRIES) {
    const oldest = COLOR_CACHE.keys().next().value;
    if (oldest !== undefined) COLOR_CACHE.delete(oldest);
  }
  COLOR_CACHE.set(key, parsed);
  return parsed;
}

function measureCorePlanBounds(plan: StudioFxLuminousRibbonPassPlan): Bbox | null {
  const slab = getFxLuminousPlanSlab(plan);
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  if (slab) {
    const b = slab.bodyCoords;
    for (let i = 0, len = slab.bodyCount * 8; i < len; i += 2) {
      const x = b[i]!, y = b[i + 1]!;
      if (x < minX) minX = x; if (x > maxX) maxX = x;
      if (y < minY) minY = y; if (y > maxY) maxY = y;
    }
    const c = slab.circleCoords;
    for (let i = 0, len = slab.circleCount * 3; i < len; i += 3) {
      const cx = c[i]!, cy = c[i + 1]!, r = c[i + 2]!;
      if (cx - r < minX) minX = cx - r; if (cx + r > maxX) maxX = cx + r;
      if (cy - r < minY) minY = cy - r; if (cy + r > maxY) maxY = cy + r;
    }
  } else {
    for (const poly of plan.polygons) {
      const pts = poly.points;
      for (let i = 0; i + 1 < pts.length; i += 2) {
        const x = pts[i]!, y = pts[i + 1]!;
        if (x < minX) minX = x; if (x > maxX) maxX = x;
        if (y < minY) minY = y; if (y > maxY) maxY = y;
      }
    }
  }
  return Number.isFinite(minX) && Number.isFinite(minY) && Number.isFinite(maxX) && Number.isFinite(maxY) && maxX >= minX && maxY >= minY
    ? { minX, minY, maxX, maxY }
    : null;
}

/**
 * Strokes pressure-scaled binary mask segments batched by rounded pixel width so a 3,200-segment
 * stroke executes in ~10 `ctx.stroke()` calls instead of 3,200, while keeping exact outer halo
 * pressure scaling matching `planGlowBrushPasses` + `haloWeight`.
 */
function drawPressureMaskSegments(
  ctx: Offscreen2dContext, pressurePath: StudioFxPressurePathPlan,
  baseWidth: number, profile: StudioFxGlowBloomProfile,
): void {
  const segments = pressurePath.segments;
  if (segments.length === 0) return;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  let activeWidth = -1;
  let pathOpen = false;
  const flush = (): void => { if (pathOpen) { ctx.stroke(); pathOpen = false; } };
  for (let i = 0; i < segments.length; i += 1) {
    const seg = segments[i]!;
    const outerSegScale = seg.widthScale + (seg.haloScale - seg.widthScale) * profile.outerHaloWeight;
    const outerR = profile.outerScale * outerSegScale;
    const coreR = profile.coreScale * seg.widthScale;
    const maskWidth = Math.max(1, Math.round(baseWidth * (coreR + profile.maskExpandRatio * Math.max(0, outerR - coreR))));
    if (maskWidth !== activeWidth) {
      flush();
      activeWidth = maskWidth;
      ctx.lineWidth = maskWidth;
      ctx.beginPath();
      pathOpen = true;
    }
    ctx.moveTo(seg.moveX, seg.moveY);
    if (seg.command === "cubic") ctx.bezierCurveTo(seg.control1X, seg.control1Y, seg.control2X, seg.control2Y, seg.endX, seg.endY);
    else if (seg.command === "quadratic") ctx.quadraticCurveTo(seg.controlX, seg.controlY, seg.endX, seg.endY);
    else ctx.lineTo(seg.endX, seg.endY);
  }
  flush();
}

function mixF64(h: number, value: number): number {
  HASH_F64[0] = value === 0 ? 0 : Number.isNaN(value) ? Number.NaN : value;
  const step = Math.imul(h ^ HASH_U32[0]!, 16_777_619);
  return Math.imul(step ^ HASH_U32[1]!, 16_777_619);
}

function buildSignature(
  params: StudioFxGlowBloomPaintParams, profile: StudioFxGlowBloomProfile,
  pressurePath: StudioFxPressurePathPlan, corePlan: StudioFxLuminousRibbonPassPlan,
  opacity: number, ds: number, dprKey: number, bbox: Bbox,
): string {
  let h = 2_166_136_261;
  const slab = getFxLuminousPlanSlab(corePlan);
  if (slab) {
    h = mixF64(mixF64(mixF64(h, slab.polygonCount), slab.bodyCount), slab.circleCount);
    const b = slab.bodyCoords;
    for (let i = 0, len = slab.bodyCount * 8; i < len; i += 1) h = mixF64(h, b[i]!);
    const c = slab.circleCoords;
    for (let i = 0, len = slab.circleCount * 3; i < len; i += 1) h = mixF64(h, c[i]!);
  } else {
    h = mixF64(h, corePlan.polygons.length);
    for (const poly of corePlan.polygons) {
      const pts = poly.points;
      for (let i = 0; i < pts.length; i += 1) h = mixF64(h, pts[i]!);
    }
  }
  const segs = pressurePath.segments;
  h = mixF64(h, segs.length);
  for (let i = 0; i < segs.length; i += 1) {
    const s = segs[i]!;
    h = mixF64(mixF64(mixF64(mixF64(h, s.pressure), s.widthScale), s.haloScale), s.opacityScale);
  }
  if (params.pressures) {
    h = mixF64(h, params.pressures.length);
    for (let i = 0; i < params.pressures.length; i += 1) h = mixF64(h, params.pressures[i]!);
  }
  h = mixF64(mixF64(h, params.tension), params.minimumDiameterRatio ?? -1);
  const gen = params.retained ? params.retained.builder.generation() : 0;
  return `${profile.key}|${params.strokeColor}|${params.pressureModel ?? ""}|${Math.round(params.baseWidth * 100)}|${Math.round(opacity * 1000)}|${ds}|${dprKey}|${gen}|${Math.round(bbox.minX * 10)},${Math.round(bbox.minY * 10)},${Math.round(bbox.maxX * 10)},${Math.round(bbox.maxY * 10)}|${(h >>> 0).toString(16)}`;
}

function storeCommittedCache(key: string, entry: CachedBloomEntry): void {
  const existing = COMMITTED_BLOOM_CACHE.get(key);
  if (existing) {
    committedCacheBytes -= existing.bytes;
    COMMITTED_BLOOM_CACHE.delete(key);
    if (existing.surface !== entry.surface) releaseSurface(existing.surface);
  }
  while (COMMITTED_BLOOM_CACHE.size >= BLOOM_CACHE_MAX_ENTRIES || committedCacheBytes + entry.bytes > BLOOM_CACHE_MAX_BYTES) {
    const oldestKey = COMMITTED_BLOOM_CACHE.keys().next().value;
    if (oldestKey === undefined) break;
    const oldest = COMMITTED_BLOOM_CACHE.get(oldestKey);
    committedCacheBytes -= oldest?.bytes ?? 0;
    COMMITTED_BLOOM_CACHE.delete(oldestKey);
    releaseSurface(oldest?.surface);
  }
  if (entry.bytes <= BLOOM_CACHE_MAX_BYTES) {
    COMMITTED_BLOOM_CACHE.set(key, entry);
    committedCacheBytes += entry.bytes;
  } else {
    releaseSurface(entry.surface);
  }
}

function drawDirectFallbackRings(
  context: StudioCanvasContextLike, pressurePath: StudioFxPressurePathPlan,
  corePlan: StudioFxLuminousRibbonPassPlan, profile: StudioFxGlowBloomProfile, params: StudioFxGlowBloomPaintParams,
): StudioFxGlowBloomPaintReceipt {
  const inheritedAlpha = context.globalAlpha;
  context.save();
  context.fillStyle = params.strokeColor;
  for (let i = 0; i < profile.fallbackRings.length - 1; i += 1) {
    const ring = profile.fallbackRings[i]!;
    const plan = planStudioFxLuminousRibbonPass({
      brushId: params.brushId, pressurePath, baseWidth: params.baseWidth,
      passWidthScale: ring.widthScale, passOpacity: ring.opacity, luminousCore: false,
    });
    if (studioFxLuminousRibbonPolygonCount(plan) === 0) continue;
    context.globalAlpha = inheritedAlpha * plan.opacity;
    fillStudioFxLuminousRibbonPass(context, plan, null);
  }
  context.globalAlpha = inheritedAlpha * corePlan.opacity;
  fillStudioFxLuminousRibbonPass(context, corePlan, params.retained);
  context.restore();
  return { mode: "fallback-rings", passCount: profile.fallbackRings.length, cacheHit: false, surfaceWidth: 0, surfaceHeight: 0, surfaceBytes: 0, downsample: 1 };
}

function blitBloom(context: StudioCanvasContextLike, src: OffscreenSurface, w: number, h: number, ox: number, oy: number, ww: number, wh: number, alpha: number): void {
  context.save();
  context.imageSmoothingEnabled = true;
  context.globalAlpha = alpha;
  context.drawImage(src as CanvasImageSource, 0, 0, w, h, ox, oy, ww, wh);
  context.restore();
}

/**
 * Paints a canonical `glow` or `soft-glow` stroke using 1 retained core `Path2D` pass plus a
 * deterministic downsampled separable box-blur bloom surface. `globalCompositeOperation` is owned
 * and applied by the enclosing Konva `<Shape>` at blit time.
 */
export function paintStudioDrawGlowBloom(
  context: StudioCanvasContextLike,
  params: StudioFxGlowBloomPaintParams,
): StudioFxGlowBloomPaintReceipt {
  const safeWidth = Number.isFinite(params.baseWidth) ? Math.max(0.5, params.baseWidth) : 12;
  const profile = resolveStudioFxGlowBloomProfile(safeWidth, params.brushId === "soft-glow");
  const fxInput = {
    brushId: params.brushId, points: params.points, pressures: params.pressures,
    pressureModel: params.pressureModel, minimumDiameterRatio: params.minimumDiameterRatio, tension: params.tension,
  } as const;
  const pressurePath = params.producer ? params.producer.append(fxInput) : planStudioFxBrushPressurePath(fxInput);
  const coreInput = {
    brushId: params.brushId, pressurePath, baseWidth: safeWidth,
    passWidthScale: profile.coreScale, passOpacity: profile.coreAlpha, luminousCore: true,
  } as const;
  const corePlan = params.producer && params.retained
    ? params.retained.builder.append({ ...coreInput, producer: params.producer })
    : planStudioFxLuminousRibbonPass(coreInput);
  if (studioFxLuminousRibbonPolygonCount(corePlan) === 0) {
    return { mode: "empty", passCount: 0, cacheHit: false, surfaceWidth: 0, surfaceHeight: 0, surfaceBytes: 0, downsample: 1 };
  }
  const bbox = measureCorePlanBounds(corePlan);
  if (!bbox || typeof context.drawImage !== "function" || (typeof OffscreenCanvas !== "function" && typeof document === "undefined")) {
    return drawDirectFallbackRings(context, pressurePath, corePlan, profile, params);
  }
  const effectiveDpr = Math.min(MAX_EFFECTIVE_DPR, Number.isFinite(params.devicePixelsPerUnit) && params.devicePixelsPerUnit > 0 ? params.devicePixelsPerUnit : 1);
  const maxPressureHalo = pressurePath.segments.reduce((m, s) => Math.max(m, s.haloScale, s.widthScale), 1);
  let meanPressureHalo = 1;
  if (pressurePath.segments.length > 0) {
    let sum = 0;
    for (let i = 0; i < pressurePath.segments.length; i += 1) {
      const s = pressurePath.segments[i]!;
      sum += s.widthScale + (s.haloScale - s.widthScale) * profile.outerHaloWeight;
    }
    meanPressureHalo = Math.max(0.5, sum / pressurePath.segments.length);
  }
  const haloExtendWorld = Math.max(1, (profile.outerScale - profile.coreScale) * safeWidth * 0.5 * maxPressureHalo);
  const sigmaWorld = Math.max(1, (profile.outerScale - profile.coreScale) * safeWidth * 0.5 * profile.sigmaRatio * (0.55 + 0.45 * meanPressureHalo));
  const pad = Math.ceil(haloExtendWorld + 3 * sigmaWorld + 2);
  const originX = bbox.minX - pad;
  const originY = bbox.minY - pad;
  const worldW = Math.max(1, bbox.maxX - bbox.minX + pad * 2);
  const worldH = Math.max(1, bbox.maxY - bbox.minY + pad * 2);

  let downsample = haloExtendWorld * effectiveDpr > 44 ? 4 : haloExtendWorld * effectiveDpr > 20 ? 2 : 1;
  let surfaceW = Math.max(1, Math.ceil((worldW * effectiveDpr) / downsample));
  let surfaceH = Math.max(1, Math.ceil((worldH * effectiveDpr) / downsample));
  let surfaceBytes = surfaceW * surfaceH * 4;
  if (surfaceBytes > STUDIO_FX_GLOW_BLOOM_MAX_BYTES || surfaceW > STUDIO_FX_GLOW_BLOOM_MAX_EDGE_PX || surfaceH > STUDIO_FX_GLOW_BLOOM_MAX_EDGE_PX) {
    if (downsample < 4) {
      downsample = 4;
      surfaceW = Math.max(1, Math.ceil((worldW * effectiveDpr) / downsample));
      surfaceH = Math.max(1, Math.ceil((worldH * effectiveDpr) / downsample));
      surfaceBytes = surfaceW * surfaceH * 4;
    }
    if (surfaceBytes > STUDIO_FX_GLOW_BLOOM_MAX_BYTES || surfaceW > STUDIO_FX_GLOW_BLOOM_MAX_EDGE_PX || surfaceH > STUDIO_FX_GLOW_BLOOM_MAX_EDGE_PX) {
      return drawDirectFallbackRings(context, pressurePath, corePlan, profile, params);
    }
  }

  const coreWeightedOpacity = profile.coreAlpha > 0 ? clampUnit(corePlan.opacity / profile.coreAlpha) : 1;
  const scale = effectiveDpr / downsample;
  const blitW = surfaceW / scale;
  const blitH = surfaceH / scale;
  const sig = buildSignature(params, profile, pressurePath, corePlan, corePlan.opacity, downsample, Math.round(effectiveDpr * 100), bbox);
  const retainedCached = params.retained ? RETAINED_BLOOM_CACHE.get(params.retained) : undefined;
  let committedCached: CachedBloomEntry | undefined;
  if (!params.retained && params.cacheKey) {
    committedCached = COMMITTED_BLOOM_CACHE.get(params.cacheKey);
    if (committedCached?.signature === sig) {
      COMMITTED_BLOOM_CACHE.delete(params.cacheKey);
      COMMITTED_BLOOM_CACHE.set(params.cacheKey, committedCached);
    }
  }
  const cached = retainedCached?.signature === sig ? retainedCached : committedCached?.signature === sig ? committedCached : undefined;
  if (cached) {
    blitBloom(context, cached.surface, cached.width, cached.height, cached.originX, cached.originY, cached.blitW, cached.blitH, context.globalAlpha * coreWeightedOpacity);
    return { mode: "bloom", passCount: STUDIO_FX_GLOW_BLOOM_RETAINED_PASS_COUNT, cacheHit: true, surfaceWidth: cached.width, surfaceHeight: cached.height, surfaceBytes: cached.bytes, downsample: cached.downsample };
  }

  maybeShrinkPools(surfaceW, surfaceH);
  const maskEntry = ensurePooledCanvas("mask", surfaceW, surfaceH);
  const outEntry = ensurePooledCanvas("out", surfaceW, surfaceH);
  if (!maskEntry || !outEntry || typeof maskEntry.ctx.getImageData !== "function" || typeof outEntry.ctx.putImageData !== "function") {
    return drawDirectFallbackRings(context, pressurePath, corePlan, profile, params);
  }
  const corePath = resolveStudioFxLuminousRetainedFramePath(corePlan, params.retained);
  const mctx = maskEntry.ctx;
  mctx.save();
  mctx.setTransform(1, 0, 0, 1, 0, 0);
  mctx.globalCompositeOperation = "source-over";
  mctx.globalAlpha = 1;
  mctx.clearRect(0, 0, surfaceW, surfaceH);
  mctx.setTransform(scale, 0, 0, scale, -originX * scale, -originY * scale);
  mctx.fillStyle = "#ffffff";
  mctx.strokeStyle = "#ffffff";
  if (corePath) {
    try { mctx.fill(corePath, "nonzero"); } catch { mctx.beginPath(); traceStudioFxLuminousRibbonPass(mctx, corePlan); mctx.fill(); }
  } else { mctx.beginPath(); traceStudioFxLuminousRibbonPass(mctx, corePlan); mctx.fill(); }
  drawPressureMaskSegments(mctx, pressurePath, safeWidth, profile);
  mctx.restore();

  const pixels = mctx.getImageData(0, 0, surfaceW, surfaceH).data;
  const pixelCount = surfaceW * surfaceH;
  const outImage = ensureImageData(outEntry.ctx, surfaceW, surfaceH);
  if (!outImage) return drawDirectFallbackRings(context, pressurePath, corePlan, profile, params);
  const [cr, cg, cb, ca] = parseColorRgba(params.strokeColor);
  const lut = profile.alphaLut;
  const out = outImage.data;
  if (tryWasmGlowBloomAlphaBlurLutRgba(pixels, out, lut, surfaceW, surfaceH, sigmaWorld * scale, cr, cg, cb, ca) === null) {
    ensureAlphaBuffers(pixelCount);
    for (let i = 0; i < pixelCount; i += 1) poolAlphaSrc[i] = pixels[i * 4 + 3]!;
    separableBoxBlurAlpha(poolAlphaSrc, poolAlphaTmp, poolAlphaDst, surfaceW, surfaceH, sigmaWorld * scale);
    for (let i = 0; i < pixelCount; i += 1) {
      const raw = poolAlphaDst[i]!;
      const a = lut[raw > 255 ? 255 : raw]!;
      const off = i * 4;
      out[off] = cr; out[off + 1] = cg; out[off + 2] = cb;
      out[off + 3] = ca >= 0.999 ? a : Math.round(a * ca);
    }
    // Zero outer ring only when an interior remains (never blank tiny zoomed-out <=2px strokes).
    if (surfaceW > 2 && surfaceH > 2) {
      for (let x = 0; x < surfaceW; x += 1) { out[x * 4 + 3] = 0; out[((surfaceH - 1) * surfaceW + x) * 4 + 3] = 0; }
      for (let y = 0; y < surfaceH; y += 1) { out[y * surfaceW * 4 + 3] = 0; out[(y * surfaceW + surfaceW - 1) * 4 + 3] = 0; }
    }
  }
  let blitSrc: OffscreenSurface | null = null;
  if (params.retained || params.cacheKey) {
    const snap = createSurface(surfaceW, surfaceH);
    const sctx = snap ? get2dContext(snap) : null;
    if (snap && sctx) {
      sctx.putImageData(outImage, 0, 0);
      const entry: CachedBloomEntry = { signature: sig, surface: snap, width: surfaceW, height: surfaceH, bytes: surfaceBytes, originX, originY, blitW, blitH, downsample };
      if (params.retained) {
        const prev = RETAINED_BLOOM_CACHE.get(params.retained);
        if (prev && prev.surface !== snap) releaseSurface(prev.surface);
        RETAINED_BLOOM_CACHE.set(params.retained, entry);
      } else if (params.cacheKey) storeCommittedCache(params.cacheKey, entry);
      blitSrc = snap;
    } else releaseSurface(snap);
  }
  if (!blitSrc) {
    const octx = outEntry.ctx;
    octx.save(); octx.setTransform(1, 0, 0, 1, 0, 0); octx.globalCompositeOperation = "source-over"; octx.globalAlpha = 1;
    // Clear the 1px right/bottom border outside (surfaceW, surfaceH) so bilinear upsampling never bleeds stale pixels.
    if (outEntry.canvas.width > surfaceW) octx.clearRect(surfaceW, 0, 1, Math.min(outEntry.canvas.height, surfaceH + 1));
    if (outEntry.canvas.height > surfaceH) octx.clearRect(0, surfaceH, Math.min(outEntry.canvas.width, surfaceW + 1), 1);
    octx.putImageData(outImage, 0, 0, 0, 0, surfaceW, surfaceH);
    octx.restore();
    blitSrc = outEntry.canvas;
  }
  blitBloom(context, blitSrc, surfaceW, surfaceH, originX, originY, blitW, blitH, context.globalAlpha * coreWeightedOpacity);
  return { mode: "bloom", passCount: STUDIO_FX_GLOW_BLOOM_RETAINED_PASS_COUNT, cacheHit: false, surfaceWidth: surfaceW, surfaceHeight: surfaceH, surfaceBytes, downsample };
}

/** Releases the cached bloom snapshot surface bound to a retained luminous draft pass. */
export function releaseStudioFxGlowBloomRetainedCache(retained: StudioFxLuminousRetainedPass): void {
  const entry = RETAINED_BLOOM_CACHE.get(retained);
  if (!entry) return;
  RETAINED_BLOOM_CACHE.delete(retained);
  releaseSurface(entry.surface);
}

/** Test seam: resets pooled offscreen canvases and caches for isolated measurements. */
export function resetStudioFxGlowBloomPoolsForTest(): void {
  releaseSurface(poolMaskCanvas); releaseSurface(poolOutCanvas); releaseSurface(poolColorCanvas);
  for (const entry of COMMITTED_BLOOM_CACHE.values()) releaseSurface(entry.surface);
  poolMaskCanvas = null; poolMaskCtx = null;
  poolOutCanvas = null; poolOutCtx = null;
  poolColorCanvas = null; poolColorCtx = null;
  poolAlphaSrc = new Uint16Array(0); poolAlphaTmp = new Uint16Array(0); poolAlphaDst = new Uint16Array(0);
  poolImageData = null; poolImageW = 0; poolImageH = 0;
  COMMITTED_BLOOM_CACHE.clear(); committedCacheBytes = 0; COLOR_CACHE.clear();
}
