import type { StudioVrmTextureFillWorkerClientResult } from "../studio-vrm-texture-fill-worker-client";
import {
  applyTextureFillHistoryPixels,
  bakeSurfaceBrushOperations,
  isTextureFillTransientAdmissible,
  isValidTextureFillRect,
  prepareTextureFillSelection,
  snapshotFillBeforeRgb,
  textureFillHistoryBytes,
  textureFillResultMatchesSeed,
  type PreparedFillSelection,
} from "../studio-vrm-texture-paint-fill-bake";
import {
  failure,
  success,
  type StudioVrmTexturePaintRuntimeErrorCode,
  type StudioVrmTexturePaintRuntimeResult,
} from "../studio-vrm-texture-paint-history-snapshot";
import { parseStudioVrmTextureColor } from "../studio-vrm-texture-paint-ops";
import {
  isValidSurfacePaintOperation,
  sameResolvedBaseColorHit,
  textureImageDimensions,
  type StudioVrmTexturePaintReadableImage,
  type StudioVrmTexturePaintSurfaceProjection,
} from "../studio-vrm-texture-paint-projection";
import {
  applyStudioVrmTextureUndoEntry,
  createStudioVrmTextureUndoRecorder,
  studioVrmTextureUndoEntryBytes,
} from "../studio-vrm-texture-undo";
import {
  isStudioVrmTextureSize,
  resolveStudioVrmTexelIndex,
  type StudioVrmTextureSize,
} from "../studio-vrm-texture-uv";
import {
  resolveBaseColorHit,
  resolvePaintHit,
  surfaceProjectionFromResolved,
} from "./hit-resolution";
import {
  presentationBytesOf,
  type FillHistoryRecord,
  type PaintTarget,
  type RuntimeState,
  type StudioVrmTexturePaintFillInput,
  type StudioVrmTexturePaintPreparedSurface,
  type StudioVrmTexturePaintRayHit,
  type StudioVrmTexturePaintSurfaceCommitInput,
  type StudioVrmTexturePaintSurfaceCommitReceipt,
  type StudioVrmTexturePaintSurfacePrepareInput,
  type StudioVrmTexturePaintSurfaceSession,
  type SurfacePaintSessionState,
} from "./runtime-contracts";
import {
  admitHistoryPeak,
  bindUnownedSourceMaterials,
  captureHistoryCheckpoint,
  clearFutureHistory,
  createPaintTarget,
  evictHistory,
  failRuntime,
  invalidatePaintTarget,
  publishRuntimeState,
  readSourceTexture,
  restoreHistoryCheckpoint,
  syncPaintTarget,
} from "./target-lifecycle";

function admitTextureFillTransient(
  state: RuntimeState,
  size: StudioVrmTextureSize,
  includeUnpreparedTarget: boolean,
): boolean {
  return isTextureFillTransientAdmissible({
    size,
    includeUnpreparedTarget,
    presentationBytes: presentationBytesOf(state),
    aggregateTargetResidentBytes: state.aggregateTargetResidentBytes,
    historyBytes: state.history.bytes,
    maxAggregateResidentBytes: state.options.maxAggregateResidentBytes,
  });
}

function applyInitialTextureFill(
  state: RuntimeState,
  target: PaintTarget,
  selection: PreparedFillSelection,
  color: Readonly<{ r: number; g: number; b: number }>,
  bytes: number,
): StudioVrmTexturePaintRuntimeResult<FillHistoryRecord> {
  if (
    !target.valid
    || !isValidTextureFillRect(selection.rect, target.size)
    || selection.bitMask.byteLength !== Math.ceil(
      (selection.rect.width * selection.rect.height) / 8,
    )
    || !Number.isSafeInteger(selection.changedCount)
    || selection.changedCount <= 0
  ) {
    return failure("fill-worker-failed");
  }
  let beforeRgb: Uint8Array;
  try {
    beforeRgb = new Uint8Array(selection.changedCount * 3);
  } catch {
    return failure("fill-memory-budget");
  }
  const record: FillHistoryRecord = {
    kind: "fill",
    target,
    bitMask: selection.bitMask,
    beforeRgb,
    fillRgb: Object.freeze({ r: color.r, g: color.g, b: color.b }),
    rect: selection.rect,
    bytes,
  };

  const snapshotStatus = snapshotFillBeforeRgb(
    target.imageData.data,
    target.size,
    selection,
    beforeRgb,
  );
  if (snapshotStatus !== "ok") return failure(snapshotStatus);
  if (!applyTextureFillHistoryPixels(record, "redo")) {
    const rolledBack = applyTextureFillHistoryPixels(record, "undo");
    if (!rolledBack) {
      invalidatePaintTarget(state, target);
      return failure("target-invalid");
    }
    return failure("fill-worker-failed");
  }
  if (syncPaintTarget(state, target, selection.rect)) return success(record);
  const rolledBack =
    applyTextureFillHistoryPixels(record, "undo")
    && syncPaintTarget(state, target, selection.rect);
  if (!rolledBack) {
    invalidatePaintTarget(state, target);
    return failure("target-invalid");
  }
  return failure("canvas-unavailable");
}

