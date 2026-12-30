/**
 * 상주형 유화·혼색 세션(`studio-wasm64-wet-mix`) 지연 WASM64/WASM32 브리지.
 *
 * - `runtime-bridge/index.ts` 정적 재수출에 포함하지 않는다(진입 그래프 0B 증가).
 * - `memory64`에서는 `BigInt(ptr)`, `wasm32`에서는 `ptr >>> 0` + `> 0xFFFFFFFF` 사전 거부 및 4/8바이트 정렬·인덱스 변환을 강제한다.
 * - `SparseTiles`는 더티 영역 전체(기존 더티 영역 + 모든 도장과 흐림 패딩의 합집합)를 덮는 온전한 타일이 필요하다.
 *   원시 WASM ABI의 미적재 픽셀 투명 처리 경로는 정본 픽셀로 사용할 수 없으므로 이 브리지에서 사전 거부한다.
 * - ADR-0018 원칙: 세션 생성 전 미준비 시에만 `null`을 반환하며, WASM 세션 진입 후 발생하는
 *   할당·경계·핸들 오류는 JS로 조용히 폴백하지 않고 예외로 드러낸다.
 */

import { fetchAndInstantiateWasmUrl } from "./wasm64-fetch-instance";
import {
  setCachedWetMixRuntimeSlot,
  type WetMixWasmCachedSlot,
} from "./wasm64-cached-runtime-slots";

export type WetMixWasmMixModel = "lerp" | "km7" | "ryb";
export type WetMixWasmSessionMode = "single-roi" | "sparse-tiles";

export interface WetMixWasmDabInput {
  readonly x: number;
  readonly y: number;
  readonly size: number;
  readonly strength: number;
}

export interface WetMixWasmStampParams {
  readonly radiusPx: number;
  readonly hardness: number;
  readonly strength: number;
  readonly wetness: number;
  readonly pickup: number;
  readonly paintR: number;
  readonly paintG: number;
  readonly paintB: number;
  readonly loadDepletion?: number;
  readonly bristleStreak?: number;
  readonly paperGrainDepth?: number;
  readonly solventDilution?: number;
  readonly blur?: number;
  readonly blurJitter?: number;
  readonly wetnessJitter?: number;
  readonly km7TintingA?: number;
  readonly km7TintingB?: number;
  readonly km7Gamma?: number;
  readonly km7ChromaPreserve?: number;
  readonly initialLoad?: number;
  readonly mixModel: WetMixWasmMixModel;
  readonly jitterSeed: number;
  readonly dabIndexBase?: number;
  readonly resetWellAndLoad?: boolean;
  readonly useSpeedLoad?: boolean;
  readonly familyOil?: boolean;
  readonly lookaheadNext?: { readonly x: number; readonly y: number } | undefined;
}

export interface WetMixWasmDirtyRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly rgba: Uint8ClampedArray | null;
}

export interface WetMixWasmStateSnapshot {
  readonly wellR: number;
  readonly wellG: number;
  readonly wellB: number;
  readonly load: number;
  readonly hasWell: boolean;
  readonly dirtyRect: { readonly x: number; readonly y: number; readonly width: number; readonly height: number };
  readonly totalDabsStamped: number;
}

export interface WetMixWasmStats {
  readonly liveSessions: number;
  readonly loadedTiles: number;
  readonly retainedBytes: number;
}

export interface WetMixWasmRuntime {
  readonly backend: "wasm64" | "wasm32";
  readonly memory64Active: boolean;
  readonly getRawExports: () => Record<string, unknown>;
  readonly dispose: () => void;
}

export interface WetMixWasmSession {
  readonly backend: "wasm64" | "wasm32";
  readonly handle: number;
  readonly width: number;
  readonly height: number;
  readonly mode: WetMixWasmSessionMode;
  readonly isDisposed: () => boolean;
  readonly uploadTile: (
    tileX: number,
    tileY: number,
    tileW: number,
    tileH: number,
    rgba: Uint8Array | Uint8ClampedArray,
  ) => void;
  readonly stampDabs: (dabs: readonly WetMixWasmDabInput[], params: WetMixWasmStampParams) => number;
  readonly readDirtyRgba: () => WetMixWasmDirtyRect;
  readonly readState: () => WetMixWasmStateSnapshot;
  readonly stats: () => WetMixWasmStats;
  readonly destroy: () => void;
}

type RawFn = (...args: (number | bigint)[]) => number | bigint;

