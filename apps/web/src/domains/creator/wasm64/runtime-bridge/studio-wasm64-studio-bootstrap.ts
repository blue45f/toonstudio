/**
 * `/studio` 진입 후 아이들 시점에 단일 `studio-wasm64-extended-suite-memory64.wasm` 인스턴스를
 * 단 1회 로드하여 3대 브리지(drawing-tools · brush-accelerator · natural-media)에 동시 장착한다.
 *
 * - 미지원 단말에서는 `wasm32` 확장 스위트로, 로드 실패 시 순수 TS 참조 구현으로 Fail-Closed 폴백한다.
 * - 중복 `.wasm` fetch 및 중복 `WebAssembly.Memory` 선형 메모리 인스턴스를 생성하지 않는다.
 */

import {
  createStudioBrushWasm64AcceleratorFromExports,
  getStudioBrushNaturalMediaWasm64,
  getStudioBrushWasm64Accelerator,
  getStudioBrushWorkflowWasm64,
  registerStudioBrushNaturalMediaWasm64,
  registerStudioBrushWasm64Accelerator,
  registerStudioBrushWorkflowWasm64,
  type StudioBrushNaturalMediaWasm64,
  type StudioBrushWasm64Accelerator,
} from "@toonstudio/studio-brush-platform";

import type { StudioCumulativeLayerBakeBridge } from "../../render/studio-cumulative-layer-bake-bridge";
import { ShaderPipelineOpfsCache } from "../worker-pipeline/shader-pipeline-opfs-cache";
import {
  attachStudioWasmDrawingToolsFromBytes,
  getLoadedStudioWasmSuiteRuntime,
  getStudioWasmDrawingToolsTelemetry,
  resetStudioWasmDrawingToolsBridge,
  warmStudioWasmDrawingToolsRuntime,
  type StudioWasmDrawingToolsTelemetry,
} from "./studio-wasm64-drawing-tools-bridge";
import {
  getCachedFastKernelsExtRuntimeSlot,
  setCachedExtendedSuiteRuntimeSlot,
  setCachedFastKernelsExtRuntimeSlot,
} from "./wasm64-cached-runtime-slots";
import type {
  LoadStudioWasm64ExtendedSuiteOptions,
  StudioWasm64ExtendedSuiteRuntime,
} from "./wasm64-extended-suite-types";
import type { Wasm64ExecutableTier } from "./wasm64-hotpath-types";

export interface StudioWasm64BootstrapResult {
  readonly ready: boolean;
  readonly addressBits: 64 | 32;
  readonly memory64Active: boolean;
  readonly resolvedUrl: string | null;
  readonly wasmByteLength: number;
  readonly drawingToolsTelemetry: StudioWasmDrawingToolsTelemetry;
  readonly brushAcceleratorActive: boolean;
  readonly naturalMediaActive: boolean;
  readonly fastKernelsActive: boolean;
  readonly workflowBrushKernelsActive: boolean;
  readonly sharedLinearMemory: WebAssembly.Memory | null;
  readonly fallbackReason: string | null;
}

type RawFn = (...args: (number | bigint)[]) => number;

let bootstrappedSuiteRef: StudioWasm64ExtendedSuiteRuntime | null = null;
let ownedBrushAccel: StudioBrushWasm64Accelerator | null = null;
let ownedNaturalMedia: StudioBrushNaturalMediaWasm64 | null = null;
let ownedCumulativeBake: StudioCumulativeLayerBakeBridge | null = null;
let inflightBootstrapPromise: Promise<StudioWasm64BootstrapResult> | null = null;

async function ensureCumulativeBakeWarmed(): Promise<void> {
  if (ownedCumulativeBake) return;
  try {
    const mod = await import("../../render/studio-cumulative-layer-bake-bridge");
    const bridge = new mod.StudioCumulativeLayerBakeBridge();
    await bridge.ensureReady();
    ownedCumulativeBake ??= bridge;
    if (ownedCumulativeBake !== bridge) bridge.dispose();
  } catch {
    // 타일 베이커 지연 프리로딩 실패 시에도 기본 드로잉/WASM 부트스트랩을 차단하지 않는다.
  }
}

