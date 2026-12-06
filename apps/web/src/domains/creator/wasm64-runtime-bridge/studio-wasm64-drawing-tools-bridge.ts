/**
 * 실시간 스튜디오 프로 드로잉 툴 Native `wasm64` (`memory64`, `i64` 주소 공간) 가속 브리지.
 *
 * - 백그라운드 지연 예열(`warmStudioWasmDrawingToolsRuntime`) 시 `preferMemory64: true`를 기본 적용해
 *   `/wasm/studio-wasm64-extended-suite-memory64.wasm`(`flags = 0x04`)을 최우선 로드하고,
 *   미지원 단말에서는 `wasm32` 확장 스위트 또는 결정론적 JS 참조 경로로 즉시 무중단 폴백(Fail-Closed)한다.
 * - 예열 완료 후에는 동기식 캐시 런타임으로 문지르기(Smudge)·닷지/번/스펀지·복구/도장·리퀴파이·
 *   유클리드 플러드/마술봉 스캔·래스터 보정 9종 + 3D LUT·손떨림 보정·퍼펫 워프 들로네 삼각분할을 가속한다.
 */

import type { WasmImpastoSobelRawResult } from "./wasm64-extended-suite-natural-media";
import type {
  LoadStudioWasm64ExtendedSuiteOptions,
  StudioWasm64ExtendedSuiteRuntime,
  WasmCubeLut3dOptions,
  WasmDelaunayResult,
  WasmDodgeBurnOptions,
  WasmHealCloneOptions,
  WasmLiquifyFieldOptions,
  WasmRasterAdjustmentKind,
  WasmSmudgeStrokeOptions,
  WasmStabilizerMode,
} from "./wasm64-extended-suite-types";

export interface StudioWasmDrawingToolsTelemetry {
  readonly enabled: boolean;
  readonly wasmReady: boolean;
  readonly addressBits: 64 | 32;
  readonly memory64Active: boolean;
  readonly resolvedUrl: string | null;
  readonly wasmByteLength: number;
  readonly wasmExecCount: number;
  readonly jsFallbackCount: number;
  readonly lastTool: string | null;
  readonly fallbackReason: string | null;
}

let accelerationEnabled = true;
let cachedSuiteRuntime: StudioWasm64ExtendedSuiteRuntime | null = null;
let warmingPromise: Promise<StudioWasmDrawingToolsTelemetry> | null = null;
let autoWarmScheduled = false;

let wasmExecCount = 0;
let jsFallbackCount = 0;
let lastTool: string | null = null;
let lastFallbackReason: string | null = null;
let telemetryDispatchEpoch = 0;
let telemetryMicrotaskQueued = false;
const telemetryListeners = new Set<(telemetry: StudioWasmDrawingToolsTelemetry) => void>();

interface ImpastoSobelScratch {
  readonly suite: StudioWasm64ExtendedSuiteRuntime;
  readonly memory: WebAssembly.Memory;
  readonly isMem64: boolean;
  readonly rawAlloc: (len: number | bigint) => number | bigint;
  readonly rawFree: (ptr: number | bigint, len: number | bigint) => void;
  readonly fnSobel: (...args: (number | bigint)[]) => number;
  capacityPixels: number;
  srcPtr: number;
  effPtr: number;
  rawPtr: number;
  outPtr: number;
  paramsPtr: number;
  metricsPtr: number;
}

let impastoScratch: ImpastoSobelScratch | null = null;

function freeImpastoPtr(s: ImpastoSobelScratch, ptr: number, bytes: number): void {
  if (ptr <= 0 || bytes <= 0) return;
  s.rawFree(s.isMem64 ? BigInt(ptr) : ptr >>> 0, s.isMem64 ? BigInt(bytes) : bytes >>> 0);
}