interface WetMixRawExports extends Record<string, unknown> {
  readonly memory: WebAssembly.Memory;
  readonly wasm_wet_mix_abi_version: RawFn;
  readonly wasm_pointer_width_bits: RawFn;
  readonly wasm_alloc: RawFn;
  readonly wasm_free: RawFn;
  readonly wasm_wet_mix_session_create: RawFn;
  readonly wasm_wet_mix_session_destroy: RawFn;
  readonly wasm_wet_mix_session_upload_tile: RawFn;
  readonly wasm_wet_mix_session_stamp_dabs: RawFn;
  readonly wasm_wet_mix_session_read_dirty_rgba: RawFn;
  readonly wasm_wet_mix_session_read_state: RawFn;
  readonly wasm_wet_mix_session_stats: RawFn;
}

const REQUIRED_EXPORTS = [
  "wasm_wet_mix_abi_version",
  "wasm_pointer_width_bits",
  "wasm_alloc",
  "wasm_free",
  "wasm_wet_mix_session_create",
  "wasm_wet_mix_session_destroy",
  "wasm_wet_mix_session_upload_tile",
  "wasm_wet_mix_session_stamp_dabs",
  "wasm_wet_mix_session_read_dirty_rgba",
  "wasm_wet_mix_session_read_state",
  "wasm_wet_mix_session_stats",
] as const;

const MAX_U32 = 0xffff_ffff;
const EXPECTED_ABI_VERSION = 1;
const MAX_SINGLE_ROI_PIXELS = 4_096 * 4_096;
const MAX_SPARSE_TILE_AXIS = 256;
const SPARSE_TILE_DIM = 256;
const PARAMS_F32_LEN = 20;
const PARAMS_U32_LEN = 4;
const SCRATCH_SHRINK_THRESHOLD = 4 * 1024 * 1024;
const FLAG_RESET_WELL_AND_LOAD = 1;
const FLAG_USE_SPEED_LOAD = 2;
const FLAG_FAMILY_OIL = 4;
const FLAG_HAS_TRAILING_LOOKAHEAD = 8;
const MAX_DABS_PER_CALL = 65_536;

const DEFAULT_WASM64_URL = "/wasm/studio-wasm64-wet-mix-memory64.wasm";
const DEFAULT_WASM32_URL = "/wasm/studio-wasm64-wet-mix.wasm";

interface ScratchSlot {
  ptr: number;
  capacity: number;
}

interface RawScratchPool {
  readonly memory: WebAssembly.Memory;
  readonly memory64Active: boolean;
  readonly raw: WetMixRawExports;
  uploadSlot: ScratchSlot;
  dabsSlot: ScratchSlot;
  dirtySlot: ScratchSlot;
  metaSlot: ScratchSlot;
  cachedBuffer: ArrayBufferLike | null;
  u8: Uint8Array | null;
  u32: Uint32Array | null;
  f32: Float32Array | null;
  f64: Float64Array | null;
}

let cachedWetMixRuntime: WetMixWasmRuntime | null = null;
let loadPromise: Promise<WetMixWasmRuntime | null> | null = null;
const scratchByRaw = new WeakMap<object, RawScratchPool>();
const activeSessionsByRaw = new WeakMap<object, Set<() => void>>();

function hasWetMixExports(raw: Record<string, unknown> | null | undefined): raw is WetMixRawExports {
  if (!raw || !(raw.memory instanceof WebAssembly.Memory)) return false;
  return REQUIRED_EXPORTS.every((name) => typeof raw[name] === "function");
}

function ptrArgOf(memory64Active: boolean, ptr: number): number | bigint {
  return memory64Active ? BigInt(ptr) : ptr >>> 0;
}

function sizeArgOf(memory64Active: boolean, byteLen: number): number | bigint {
  return memory64Active ? BigInt(byteLen) : byteLen >>> 0;
}

function normalizePtr(memory64Active: boolean, rawPtr: number | bigint): number {
  if (memory64Active) {
    const num = Number(rawPtr);
    return Number.isSafeInteger(num) && num > 0 ? num : 0;
  }
  if (typeof rawPtr === "bigint") {
    const num = Number(rawPtr);
    return Number.isSafeInteger(num) && num > 0 && num <= MAX_U32 ? num : 0;
  }
  if (!Number.isInteger(rawPtr) || rawPtr <= 0 || rawPtr > MAX_U32) return 0;
  return rawPtr >>> 0;
}

function syncViews(pool: RawScratchPool) {
  const buf = pool.memory.buffer;
  if (buf !== pool.cachedBuffer || !pool.u8 || !pool.u32 || !pool.f32 || !pool.f64) {
    pool.cachedBuffer = buf;
    pool.u8 = new Uint8Array(buf);
    pool.u32 = new Uint32Array(buf);
    pool.f32 = new Float32Array(buf);
    pool.f64 = new Float64Array(buf);
  }
  return { u8: pool.u8, u32: pool.u32, f32: pool.f32, f64: pool.f64 };
}