export async function fillOnSurfaceInState(
  state: RuntimeState,
  input: StudioVrmTexturePaintFillInput,
): Promise<StudioVrmTexturePaintRuntimeResult<boolean>> {
  if (state.disposed) return failRuntime(state, "disposed");
  if (state.sampling || state.filling || state.pending || state.active || state.surfaceSession) {
    return failRuntime(state, "pointer-active");
  }
  if (input.signal?.aborted) return failRuntime(state, "source-read-aborted");
  const color = parseStudioVrmTextureColor(input.color);
  if (
    !color
    || !Number.isSafeInteger(input.tolerance)
    || input.tolerance < 0
    || input.tolerance > 255
    || (input.scope !== "contiguous" && input.scope !== "whole-material")
  ) {
    return failRuntime(state, "invalid-style");
  }

  state.lastGuidance = null;
  const hitResult = resolveBaseColorHit(state, input.hit, true);
  if (!hitResult.ok) return failRuntime(state, hitResult.error.code);
  const resolved = hitResult.value;
  const initialContentRevision = state.contentRevision;
  const knownSize = resolved.target?.size ?? textureImageDimensions(resolved.sourceTexture);
  if (
    knownSize
    && !admitTextureFillTransient(state, knownSize, resolved.target === null)
  ) {
    return failRuntime(state, "fill-memory-budget");
  }

  const controller = new AbortController();
  const abortFromCaller = () => controller.abort();
  input.signal?.addEventListener("abort", abortFromCaller, { once: true });
  const request = Object.freeze({ controller });
  state.filling = request;
  publishRuntimeState(state);
  try {
    let authored: StudioVrmTexturePaintReadableImage | undefined;
    let readable: StudioVrmTexturePaintReadableImage;
    if (resolved.target) {
      readable = {
        width: resolved.target.size.width,
        height: resolved.target.size.height,
        data: resolved.target.imageData.data,
      };
    } else {
      const readResult = await readSourceTexture(state, resolved.sourceTexture, controller);
      if (state.filling !== request || state.disposed) {
        return failure(state.disposed ? "disposed" : "stale-completion");
      }
      if (!readResult.ok) return failRuntime(state, readResult.error.code);
      authored = readResult.value;
      readable = state.promoting.get(resolved.sourceTexture)?.image ?? authored;
    }
    if (controller.signal.aborted) return failRuntime(state, "source-read-aborted");

    const size = { width: readable.width, height: readable.height };
    if (
      !isStudioVrmTextureSize(size)
      || !admitTextureFillTransient(state, size, resolved.target === null)
    ) {
      return failRuntime(state, "fill-memory-budget");
    }
    const currentBeforeWorker = resolveBaseColorHit(state, input.hit, true);
    if (
      !currentBeforeWorker.ok
      || !sameResolvedBaseColorHit(resolved, currentBeforeWorker.value)
      || state.contentRevision !== initialContentRevision
    ) {
      return failRuntime(state, "source-changed");
    }
    const seed = resolveStudioVrmTexelIndex(resolved.uv, size, {
      wrapU: resolved.wrapU,
      wrapV: resolved.wrapV,
      flipV: false,
    });
    if (!seed) return failRuntime(state, "uv-missing");

    let fillResult: StudioVrmTextureFillWorkerClientResult;
    try {
      let workerPixels: Uint8ClampedArray;
      try {
        workerPixels = readable.data.slice();
      } catch {
        return failRuntime(state, "fill-memory-budget");
      }
      fillResult = await state.options.runTextureFill({
        pixels: workerPixels,
        width: size.width,
        height: size.height,
        seed: { x: seed.x, y: seed.y },
        tolerance: input.tolerance,
        scope: input.scope,
      }, {
        signal: controller.signal,
      });
    } catch (error) {
      if (state.filling !== request || state.disposed) {
        return failure(state.disposed ? "disposed" : "stale-completion");
      }
      if (controller.signal.aborted) return failRuntime(state, "source-read-aborted");
      const name =
        typeof error === "object" && error !== null && "name" in error
          ? String((error as { readonly name?: unknown }).name)
          : "";
      return failRuntime(
        state,
        name === "NotSupportedError"
          ? "fill-worker-unavailable"
          : "fill-worker-failed",
      );
    }
    if (state.filling !== request || state.disposed) {
      return failure(state.disposed ? "disposed" : "stale-completion");
    }
    if (controller.signal.aborted) return failRuntime(state, "source-read-aborted");

    const currentAfterWorker = resolveBaseColorHit(state, input.hit, true);
    if (
      !currentAfterWorker.ok
      || !sameResolvedBaseColorHit(resolved, currentAfterWorker.value)
      || state.contentRevision !== initialContentRevision
    ) {
      return failRuntime(state, "source-changed");
    }
    if (
      fillResult.execution !== "worker"
      || !textureFillResultMatchesSeed(readable.data, size, seed, fillResult.result)
    ) {
      return failRuntime(state, "fill-worker-failed");
    }
    const selection = prepareTextureFillSelection(
      readable.data,
      size,
      fillResult.result,
      color,
    );
    if (!selection) return failRuntime(state, "fill-worker-failed");
    if (selection.changedCount === 0) {
      state.selectedTarget = resolved.target;
      state.lastError = null;
      state.lastGuidance = null;
      publishRuntimeState(state);
      return success(false);
    }
    const historyBytes = textureFillHistoryBytes(selection);
    if (historyBytes === null) {
      return failRuntime(state, "history-budget");
    }

    const historyCheckpoint = captureHistoryCheckpoint(state);
    if (!admitHistoryPeak(state, historyBytes)) {
      restoreHistoryCheckpoint(state, historyCheckpoint);
      return failRuntime(state, "history-budget");
    }

    let target = resolved.target;
    let createdTarget: PaintTarget | null = null;
    if (!target) {
      const targetResult = createPaintTarget(state, resolved.sourceTexture, authored ?? readable);
      if (!targetResult.ok) {
        restoreHistoryCheckpoint(state, historyCheckpoint);
        return failRuntime(state, targetResult.error.code);
      }
      target = targetResult.value;
      createdTarget = target;
    } else {
      const rebound = bindUnownedSourceMaterials(state, target);
      if (!rebound.ok) {
        restoreHistoryCheckpoint(state, historyCheckpoint);
        return failRuntime(state, rebound.error.code);
      }
    }
    if (!target.valid) {
      restoreHistoryCheckpoint(state, historyCheckpoint);
      return failRuntime(state, "target-invalid");
    }

    const history = applyInitialTextureFill(
      state,
      target,
      selection,
      color,
      historyBytes,
    );
    if (!history.ok) {
      if (createdTarget?.valid) invalidatePaintTarget(state, createdTarget);
      restoreHistoryCheckpoint(state, historyCheckpoint);
      return failRuntime(state, history.error.code);
    }
    clearFutureHistory(state);
    state.history.past.push(history.value);
    state.history.bytes += history.value.bytes;
    evictHistory(state);
    state.selectedTarget = target;
    state.lastError = null;
    state.lastGuidance = null;
    publishRuntimeState(state);
    return success(true);
  } finally {
    input.signal?.removeEventListener("abort", abortFromCaller);
    if (state.filling === request) {
      state.filling = null;
      publishRuntimeState(state);
    }
  }
}

