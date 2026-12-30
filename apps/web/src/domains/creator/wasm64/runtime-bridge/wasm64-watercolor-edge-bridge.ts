/**
 * 선명 수채 경계(`wasm_vivid_watercolor_edge_rgba_inplace`) 동기식 WASM64/WASM32 SIMD128 브리지.
 *
 * - `wasm64-cached-runtime-slots`만 참조해 Studio 초기 진입 그래프(`check:studio-eager-graph`)를 키우지 않는다.
 * - `wasm64-fast-kernels-ext-loader.ts`(713줄 / 720줄 테스트 상한)를 건드리지 않는 얇은 형제 브리지다.
 * - ADR-0018 원칙: 호출 전 런타임 준비 상태·export 존재·치수만 검사해 미준비 시 `null`을 돌려준다.
 *   WASM 레인이 선택된 뒤 발생하는 할당 실패·정렬 오류·음수 커널 오류 코드는 조용히 삼키지 않고 예외로 드러낸다.
 */

import {
  getCachedFastKernelsExtRuntimeSlot,
  onFastKernelsRawExportsDisposed,
  requestFastKernelsPrewarmAsync,
} from "./wasm64-cached-runtime-slots";

export interface WasmVividWatercolorEdgeStats {
  readonly vividEdgePixelCount: number;
  readonly edgeToInteriorContrastRatio: number;
}

type RawWasmFn = (...args: (number | bigint)[]) => number | bigint;

interface ScratchSlot {
  ptr: number;
  capacity: number;
}

interface WatercolorEdgeScratchState {
  readonly memory: WebAssembly.Memory;
  readonly memory64Active: boolean;
  readonly raw: Record<string, unknown>;
  readonly wasmAlloc: RawWasmFn;
  readonly wasmFree: RawWasmFn;
  readonly kernelFn: RawWasmFn;
  rgbaSlot: ScratchSlot;
  statSlot: ScratchSlot;
  cachedBuffer: ArrayBufferLike | null;
  u8: Uint8Array | null;
  f32: Float32Array | null;
}

const STAT_SLOT_BYTES = 16;
const MAX_U32 = 0xffff_ffff;
const stateByRawExports = new WeakMap<object, WatercolorEdgeScratchState>();

function ptrArgOf(state: WatercolorEdgeScratchState, ptr: number): number | bigint {
  return state.memory64Active ? BigInt(ptr) : ptr >>> 0;
}

function sizeArgOf(state: WatercolorEdgeScratchState, byteLen: number): number | bigint {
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

function syncViews(state: WatercolorEdgeScratchState): { u8: Uint8Array; f32: Float32Array } {
  const buf = state.memory.buffer;
  if (buf !== state.cachedBuffer || !state.u8 || !state.f32) {
    state.cachedBuffer = buf;
    state.u8 = new Uint8Array(buf);
    state.f32 = new Float32Array(buf);
  }
  return { u8: state.u8, f32: state.f32 };
}

function freeSlot(state: WatercolorEdgeScratchState, slot: ScratchSlot): void {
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

function releaseState(state: WatercolorEdgeScratchState): void {
  freeSlot(state, state.rgbaSlot);
  freeSlot(state, state.statSlot);
  state.cachedBuffer = null;
  state.u8 = null;
  state.f32 = null;
  if (stateByRawExports.get(state.raw) === state) stateByRawExports.delete(state.raw);
}

/** 활성(또는 지정한) fast-kernels raw exports에 묶인 수채 경계 스크래치 슬롯을 해제한다. */
export function releaseWasmWatercolorEdgeScratch(rawExports?: Record<string, unknown> | null): void {
  const target = rawExports ?? getCachedFastKernelsExtRuntimeSlot()?.getRawExports?.();
  if (!target) return;
  const state = stateByRawExports.get(target);
  if (state) releaseState(state);
}

function getReadyState(): WatercolorEdgeScratchState | null {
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
    || typeof raw.wasm_vivid_watercolor_edge_rgba_inplace !== "function"
  ) {
    return null;
  }
  let state = stateByRawExports.get(raw);
  if (
    !state
    || state.memory !== raw.memory
    || state.memory64Active !== runtime.memory64Active
    || state.kernelFn !== raw.wasm_vivid_watercolor_edge_rgba_inplace
  ) {
    if (state) releaseState(state);
    const created: WatercolorEdgeScratchState = {
      memory: raw.memory,
      memory64Active: runtime.memory64Active,
      raw,
      wasmAlloc: raw.wasm_alloc as RawWasmFn,
      wasmFree: raw.wasm_free as RawWasmFn,
      kernelFn: raw.wasm_vivid_watercolor_edge_rgba_inplace as RawWasmFn,
      rgbaSlot: { ptr: 0, capacity: 0 },
      statSlot: { ptr: 0, capacity: 0 },
      cachedBuffer: null,
      u8: null,
      f32: null,
    };
    state = created;
    stateByRawExports.set(raw, created);
    onFastKernelsRawExportsDisposed(raw, () => {
      if (stateByRawExports.get(raw) === created) releaseState(created);
    });
  }
  return state;
}

function ensureSlot(state: WatercolorEdgeScratchState, slot: ScratchSlot, minBytes: number, label: string): number {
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
    throw new Error(`WASM 수채 경계(${label}) 선형 메모리 할당 실패 (${String(required)} B)`);
  }
  slot.ptr = ptr;
  slot.capacity = required;
  return ptr;
}

