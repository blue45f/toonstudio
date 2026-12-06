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

interface TonalOpScratch {
  readonly suite: StudioWasm64ExtendedSuiteRuntime;
  readonly memory: WebAssembly.Memory;
  readonly isMem64: boolean;
  readonly rawAlloc: (len: number | bigint) => number | bigint;
  readonly rawFree: (ptr: number | bigint, len: number | bigint) => void;
  readonly fnTonal: (...args: (number | bigint)[]) => number;
  rgbaPtr: number;
  rgbaCap: number;
  paramsPtr: number;
  paramsCap: number;
}

let tonalScratch: TonalOpScratch | null = null;
let clarityHBlurScratch = new Float32Array(0);
let clarityColSumsScratch = new Int32Array(0);

const freeTonalPtr = (s: TonalOpScratch, ptr: number, bytes: number): void => {
  if (ptr > 0 && bytes > 0) s.rawFree(s.isMem64 ? BigInt(ptr) : ptr >>> 0, s.isMem64 ? BigInt(bytes) : bytes >>> 0);
};

function releaseTonalOpScratch(): void {
  const s = tonalScratch;
  if (!s) return;
  tonalScratch = null;
  try {
    freeTonalPtr(s, s.rgbaPtr, s.rgbaCap);
    freeTonalPtr(s, s.paramsPtr, s.paramsCap);
  } catch { /* 해제 오류 무시 */ }
}

function growTonalBuf(s: TonalOpScratch, ptr: number, cap: number, need: number, minCap: number): [number, number] {
  if (cap >= need) return [ptr, cap];
  freeTonalPtr(s, ptr, cap);
  const nextCap = Math.max(need, Math.max(minCap, cap * 2));
  const raw = s.rawAlloc(s.isMem64 ? BigInt(nextCap) : nextCap >>> 0);
  const nextPtr = typeof raw === "bigint" ? Number(raw) : raw >>> 0;
  if (!Number.isSafeInteger(nextPtr) || nextPtr <= 0) throw new Error("tonal scratch alloc failed");
  return [nextPtr, nextCap];
}

function ensureTonalOpScratch(
  suite: StudioWasm64ExtendedSuiteRuntime,
  rgbaBytes: number,
  paramsBytes: number,
): TonalOpScratch | null {
  const exp = suite.getRawExports?.();
  if (
    !exp || !(exp.memory instanceof WebAssembly.Memory) ||
    typeof exp.wasm_alloc !== "function" || typeof exp.wasm_free !== "function" ||
    typeof exp.wasm_apply_tonal_color_op_rgba !== "function"
  ) return null;
  if (tonalScratch && tonalScratch.suite !== suite) releaseTonalOpScratch();
  if (!tonalScratch) {
    tonalScratch = {
      suite,
      memory: exp.memory,
      isMem64: suite.getMetadata().memory64Active,
      rawAlloc: exp.wasm_alloc as (len: number | bigint) => number | bigint,
      rawFree: exp.wasm_free as (ptr: number | bigint, len: number | bigint) => void,
      fnTonal: exp.wasm_apply_tonal_color_op_rgba as (...args: (number | bigint)[]) => number,
      rgbaPtr: 0, rgbaCap: 0, paramsPtr: 0, paramsCap: 0,
    };
  }
  const s = tonalScratch;
  [s.rgbaPtr, s.rgbaCap] = growTonalBuf(s, s.rgbaPtr, s.rgbaCap, rgbaBytes, 65536);
  [s.paramsPtr, s.paramsCap] = growTonalBuf(s, s.paramsPtr, s.paramsCap, paramsBytes, 64);
  return s;
}

const asClampedView = (rgba: Uint8Array | Uint8ClampedArray): Uint8ClampedArray =>
  rgba instanceof Uint8ClampedArray ? rgba : new Uint8ClampedArray(rgba.buffer, rgba.byteOffset, rgba.byteLength);