async function ensureFastKernelsWarmed(
  options?: LoadStudioWasm64ExtendedSuiteOptions,
): Promise<void> {
  const existing = getCachedFastKernelsExtRuntimeSlot();
  if (existing && existing.backend !== "js") return;
  // 단위 테스트가 확장 스위트 전용 fetchFn을 주입한 경우 추가 URL 요청을 보내지 않는다.
  if (options?.fetchFn) return;
  const hasHttp =
    typeof fetch === "function"
    && typeof location !== "undefined"
    && (location.protocol === "http:" || location.protocol === "https:");
  if (!hasHttp) return;
  try {
    const mod = await import("./wasm64-fast-kernels-ext-loader");
    await mod.loadFastKernelsExtRuntime({
      registerCache: true,
      registerDenoiseAccelerator: true,
    });
  } catch {
    // fast-kernels 예열 실패 시에도 스위트 부트스트랩을 차단하지 않는다.
  }
}

async function ensureBrushWorkflowKernelsWarmed(
  options?: LoadStudioWasm64ExtendedSuiteOptions,
): Promise<void> {
  if (getStudioBrushWorkflowWasm64() !== null) return;
  // 단위 테스트가 확장 스위트 전용 fetchFn을 주입한 경우 추가 URL 요청을 보내지 않는다.
  if (options?.fetchFn) return;
  const hasHttp =
    typeof fetch === "function"
    && typeof location !== "undefined"
    && (location.protocol === "http:" || location.protocol === "https:");
  if (!hasHttp) return;
  try {
    const mod = await import("./studio-wasm64-brush-workflow-boot");
    await mod.ensureStudioBrushWorkflowWasm64Booted();
  } catch (error) {
    // 브러시 워크플로 WASM64 예열 실패 시에도 스위트 부트스트랩을 차단하지 않는다.
    registerStudioBrushWorkflowWasm64(null);
    if (!(error instanceof Error)) throw error;
  }
}

async function ensureWorkerPipelineWarmed(
  options?: LoadStudioWasm64ExtendedSuiteOptions,
): Promise<void> {
  if (options?.fetchFn) return;
  const hasHttp =
    typeof fetch === "function"
    && typeof location !== "undefined"
    && (location.protocol === "http:" || location.protocol === "https:");
  if (!hasHttp) return;
  try {
    const cache = new ShaderPipelineOpfsCache();
    await cache.loadRecipe("dirty-tile-integer-composite");
  } catch {
    // 워커 파이프라인/셰이더 캐시 예열 실패는 편집기 부팅을 차단하지 않는다.
  }
}

export function getStudioCumulativeLayerBakeBridge(): StudioCumulativeLayerBakeBridge | null {
  return ownedCumulativeBake;
}

