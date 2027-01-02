import * as THREE from "three";

import type { StudioVrmTexturePaintBindingDescriptor } from "../studio-vrm-texture-paint-binding";
import {
  applyTextureFillHistoryPixels,
  normalizeScalarOrEmissiveChannelRegion,
} from "../studio-vrm-texture-paint-fill-bake";
import {
  RGBA_CHANNELS,
  StudioVrmTexturePaintFault,
  admitHistoryPeakStack,
  buildTexturePaintRuntimeSnapshot,
  captureHistoryCheckpointStack,
  clearFutureHistoryStack,
  estimateStudioVrmTexturePaintTargetResidentBytes,
  evictHistoryStack,
  failure,
  frozenError,
  removeTargetHistoryStack,
  restoreHistoryCheckpointStack,
  saturatedByteSum,
  success,
  type StudioVrmTexturePaintRuntimeErrorCode,
  type StudioVrmTexturePaintRuntimeResult,
  type StudioVrmTexturePaintRuntimeSnapshot,
} from "../studio-vrm-texture-paint-history-snapshot";
import {
  collectSceneMaterialBindings,
  copyTextureSampling,
  type BaseColorMaterial,
} from "../studio-vrm-texture-paint-material-bindings";
import { EMPTY_STUDIO_VRM_TEXTURE_RECT } from "../studio-vrm-texture-paint-ops";
import {
  disposeCanvas,
  flipRgbaRowsInPlace,
  isCompressedTexture,
  markMaterialChanged,
  sourceTargetId,
  textureImageDimensions,
  type StudioVrmTexturePaintReadableImage,
} from "../studio-vrm-texture-paint-projection";
import { applyStudioVrmTextureUndoEntry } from "../studio-vrm-texture-undo";
import {
  isStudioVrmTextureSize,
  type StudioVrmTextureRect,
  type StudioVrmTextureSize,
} from "../studio-vrm-texture-uv";
import {
  presentationBytesOf,
  type HistoryCheckpoint,
  type HistoryRecord,
  type MaterialBinding,
  type PaintTarget,
  type RuntimeState,
} from "./runtime-contracts";

export function applyHistoryRecord(
  record: HistoryRecord,
  direction: "redo" | "undo",
): boolean {
  if (record.kind === "stroke") {
    return applyStudioVrmTextureUndoEntry(
      record.target.imageData.data,
      record.target.size,
      record.entry,
      direction,
    );
  }
  return applyTextureFillHistoryPixels(record, direction);
}

export function historyRecordDirtyRect(record: HistoryRecord): StudioVrmTextureRect {
  return record.kind === "stroke" ? record.entry.rect : record.rect;
}

export function clearFutureHistory(state: RuntimeState): void {
  clearFutureHistoryStack(state.history);
}

export function captureHistoryCheckpoint(state: RuntimeState): HistoryCheckpoint {
  return captureHistoryCheckpointStack(state.history);
}

export function restoreHistoryCheckpoint(state: RuntimeState, checkpoint: HistoryCheckpoint): void {
  restoreHistoryCheckpointStack(state.history, checkpoint);
}

export function admitHistoryPeak(state: RuntimeState, requiredPeakBytes: number): boolean {
  return admitHistoryPeakStack(state.history, requiredPeakBytes, state.options.maxHistoryBytes);
}

export function evictHistory(state: RuntimeState): void {
  evictHistoryStack(state.history, state.options.maxHistoryEntries, state.options.maxHistoryBytes);
}

export function removeTargetHistory(state: RuntimeState, target: PaintTarget): void {
  removeTargetHistoryStack(state.history, target);
}