/**
 * `srcRgba`를 선형 메모리로 1회 복사해 `wasm_vivid_watercolor_edge_rgba_inplace`를 실행하고
 * 결과를 `dstRgba`에 기록한다(`srcRgba === dstRgba`이면 JS 쪽 추가 복제 없이 제자리 처리).
 *
 * 미예열·JS 백엔드·export 부재·비정상 입력에서는 `null`을 반환해 호출자가 JS 참조 경로를 타게 하며,
 * WASM 커널 호출 단계의 실패는 예외로 전파한다.
 */
export function tryWasmVividWatercolorEdgeRgba(
  srcRgba: Uint8Array | Uint8ClampedArray,
  dstRgba: Uint8Array | Uint8ClampedArray,
  width: number,
  height: number,
  strength01: number,
  chromaBoost01: number,
  interiorClarify01: number,
): WasmVividWatercolorEdgeStats | null {
  if (
    !Number.isInteger(width)
    || !Number.isInteger(height)
    || width < 3
    || height < 3
    || width > MAX_U32
    || height > MAX_U32
  ) {
    return null;
  }
  const pixelCount = width * height;
  if (!Number.isSafeInteger(pixelCount)) return null;
  const byteLen = pixelCount * 4;
  if (!Number.isSafeInteger(byteLen) || srcRgba.length < byteLen || dstRgba.length < byteLen) {
    return null;
  }
  const state = getReadyState();
  if (!state) return null;
  if (!state.memory64Active && byteLen > MAX_U32) return null;

  const rgbaPtr = ensureSlot(state, state.rgbaSlot, byteLen, "rgba");
  const statPtr = ensureSlot(state, state.statSlot, STAT_SLOT_BYTES, "contrast");
  if (statPtr % 4 !== 0) {
    throw new Error(`WASM 수채 경계 대비 출력 포인터가 4바이트 정렬되지 않았어요: ${String(statPtr)}`);
  }
  const statIndex = statPtr / 4;

  let views = syncViews(state);
  views.u8.set(srcRgba.length === byteLen ? srcRgba : srcRgba.subarray(0, byteLen), rgbaPtr);
  views.f32[statIndex] = 1;

  const edgeCount = Number(
    state.kernelFn(
      ptrArgOf(state, rgbaPtr),
      width >>> 0,
      height >>> 0,
      strength01,
      chromaBoost01,
      interiorClarify01,
      ptrArgOf(state, statPtr),
    ),
  );
  if (!Number.isInteger(edgeCount) || edgeCount < 0) {
    throw new Error(`WASM 커널(wasm_vivid_watercolor_edge_rgba_inplace) 오류 코드 반환: ${String(edgeCount)}`);
  }

  views = syncViews(state);
  dstRgba.set(views.u8.subarray(rgbaPtr, rgbaPtr + byteLen), 0);
  const contrast = views.f32[statIndex] ?? 1;
  return {
    vividEdgePixelCount: edgeCount,
    edgeToInteriorContrastRatio: Number.isFinite(contrast) ? contrast : 1,
  };
}

/** `rgba` 버퍼를 JS 복제 없이 제자리에서 선명 수채 경계 WASM SIMD 커널로 갱신한다. */
export function tryWasmVividWatercolorEdgeRgbaInplace(
  rgba: Uint8Array | Uint8ClampedArray,
  width: number,
  height: number,
  strength01: number,
  chromaBoost01: number,
  interiorClarify01: number,
): WasmVividWatercolorEdgeStats | null {
  return tryWasmVividWatercolorEdgeRgba(
    rgba,
    rgba,
    width,
    height,
    strength01,
    chromaBoost01,
    interiorClarify01,
  );
}
