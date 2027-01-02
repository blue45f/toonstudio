import { recordAndApplyStudioVrmTexturePaintOps } from "../studio-vrm-texture-paint-fill-bake";
import {
  failure,
  success,
  type StudioVrmTexturePaintRuntimeResult,
  type StudioVrmTexturePaintRuntimeSnapshot,
} from "../studio-vrm-texture-paint-history-snapshot";
import {
  canCoalesceStrokeSample,
  copyStrokeStyle,
  isValidStrokeStyle,
} from "../studio-vrm-texture-paint-projection";
import type { StudioVrmTextureStrokeSample } from "../studio-vrm-texture-stroke";
import { createStudioVrmTextureStrokeWalker } from "../studio-vrm-texture-stroke-walker";
import {
  applyStudioVrmTextureUndoEntry,
  createStudioVrmTextureUndoRecorder,
  studioVrmTextureUndoEntryBytes,
} from "../studio-vrm-texture-undo";
import { resolvePaintHit } from "./hit-resolution";
import {
  isPointerId,
  type ActiveStroke,
  type PendingStroke,
  type RuntimeState,
  type StrokeHistoryRecord,
  type StudioVrmTexturePaintStrokeBegin,
  type StudioVrmTexturePaintStrokeMove,
} from "./runtime-contracts";
import {
  admitHistoryPeak,
  bindUnownedSourceMaterials,
  clearFutureHistory,
  createPaintTarget,
  evictHistory,
  failRuntime,
  invalidatePaintTarget,
  publishRuntimeState,
  readSourceTexture,
  syncPaintTarget,
} from "./target-lifecycle";

function appendStrokeSample(
  samples: StudioVrmTextureStrokeSample[],
  sample: StudioVrmTextureStrokeSample,
  maxStrokeSamples: number,
): "appended" | "budget" | "coalesced" {
  if (canCoalesceStrokeSample(samples.at(-1), sample)) return "coalesced";
  if (samples.length >= maxStrokeSamples) return "budget";
  samples.push({ ...sample });
  return "appended";
}

function appendActiveStrokeSample(
  stroke: ActiveStroke,
  sample: StudioVrmTextureStrokeSample,
  maxStrokeSamples: number,
): "appended" | "budget" | "coalesced" {
  if (canCoalesceStrokeSample(stroke.lastSample ?? undefined, sample)) return "coalesced";
  if (stroke.sampleCount >= maxStrokeSamples) return "budget";
  stroke.lastSample = { ...sample };
  stroke.sampleCount += 1;
  return "appended";
}

function applyIncrementalSample(
  state: RuntimeState,
  stroke: ActiveStroke,
  sample: StudioVrmTextureStrokeSample,
): StudioVrmTexturePaintRuntimeResult<boolean> {
  const append = stroke.walker.append(sample);
  if (append.ops.length === 0) return success(false);
  const applied = recordAndApplyStudioVrmTexturePaintOps({
    operations: append.ops,
    pixels: stroke.target.imageData.data,
    size: stroke.target.size,
    paintWrap: stroke.paintWrap,
    paintOptions: stroke.paintOptions,
    recorder: stroke.recorder,
    opRectScratch: state.opRectScratch,
  });
  if (!applied.ok) {
    const rolledBack = rollbackActiveStroke(state, stroke);
    return failRuntime(state, rolledBack ? applied.errorCode : "target-invalid");
  }
  stroke.changedTexels += applied.changedTexels;
  if (applied.changedTexels > 0 && !syncPaintTarget(state, stroke.target, applied.dirtyRect)) {
    const rolledBack = rollbackActiveStroke(state, stroke);
    return failRuntime(state, rolledBack ? "canvas-unavailable" : "target-invalid");
  }
  return success(applied.changedTexels > 0);
}

function rollbackActiveStroke(state: RuntimeState, stroke: ActiveStroke): boolean {
  if (state.active === stroke) state.active = null;
  const restored = stroke.recorder.cancel();
  if (restored > 0 && !syncPaintTarget(state, stroke.target)) {
    invalidatePaintTarget(state, stroke.target);
    return false;
  }
  return true;
}

