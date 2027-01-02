import type { StudioGpuDabRenderUpdate } from "../studio-webgpu-dab-plan-contract";
import { STUDIO_GPU_MAX_DABS } from "../studio-webgpu-dab-planner";
import type { StudioGpuBackend, StudioGpuFrameReceipt } from "../studio-webgpu-frame-contract";
import { planStudioGpuDabUpdateWithMedia, planStudioGpuDabsWithMedia } from "../studio-webgpu-media-dab-plan";
import {
  STUDIO_GPU_MAX_READBACK_PIXELS,
  type StudioGpuReadbackArea,
} from "../studio-webgpu-readback";
import {
  orderStudioGpuStrokes,
  STUDIO_GPU_STROKE_FEED_REVISION,
  type StudioGpuStroke,
} from "../studio-webgpu-stroke";
import {
  isTrustedStudioGpuStrokeFeedRevision,
  isTrustedStudioGpuStrokeFeedStroke,
} from "../studio-webgpu-stroke-feed";
import type { StudioGpuViewport } from "../studio-webgpu-viewport-contract";
import {
  normalizeViewport,
  STUDIO_GPU_MAX_READBACK_SNAPSHOT_BYTES,
  type StudioGpuReadbackTextureFormat,
} from "./engine-contracts";

function stableFingerprintNumber(value: number): string {
  if (Number.isNaN(value)) return "NaN";
  if (value === Number.POSITIVE_INFINITY) return "+Infinity";
  if (value === Number.NEGATIVE_INFINITY) return "-Infinity";
  if (Object.is(value, -0)) return "-0";
  return String(value);
}

function updateFingerprint(hash: number, value: string | number | boolean | undefined): number {
  const token = typeof value === "number" ? stableFingerprintNumber(value) : String(value);
  let next = hash >>> 0;
  for (let index = 0; index < token.length; index += 1) {
    next ^= token.charCodeAt(index);
    next = Math.imul(next, 0x01000193) >>> 0;
  }
  next ^= 0;
  return Math.imul(next, 0x01000193) >>> 0;
}

export function fingerprintStudioGpuFrame(
  strokes: readonly StudioGpuStroke[],
  viewport: StudioGpuViewport,
  physicalWidth: number,
  physicalHeight: number
): string {
  const normalized = normalizeViewport(viewport);
  let hash = 0x811c9dc5;
  for (const value of [
    normalized.logicalWidth,
    normalized.logicalHeight,
    normalized.cssWidth,
    normalized.cssHeight,
    normalized.dpr,
    normalized.scaleX,
    normalized.scaleY,
    normalized.offsetX,
    normalized.offsetY,
    normalized.flipX,
    physicalWidth,
    physicalHeight,
  ]) {
    hash = updateFingerprint(hash, value);
  }
  const ordered = orderStudioGpuStrokes(strokes);
  hash = updateFingerprint(hash, ordered.length);
  for (const stroke of ordered) {
    const feed = stroke[STUDIO_GPU_STROKE_FEED_REVISION];
    if (
      isTrustedStudioGpuStrokeFeedStroke(stroke)
      && isTrustedStudioGpuStrokeFeedRevision(feed)
    ) {
      hash = updateFingerprint(hash, `feed:${feed.token}`);
      continue;
    }
    for (const value of [
      stroke.id,
      stroke.color,
      stroke.size,
      stroke.opacity,
      stroke.composite,
      stroke.orderKey,
      stroke.points.length,
    ]) {
      hash = updateFingerprint(hash, value);
    }
    if (stroke.pressureModel !== undefined) {
      hash = updateFingerprint(hash, `pressure-model:${stroke.pressureModel}`);
    }
    for (const point of stroke.points) hash = updateFingerprint(hash, point);
    hash = updateFingerprint(hash, stroke.pressures?.length);
    for (const pressure of stroke.pressures ?? []) hash = updateFingerprint(hash, pressure);
  }
  return `${ordered.length}:${hash.toString(16).padStart(8, "0")}`;
}

export function createStudioGpuFrameReceipt(
  strokes: readonly StudioGpuStroke[],
  requestId: string,
  viewport: StudioGpuViewport,
  backend: StudioGpuBackend,
  dabCount: number,
  physicalWidth: number,
  physicalHeight: number
): StudioGpuFrameReceipt {
  return Object.freeze({
    requestId,
    fingerprint: fingerprintStudioGpuFrame(strokes, viewport, physicalWidth, physicalHeight),
    backend,
    complete: true,
    strokeCount: strokes.length,
    dabCount,
    physicalWidth,
    physicalHeight,
  });
}