function releaseImpastoPixelBuffers(s: ImpastoSobelScratch): void {
  const px = s.capacityPixels;
  if (px <= 0) return;
  freeImpastoPtr(s, s.outPtr, px * 4);
  freeImpastoPtr(s, s.rawPtr, px * 4);
  freeImpastoPtr(s, s.effPtr, px * 4);
  freeImpastoPtr(s, s.srcPtr, px * 4);
  s.srcPtr = 0;
  s.effPtr = 0;
  s.rawPtr = 0;
  s.outPtr = 0;
  s.capacityPixels = 0;
}

function releaseImpastoSobelScratch(): void {
  const s = impastoScratch;
  if (!s) return;
  impastoScratch = null;
  try {
    releaseImpastoPixelBuffers(s);
    freeImpastoPtr(s, s.metricsPtr, 20);
    freeImpastoPtr(s, s.paramsPtr, 20);
  } catch {
    // 해제 중 오류는 무시한다.
  }
}

function allocImpastoOffset(s: ImpastoSobelScratch, bytes: number): number {
  const r = s.rawAlloc(s.isMem64 ? BigInt(bytes) : bytes >>> 0);
  const p = typeof r === "bigint" ? Number(r) : r >>> 0;
  if (!Number.isSafeInteger(p) || p <= 0) {
    throw new Error(`임파스토 Sobel Wasm 스크래치 할당 실패 (${bytes} B)`);
  }
  return p;
}

function ensureImpastoSobelScratch(
  suite: StudioWasm64ExtendedSuiteRuntime,
  pixels: number,
  needSeparateRaw: boolean,
): ImpastoSobelScratch | null {
  const exp = suite.getRawExports?.();
  if (
    !exp ||
    !(exp.memory instanceof WebAssembly.Memory) ||
    typeof exp.wasm_alloc !== "function" ||
    typeof exp.wasm_free !== "function" ||
    typeof exp.wasm_apply_impasto_sobel_relief_rgba !== "function"
  ) {
    return null;
  }
  if (impastoScratch && impastoScratch.suite !== suite) {
    releaseImpastoSobelScratch();
  }
  if (!impastoScratch) {
    const isMem64 = suite.getMetadata().memory64Active;
    const s: ImpastoSobelScratch = {
      suite,
      memory: exp.memory,
      isMem64,
      rawAlloc: exp.wasm_alloc as (len: number | bigint) => number | bigint,
      rawFree: exp.wasm_free as (ptr: number | bigint, len: number | bigint) => void,
      fnSobel: exp.wasm_apply_impasto_sobel_relief_rgba as (...args: (number | bigint)[]) => number,
      capacityPixels: 0,
      srcPtr: 0,
      effPtr: 0,
      rawPtr: 0,
      outPtr: 0,
      paramsPtr: 0,
      metricsPtr: 0,
    };
    s.paramsPtr = allocImpastoOffset(s, 20);
    s.metricsPtr = allocImpastoOffset(s, 20);
    impastoScratch = s;
  }
  const s = impastoScratch;
  if (pixels > s.capacityPixels || s.srcPtr === 0) {
    releaseImpastoPixelBuffers(s);
    const cap = Math.max(pixels, 16384);
    s.srcPtr = allocImpastoOffset(s, cap * 4);
    s.effPtr = allocImpastoOffset(s, cap * 4);
    s.outPtr = allocImpastoOffset(s, cap * 4);
    if (needSeparateRaw) {
      s.rawPtr = allocImpastoOffset(s, cap * 4);
    }
    s.capacityPixels = cap;
  } else if (needSeparateRaw && s.rawPtr === 0) {
    s.rawPtr = allocImpastoOffset(s, s.capacityPixels * 4);
  }
  return s;
}

function emitTelemetryNow(): void {
  telemetryMicrotaskQueued = false;
  if (telemetryListeners.size === 0) return;
  const snapshot = getStudioWasmDrawingToolsTelemetry();
  for (const listener of telemetryListeners) {
    try {
      listener(snapshot);
    } catch {
      // 구독자 렌더링 오류가 드로잉 핫패스를 중단시키지 않는다.
    }
  }
}