function createNaturalMediaAdapterFromSuite(
  suite: StudioWasm64ExtendedSuiteRuntime,
  exp: WebAssembly.Exports,
  isMem64: boolean,
): StudioBrushNaturalMediaWasm64 {
  if (
    !(exp.memory instanceof WebAssembly.Memory) ||
    typeof exp.wasm_alloc !== "function" ||
    typeof exp.wasm_free !== "function" ||
    typeof exp.wasm_impasto_oil_deposit_and_push !== "function" ||
    typeof exp.wasm_impasto_bingham_and_normals !== "function"
  ) {
    throw new Error("유효한 내추럴 미디어 Wasm64 확장 스위트 export가 누락됐어요");
  }
  const memory = exp.memory;
  const rawAlloc = exp.wasm_alloc as (len: number | bigint) => number | bigint;
  const rawFree = exp.wasm_free as (ptr: number | bigint, len: number | bigint) => void;
  const fnOilOp = exp.wasm_impasto_oil_deposit_and_push as RawFn;
  const fnBingham = exp.wasm_impasto_bingham_and_normals as RawFn;
  const ptrArg = (p: number): number | bigint => (isMem64 ? BigInt(p) : p >>> 0);
  const sizeArg = (bytes: number): number | bigint => (isMem64 ? BigInt(bytes) : bytes >>> 0);
  const MAX_RETAINED_SLAB_BYTES = 8 * 1024 * 1024;
  let disposed = false;
  let slabPtr = 0;
  let slabCap = 0;
  let slabBusy = false;
  let highWaterBytes = 0;

  const allocBacking = (bytes: number): number => {
    const r = rawAlloc(sizeArg(bytes));
    const p = typeof r === "bigint" ? Number(r) : r >>> 0;
    if (!Number.isSafeInteger(p) || p <= 0) throw new Error(`Wasm64 메모리 할당 실패 (${bytes} B)`);
    return p;
  };

  const freeSlab = (): void => {
    if (slabPtr === 0) return;
    const p = slabPtr, c = slabCap;
    slabPtr = 0;
    slabCap = 0;
    try { rawFree(ptrArg(p), sizeArg(c)); } catch { /* ignore cleanup error */ }
  };

  const withScope = <T>(
    fn: (
      allocF32: (src: Float32Array | readonly number[]) => number,
      zeroF32: (count: number) => number,
      allocRawBytes: (bytes: number, zeroFill?: boolean) => number,
    ) => T,
  ): T => {
    if (disposed) throw new Error("해제된 내추럴 미디어 Wasm64 가속기예요");
    const useSlab = !slabBusy;
    if (useSlab) slabBusy = true;
    let slabCursor = 0;
    let frameBytes = 0;
    const pairs: [number, number][] = [];
    const allocRaw = (bytes: number, zeroFill = false): number => {
      if (bytes <= 0) return 0;
      const aligned = Math.ceil(bytes / 16) * 16;
      if (useSlab && aligned <= MAX_RETAINED_SLAB_BYTES) {
        frameBytes += aligned;
        if (frameBytes <= MAX_RETAINED_SLAB_BYTES && frameBytes > highWaterBytes) {
          highWaterBytes = frameBytes;
        }
        if (slabPtr !== 0 && slabCursor + aligned <= slabCap) {
          const p = slabPtr + slabCursor;
          slabCursor += aligned;
          if (zeroFill) new Uint8Array(memory.buffer, p, bytes).fill(0);
          return p;
        }
      }
      const p = allocBacking(bytes);
      pairs.push([p, bytes]);
      return p;
    };
    try {
      return fn(
        (src) => { const p = allocRaw(src.length * 4, false); if (p > 0) new Float32Array(memory.buffer, p, src.length).set(src); return p; },
        (count) => allocRaw(count * 4, true),
        allocRaw,
      );
    } finally {
      while (pairs.length > 0) {
        const pair = pairs.pop();
        if (pair) rawFree(ptrArg(pair[0]), sizeArg(pair[1]));
      }
      if (useSlab) {
        slabBusy = false;
        if (disposed) {
          freeSlab();
        } else if (highWaterBytes > slabCap && highWaterBytes <= MAX_RETAINED_SLAB_BYTES) {
          freeSlab();
          const nextCap = Math.min(MAX_RETAINED_SLAB_BYTES, Math.max(4096, Math.ceil(highWaterBytes / 4096) * 4096));
          try {
            const p = allocBacking(nextCap);
            if ((p % 16) === 0) {
              slabPtr = p;
              slabCap = nextCap;
            } else {
              rawFree(ptrArg(p), sizeArg(nextCap));
            }
          } catch {
            slabPtr = 0;
            slabCap = 0;
          }
        }
      }
    }
  };

  const runOilMutation = (
    w: number, hPx: number, height: Float32Array, base: Float32Array, wet: Float32Array,
    cr: Float32Array, cg: Float32Array, cb: Float32Array,
    invoke: (n: number, ptrs: readonly [number, number, number, number, number, number], allocF32: (s: Float32Array | readonly number[]) => number, zeroF32: (c: number) => number, allocRawBytes: (bytes: number, zeroFill?: boolean) => number) => number,
  ): number =>
    withScope((allocF32, zeroF32, allocRawBytes) => {
      const n = w * hPx;
      const ptrs = [allocF32(height.subarray(0, n)), allocF32(base.subarray(0, n)), allocF32(wet.subarray(0, n)), allocF32(cr.subarray(0, n)), allocF32(cg.subarray(0, n)), allocF32(cb.subarray(0, n))] as const;
      const ret = invoke(n, ptrs, allocF32, zeroF32, allocRawBytes);
      height.set(new Float32Array(memory.buffer, ptrs[0], n), 0);
      wet.set(new Float32Array(memory.buffer, ptrs[2], n), 0);
      cr.set(new Float32Array(memory.buffer, ptrs[3], n), 0);
      cg.set(new Float32Array(memory.buffer, ptrs[4], n), 0);
      cb.set(new Float32Array(memory.buffer, ptrs[5], n), 0);
      return ret;
    });

  const adapter: StudioBrushNaturalMediaWasm64 = {
    addressBits: isMem64 ? 64 : 32,
    memory64Active: isMem64,
    stepDipPenNibFlex: (state2, pressure, dtMs, spec7) => {
      const o = suite.naturalMedia.stepDipPenNibFlexBatch(state2, [pressure], [dtMs], spec7);
      return [o[0] ?? 0, o[1] ?? 0.05, o[2] ?? 0.025, o[3] ?? 0.025];
    },
    evaluateDipPenRailroading: (nibGap, gapMax, railroadThresholdRatio, crossPos) => {
      const { meta4 } = suite.naturalMedia.evaluateDipPenRailroadLut(nibGap, gapMax, railroadThresholdRatio, crossPos, 0);
      return [meta4[0] ?? 0, meta4[1] ?? 1, meta4[2] ?? 1, meta4[3] ?? 1];
    },
    sampleDipPenCrossSection: (nibGap, gapMax, railroadThresholdRatio, samples) =>
      suite.naturalMedia.evaluateDipPenRailroadLut(nibGap, gapMax, railroadThresholdRatio, 0, Math.max(3, Math.floor(samples))).lut,
    oilDepositWindow: (w, hPx, height, base, wet, cr, cg, cb, dep, color, mixing) => {
      runOilMutation(w, hPx, height, base, wet, cr, cg, cb, (n, [hP, bP, wP, rP, gP, blP], allocF32, zeroF32) => {
        let depPtr: number;
        if (dep.length >= n) {
          depPtr = allocF32(dep.subarray(0, n));
        } else {
          depPtr = zeroF32(n);
          if (dep.length > 0) new Float32Array(memory.buffer, depPtr, n).set(dep);
        }
        const rc = fnOilOp(0, w >>> 0, hPx >>> 0, ptrArg(hP), ptrArg(bP), ptrArg(wP), ptrArg(rP), ptrArg(gP), ptrArg(blP), ptrArg(depPtr), ptrArg(0), ptrArg(allocF32([color[0], color[1], color[2], mixing])));
        if (rc < 0) throw new Error(`wasm_impasto_oil_deposit_and_push(0) 오류: ${rc}`);
        return rc;
      });
    },
    oilPushWindow: (w, hPx, height, base, wet, cr, cg, cb, amount, dirX, dirY, mixing) => {
      runOilMutation(w, hPx, height, base, wet, cr, cg, cb, (n, [hP, bP, wP, rP, gP, blP], allocF32, _z, allocRawBytes) => {
        const dirPtr = allocRawBytes(n * 2, false);
        if (dirPtr > 0) {
          const dirView = new Uint8Array(memory.buffer, dirPtr, n * 2);
          dirView.set(new Uint8Array(dirX.buffer, dirX.byteOffset, n), 0);
          dirView.set(new Uint8Array(dirY.buffer, dirY.byteOffset, n), n);
        }
        const rc = fnOilOp(1, w >>> 0, hPx >>> 0, ptrArg(hP), ptrArg(bP), ptrArg(wP), ptrArg(rP), ptrArg(gP), ptrArg(blP), ptrArg(allocF32(amount.subarray(0, n))), ptrArg(dirPtr), ptrArg(allocF32([mixing])));
        if (rc < 0) throw new Error(`wasm_impasto_oil_deposit_and_push(1) 오류: ${rc}`);
        return rc;
      });
    },
    oilScrapePaletteKnife: (w, hPx, height, base, wet, cr, cg, cb, params7) => {
      runOilMutation(w, hPx, height, base, wet, cr, cg, cb, (_n, [hP, bP, wP, rP, gP, blP], allocF32) => {
        const rc = fnOilOp(2, w >>> 0, hPx >>> 0, ptrArg(hP), ptrArg(bP), ptrArg(wP), ptrArg(rP), ptrArg(gP), ptrArg(blP), ptrArg(0), ptrArg(0), ptrArg(allocF32(params7)));
        if (rc < 0) throw new Error(`wasm_impasto_oil_deposit_and_push(2) 오류: ${rc}`);
        return rc;
      });
    },
    oilStepBinghamLeveling: (w, hPx, height, base, wet, cr, cg, cb, params4) =>
      runOilMutation(w, hPx, height, base, wet, cr, cg, cb, (_n, [hP, bP, wP, rP, gP, blP], allocF32, zeroF32) => {
        const outP = zeroF32(1);
        const rc = fnBingham(0, w >>> 0, hPx >>> 0, ptrArg(hP), ptrArg(bP), ptrArg(wP), ptrArg(rP), ptrArg(gP), ptrArg(blP), ptrArg(allocF32(params4)), ptrArg(outP));
        if (rc < 0) throw new Error(`wasm_impasto_bingham_and_normals(0) 오류: ${rc}`);
        return new Float32Array(memory.buffer, outP, 1)[0] ?? 0;
      }),
    oilComputeReliefNormals: (w, hPx, height, reliefScale) =>
      withScope((allocF32, zeroF32) => {
        const n = w * hPx;
        const outP = zeroF32(n * 3);
        const rc = fnBingham(1, w >>> 0, hPx >>> 0, ptrArg(allocF32(height.subarray(0, n))), ptrArg(0), ptrArg(0), ptrArg(0), ptrArg(0), ptrArg(0), ptrArg(allocF32([reliefScale])), ptrArg(outP));
        if (rc < 0) throw new Error(`wasm_impasto_bingham_and_normals(1) 오류: ${rc}`);
        return new Float32Array(memory.buffer, outP, n * 3).slice();
      }),
    projectWorldPointScreen: (worldPos, camera14) => {
      const o = suite.naturalMedia.projectWorldPointsScreen(worldPos, camera14);
      return [o[0] ?? 0, o[1] ?? 0, o[2] ?? 0.1, o[3] ?? 0];
    },
    evaluateLinkedInkBatch: (triangles9, anchors8, camera16) =>
      suite.naturalMedia.evaluateLinkedInkBarycentric(triangles9, anchors8, camera16),
    dispose() {
      disposed = true;
      if (!slabBusy) freeSlab();
      if (getStudioBrushNaturalMediaWasm64() === adapter) registerStudioBrushNaturalMediaWasm64(null);
    },
  };
  return adapter;
}