function freeSlot(pool: RawScratchPool, slot: ScratchSlot): void {
  if (slot.ptr > 0 && slot.capacity > 0) {
    try {
      pool.raw.wasm_free(ptrArgOf(pool.memory64Active, slot.ptr), sizeArgOf(pool.memory64Active, slot.capacity), sizeArgOf(pool.memory64Active, 16));
    } catch {
      /* ignore teardown error */
    }
  }
  slot.ptr = 0;
  slot.capacity = 0;
}

function releasePool(pool: RawScratchPool): void {
  freeSlot(pool, pool.uploadSlot);
  freeSlot(pool, pool.dabsSlot);
  freeSlot(pool, pool.metaSlot);
  freeSlot(pool, pool.dirtySlot);
  pool.cachedBuffer = null;
  pool.u8 = null;
  pool.u32 = null;
  pool.f32 = null;
  pool.f64 = null;
  if (scratchByRaw.get(pool.raw) === pool) scratchByRaw.delete(pool.raw);
}

function ensureSlot(pool: RawScratchPool, slot: ScratchSlot, bytes: number, label: string): number {
  const required = Math.max(16, bytes);
  if (!pool.memory64Active && required > MAX_U32) {
    throw new Error(`WASM32 유화 혼색(${label}) 버퍼가 4GiB 한도를 초과했습니다: ${String(required)} B`);
  }
  if (slot.ptr > 0 && slot.capacity >= required) return slot.ptr;
  freeSlot(pool, slot);
  const ptr = normalizePtr(
    pool.memory64Active,
    pool.raw.wasm_alloc(sizeArgOf(pool.memory64Active, required), sizeArgOf(pool.memory64Active, 16)),
  );
  if (ptr <= 0) {
    throw new Error(`WASM 유화 혼색(${label}) 선형 메모리 할당 실패 (${String(required)} B)`);
  }
  slot.ptr = ptr;
  slot.capacity = required;
  return ptr;
}

function maybeShrinkSlot(pool: RawScratchPool, slot: ScratchSlot): void {
  if (slot.capacity > SCRATCH_SHRINK_THRESHOLD) freeSlot(pool, slot);
}

function getOrCreatePool(runtime: WetMixWasmRuntime, raw: WetMixRawExports): RawScratchPool {
  const existing = scratchByRaw.get(raw);
  if (existing && existing.memory === raw.memory && existing.memory64Active === runtime.memory64Active) {
    return existing;
  }
  if (existing) releasePool(existing);
  const created: RawScratchPool = {
    memory: raw.memory,
    memory64Active: runtime.memory64Active,
    raw,
    uploadSlot: { ptr: 0, capacity: 0 },
    dabsSlot: { ptr: 0, capacity: 0 },
    dirtySlot: { ptr: 0, capacity: 0 },
    metaSlot: { ptr: 0, capacity: 0 },
    cachedBuffer: null,
    u8: null,
    u32: null,
    f32: null,
    f64: null,
  };
  scratchByRaw.set(raw, created);
  return created;
}

function teardownRawExports(raw: object): void {
  const sessions = activeSessionsByRaw.get(raw);
  if (sessions) {
    for (const cleanup of [...sessions]) cleanup();
    sessions.clear();
  }
  const pool = scratchByRaw.get(raw);
  if (pool) releasePool(pool);
}

function registerSessionCleanup(raw: WetMixRawExports, cleanup: () => void): () => void {
  let set = activeSessionsByRaw.get(raw);
  if (!set) {
    set = new Set();
    activeSessionsByRaw.set(raw, set);
  }
  set.add(cleanup);
  return () => {
    set?.delete(cleanup);
  };
}

function mixModelIdOf(model: WetMixWasmMixModel): number {
  if (model === "km7") return 1;
  if (model === "ryb") return 2;
  return 0;
}

function toCachedWetMixSlot(runtime: WetMixWasmRuntime): WetMixWasmCachedSlot {
  return {
    runtime,
    createSession: (width, height, mode = "single-roi") =>
      tryCreateWetMixWasmSession(width, height, mode, runtime),
  };
}

export function setCachedWetMixWasmRuntimeForTests(runtime: WetMixWasmRuntime | null): void {
  if (cachedWetMixRuntime && cachedWetMixRuntime !== runtime) {
    teardownRawExports(cachedWetMixRuntime.getRawExports());
  }
  cachedWetMixRuntime = runtime;
  setCachedWetMixRuntimeSlot(runtime ? toCachedWetMixSlot(runtime) : null);
  if (!runtime) loadPromise = null;
}