function scheduleTelemetryEmit(): void {
  if (telemetryListeners.size === 0 || telemetryMicrotaskQueued) return;
  telemetryMicrotaskQueued = true;
  const queuedEpoch = telemetryDispatchEpoch;
  queueMicrotask(() => {
    if (queuedEpoch !== telemetryDispatchEpoch) return;
    emitTelemetryNow();
  });
}

export function subscribeStudioWasmDrawingToolsTelemetry(
  listener: (telemetry: StudioWasmDrawingToolsTelemetry) => void,
): () => void {
  telemetryListeners.add(listener);
  return () => {
    telemetryListeners.delete(listener);
  };
}

function maybeScheduleBackgroundWarm(): void {
  if (!accelerationEnabled || cachedSuiteRuntime !== null || autoWarmScheduled || warmingPromise !== null) {
    return;
  }
  const hasHttpContext =
    typeof fetch === "function" &&
    typeof location !== "undefined" &&
    (location.protocol === "http:" || location.protocol === "https:");
  if (!hasHttpContext) return;
  autoWarmScheduled = true;
  void warmStudioWasmDrawingToolsRuntime();
}

export function setStudioWasmDrawingToolsAccelerationEnabled(enabled: boolean): boolean {
  accelerationEnabled = Boolean(enabled);
  emitTelemetryNow();
  return accelerationEnabled;
}

export function isStudioWasmDrawingToolsAccelerationEnabled(): boolean {
  return accelerationEnabled;
}

export function getStudioWasmDrawingToolsTelemetry(): StudioWasmDrawingToolsTelemetry {
  const meta = cachedSuiteRuntime?.getMetadata() ?? null;
  return Object.freeze({
    enabled: accelerationEnabled,
    wasmReady: meta !== null,
    addressBits: meta ? meta.addressBits : 32,
    memory64Active: Boolean(meta?.memory64Active),
    resolvedUrl: meta ? meta.resolvedUrl : null,
    wasmByteLength: meta ? meta.wasmByteLength : 0,
    wasmExecCount,
    jsFallbackCount,
    lastTool,
    fallbackReason: meta ? null : lastFallbackReason,
  });
}

/** 이미 확보된 확장 스위트 `.wasm` 바이트(`memory64` / `wasm32`)로 드로잉 툴 런타임을 즉시 장착한다. */
export async function attachStudioWasmDrawingToolsFromBytes(
  wasmBytes: Uint8Array | ArrayBuffer,
  options?: Pick<LoadStudioWasm64ExtendedSuiteOptions, "cpuTierHint" | "wasmUrl">,
): Promise<StudioWasmDrawingToolsTelemetry> {
  const { createStudioWasm64ExtendedSuiteFromBytes } = await import("./wasm64-extended-suite-loader");
  const runtime = await createStudioWasm64ExtendedSuiteFromBytes(wasmBytes, options);
  if (cachedSuiteRuntime && cachedSuiteRuntime !== runtime) {
    releaseImpastoSobelScratch();
    cachedSuiteRuntime.dispose();
  }
  cachedSuiteRuntime = runtime;
  lastFallbackReason = null;
  const telemetry = getStudioWasmDrawingToolsTelemetry();
  emitTelemetryNow();
  return telemetry;
}

