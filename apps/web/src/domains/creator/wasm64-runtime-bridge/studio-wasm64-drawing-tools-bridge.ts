/**
 * 실시간 스튜디오 프로 드로잉 툴 Native `wasm64` (`memory64`, `i64` 주소 공간) 가속 브리지.
 *
 * - 백그라운드 지연 예열(`warmStudioWasmDrawingToolsRuntime`) 시 `preferMemory64: true`를 기본 적용해
 *   `/wasm/studio-wasm64-extended-suite-memory64.wasm`(`flags = 0x04`)을 최우선 로드하고,
 *   미지원 단말에서는 `wasm32` 확장 스위트 또는 결정론적 JS 참조 경로로 즉시 무중단 폴백(Fail-Closed)한다.
 * - 예열 완료 후에는 동기식 캐시 런타임으로 문지르기(Smudge)·닷지/번/스펀지·복구/도장·리퀴파이·
 *   유클리드 플러드/마술봉 스캔·래스터 보정 9종 + 3D LUT·손떨림 보정·퍼펫 워프 들로네 삼각분할을 가속한다.
 */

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
    cachedSuiteRuntime.dispose();
  }
  cachedSuiteRuntime = runtime;
  lastFallbackReason = null;
  return getStudioWasmDrawingToolsTelemetry();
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
        cachedSuiteRuntime.dispose();
      }
      cachedSuiteRuntime = runtime;
      lastFallbackReason = null;
      return getStudioWasmDrawingToolsTelemetry();
    })
    .catch((err: unknown) => {
      lastFallbackReason = err instanceof Error ? err.message : String(err);
      return getStudioWasmDrawingToolsTelemetry();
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
}

function runWithSuiteOrNull<T>(
  toolName: string,
  fn: (suite: StudioWasm64ExtendedSuiteRuntime) => T,
): T | null {
  lastTool = toolName;
  if (!accelerationEnabled || cachedSuiteRuntime === null) {
    maybeScheduleBackgroundWarm();
    jsFallbackCount += 1;
    return null;
  }
  try {
    const out = fn(cachedSuiteRuntime);
    wasmExecCount += 1;
    return out;
  } catch (err: unknown) {
    lastFallbackReason = err instanceof Error ? err.message : String(err);
    jsFallbackCount += 1;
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