function adaptAndRegisterSingleSuiteInstance(suite: StudioWasm64ExtendedSuiteRuntime): void {
  if (
    bootstrappedSuiteRef === suite &&
    getStudioBrushWasm64Accelerator() !== null &&
    getStudioBrushNaturalMediaWasm64() !== null
  ) {
    return;
  }
  ownedBrushAccel?.dispose?.();
  ownedBrushAccel = null;
  ownedNaturalMedia?.dispose?.();
  ownedNaturalMedia = null;

  const rawExports = suite.getRawExports?.();
  if (!rawExports) throw new Error("단일 확장 스위트 인스턴스에서 rawExports를 가져올 수 없어요");
  const meta = suite.getMetadata();
  ownedBrushAccel = createStudioBrushWasm64AcceleratorFromExports(rawExports, {
    autoRegister: true,
    isMemory64: meta.memory64Active,
  });
  ownedNaturalMedia = createNaturalMediaAdapterFromSuite(suite, rawExports, meta.memory64Active);
  registerStudioBrushNaturalMediaWasm64(ownedNaturalMedia);
  bootstrappedSuiteRef = suite;
}

function buildBootstrapResult(): StudioWasm64BootstrapResult {
  const telemetry = getStudioWasmDrawingToolsTelemetry();
  const rawExports = getLoadedStudioWasmSuiteRuntime()?.getRawExports?.();
  return Object.freeze({
    ready: telemetry.wasmReady,
    addressBits: telemetry.addressBits,
    memory64Active: telemetry.memory64Active,
    resolvedUrl: telemetry.resolvedUrl,
    wasmByteLength: telemetry.wasmByteLength,
    drawingToolsTelemetry: telemetry,
    brushAcceleratorActive: getStudioBrushWasm64Accelerator() !== null,
    naturalMediaActive: getStudioBrushNaturalMediaWasm64() !== null,
    fastKernelsActive: (getCachedFastKernelsExtRuntimeSlot()?.backend ?? "js") !== "js",
    workflowBrushKernelsActive: getStudioBrushWorkflowWasm64() !== null,
    sharedLinearMemory: rawExports && rawExports.memory instanceof WebAssembly.Memory ? rawExports.memory : null,
    fallbackReason: telemetry.fallbackReason,
  });
}