/** `memory64` 확장 스위트 바이너리를 최우선 탐색해 드로잉 툴 런타임을 예열한다. */
export async function warmStudioWasmDrawingToolsRuntime(
  options?: LoadStudioWasm64ExtendedSuiteOptions,
): Promise<StudioWasmDrawingToolsTelemetry> {
  const hasExplicit = options !== undefined && Object.keys(options).length > 0;
  if (!hasExplicit) {
    if (cachedSuiteRuntime !== null) return getStudioWasmDrawingToolsTelemetry();
    if (warmingPromise) return warmingPromise;
  }

  const task = import("./wasm64-extended-suite-loader")
    .then(({ loadStudioWasm64ExtendedSuiteRuntime }) =>
      loadStudioWasm64ExtendedSuiteRuntime({
        ...options,
        preferMemory64: options?.preferMemory64 ?? true,
      }),
    )
    .then((runtime) => {
      if (cachedSuiteRuntime && cachedSuiteRuntime !== runtime) {
        releaseImpastoSobelScratch();
        cachedSuiteRuntime.dispose();
      }
      cachedSuiteRuntime = runtime;
      lastFallbackReason = null;
      const telemetry = getStudioWasmDrawingToolsTelemetry();
      emitTelemetryNow();
      return telemetry;
    })
    .catch((err: unknown) => {
      lastFallbackReason = err instanceof Error ? err.message : String(err);
      const telemetry = getStudioWasmDrawingToolsTelemetry();
      emitTelemetryNow();
      return telemetry;
    })
    .finally(() => {
      if (warmingPromise === task) {
        warmingPromise = null;
      }
    });

  if (!hasExplicit) {
    warmingPromise = task;
  }
  return task;
}

export function resetStudioWasmDrawingToolsBridge(): void {
  releaseImpastoSobelScratch();
  if (cachedSuiteRuntime) {
    cachedSuiteRuntime.dispose();
    cachedSuiteRuntime = null;
  }
  accelerationEnabled = true;
  warmingPromise = null;
  autoWarmScheduled = false;
  wasmExecCount = 0;
  jsFallbackCount = 0;
  lastTool = null;
  lastFallbackReason = null;
  telemetryDispatchEpoch += 1;
  telemetryMicrotaskQueued = false;
  emitTelemetryNow();
}

function runWithSuiteOrNull<T>(
  toolName: string,
  fn: (suite: StudioWasm64ExtendedSuiteRuntime) => T,
): T | null {
  lastTool = toolName;
  if (!accelerationEnabled || cachedSuiteRuntime === null) {
    maybeScheduleBackgroundWarm();
    jsFallbackCount += 1;
    scheduleTelemetryEmit();
    return null;
  }
  try {
    const out = fn(cachedSuiteRuntime);
    wasmExecCount += 1;
    scheduleTelemetryEmit();
    return out;
  } catch (err: unknown) {
    lastFallbackReason = err instanceof Error ? err.message : String(err);
    jsFallbackCount += 1;
    scheduleTelemetryEmit();
    return null;
  }
}

/** Wave-5 브리지 모듈이 동일한 싱글턴 확장 스위트 인스턴스를 공유하도록 노출한다. */
export function getCachedStudioWasmSuiteRuntime(): StudioWasm64ExtendedSuiteRuntime | null {
  if (!accelerationEnabled || cachedSuiteRuntime === null) {
    maybeScheduleBackgroundWarm();
    return null;
  }
  return cachedSuiteRuntime;
}

/** 부트스트랩 어댑터가 단일 인스턴스 `rawExports`를 어댑팅하도록 현재 로드된 스위트 인스턴스를 반환한다. */
export function getLoadedStudioWasmSuiteRuntime(): StudioWasm64ExtendedSuiteRuntime | null {
  return cachedSuiteRuntime;
}

export function recordStudioWasmBridgeOutcome(
  toolName: string,
  usedWasm: boolean,
  errorReason?: string,
): void {
  lastTool = toolName;
  if (usedWasm) {
    wasmExecCount += 1;
  } else {
    jsFallbackCount += 1;
    if (errorReason) lastFallbackReason = errorReason;
  }
  scheduleTelemetryEmit();
}

