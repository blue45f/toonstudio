/**
 * 드로잉 핫패스 커널의 동기식 WASM 가속 브리지.
 *
 * 캐시된 Fast-Kernels 런타임이 준비된 경우에만 호출하고, 미예열·예외·구버전 바이너리에서는
 * `null`을 돌려 호출자가 기존 TypeScript 경로로 안전하게 폴백하게 한다.
 */

import {
  getCachedFastKernelsExtRuntimeSlot,
  onFastKernelsRawExportsDisposed,
  requestFastKernelsPrewarmAsync,
} from "./wasm64-cached-runtime-slots";

type RawWasmFn = (...args: (number | bigint)[]) => number | bigint;

const LUMINOUS_QUAD_FLOATS = 8;
const LUMINOUS_ROUND_CAP_FLOATS = 48;
const LUMINOUS_ROUND_STEPS = 24;

interface ScratchSlot {
  ptr: number;
  capacity: number;
}

interface HotpathExportsState {
  readonly memory: WebAssembly.Memory;
  readonly memory64Active: boolean;
  readonly raw: Record<string, unknown>;
  readonly wasmAlloc: RawWasmFn;
  readonly wasmFree: RawWasmFn;
  readonly fns: Record<string, RawWasmFn | null>;
  readonly slots: ScratchSlot[];
  cachedBuffer: ArrayBufferLike | null;
  f32: Float32Array | null;
  f64: Float64Array | null;
  i8: Int8Array | null;
}

let prewarmRequestedOnce = false;
const stateByRawExports = new WeakMap<object, HotpathExportsState>();

function ptrArgOf(state: HotpathExportsState, ptr: number): number | bigint {
  return state.memory64Active ? BigInt(ptr) : ptr >>> 0;
}

function sizeArgOf(state: HotpathExportsState, byteLen: number): number | bigint {
  return state.memory64Active ? BigInt(byteLen) : byteLen >>> 0;
}

function syncHotpathBuffer(state: HotpathExportsState): ArrayBufferLike {
  const buf = state.memory.buffer;
  if (buf !== state.cachedBuffer) {
    state.cachedBuffer = buf;
    state.f32 = null;
    state.f64 = null;
    state.i8 = null;
  }
  return buf;
}

function getHotpathF32(state: HotpathExportsState): Float32Array {
  const buf = syncHotpathBuffer(state);
  return (state.f32 ??= new Float32Array(buf));
}

function getHotpathF64(state: HotpathExportsState): Float64Array {
  const buf = syncHotpathBuffer(state);
  return (state.f64 ??= new Float64Array(buf));
}

function getHotpathI8(state: HotpathExportsState): Int8Array {
  const buf = syncHotpathBuffer(state);
  return (state.i8 ??= new Int8Array(buf));
}

function getHotpathFn(state: HotpathExportsState, name: string): RawWasmFn | null {
  let fn = state.fns[name];
  if (fn === undefined) {
    const candidate = state.raw[name];
    fn = typeof candidate === "function" ? (candidate as RawWasmFn) : null;
    state.fns[name] = fn;
  }
  return fn;
}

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

function releaseHotpathState(state: HotpathExportsState): void {
  for (let i = 0; i < state.slots.length; i += 1) {
    const slot = state.slots[i];
    if (slot && slot.ptr > 0 && slot.capacity > 0) {
      try {
        state.wasmFree(ptrArgOf(state, slot.ptr), sizeArgOf(state, slot.capacity));
      } catch {
        /* ignore cleanup error during runtime teardown */
      }
    }
  }
  state.slots.length = 0;
  state.cachedBuffer = null;
  state.f32 = null;
  state.f64 = null;
  state.i8 = null;
  if (stateByRawExports.get(state.raw) === state) stateByRawExports.delete(state.raw);
}

