/**
 * `studio-wasm64-wet-mix` 지연 런타임과 `studio-wet-mix.ts` 사이의 얇은 세션 어댑터.
 *
 * - `wasm64-wet-mix-bridge.ts` 정적 import 금지 — `wasm64-cached-runtime-slots.ts` 지연 슬롯만 사용.
 * - ADR-0018: 진입 여부·지원 조건은 획 시작 시 1회 판정하고, 진입 후 오류는 `WetMixWasmSessionError`로 재전파한다.
 */
import {
  getCachedWetMixRuntimeSlot,
  requestWetMixWasmPrewarmAsync,
  type WetMixWasmCachedSlot,
} from "../wasm64/runtime-bridge/wasm64-cached-runtime-slots";
import type {
  WetMixWasmDabInput,
  WetMixWasmMixModel,
  WetMixWasmSession,
  WetMixWasmStampParams,
} from "../wasm64/runtime-bridge/wasm64-wet-mix-bridge";
import { createRetouchDabPath, type RetouchDab } from "../workspace/retouch-dab-path";
import {
  trackRetouchTouchedArea,
  type RetouchDirtyRect,
  type RetouchStrokeSession,
  type RetouchStrokeSessionOptions,
} from "../workspace/retouch-stroke-session";
import { resolveStudioHandFeelMediaLoadV1, studioHandFeelTravelSpeedV1 } from "./hand-feel-media-load";
import { getPhysicalMediaBridgeRuntime } from "./studio-watercolor-and-bristle-enhancements";
import type { WetMixPixelPoint, WetMixSettings } from "./studio-wet-mix";

const WET_MIX_MAX_DABS = 2000;
const WET_MIX_STEP_RATIO = 0.35;
const MAX_WASM_RADIUS_PX = 512;
const MAX_SINGLE_ROI_PIXELS = 4_096 * 4_096;
const MAX_U32 = 0xffff_ffff;
const taggedWasmErrors = new WeakSet<object>();

export class WetMixWasmSessionError extends Error {
  constructor(message: string, cause?: unknown) {
    super(message, cause !== undefined ? { cause } : undefined);
    this.name = "WetMixWasmSessionError";
    taggedWasmErrors.add(this);
  }
}

export function isWetMixWasmSessionError(error: unknown): boolean {
  return error instanceof WetMixWasmSessionError
    || (typeof error === "object" && error !== null && taggedWasmErrors.has(error));
}

function asWasmError(error: unknown, stage: string): WetMixWasmSessionError {
  if (error instanceof WetMixWasmSessionError) return error;
  return new WetMixWasmSessionError(`WASM 유화 혼색(${stage}) 실패: ${error instanceof Error ? error.message : String(error)}`, error);
}

const clamp01 = (v: number): number => (!Number.isFinite(v) ? 0 : v < 0 ? 0 : v > 1 ? 1 : v);
const clampCh = (v: number): number => (!Number.isFinite(v) ? 0 : v < 0 ? 0 : v > 255 ? 255 : v);
const jitterSeedOf = (p: WetMixPixelPoint): number =>
  (Math.imul(Math.round(p.x * 16), 0x2c1b_3c6d) ^ Math.imul(Math.round(p.y * 16), 0x297a_2d39)) >>> 0;

export type ApplyVividEdgeFn = (
  data: Uint8ClampedArray,
  width: number,
  height: number,
  options: { readonly strength01: number },
) => unknown;

type BaseStampParams = Omit<WetMixWasmStampParams, "jitterSeed" | "dabIndexBase" | "resetWellAndLoad">;

/**
 * 지원 조건 단일 판정:
 * - `useSpeedLoad`: Rust(dab 간격)·JS(raw pointer 간격) 불일치 방지를 위해 JS에서 계산해 전달한다.
 * - `bristleStreak > 0`: 분할 호출 시 다음 도장을 `lookaheadNext`로 전달해 접선을 일치시킨다.
 */
