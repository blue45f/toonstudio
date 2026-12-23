/**
 * 유휴 TTL 기반 상주 LT Dedicated Worker 풀.
 *
 * - `keepAlive` 워커와 워밍업된 WASM64 선형 메모리 아레나를 멀티샷 배치에서 재사용한다.
 * - `crossOriginIsolated && typeof SharedArrayBuffer === "function"`일 때 워커별 공유 슬랩을 재사용해
 *   대용량 RGBA/깊이/법선/출력 버퍼의 `postMessage` 구조적 복제 0바이트 제로카피를 수행한다.
 * - `AbortSignal` 취소·타임아웃·프로토콜 위반·런타임 오류 시 오염 워커와 슬랩을 즉시 폐기한다(fail-closed).
 */

import { isStudioBg3dDepthProjection } from "./studio-bg3d-depth-projection";
import {
  isStudioBg3dDistanceLineFields,
  isStudioBg3dDistanceToneFields,
  readStudioBg3dDistanceLineFields,
  readStudioBg3dDistanceToneFields,
} from "../contracts/studio-bg3d-distance-style";
import { parseStudioBg3dSixPassLtSettings } from "../contracts/studio-bg3d-six-pass-settings";
import {
  STUDIO_BG3D_LT_RENDER_MAX_PIXELS,
  type StudioBg3dLtRasterInput,
  type StudioBg3dLtRasterLayer,
  type StudioBg3dLtRenderResult,
  type StudioBg3dLtRenderSettings,
} from "./studio-bg3d-lt-render";
import {
  StudioBg3dLtRenderWorkerError,
  createStudioBg3dLtRenderModuleWorker,
  parseStudioBg3dLtWorkerResponse,
  prepareStudioBg3dLtWorkerRequest,
  readStudioBg3dLtWorkerRequestId,
  renderStudioBg3dLtLayersInWorker,
  resolveStudioBg3dLtWorkerTimeoutMs,
  type StudioBg3dLtRenderWorkerErrorCode,
  type StudioBg3dLtRenderWorkerFactory,
  type StudioBg3dLtRenderWorkerLike,
  type StudioBg3dLtRenderWorkerOptions,
} from "./studio-bg3d-lt-render-worker-client";
import {
  STUDIO_BG3D_LT_RENDER_WORKER_MAX_LAYERS,
  STUDIO_BG3D_LT_RENDER_WORKER_PROTOCOL_VERSION,
  isStudioBg3dLtRenderWorkerResponse,
  isStudioBg3dLtRenderWorkerSharedRequestEnvelope,
  isStudioBg3dLtRenderWorkerSharedResponse,
  isStudioBg3dLtSharedTransportSupported,
  studioBg3dLtRenderWorkerRequestTransfers,
  type StudioBg3dLtRenderWorkerRequest,
  type StudioBg3dLtRenderWorkerSharedRequest,
  type StudioBg3dLtRenderWorkerSharedResponse,
  type StudioBg3dLtSharedBufferSlice,
  type StudioBg3dLtWorkerTransportMode,
} from "./studio-bg3d-lt-render-worker-protocol";

export const STUDIO_BG3D_LT_WORKER_POOL_MAX_LIMIT = 4;
export const STUDIO_BG3D_LT_WORKER_POOL_DEFAULT_IDLE_TTL_MS = 45_000;

interface WorkerMessageEventLike { readonly data: unknown }
interface WorkerErrorEventLike { preventDefault?(): void }

export interface StudioBg3dLtWorkerPoolOptions {
  readonly maxWorkers?: number;
  readonly idleTtlMs?: number;
  readonly defaultTimeoutMs?: number;
  readonly transport?: StudioBg3dLtWorkerTransportMode;
  readonly workerFactory?: StudioBg3dLtRenderWorkerFactory;
}

export interface StudioBg3dLtWorkerPoolRenderOptions extends Omit<StudioBg3dLtRenderWorkerOptions, "workerFactory"> {
  readonly transport?: StudioBg3dLtWorkerTransportMode;
}

export interface StudioBg3dLtWorkerPoolStats {
  readonly maxWorkers: number;
  readonly activeWorkers: number;
  readonly idleWorkers: number;
  readonly queuedTasks: number;
  readonly sharedSlabs: number;
  readonly sharedSlabBytes: number;
  readonly disposed: boolean;
}

export interface StudioBg3dLtWorkerPool {
  render(
    input: StudioBg3dLtRasterInput,
    settings: StudioBg3dLtRenderSettings,
    options?: StudioBg3dLtWorkerPoolRenderOptions,
  ): Promise<StudioBg3dLtRenderResult>;
  getStats(): StudioBg3dLtWorkerPoolStats;
  dispose(): void;
}