/** Releases cached drawing-hotpath scratch slots owned by a raw exports bag (or active slot). */
export function releaseWasmHotpathAcceleratorScratch(rawExports?: Record<string, unknown> | null): void {
  const target = rawExports ?? getCachedFastKernelsExtRuntimeSlot()?.getRawExports?.();
  if (!target) return;
  const state = stateByRawExports.get(target);
  if (state) releaseHotpathState(state);
}

function normalizeAllocatedPtr(memory64Active: boolean, rawPtr: number | bigint): number {
  if (memory64Active) {
    const ptr = Number(rawPtr);
    return Number.isSafeInteger(ptr) && ptr > 0 ? ptr : 0;
  }
  if (typeof rawPtr === "bigint") {
    const ptr = Number(BigInt.asUintN(32, rawPtr));
    return Number.isSafeInteger(ptr) && ptr > 0 ? ptr : 0;
  }
  if (!Number.isInteger(rawPtr)) return 0;
  const ptr = rawPtr >>> 0;
  return ptr > 0 ? ptr : 0;
}

function getReadyHotpathState(): HotpathExportsState | null {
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
  let state = stateByRawExports.get(raw);
  if (!state || state.memory !== raw.memory || state.memory64Active !== runtime.memory64Active) {
    if (state) releaseHotpathState(state);
    const created: HotpathExportsState = {
      memory: raw.memory,
      memory64Active: runtime.memory64Active,
      raw,
      wasmAlloc: raw.wasm_alloc as RawWasmFn,
      wasmFree: raw.wasm_free as RawWasmFn,
      fns: Object.create(null) as Record<string, RawWasmFn | null>,
      slots: [],
      cachedBuffer: null,
      f32: null,
      f64: null,
      i8: null,
    };
    state = created;
    stateByRawExports.set(raw, created);
    onFastKernelsRawExportsDisposed(raw, () => {
      if (stateByRawExports.get(raw) === created) releaseHotpathState(created);
    });
  }
  return state;
}

function ensureScratch(state: HotpathExportsState, slotIndex: number, minBytes: number): number {
  let current = state.slots[slotIndex];
  if (current && current.ptr > 0 && current.capacity >= minBytes) return current.ptr;
  const prevPtr = current?.ptr ?? 0;
  const prevCap = current?.capacity ?? 0;
  state.slots[slotIndex] = { ptr: 0, capacity: 0 };
  if (prevPtr > 0 && prevCap > 0) {
    state.wasmFree(ptrArgOf(state, prevPtr), sizeArgOf(state, prevCap));
  }
  const ptr = normalizeAllocatedPtr(state.memory64Active, state.wasmAlloc(sizeArgOf(state, minBytes)));
  if (ptr <= 0) return 0;
  current = { ptr, capacity: minBytes };
  state.slots[slotIndex] = current;
  return ptr;
}

export function tryWasmLuminousBodyPolygon(
  fromX: number,
  fromY: number,
  fromRadius: number,
  toX: number,
  toY: number,
  toRadius: number,
): readonly number[] | null {
  const state = getReadyHotpathState();
  if (!state) return null;
  const fn = getHotpathFn(state, "wasm_fast_luminous_extrude_section_f32");
  if (!fn) return null;
  try {
    const inPtr = ensureScratch(state, 0, 6 * 4);
    const outPtr = ensureScratch(state, 1, LUMINOUS_QUAD_FLOATS * 4);
    if (inPtr <= 0 || outPtr <= 0) return null;
    const f32 = getHotpathF32(state);
    const inBase = inPtr / 4;
    f32[inBase] = fromX;
    f32[inBase + 1] = fromY;
    f32[inBase + 2] = fromRadius;
    f32[inBase + 3] = toX;
    f32[inBase + 4] = toY;
    f32[inBase + 5] = toRadius;
    const emitted = Number(fn(ptrArgOf(state, inPtr), sizeArgOf(state, 1), ptrArgOf(state, outPtr)));
    if (emitted !== 1) return null;
    const out = getHotpathF32(state);
    const outBase = outPtr / 4;
    return Object.freeze([
      out[outBase]!, out[outBase + 1]!, out[outBase + 2]!, out[outBase + 3]!,
      out[outBase + 4]!, out[outBase + 5]!, out[outBase + 6]!, out[outBase + 7]!,
    ]);
  } catch {
    return null;
  }
}