export function tryWasmScanFloodRegionMask(
  rgba: Uint8Array | Uint8ClampedArray,
  width: number,
  height: number,
  startX: number,
  startY: number,
  tolerance: number,
): Uint8Array | null {
  return runWithSuiteOrNull("scan-flood-region", (suite) =>
    suite.scanFloodRegionMask(rgba, width, height, startX, startY, tolerance).mask,
  );
}

export function tryWasmSmudgeStrokeInPlace(
  rgba: Uint8Array | Uint8ClampedArray,
  width: number,
  height: number,
  pointsXy: Float32Array,
  options: Omit<WasmSmudgeStrokeOptions, "mutateInPlace">,
): boolean {
  return (
    runWithSuiteOrNull("smudge-stroke", (suite) => {
      suite.smudgeStrokeRgba(rgba, width, height, pointsXy, { ...options, mutateInPlace: true });
      return true;
    }) === true
  );
}

export function tryWasmDodgeBurnStrokeInPlace(
  rgba: Uint8Array | Uint8ClampedArray,
  width: number,
  height: number,
  pointsXy: Float32Array,
  options: Omit<WasmDodgeBurnOptions, "mutateInPlace">,
): boolean {
  return (
    runWithSuiteOrNull("dodge-burn-stroke", (suite) => {
      suite.dodgeBurnStrokeRgba(rgba, width, height, pointsXy, { ...options, mutateInPlace: true });
      return true;
    }) === true
  );
}

export function tryWasmHealCloneDabsInPlace(
  srcRgba: Uint8Array | Uint8ClampedArray,
  srcWidth: number,
  srcHeight: number,
  dstRgba: Uint8Array | Uint8ClampedArray,
  dstWidth: number,
  dstHeight: number,
  dabsSrcDestXy: Float32Array,
  options: Omit<WasmHealCloneOptions, "mutateDstInPlace">,
): boolean {
  return (
    runWithSuiteOrNull("heal-clone-dabs", (suite) => {
      suite.healCloneDabsRgba(
        srcRgba,
        srcWidth,
        srcHeight,
        dstRgba,
        dstWidth,
        dstHeight,
        dabsSrcDestXy,
        { ...options, mutateDstInPlace: true },
      );
      return true;
    }) === true
  );
}

export function tryWasmLiquifyFieldInPlace(
  srcRgba: Uint8Array | Uint8ClampedArray,
  dstRgba: Uint8Array | Uint8ClampedArray,
  bufWidth: number,
  bufHeight: number,
  dx: Float32Array,
  dy: Float32Array,
  options: Omit<WasmLiquifyFieldOptions, "mutateDstInPlace">,
): boolean {
  return (
    runWithSuiteOrNull("liquify-field", (suite) => {
      suite.liquifyFieldRgba(srcRgba, dstRgba, bufWidth, bufHeight, dx, dy, {
        ...options,
        mutateDstInPlace: true,
      });
      return true;
    }) === true
  );
}

export function tryWasmRasterAdjustmentInPlace(
  rgba: Uint8Array | Uint8ClampedArray,
  width: number,
  height: number,
  kind: WasmRasterAdjustmentKind,
  params40: Float32Array | readonly number[],
): boolean {
  return (
    runWithSuiteOrNull(`adjustment:${kind}`, (suite) => {
      suite.applyRasterAdjustmentRgba(rgba, width, height, kind, params40, true);
      return true;
    }) === true
  );
}

export function tryWasmCubeLut3dInPlace(
  rgba: Uint8Array | Uint8ClampedArray,
  width: number,
  height: number,
  lutTable: Float32Array | readonly number[],
  options: Omit<WasmCubeLut3dOptions, "mutateInPlace">,
): boolean {
  return (
    runWithSuiteOrNull("adjustment:color-lookup", (suite) => {
      suite.applyCubeLut3dRgba(rgba, width, height, lutTable, { ...options, mutateInPlace: true });
      return true;
    }) === true
  );
}