export function limitStudioGpuDabPlan(
  update: StudioGpuDabRenderUpdate,
  maximumDabs: number
): StudioGpuDabRenderUpdate {
  if (update.dabs.length <= maximumDabs) return update;
  const dabs = update.dabs.slice(0, Math.max(0, maximumDabs));
  const batches = update.batches.flatMap((batch) => {
    if (batch.firstInstance >= dabs.length) return [];
    return [{
      ...batch,
      instanceCount: Math.min(batch.instanceCount, dabs.length - batch.firstInstance),
    }];
  });
  return { mode: update.mode, dabs, batches, complete: false };
}

export function sameStudioGpuFrameReceipt(
  left: StudioGpuFrameReceipt,
  right: StudioGpuFrameReceipt
): boolean {
  return left.requestId === right.requestId
    && left.fingerprint === right.fingerprint
    && left.backend === right.backend
    && left.complete === right.complete
    && left.strokeCount === right.strokeCount
    && left.dabCount === right.dabCount
    && left.physicalWidth === right.physicalWidth
    && left.physicalHeight === right.physicalHeight;
}

export function snapshotStudioGpuReadbackArea(
  area: StudioGpuReadbackArea
): StudioGpuReadbackArea | null {
  if (!area || typeof area !== "object") return null;
  if (area.kind === "viewport") return { kind: "viewport" };
  if (area.kind !== "document" || !area.rect || typeof area.rect !== "object") return null;
  return { kind: "document", rect: { ...area.rect } };
}

export function readbackTextureFormat(
  format: GPUTextureFormat | null | undefined
): StudioGpuReadbackTextureFormat | null {
  return format === "bgra8unorm"
    || format === "rgba8unorm"
    ? format
    : null;
}

export function readbackSnapshotByteLength(width: number, height: number): number | null {
  if (
    !Number.isSafeInteger(width)
    || !Number.isSafeInteger(height)
    || width <= 0
    || height <= 0
  ) {
    return null;
  }
  const pixelCount = width * height;
  if (
    !Number.isSafeInteger(pixelCount)
    || pixelCount > STUDIO_GPU_MAX_READBACK_PIXELS
  ) {
    return null;
  }
  const byteLength = pixelCount * 4;
  return Number.isSafeInteger(byteLength) && byteLength <= STUDIO_GPU_MAX_READBACK_SNAPSHOT_BYTES
    ? byteLength
    : null;
}

export interface RenderedFrameState {
  strokes: readonly StudioGpuStroke[] | null;
  backend: StudioGpuBackend | null;
  dabCount: number;
  complete: boolean;
  invalid: boolean;
}

export function createEmptyRenderedFrameState(): RenderedFrameState {
  return { strokes: null, backend: null, dabCount: 0, complete: false, invalid: true };
}

export function resetRenderedFrameState(state: RenderedFrameState): void {
  state.strokes = null;
  state.backend = null;
  state.dabCount = 0;
  state.complete = false;
  state.invalid = true;
}

export function recordRenderedFrameState(
  state: RenderedFrameState,
  strokes: readonly StudioGpuStroke[],
  backend: StudioGpuBackend,
  update: StudioGpuDabRenderUpdate
): boolean {
  const previousComplete = state.complete;
  state.strokes = strokes;
  state.backend = backend;
  state.dabCount = update.mode === "append" ? state.dabCount + update.dabs.length : update.dabs.length;
  state.complete = update.mode === "rebuild" ? update.complete : previousComplete && update.complete;
  state.invalid = false;
  return state.complete;
}

export function recordRenderedTileFrameState(
  state: RenderedFrameState,
  strokes: readonly StudioGpuStroke[],
  backend: StudioGpuBackend,
  submittedDabCount: number
): void {
  state.strokes = strokes;
  state.backend = backend;
  state.dabCount = submittedDabCount;
  state.complete = true;
  state.invalid = false;
}

export function planStudioGpuRenderUpdateForState(
  state: RenderedFrameState,
  backend: StudioGpuBackend,
  strokes: readonly StudioGpuStroke[]
): StudioGpuDabRenderUpdate {
  if (state.invalid || state.backend !== backend || !state.strokes || !state.complete) {
    return { mode: "rebuild", ...planStudioGpuDabsWithMedia(strokes) };
  }
  const update = planStudioGpuDabUpdateWithMedia(state.strokes, strokes);
  if (update.mode === "rebuild") return update;
  return limitStudioGpuDabPlan(update, Math.max(0, STUDIO_GPU_MAX_DABS - state.dabCount));
}