export function tryWasmLuminousExtrudeSectionsFlat(
  sections6f32: Float32Array,
  outQuads8f32: Float32Array,
): number {
  if (sections6f32.length === 0 || sections6f32.length % 6 !== 0) return 0;
  const sectionCount = sections6f32.length / 6;
  if (outQuads8f32.length < sectionCount * LUMINOUS_QUAD_FLOATS) return 0;
  const state = getReadyHotpathState();
  if (!state) return 0;
  const fn = getHotpathFn(state, "wasm_fast_luminous_extrude_section_f32");
  if (!fn) return 0;
  try {
    const inPtr = ensureScratch(state, 0, sections6f32.byteLength);
    const outPtr = ensureScratch(state, 1, sectionCount * LUMINOUS_QUAD_FLOATS * 4);
    if (inPtr <= 0 || outPtr <= 0) return 0;
    getHotpathF32(state).set(sections6f32, inPtr / 4);
    const emitted = Number(
      fn(ptrArgOf(state, inPtr), sizeArgOf(state, sectionCount), ptrArgOf(state, outPtr)),
    );
    if (emitted !== sectionCount) return 0;
    const out = getHotpathF32(state);
    const base = outPtr / 4;
    outQuads8f32.set(out.subarray(base, base + emitted * LUMINOUS_QUAD_FLOATS));
    return emitted;
  } catch {
    return 0;
  }
}

export function tryWasmLuminousExtrudeSections(
  sections6f32: Float32Array,
): readonly (readonly number[])[] | null {
  if (sections6f32.length === 0 || sections6f32.length % 6 !== 0) return null;
  const sectionCount = sections6f32.length / 6;
  const flat = new Float32Array(sectionCount * LUMINOUS_QUAD_FLOATS);
  const emitted = tryWasmLuminousExtrudeSectionsFlat(sections6f32, flat);
  if (emitted !== sectionCount) return null;
  const polygons: readonly (readonly number[])[] = new Array(emitted);
  for (let index = 0; index < emitted; index += 1) {
    const o = index * LUMINOUS_QUAD_FLOATS;
    (polygons as (readonly number[])[])[index] = Object.freeze([
      flat[o]!, flat[o + 1]!, flat[o + 2]!, flat[o + 3]!,
      flat[o + 4]!, flat[o + 5]!, flat[o + 6]!, flat[o + 7]!,
    ]);
  }
  return Object.freeze(polygons);
}