interface IdleSlot {
  readonly worker: StudioBg3dLtRenderWorkerLike;
  slab: SharedArrayBuffer | null;
  readonly onIdleError: (event: WorkerErrorEventLike) => void;
  readonly onIdleMessage: (event: WorkerMessageEventLike) => void;
  timer: ReturnType<typeof setTimeout> | null;
}

interface PreparedSharedSlab {
  readonly request: StudioBg3dLtRenderWorkerSharedRequest;
  readonly slab: SharedArrayBuffer;
}

type DeferredSharedSlabBuilder = (existingSlab: SharedArrayBuffer | null) => PreparedSharedSlab | null;

interface QueuedTask {
  readonly transferRequest: StudioBg3dLtRenderWorkerRequest | null;
  readonly sharedRequest: StudioBg3dLtRenderWorkerSharedRequest | null;
  deferredShared: DeferredSharedSlabBuilder | null;
  readonly signal: AbortSignal | undefined;
  readonly timeoutMs: number;
  readonly resolve: (result: StudioBg3dLtRenderResult) => void;
  readonly reject: (error: StudioBg3dLtRenderWorkerError) => void;
  onQueueAbort: (() => void) | null;
}

const safely = (callback: () => void): void => { try { callback(); } catch { /* 모의/호스트 워커 정리 예외 무시 */ } };

let nextSharedRequestId = 1;
const allocateSharedRequestId = (): number => {
  const id = nextSharedRequestId;
  nextSharedRequestId = id >= Number.MAX_SAFE_INTEGER ? 1 : id + 1;
  return id;
};

function exactEnumerableKeys(
  value: unknown,
  required: readonly string[],
  optional: readonly string[] = [],
): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const keys = Object.keys(value);
  return required.every((key) => Object.prototype.hasOwnProperty.call(value, key))
    && keys.length >= required.length
    && keys.length <= required.length + optional.length
    && keys.every((key) => required.includes(key) || optional.includes(key));
}

function isOwnedByteArray(value: unknown, expectedLength: number): value is Uint8Array | Uint8ClampedArray {
  return (value instanceof Uint8Array || value instanceof Uint8ClampedArray)
    && value.buffer instanceof ArrayBuffer
    && value.length === expectedLength;
}

function isOwnedFloat32Array(value: unknown, expectedLength: number): value is Float32Array {
  return value instanceof Float32Array
    && value.buffer instanceof ArrayBuffer
    && value.length === expectedLength;
}

interface SharedSlabBufferSource {
  readonly width: number;
  readonly height: number;
  readonly rgba: Uint8Array | Uint8ClampedArray;
  readonly depth?: Float32Array;
  readonly normalRgba?: Uint8Array | Uint8ClampedArray;
  readonly flatColorRgba?: Uint8Array | Uint8ClampedArray;
  readonly shadowRgba?: Uint8Array | Uint8ClampedArray;
  readonly linearDepth?: Float32Array;
  readonly linearDepthNearMeters?: number;
  readonly linearDepthFarMeters?: number;
  readonly depthProjection?: StudioBg3dLtRasterInput["depthProjection"];
}