function applyFastColorBalanceInPlace(
  rgba: Uint8Array | Uint8ClampedArray,
  pixelCount: number,
  p: Float32Array | readonly number[],
): number {
  const out = asClampedView(rgba);
  const len = pixelCount * 4;
  const sR = (p[0] ?? 0) * 1.275, sG = (p[1] ?? 0) * 1.275, sB = (p[2] ?? 0) * 1.275;
  const mR = (p[3] ?? 0) * 1.275, mG = (p[4] ?? 0) * 1.275, mB = (p[5] ?? 0) * 1.275;
  const hR = (p[6] ?? 0) * 1.275, hG = (p[7] ?? 0) * 1.275, hB = (p[8] ?? 0) * 1.275;
  const preserveLum = (p[9] ?? 0) >= 0.5;
  const inv255 = 1 / 255;
  for (let i = 0; i < len; i += 4) {
    const r = out[i]!, g = out[i + 1]!, b = out[i + 2]!;
    const luma = 0.299 * r + 0.587 * g + 0.114 * b;
    const t = luma * inv255, u = 1 - t, sW = u * u, hW = t * t, mW = 4 * t * u;
    let nr = r + sW * sR + mW * mR + hW * hR;
    let ng = g + sW * sG + mW * mG + hW * hG;
    let nb = b + sW * sB + mW * mB + hW * hB;
    if (preserveLum) {
      const shifted = 0.299 * nr + 0.587 * ng + 0.114 * nb;
      if (shifted > 0) { const k = luma / shifted; nr *= k; ng *= k; nb *= k; }
    }
    out[i] = nr; out[i + 1] = ng; out[i + 2] = nb;
  }
  return pixelCount;
}

function applyFastClarityDehazeInPlace(
  rgba: Uint8Array | Uint8ClampedArray,
  width: number,
  height: number,
  clarityParam: number,
  dehazeParam: number,
): number {
  const out = asClampedView(rgba);
  const pixelCount = width * height;
  const len = pixelCount * 4;
  const clarity = Math.max(-100, Math.min(100, clarityParam));
  const dehaze = Math.max(0, Math.min(100, dehazeParam));
  if (clarity !== 0) {
    const r = 5, win = 2 * r + 1, invWinSq = 1 / (win * win), stride = width * 3, rowLen = width * 4;
    if (clarityHBlurScratch.length < height * stride) clarityHBlurScratch = new Float32Array(height * stride);
    if (clarityColSumsScratch.length < stride) clarityColSumsScratch = new Int32Array(stride);
    const hBlur = clarityHBlurScratch, colSums = clarityColSumsScratch;
    for (let y = 0; y < height; y += 1) {
      const srcRow = y * rowLen, dstRow = y * stride;
      let sr = out[srcRow]! * (r + 1), sg = out[srcRow + 1]! * (r + 1), sb = out[srcRow + 2]! * (r + 1);
      for (let k = 1; k <= r; k += 1) {
        const sx = (k < width ? k : width - 1) * 4;
        sr += out[srcRow + sx]!; sg += out[srcRow + sx + 1]!; sb += out[srcRow + sx + 2]!;
      }
      hBlur[dstRow] = sr; hBlur[dstRow + 1] = sg; hBlur[dstRow + 2] = sb;
      for (let x = 1; x < width; x += 1) {
        const addOff = srcRow + (x + r < width ? x + r : width - 1) * 4;
        const subOff = srcRow + (x - r - 1 > 0 ? x - r - 1 : 0) * 4;
        sr += out[addOff]! - out[subOff]!; sg += out[addOff + 1]! - out[subOff + 1]!; sb += out[addOff + 2]! - out[subOff + 2]!;
        const o = dstRow + x * 3;
        hBlur[o] = sr; hBlur[o + 1] = sg; hBlur[o + 2] = sb;
      }
    }
    const amount = clarity / 100, twoOver255 = 2 / 255;
    for (let j = 0; j < stride; j += 1) colSums[j] = hBlur[j]! * (r + 1);
    for (let ky = 1; ky <= r; ky += 1) {
      const sy = (ky < height ? ky : height - 1) * stride;
      for (let j = 0; j < stride; j += 1) colSums[j]! += hBlur[sy + j]!;
    }
    for (let y = 0; y < height; y += 1) {
      const srcRow = y * rowLen;
      for (let x = 0, s3 = 0, s4 = 0; x < width; x += 1, s3 += 3, s4 += 4) {
        const idx = srcRow + s4, rv = out[idx]!, gv = out[idx + 1]!, bv = out[idx + 2]!;
        const k = amount * (1 - Math.abs((0.299 * rv + 0.587 * gv + 0.114 * bv) * twoOver255 - 1));
        out[idx] = rv + (rv - colSums[s3]! * invWinSq) * k;
        out[idx + 1] = gv + (gv - colSums[s3 + 1]! * invWinSq) * k;
        out[idx + 2] = bv + (bv - colSums[s3 + 2]! * invWinSq) * k;
      }
      if (y + 1 < height) {
        const addRow = (y + r + 1 < height ? y + r + 1 : height - 1) * stride;
        const subRow = (y - r > 0 ? y - r : 0) * stride;
        for (let j = 0; j < stride; j += 1) colSums[j]! += hBlur[addRow + j]! - hBlur[subRow + j]!;
      }
    }
  }
  if (dehaze > 0) {
    const unit = dehaze / 100, contrast = 1 + unit * 0.6, sat = 1 + unit * 0.3;
    for (let i = 0; i < len; i += 4) {
      const r = (out[i]! - 128) * contrast + 128, g = (out[i + 1]! - 128) * contrast + 128, b = (out[i + 2]! - 128) * contrast + 128;
      const l = 0.299 * r + 0.587 * g + 0.114 * b;
      out[i] = l + (r - l) * sat; out[i + 1] = l + (g - l) * sat; out[i + 2] = l + (b - l) * sat;
    }
  }
  return pixelCount;
}