export function tryWasmStabilizeStrokeSamples(
  samplesXyt: Float64Array,
  mode: WasmStabilizerMode,
  strength: number,
): Float64Array | null {
  return runWithSuiteOrNull("stabilizer", (suite) =>
    suite.stabilizeStrokeSamples(samplesXyt, mode, strength),
  );
}

export function tryWasmDelaunayTriangulate2d(pointsXy: Float64Array): WasmDelaunayResult | null {
  return runWithSuiteOrNull("delaunay-2d", (suite) => suite.delaunayTriangulate2d(pointsXy));
}

export function tryWasmApplyImpastoSobelReliefRgba(
  srcRgba: Uint8Array | Uint8ClampedArray,
  effectiveHeight: Float32Array,
  rawHeight: Float32Array,
  width: number,
  height: number,
  params5: Float32Array | readonly number[],
  outTarget?: Uint8ClampedArray,
): WasmImpastoSobelRawResult | null {
  return runWithSuiteOrNull("impasto-sobel-relief", (suite) => {
    const px = width * height;
    const rgbaLen = px * 4;
    if (width <= 0 || height <= 0 || srcRgba.length < rgbaLen || effectiveHeight.length < px || rawHeight.length < px) {
      throw new RangeError("임파스토 Sobel 버퍼 크기가 이미지 해상도보다 작아요");
    }
    const needSeparateRaw = effectiveHeight !== rawHeight;
    const s = ensureImpastoSobelScratch(suite, px, needSeparateRaw);
    if (!s) {
      const res = suite.naturalMedia.applyImpastoSobelReliefRgba(
        srcRgba,
        effectiveHeight,
        rawHeight,
        width,
        height,
        params5,
      );
      if (outTarget && outTarget.length >= rgbaLen) {
        outTarget.set(res.rgba.subarray(0, rgbaLen));
        return { ...res, rgba: outTarget };
      }
      return res;
    }
    const ptrArg = (p: number): number | bigint => (s.isMem64 ? BigInt(p) : p >>> 0);
    new Uint8Array(s.memory.buffer, s.srcPtr, rgbaLen).set(srcRgba.subarray(0, rgbaLen));
    new Float32Array(s.memory.buffer, s.effPtr, px).set(effectiveHeight.subarray(0, px));
    const actualRawPtr = needSeparateRaw ? s.rawPtr : s.effPtr;
    if (needSeparateRaw) {
      new Float32Array(s.memory.buffer, actualRawPtr, px).set(rawHeight.subarray(0, px));
    }
    const pView = new Float32Array(s.memory.buffer, s.paramsPtr, 5);
    for (let i = 0; i < 5; i += 1) pView[i] = params5[i] ?? 0;

    const rc = s.fnSobel(
      ptrArg(s.srcPtr),
      ptrArg(s.effPtr),
      ptrArg(actualRawPtr),
      width >>> 0,
      height >>> 0,
      ptrArg(s.paramsPtr),
      ptrArg(s.outPtr),
      ptrArg(s.metricsPtr),
    );
    if (rc < 0) {
      throw new Error(`wasm_apply_impasto_sobel_relief_rgba C-ABI 오류 코드: ${rc}`);
    }
    const outView = new Uint8ClampedArray(s.memory.buffer, s.outPtr, rgbaLen);
    let resultRgba: Uint8ClampedArray;
    if (outTarget && outTarget.length >= rgbaLen) {
      outTarget.set(outView);
      resultRgba = outTarget;
    } else {
      resultRgba = outView.slice();
    }
    const m = new Float32Array(s.memory.buffer, s.metricsPtr, 5);
    return {
      rgba: resultRgba,
      litPixelCount: Math.round(m[0] ?? 0),
      highlightPixelCount: Math.round(m[1] ?? 0),
      shadowPixelCount: Math.round(m[2] ?? 0),
      maxLuminanceBoost: m[3] ?? 0,
      maxShadowDrop: m[4] ?? 0,
    };
  });
}
