/**
 * `studio-wasm64-scene3d-kernels` Lift3D Zero-Copy 상주 아레나 TS 브리지.
 *
 * 커널별 `WeakMap`으로 `Scene3dPersistentArena` 슬롯을 재사용해 반복 깊이장·대칭 계산의
 * 할당을 제거하고, 미로딩·미지원·입력 불일치 시 예외 없이 `null`을 반환한다(Fail-Closed).
 */

import type { StudioLift3dDepthProfile } from "../../lift3d/studio-lift3d-contract";

import {
  getReadyScene3dWasmKernel,
  SCENE3D_LIFT3D_FLAG,
  SCENE3D_LIFT3D_PARAMS_LEN,
  SCENE3D_LIFT3D_PROFILE,
  SCENE3D_LIFT3D_SUMMARY_LEN,
  type Scene3dLift3dProfileCode,
  type Scene3dWasmBackend,
  type Scene3dWasmKernel,
} from "./scene3d-wasm64-loader";
import {
  createScene3dPersistentArena,
  type Scene3dArenaSlot,
  type Scene3dPersistentArena,
} from "./scene3d-wasm64-persistent-arena";

const DEFAULT_CONFIDENT_SCORE = 0.82;
const MAX_SMOOTHING_PASSES = 24;

export interface WasmLift3dDepthFieldInput {
  readonly cells: Uint8Array; readonly width: number; readonly height: number;
  readonly luminance?: Float64Array | null; readonly profile?: StudioLift3dDepthProfile;
  readonly reliefGamma?: number; readonly invertRelief?: boolean; readonly edgeTaper?: number;
  readonly smoothing?: number; readonly pinRim?: boolean; readonly outHeights?: Float64Array;
}
export interface WasmLift3dDepthFieldResult {
  readonly width: number; readonly height: number;
  readonly heights: Float64Array; readonly maxDistance: number; readonly backend: Scene3dWasmBackend;
}
export interface WasmLift3dSymmetryAxisInput {
  readonly cells: Uint8Array; readonly width: number; readonly height: number;
  readonly confidentScore?: number;
}
export interface WasmLift3dSymmetryAxisResult {
  readonly found: boolean; readonly axisX: number; readonly score: number;
  readonly confident: boolean; readonly backend: Scene3dWasmBackend;
}
export interface WasmLift3dSymmetrizeInput {
  readonly heights: Float64Array; readonly cells: Uint8Array;
  readonly width: number; readonly height: number;
  readonly axisX: number; readonly strength: number; readonly outHeights?: Float64Array;
}
export interface WasmLift3dSymmetrizeResult {
  readonly heights: Float64Array; readonly applied: boolean; readonly backend: Scene3dWasmBackend;
}
export interface WasmLift3dDepthAndSymmetryInput extends WasmLift3dDepthFieldInput {
  readonly symmetryStrength?: number; readonly confidentScore?: number; readonly requireConfident?: boolean;
}
export interface WasmLift3dDepthAndSymmetryResult extends WasmLift3dDepthFieldResult {
  readonly symmetry: {
    readonly found: boolean; readonly axisX: number; readonly score: number;
    readonly confident: boolean; readonly applied: boolean;
  };
}

interface CachedF64View { buf: ArrayBufferLike | null; offset: number; len: number; view: Float64Array | null }
interface Lift3dArenaCache {
  readonly arena: Scene3dPersistentArena;
  readonly cells: Scene3dArenaSlot<Uint8Array>;
  readonly paramsBytes: Scene3dArenaSlot<Uint8Array>;
  readonly summaryBytes: Scene3dArenaSlot<Uint8Array>;
  luminanceBytes: Scene3dArenaSlot<Uint8Array> | null;
  outHeightsBytes: Scene3dArenaSlot<Uint8Array> | null;
  readonly paramsView: CachedF64View; readonly summaryView: CachedF64View;
  readonly luminanceView: CachedF64View; readonly outHeightsView: CachedF64View;
}

const lift3dArenaCache = new WeakMap<Scene3dWasmKernel, Lift3dArenaCache>();
const emptyF64Cache = (): CachedF64View => ({ buf: null, offset: 0, len: 0, view: null });
const clampUnit = (v: number): number => (!Number.isFinite(v) || v <= 0 ? 0 : v >= 1 ? 1 : v);
const clampSmoothing = (v: number | undefined): number =>
  v !== undefined && Number.isFinite(v) ? Math.max(0, Math.min(MAX_SMOOTHING_PASSES, Math.round(v))) : 0;