export async function prepareBrushOnSurfaceInState(
  state: RuntimeState,
  input: StudioVrmTexturePaintSurfacePrepareInput,
): Promise<StudioVrmTexturePaintRuntimeResult<StudioVrmTexturePaintPreparedSurface>> {
  if (state.disposed) return failRuntime(state, "disposed");
  if (state.sampling || state.filling || state.pending || state.active || state.surfaceSession) {
    return failRuntime(state, "pointer-active");
  }
  if (input.signal?.aborted) return failRuntime(state, "source-read-aborted");
  if (
    input.pressure !== undefined
    && (!Number.isFinite(input.pressure) || input.pressure < 0 || input.pressure > 1)
  ) {
    return failRuntime(state, "invalid-style");
  }

  state.lastGuidance = null;
  const initialHit = resolvePaintHit(state, input.hit, input.pressure);
  if (!initialHit.ok) return failRuntime(state, initialHit.error.code);
  const resolved = initialHit.value;
  state.surfaceSessionSequence = Math.min(
    Number.MAX_SAFE_INTEGER,
    state.surfaceSessionSequence + 1,
  );
  const controller = resolved.target ? null : new AbortController();
  const sessionState: SurfacePaintSessionState = {
    id: `surface-${state.surfaceSessionSequence}`,
    channel: state.selectedChannel,
    originMaterial: resolved.material,
    sourceTexture: resolved.sourceTexture,
    paintWrap: resolved.paintWrap,
    controller,
    target: resolved.target,
    token: null,
  };
  state.surfaceSession = sessionState;
  const abortFromCaller = () => controller?.abort();
  input.signal?.addEventListener("abort", abortFromCaller, { once: true });
  publishRuntimeState(state);

  const failSession = <T>(
    code: StudioVrmTexturePaintRuntimeErrorCode,
  ): StudioVrmTexturePaintRuntimeResult<T> => {
    if (state.surfaceSession === sessionState) state.surfaceSession = null;
    return failRuntime(state, code);
  };

  try {
    if (!sessionState.target) {
      if (!controller) return failSession("source-unreadable");
      const readable = await readSourceTexture(state, sessionState.sourceTexture, controller);
      if (state.surfaceSession !== sessionState || state.disposed) {
        return failure(state.disposed ? "disposed" : "stale-completion");
      }
      if (!readable.ok) return failSession(readable.error.code);
      try {
        if (state.materialChannels.get(sessionState.originMaterial, sessionState.channel) !== sessionState.sourceTexture) {
          return failSession("source-changed");
        }
      } catch {
        return failSession("source-changed");
      }
      const target = createPaintTarget(state, sessionState.sourceTexture, readable.value);
      if (!target.ok) return failSession(target.error.code);
      sessionState.target = target.value;
    } else {
      const rebound = bindUnownedSourceMaterials(state, sessionState.target);
      if (!rebound.ok) return failSession(rebound.error.code);
    }
    if (
      input.signal?.aborted
      || controller?.signal.aborted
      || state.surfaceSession !== sessionState
      || state.disposed
      || !sessionState.target
    ) {
      return failSession(state.disposed ? "disposed" : "source-read-aborted");
    }

    // Re-resolve after target creation so cached geometry density can use
    // the exact runtime-owned atlas dimensions.
    const currentHit = resolvePaintHit(state, input.hit, input.pressure);
    if (
      !currentHit.ok
      || currentHit.value.sourceTexture !== sessionState.sourceTexture
      || currentHit.value.target !== sessionState.target
    ) {
      return failSession(currentHit.ok ? "target-mismatch" : currentHit.error.code);
    }
    const projection = surfaceProjectionFromResolved(currentHit.value, input.hit);
    if (!projection.ok) return failSession(projection.error.code);
    const token = Object.freeze({
      id: sessionState.id,
      targetId: sessionState.target.id,
      width: sessionState.target.size.width,
      height: sessionState.target.size.height,
      wrapU: currentHit.value.wrapU,
      wrapV: currentHit.value.wrapV,
    });
    sessionState.token = token;
    state.selectedTarget = sessionState.target;
    state.lastError = null;
    state.lastGuidance = null;
    publishRuntimeState(state);
    return success(Object.freeze({ session: token, projection: projection.value }));
  } finally {
    input.signal?.removeEventListener("abort", abortFromCaller);
  }
}

