import { STUDIO_GPU_MAX_READBACK_PIXELS } from "../studio-webgpu-readback";
import type {
  StudioGpuFrameReceipt,
} from "../studio-webgpu-frame-contract";
import type { StudioGpuStroke } from "../studio-webgpu-stroke";
import {
  STUDIO_GPU_DAB_INSTANCE_FLOATS,
  STUDIO_GPU_PRESENTATION_VERTEX_FLOATS,
} from "../studio-webgpu-tile-compositor";
import type { StudioGpuViewport } from "../studio-webgpu-viewport-contract";

/**
 * A surface rewrite must belong to a fresh frame request. `onBeforeSurfaceMutation` runs
 * synchronously after a real viewport/physical-size change has been proven, but before either
 * canvas backing store or the engine viewport is mutated. Callers use that boundary to revoke the
 * currently visible compositor frame and publish `requestId` to their receipt coordinator.
 */
export interface StudioWebGpuResizeOptions {
  readonly requestId?: string;
  readonly render?: boolean;
  readonly onBeforeSurfaceMutation?: (requestId: string) => void;
}

export interface StudioWebGpuResizeOutcome {
  readonly status: "unchanged" | "resized";
  readonly requestId: string;
  readonly rerendered: boolean;
}

/** Suffix-only journal contract; the engine supplies the private revision token itself. */
export interface StudioGpuStrokeJournalSuffixPatch {
  readonly strokeIndex: number;
  readonly previousPointCount: number;
  readonly suffixPoints: readonly number[];
  readonly suffixPressures: readonly number[];
}

export interface StudioGpuStrokeJournalSuffixBatchPatch {
  readonly patches: readonly StudioGpuStrokeJournalSuffixPatch[];
}

export interface NormalizedStudioGpuViewport {
  logicalWidth: number;
  logicalHeight: number;
  cssWidth: number;
  cssHeight: number;
  dpr: number;
  scaleX: number;
  scaleY: number;
  offsetX: number;
  offsetY: number;
  flipX: boolean;
}

export type StudioGpuReadbackTextureFormat =
  | "bgra8unorm"
  | "rgba8unorm";

export interface StudioGpuFrameSnapshot {
  readonly texture: GPUTexture;
  readonly device: GPUDevice;
  readonly format: GPUTextureFormat;
  readonly width: number;
  readonly height: number;
  readonly pixelCount: number;
  readonly byteLength: number;
  readonly alphaMode: "premultiplied";
  readers: number;
  retired: boolean;
}

export interface StudioGpuAuthorityFrame {
  readonly receipt: StudioGpuFrameReceipt;
  readonly generation: number;
  readonly snapshot: StudioGpuFrameSnapshot | null;
}

export interface StudioGpuPendingRenderRequest {
  readonly strokes: readonly StudioGpuStroke[];
  readonly requestId: string;
  readonly frameGeneration: number;
}

export const INSTANCE_BYTES = STUDIO_GPU_DAB_INSTANCE_FLOATS * Float32Array.BYTES_PER_ELEMENT;
export const PRESENTATION_VERTEX_BYTES =
  STUDIO_GPU_PRESENTATION_VERTEX_FLOATS * Float32Array.BYTES_PER_ELEMENT;

export const STUDIO_GPU_MAX_TILE_RESOLUTION_SCALE = 4;
/**
 * Tiles re-rasterize analytically at the presentation density, so the non-mipmapped bilinear
 * presentation sampler always reads them at ~1:1 and deep zoom-out cannot shimmer. This floor only
 * bounds degenerate viewport math (near-zero scales collapsing every tile to single texels); every
 * zoom reachable through the studio UI (view zoom ≥ 0.2 × fit-width scale, normalized dpr ≥ 0.25)
 * stays far above it. Below the floor the constant-scale minification of the old 0.25 floor
 * resumes, which is acceptable for such synthetic viewports.
 */
export const STUDIO_GPU_MIN_TILE_RESOLUTION_SCALE = 1 / 64;
export const STUDIO_GPU_MAX_CONCURRENT_READBACKS = 2;
export const STUDIO_GPU_READBACK_SNAPSHOT_POOL_SIZE = 2;
/** Includes the current authority texture, retired reader-held textures, and the reuse pool. */
export const STUDIO_GPU_MAX_READBACK_SNAPSHOT_BYTES = 128 * 1024 * 1024;
export const STUDIO_GPU_MAX_READBACK_SNAPSHOT_PIXELS = 2 * STUDIO_GPU_MAX_READBACK_PIXELS;
/** Two immutable surfaces are sufficient for one authority frame plus copy-on-write. */
export const STUDIO_GPU_MAX_READBACK_SNAPSHOTS = 2;
/** Overlap CPU pointer planning with one submitted GPU frame without allowing unbounded queue lag. */
export const STUDIO_GPU_MAX_PRESENTATIONS_IN_FLIGHT = 2;
export const DEFAULT_MAX_TEXTURE_DIMENSION = 8_192;
/**
 * Keep live/retained brush accumulation in a high-precision linear-capable surface. Repeated
 * translucent dabs otherwise quantize at every blend into 8-bit storage, which produces visible
 * banding and density drift long before the final presentation/export conversion.
 */
export const STUDIO_GPU_TILE_TEXTURE_FORMAT = "rgba16float" as const;

export function finiteOr(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

export function positiveOr(value: unknown, fallback: number): number {
  const finite = finiteOr(value, fallback);
  return finite > 0 ? finite : fallback;
}

export function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(maximum, Math.max(minimum, value));
}

export function incrementBoundedMetric(value: number): number {
  return value < Number.MAX_SAFE_INTEGER ? value + 1 : Number.MAX_SAFE_INTEGER;
}