export function createRuntimeSnapshot(state: RuntimeState): StudioVrmTexturePaintRuntimeSnapshot {
  return buildTexturePaintRuntimeSnapshot({
    selectedChannel: state.selectedChannel,
    supportedPaintChannels: state.supportedPaintChannels,
    materials: state.materialView.snapshot(),
    selectedMaterialId: state.materialView.selectedId,
    soloMaterialId: state.materialView.soloId,
    disposed: state.disposed,
    hasSampling: state.sampling !== null,
    hasFilling: state.filling !== null,
    pendingPointerId: state.pending?.pointerId ?? null,
    activePointerId: state.active?.pointerId ?? null,
    surfaceSessionState: !state.surfaceSession
      ? "none"
      : state.surfaceSession.token
        ? "active"
        : "reading",
    selectedTarget: state.selectedTarget,
    targets: state.targets,
    aggregateRgbaBytes: state.aggregateRgbaBytes,
    aggregateTargetResidentBytes: state.aggregateTargetResidentBytes,
    presentationBytes: presentationBytesOf(state),
    maxAggregateResidentBytes: state.options.maxAggregateResidentBytes,
    historyPastCount: state.history.past.length,
    historyFutureCount: state.history.future.length,
    historyBytes: state.history.bytes,
    maxHistoryEntries: state.options.maxHistoryEntries,
    maxHistoryBytes: state.options.maxHistoryBytes,
    lastError: state.lastError,
    lastGuidance: state.lastGuidance,
  });
}

export function publishRuntimeState(state: RuntimeState): void {
  if (state.selectedTarget) {
    state.selectedChannel = state.selectedTarget.channel;
    state.materialView.reveal(state.selectedTarget.bindings.keys());
  }
  state.snapshot = createRuntimeSnapshot(state);
  for (const listener of state.listeners) {
    try {
      listener(state.snapshot);
    } catch {
      // State transitions must not be interrupted by a consumer listener.
    }
  }
}

export function failRuntime<T>(
  state: RuntimeState,
  code: StudioVrmTexturePaintRuntimeErrorCode,
): StudioVrmTexturePaintRuntimeResult<T> {
  state.lastError = frozenError(code);
  publishRuntimeState(state);
  return Object.freeze({ ok: false as const, error: state.lastError });
}

export function targetAdmissionError(
  state: RuntimeState,
  size: StudioVrmTextureSize,
): "aggregate-rgba-budget" | "target-rgba-budget" | null {
  const residentBytes = estimateStudioVrmTexturePaintTargetResidentBytes(size);
  if (residentBytes === null || residentBytes > state.options.maxTargetResidentBytes) {
    return "target-rgba-budget";
  }
  const admittedTotal = saturatedByteSum(
    presentationBytesOf(state),
    state.aggregateTargetResidentBytes,
    residentBytes,
    state.options.maxHistoryBytes,
  );
  return admittedTotal > state.options.maxAggregateResidentBytes
    ? "aggregate-rgba-budget"
    : null;
}

export async function readSourceTexture(
  state: RuntimeState,
  texture: THREE.Texture,
  controller: AbortController,
): Promise<StudioVrmTexturePaintRuntimeResult<StudioVrmTexturePaintReadableImage>> {
  if (isCompressedTexture(texture)) return failure("source-compressed");
  if (controller.signal.aborted) return failure("source-read-aborted");
  const knownSize = textureImageDimensions(texture);
  if (knownSize) {
    const admissionError = targetAdmissionError(state, knownSize);
    if (admissionError) return failure(admissionError);
  }
  if ((state.inFlightReadsBySource.get(texture) ?? 0) >= 1) {
    return failure("source-read-active");
  }
  if (state.inFlightReadCount >= state.options.maxConcurrentReads) {
    return failure("read-concurrency-budget");
  }
  state.inFlightReadCount += 1;
  state.inFlightReadsBySource.set(texture, 1);
  state.inFlightReadControllers.add(controller);
  try {
    const readable = await state.materialChannels.read(texture, controller.signal, state.options.readTextureImage);
    if (controller.signal.aborted) return failure("source-read-aborted");
    const size = { width: readable?.width, height: readable?.height };
    if (!isStudioVrmTextureSize(size)) return failure("invalid-dimensions");
    if (!(readable.data instanceof Uint8ClampedArray)) return failure("invalid-dimensions");
    const rgbaBytes = size.width * size.height * RGBA_CHANNELS;
    if (readable.data.byteLength !== rgbaBytes) return failure("invalid-dimensions");
    const admissionError = targetAdmissionError(state, size);
    if (admissionError) return failure(admissionError);
    if (controller.signal.aborted) return failure("source-read-aborted");
    if (texture.flipY) flipRgbaRowsInPlace(readable.data, size);
    return success({ ...size, data: readable.data });
  } catch (error) {
    if (controller.signal.aborted) return failure("source-read-aborted");
    if (error instanceof StudioVrmTexturePaintFault) return failure(error.code);
    return failure("source-unreadable");
  } finally {
    state.inFlightReadControllers.delete(controller);
    state.inFlightReadCount = Math.max(0, state.inFlightReadCount - 1);
    state.inFlightReadsBySource.delete(texture);
  }
}