export function getCachedWetMixWasmRuntime(): WetMixWasmRuntime | null {
  return cachedWetMixRuntime;
}

// ABI 1 이전 캐시도 같은 버전을 보고하므로 실제 획에 연결하기 전에 꼬리 도장 동작을 확인한다.
function supportsTrailingLookahead(runtime: WetMixWasmRuntime): boolean {
  const probe = tryCreateWetMixWasmSession(4, 4, "single-roi", runtime);
  if (!probe) return false;
  try {
    probe.uploadTile(0, 0, 4, 4, new Uint8Array(4 * 4 * 4).fill(128));
    const stamped = probe.stampDabs([{ x: 1, y: 1, size: 1, strength: 1 }], {
      radiusPx: 1, hardness: 0.5, strength: 1, wetness: 0.5, pickup: 0.5,
      paintR: 100, paintG: 80, paintB: 60, mixModel: "lerp", jitterSeed: 1,
      resetWellAndLoad: true, bristleStreak: 0.3, lookaheadNext: { x: 2, y: 2 },
    });
    return stamped === 1 && probe.readState().totalDabsStamped === 1;
  } finally {
    probe.destroy();
  }
}

/** `memory64` 우선으로 `studio-wasm64-wet-mix` 모듈을 지연 로드한다. */
export async function loadWetMixWasmRuntime(options: {
  readonly wasm64Url?: string;
  readonly wasm32Url?: string;
  readonly fetchImpl?: typeof fetch;
  readonly preferMemory64?: boolean;
} = {}): Promise<WetMixWasmRuntime | null> {
  if (cachedWetMixRuntime) return cachedWetMixRuntime;
  if (loadPromise) return loadPromise;
  const fetchImpl = options.fetchImpl ?? (typeof fetch === "function" ? fetch : undefined);
  if (!fetchImpl) return null;
  const preferMemory64 = options.preferMemory64 ?? true;
  const urls = preferMemory64
    ? [
        { url: options.wasm64Url ?? DEFAULT_WASM64_URL, memory64: true },
        { url: options.wasm32Url ?? DEFAULT_WASM32_URL, memory64: false },
      ]
    : [{ url: options.wasm32Url ?? DEFAULT_WASM32_URL, memory64: false }];

  loadPromise = (async () => {
    let abiMismatchError: Error | null = null;
    for (const candidate of urls) {
      try {
        const fetched = await fetchAndInstantiateWasmUrl(candidate.url, fetchImpl);
        const exportsObj = fetched.instance.exports as Record<string, unknown>;
        if (!hasWetMixExports(exportsObj)) continue;
        const abiVersion = Number(exportsObj.wasm_wet_mix_abi_version());
        if (abiVersion !== EXPECTED_ABI_VERSION) {
          abiMismatchError = new Error(
            `WASM 유화 혼색 ABI 버전 불일치: expected=${String(EXPECTED_ABI_VERSION)}, actual=${String(abiVersion)}`,
          );
          break;
        }
        const pointerBits = Number(exportsObj.wasm_pointer_width_bits());
        const memory64Active = pointerBits === 64;
        const runtime: WetMixWasmRuntime = {
          backend: memory64Active ? "wasm64" : "wasm32",
          memory64Active,
          getRawExports: () => exportsObj,
          dispose: () => {
            teardownRawExports(exportsObj);
            if (cachedWetMixRuntime === runtime) {
              cachedWetMixRuntime = null;
              loadPromise = null;
              setCachedWetMixRuntimeSlot(null);
            }
          },
        };
        let supportsLookahead = false;
        try { supportsLookahead = supportsTrailingLookahead(runtime); } catch { /* reject this candidate */ }
        if (!supportsLookahead) { runtime.dispose(); continue; }
        cachedWetMixRuntime = runtime;
        setCachedWetMixRuntimeSlot(toCachedWetMixSlot(runtime));
        return runtime;
      } catch {
        continue;
      }
    }
    loadPromise = null;
    if (abiMismatchError) throw abiMismatchError;
    return null;
  })();

  return loadPromise;
}

type WetMixRect = WetMixWasmStateSnapshot["dirtyRect"];

function validateDirtyRect(rect: WetMixRect, width: number, height: number): void {
  const { x, y, width: w, height: h } = rect;
  if (![x, y, w, h].every((n) => Number.isSafeInteger(n) && n >= 0)
    || x + w > width || y + h > height || (w === 0) !== (h === 0)
    || w * h > MAX_SINGLE_ROI_PIXELS) {
    throw new RangeError("WASM 유화 혼색 더티 영역 경계 또는 픽셀 상한 위반");
  }
}