export function tryWasmLuminousRoundCap(
  centerX: number,
  centerY: number,
  radius: number,
): readonly number[] | null {
  const state = getReadyHotpathState();
  if (!state) return null;
  const fn = getHotpathFn(state, "wasm_fast_luminous_round_cap_f32");
  if (!fn) return null;
  try {
    const outPtr = ensureScratch(state, 0, LUMINOUS_ROUND_CAP_FLOATS * 4);
    if (outPtr <= 0) return null;
    const verts = Number(fn(centerX, centerY, radius, ptrArgOf(state, outPtr)));
    if (verts !== LUMINOUS_ROUND_STEPS) return null;
    const out = getHotpathF32(state);
    const base = outPtr / 4;
    const result = new Array<number>(LUMINOUS_ROUND_CAP_FLOATS);
    for (let i = 0; i < LUMINOUS_ROUND_CAP_FLOATS; i += 1) result[i] = out[base + i]!;
    return Object.freeze(result);
  } catch {
    return null;
  }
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
  const state = getReadyHotpathState();
  if (!state) return null;
  const fn = getHotpathFn(state, "wasm_fast_media_dab_modulate_batch_f32");
  if (!fn) return null;
  try {
    const inPtr = ensureScratch(state, 0, 5 * 4);
    const outPtr = ensureScratch(state, 1, 2 * 4);
    if (inPtr <= 0 || outPtr <= 0) return null;
    const f32 = getHotpathF32(state);
    const inBase = inPtr / 4;
    f32[inBase] = docX;
    f32[inBase + 1] = docY;
    f32[inBase + 2] = localX;
    f32[inBase + 3] = localY;
    f32[inBase + 4] = angleRad;
    const processed = Number(
      fn(
        mode >>> 0,
        seed >>> 0,
        paperToothThreshold,
        bristleRakeCount,
        wetEdgeStrength,
        reliefLightingStrength,
        pressure,
        ptrArgOf(state, inPtr),
        sizeArgOf(state, 1),
        ptrArgOf(state, outPtr),
      ),
    );
    if (processed !== 1) return null;
    const out = getHotpathF32(state);
    const outBase = outPtr / 4;
    return { coverageScale: out[outBase]!, tintScale: out[outBase + 1]! };
  } catch {
    return null;
  }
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
  const state = getReadyHotpathState();
  if (!state) return null;
  const fn = getHotpathFn(state, "wasm_fast_media_dab_modulate_batch_f32");
  if (!fn) return null;
  const sampleCount = inputs5f32.length / 5;
  try {
    const inPtr = ensureScratch(state, 0, inputs5f32.byteLength);
    const outPtr = ensureScratch(state, 1, sampleCount * 2 * 4);
    if (inPtr <= 0 || outPtr <= 0) return null;
    getHotpathF32(state).set(inputs5f32, inPtr / 4);
    const processed = Number(
      fn(
        mode >>> 0,
        seed >>> 0,
        paperToothThreshold,
        bristleRakeCount,
        wetEdgeStrength,
        reliefLightingStrength,
        pressure,
        ptrArgOf(state, inPtr),
        sizeArgOf(state, sampleCount),
        ptrArgOf(state, outPtr),
      ),
    );
    if (processed !== sampleCount) return null;
    const outBase = outPtr / 4;
    return getHotpathF32(state).slice(outBase, outBase + sampleCount * 2);
  } catch {
    return null;
  }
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
  const state = getReadyHotpathState();
  if (!state) return null;
  const fn = getHotpathFn(state, "wasm_fast_km16_mix_batch_f64");
  if (!fn) return null;
  try {
    const inPtr = ensureScratch(state, 0, 7 * 8);
    const outPtr = ensureScratch(state, 1, 3 * 8);
    if (inPtr <= 0 || outPtr <= 0) return null;
    const f64 = getHotpathF64(state);
    const inBase = inPtr / 8;
    f64[inBase] = r1;
    f64[inBase + 1] = g1;
    f64[inBase + 2] = b1;
    f64[inBase + 3] = r2;
    f64[inBase + 4] = g2;
    f64[inBase + 5] = b2;
    f64[inBase + 6] = ratio;
    const processed = Number(
      fn(ptrArgOf(state, inPtr), sizeArgOf(state, 1), ptrArgOf(state, outPtr)),
    );
    if (processed !== 1) return null;
    const out = getHotpathF64(state);
    const outBase = outPtr / 8;
    return [out[outBase]!, out[outBase + 1]!, out[outBase + 2]!];
  } catch {
    return null;
  }
}