function buildSharedSlabRequestFromBuffers(
  source: SharedSlabBufferSource,
  settings: StudioBg3dLtRenderSettings,
  existingSlab: SharedArrayBuffer | null,
): PreparedSharedSlab | null {
  try {
    const { width, height } = source;
    const pixels = width * height;
    const planeBytes = pixels * 4;
    const sixPassLt = settings.sixPassLt;
    const outputSlotCount = sixPassLt ? 6 : STUDIO_BG3D_LT_RENDER_WORKER_MAX_LAYERS;
    let cursor = 0;
    const allocSlice = (): StudioBg3dLtSharedBufferSlice => {
      const slice = Object.freeze({ byteOffset: cursor, byteLength: planeBytes });
      cursor += planeBytes;
      return slice;
    };
    const rgbaSlice = allocSlice();
    const depthSlice = source.depth !== undefined ? allocSlice() : undefined;
    const normalSlice = source.normalRgba !== undefined ? allocSlice() : undefined;
    const flatColorSlice = sixPassLt ? allocSlice() : undefined;
    const shadowSlice = sixPassLt ? allocSlice() : undefined;
    const linearDepthSlice = sixPassLt ? allocSlice() : undefined;
    const outputSlots: StudioBg3dLtSharedBufferSlice[] = [];
    for (let i = 0; i < outputSlotCount; i += 1) outputSlots.push(allocSlice());

    const slab = existingSlab && existingSlab.byteLength >= cursor
      ? existingSlab
      : new SharedArrayBuffer(cursor);

    new Uint8Array(slab, rgbaSlice.byteOffset, planeBytes).set(source.rgba);
    if (depthSlice && source.depth) {
      new Float32Array(slab, depthSlice.byteOffset, pixels).set(source.depth);
    }
    if (normalSlice && source.normalRgba) {
      new Uint8Array(slab, normalSlice.byteOffset, planeBytes).set(source.normalRgba);
    }
    if (flatColorSlice && shadowSlice && linearDepthSlice && source.flatColorRgba && source.shadowRgba && source.linearDepth) {
      new Uint8Array(slab, flatColorSlice.byteOffset, planeBytes).set(source.flatColorRgba);
      new Uint8Array(slab, shadowSlice.byteOffset, planeBytes).set(source.shadowRgba);
      new Float32Array(slab, linearDepthSlice.byteOffset, pixels).set(source.linearDepth);
    }

    const request: StudioBg3dLtRenderWorkerSharedRequest = Object.freeze({
      version: STUDIO_BG3D_LT_RENDER_WORKER_PROTOCOL_VERSION,
      kind: "render-shared",
      requestId: allocateSharedRequestId(),
      shared: Object.freeze({
        buffer: slab,
        width,
        height,
        rgba: rgbaSlice,
        ...(depthSlice ? { depth: depthSlice } : {}),
        ...(normalSlice ? { normal: normalSlice } : {}),
        ...(flatColorSlice ? { flatColor: flatColorSlice } : {}),
        ...(shadowSlice ? { shadow: shadowSlice } : {}),
        ...(linearDepthSlice ? { linearDepth: linearDepthSlice } : {}),
        ...(sixPassLt
          ? {
              linearDepthNearMeters: source.linearDepthNearMeters,
              linearDepthFarMeters: source.linearDepthFarMeters,
            }
          : {}),
        ...(source.depthProjection ? { depthProjection: Object.freeze({ ...source.depthProjection }) } : {}),
        outputSlots: Object.freeze(outputSlots),
      }),
      settings,
      keepAlive: true,
    });
    return isStudioBg3dLtRenderWorkerSharedRequestEnvelope(request) ? { request, slab } : null;
  } catch {
    return null;
  }
}

function prepareDeferredSharedBuilder(
  inputValue: StudioBg3dLtRasterInput,
  settingsValue: StudioBg3dLtRenderSettings,
): DeferredSharedSlabBuilder | null {
  const snapshot = prepareStudioBg3dLtWorkerRequest(inputValue, settingsValue, true);
  if (!snapshot) return null;
  const { input, settings } = snapshot;
  const source: SharedSlabBufferSource = {
    width: input.width,
    height: input.height,
    rgba: new Uint8Array(input.rgbaBuffer),
    ...(input.depthBuffer ? { depth: new Float32Array(input.depthBuffer) } : {}),
    ...(input.normalBuffer ? { normalRgba: new Uint8Array(input.normalBuffer) } : {}),
    ...(input.flatColorBuffer ? { flatColorRgba: new Uint8Array(input.flatColorBuffer) } : {}),
    ...(input.shadowBuffer ? { shadowRgba: new Uint8Array(input.shadowBuffer) } : {}),
    ...(input.linearDepthBuffer ? { linearDepth: new Float32Array(input.linearDepthBuffer) } : {}),
    ...(input.linearDepthNearMeters !== undefined ? { linearDepthNearMeters: input.linearDepthNearMeters } : {}),
    ...(input.linearDepthFarMeters !== undefined ? { linearDepthFarMeters: input.linearDepthFarMeters } : {}),
    ...(input.depthProjection ? { depthProjection: input.depthProjection } : {}),
  };
  return (existingSlab) => buildSharedSlabRequestFromBuffers(source, settings, existingSlab);
}

