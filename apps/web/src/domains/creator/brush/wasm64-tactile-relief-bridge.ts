/**
 * 2.5D 실물 질감 물리 셰이딩(`wasm_apply_tactile_relief_rgba_inplace`) 동기식 WASM64/WASM32 SIMD128 브리지.
 *
 * - `wasm64-cached-runtime-slots`만 참조해 Studio 초기 진입 그래프(`check:studio-eager-graph`)를 키우지 않는다.
 * - `wasm64-fast-kernels-ext-loader.ts`(713/720줄 상한)를 건드리지 않는 얇은 형제 브리지다.
 * - ADR-0018 원칙: 미예열·JS 백엔드·export 부재·비정상 치수만 사전 `null`을 반환한다.
 *   WASM 레인이 선택된 뒤 발생한 할당 실패·정렬 오류·음수 커널 오류 코드는 예외로 전파한다.
 */

import {
  getCachedFastKernelsExtRuntimeSlot,
  onFastKernelsRawExportsDisposed,
  requestFastKernelsPrewarmAsync,
} from "../wasm64/runtime-bridge/wasm64-cached-runtime-slots";

import type { PaperGrainKind } from "./studio-paper-texture";
import type { StudioMetallicFoilId } from "./studio-rebelle-physics-store";

type RawWasmFn = (...args: (number | bigint)[]) => number | bigint;

interface ScratchSlot {
  ptr: number;
  capacity: number;
}

interface TactileReliefScratchState {
  readonly memory: WebAssembly.Memory;
  readonly memory64Active: boolean;
  readonly raw: Record<string, unknown>;
  readonly wasmAlloc: RawWasmFn;
  readonly wasmFree: RawWasmFn;
  readonly kernelFn: RawWasmFn;
  rgbaSlot: ScratchSlot;
  scratchF32Slot: ScratchSlot;
  cachedBuffer: ArrayBufferLike | null;
  u8: Uint8Array | null;
}

const MAX_U32 = 0xffff_ffff;
const HIGH_WATER_SCRATCH_BYTES = 4 * 1024 * 1024;
const stateByRawExports = new WeakMap<object, TactileReliefScratchState>();

const PROFILE_IDS: Readonly<Record<string, number>> = {
  none: 0,
  "impasto-oil": 1,
  "wet-bristle-ink": 2,
  "watercolor-granulation": 3,
  "dry-contact-tooth": 4,
};

const PAPER_KIND_IDS: Readonly<Record<PaperGrainKind, number>> = {
  "marker-pad": 0,
  bristol: 1,
  "manga-paper": 2,
  vellum: 3,
  "hot-press": 4,
  charcoal: 5,
  rough: 6,
  "pastel-board": 7,
  "linen-canvas": 8,
  canvas: 9,
  "rice-paper": 10,
  mulberry: 11,
  washi: 12,
  "sanded-pastel": 13,
  "cotton-rag": 14,
  newsprint: 15,
  kraft: 16,
  "cold-press": 17,
  "watercolor-block": 17,
  "toned-tan": 17,
  "toned-gray": 17,
};

const METALLIC_IDS: Readonly<Record<StudioMetallicFoilId, number>> = {
  none: 0,
  gold: 1,
  silver: 2,
  emerald: 3,
  "rose-gold": 4,
};

export interface WasmTactileReliefParams {
  readonly width: number;
  readonly height: number;
  readonly profile: "impasto-oil" | "wet-bristle-ink" | "watercolor-granulation" | "dry-contact-tooth";
  readonly mode: "sculpted" | "vivid";
  readonly paperKind: PaperGrainKind;
  readonly paperSeed: number;
  readonly metallicPigment: StudioMetallicFoilId;
  readonly worldOriginX: number;
  readonly worldOriginY: number;
  readonly invScale: number;
  readonly lightAzimuthDeg: number;
  readonly lightElevationDeg: number;
  readonly innerX: number;
  readonly innerY: number;
  readonly innerWidth: number;
  readonly innerHeight: number;
}

export function mapTactileProfileToWasmId(profile: string): number {
  return PROFILE_IDS[profile] ?? 0;
}

export function mapPaperGrainKindToWasmId(kind: PaperGrainKind): number {
  return PAPER_KIND_IDS[kind] ?? 17;
}

export function mapMetallicFoilToWasmId(id: StudioMetallicFoilId): number {
  return METALLIC_IDS[id] ?? 0;
}

function ptrArgOf(state: TactileReliefScratchState, ptr: number): number | bigint {
  return state.memory64Active ? BigInt(ptr) : ptr >>> 0;
}