export function tryWasmKm16PigmentMixBatch(inputs7f64: Float64Array): Float64Array | null {
  if (inputs7f64.length === 0 || inputs7f64.length % 7 !== 0) return null;
  const state = getReadyHotpathState();
  if (!state) return null;
  const fn = getHotpathFn(state, "wasm_fast_km16_mix_batch_f64");
  if (!fn) return null;
  const sampleCount = inputs7f64.length / 7;
  try {
    const inPtr = ensureScratch(state, 0, inputs7f64.byteLength);
    const outPtr = ensureScratch(state, 1, sampleCount * 3 * 8);
    if (inPtr <= 0 || outPtr <= 0) return null;
    getHotpathF64(state).set(inputs7f64, inPtr / 8);
    const processed = Number(
      fn(ptrArgOf(state, inPtr), sizeArgOf(state, sampleCount), ptrArgOf(state, outPtr)),
    );
    if (processed !== sampleCount) return null;
    const outBase = outPtr / 8;
    return getHotpathF64(state).slice(outBase, outBase + sampleCount * 3);
  } catch {
    return null;
  }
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
  const state = getReadyHotpathState();
  if (!state) return null;
  const fn = getHotpathFn(state, "wasm_fast_oil_band_runs_i8");
  if (!fn) return null;
  try {
    const loadPtr = ensureScratch(state, 0, count * 4);
    const widthPtr = ensureScratch(state, 1, count * 4);
    const bandPtr = ensureScratch(state, 2, count);
    const bucketPtr = ensureScratch(state, 3, count);
    if (loadPtr <= 0 || widthPtr <= 0 || bandPtr <= 0 || bucketPtr <= 0) return null;
    const f32 = getHotpathF32(state);
    f32.set(loads, loadPtr / 4);
    f32.set(widths, widthPtr / 4);
    const active = Number(
      fn(
        ptrArgOf(state, loadPtr),
        ptrArgOf(state, widthPtr),
        sizeArgOf(state, count),
        loadBands,
        dryLiftoff,
        hysteresis,
        ptrArgOf(state, bandPtr),
        ptrArgOf(state, bucketPtr),
      ),
    );
    if (active < 0) return null;
    const i8 = getHotpathI8(state);
    return {
      bands: i8.slice(bandPtr, bandPtr + count),
      buckets: i8.slice(bucketPtr, bucketPtr + count),
    };
  } catch {
    return null;
  }
}

export function tryWasmOilBandRunsInto(
  loads: Float32Array,
  widths: Float32Array,
  count: number,
  loadBands: number,
  dryLiftoff: number,
  hysteresis: number,
  bandsOut: Int8Array,
  bucketsOut: Int8Array,
): boolean {
  if (
    count <= 0
    || loads.length < count
    || widths.length < count
    || bandsOut.length < count
    || bucketsOut.length < count
  ) {
    return false;
  }
  const state = getReadyHotpathState();
  if (!state) return false;
  const fn = getHotpathFn(state, "wasm_fast_oil_band_runs_i8");
  if (!fn) return false;
  try {
    const loadPtr = ensureScratch(state, 0, count * 4);
    const widthPtr = ensureScratch(state, 1, count * 4);
    const bandPtr = ensureScratch(state, 2, count);
    const bucketPtr = ensureScratch(state, 3, count);
    if (loadPtr <= 0 || widthPtr <= 0 || bandPtr <= 0 || bucketPtr <= 0) return false;
    const f32 = getHotpathF32(state);
    f32.set(loads.length === count ? loads : loads.subarray(0, count), loadPtr / 4);
    f32.set(widths.length === count ? widths : widths.subarray(0, count), widthPtr / 4);
    const active = Number(
      fn(
        ptrArgOf(state, loadPtr),
        ptrArgOf(state, widthPtr),
        sizeArgOf(state, count),
        loadBands,
        dryLiftoff,
        hysteresis,
        ptrArgOf(state, bandPtr),
        ptrArgOf(state, bucketPtr),
      ),
    );
    if (active < 0) return false;
    const i8 = getHotpathI8(state);
    bandsOut.set(i8.subarray(bandPtr, bandPtr + count));
    bucketsOut.set(i8.subarray(bucketPtr, bucketPtr + count));
    return true;
  } catch {
    return false;
  }
}