/** 단일 `memory64`(미지원 시 `wasm32`) 확장 스위트 인스턴스를 1회 로드하고 3대 브리지에 동시 등록한다. */
export async function ensureStudioWasm64SuiteBootstrapped(
  options?: LoadStudioWasm64ExtendedSuiteOptions,
): Promise<StudioWasm64BootstrapResult> {
  const hasExplicit = options !== undefined && Object.keys(options).length > 0;
  if (!hasExplicit) {
    const current = getLoadedStudioWasmSuiteRuntime();
    if (current && bootstrappedSuiteRef === current && getStudioBrushWasm64Accelerator() && getStudioBrushNaturalMediaWasm64()) {
      return buildBootstrapResult();
    }
    if (inflightBootstrapPromise) return inflightBootstrapPromise;
  }
  const task = Promise.all([
    warmStudioWasmDrawingToolsRuntime(options),
    ensureFastKernelsWarmed(options),
    ensureBrushWorkflowKernelsWarmed(options),
    ensureCumulativeBakeWarmed(),
    ensureWorkerPipelineWarmed(options),
  ])
    .then(() => {
      const suite = getLoadedStudioWasmSuiteRuntime();
      if (suite) {
        setCachedExtendedSuiteRuntimeSlot(suite);
        adaptAndRegisterSingleSuiteInstance(suite);
      }
      return buildBootstrapResult();
    })
    .finally(() => { if (inflightBootstrapPromise === task) inflightBootstrapPromise = null; });
  if (!hasExplicit || !inflightBootstrapPromise) inflightBootstrapPromise = task;
  return task;
}

