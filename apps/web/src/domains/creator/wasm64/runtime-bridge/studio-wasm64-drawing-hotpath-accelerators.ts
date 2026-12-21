/**
 * 드로잉 핫패스 커널의 동기식 WASM 가속 브리지.
 *
 * 캐시된 Fast-Kernels 런타임이 준비된 경우에만 호출하고, 미예열·예외·구버전 바이너리에서는
 * `null`을 돌려 호출자가 기존 TypeScript 경로로 안전하게 폴백하게 한다.
 */

import {
  getCachedFastKernelsExtRuntimeSlot,
  requestFastKernelsPrewarmAsync,
} from "./wasm64-cached-runtime-slots";

type RawWasmFn = (...args: (number | bigint)[]) => number | bigint;

const LUMINOUS_QUAD_FLOATS = 8;
const LUMINOUS_ROUND_CAP_FLOATS = 48;
const LUMINOUS_ROUND_STEPS = 24;

interface ReadyHotpathExports {
  readonly memory: WebAssembly.Memory;
  readonly memory64Active: boolean;
  readonly wasmAlloc: (byteLen: number) => number;
  readonly wasmFree: (ptr: number, byteLen: number) => void;
  readonly callI32: (name: string, ...args: (number | bigint)[]) => number;
  readonly ptrArg: (ptr: number) => number | bigint;
}

let prewarmRequestedOnce = false;

export function isWasmHotpathAcceleratorReady(): boolean {
  const runtime = getCachedFastKernelsExtRuntimeSlot();
  if (!runtime || runtime.backend === "js") {
    if (!prewarmRequestedOnce) {
      prewarmRequestedOnce = true;
      requestFastKernelsPrewarmAsync();
    }
    return false;
  }
  const raw = runtime.getRawExports?.();
  return Boolean(
    raw
    && raw.memory instanceof WebAssembly.Memory
    && typeof raw.wasm_alloc === "function"
    && typeof raw.wasm_free === "function",
  );
}

function getReadyHotpathExports(): ReadyHotpathExports | null {
  const runtime = getCachedFastKernelsExtRuntimeSlot();
  if (!runtime || runtime.backend === "js") {
    if (!prewarmRequestedOnce) {
      prewarmRequestedOnce = true;
      requestFastKernelsPrewarmAsync();
    }
    return null;
  }
  const raw = runtime.getRawExports?.();
  if (!raw || !(raw.memory instanceof WebAssembly.Memory)) return null;
  if (typeof raw.wasm_alloc !== "function" || typeof raw.wasm_free !== "function") return null;
  const memory64Active = runtime.memory64Active;
  const ptrArg = (ptr: number): number | bigint => (memory64Active ? BigInt(ptr) : ptr >>> 0);
  const wasmAlloc = (byteLen: number): number => {
    const ptr = Number((raw.wasm_alloc as RawWasmFn)(memory64Active ? BigInt(byteLen) : byteLen >>> 0));
    return Number.isFinite(ptr) ? ptr : 0;
  };
  const wasmFree = (ptr: number, byteLen: number): void => {
    (raw.wasm_free as RawWasmFn)(ptrArg(ptr), memory64Active ? BigInt(byteLen) : byteLen >>> 0);
  };
  const callI32 = (name: string, ...args: (number | bigint)[]): number => {
    const fn = raw[name];
    if (typeof fn !== "function") throw new Error(`${name} export가 없어요.`);
    return Number((fn as RawWasmFn)(...args));
  };
  return { memory: raw.memory, memory64Active, wasmAlloc, wasmFree, callI32, ptrArg };
}

interface ScratchSlot {
  ptr: number;
  capacity: number;
}

const scratchByMemory = new WeakMap<WebAssembly.Memory, ScratchSlot[]>();

function ensureScratch(exports: ReadyHotpathExports, slotIndex: number, minBytes: number): number {
  let slots = scratchByMemory.get(exports.memory);
  if (!slots) {
    slots = [];
    scratchByMemory.set(exports.memory, slots);
  }
  const current = slots[slotIndex] ?? { ptr: 0, capacity: 0 };
  if (current.ptr > 0 && current.capacity >= minBytes) {
    slots[slotIndex] = current;
    return current.ptr;
  }
  if (current.ptr > 0) exports.wasmFree(current.ptr, current.capacity);
  const ptr = exports.wasmAlloc(minBytes);
  if (ptr <= 0) {
    slots[slotIndex] = { ptr: 0, capacity: 0 };
    return 0;
  }
  slots[slotIndex] = { ptr, capacity: minBytes };
  return ptr;
}