export function resolveWetMixWasmMixModel(
  data: Uint8ClampedArray, w: number, h: number, settings: WetMixSettings, _oneShot?: boolean,
): WetMixWasmMixModel | null {
  if (!Number.isInteger(w) || !Number.isInteger(h) || w <= 0 || h <= 0) return null;
  if (w > MAX_U32 || h > MAX_U32 || w * h > MAX_SINGLE_ROI_PIXELS || data.length < w * h * 4) return null;
  if (clamp01(settings.strength) <= 0 || settings.radiusPx > MAX_WASM_RADIUS_PX) return null;
  if (settings.tip || clamp01(settings.perBristleColorJitter ?? 0) > 0) return null;
  if ((settings.alphaThreshold ?? 0) > 0) return null;
  if (settings.kubelkaMunkFast) return getPhysicalMediaBridgeRuntime() === null ? "km7" : null;
  const model = settings.mixModel ?? "lerp";
  if (model === "lerp" || model === "ryb") return model;
  return model === "spectral-wgm" && settings.spectralBands === 7 ? "km7" : null;
}

function createDabSpeeds(dabs: readonly RetouchDab[], radiusPx: number) {
  const arc: number[] = [], speeds: number[] = [];
  let from: WetMixPixelPoint | null = null, walked = 0, measured = 0, segment = 0;
  return {
    add(points: readonly WetMixPixelPoint[]): void {
      for (const point of points) {
        const travel = from ? Math.hypot(point.x - from.x, point.y - from.y) : 0;
        arc.push(from ? arc[arc.length - 1]! + travel : 0);
        speeds.push(from ? studioHandFeelTravelSpeedV1(travel, radiusPx) : 0);
        from = point;
      }
    },
    at(index: number, ended: boolean): number | null {
      for (; measured < index; measured += 1) {
        walked += Math.hypot(dabs[measured + 1]!.x - dabs[measured]!.x, dabs[measured + 1]!.y - dabs[measured]!.y);
      }
      while (segment + 1 < arc.length && arc[segment + 1]! < walked) segment += 1;
      if (walked <= 1e-6) return 0;
      if (segment + 1 >= arc.length && !ended) return null;
      return speeds[Math.min(segment + 1, speeds.length - 1)] ?? 0;
    },
  };
}

function buildBaseParams(s: WetMixSettings, safeRadius: number, mixModel: WetMixWasmMixModel): BaseStampParams {
  return {
    radiusPx: safeRadius, hardness: clamp01(s.hardness), strength: clamp01(s.strength),
    wetness: clamp01(s.wetness), pickup: clamp01(s.pickup),
    paintR: clampCh(s.paintColor.r), paintG: clampCh(s.paintColor.g), paintB: clampCh(s.paintColor.b),
    loadDepletion: clamp01(s.loadDepletion ?? 0), bristleStreak: clamp01(s.bristleStreak ?? 0),
    paperGrainDepth: clamp01(s.paperGrainDepth ?? 0), solventDilution: clamp01(s.solventDilution ?? 0),
    blur: clamp01(s.blur ?? 0), blurJitter: clamp01(s.blurJitter ?? 0),
    wetnessJitter: clamp01(s.wetnessJitter ?? 0), initialLoad: clamp01(s.initialLoad ?? 1),
    mixModel, useSpeedLoad: false, familyOil: s.mixModel === "spectral-wgm",
  };
}

function flushDirtyInto(session: WetMixWasmSession, data: Uint8ClampedArray, w: number, h: number): void {
  const { x, y, width: dw, height: dh, rgba } = session.readDirtyRgba();
  if (!rgba || dw <= 0 || dh <= 0) return;
  if (x < 0 || y < 0 || x + dw > w || y + dh > h) {
    throw new WetMixWasmSessionError(`WASM 유화 혼색 더티 영역 경계 초과: (${String(x)},${String(y)} ${String(dw)}x${String(dh)})`);
  }
  const srcRowBytes = dw * 4, dstStride = w * 4;
  for (let row = 0; row < dh; row += 1) {
    const srcOff = row * srcRowBytes;
    data.set(rgba.subarray(srcOff, srcOff + srcRowBytes), (y + row) * dstStride + x * 4);
  }
}