/** 이미 확보된 `.wasm` 바이트로 3대 브리지(drawing-tools · brush · natural-media)를 즉시 동시 장착한다. */
export async function attachStudioWasmSuiteAcceleratorFromBytes(
  wasmBytes: Uint8Array | ArrayBuffer,
  options?: { readonly wasmUrl?: string; readonly cpuTierHint?: Wasm64ExecutableTier },
): Promise<StudioWasm64BootstrapResult> {
  await attachStudioWasmDrawingToolsFromBytes(wasmBytes, options);
  const suite = getLoadedStudioWasmSuiteRuntime();
  if (suite) {
    setCachedExtendedSuiteRuntimeSlot(suite);
    adaptAndRegisterSingleSuiteInstance(suite);
  }
  return buildBootstrapResult();
}

/** 이미 확보된 `studio-wasm64-fast-kernels` `.wasm` 바이트를 즉시 장착한다. */
export async function attachStudioWasmFastKernelsFromBytes(
  wasmBytes: Uint8Array | ArrayBuffer,
  options?: { readonly resolvedUrl?: string | null },
): Promise<StudioWasm64BootstrapResult> {
  const mod = await import("./wasm64-fast-kernels-ext-loader");
  await mod.createFastKernelsExtFromBytes(wasmBytes, {
    resolvedUrl: options?.resolvedUrl ?? null,
    registerCache: true,
    registerDenoiseAccelerator: true,
  });
  return buildBootstrapResult();
}

/** 테스트 격리용 부트스트랩 및 3대 브리지 전역 상태 초기화. */
export function resetStudioWasm64SuiteBootstrapForTests(): void {
  ownedBrushAccel?.dispose?.();
  ownedBrushAccel = null;
  ownedNaturalMedia?.dispose?.();
  ownedNaturalMedia = null;
  ownedCumulativeBake?.dispose?.();
  ownedCumulativeBake = null;
  registerStudioBrushWasm64Accelerator(null);
  registerStudioBrushNaturalMediaWasm64(null);
  registerStudioBrushWorkflowWasm64(null);
  bootstrappedSuiteRef = null;
  inflightBootstrapPromise = null;
  setCachedExtendedSuiteRuntimeSlot(null);
  getCachedFastKernelsExtRuntimeSlot()?.dispose();
  setCachedFastKernelsExtRuntimeSlot(null);
  resetStudioWasmDrawingToolsBridge();
}