function getF64View(slot: Scene3dArenaSlot<Uint8Array>, count: number, cache: CachedF64View): Float64Array {
  const bytes = slot.getView();
  if (cache.view === null || cache.buf !== bytes.buffer || cache.offset !== bytes.byteOffset || cache.len !== count) {
    cache.buf = bytes.buffer; cache.offset = bytes.byteOffset; cache.len = count;
    cache.view = new Float64Array(bytes.buffer, bytes.byteOffset, count);
  }
  return cache.view;
}

function profileToCode(profile: StudioLift3dDepthProfile): Scene3dLift3dProfileCode | null {
  if (profile === "round") return SCENE3D_LIFT3D_PROFILE.Round;
  if (profile === "soft") return SCENE3D_LIFT3D_PROFILE.Soft;
  if (profile === "slab") return SCENE3D_LIFT3D_PROFILE.Slab;
  return profile === "relief" ? SCENE3D_LIFT3D_PROFILE.Relief : null;
}

function validGridSize(width: number, height: number): number | null {
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width < 1 || height < 1) return null;
  const px = width * height;
  return Number.isSafeInteger(px) && px > 0 ? px : null;
}

function resolveLift3dKernel(kernelOverride?: Scene3dWasmKernel | null): Scene3dWasmKernel | null {
  const kernel = kernelOverride ?? getReadyScene3dWasmKernel();
  if (!kernel) return null;
  const raw = kernel.getRawAccess();
  return raw.isDisposed() || !raw.hasLift3dDepthAndSymmetry || !raw.lift3dBuildDepthAndSymmetry ? null : kernel;
}

function getOrCreateLift3dArena(
  kernel: Scene3dWasmKernel,
  px: number,
  needLuminance: boolean,
  needOutHeights: boolean,
): Lift3dArenaCache | null {
  let entry = lift3dArenaCache.get(kernel);
  if (!entry || entry.arena.getStats().disposed) {
    const arena = createScene3dPersistentArena(kernel);
    if (!arena) return null;
    entry = {
      arena,
      cells: arena.allocU8("lift3d_cells", px, 16),
      paramsBytes: arena.allocU8("lift3d_params_f64", SCENE3D_LIFT3D_PARAMS_LEN * 8, 16),
      summaryBytes: arena.allocU8("lift3d_summary_f64", SCENE3D_LIFT3D_SUMMARY_LEN * 8, 16),
      luminanceBytes: null, outHeightsBytes: null,
      paramsView: emptyF64Cache(), summaryView: emptyF64Cache(),
      luminanceView: emptyF64Cache(), outHeightsView: emptyF64Cache(),
    };
    lift3dArenaCache.set(kernel, entry);
    const created = entry;
    kernel.getRawAccess().onDispose(() => { lift3dArenaCache.delete(kernel); created.arena.dispose(); });
  }
  // 모든 슬롯 리사이즈·지연 할당을 선행해 memory.buffer detach 안전성을 보장한다.
  entry.cells.resize(px);
  if (needLuminance) {
    entry.luminanceBytes = entry.luminanceBytes
      ? (entry.luminanceBytes.resize(px * 8), entry.luminanceBytes)
      : entry.arena.allocU8("lift3d_luminance_f64", px * 8, 16);
  }
  if (needOutHeights) {
    entry.outHeightsBytes = entry.outHeightsBytes
      ? (entry.outHeightsBytes.resize(px * 8), entry.outHeightsBytes)
      : entry.arena.allocU8("lift3d_out_heights_f64", px * 8, 16);
  }
  return entry;
}