export function bindUnownedSourceMaterials(
  state: RuntimeState,
  target: PaintTarget,
): StudioVrmTexturePaintRuntimeResult<boolean> {
  if (!target.valid) return failure("target-invalid");
  const candidates = new Map<
    BaseColorMaterial,
    StudioVrmTexturePaintBindingDescriptor
  >();
  for (const [material, descriptor] of collectSceneMaterialBindings(state.scene, target.channel)) {
    if (target.bindings.has(material) || state.presentation?.peek(material, target.channel)) continue;
    try {
      if (state.materialChannels.get(material, target.channel) === target.originalTexture) candidates.set(material, descriptor);
    } catch {
      // A throwing custom material is not a safe binding candidate.
    }
  }

  const changed: MaterialBinding[] = [];
  try {
    for (const [material, descriptor] of candidates) {
      const binding = {
        material,
        originalMap: state.materialChannels.get(material, target.channel),
        descriptor,
      } satisfies MaterialBinding;
      // Register rollback ownership before invoking a potentially hostile custom setter. A
      // setter may store the new map and then throw; recording afterwards would strand a
      // disposed CanvasTexture on the material.
      changed.push(binding);
      state.materialChannels.set(material, target.channel, target.paintedTexture);
      markMaterialChanged(material);
      target.bindings.set(material, binding);
    }
    return success(changed.length > 0);
  } catch {
    for (const binding of changed) {
      try {
        if (state.materialChannels.get(binding.material, target.channel) === target.paintedTexture) {
          state.materialChannels.set(binding.material, target.channel, binding.originalMap);
          markMaterialChanged(binding.material);
        }
      } catch {
        // Preserve the original binding failure.
      }
      target.bindings.delete(binding.material);
    }
    return failure("source-changed");
  }
}

export function createPaintTarget(
  state: RuntimeState,
  source: THREE.Texture,
  readable: StudioVrmTexturePaintReadableImage,
): StudioVrmTexturePaintRuntimeResult<PaintTarget> {
  const existing = state.targetsByOriginal.get(source);
  if (existing) return success(existing);
  const rgbaBytes = readable.width * readable.height * RGBA_CHANNELS;
  const size = { width: readable.width, height: readable.height };
  if (!isStudioVrmTextureSize(size)) return failure("invalid-dimensions");
  const residentBytes = estimateStudioVrmTexturePaintTargetResidentBytes(size);
  if (residentBytes === null) return failure("invalid-dimensions");
  const admissionError = targetAdmissionError(state, size);
  if (admissionError) return failure(admissionError);

  let canvas: HTMLCanvasElement | null = null;
  let context: CanvasRenderingContext2D;
  let imageData: ImageData;
  try {
    canvas = state.options.createCanvas(readable.width, readable.height);
    canvas.width = readable.width;
    canvas.height = readable.height;
    const candidate = canvas.getContext("2d", { willReadFrequently: true });
    if (!candidate) {
      disposeCanvas(canvas);
      return failure("canvas-unavailable");
    }
    context = candidate;
    imageData = context.createImageData(readable.width, readable.height);
    if (imageData.data.byteLength !== rgbaBytes) {
      disposeCanvas(canvas);
      return failure("invalid-dimensions");
    }
    const restored = state.promoting.get(source)?.image;
    if (restored && (restored.width !== size.width || restored.height !== size.height)) {
      disposeCanvas(canvas);
      return failure("binding-conflict");
    }
    imageData.data.set(restored?.data ?? readable.data);
    context.putImageData(imageData, 0, 0);
  } catch {
    if (canvas) disposeCanvas(canvas);
    return failure("canvas-unavailable");
  }
  if (!canvas) return failure("canvas-unavailable");

  const paintedTexture = new THREE.CanvasTexture(canvas);
  try {
    copyTextureSampling(source, paintedTexture);
  } catch {
    paintedTexture.dispose();
    disposeCanvas(canvas);
    return failure("source-unreadable");
  }
  const target: PaintTarget = {
    channel: state.materialChannels.channelOf(source),
    id: sourceTargetId(source),
    originalTexture: source,
    paintedTexture,
    canvas,
    context,
    imageData,
    originalPixels: readable.data,
    size: Object.freeze(size),
    rgbaBytes,
    residentBytes,
    bindings: new Map(),
    valid: true,
    invalidReason: null,
  };
  const bindingResult = bindUnownedSourceMaterials(state, target);
  if (!bindingResult.ok || target.bindings.size === 0) {
    paintedTexture.dispose();
    disposeCanvas(canvas);
    return failure(bindingResult.ok ? "source-changed" : bindingResult.error.code);
  }

  state.targetsByOriginal.set(source, target);
  state.targetsByPainted.set(paintedTexture, target);
  state.targets.push(target);
  state.aggregateRgbaBytes += rgbaBytes;
  state.aggregateTargetResidentBytes += residentBytes;
  return success(target);
}