function sizeArgOf(state: TactileReliefScratchState, byteLen: number): number | bigint {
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

function syncU8(state: TactileReliefScratchState): Uint8Array {
  const buf = state.memory.buffer;
  if (buf !== state.cachedBuffer || !state.u8) {
    state.cachedBuffer = buf;
    state.u8 = new Uint8Array(buf);
  }
  return state.u8;
}

function freeSlot(state: TactileReliefScratchState, slot: ScratchSlot): void {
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

function releaseState(state: TactileReliefScratchState): void {
  freeSlot(state, state.rgbaSlot);
  freeSlot(state, state.scratchF32Slot);
  state.cachedBuffer = null;
  state.u8 = null;
  if (stateByRawExports.get(state.raw) === state) stateByRawExports.delete(state.raw);
}

/** 활성(또는 지정한) fast-kernels raw exports에 묶인 실물 질감 스크래치 슬롯을 해제한다. */
export function releaseWasmTactileReliefScratch(rawExports?: Record<string, unknown> | null): void {
  const target = rawExports ?? getCachedFastKernelsExtRuntimeSlot()?.getRawExports?.();
  if (!target) return;
  const state = stateByRawExports.get(target);
  if (state) releaseState(state);
}

function getReadyState(): TactileReliefScratchState | null {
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
    || typeof raw.wasm_apply_tactile_relief_rgba_inplace !== "function"
  ) {
    return null;
  }
  let state = stateByRawExports.get(raw);
  if (
    !state
    || state.memory !== raw.memory
    || state.memory64Active !== runtime.memory64Active
    || state.kernelFn !== raw.wasm_apply_tactile_relief_rgba_inplace
  ) {
    if (state) releaseState(state);
    const created: TactileReliefScratchState = {
      memory: raw.memory,
      memory64Active: runtime.memory64Active,
      raw,
      wasmAlloc: raw.wasm_alloc as RawWasmFn,
      wasmFree: raw.wasm_free as RawWasmFn,
      kernelFn: raw.wasm_apply_tactile_relief_rgba_inplace as RawWasmFn,
      rgbaSlot: { ptr: 0, capacity: 0 },
      scratchF32Slot: { ptr: 0, capacity: 0 },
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

function ensureSlot(state: TactileReliefScratchState, slot: ScratchSlot, minBytes: number, label: string): number {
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
    throw new Error(`WASM 실물 질감(${label}) 선형 메모리 할당 실패 (${String(required)} B)`);
  }
  slot.ptr = ptr;
  slot.capacity = required;
  return ptr;
}

/**
 * 단일 FFI 호출로 4종 프로파일 + 21종 종이 + 메탈릭 포일 실물 질감을 제자리 합성한다.
 * 미예열·JS 백엔드·export 부재 시 `null` 반환, WASM 호출 실패는 예외 전파.
 */
export function tryWasmApplyTactileReliefRgbaInplace(
  rgba: Uint8Array | Uint8ClampedArray,
  params: WasmTactileReliefParams,
): number | null {
  const { width, height } = params;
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
  const profileId = mapTactileProfileToWasmId(params.profile);
  if (profileId === 0) return 0;
  const pixelCount = width * height;
  if (!Number.isSafeInteger(pixelCount)) return null;
  const byteLen = pixelCount * 4;
  const scratchBytes = pixelCount * 2 * 4;
  if (!Number.isSafeInteger(scratchBytes) || rgba.length < byteLen) return null;
  if (
    !Number.isFinite(params.worldOriginX)
    || !Number.isFinite(params.worldOriginY)
    || !Number.isFinite(params.invScale)
    || !Number.isFinite(params.lightAzimuthDeg)
    || !Number.isFinite(params.lightElevationDeg)
  ) {
    return null;
  }

  const state = getReadyState();
  if (!state) return null;
  if (!state.memory64Active && (byteLen > MAX_U32 || scratchBytes > MAX_U32)) return null;

  const rgbaPtr = ensureSlot(state, state.rgbaSlot, byteLen, "rgba");
  const scratchPtr = ensureSlot(state, state.scratchF32Slot, scratchBytes, "scratch");
  if (scratchPtr % 4 !== 0) {
    throw new Error(`WASM 실물 질감 스크래치 포인터가 4바이트 정렬되지 않았어요: ${String(scratchPtr)}`);
  }
  try {
    let u8 = syncU8(state);
    u8.set(rgba.length === byteLen ? rgba : rgba.subarray(0, byteLen), rgbaPtr);

    const reqX0 = Math.max(0, Math.min(width, Math.floor(params.innerX)));
    const reqY0 = Math.max(0, Math.min(height, Math.floor(params.innerY)));
    const reqW = Math.max(0, Math.min(width - reqX0, Math.floor(params.innerWidth)));
    const reqH = Math.max(0, Math.min(height - reqY0, Math.floor(params.innerHeight)));

    const touched = Number(
      state.kernelFn(
        ptrArgOf(state, rgbaPtr),
        width >>> 0,
        height >>> 0,
        profileId >>> 0,
        params.mode === "vivid" ? 1 : 0,
        mapPaperGrainKindToWasmId(params.paperKind) >>> 0,
        params.paperSeed | 0,
        mapMetallicFoilToWasmId(params.metallicPigment) >>> 0,
        params.worldOriginX,
        params.worldOriginY,
        params.invScale,
        params.lightAzimuthDeg,
        params.lightElevationDeg,
        reqX0 >>> 0,
        reqY0 >>> 0,
        reqW >>> 0,
        reqH >>> 0,
        ptrArgOf(state, scratchPtr),
      ),
    );
    if (!Number.isInteger(touched) || touched < 0) {
      throw new Error(`WASM 커널(wasm_apply_tactile_relief_rgba_inplace) 오류 코드 반환: ${String(touched)}`);
    }
    if (touched > 0 && reqW > 0 && reqH > 0) {
      u8 = syncU8(state);
      rgba.set(u8.subarray(rgbaPtr, rgbaPtr + byteLen), 0);
    }
    return touched;
  } finally {
    if (state.rgbaSlot.capacity + state.scratchF32Slot.capacity > HIGH_WATER_SCRATCH_BYTES) {
      freeSlot(state, state.rgbaSlot);
      freeSlot(state, state.scratchF32Slot);
    }
  }
}