function finishActiveStroke(
  state: RuntimeState,
  stroke: ActiveStroke,
): StudioVrmTexturePaintRuntimeResult<boolean> {
  if (state.active !== stroke) return success(false);
  const entry = stroke.recorder.finish();
  if (stroke.recorder.budgetExceeded) {
    const rolledBack = rollbackActiveStroke(state, stroke);
    return failRuntime(state, rolledBack ? "history-budget" : "target-invalid");
  }
  state.active = null;
  if (!entry || stroke.changedTexels === 0) {
    publishRuntimeState(state);
    return success(true);
  }
  const bytes = studioVrmTextureUndoEntryBytes(entry);
  if (!admitHistoryPeak(state, bytes)) {
    const restored = applyStudioVrmTextureUndoEntry(
      stroke.target.imageData.data,
      stroke.target.size,
      entry,
      "undo",
    );
    if (!restored || !syncPaintTarget(state, stroke.target)) {
      invalidatePaintTarget(state, stroke.target);
      return failRuntime(state, "target-invalid");
    }
    return failRuntime(state, "history-budget");
  }

  clearFutureHistory(state);
  const record: StrokeHistoryRecord = {
    kind: "stroke",
    target: stroke.target,
    entry,
    bytes,
  };
  state.history.past.push(record);
  state.history.bytes += bytes;
  evictHistory(state);
  publishRuntimeState(state);
  return success(true);
}

export async function beginStrokeOnSurfaceInState(
  state: RuntimeState,
  input: StudioVrmTexturePaintStrokeBegin,
): Promise<StudioVrmTexturePaintRuntimeResult<StudioVrmTexturePaintRuntimeSnapshot>> {
  if (state.disposed) return failRuntime(state, "disposed");
  if (!isPointerId(input.pointerId)) return failRuntime(state, "invalid-pointer");
  if (!isValidStrokeStyle(input.style)) return failRuntime(state, "invalid-style");
  if (state.sampling || state.filling || state.pending || state.active || state.surfaceSession) {
    return failRuntime(state, "pointer-active");
  }

  state.lastGuidance = null;
  const hitResult = resolvePaintHit(state, input.hit, input.pressure);
  if (!hitResult.ok) return failRuntime(state, hitResult.error.code);
  const resolved = hitResult.value;
  const request: PendingStroke = {
    pointerId: input.pointerId,
    channel: state.selectedChannel,
    originMaterial: resolved.material,
    sourceTexture: resolved.sourceTexture,
    style: copyStrokeStyle(input.style),
    planOptions: Object.freeze({ ...input.planOptions }),
    samples: [{ ...resolved.sample }],
    wrapU: resolved.wrapU,
    wrapV: resolved.wrapV,
    paintWrap: resolved.paintWrap,
    readController: resolved.target ? null : new AbortController(),
    target: resolved.target,
    terminal: null,
  };
  state.pending = request;
  publishRuntimeState(state);

  if (!request.target) {
    const readController = request.readController;
    if (!readController) {
      state.pending = null;
      return failRuntime(state, "source-unreadable");
    }
    const readableResult = await readSourceTexture(
      state,
      request.sourceTexture,
      readController,
    );
    if (state.pending !== request || state.disposed) return failure("stale-completion");
    if (!readableResult.ok) {
      state.pending = null;
      return failRuntime(state, readableResult.error.code);
    }
    try {
      if (state.materialChannels.get(request.originMaterial, request.channel) !== request.sourceTexture) {
        state.pending = null;
        return failRuntime(state, "source-changed");
      }
    } catch {
      state.pending = null;
      return failRuntime(state, "source-changed");
    }
    const targetResult = createPaintTarget(state, request.sourceTexture, readableResult.value);
    if (!targetResult.ok) {
      state.pending = null;
      return failRuntime(state, targetResult.error.code);
    }
    request.target = targetResult.value;
  } else {
    const rebound = bindUnownedSourceMaterials(state, request.target);
    if (!rebound.ok) {
      state.pending = null;
      return failRuntime(state, rebound.error.code);
    }
  }

  if (state.pending !== request || state.disposed || !request.target) {
    return failure("stale-completion");
  }
  const recorder = createStudioVrmTextureUndoRecorder(
    request.target.imageData.data,
    request.target.size,
    state.options.undoTileSize,
    state.options.maxHistoryBytes,
    (requiredPeakBytes) => admitHistoryPeak(state, requiredPeakBytes),
  );
  if (!recorder) {
    state.pending = null;
    return failRuntime(state, "invalid-dimensions");
  }

  const stroke: ActiveStroke = {
    pointerId: request.pointerId,
    target: request.target,
    paintWrap: request.paintWrap,
    paintOptions: {
      ...request.paintWrap,
      originalPixels: request.target.originalPixels,
    },
    recorder,
    walker: createStudioVrmTextureStrokeWalker(
      request.style,
      request.target.size,
      {
        ...request.planOptions,
        wrapU: request.wrapU,
        wrapV: request.wrapV,
        flipV: false,
      },
    ),
    lastSample: null,
    sampleCount: 0,
    changedTexels: 0,
  };
  const terminal = request.terminal;
  state.pending = null;
  state.active = stroke;
  state.selectedTarget = stroke.target;
  for (const sample of request.samples) {
    stroke.lastSample = { ...sample };
    stroke.sampleCount += 1;
    const applyResult = applyIncrementalSample(state, stroke, sample);
    if (!applyResult.ok) return applyResult;
  }
  if (terminal === "commit") {
    const commitResult = finishActiveStroke(state, stroke);
    if (!commitResult.ok) return failure(commitResult.error.code);
  } else {
    publishRuntimeState(state);
  }
  return success(state.snapshot);
}