function stampBatch(
  session: WetMixWasmSession, batch: readonly RetouchDab[], speeds: readonly number[],
  dabIndexBase: number, wellInit: boolean, jitterSeed: number, base: BaseStampParams,
  nextAfterBatch?: RetouchDab,
): void {
  const family = base.familyOil ? "oil" : "wash";
  if ((base.blur ?? 0) <= 0) {
    const scaled: WetMixWasmDabInput[] = new Array(batch.length);
    for (let i = 0; i < batch.length; i += 1) {
      const d = batch[i]!;
      const cov = resolveStudioHandFeelMediaLoadV1({ speed: speeds[i]!, family }).coverageScale;
      scaled[i] = { x: d.x, y: d.y, size: d.size, strength: d.strength * cov };
    }
    session.stampDabs(scaled, { ...base, jitterSeed, dabIndexBase, resetWellAndLoad: !wellInit, lookaheadNext: nextAfterBatch });
    return;
  }
  let offset = 0, initialized = wellInit;
  while (offset < batch.length) {
    const cov = resolveStudioHandFeelMediaLoadV1({ speed: speeds[offset]!, family }).coverageScale;
    let end = offset + 1;
    while (end < batch.length && resolveStudioHandFeelMediaLoadV1({ speed: speeds[end]!, family }).coverageScale === cov) end += 1;
    session.stampDabs(batch.slice(offset, end), {
      ...base, strength: base.strength * cov, jitterSeed, dabIndexBase: dabIndexBase + offset,
      resetWellAndLoad: !initialized, lookaheadNext: end < batch.length ? batch[end] : nextAfterBatch,
    });
    initialized = true;
    offset = end;
  }
}

function createBoundSession(slot: WetMixWasmCachedSlot, data: Uint8ClampedArray, w: number, h: number): WetMixWasmSession {
  let session: WetMixWasmSession | null = null;
  try {
    session = slot.createSession(w, h, "single-roi");
    if (!session) throw new WetMixWasmSessionError("WASM 유화 혼색 세션 생성이 null을 반환했습니다.");
    const byteLen = w * h * 4;
    session.uploadTile(0, 0, w, h, data.length === byteLen ? data : data.subarray(0, byteLen));
    return session;
  } catch (error) {
    try { session?.destroy(); } catch { /* preserve primary WASM error */ }
    throw asWasmError(error, "init");
  }
}