function runDepthOrCombined(
  input: WasmLift3dDepthAndSymmetryInput,
  includeSymmetry: boolean,
  kernelOverride?: Scene3dWasmKernel | null,
): WasmLift3dDepthAndSymmetryResult | null {
  const kernel = resolveLift3dKernel(kernelOverride);
  if (!kernel) return null;
  const px = validGridSize(input.width, input.height);
  if (px === null || input.cells.length !== px || (input.outHeights && input.outHeights.length !== px)) return null;

  const profile = input.profile ?? "round";
  const profileCode = profileToCode(profile);
  if (profileCode === null) return null;
  const isRelief = profile === "relief";
  const gamma = input.reliefGamma ?? 1;
  if (isRelief && (!input.luminance || input.luminance.length !== px || !Number.isFinite(gamma))) return null;

  try {
    const cache = getOrCreateLift3dArena(kernel, px, isRelief, true);
    if (!cache?.outHeightsBytes) return null;
    cache.cells.getView().set(input.cells);
    if (isRelief && input.luminance && cache.luminanceBytes) {
      getF64View(cache.luminanceBytes, px, cache.luminanceView).set(input.luminance);
    }
    const strength = includeSymmetry ? clampUnit(input.symmetryStrength ?? 0) : 0;
    const p = getF64View(cache.paramsBytes, SCENE3D_LIFT3D_PARAMS_LEN, cache.paramsView);
    p[0] = gamma; p[1] = clampUnit(input.edgeTaper ?? 0); p[2] = strength;
    p[3] = 0; p[4] = input.confidentScore ?? DEFAULT_CONFIDENT_SCORE;

    const F = SCENE3D_LIFT3D_FLAG;
    const flags = F.RunDepth | (includeSymmetry ? F.RunFindSymmetry : 0)
      | (includeSymmetry && strength > 0 ? F.RunApplySymmetry : 0)
      | (input.invertRelief === true ? F.InvertRelief : 0)
      | ((input.pinRim ?? !isRelief) ? F.PinRim : 0)
      | ((input.requireConfident ?? true) ? F.RequireConfident : 0);

    const raw = kernel.getRawAccess();
    const rc = Number(raw.lift3dBuildDepthAndSymmetry!(
      input.width >>> 0, input.height >>> 0, cache.cells.ptr,
      isRelief && cache.luminanceBytes ? cache.luminanceBytes.ptr : raw.nullPtr,
      raw.nullPtr, profileCode >>> 0, clampSmoothing(input.smoothing) >>> 0,
      flags >>> 0, cache.paramsBytes.ptr, cache.outHeightsBytes.ptr, cache.summaryBytes.ptr,
    ));
    if (rc < 0) return null;
    const outView = getF64View(cache.outHeightsBytes, px, cache.outHeightsView);
    const heights = input.outHeights ? (input.outHeights.set(outView), input.outHeights) : outView.slice();
    const s = getF64View(cache.summaryBytes, SCENE3D_LIFT3D_SUMMARY_LEN, cache.summaryView);
    return {
      width: input.width, height: input.height, heights, maxDistance: s[0]!, backend: kernel.backend,
      symmetry: { found: s[4]! >= 0.5, axisX: s[1]!, score: s[2]!, confident: s[3]! >= 0.5, applied: s[5]! >= 0.5 },
    };
  } catch { return null; }
}

/** 1) Lift3D 깊이장(챔퍼 거리·명암 정규화·프로파일·마스크 평활화)을 WASM64 상주 아레나로 실행한다. */
export function tryWasmBuildLift3dDepthField(
  input: WasmLift3dDepthFieldInput,
  kernelOverride?: Scene3dWasmKernel | null,
): WasmLift3dDepthFieldResult | null {
  const r = runDepthOrCombined(input, false, kernelOverride);
  return r ? { width: r.width, height: r.height, heights: r.heights, maxDistance: r.maxDistance, backend: r.backend } : null;
}

