/**
 * Persistent linear-memory + SIMD128 InkWash fluid WASM64/WASM32 session bridge.
 *
 * - Keeps `wet`, `wet_scratch`, `pigment`, `pigment_scratch`, `fixed`, bitmaps, and stencils
 *   resident inside `studio-wasm64-fast-kernels` linear memory (0 full-field copies per step).
 * - Imports only `wasm64-cached-runtime-slots` so the Studio eager graph does not grow.
 * - Honors ADR-0018: backend selection is resolved once before session creation; once a WASM
 *   session is active, errors throw explicitly without silently falling back to JavaScript.
 */

import {
  getCachedFastKernelsExtRuntimeSlot,
  onFastKernelsRawExportsDisposed,
  requestFastKernelsPrewarmAsync,
} from "./wasm64-cached-runtime-slots";

export type StudioInkwashFluidBackend = "wasm64" | "wasm32" | "js";
export type StudioInkwashFluidBackendPreference = "auto" | StudioInkwashFluidBackend;

/** Per-session cell cap (~234 MiB resident for 2048²) checked during pre-creation probe. */
export const STUDIO_INKWASH_WASM_MAX_CELLS = 2_048 * 2_048;
const STUDIO_INKWASH_WASM_MAX_DIMENSION = 4_096;
function withinWasmFieldBudget(width: number, height: number): boolean {
  return Number.isSafeInteger(width) && Number.isSafeInteger(height) && width > 0 && height > 0
    && width <= STUDIO_INKWASH_WASM_MAX_DIMENSION && height <= STUDIO_INKWASH_WASM_MAX_DIMENSION
    && width * height <= STUDIO_INKWASH_WASM_MAX_CELLS;
}

const STEP_FLAG_FIXING = 1 << 0;
const STEP_FLAG_TRANSPORT = 1 << 1;
const STEP_FLAG_HAS_REGION = 1 << 2;
const CELL_OUT_BYTES = 32;

type RawFn = (...args: (number | bigint)[]) => number | bigint;

interface InkwashRawExports extends Record<string, unknown> {
  readonly memory: WebAssembly.Memory;
  readonly wasm_alloc: RawFn;
  readonly wasm_free: RawFn;
  readonly wasm_inkwash_session_create: RawFn;
  readonly wasm_inkwash_session_destroy: RawFn;
  readonly wasm_inkwash_session_live_count: RawFn;
  readonly wasm_inkwash_session_allocated_bytes: RawFn;
  readonly wasm_inkwash_session_resize: RawFn;
  readonly wasm_inkwash_session_field_ptr: RawFn;
  readonly wasm_inkwash_session_deposit_stamp: RawFn;
  readonly wasm_inkwash_session_step_zero_velocity: RawFn;
  readonly wasm_inkwash_session_fix: RawFn;
  readonly wasm_inkwash_session_read_cell: RawFn;
  readonly wasm_inkwash_session_digest: RawFn;
  readonly wasm_inkwash_session_read_dirty_rgba: RawFn;
}

const REQUIRED_EXPORTS = [
  "wasm_alloc",
  "wasm_free",
  "wasm_inkwash_session_create",
  "wasm_inkwash_session_destroy",
  "wasm_inkwash_session_live_count",
  "wasm_inkwash_session_allocated_bytes",
  "wasm_inkwash_session_resize",
  "wasm_inkwash_session_field_ptr",
  "wasm_inkwash_session_deposit_stamp",
  "wasm_inkwash_session_step_zero_velocity",
  "wasm_inkwash_session_fix",
  "wasm_inkwash_session_read_cell",
  "wasm_inkwash_session_digest",
  "wasm_inkwash_session_read_dirty_rgba",
] as const;