export function syncPaintTarget(
  state: RuntimeState,
  target: PaintTarget,
  dirtyRect = EMPTY_STUDIO_VRM_TEXTURE_RECT,
): boolean {
  if (!target.valid) return false;
  try {
    normalizeScalarOrEmissiveChannelRegion(target.channel, target.imageData.data, target.size, dirtyRect);
    if (dirtyRect.width > 0 && dirtyRect.height > 0) {
      target.context.putImageData(target.imageData, 0, 0, dirtyRect.x, dirtyRect.y, dirtyRect.width, dirtyRect.height);
    } else {
      target.context.putImageData(target.imageData, 0, 0);
    }
    state.dirtyRectSync.sync({
      texture: target.paintedTexture,
      textureWidth: target.size.width,
      textureHeight: target.size.height,
      dirtyRect,
      rgba: target.imageData.data,
      renderer: state.options.renderer,
      device: state.options.gpuDevice,
      gpuTexture: state.options.resolveGpuTexture?.(target.paintedTexture) ?? null,
    });
    state.contentRevision = Math.min(Number.MAX_SAFE_INTEGER, state.contentRevision + 1);
    return true;
  } catch { return false; }
}

export function invalidatePaintTarget(state: RuntimeState, target: PaintTarget): void {
  if (!target.valid) return;
  target.valid = false;
  target.invalidReason = "canvas-unavailable";
  if (state.active?.target === target) state.active = null;
  if (state.pending?.target === target) {
    state.pending.readController?.abort();
    state.pending = null;
  }
  if (state.surfaceSession?.target === target) {
    state.surfaceSession.controller?.abort();
    state.surfaceSession = null;
  }
  removeTargetHistory(state, target);
  for (const binding of target.bindings.values()) {
    try {
      if (state.materialChannels.get(binding.material, target.channel) === target.paintedTexture) {
        state.materialChannels.set(binding.material, target.channel, binding.originalMap);
        markMaterialChanged(binding.material);
      }
    } catch {
      // Continue releasing the remaining runtime-owned bindings and raster resources.
    }
  }
  target.bindings.clear();
  if (state.targetsByOriginal.get(target.originalTexture) === target) {
    state.targetsByOriginal.delete(target.originalTexture);
  }
  if (state.targetsByPainted.get(target.paintedTexture) === target) {
    state.targetsByPainted.delete(target.paintedTexture);
  }
  const targetIndex = state.targets.indexOf(target);
  if (targetIndex >= 0) state.targets.splice(targetIndex, 1);
  state.aggregateRgbaBytes = Math.max(0, state.aggregateRgbaBytes - target.rgbaBytes);
  state.aggregateTargetResidentBytes = Math.max(0, state.aggregateTargetResidentBytes - target.residentBytes);
  if (state.selectedTarget === target) state.selectedTarget = null;
  state.dirtyRectSync.reset(target.paintedTexture);
  try { target.paintedTexture.dispose(); } catch { /* custom renderer wrapper throw */ }
  disposeCanvas(target.canvas);
}