function prepareSharedSlabRequest(
  inputValue: StudioBg3dLtRasterInput,
  settingsValue: StudioBg3dLtRenderSettings,
  existingSlab: SharedArrayBuffer | null,
): PreparedSharedSlab | null {
  try {
    if (!exactEnumerableKeys(inputValue, ["width", "height", "rgba"], ["depthProjection", "depth", "normalRgba", "flatColorRgba", "shadowRgba", "linearDepth", "linearDepthNearMeters", "linearDepthFarMeters"])) return null;
    if (!exactEnumerableKeys(settingsValue, ["line", "tone"], ["sixPassLt"])) return null;
    const sixPassLt = settingsValue.sixPassLt === undefined ? undefined : parseStudioBg3dSixPassLtSettings(settingsValue.sixPassLt);
    if (sixPassLt === null) return null;
    const lineValue = settingsValue.line;
    const toneValue = settingsValue.tone;
    if (!exactEnumerableKeys(lineValue, [
      "enabled", "layerType", "color", "widthPx", "strength", "accuracy",
      "scaleAwareAccuracy", "exteriorOutlineStrength", "depthEnabled", "depthStrength",
      "depthOutlineOnly", "smoothing", "textureLineEnabled", "textureLineStrength",
      "creaseAngleDegrees", "hiddenLineRemoval",
    ], ["interiorSuppressionEnabled", "interiorSuppressionStrength", "distanceWidth", "widthReferenceHeight"])) return null;
    if (!exactEnumerableKeys(toneValue, [
      "mode", "type", "pattern", "levels", "opacity", "frequency", "angleDegrees",
    ], ["distanceDensity", "waveAmount", "inkStrength"])) return null;
    if (!isStudioBg3dDistanceLineFields(lineValue) || !isStudioBg3dDistanceToneFields(toneValue)) return null;
    if (inputValue.depthProjection !== undefined && (!inputValue.depth || !isStudioBg3dDepthProjection(inputValue.depthProjection))) return null;

    const width = inputValue.width;
    const height = inputValue.height;
    if (!Number.isSafeInteger(width) || width < 1 || !Number.isSafeInteger(height) || height < 1) return null;
    const pixels = width * height;
    if (!Number.isSafeInteger(pixels) || pixels > STUDIO_BG3D_LT_RENDER_MAX_PIXELS) return null;
    const planeBytes = pixels * 4;
    if (!isOwnedByteArray(inputValue.rgba, planeBytes)) return null;
    if (inputValue.depth !== undefined && !isOwnedFloat32Array(inputValue.depth, pixels)) return null;
    if (inputValue.normalRgba !== undefined && (!inputValue.depth || !isOwnedByteArray(inputValue.normalRgba, planeBytes))) return null;
    if (sixPassLt) {
      if (
        !isOwnedByteArray(inputValue.flatColorRgba, planeBytes)
        || !isOwnedByteArray(inputValue.shadowRgba, planeBytes)
        || !isOwnedFloat32Array(inputValue.linearDepth, pixels)
      ) return null;
    } else if (
      [inputValue.flatColorRgba, inputValue.shadowRgba, inputValue.linearDepth, inputValue.linearDepthNearMeters, inputValue.linearDepthFarMeters]
        .some((v) => v !== undefined)
    ) {
      return null;
    }

    const settings: StudioBg3dLtRenderSettings = Object.freeze({
      ...(sixPassLt ? { sixPassLt } : {}),
      line: Object.freeze({
        enabled: lineValue.enabled,
        layerType: lineValue.layerType,
        color: lineValue.color,
        widthPx: lineValue.widthPx,
        strength: lineValue.strength,
        accuracy: lineValue.accuracy,
        scaleAwareAccuracy: lineValue.scaleAwareAccuracy,
        exteriorOutlineStrength: lineValue.exteriorOutlineStrength,
        depthEnabled: lineValue.depthEnabled,
        depthStrength: lineValue.depthStrength,
        depthOutlineOnly: lineValue.depthOutlineOnly,
        smoothing: lineValue.smoothing,
        textureLineEnabled: lineValue.textureLineEnabled,
        textureLineStrength: lineValue.textureLineStrength,
        creaseAngleDegrees: lineValue.creaseAngleDegrees,
        hiddenLineRemoval: lineValue.hiddenLineRemoval,
        ...readStudioBg3dDistanceLineFields(lineValue),
        ...(lineValue.interiorSuppressionEnabled !== undefined
          ? { interiorSuppressionEnabled: lineValue.interiorSuppressionEnabled }
          : {}),
        ...(lineValue.interiorSuppressionStrength !== undefined
          ? { interiorSuppressionStrength: lineValue.interiorSuppressionStrength }
          : {}),
      }),
      tone: Object.freeze({
        mode: toneValue.mode,
        type: toneValue.type,
        pattern: toneValue.pattern,
        levels: toneValue.levels,
        opacity: toneValue.opacity,
        frequency: toneValue.frequency,
        angleDegrees: toneValue.angleDegrees,
        ...readStudioBg3dDistanceToneFields(toneValue),
      }),
    });
    return buildSharedSlabRequestFromBuffers(inputValue, settings, existingSlab);
  } catch {
    return null;
  }
}