function unionDirtyRect(a: WetMixRect, b: WetMixRect): WetMixRect {
  if (a.width === 0 || a.height === 0) return b;
  if (b.width === 0 || b.height === 0) return a;
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return { x, y, width: Math.max(a.x + a.width, b.x + b.width) - x,
    height: Math.max(a.y + a.height, b.y + b.height) - y };
}

function sparseStrokeBounds(
  initial: WetMixRect, dabs: readonly WetMixWasmDabInput[], params: WetMixWasmStampParams,
  width: number, height: number,
): WetMixRect {
  const f32 = Math.fround;
  const rawRadius = f32(params.radiusPx);
  const baseRadius = Number.isFinite(rawRadius) ? Math.min(512, Math.max(1, rawRadius)) : 1;
  let rect = initial;
  for (const d of dabs) {
    const x = f32(d.x);
    const y = f32(d.y);
    const size = f32(d.size);
    if (!Number.isFinite(x) || !Number.isFinite(y)) throw new RangeError("WASM 유화 혼색 도장 좌표가 유한하지 않습니다.");
    const radius = Math.min(512, Math.max(1, f32(baseRadius * (Number.isFinite(size) ? size : 0))));
    // Rust wet_mix_blur_radius: round(radius * 0.25), clamped to 1..128.
    // Jitter may reduce blur, so use its maximum possible footprint for admission.
    const blurPad = f32(params.blur ?? 0) > 0 ? Math.min(128, Math.max(1, Math.round(f32(radius * 0.25)))) : 0;
    const r = f32(radius + blurPad);
    const x0 = Math.min(width, Math.max(0, Math.floor(f32(x - r))));
    const y0 = Math.min(height, Math.max(0, Math.floor(f32(y - r))));
    const x1 = Math.min(width, Math.max(0, Math.ceil(f32(x + r))) + 1);
    const y1 = Math.min(height, Math.max(0, Math.ceil(f32(y + r))) + 1);
    if (x1 > x0 && y1 > y0) rect = unionDirtyRect(rect, { x: x0, y: y0, width: x1 - x0, height: y1 - y0 });
  }
  return rect;
}

/**
 * 상주형 유화·혼색 WASM 세션을 생성한다. 런타임 미준비 시 `null` 반환(사전 선택).
 * `explicitRuntime`이 지정되면 캐시 대신 해당 런타임을 사용한다.
 */