export function undoRuntimeHistory(state: RuntimeState): StudioVrmTexturePaintRuntimeResult<boolean> {
  if (state.disposed) return failRuntime(state, "disposed");
  if (state.sampling || state.filling || state.pending || state.active || state.surfaceSession) {
    return failRuntime(state, "pointer-active");
  }
  const record = state.history.past.at(-1);
  if (!record) return success(false);
  if (!record.target.valid) return failRuntime(state, "target-invalid");
  if (!applyHistoryRecord(record, "undo")) {
    return failRuntime(state, "invalid-dimensions");
  }
  const dirtyRect = historyRecordDirtyRect(record);
  if (!syncPaintTarget(state, record.target, dirtyRect)) {
    const rolledBack =
      applyHistoryRecord(record, "redo")
      && syncPaintTarget(state, record.target, dirtyRect);
    if (!rolledBack) {
      invalidatePaintTarget(state, record.target);
      return failRuntime(state, "target-invalid");
    }
    return failRuntime(state, "canvas-unavailable");
  }
  state.history.past.pop();
  state.history.future.push(record);
  state.selectedTarget = record.target;
  publishRuntimeState(state);
  return success(true);
}

export function redoRuntimeHistory(state: RuntimeState): StudioVrmTexturePaintRuntimeResult<boolean> {
  if (state.disposed) return failRuntime(state, "disposed");
  if (state.sampling || state.filling || state.pending || state.active || state.surfaceSession) {
    return failRuntime(state, "pointer-active");
  }
  const record = state.history.future.at(-1);
  if (!record) return success(false);
  if (!record.target.valid) return failRuntime(state, "target-invalid");
  if (!applyHistoryRecord(record, "redo")) {
    return failRuntime(state, "invalid-dimensions");
  }
  const dirtyRect = historyRecordDirtyRect(record);
  if (!syncPaintTarget(state, record.target, dirtyRect)) {
    const rolledBack =
      applyHistoryRecord(record, "undo")
      && syncPaintTarget(state, record.target, dirtyRect);
    if (!rolledBack) {
      invalidatePaintTarget(state, record.target);
      return failRuntime(state, "target-invalid");
    }
    return failRuntime(state, "canvas-unavailable");
  }
  state.history.future.pop();
  state.history.past.push(record);
  state.selectedTarget = record.target;
  publishRuntimeState(state);
  return success(true);
}

export function resetActiveTargetState(state: RuntimeState): StudioVrmTexturePaintRuntimeResult<boolean> {
  if (state.disposed) return failRuntime(state, "disposed");
  if (state.sampling || state.filling || state.pending || state.active || state.surfaceSession) {
    return failRuntime(state, "pointer-active");
  }
  const target = state.selectedTarget;
  if (!target) return success(false);
  if (!target.valid) return failRuntime(state, "target-invalid");
  target.imageData.data.set(target.originalPixels);
  if (!syncPaintTarget(state, target)) {
    invalidatePaintTarget(state, target);
    return failRuntime(state, "target-invalid");
  }
  removeTargetHistory(state, target);
  publishRuntimeState(state);
  return success(true);
}

export function disposeRuntimeState(state: RuntimeState): void {
  if (state.disposed) return;
  state.disposed = true;
  state.geometryPrewarmController.abort();
  state.sampling?.controller.abort();
  state.filling?.controller.abort();
  state.surfaceSession?.controller?.abort();
  for (const controller of state.inFlightReadControllers) controller.abort();
  state.sampling = null;
  state.filling = null;
  state.pending = null;
  state.surfaceSession = null;
  if (state.active) {
    state.active.recorder.cancel();
    state.active = null;
  }

  for (const target of state.targets) {
    for (const binding of target.bindings.values()) {
      try {
        if (state.materialChannels.get(binding.material, target.channel) === target.paintedTexture) {
          state.materialChannels.set(binding.material, target.channel, binding.originalMap);
          markMaterialChanged(binding.material);
        }
      } catch {
        // Do not let one custom material prevent the remaining owned bindings from restoring.
      }
    }
    try {
      target.paintedTexture.dispose();
    } catch {
      // Continue releasing the canvas and the remaining targets.
    }
    disposeCanvas(target.canvas);
    target.bindings.clear();
  }

  state.materialView.dispose();
  state.materialChannels.dispose();
  state.presentation?.dispose();
  state.presentation = null;
  state.restoredPaint = null;
  state.promotedBindings.clear();
  state.promoting.clear();
  state.targetsByOriginal.clear();
  state.targetsByPainted.clear();
  state.targets.length = 0;
  state.history.past = [];
  state.history.future = [];
  state.history.bytes = 0;
  state.aggregateRgbaBytes = 0;
  state.aggregateTargetResidentBytes = 0;
  state.selectedTarget = null;
  state.lastError = null;
  state.lastGuidance = null;
  publishRuntimeState(state);
  state.listeners.clear();
}
