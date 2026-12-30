/**
 * Glow/Soft-Glow 융합 블러+LUT(`wasm_glow_bloom_alpha_blur_lut_rgba`) 동기식 WASM64/WASM32 SIMD128 브리지.
 *
 * - `wasm64-cached-runtime-slots`만 참조해 Studio 초기 진입 그래프(`check:studio-eager-graph`)를 키우지 않는다.
 * - `wasm64-fast-kernels-ext-loader.ts`(713/720줄 상한)를 수정하지 않는 얇은 형제 브리지다.
 * - ADR-0018 원칙: 미예열·JS 백엔드·export 부재·비정상 치수만 사전 `null`을 반환한다.
 *   WASM 레인이 선택된 뒤 발생한 할당 실패·음수 커널 오류 코드는 예외로 전파한다.
 */

import {
  getCachedFastKernelsExtRuntimeSlot,
  onFastKernelsRawExportsDisposed,
  requestFastKernelsPrewarmAsync,
} from "../wasm64/runtime-bridge/wasm64-cached-runtime-slots";

type RawWasmFn = (...args: (number | bigint)[]) => number | bigint;

interface ScratchSlot {
  ptr: number;
  capacity: number;
}

interface GlowBloomScratchState {
  readonly memory: WebAssembly.Memory;
  readonly memory64Active: boolean;
  readonly raw: Record<string, unknown>;
  readonly wasmAlloc: RawWasmFn;
  readonly wasmFree: RawWasmFn;
  readonly kernelFn: RawWasmFn;
  rgbaSlot: ScratchSlot;
  lutSlot: ScratchSlot;
  scratchSlot: ScratchSlot;
  cachedBuffer: ArrayBufferLike | null;
  u8: Uint8Array | null;
}

const MAX_U32 = 0xffff_ffff;
const MAX_EDGE_PX = 16_384;
const MAX_BLUR_SIGMA = 16_384;
const HIGH_WATER_SCRATCH_BYTES = 4 * 1024 * 1024;
const LUT_BYTES = 256;
const stateByRawExports = new WeakMap<object, GlowBloomScratchState>();

function ptrArgOf(state: GlowBloomScratchState, ptr: number): number | bigint {
  return state.memory64Active ? BigInt(ptr) : ptr >>> 0;
}