export interface InkwashFluidWasmSession {
  readonly backend: "wasm64" | "wasm32";
  readonly handle: number;
  readonly width: number;
  readonly height: number;
  readonly isDisposed: () => boolean;
  readonly getFieldView: (fieldId: 0 | 1 | 2 | 3 | 4) => Float32Array;
  readonly depositStamp: (
    x: number,
    y: number,
    radius: number,
    p0: number,
    p1: number,
    p2: number,
    wetness: number,
  ) => number;
  readonly stepZeroVelocity: (
    steps: number,
    dt: number,
    bleed: number,
    dryRate: number,
    chromaticSeparation: number,
    capillaryCreep: number,
    fixing: boolean,
    transport: boolean,
    region?: Readonly<{ x0: number; y0: number; x1: number; y1: number }>,
  ) => number;
  readonly fix: () => void;
  readonly readCell: (
    x: number,
    y: number,
  ) => { wet: number; mobile: [number, number, number]; fixed: [number, number, number] } | null;
  readonly digest: (simulationStep: number, revision: number) => string;
  readonly readDirtyRgba: (
    x0: number,
    y0: number,
    outW: number,
    outH: number,
    paper: Readonly<{ r: number; g: number; b: number }>,
    strength: number,
    sheen: Readonly<{ r: number; g: number; b: number }>,
    lo: number,
    hi: number,
  ) => Uint8ClampedArray;
  readonly resize: (newWidth: number, newHeight: number, offsetX: number, offsetY: number) => void;
  readonly destroy: () => void;
  readonly getLiveSessionCount: () => number;
  readonly getAllocatedBytes: () => number;
}

const sessionsByRaw = new WeakMap<object, Set<() => void>>();
let prewarmRequestedOnce = false;

function hasInkwashExports(raw: Record<string, unknown> | null | undefined): raw is InkwashRawExports {
  if (!raw || !(raw.memory instanceof WebAssembly.Memory)) return false;
  return REQUIRED_EXPORTS.every((name) => typeof raw[name] === "function");
}

function registerRuntimeTeardown(raw: object, detach: () => void): () => void {
  let set = sessionsByRaw.get(raw);
  if (!set) {
    set = new Set();
    sessionsByRaw.set(raw, set);
    const active = set;
    onFastKernelsRawExportsDisposed(raw, () => {
      for (const fn of [...active]) fn();
      active.clear();
    });
  }
  set.add(detach);
  return () => {
    set?.delete(detach);
  };
}

function toPtrNum(value: number | bigint, memory64Active: boolean): number {
  if (memory64Active) {
    const n = Number(value);
    return Number.isSafeInteger(n) && n > 0 ? n : 0;
  }
  const n = typeof value === "bigint" ? Number(BigInt.asUintN(32, value)) : value >>> 0;
  return Number.isSafeInteger(n) && n > 0 ? n : 0;
}

function resolveRawExports(
  preference: StudioInkwashFluidBackendPreference,
): { raw: InkwashRawExports; backend: "wasm64" | "wasm32"; memory64Active: boolean } | null {
  if (preference === "js") return null;
  const runtime = getCachedFastKernelsExtRuntimeSlot();
  if (!runtime || runtime.backend === "js") {
    if (preference === "auto") {
      if (!prewarmRequestedOnce) {
        prewarmRequestedOnce = true;
        requestFastKernelsPrewarmAsync();
      }
      return null;
    }
    throw new Error(`InkWash WASM backend(${preference})가 준비되지 않았어요.`);
  }
  if (preference !== "auto" && runtime.backend !== preference) {
    throw new Error(
      `요청한 InkWash WASM backend(${preference})와 현재 런타임(${runtime.backend})이 일치하지 않아요.`,
    );
  }
  const raw = runtime.getRawExports?.();
  if (!hasInkwashExports(raw)) {
    if (preference === "auto") return null;
    throw new Error("fast-kernels 런타임에 wasm_inkwash_session_* export가 없어요.");
  }
  return { raw, backend: runtime.backend, memory64Active: runtime.memory64Active };
}

export function getInkwashWasmRuntimeStats(
  rawExports?: Record<string, unknown> | null,
): { liveCount: number; allocatedBytes: number } | null {
  const raw = rawExports ?? getCachedFastKernelsExtRuntimeSlot()?.getRawExports?.();
  if (!hasInkwashExports(raw)) return null;
  return {
    liveCount: Number(raw.wasm_inkwash_session_live_count()) >>> 0,
    allocatedBytes: Number(raw.wasm_inkwash_session_allocated_bytes()),
  };
}