export function tryCreateWetMixWasmSession(
  width: number,
  height: number,
  mode: WetMixWasmSessionMode = "single-roi",
  explicitRuntime?: WetMixWasmRuntime | null,
): WetMixWasmSession | null {
  const runtime = explicitRuntime ?? cachedWetMixRuntime;
  if (!runtime) return null;
  const raw = runtime.getRawExports();
  if (!hasWetMixExports(raw)) return null;
  if (!Number.isInteger(width) || !Number.isInteger(height) || width <= 0 || height <= 0) {
    return null;
  }
  if (width > MAX_U32 || height > MAX_U32) {
    throw new RangeError(`WASM 유화 혼색 세션 크기가 u32 한도를 초과했습니다: ${String(width)}x${String(height)}`);
  }
  const modeId = mode === "sparse-tiles" ? 1 : 0;
  if (modeId === 0) {
    if (width * height > MAX_SINGLE_ROI_PIXELS) {
      throw new RangeError(`WASM 유화 혼색 단일 ROI 픽셀 상한 초과: ${String(width)}x${String(height)}`);
    }
  } else if (
    Math.ceil(width / SPARSE_TILE_DIM) > MAX_SPARSE_TILE_AXIS
    || Math.ceil(height / SPARSE_TILE_DIM) > MAX_SPARSE_TILE_AXIS
  ) {
    throw new RangeError(`WASM 유화 혼색 희소 타일 격자 상한 초과: ${String(width)}x${String(height)}`);
  }
  const tileSize = modeId === 1 ? SPARSE_TILE_DIM : 0;
  const handle = Number(raw.wasm_wet_mix_session_create(width >>> 0, height >>> 0, modeId, tileSize));
  if (!Number.isInteger(handle) || handle <= 0) {
    throw new Error(`WASM 유화 혼색 세션 생성 실패 (${String(width)}x${String(height)}, mode=${mode})`);
  }

  const pool = getOrCreatePool(runtime, raw);
  let disposed = false;
  const loadedTiles = new Set<number>();
  const assertSparseCoverage = (rect: WetMixRect) => {
    validateDirtyRect(rect, width, height);
    if (modeId !== 1 || !rect.width || !rect.height) return;
    for (let ty = Math.floor(rect.y / SPARSE_TILE_DIM); ty <= Math.floor((rect.y + rect.height - 1) / SPARSE_TILE_DIM); ty += 1) {
      for (let tx = Math.floor(rect.x / SPARSE_TILE_DIM); tx <= Math.floor((rect.x + rect.width - 1) / SPARSE_TILE_DIM); tx += 1) {
        if (!loadedTiles.has(ty * MAX_SPARSE_TILE_AXIS + tx)) {
          throw new Error(`WASM 유화 혼색 더티 영역 미적재 타일: (${String(tx)}, ${String(ty)})`);
        }
      }
    }
  };
  const assertAlive = () => {
    if (disposed) throw new Error("폐기된 WASM 유화 혼색 세션에 접근할 수 없습니다.");
  };
  const detach = registerSessionCleanup(raw, () => {
    if (!disposed) {
      disposed = true;
      try {
        raw.wasm_wet_mix_session_destroy(handle >>> 0);
      } catch {
        /* ignore teardown */
      }
    }
  });

  // meta layout: [params_f32(80B), params_u32(16B), rect(16B), state_f(16B), state_u(24B), stats_u(16B), stats_b(16B)] = 192B
  const META_BYTES = 192;
  const PF_OFF = 0;
  const PU_OFF = 80;
  const RECT_OFF = 96;
  const STATE_F_OFF = 112;
  const STATE_U_OFF = 128;
  const STATS_U_OFF = 160;
  const STATS_B_OFF = 176;

  return {
    backend: runtime.backend,
    handle,
    width,
    height,
    mode,
    isDisposed: () => disposed,
    uploadTile(tileX, tileY, tileW, tileH, rgba) {
      assertAlive();
      if (![tileX, tileY, tileW, tileH].every((n) => Number.isSafeInteger(n) && n >= 0)
        || tileW === 0 || tileH === 0 || tileX >= Math.ceil(width / SPARSE_TILE_DIM)
        || tileY >= Math.ceil(height / SPARSE_TILE_DIM)
        || tileW > width - tileX * SPARSE_TILE_DIM || tileH > height - tileY * SPARSE_TILE_DIM) {
        throw new RangeError("WASM 유화 혼색 타일 좌표 또는 크기 경계 위반");
      }
      const tileKey = tileY * MAX_SPARSE_TILE_AXIS + tileX;
      if (modeId === 1) {
        if (tileW !== Math.min(SPARSE_TILE_DIM, width - tileX * SPARSE_TILE_DIM)
          || tileH !== Math.min(SPARSE_TILE_DIM, height - tileY * SPARSE_TILE_DIM)) {
          throw new RangeError("WASM 유화 혼색 희소 타일 전체 데이터 필요");
        }
        if (loadedTiles.has(tileKey)) {
          const dirty = this.readState().dirtyRect;
          validateDirtyRect(dirty, width, height);
          if (dirty.width && dirty.height && dirty.x < (tileX + 1) * SPARSE_TILE_DIM
            && dirty.x + dirty.width > tileX * SPARSE_TILE_DIM && dirty.y < (tileY + 1) * SPARSE_TILE_DIM
            && dirty.y + dirty.height > tileY * SPARSE_TILE_DIM) {
            throw new Error("WASM 유화 혼색 미수거 더티 타일 덮어쓰기 거부");
          }
        }
      }
      const expected = tileW * tileH * 4;
      if (!Number.isSafeInteger(expected) || expected <= 0 || rgba.length !== expected) {
        throw new Error(`WASM 유화 혼색 타일 버퍼 크기 불일치: expected=${String(expected)}, actual=${String(rgba.length)}`);
      }
      const ptr = ensureSlot(pool, pool.uploadSlot, expected, "upload");
      try {
        syncViews(pool).u8.set(rgba, ptr);
        const rc = Number(raw.wasm_wet_mix_session_upload_tile(
          handle >>> 0,
          tileX >>> 0,
          tileY >>> 0,
          tileW >>> 0,
          tileH >>> 0,
          ptrArgOf(pool.memory64Active, ptr),
          sizeArgOf(pool.memory64Active, expected),
        ));
        if (rc !== 0) {
          throw new Error(`WASM 유화 혼색 타일 업로드 오류 코드: ${String(rc)}`);
        }
        if (modeId === 1) loadedTiles.add(tileKey);
      } finally {
        maybeShrinkSlot(pool, pool.uploadSlot);
      }
    },
    stampDabs(dabs, params) {
      assertAlive();
      if (dabs.length === 0) return 0;
      if (modeId === 1) {
        const initial = this.readState().dirtyRect;
        validateDirtyRect(initial, width, height);
        assertSparseCoverage(sparseStrokeBounds(initial, dabs, params, width, height));
      }
      const lookaheadNext = params.lookaheadNext;
      const hasLookahead = lookaheadNext !== undefined;
      const wireDabCount = dabs.length + (hasLookahead ? 1 : 0);
      if (wireDabCount > MAX_DABS_PER_CALL) {
        throw new RangeError(`WASM 유화 혼색 도장 호출 상한 초과: ${String(wireDabCount)} > ${String(MAX_DABS_PER_CALL)}`);
      }
      const dabBytes = wireDabCount * 16;
      const dabPtr = ensureSlot(pool, pool.dabsSlot, dabBytes, "dabs");
      const metaPtr = ensureSlot(pool, pool.metaSlot, META_BYTES, "meta");
      if (dabPtr % 4 !== 0 || metaPtr % 8 !== 0) {
        throw new Error("WASM 유화 혼색 포인터 정렬 위반");
      }
      const pfPtr = metaPtr + PF_OFF;
      const puPtr = metaPtr + PU_OFF;
      const views = syncViews(pool);
      const dabBase = dabPtr / 4;
      for (let i = 0; i < dabs.length; i += 1) {
        const d = dabs[i]!;
        views.f32[dabBase + i * 4] = d.x;
        views.f32[dabBase + i * 4 + 1] = d.y;
        views.f32[dabBase + i * 4 + 2] = d.size;
        views.f32[dabBase + i * 4 + 3] = d.strength;
      }
      if (hasLookahead) {
        const tail = dabBase + dabs.length * 4;
        views.f32[tail] = lookaheadNext.x;
        views.f32[tail + 1] = lookaheadNext.y;
        views.f32[tail + 2] = 1;
        views.f32[tail + 3] = 0;
      }
      const pfBase = pfPtr / 4;
      views.f32[pfBase] = params.radiusPx;
      views.f32[pfBase + 1] = params.hardness;
      views.f32[pfBase + 2] = params.strength;
      views.f32[pfBase + 3] = params.wetness;
      views.f32[pfBase + 4] = params.pickup;
      views.f32[pfBase + 5] = params.paintR;
      views.f32[pfBase + 6] = params.paintG;
      views.f32[pfBase + 7] = params.paintB;
      views.f32[pfBase + 8] = params.loadDepletion ?? 0;
      views.f32[pfBase + 9] = params.bristleStreak ?? 0;
      views.f32[pfBase + 10] = params.paperGrainDepth ?? 0;
      views.f32[pfBase + 11] = params.solventDilution ?? 0;
      views.f32[pfBase + 12] = params.blur ?? 0;
      views.f32[pfBase + 13] = params.blurJitter ?? 0;
      views.f32[pfBase + 14] = params.wetnessJitter ?? 0;
      views.f32[pfBase + 15] = params.km7TintingA ?? 1;
      views.f32[pfBase + 16] = params.km7TintingB ?? 1;
      views.f32[pfBase + 17] = params.km7Gamma ?? 1.65;
      views.f32[pfBase + 18] = params.km7ChromaPreserve ?? 0.35;
      views.f32[pfBase + 19] = params.initialLoad ?? 1;

      const puBase = puPtr / 4;
      let flags = 0;
      if (params.resetWellAndLoad) flags |= FLAG_RESET_WELL_AND_LOAD;
      if (params.useSpeedLoad) flags |= FLAG_USE_SPEED_LOAD;
      if (params.familyOil) flags |= FLAG_FAMILY_OIL;
      if (hasLookahead) flags |= FLAG_HAS_TRAILING_LOOKAHEAD;
      views.u32[puBase] = mixModelIdOf(params.mixModel);
      views.u32[puBase + 1] = params.jitterSeed >>> 0;
      views.u32[puBase + 2] = (params.dabIndexBase ?? 0) >>> 0;
      views.u32[puBase + 3] = flags >>> 0;

      try {
        const stamped = Number(raw.wasm_wet_mix_session_stamp_dabs(
          handle >>> 0,
          ptrArgOf(pool.memory64Active, dabPtr),
          wireDabCount >>> 0,
          ptrArgOf(pool.memory64Active, pfPtr),
          PARAMS_F32_LEN,
          ptrArgOf(pool.memory64Active, puPtr),
          PARAMS_U32_LEN,
        ));
        if (!Number.isInteger(stamped) || stamped < 0) {
          throw new Error(`WASM 유화 혼색 도장 실행 오류 코드: ${String(stamped)}`);
        }
        return stamped;
      } finally {
        maybeShrinkSlot(pool, pool.dabsSlot);
      }
    },
    readDirtyRgba() {
      assertAlive();
      const metaPtr = ensureSlot(pool, pool.metaSlot, META_BYTES, "meta");
      const rectPtr = metaPtr + RECT_OFF;
      const state = this.readState();
      assertSparseCoverage(state.dirtyRect);
      const needed = state.dirtyRect.width * state.dirtyRect.height * 4;
      if (needed <= 0) {
        return { x: 0, y: 0, width: 0, height: 0, rgba: null };
      }
      const dirtyPtr = ensureSlot(pool, pool.dirtySlot, needed, "dirty");
      try {
        const rc = Number(raw.wasm_wet_mix_session_read_dirty_rgba(
          handle >>> 0,
          ptrArgOf(pool.memory64Active, dirtyPtr),
          sizeArgOf(pool.memory64Active, needed),
          ptrArgOf(pool.memory64Active, rectPtr),
        ));
        if (!Number.isInteger(rc) || rc < 0) {
          throw new Error(`WASM 유화 혼색 더티 영역 읽기 오류 코드: ${String(rc)}`);
        }
        const views = syncViews(pool);
        const rBase = rectPtr / 4;
        const x = views.u32[rBase]!;
        const y = views.u32[rBase + 1]!;
        const w = views.u32[rBase + 2]!;
        const h = views.u32[rBase + 3]!;
        if (x !== state.dirtyRect.x || y !== state.dirtyRect.y
          || w !== state.dirtyRect.width || h !== state.dirtyRect.height || rc !== w * h) {
          throw new Error("WASM 유화 혼색 더티 영역 응답 불일치");
        }
        const byteLen = w * h * 4;
        const out = new Uint8ClampedArray(byteLen);
        out.set(views.u8.subarray(dirtyPtr, dirtyPtr + byteLen));
        return { x, y, width: w, height: h, rgba: out };
      } finally {
        maybeShrinkSlot(pool, pool.dirtySlot);
      }
    },
    readState() {
      assertAlive();
      const metaPtr = ensureSlot(pool, pool.metaSlot, META_BYTES, "meta");
      const sfPtr = metaPtr + STATE_F_OFF;
      const suPtr = metaPtr + STATE_U_OFF;
      const rc = Number(raw.wasm_wet_mix_session_read_state(
        handle >>> 0,
        ptrArgOf(pool.memory64Active, sfPtr),
        ptrArgOf(pool.memory64Active, suPtr),
      ));
      if (rc !== 0) throw new Error(`WASM 유화 혼색 상태 조회 오류 코드: ${String(rc)}`);
      const views = syncViews(pool);
      const sfBase = sfPtr / 4;
      const suBase = suPtr / 4;
      return {
        wellR: views.f32[sfBase]!,
        wellG: views.f32[sfBase + 1]!,
        wellB: views.f32[sfBase + 2]!,
        load: views.f32[sfBase + 3]!,
        hasWell: views.u32[suBase] !== 0,
        dirtyRect: {
          x: views.u32[suBase + 1]!,
          y: views.u32[suBase + 2]!,
          width: views.u32[suBase + 3]!,
          height: views.u32[suBase + 4]!,
        },
        totalDabsStamped: views.u32[suBase + 5]!,
      };
    },
    stats() {
      assertAlive();
      const metaPtr = ensureSlot(pool, pool.metaSlot, META_BYTES, "meta");
      const stUPtr = metaPtr + STATS_U_OFF;
      const stBPtr = metaPtr + STATS_B_OFF;
      if (stUPtr % 4 !== 0 || stBPtr % 8 !== 0) {
        throw new Error(`WASM 유화 혼색 통계 출력 포인터 정렬 위반: u=${String(stUPtr)}, b=${String(stBPtr)}`);
      }
      const rc = Number(raw.wasm_wet_mix_session_stats(
        ptrArgOf(pool.memory64Active, stUPtr),
        ptrArgOf(pool.memory64Active, stBPtr),
      ));
      if (rc !== 0) throw new Error(`WASM 유화 혼색 통계 조회 오류 코드: ${String(rc)}`);
      const views = syncViews(pool);
      return {
        liveSessions: views.u32[stUPtr / 4]!,
        loadedTiles: views.u32[stUPtr / 4 + 1]!,
        retainedBytes: views.f64[stBPtr / 8]!,
      };
    },
    destroy() {
      if (disposed) return;
      disposed = true;
      detach();
      raw.wasm_wet_mix_session_destroy(handle >>> 0);
    },
  };
}