function sizeArgOf(state: GlowBloomScratchState, byteLen: number): number | bigint {
  return state.memory64Active ? BigInt(byteLen) : byteLen >>> 0;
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

function syncU8(state: GlowBloomScratchState): Uint8Array {
  const buf = state.memory.buffer;
  if (buf !== state.cachedBuffer || !state.u8) {
    state.cachedBuffer = buf;
    state.u8 = new Uint8Array(buf);
  }
  return state.u8;
}

function freeSlot(state: GlowBloomScratchState, slot: ScratchSlot): void {
  if (slot.ptr > 0 && slot.capacity > 0) {
    try {
      state.wasmFree(ptrArgOf(state, slot.ptr), sizeArgOf(state, slot.capacity));
    } catch {
      /* ignore cleanup error during runtime teardown */
    }
  }
  slot.ptr = 0;
  slot.capacity = 0;
}

function releaseState(state: GlowBloomScratchState): void {
  freeSlot(state, state.rgbaSlot);
  freeSlot(state, state.lutSlot);
  freeSlot(state, state.scratchSlot);
  state.cachedBuffer = null;
  state.u8 = null;
  if (stateByRawExports.get(state.raw) === state) stateByRawExports.delete(state.raw);
}

/** 활성(또는 지정한) fast-kernels raw exports에 묶인 Glow Bloom 스크래치 슬롯을 해제한다. */
export function releaseWasmGlowBloomScratch(rawExports?: Record<string, unknown> | null): void {
  const target = rawExports ?? getCachedFastKernelsExtRuntimeSlot()?.getRawExports?.();
  if (!target) return;
  const state = stateByRawExports.get(target);
  if (state) releaseState(state);
}

function getReadyState(): GlowBloomScratchState | null {
  const runtime = getCachedFastKernelsExtRuntimeSlot();
  if (!runtime || runtime.backend === "js") {
    requestFastKernelsPrewarmAsync();
    return null;
  }
  const raw = runtime.getRawExports?.();
  if (
    !raw
    || !(raw.memory instanceof WebAssembly.Memory)
    || typeof raw.wasm_alloc !== "function"
    || typeof raw.wasm_free !== "function"
    || typeof raw.wasm_glow_bloom_alpha_blur_lut_rgba !== "function"
  ) {
    return null;
  }
  let state = stateByRawExports.get(raw);
  if (
    !state
    || state.memory !== raw.memory
    || state.memory64Active !== runtime.memory64Active
    || state.kernelFn !== raw.wasm_glow_bloom_alpha_blur_lut_rgba
  ) {
    if (state) releaseState(state);
    const created: GlowBloomScratchState = {
      memory: raw.memory,
      memory64Active: runtime.memory64Active,
      raw,
      wasmAlloc: raw.wasm_alloc as RawWasmFn,
      wasmFree: raw.wasm_free as RawWasmFn,
      kernelFn: raw.wasm_glow_bloom_alpha_blur_lut_rgba as RawWasmFn,
      rgbaSlot: { ptr: 0, capacity: 0 },
      lutSlot: { ptr: 0, capacity: 0 },
      scratchSlot: { ptr: 0, capacity: 0 },
      cachedBuffer: null,
      u8: null,
    };
    state = created;
    stateByRawExports.set(raw, created);
    onFastKernelsRawExportsDisposed(raw, () => {
      if (stateByRawExports.get(raw) === created) releaseState(created);
    });
  }
  return state;
}

function ensureSlot(state: GlowBloomScratchState, slot: ScratchSlot, minBytes: number, label: string): number {
  const required = Math.max(16, minBytes);
  if (slot.ptr > 0 && slot.capacity >= required) return slot.ptr;
  if (slot.ptr > 0 && slot.capacity > 0) {
    state.wasmFree(ptrArgOf(state, slot.ptr), sizeArgOf(state, slot.capacity));
    slot.ptr = 0;
    slot.capacity = 0;
  }
  const ptr = normalizeAllocatedPtr(
    state.memory64Active,
    state.wasmAlloc(sizeArgOf(state, required)),
  );
  if (ptr <= 0) {
    throw new Error(`WASM Glow Bloom(${label}) 선형 메모리 할당 실패 (${String(required)} B)`);
  }
  slot.ptr = ptr;
  slot.capacity = required;
  return ptr;
}

/**
 * `maskRgba`에서 알파를 추출해 3패스 분리형 박스 블러 + 256-엔트리 LUT 매핑 + 외곽 1px 투명화를
 * 단일 WASM 호출로 수행하고 결과를 `outRgba`에 기록한다.
 */
export function tryWasmGlowBloomAlphaBlurLutRgba(
  maskRgba: Uint8Array | Uint8ClampedArray,
  outRgba: Uint8Array | Uint8ClampedArray,
  alphaLut: Uint8Array,
  width: number,
  height: number,
  sigma: number,
  cr: number,
  cg: number,
  cb: number,
  ca: number,
): number | null {
  if (
    !Number.isInteger(width)
    || !Number.isInteger(height)
    || width <= 0
    || height <= 0
    || width > MAX_EDGE_PX
    || height > MAX_EDGE_PX
    || !Number.isFinite(sigma)
    || sigma > MAX_BLUR_SIGMA
    || !Number.isFinite(ca)
    || alphaLut.length < LUT_BYTES
  ) {
    return null;
  }
  const pixelCount = width * height;
  if (!Number.isSafeInteger(pixelCount)) return null;
  const byteLen = pixelCount * 4;
  const scratchBytes = pixelCount * 2;
  if (
    !Number.isSafeInteger(byteLen)
    || maskRgba.length < byteLen
    || outRgba.length < byteLen
  ) {
    return null;
  }
  const state = getReadyState();
  if (!state) return null;
  if (!state.memory64Active && (byteLen > MAX_U32 || scratchBytes > MAX_U32)) return null;

  const rgbaPtr = ensureSlot(state, state.rgbaSlot, byteLen, "rgba");
  const lutPtr = ensureSlot(state, state.lutSlot, LUT_BYTES, "lut");
  const scratchPtr = ensureSlot(state, state.scratchSlot, scratchBytes, "scratch");
  try {
    let u8 = syncU8(state);
    u8.set(maskRgba.length === byteLen ? maskRgba : maskRgba.subarray(0, byteLen), rgbaPtr);
    u8.set(alphaLut.length === LUT_BYTES ? alphaLut : alphaLut.subarray(0, LUT_BYTES), lutPtr);
    const inkRgb = ((cr & 0xff) | ((cg & 0xff) << 8) | ((cb & 0xff) << 16)) >>> 0;

    const processed = Number(
      state.kernelFn(
        ptrArgOf(state, rgbaPtr),
        ptrArgOf(state, rgbaPtr),
        ptrArgOf(state, lutPtr),
        ptrArgOf(state, scratchPtr),
        width >>> 0,
        height >>> 0,
        sigma,
        inkRgb,
        ca,
      ),
    );
    if (!Number.isInteger(processed) || processed < 0) {
      throw new Error(`WASM 커널(wasm_glow_bloom_alpha_blur_lut_rgba) 오류 코드 반환: ${String(processed)}`);
    }

    u8 = syncU8(state);
    outRgba.set(u8.subarray(rgbaPtr, rgbaPtr + byteLen), 0);
    return processed;
  } finally {
    if (state.rgbaSlot.capacity + state.scratchSlot.capacity > HIGH_WATER_SCRATCH_BYTES) {
      freeSlot(state, state.rgbaSlot);
      freeSlot(state, state.scratchSlot);
    }
  }
}