export function resolveSurfaceBrushHitInState(
  state: RuntimeState,
  session: StudioVrmTexturePaintSurfaceSession,
  hit: StudioVrmTexturePaintRayHit,
  pressure?: number,
): StudioVrmTexturePaintRuntimeResult<StudioVrmTexturePaintSurfaceProjection> {
  if (state.disposed) return failRuntime(state, "disposed");
  const sessionState = state.surfaceSession;
  if (!sessionState?.token || sessionState.token !== session || !sessionState.target) {
    return failRuntime(state, "surface-session-invalid");
  }
  if (
    pressure !== undefined
    && (!Number.isFinite(pressure) || pressure < 0 || pressure > 1)
  ) {
    return failRuntime(state, "invalid-style");
  }
  const resolved = resolvePaintHit(state, hit, pressure);
  if (!resolved.ok) return failRuntime(state, resolved.error.code);
  if (
    resolved.value.sourceTexture !== sessionState.sourceTexture
    || resolved.value.target !== sessionState.target
  ) {
    return failRuntime(state, "target-mismatch");
  }
  const projection = surfaceProjectionFromResolved(resolved.value, hit);
  return projection.ok ? projection : failRuntime(state, projection.error.code);
}

export function commitSurfaceBrushSessionInState(
  state: RuntimeState,
  session: StudioVrmTexturePaintSurfaceSession,
  input: StudioVrmTexturePaintSurfaceCommitInput,
): StudioVrmTexturePaintRuntimeResult<StudioVrmTexturePaintSurfaceCommitReceipt> {
  if (state.disposed) return failRuntime(state, "disposed");
  const sessionState = state.surfaceSession;
  if (!sessionState?.token || sessionState.token !== session || !sessionState.target) {
    return failRuntime(state, "surface-session-invalid");
  }
  const target = sessionState.target;
  if (
    input.signal?.aborted
    || !Array.isArray(input.operations)
    || input.operations.length === 0
    || input.operations.length > 200_000
    || input.operations.some((operation) => !isValidSurfacePaintOperation(operation))
  ) {
    state.surfaceSession = null;
    return failRuntime(state, input.signal?.aborted ? "source-read-aborted" : "surface-operation-invalid");
  }

  const checkpoint = captureHistoryCheckpoint(state);
  const recorder = createStudioVrmTextureUndoRecorder(
    target.imageData.data,
    target.size,
    state.options.undoTileSize,
    state.options.maxHistoryBytes,
    (requiredPeakBytes) => admitHistoryPeak(state, requiredPeakBytes),
  );
  if (!recorder) {
    state.surfaceSession = null;
    return failRuntime(state, "invalid-dimensions");
  }

  const rollbackBeforeFinish = (
    code: StudioVrmTexturePaintRuntimeErrorCode,
  ): StudioVrmTexturePaintRuntimeResult<StudioVrmTexturePaintSurfaceCommitReceipt> => {
    const restored = recorder.cancel();
    restoreHistoryCheckpoint(state, checkpoint);
    state.surfaceSession = null;
    if (restored > 0 && !syncPaintTarget(state, target)) {
      invalidatePaintTarget(state, target);
      return failRuntime(state, "target-invalid");
    }
    return failRuntime(state, code);
  };

  const baked = bakeSurfaceBrushOperations({
    operations: input.operations,
    pixels: target.imageData.data,
    originalPixels: target.originalPixels,
    size: target.size,
    paintWrap: sessionState.paintWrap,
    recorder,
    signal: input.signal,
  });
  if (!baked.ok) return rollbackBeforeFinish(baked.errorCode);
  const { changedTexels, dirtyRect } = baked;

  const entry = recorder.finish();
  if (recorder.budgetExceeded || !entry) {
    const restored = recorder.cancel();
    restoreHistoryCheckpoint(state, checkpoint);
    state.surfaceSession = null;
    if (restored === 0) {
      invalidatePaintTarget(state, target);
      return failRuntime(state, "target-invalid");
    }
    return failRuntime(state, "history-budget");
  }
  const bytes = studioVrmTextureUndoEntryBytes(entry);
  if (!admitHistoryPeak(state, bytes)) {
    const restored = applyStudioVrmTextureUndoEntry(
      target.imageData.data,
      target.size,
      entry,
      "undo",
    );
    restoreHistoryCheckpoint(state, checkpoint);
    state.surfaceSession = null;
    if (!restored) {
      invalidatePaintTarget(state, target);
      return failRuntime(state, "target-invalid");
    }
    return failRuntime(state, "history-budget");
  }
  if (!syncPaintTarget(state, target, dirtyRect)) {
    const restored = applyStudioVrmTextureUndoEntry(
      target.imageData.data,
      target.size,
      entry,
      "undo",
    );
    restoreHistoryCheckpoint(state, checkpoint);
    state.surfaceSession = null;
    if (!restored || !syncPaintTarget(state, target)) {
      invalidatePaintTarget(state, target);
      return failRuntime(state, "target-invalid");
    }
    return failRuntime(state, "canvas-unavailable");
  }

  clearFutureHistory(state);
  state.history.past.push({ kind: "stroke", target, entry, bytes });
  state.history.bytes += bytes;
  evictHistory(state);
  state.selectedTarget = target;
  state.surfaceSession = null;
  state.lastError = null;
  state.lastGuidance = null;
  publishRuntimeState(state);
  return success(Object.freeze({
    appliedOperations: input.operations.length,
    changedTexels,
    revision: state.contentRevision,
  }));
}

export function cancelSurfaceBrushSessionInState(
  state: RuntimeState,
  session: StudioVrmTexturePaintSurfaceSession,
): StudioVrmTexturePaintRuntimeResult<boolean> {
  if (state.disposed) return failRuntime(state, "disposed");
  const sessionState = state.surfaceSession;
  if (!sessionState) return success(false);
  if (!sessionState.token || sessionState.token !== session) {
    return failRuntime(state, "surface-session-invalid");
  }
  sessionState.controller?.abort();
  state.surfaceSession = null;
  publishRuntimeState(state);
  return success(true);
}