export function moveStrokeInState(
  state: RuntimeState,
  input: StudioVrmTexturePaintStrokeMove,
): StudioVrmTexturePaintRuntimeResult<boolean> {
  if (state.disposed) return failRuntime(state, "disposed");
  if (!isPointerId(input.pointerId)) return failRuntime(state, "invalid-pointer");
  if (state.surfaceSession) return failRuntime(state, "pointer-active");

  if (state.pending) {
    if (state.pending.pointerId !== input.pointerId) return failRuntime(state, "pointer-mismatch");
    if (state.pending.terminal) return success(false);
    const hitResult = resolvePaintHit(state, input.hit, input.pressure);
    if (!hitResult.ok) return failRuntime(state, hitResult.error.code);
    if (hitResult.value.sourceTexture !== state.pending.sourceTexture) {
      return failRuntime(state, "target-mismatch");
    }
    const appended = appendStrokeSample(state.pending.samples, hitResult.value.sample, state.options.maxStrokeSamples);
    if (appended === "coalesced") return success(false);
    if (appended === "budget") return failRuntime(state, "stroke-sample-budget");
    return success(true);
  }

  if (!state.active) return success(false);
  if (state.active.pointerId !== input.pointerId) return failRuntime(state, "pointer-mismatch");
  const hitResult = resolvePaintHit(state, input.hit, input.pressure);
  if (!hitResult.ok) return failRuntime(state, hitResult.error.code);
  if (hitResult.value.sourceTexture !== state.active.target.originalTexture) {
    return failRuntime(state, "target-mismatch");
  }
  const appended = appendActiveStrokeSample(state.active, hitResult.value.sample, state.options.maxStrokeSamples);
  if (appended === "coalesced") return success(false);
  if (appended === "budget") return failRuntime(state, "stroke-sample-budget");
  const result = applyIncrementalSample(state, state.active, hitResult.value.sample);
  return result.ok ? success(true) : failure(result.error.code);
}

export function commitStrokeInState(
  state: RuntimeState,
  pointerId: number,
): StudioVrmTexturePaintRuntimeResult<boolean> {
  if (state.disposed) return failRuntime(state, "disposed");
  if (!isPointerId(pointerId)) return failRuntime(state, "invalid-pointer");
  if (state.surfaceSession) return failRuntime(state, "pointer-active");
  if (state.pending) {
    if (state.pending.pointerId !== pointerId) return failRuntime(state, "pointer-mismatch");
    if (state.pending.terminal) return success(false);
    state.pending.terminal = "commit";
    return success(true);
  }
  if (!state.active) return success(false);
  if (state.active.pointerId !== pointerId) return failRuntime(state, "pointer-mismatch");
  return finishActiveStroke(state, state.active);
}

export function cancelStrokeInState(
  state: RuntimeState,
  pointerId: number,
): StudioVrmTexturePaintRuntimeResult<boolean> {
  if (state.disposed) return failRuntime(state, "disposed");
  if (!isPointerId(pointerId)) return failRuntime(state, "invalid-pointer");
  if (state.surfaceSession) return failRuntime(state, "pointer-active");
  if (state.pending) {
    if (state.pending.pointerId !== pointerId) return failRuntime(state, "pointer-mismatch");
    state.pending.readController?.abort();
    state.pending = null;
    publishRuntimeState(state);
    return success(true);
  }
  if (!state.active) return success(false);
  if (state.active.pointerId !== pointerId) return failRuntime(state, "pointer-mismatch");
  const stroke = state.active;
  state.active = null;
  const restored = stroke.recorder.cancel();
  if (restored > 0 && !syncPaintTarget(state, stroke.target)) {
    invalidatePaintTarget(state, stroke.target);
    return failRuntime(state, "target-invalid");
  }
  publishRuntimeState(state);
  return success(true);
}