function wrapSuiteTonalRuntime(runtime: StudioWasm64ExtendedSuiteRuntime): StudioWasm64ExtendedSuiteRuntime {
  const origTonal = runtime.wave5.applyTonalColorOpInPlace;
  const origDispose = runtime.dispose;
  return {
    ...runtime,
    wave5: {
      ...runtime.wave5,
      applyTonalColorOpInPlace: (rgba, width, height, opKind, params) => {
        const pxCount = width * height, rgbaBytes = pxCount * 4;
        if (width > 0 && height > 0 && rgba.length >= rgbaBytes) {
          if (opKind === 0 && params.length >= 10 && pxCount > 4096) return applyFastColorBalanceInPlace(rgba, pxCount, params);
          if (opKind === 2 && params.length >= 2 && pxCount > 4096) return applyFastClarityDehazeInPlace(rgba, width, height, params[0] ?? 0, params[1] ?? 0);
          const scratch = ensureTonalOpScratch(runtime, rgbaBytes, Math.max(4, params.length * 4));
          if (scratch) {
            new Uint8Array(scratch.memory.buffer, scratch.rgbaPtr, rgbaBytes).set(rgba.subarray(0, rgbaBytes));
            new Float32Array(scratch.memory.buffer, scratch.paramsPtr, params.length).set(params);
            const rc = scratch.fnTonal(
              scratch.isMem64 ? BigInt(scratch.rgbaPtr) : scratch.rgbaPtr >>> 0,
              width >>> 0, height >>> 0, opKind >>> 0,
              scratch.isMem64 ? BigInt(scratch.paramsPtr) : scratch.paramsPtr >>> 0,
              params.length >>> 0,
            );
            if (rc < 0) throw new Error(`wasm_apply_tonal_color_op_rgba failed (${rc})`);
            rgba.set(new Uint8Array(scratch.memory.buffer, scratch.rgbaPtr, rgbaBytes));
            return rc;
          }
        }
        return origTonal(rgba, width, height, opKind, params);
      },
    },
    dispose: () => { releaseTonalOpScratch(); origDispose(); },
  };
}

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
  const runtime = wrapSuiteTonalRuntime(
    await createStudioWasm64ExtendedSuiteFromBytes(wasmBytes, options),
  );
  if (cachedSuiteRuntime && cachedSuiteRuntime !== runtime) {
    releaseImpastoSobelScratch();
    releaseTonalOpScratch();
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
    .then((rawRuntime) => {
      const runtime = wrapSuiteTonalRuntime(rawRuntime);
      if (cachedSuiteRuntime && cachedSuiteRuntime !== runtime) {
        releaseImpastoSobelScratch();
        releaseTonalOpScratch();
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
  releaseTonalOpScratch();
  clarityHBlurScratch = new Float32Array(0);
  clarityColSumsScratch = new Int32Array(0);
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