export function normalizeViewport(input: StudioGpuViewport): NormalizedStudioGpuViewport {
  const logicalWidth = positiveOr(input.logicalWidth, 1);
  const logicalHeight = positiveOr(input.logicalHeight, 1);
  return {
    logicalWidth,
    logicalHeight,
    cssWidth: positiveOr(input.cssWidth, logicalWidth),
    cssHeight: positiveOr(input.cssHeight, logicalHeight),
    dpr: clamp(positiveOr(input.dpr, 1), 0.25, 4),
    scaleX: positiveOr(input.scaleX, 1),
    scaleY: positiveOr(input.scaleY, 1),
    offsetX: finiteOr(input.offsetX, 0),
    offsetY: finiteOr(input.offsetY, 0),
    flipX: input.flipX === true,
  };
}

export function bufferUsage(): number {
  // Stable WebGPU flags: VERTEX (0x20) | COPY_DST (0x08). Numeric flags also keep node-side
  // fake-device tests independent of whether TypeScript's DOM lib exposes GPUBufferUsage itself.
  return 0x20 | 0x08;
}

export function presentationTextureUsage(retainReadbackSnapshot: boolean): number {
  // RENDER_ATTACHMENT (0x10) | COPY_DST (0x02). COPY_SRC (0x01) is requested only when the
  // consumer opted into immutable receipt readback; live draft presentation never needs it.
  return 0x10 | 0x02 | (retainReadbackSnapshot ? 0x01 : 0);
}

export function readbackTextureUsage(): number {
  // COPY_SRC (0x01) | COPY_DST (0x02).
  return 0x01 | 0x02;
}

export function readbackBufferUsage(): number {
  // MAP_READ (0x01) | COPY_DST (0x08).
  return 0x01 | 0x08;
}

export interface StudioGpuResizePlan {
  readonly changed: boolean;
  readonly nextViewport: NormalizedStudioGpuViewport;
  readonly physicalWidth: number;
  readonly physicalHeight: number;
  readonly physicalSizeChanged: boolean;
}

export function planStudioGpuResize(
  currentViewport: NormalizedStudioGpuViewport,
  input: StudioGpuViewport,
  maxTextureDimension2D: number | undefined,
  canvas: HTMLCanvasElement,
  canvas2dCanvas: HTMLCanvasElement
): StudioGpuResizePlan {
  const nextViewport = normalizeViewport(input);
  const textureLimit = Math.max(1, Number(maxTextureDimension2D ?? DEFAULT_MAX_TEXTURE_DIMENSION));
  const requestedWidth = Math.max(1, Math.round(nextViewport.cssWidth * nextViewport.dpr));
  const requestedHeight = Math.max(1, Math.round(nextViewport.cssHeight * nextViewport.dpr));
  const fit = Math.min(1, textureLimit / requestedWidth, textureLimit / requestedHeight);
  const physicalWidth = Math.max(1, Math.floor(requestedWidth * fit));
  const physicalHeight = Math.max(1, Math.floor(requestedHeight * fit));
  const viewportChanged = !Object.is(nextViewport.logicalWidth, currentViewport.logicalWidth)
    || !Object.is(nextViewport.logicalHeight, currentViewport.logicalHeight)
    || !Object.is(nextViewport.cssWidth, currentViewport.cssWidth)
    || !Object.is(nextViewport.cssHeight, currentViewport.cssHeight)
    || !Object.is(nextViewport.dpr, currentViewport.dpr)
    || !Object.is(nextViewport.scaleX, currentViewport.scaleX)
    || !Object.is(nextViewport.scaleY, currentViewport.scaleY)
    || !Object.is(nextViewport.offsetX, currentViewport.offsetX)
    || !Object.is(nextViewport.offsetY, currentViewport.offsetY)
    || !Object.is(nextViewport.flipX, currentViewport.flipX);
  const physicalSizeChanged = canvas.width !== physicalWidth
    || canvas.height !== physicalHeight
    || canvas2dCanvas.width !== physicalWidth
    || canvas2dCanvas.height !== physicalHeight;
  return {
    changed: viewportChanged || physicalSizeChanged,
    nextViewport,
    physicalWidth,
    physicalHeight,
    physicalSizeChanged,
  };
}

export function applySurfaceVisibility(
  canvas: HTMLCanvasElement,
  canvas2dCanvas: HTMLCanvasElement,
  suspended: boolean,
  backend: "webgpu" | "canvas2d" | null
): void {
  if (canvas === canvas2dCanvas) {
    canvas.style.visibility = suspended || backend === null ? "hidden" : "visible";
    return;
  }
  const hide = suspended || backend === null;
  canvas.style.visibility = !hide && backend === "webgpu" ? "visible" : "hidden";
  canvas2dCanvas.style.visibility = !hide && backend === "canvas2d" ? "visible" : "hidden";
}

export function resetSurfaceBackingStores(
  canvas: HTMLCanvasElement,
  canvas2dCanvas: HTMLCanvasElement
): boolean {
  let released = false;
  for (const surface of new Set([canvas, canvas2dCanvas])) {
    if (surface.width !== 1) {
      surface.width = 1;
      released = true;
    }
    if (surface.height !== 1) {
      surface.height = 1;
      released = true;
    }
  }
  return released;
}

export function applySurfaceDimensions(
  canvas: HTMLCanvasElement,
  canvas2dCanvas: HTMLCanvasElement,
  physicalWidth: number,
  physicalHeight: number
): void {
  for (const surface of new Set([canvas, canvas2dCanvas])) {
    if (surface.width !== physicalWidth) surface.width = physicalWidth;
    if (surface.height !== physicalHeight) surface.height = physicalHeight;
  }
}