function withAllocatedBuffers<T>(
  sizes: readonly number[],
  run: (ptrs: readonly number[], exports: ReadyHotpathExports) => T,
): T | null {
  const exports = getReadyHotpathExports();
  if (!exports) return null;
  const ptrs: number[] = [];
  try {
    for (let index = 0; index < sizes.length; index += 1) {
      const ptr = ensureScratch(exports, index, sizes[index]!);
      if (ptr <= 0) return null;
      ptrs.push(ptr);
    }
    return run(ptrs, exports);
  } catch {
    return null;
  }
}

export function tryWasmLuminousBodyPolygon(
  fromX: number,
  fromY: number,
  fromRadius: number,
  toX: number,
  toY: number,
  toRadius: number,
): readonly number[] | null {
  return withAllocatedBuffers([6 * 4, LUMINOUS_QUAD_FLOATS * 4], (ptrs, exports) => {
    const [inPtr, outPtr] = ptrs;
    new Float32Array(exports.memory.buffer, inPtr!, 6).set([fromX, fromY, fromRadius, toX, toY, toRadius]);
    const emitted = exports.callI32(
      "wasm_fast_luminous_extrude_section_f32",
      exports.ptrArg(inPtr!),
      exports.memory64Active ? BigInt(1) : 1,
      exports.ptrArg(outPtr!),
    );
    if (emitted !== 1) return null;
    return Object.freeze([...new Float32Array(exports.memory.buffer, outPtr!, LUMINOUS_QUAD_FLOATS)]);
  });
}

export function tryWasmLuminousExtrudeSections(
  sections6f32: Float32Array,
): readonly (readonly number[])[] | null {
  if (sections6f32.length === 0 || sections6f32.length % 6 !== 0) return null;
  const sectionCount = sections6f32.length / 6;
  return withAllocatedBuffers([sections6f32.byteLength, sectionCount * LUMINOUS_QUAD_FLOATS * 4], (ptrs, exports) => {
    const [inPtr, outPtr] = ptrs;
    new Float32Array(exports.memory.buffer, inPtr!, sections6f32.length).set(sections6f32);
    const emitted = exports.callI32(
      "wasm_fast_luminous_extrude_section_f32",
      exports.ptrArg(inPtr!),
      exports.memory64Active ? BigInt(sectionCount) : sectionCount,
      exports.ptrArg(outPtr!),
    );
    if (emitted !== sectionCount) return null;
    const quads = new Float32Array(exports.memory.buffer, outPtr!, emitted * LUMINOUS_QUAD_FLOATS);
    const polygons: number[][] = [];
    for (let index = 0; index < emitted; index += 1) {
      polygons.push([...quads.subarray(index * LUMINOUS_QUAD_FLOATS, (index + 1) * LUMINOUS_QUAD_FLOATS)]);
    }
    return Object.freeze(polygons.map((points) => Object.freeze(points)));
  });
}

export function tryWasmLuminousRoundCap(
  centerX: number,
  centerY: number,
  radius: number,
): readonly number[] | null {
  return withAllocatedBuffers([LUMINOUS_ROUND_CAP_FLOATS * 4], (ptrs, exports) => {
    const outPtr = ptrs[0]!;
    const verts = exports.callI32(
      "wasm_fast_luminous_round_cap_f32",
      centerX,
      centerY,
      radius,
      exports.ptrArg(outPtr),
    );
    if (verts !== LUMINOUS_ROUND_STEPS) return null;
    return Object.freeze([...new Float32Array(exports.memory.buffer, outPtr, LUMINOUS_ROUND_CAP_FLOATS)]);
  });
}

export function tryWasmMediaDabModulation(
  mode: number,
  seed: number,
  paperToothThreshold: number,
  bristleRakeCount: number,
  wetEdgeStrength: number,
  reliefLightingStrength: number,
  pressure: number,
  docX: number,
  docY: number,
  localX: number,
  localY: number,
  angleRad: number,
): { readonly coverageScale: number; readonly tintScale: number } | null {
  return withAllocatedBuffers([5 * 4, 2 * 4], (ptrs, exports) => {
    const [inPtr, outPtr] = ptrs;
    new Float32Array(exports.memory.buffer, inPtr!, 5).set([docX, docY, localX, localY, angleRad]);
    const processed = exports.callI32(
      "wasm_fast_media_dab_modulate_batch_f32",
      mode >>> 0,
      seed >>> 0,
      paperToothThreshold,
      bristleRakeCount,
      wetEdgeStrength,
      reliefLightingStrength,
      pressure,
      exports.ptrArg(inPtr!),
      exports.memory64Active ? BigInt(1) : 1,
      exports.ptrArg(outPtr!),
    );
    if (processed !== 1) return null;
    const out = new Float32Array(exports.memory.buffer, outPtr!, 2);
    return { coverageScale: out[0]!, tintScale: out[1]! };
  });
}