function parseSharedWorkerResponse(
  response: Extract<StudioBg3dLtRenderWorkerSharedResponse, { readonly kind: "result-shared" }>,
  request: StudioBg3dLtRenderWorkerSharedRequest,
): StudioBg3dLtRenderResult | null {
  if (response.width !== request.shared.width || response.height !== request.shared.height) return null;
  const sixPass = request.settings.sixPassLt !== undefined;
  if (sixPass !== (response.sixPassLtVersion === 1)) return null;
  const allowedRoles = new Set<StudioBg3dLtRasterLayer["role"]>();
  if (sixPass) {
    for (const role of ["color", "tone", "shadow", "depth", "texture-line", "main-line"] as const) allowedRoles.add(role);
  }
  const lineEnabled = request.settings.line.enabled && request.settings.line.strength > 0;
  const toneEnabled = request.settings.tone.mode !== "none" && request.settings.tone.opacity > 0;
  if (toneEnabled) allowedRoles.add(request.settings.tone.type === "color" ? "color" : "tone");
  if (lineEnabled) {
    if (request.settings.line.textureLineEnabled && request.settings.line.textureLineStrength > 0) {
      allowedRoles.add("texture-line");
    }
    allowedRoles.add("main-line");
  }
  const slab = request.shared.buffer;
  const layers: StudioBg3dLtRasterLayer[] = [];
  for (const layer of response.layers) {
    if (!allowedRoles.has(layer.role)) return null;
    if (layer.width !== request.shared.width || layer.height !== request.shared.height) return null;
    const expectedSlot = request.shared.outputSlots[layer.slotIndex];
    if (!expectedSlot || layer.byteOffset !== expectedSlot.byteOffset || layer.byteLength !== expectedSlot.byteLength) {
      return null;
    }
    const data = new Uint8ClampedArray(layer.byteLength);
    data.set(new Uint8Array(slab, layer.byteOffset, layer.byteLength));
    layers.push(Object.freeze({
      role: layer.role,
      width: layer.width,
      height: layer.height,
      data,
      ...(layer.blendMode !== undefined ? { blendMode: layer.blendMode } : {}),
      ...(layer.opacity !== undefined ? { opacity: layer.opacity } : {}),
      ...(layer.visible !== undefined ? { visible: layer.visible } : {}),
    }));
  }
  return Object.freeze({
    width: response.width,
    height: response.height,
    ...(sixPass ? { sixPassLtVersion: 1 as const } : {}),
    layers: Object.freeze(layers),
  });
}

export function resolveDefaultStudioBg3dLtPoolMaxWorkers(): number {
  const cores = typeof navigator === "object" && navigator !== null ? navigator.hardwareConcurrency : 2;
  return typeof cores === "number" && Number.isFinite(cores) && cores >= 1
    ? Math.max(2, Math.min(STUDIO_BG3D_LT_WORKER_POOL_MAX_LIMIT, Math.floor(cores)))
    : 2;
}

const clampPoolInt = (value: number | undefined, fallback: number, min: number, max: number): number =>
  typeof value === "number" && Number.isFinite(value) ? Math.max(min, Math.min(max, Math.floor(value))) : fallback;