/** 2) Lift3D 실루엣 좌우대칭 축(`0.5` 간격 IoU + 격자 밖 합집합 보정)을 WASM64로 탐색한다. */
export function tryWasmFindLift3dSymmetryAxis(
  input: WasmLift3dSymmetryAxisInput,
  kernelOverride?: Scene3dWasmKernel | null,
): WasmLift3dSymmetryAxisResult | null {
  const kernel = resolveLift3dKernel(kernelOverride);
  const px = kernel ? validGridSize(input.width, input.height) : null;
  if (!kernel || px === null || input.cells.length !== px) return null;
  try {
    const cache = getOrCreateLift3dArena(kernel, px, false, false);
    if (!cache) return null;
    cache.cells.getView().set(input.cells);
    const p = getF64View(cache.paramsBytes, SCENE3D_LIFT3D_PARAMS_LEN, cache.paramsView);
    p[0] = 1; p[1] = 0; p[2] = 0; p[3] = 0; p[4] = input.confidentScore ?? DEFAULT_CONFIDENT_SCORE;

    const raw = kernel.getRawAccess();
    const rc = Number(raw.lift3dBuildDepthAndSymmetry!(
      input.width >>> 0, input.height >>> 0, cache.cells.ptr, raw.nullPtr, raw.nullPtr,
      SCENE3D_LIFT3D_PROFILE.Round, 0, SCENE3D_LIFT3D_FLAG.RunFindSymmetry,
      cache.paramsBytes.ptr, raw.nullPtr, cache.summaryBytes.ptr,
    ));
    if (rc < 0) return null;
    const s = getF64View(cache.summaryBytes, SCENE3D_LIFT3D_SUMMARY_LEN, cache.summaryView);
    return { found: s[4]! >= 0.5, axisX: s[1]!, score: s[2]!, confident: s[3]! >= 0.5, backend: kernel.backend };
  } catch { return null; }
}

/** 3) 지정 축과 강도로 Lift3D 깊이장을 WASM64 상주 아레나에서 대칭 평균한다. */
export function tryWasmSymmetrizeLift3dHeights(
  input: WasmLift3dSymmetrizeInput,
  kernelOverride?: Scene3dWasmKernel | null,
): WasmLift3dSymmetrizeResult | null {
  const kernel = resolveLift3dKernel(kernelOverride);
  const px = kernel ? validGridSize(input.width, input.height) : null;
  if (!kernel || px === null || input.cells.length !== px || input.heights.length !== px
    || (input.outHeights && input.outHeights.length !== px) || !Number.isFinite(input.axisX)) return null;
  try {
    const cache = getOrCreateLift3dArena(kernel, px, false, true);
    if (!cache?.outHeightsBytes) return null;
    cache.cells.getView().set(input.cells);
    getF64View(cache.outHeightsBytes, px, cache.outHeightsView).set(input.heights);
    const p = getF64View(cache.paramsBytes, SCENE3D_LIFT3D_PARAMS_LEN, cache.paramsView);
    p[0] = 1; p[1] = 0; p[2] = clampUnit(input.strength); p[3] = input.axisX; p[4] = DEFAULT_CONFIDENT_SCORE;

    const raw = kernel.getRawAccess();
    const rc = Number(raw.lift3dBuildDepthAndSymmetry!(
      input.width >>> 0, input.height >>> 0, cache.cells.ptr, raw.nullPtr, raw.nullPtr,
      SCENE3D_LIFT3D_PROFILE.Round, 0, SCENE3D_LIFT3D_FLAG.RunApplySymmetry,
      cache.paramsBytes.ptr, cache.outHeightsBytes.ptr, cache.summaryBytes.ptr,
    ));
    if (rc < 0) return null;
    const outView = getF64View(cache.outHeightsBytes, px, cache.outHeightsView);
    const heights = input.outHeights ? (input.outHeights.set(outView), input.outHeights) : outView.slice();
    const s = getF64View(cache.summaryBytes, SCENE3D_LIFT3D_SUMMARY_LEN, cache.summaryView);
    return { heights, applied: s[5]! >= 0.5, backend: kernel.backend };
  } catch { return null; }
}

/** 4) 원샷 Lift3D 깊이장 + 대칭 축 탐색/조건부 혼합 단일 WASM64 호출. */
export function tryWasmBuildLift3dDepthAndSymmetry(
  input: WasmLift3dDepthAndSymmetryInput,
  kernelOverride?: Scene3dWasmKernel | null,
): WasmLift3dDepthAndSymmetryResult | null {
  return runDepthOrCombined(input, true, kernelOverride);
}

/** 테스트·진단용으로 특정 커널에 바인딩된 Lift3D 상주 아레나 통계를 조회한다. */
export function getLift3dWasmArenaStats(kernelOverride?: Scene3dWasmKernel | null) {
  const kernel = kernelOverride ?? getReadyScene3dWasmKernel();
  if (!kernel) return null;
  return lift3dArenaCache.get(kernel)?.arena.getStats() ?? null;
}