export function tryCreateWetMixWasmStrokeSession(
  data: Uint8ClampedArray, w: number, h: number, settings: WetMixSettings,
  { dabLimit = WET_MIX_MAX_DABS, beforeDab }: RetouchStrokeSessionOptions,
  applyVividEdge: ApplyVividEdgeFn,
): RetouchStrokeSession | null {
  const mixModel = resolveWetMixWasmMixModel(data, w, h, settings, false);
  if (!mixModel) return null;
  const slot = getCachedWetMixRuntimeSlot();
  if (!slot) { requestWetMixWasmPrewarmAsync(); return null; }

  const safeRadius = Number.isFinite(settings.radiusPx) ? Math.max(1, settings.radiusPx) : 1;
  const path = createRetouchDabPath(safeRadius * WET_MIX_STEP_RATIO, dabLimit);
  const dabs = path.dabs;
  const speeds = createDabSpeeds(dabs, safeRadius);
  const base = buildBaseParams(settings, safeRadius, mixModel);
  const area = trackRetouchTouchedArea(w, h, safeRadius, beforeDab);
  const session = createBoundSession(slot, data, w, h);

  let jitterSeed = 0, stamped = 0, wellInit = false, ended = false, destroyed = false;
  const dispose = () => { if (!destroyed) { destroyed = true; session.destroy(); } };
  const stampReady = (): RetouchDirtyRect | null => {
    const batch: RetouchDab[] = [], batchSpeeds: number[] = [];
    let scan = stamped;
    while (scan < dabs.length) {
      if (!ended && (base.bristleStreak ?? 0) > 0 && scan + 1 >= dabs.length) break;
      const speed = speeds.at(scan, ended);
      if (speed === null) break;
      batch.push(dabs[scan]!);
      batchSpeeds.push(speed);
      scan += 1;
    }
    if (batch.length === 0) return null;
    const nextAfterBatch = !ended ? dabs[scan] : undefined;
    for (const d of batch) area.touch(d, Math.max(1, safeRadius * d.size));
    try {
      stampBatch(session, batch, batchSpeeds, stamped, wellInit, jitterSeed, base, nextAfterBatch);
      wellInit = true;
      stamped = scan;
      flushDirtyInto(session, data, w, h);
    } catch (error) {
      try { dispose(); } catch { /* preserve primary failure */ }
      throw asWasmError(error, "stamp");
    }
    return area.take();
  };

  return {
    extend(added) {
      const first = added[0];
      if (!first || ended) return null;
      if (dabs.length === 0) jitterSeed = jitterSeedOf(first);
      speeds.add(added);
      path.extend(added);
      return stampReady();
    },
    finish() {
      if (ended) return null;
      ended = true;
      try {
        path.end();
        const touched = stampReady();
        const vividEdge = clamp01(settings.vividEdgeStrength ?? 0);
        if (vividEdge <= 0 || dabs.length === 0) return touched;
        const whole = { x: 0, y: 0, width: w, height: h };
        beforeDab?.(whole);
        applyVividEdge(data, w, h, { strength01: vividEdge });
        return whole;
      } finally {
        try { dispose(); } catch { /* ignore teardown failure */ }
      }
    },
  };
}

export function tryRunWetMixWasmOneShot(
  data: Uint8ClampedArray, w: number, h: number, points: readonly WetMixPixelPoint[],
  settings: WetMixSettings, options: RetouchStrokeSessionOptions | undefined,
  applyVividEdge: ApplyVividEdgeFn,
): boolean {
  if (points.length === 0) return false;
  const mixModel = resolveWetMixWasmMixModel(data, w, h, settings, true);
  if (!mixModel) return false;
  const slot = getCachedWetMixRuntimeSlot();
  if (!slot) { requestWetMixWasmPrewarmAsync(); return false; }

  const safeRadius = Number.isFinite(settings.radiusPx) ? Math.max(1, settings.radiusPx) : 1;
  const path = createRetouchDabPath(safeRadius * WET_MIX_STEP_RATIO, options?.dabLimit ?? WET_MIX_MAX_DABS);
  const speeds = createDabSpeeds(path.dabs, safeRadius);
  const jitterSeed = jitterSeedOf(points[0]!);
  speeds.add(points);
  path.extend(points);
  path.end();
  const dabs = path.dabs;
  if (dabs.length === 0) return true;

  const batchSpeeds: number[] = new Array(dabs.length);
  for (let i = 0; i < dabs.length; i += 1) batchSpeeds[i] = speeds.at(i, true) ?? 0;
  if (options?.beforeDab) {
    const area = trackRetouchTouchedArea(w, h, safeRadius, options.beforeDab);
    for (const d of dabs) area.touch(d, Math.max(1, safeRadius * d.size));
  }

  const session = createBoundSession(slot, data, w, h);
  try {
    stampBatch(session, dabs, batchSpeeds, 0, false, jitterSeed, buildBaseParams(settings, safeRadius, mixModel));
    flushDirtyInto(session, data, w, h);
  } catch (error) {
    throw asWasmError(error, "one-shot");
  } finally {
    try { session.destroy(); } catch { /* ignore teardown failure */ }
  }

  const vividEdge = clamp01(settings.vividEdgeStrength ?? 0);
  if (vividEdge > 0) {
    options?.beforeDab?.({ x: 0, y: 0, width: w, height: h });
    applyVividEdge(data, w, h, { strength01: vividEdge });
  }
  return true;
}