/** 유휴 TTL 정리와 오염 워커 즉시 폐기를 보장하는 LT 워커 풀을 생성한다. */
export function createStudioBg3dLtWorkerPool(options: StudioBg3dLtWorkerPoolOptions = {}): StudioBg3dLtWorkerPool {
  const maxWorkers = clampPoolInt(options.maxWorkers, resolveDefaultStudioBg3dLtPoolMaxWorkers(), 1, STUDIO_BG3D_LT_WORKER_POOL_MAX_LIMIT);
  const idleTtlMs = clampPoolInt(options.idleTtlMs, STUDIO_BG3D_LT_WORKER_POOL_DEFAULT_IDLE_TTL_MS, 10, 600_000);
  const defaultTimeoutMs = options.defaultTimeoutMs;
  const defaultTransport: StudioBg3dLtWorkerTransportMode = options.transport ?? "auto";
  const workerFactory = options.workerFactory ?? createStudioBg3dLtRenderModuleWorker;

  const idleSlots: IdleSlot[] = [];
  const activeAborters = new Set<() => void>();
  const activeSlabBytes = new Map<symbol, number>();
  const queue: QueuedTask[] = [];
  let disposed = false;

  const detachIdle = (slot: IdleSlot): void => {
    if (slot.timer !== null) { clearTimeout(slot.timer); slot.timer = null; }
    safely(() => slot.worker.removeEventListener("message", slot.onIdleMessage));
    safely(() => slot.worker.removeEventListener("error", slot.onIdleError));
    safely(() => slot.worker.removeEventListener("messageerror", slot.onIdleError));
  };

  const evictIdle = (slot: IdleSlot): void => {
    const idx = idleSlots.indexOf(slot);
    if (idx !== -1) idleSlots.splice(idx, 1);
    slot.slab = null;
    detachIdle(slot);
    safely(() => slot.worker.terminate());
  };

  const parkIdle = (worker: StudioBg3dLtRenderWorkerLike, slab: SharedArrayBuffer | null): void => {
    if (disposed || idleSlots.length + activeAborters.size >= maxWorkers) {
      safely(() => worker.terminate());
      return;
    }
    const slot: IdleSlot = {
      worker,
      slab,
      onIdleMessage: () => evictIdle(slot),
      onIdleError: (event) => { event.preventDefault?.(); evictIdle(slot); },
      timer: null,
    };
    try {
      worker.addEventListener("message", slot.onIdleMessage);
      worker.addEventListener("error", slot.onIdleError);
      worker.addEventListener("messageerror", slot.onIdleError);
    } catch {
      slot.slab = null;
      detachIdle(slot);
      safely(() => worker.terminate());
      return;
    }
    slot.timer = setTimeout(() => evictIdle(slot), idleTtlMs);
    idleSlots.push(slot);
  };

  const takeIdle = (): { readonly worker: StudioBg3dLtRenderWorkerLike; readonly slab: SharedArrayBuffer | null } | null => {
    const slot = idleSlots.pop();
    if (!slot) return null;
    const slab = slot.slab;
    slot.slab = null;
    detachIdle(slot);
    return { worker: slot.worker, slab };
  };

  const dequeueValidTask = (): QueuedTask | null => {
    while (queue.length > 0) {
      const next = queue.shift();
      if (!next) return null;
      if (next.onQueueAbort) {
        next.signal?.removeEventListener("abort", next.onQueueAbort);
        next.onQueueAbort = null;
      }
      if (next.signal?.aborted) {
        next.reject(new StudioBg3dLtRenderWorkerError("aborted"));
        continue;
      }
      return next;
    }
    return null;
  };

  const createFreshWorker = (): StudioBg3dLtRenderWorkerLike | null => {
    try { return workerFactory(); } catch { return null; }
  };

  const drainQueue = (): void => {
    while (!disposed && queue.length > 0) {
      const reused = takeIdle();
      if (reused) {
        const next = dequeueValidTask();
        if (!next) { parkIdle(reused.worker, reused.slab); return; }
        runOnWorker(reused.worker, next, reused.slab);
        continue;
      }
      if (activeAborters.size >= maxWorkers) return;
      const next = dequeueValidTask();
      if (!next) return;
      const worker = createFreshWorker();
      if (!worker) { next.reject(new StudioBg3dLtRenderWorkerError("worker-unavailable")); continue; }
      runOnWorker(worker, next, null);
    }
  };

  function runOnWorker(
    worker: StudioBg3dLtRenderWorkerLike,
    task: QueuedTask,
    ownedSlab: SharedArrayBuffer | null,
  ): void {
    let activeSharedRequest = task.sharedRequest;
    let retainedSlab = activeSharedRequest ? activeSharedRequest.shared.buffer : ownedSlab;
    if (!activeSharedRequest && task.deferredShared) {
      const builder = task.deferredShared;
      task.deferredShared = null;
      let materialized: PreparedSharedSlab | null;
      try {
        materialized = builder(ownedSlab);
      } catch {
        materialized = null;
      }
      if (!materialized) {
        const next = disposed ? null : dequeueValidTask();
        if (next) runOnWorker(worker, next, ownedSlab);
        else parkIdle(worker, ownedSlab);
        task.reject(new StudioBg3dLtRenderWorkerError("invalid-request"));
        return;
      }
      activeSharedRequest = materialized.request;
      retainedSlab = materialized.slab;
    }
    if (!activeSharedRequest && !task.transferRequest) {
      const next = disposed ? null : dequeueValidTask();
      if (next) runOnWorker(worker, next, retainedSlab);
      else parkIdle(worker, retainedSlab);
      task.reject(new StudioBg3dLtRenderWorkerError("invalid-request"));
      return;
    }

    let settled = false;
    let timeoutTimer: ReturnType<typeof setTimeout> | null = null;
    const slabToken = Symbol("lt-slab");
    if (retainedSlab) activeSlabBytes.set(slabToken, retainedSlab.byteLength);
    const abortForDispose = (): void => fail("aborted");
    activeAborters.add(abortForDispose);

    const detachActive = (): void => {
      if (timeoutTimer !== null) { clearTimeout(timeoutTimer); timeoutTimer = null; }
      task.signal?.removeEventListener("abort", handleAbort);
      safely(() => worker.removeEventListener("message", handleMessage));
      safely(() => worker.removeEventListener("error", handleWorkerFailure));
      safely(() => worker.removeEventListener("messageerror", handleWorkerFailure));
      activeAborters.delete(abortForDispose);
      activeSlabBytes.delete(slabToken);
    };

    const fail = (code: StudioBg3dLtRenderWorkerErrorCode): void => {
      if (settled) return;
      settled = true;
      detachActive();
      safely(() => worker.terminate());
      task.reject(new StudioBg3dLtRenderWorkerError(code));
      drainQueue();
    };

    const handleAbort = (): void => fail("aborted");
    const handleWorkerFailure = (event: WorkerErrorEventLike): void => { event.preventDefault?.(); fail("worker-failed"); };
    const handleMessage = (event: WorkerMessageEventLike): void => {
      const responseId = readStudioBg3dLtWorkerRequestId(event.data);
      const expectedId = activeSharedRequest ? activeSharedRequest.requestId : task.transferRequest!.requestId;
      if (responseId !== expectedId) { fail("protocol"); return; }

      let result: StudioBg3dLtRenderResult | null;
      if (activeSharedRequest) {
        if (!isStudioBg3dLtRenderWorkerSharedResponse(event.data)) { fail("protocol"); return; }
        if (event.data.kind === "error") { fail(event.data.code); return; }
        result = parseSharedWorkerResponse(event.data, activeSharedRequest);
      } else {
        if (!isStudioBg3dLtRenderWorkerResponse(event.data)) { fail("protocol"); return; }
        if (event.data.kind === "error") { fail(event.data.code); return; }
        result = parseStudioBg3dLtWorkerResponse(event.data, task.transferRequest!);
      }
      if (!result) { fail("protocol"); return; }
      if (settled) return;
      settled = true;
      detachActive();
      const next = disposed ? null : dequeueValidTask();
      if (next) runOnWorker(worker, next, retainedSlab);
      else parkIdle(worker, retainedSlab);
      task.resolve(result);
    };

    task.signal?.addEventListener("abort", handleAbort, { once: true });
    if (task.signal?.aborted) { fail("aborted"); return; }
    try {
      worker.addEventListener("message", handleMessage);
      worker.addEventListener("error", handleWorkerFailure);
      worker.addEventListener("messageerror", handleWorkerFailure);
      timeoutTimer = setTimeout(() => fail("timeout"), task.timeoutMs);
      if (activeSharedRequest) {
        worker.postMessage(activeSharedRequest as unknown as StudioBg3dLtRenderWorkerRequest, []);
      } else {
        const req = task.transferRequest!;
        worker.postMessage(req, studioBg3dLtRenderWorkerRequestTransfers(req));
      }
    } catch {
      fail("worker-failed");
    }
  }

  const dispatchNow = (
    worker: StudioBg3dLtRenderWorkerLike,
    ownedSlab: SharedArrayBuffer | null,
    transferRequest: StudioBg3dLtRenderWorkerRequest | null,
    sharedRequest: StudioBg3dLtRenderWorkerSharedRequest | null,
    signal: AbortSignal | undefined,
    timeoutMs: number,
  ): Promise<StudioBg3dLtRenderResult> => new Promise((resolve, reject) => {
    runOnWorker(worker, { transferRequest, sharedRequest, deferredShared: null, signal, timeoutMs, resolve, reject, onQueueAbort: null }, ownedSlab);
  });

  return {
    render(input, settings, renderOptions = {}) {
      if (disposed) return Promise.reject(new StudioBg3dLtRenderWorkerError("worker-unavailable"));
      if (renderOptions.signal?.aborted) return Promise.reject(new StudioBg3dLtRenderWorkerError("aborted"));
      const timeoutMs = resolveStudioBg3dLtWorkerTimeoutMs(renderOptions.timeoutMs ?? defaultTimeoutMs);
      const mode = renderOptions.transport ?? defaultTransport;
      const useShared = mode !== "transfer" && isStudioBg3dLtSharedTransportSupported();

      const reused = takeIdle();
      if (reused) {
        if (useShared) {
          const sharedPrepared = prepareSharedSlabRequest(input, settings, reused.slab);
          if (!sharedPrepared) { parkIdle(reused.worker, reused.slab); return Promise.reject(new StudioBg3dLtRenderWorkerError("invalid-request")); }
          if (renderOptions.signal?.aborted) { parkIdle(reused.worker, sharedPrepared.slab); return Promise.reject(new StudioBg3dLtRenderWorkerError("aborted")); }
          return dispatchNow(reused.worker, sharedPrepared.slab, null, sharedPrepared.request, renderOptions.signal, timeoutMs);
        }
        const transferRequest = prepareStudioBg3dLtWorkerRequest(input, settings, true);
        if (!transferRequest) { parkIdle(reused.worker, reused.slab); return Promise.reject(new StudioBg3dLtRenderWorkerError("invalid-request")); }
        if (renderOptions.signal?.aborted) { parkIdle(reused.worker, reused.slab); return Promise.reject(new StudioBg3dLtRenderWorkerError("aborted")); }
        return dispatchNow(reused.worker, reused.slab, transferRequest, null, renderOptions.signal, timeoutMs);
      }

      if (activeAborters.size < maxWorkers) {
        if (useShared) {
          const sharedPrepared = prepareSharedSlabRequest(input, settings, null);
          if (!sharedPrepared) return Promise.reject(new StudioBg3dLtRenderWorkerError("invalid-request"));
          if (renderOptions.signal?.aborted) return Promise.reject(new StudioBg3dLtRenderWorkerError("aborted"));
          const worker = createFreshWorker();
          if (!worker) return Promise.reject(new StudioBg3dLtRenderWorkerError("worker-unavailable"));
          return dispatchNow(worker, sharedPrepared.slab, null, sharedPrepared.request, renderOptions.signal, timeoutMs);
        }
        const transferRequest = prepareStudioBg3dLtWorkerRequest(input, settings, true);
        if (!transferRequest) return Promise.reject(new StudioBg3dLtRenderWorkerError("invalid-request"));
        if (renderOptions.signal?.aborted) return Promise.reject(new StudioBg3dLtRenderWorkerError("aborted"));
        const worker = createFreshWorker();
        if (!worker) return Promise.reject(new StudioBg3dLtRenderWorkerError("worker-unavailable"));
        return dispatchNow(worker, null, transferRequest, null, renderOptions.signal, timeoutMs);
      }

      let transferRequest: StudioBg3dLtRenderWorkerRequest | null = null;
      let deferredShared: DeferredSharedSlabBuilder | null = null;
      if (useShared) {
        deferredShared = prepareDeferredSharedBuilder(input, settings);
        if (!deferredShared) return Promise.reject(new StudioBg3dLtRenderWorkerError("invalid-request"));
      } else {
        transferRequest = prepareStudioBg3dLtWorkerRequest(input, settings, true);
        if (!transferRequest) return Promise.reject(new StudioBg3dLtRenderWorkerError("invalid-request"));
      }
      if (renderOptions.signal?.aborted) return Promise.reject(new StudioBg3dLtRenderWorkerError("aborted"));
      return new Promise<StudioBg3dLtRenderResult>((resolve, reject) => {
        const task: QueuedTask = {
          transferRequest,
          sharedRequest: null,
          deferredShared,
          signal: renderOptions.signal,
          timeoutMs,
          resolve,
          reject,
          onQueueAbort: null,
        };
        if (task.signal) {
          const onQueueAbort = (): void => {
            const idx = queue.indexOf(task);
            if (idx !== -1) queue.splice(idx, 1);
            task.onQueueAbort = null;
            reject(new StudioBg3dLtRenderWorkerError("aborted"));
          };
          task.onQueueAbort = onQueueAbort;
          task.signal.addEventListener("abort", onQueueAbort, { once: true });
        }
        queue.push(task);
      });
    },
    getStats() {
      let sharedSlabs = 0;
      let sharedSlabBytes = 0;
      for (const bytes of activeSlabBytes.values()) {
        sharedSlabs += 1;
        sharedSlabBytes += bytes;
      }
      for (const slot of idleSlots) {
        if (slot.slab) {
          sharedSlabs += 1;
          sharedSlabBytes += slot.slab.byteLength;
        }
      }
      return Object.freeze({
        maxWorkers,
        activeWorkers: activeAborters.size,
        idleWorkers: idleSlots.length,
        queuedTasks: queue.length,
        sharedSlabs,
        sharedSlabBytes,
        disposed,
      });
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      while (queue.length > 0) {
        const task = queue.shift();
        if (!task) break;
        if (task.onQueueAbort) { task.signal?.removeEventListener("abort", task.onQueueAbort); task.onQueueAbort = null; }
        task.reject(new StudioBg3dLtRenderWorkerError("aborted"));
      }
      for (const slot of Array.from(idleSlots)) evictIdle(slot);
      for (const abortActive of Array.from(activeAborters)) abortActive();
      activeSlabBytes.clear();
    },
  };
}

let sharedPool: StudioBg3dLtWorkerPool | null = null;

/** 공유 유휴 TTL 워커 풀에서 LT 레이어를 렌더링한다(사용자 정의 `workerFactory` 지정 시 단발 워커로 위임). */
export function renderStudioBg3dLtLayersPooled(
  input: StudioBg3dLtRasterInput,
  settings: StudioBg3dLtRenderSettings,
  options: StudioBg3dLtRenderWorkerOptions & { readonly transport?: StudioBg3dLtWorkerTransportMode } = {},
): Promise<StudioBg3dLtRenderResult> {
  if (options.workerFactory) return renderStudioBg3dLtLayersInWorker(input, settings, options);
  sharedPool ??= createStudioBg3dLtWorkerPool();
  return sharedPool.render(input, settings, options);
}

/** 공유 LT 워커 풀의 유휴·실행 워커와 타이머를 모두 종료한다. */
export function disposeStudioBg3dLtWorkerPool(): void {
  sharedPool?.dispose();
  sharedPool = null;
}