export function tryWasmMediaDabModulationBatch(
  mode: number,
  seed: number,
  paperToothThreshold: number,
  bristleRakeCount: number,
  wetEdgeStrength: number,
  reliefLightingStrength: number,
  pressure: number,
  inputs5f32: Float32Array,
): Float32Array | null {
  if (inputs5f32.length === 0 || inputs5f32.length % 5 !== 0) return null;
  const sampleCount = inputs5f32.length / 5;
  return withAllocatedBuffers([inputs5f32.byteLength, sampleCount * 2 * 4], (ptrs, exports) => {
    const [inPtr, outPtr] = ptrs;
    new Float32Array(exports.memory.buffer, inPtr!, inputs5f32.length).set(inputs5f32);
    const processed = exports.callI32(
      "wasm_fast_media_dab_modulate_batch_f32",
      mode >>> 0,
      seed >>> 0,
      paperToothThreshold,
      bristleRakeCount,
      wetEdgeStrength,
      reliefLightingStrength,
      pressure,
      exports.ptrArg(inPtr!),
      exports.memory64Active ? BigInt(sampleCount) : sampleCount,
      exports.ptrArg(outPtr!),
    );
    if (processed !== sampleCount) return null;
    return new Float32Array(exports.memory.buffer, outPtr!, sampleCount * 2).slice();
  });
}

export function tryWasmKm16PigmentMix(
  r1: number,
  g1: number,
  b1: number,
  r2: number,
  g2: number,
  b2: number,
  ratio: number,
): readonly [number, number, number] | null {
  const batched = tryWasmKm16PigmentMixBatch(Float64Array.of(r1, g1, b1, r2, g2, b2, ratio));
  if (!batched || batched.length !== 3) return null;
  return [batched[0]!, batched[1]!, batched[2]!];
}

export function tryWasmKm16PigmentMixBatch(inputs7f64: Float64Array): Float64Array | null {
  if (inputs7f64.length === 0 || inputs7f64.length % 7 !== 0) return null;
  const sampleCount = inputs7f64.length / 7;
  return withAllocatedBuffers([inputs7f64.byteLength, sampleCount * 3 * 8], (ptrs, exports) => {
    const [inPtr, outPtr] = ptrs;
    new Float64Array(exports.memory.buffer, inPtr!, inputs7f64.length).set(inputs7f64);
    const processed = exports.callI32(
      "wasm_fast_km16_mix_batch_f64",
      exports.ptrArg(inPtr!),
      exports.memory64Active ? BigInt(sampleCount) : sampleCount,
      exports.ptrArg(outPtr!),
    );
    if (processed !== sampleCount) return null;
    return new Float64Array(exports.memory.buffer, outPtr!, sampleCount * 3).slice();
  });
}

export function tryWasmOilBandRuns(
  loads: Float32Array,
  widths: Float32Array,
  loadBands: number,
  dryLiftoff: number,
  hysteresis: number,
): { readonly bands: Int8Array; readonly buckets: Int8Array } | null {
  const count = loads.length;
  if (count === 0 || widths.length !== count) return null;
  return withAllocatedBuffers([count * 4, count * 4, count, count], (ptrs, exports) => {
    const [loadPtr, widthPtr, bandPtr, bucketPtr] = ptrs;
    new Float32Array(exports.memory.buffer, loadPtr!, count).set(loads);
    new Float32Array(exports.memory.buffer, widthPtr!, count).set(widths);
    const active = exports.callI32(
      "wasm_fast_oil_band_runs_i8",
      exports.ptrArg(loadPtr!),
      exports.ptrArg(widthPtr!),
      exports.memory64Active ? BigInt(count) : count,
      loadBands,
      dryLiftoff,
      hysteresis,
      exports.ptrArg(bandPtr!),
      exports.ptrArg(bucketPtr!),
    );
    if (active < 0) return null;
    return {
      bands: new Int8Array(exports.memory.buffer, bandPtr!, count).slice(),
      buckets: new Int8Array(exports.memory.buffer, bucketPtr!, count).slice(),
    };
  });
}