export function createInkwashFluidWasmSession(
  initialWidth: number,
  initialHeight: number,
  preference: StudioInkwashFluidBackendPreference = "auto",
): InkwashFluidWasmSession | null {
  if (preference === "js") return null;
  if (!withinWasmFieldBudget(initialWidth, initialHeight)) {
    if (preference === "auto") return null;
    throw new RangeError(`InkWash WASM 세션이 안전한 필드 크기를 초과했어요 (${initialWidth}×${initialHeight}).`);
  }
  const resolved = resolveRawExports(preference);
  if (!resolved) return null;
  const { raw, backend, memory64Active } = resolved;
  const ptrArg = (p: number): number | bigint => (memory64Active ? BigInt(p) : p >>> 0);
  const sizeArg = (n: number): number | bigint => (memory64Active ? BigInt(n) : n >>> 0);

  const handle = Number(raw.wasm_inkwash_session_create(initialWidth >>> 0, initialHeight >>> 0)) >>> 0;
  if (handle === 0) {
    throw new Error(`InkWash WASM 세션 생성에 실패했어요 (${initialWidth}×${initialHeight}).`);
  }

  let width = initialWidth;
  let height = initialHeight;
  let disposed = false;
  let cellOutPtr = 0;
  let outRgbaPtr = 0;
  let outRgbaCap = 0;
  let cachedBuf: ArrayBufferLike | null = null;
  const fieldViews: (Float32Array | null)[] = [null, null, null, null, null];

  const invalidateViews = (): void => {
    cachedBuf = null;
    for (let i = 0; i < 5; i += 1) fieldViews[i] = null;
  };

  const ensureAlive = (): void => {
    if (disposed) throw new Error("해제된 InkWash WASM 세션은 호출할 수 없어요.");
  };

  const allocScratch = (bytes: number): number => {
    const ptr = toPtrNum(raw.wasm_alloc(sizeArg(bytes)), memory64Active);
    if (ptr <= 0) throw new Error(`InkWash WASM 스크래치 할당 실패 (${bytes} B).`);
    return ptr;
  };

  const ensureOutRgba = (bytes: number): number => {
    if (outRgbaPtr > 0 && outRgbaCap >= bytes) return outRgbaPtr;
    const nextCap = Math.max(bytes, outRgbaCap * 2, 4_096);
    if (outRgbaPtr > 0 && outRgbaCap > 0) {
      raw.wasm_free(ptrArg(outRgbaPtr), sizeArg(outRgbaCap));
      outRgbaPtr = 0;
      outRgbaCap = 0;
    }
    outRgbaPtr = allocScratch(nextCap);
    outRgbaCap = nextCap;
    return outRgbaPtr;
  };

  const freeScratch = (): void => {
    if (cellOutPtr > 0) {
      try { raw.wasm_free(ptrArg(cellOutPtr), sizeArg(CELL_OUT_BYTES)); } catch { /* ignore teardown */ }
      cellOutPtr = 0;
    }
    if (outRgbaPtr > 0 && outRgbaCap > 0) {
      try { raw.wasm_free(ptrArg(outRgbaPtr), sizeArg(outRgbaCap)); } catch { /* ignore teardown */ }
      outRgbaPtr = 0;
      outRgbaCap = 0;
    }
  };

  let unregister = (): void => undefined;
  const destroy = (): void => {
    if (disposed) return;
    disposed = true;
    unregister();
    invalidateViews();
    freeScratch();
    try { raw.wasm_inkwash_session_destroy(handle); } catch { /* ignore teardown */ }
  };
  unregister = registerRuntimeTeardown(raw, () => {
    if (disposed) return;
    disposed = true;
    invalidateViews();
    cellOutPtr = 0;
    outRgbaPtr = 0;
    outRgbaCap = 0;
  });

  const session: InkwashFluidWasmSession = {
    backend,
    handle,
    get width() { return width; },
    get height() { return height; },
    isDisposed: () => disposed,
    getFieldView(fieldId) {
      ensureAlive();
      const buf = raw.memory.buffer;
      if (buf !== cachedBuf) {
        invalidateViews();
        cachedBuf = buf;
      }
      const existing = fieldViews[fieldId];
      if (existing) return existing;
      const ptr = toPtrNum(raw.wasm_inkwash_session_field_ptr(handle, fieldId), memory64Active);
      if (ptr <= 0) throw new Error(`InkWash WASM 필드 포인터가 비어 있어요 (field=${fieldId}).`);
      const len = width * height * (fieldId >= 2 ? 4 : 1);
      const view = new Float32Array(raw.memory.buffer, ptr, len);
      fieldViews[fieldId] = view;
      return view;
    },
    depositStamp(x, y, radius, p0, p1, p2, wetness) {
      ensureAlive();
      const rc = Number(raw.wasm_inkwash_session_deposit_stamp(handle, x, y, radius, p0, p1, p2, wetness));
      if (rc < 0) throw new Error(`InkWash WASM deposit 실패: ${rc}`);
      return rc;
    },
    stepZeroVelocity(steps, dt, bleed, dryRate, chromaticSeparation, capillaryCreep, fixing, transport, region) {
      ensureAlive();
      let flags = 0;
      if (fixing) flags |= STEP_FLAG_FIXING;
      if (transport) flags |= STEP_FLAG_TRANSPORT;
      let x0 = 0, y0 = 0, x1 = 0, y1 = 0;
      if (region) {
        flags |= STEP_FLAG_HAS_REGION;
        x0 = Math.floor(region.x0);
        y0 = Math.floor(region.y0);
        x1 = Math.ceil(region.x1);
        y1 = Math.ceil(region.y1);
      }
      const rc = Number(raw.wasm_inkwash_session_step_zero_velocity(
        handle, steps >>> 0, dt, bleed, dryRate, chromaticSeparation, capillaryCreep, flags, x0, y0, x1, y1,
      ));
      if (rc < 0) throw new Error(`InkWash WASM step 실패: ${rc}`);
      return rc;
    },
    fix() {
      ensureAlive();
      const rc = Number(raw.wasm_inkwash_session_fix(handle));
      if (rc < 0) throw new Error(`InkWash WASM fix 실패: ${rc}`);
    },
    readCell(x, y) {
      ensureAlive();
      if (cellOutPtr === 0) cellOutPtr = allocScratch(CELL_OUT_BYTES);
      const rc = Number(raw.wasm_inkwash_session_read_cell(handle, x | 0, y | 0, ptrArg(cellOutPtr)));
      if (rc < 0) throw new Error(`InkWash WASM readCell 실패: ${rc}`);
      if (rc === 0) return null;
      const view = new Float32Array(raw.memory.buffer, cellOutPtr, 7);
      return {
        wet: view[0] ?? 0,
        mobile: [view[1] ?? 0, view[2] ?? 0, view[3] ?? 0],
        fixed: [view[4] ?? 0, view[5] ?? 0, view[6] ?? 0],
      };
    },
    digest(simulationStep, revision) {
      ensureAlive();
      const h = Number(raw.wasm_inkwash_session_digest(handle, simulationStep >>> 0, revision >>> 0)) >>> 0;
      return h.toString(16).padStart(8, "0");
    },
    readDirtyRgba(x0, y0, outW, outH, paper, strength, sheen, lo, hi) {
      ensureAlive();
      if (!Number.isSafeInteger(outW) || !Number.isSafeInteger(outH) || outW < 0 || outH < 0) {
        throw new RangeError(`유효하지 않은 InkWash 출력 크기예요 (${outW}×${outH}).`);
      }
      if (outW === 0 || outH === 0) return new Uint8ClampedArray(0);
      const byteLen = outW * outH * 4;
      if (!withinWasmFieldBudget(outW, outH) || !Number.isSafeInteger(byteLen) || byteLen <= 0) {
        throw new RangeError(`InkWash 출력 바이트 크기가 안전 범위를 초과했어요 (${outW}×${outH}).`);
      }
      const dstPtr = ensureOutRgba(byteLen);
      const rc = Number(raw.wasm_inkwash_session_read_dirty_rgba(
        handle, x0 | 0, y0 | 0, outW >>> 0, outH >>> 0,
        paper.r, paper.g, paper.b, strength, sheen.r, sheen.g, sheen.b, lo, hi, ptrArg(dstPtr),
      ));
      if (rc < 0) throw new Error(`InkWash WASM readDirtyRgba 실패: ${rc}`);
      const rgba = new Uint8ClampedArray(byteLen);
      rgba.set(new Uint8Array(raw.memory.buffer, dstPtr, byteLen));
      return rgba;
    },
    resize(newWidth, newHeight, offsetX, offsetY) {
      ensureAlive();
      if (!withinWasmFieldBudget(newWidth, newHeight)) throw new RangeError("InkWash WASM 크기 변경이 필드 한도를 초과했어요.");
      const rc = Number(raw.wasm_inkwash_session_resize(
        handle, newWidth >>> 0, newHeight >>> 0, Math.round(offsetX), Math.round(offsetY),
      ));
      if (rc < 0) throw new Error(`InkWash WASM resize 실패: ${rc}`);
      width = newWidth;
      height = newHeight;
      invalidateViews();
    },
    destroy,
    getLiveSessionCount: () => Number(raw.wasm_inkwash_session_live_count()) >>> 0,
    getAllocatedBytes: () => Number(raw.wasm_inkwash_session_allocated_bytes()),
  };
  return session;
}
