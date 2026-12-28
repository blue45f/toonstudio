/**
 * 비-인과 라이브 동적 브러시의 프레임당 할당 제거, 증분 고정 도장 커서, 유휴 백킹 파기 컨트롤러.
 */
import { studioBrushDabInputFieldsAreActive } from "../brush/studio-brush-dab-input-fields";
import { studioBrushStrokeDistanceOpacity } from "../brush/studio-brush-density-profile";
import { normalizeStudioBrushDynamicsSample, resolveNormalizedStudioBrushDynamics } from "../brush/studio-brush-dynamics-evaluate";
import { clamp, clamp01, finiteNumber, INTERNAL_DEFAULT_SETTINGS, normalizeSignedDegrees, normalizeUnsignedDegrees, uint32 } from "../brush/studio-brush-dynamics-normalize";
import { resolveStudioBrushScatterStampCount, studioBrushScatterAxisOffset, studioBrushScatterCountOf, studioBrushTipFlipFor } from "../brush/studio-brush-dynamics-scatter-count";
import {
  applyStudioDynamicBrushMinimumDiameterRatio, MAX_POINTER_SPEED, STUDIO_BRUSH_DYNAMICS_PROPERTY_LIMITS, STUDIO_DYNAMIC_BRUSH_DAB_CAP_RANGE, studioDynamicBrushContactFactor,
  type NormalizedStudioBrushDynamicsSettings, type StudioBrushDynamicsRecipe, type StudioBrushDynamicsSample, type StudioDynamicBrushDab, type StudioDynamicBrushSegmentStartFrame,
} from "../brush/studio-brush-dynamics-types";
import { isStudioBrushInOutTaperIdentity } from "../brush/studio-brush-inout-taper";
import { renderStudioDynamicBrushCoverageMark, type StudioDynamicBrushCoverageMark } from "../studio-dynamic-brush-coverage-renderer";
import { releaseStudioLiveOverlayCanvas } from "./studio-live-overlay-canvas-cleanup";

const PLAN_MAX_COORDINATE_ABS = 1_000_000;
const POINT_EPSILON = 1e-6;
const POINT_EPSILON_SQ = POINT_EPSILON * POINT_EPSILON;
const DEFAULT_MAX_DABS = 8_192;
const MIN_SCRATCH_LENGTH = 64;

/** 활성 세션 중 `activeCanvas` 백킹을 유지한 뒤 `1×1` 로 회수하는 유휴 시간(ms). */
export const STUDIO_LIVE_COVERAGE_IDLE_PARK_MS = 20_000;

export interface IncrementalFixedStampSource {
  readonly points: readonly number[];
  readonly pressures: readonly number[];
  readonly tangentialPressures: readonly number[];
  readonly speeds: readonly number[];
  readonly tiltXs: readonly number[];
  readonly tiltYs: readonly number[];
  readonly twists: readonly number[];
}

export interface KitSuffixScratch {
  points: Float64Array;
  pressures: Float64Array;
  reindexed: StudioDynamicBrushDab[];
}

export function createKitSuffixScratch(): KitSuffixScratch {
  return { points: new Float64Array(MIN_SCRATCH_LENGTH), pressures: new Float64Array(MIN_SCRATCH_LENGTH / 2), reindexed: [] };
}

function nextCapacity(current: number, required: number): number {
  let next = Math.max(MIN_SCRATCH_LENGTH, current);
  while (next < required) next *= 2;
  return next;
}

/**
 * `Float64Array` 입력은 `subarray` 무복사 뷰를 반환하고, 일반 배열은 재사용 스크래치 버퍼에
 * 채운 `subarray` 뷰를 반환한다. `planStudioWebDrawingKitOwnedDabs`의 `pathFromFlat`은
 * `.length`와 숫자 인덱스만 읽고 입력을 보관하지 않으므로 불변성이 보존된다.
 */
export function sliceNumericWindowView(
  source: readonly number[] | Float64Array,
  start: number,
  end: number,
  scratch: Float64Array,
): { readonly view: readonly number[]; readonly buffer: Float64Array } {
  const safeStart = Math.max(0, Math.min(source.length, Math.trunc(start)));
  const safeEnd = Math.max(safeStart, Math.min(source.length, Math.trunc(end)));
  if (source instanceof Float64Array) {
    return { view: source.subarray(safeStart, safeEnd) as unknown as readonly number[], buffer: scratch };
  }
  const count = safeEnd - safeStart;
  const buffer = count > scratch.length ? new Float64Array(nextCapacity(scratch.length, count)) : scratch;
  for (let i = 0; i < count; i += 1) buffer[i] = source[safeStart + i] ?? 0;
  return { view: buffer.subarray(0, count) as unknown as readonly number[], buffer };
}

export function prepareKitSuffixViews(
  points: readonly number[] | Float64Array,
  pressures: readonly number[] | Float64Array,
  startPointIndex: number,
  pointPairCount: number,
  scratch: KitSuffixScratch,
): { readonly points: readonly number[]; readonly pressures: readonly number[] } {
  const pointSlice = sliceNumericWindowView(points, startPointIndex * 2, pointPairCount * 2, scratch.points);
  scratch.points = pointSlice.buffer;
  const pressureSlice = sliceNumericWindowView(pressures, startPointIndex, pointPairCount, scratch.pressures);
  scratch.pressures = pressureSlice.buffer;
  return { points: pointSlice.view, pressures: pressureSlice.view };
}

/**
 * `planStudioWebDrawingKitOwnedDabs`가 새로 만든 도장 배열을 스프레드 복제 없이 재색인한다.
 * 동결된 도장만 얕은 복사로 대체해 외부 불변 참조 오염을 막는다.
 */
export function reindexKitSuffixDabs(
  suffixRaw: StudioDynamicBrushDab[],
  startOffset: number,
  nextDabIndex: number,
  baseDistance: number,
  scratch: KitSuffixScratch,
): StudioDynamicBrushDab[] {
  const safeOffset = Math.max(0, Math.min(suffixRaw.length, Math.trunc(startOffset)));
  const count = suffixRaw.length - safeOffset;
  if (count <= 0) {
    scratch.reindexed.length = 0;
    return scratch.reindexed;
  }
  const apply = (dab: StudioDynamicBrushDab, offset: number): StudioDynamicBrushDab => {
    const index = nextDabIndex + offset;
    const distanceFromStrokeStart = baseDistance + (dab.distanceFromStrokeStart ?? 0);
    if (Object.isFrozen(dab)) return { ...dab, index, distanceFromStrokeStart };
    dab.index = index;
    dab.distanceFromStrokeStart = distanceFromStrokeStart;
    return dab;
  };
  let appliedUpTo = 0;
  if (safeOffset === 0) {
    let allMutable = true;
    for (let i = 0; i < count; i += 1) {
      const dab = suffixRaw[i]!;
      if (Object.isFrozen(dab)) { allMutable = false; break; }
      dab.index = nextDabIndex + i;
      dab.distanceFromStrokeStart = baseDistance + (dab.distanceFromStrokeStart ?? 0);
      appliedUpTo = i + 1;
    }
    if (allMutable) return suffixRaw;
  }
  scratch.reindexed.length = count;
  for (let i = 0; i < count; i += 1) {
    const dab = suffixRaw[safeOffset + i]!;
    scratch.reindexed[i] = safeOffset === 0 && i < appliedUpTo ? dab : apply(dab, i);
  }
  return scratch.reindexed;
}

interface SanitizedPoint { x: number; y: number; sourceIndex: number; cumulative: number; }
interface StationState { readonly x: number; readonly y: number; readonly sourcePos: number; readonly direction: number; readonly distance: number; readonly stampIndex: number; readonly stampCount: number; }

interface PendingCursorState {
  stationIndex: number;
  nextStampIndex: number;
  nextDistance: number;
  previousStationDistance: number | null;
  previousSegmentFrame: StudioDynamicBrushSegmentStartFrame | undefined;
  stationGap: number;
  samplerUpperIndex: number;
  emittedDabs: number;
  pendingStation: StationState | null;
  pendingExtraOffset: number;
}

export interface FixedStampIncrementalCursor extends PendingCursorState {
  readonly settings: NormalizedStudioBrushDynamicsSettings;
  readonly maxDabs: number;
  readonly perStationCap: number;
  readonly stationCap: number;
  readonly sanitized: SanitizedPoint[];
  processedSourcePairs: number;
}

export type FixedStampBatchPlan =
  | { readonly kind: "fallback" }
  | {
      readonly kind: "incremental";
      readonly cursor: FixedStampIncrementalCursor;
      readonly dabs: StudioDynamicBrushDab[];
      readonly tailDabs: StudioDynamicBrushDab[];
      readonly pending: PendingCursorState;
    };

/**
 * 전체 경로 길이·후처리 필터가 과거 도장을 바꾸지 않는 브러시인지 판정한다.
 * 채널 길이가 좌표 쌍 수와 같으면 `sourceProgress * (len - 1)`에서 `N - 1`이 상쇄되어
 * 구간 `[k, k+1]`의 보간 결과가 향후 추가되는 점과 무관하다.
 */
export function canUseIncrementalFixedStampCursor(
  settings: NormalizedStudioBrushDynamicsSettings,
  source: IncrementalFixedStampSource,
): boolean {
  if (settings.motionFilter || settings.pressureSmoothing || settings.taper.enabled || studioBrushDabInputFieldsAreActive(settings)) return false;
  const csp = settings.cspBrushExtensions;
  if (csp && (csp.sharpCorner.enabled || csp.ruledLine.mode !== "none" || !isStudioBrushInOutTaperIdentity(csp.inOutTaper) || csp.dwellBuildup.enabled || csp.patternBrush.motif !== "none")) return false;
  const pairCount = Math.floor(source.points.length / 2);
  return source.pressures.length === pairCount && source.tangentialPressures.length === pairCount
    && source.speeds.length === pairCount && source.tiltXs.length === pairCount
    && source.tiltYs.length === pairCount && source.twists.length === pairCount;
}

export function createFixedStampIncrementalCursor(
  settings: NormalizedStudioBrushDynamicsSettings,
  baseWidth: number,
  baseOpacity: number,
  seed: number,
  rawMaxDabs: number,
): FixedStampIncrementalCursor {
  const width = clamp(finiteNumber(baseWidth, INTERNAL_DEFAULT_SETTINGS.width.base), settings.width.min, settings.width.max);
  const opacity = clamp(finiteNumber(baseOpacity, INTERNAL_DEFAULT_SETTINGS.opacity.base), settings.opacity.min, settings.opacity.max);
  const spacing = settings.spacingRatio === null ? settings.spacing.base : clamp(width * settings.spacingRatio, settings.spacing.min, settings.spacing.max);
  const scatter = settings.scatterRatio === null ? settings.scatter.base : clamp(width * settings.scatterRatio, settings.scatter.min, settings.scatter.max);
  const effective: NormalizedStudioBrushDynamicsSettings = {
    ...settings, seed: uint32(seed, settings.seed),
    width: { ...settings.width, base: width }, opacity: { ...settings.opacity, base: opacity },
    spacing: { ...settings.spacing, base: spacing }, scatter: { ...settings.scatter, base: scatter },
  };
  const maxDabs = Math.trunc(clamp(finiteNumber(rawMaxDabs, DEFAULT_MAX_DABS), STUDIO_DYNAMIC_BRUSH_DAB_CAP_RANGE.min, STUDIO_DYNAMIC_BRUSH_DAB_CAP_RANGE.max));
  const perStationCap = maxDabs >= 2 ? Math.max(1, Math.min(studioBrushScatterCountOf(effective), Math.floor(maxDabs / 2))) : 1;
  return {
    settings: effective, maxDabs, perStationCap, stationCap: Math.max(1, Math.floor(maxDabs / perStationCap)),
    sanitized: [], processedSourcePairs: 0, stationIndex: 0, nextStampIndex: 0, nextDistance: 0,
    previousStationDistance: null, previousSegmentFrame: undefined, stationGap: 0, samplerUpperIndex: 1,
    emittedDabs: 0, pendingStation: null, pendingExtraOffset: 0,
  };
}

function ingestSourcePoints(cursor: FixedStampIncrementalCursor, source: IncrementalFixedStampSource): boolean {
  const pairCount = Math.floor(source.points.length / 2);
  if (pairCount < cursor.processedSourcePairs) return false;
  const sanitized = cursor.sanitized;
  for (let pairIndex = cursor.processedSourcePairs; pairIndex < pairCount; pairIndex += 1) {
    const rawX = source.points[pairIndex * 2], rawY = source.points[pairIndex * 2 + 1];
    if (typeof rawX !== "number" || !Number.isFinite(rawX) || typeof rawY !== "number" || !Number.isFinite(rawY)) continue;
    const x = clamp(rawX, -PLAN_MAX_COORDINATE_ABS, PLAN_MAX_COORDINATE_ABS);
    const y = clamp(rawY, -PLAN_MAX_COORDINATE_ABS, PLAN_MAX_COORDINATE_ABS);
    const previous = sanitized[sanitized.length - 1];
    if (previous) {
      const dx = x - previous.x, dy = y - previous.y;
      if (dx * dx + dy * dy <= POINT_EPSILON_SQ) {
        previous.x = x; previous.y = y; previous.sourceIndex = pairIndex;
        const before = sanitized[sanitized.length - 2];
        if (before) previous.cumulative = before.cumulative + Math.hypot(x - before.x, y - before.y);
        continue;
      }
      sanitized.push({ x, y, sourceIndex: pairIndex, cumulative: previous.cumulative + Math.hypot(dx, dy) });
    } else sanitized.push({ x, y, sourceIndex: pairIndex, cumulative: 0 });
  }
  cursor.processedSourcePairs = pairCount;
  return true;
}

function sampleLinear(values: readonly number[], pos: number, fallback: number, min: number, max: number): number {
  const maxIndex = values.length - 1;
  if (maxIndex < 0) return fallback;
  const clampedPos = Math.min(maxIndex, Math.max(0, pos));
  const lowerIdx = Math.floor(clampedPos), upperIdx = Math.min(maxIndex, Math.ceil(clampedPos));
  const lower = clamp(finiteNumber(values[lowerIdx], fallback), min, max);
  const upper = clamp(finiteNumber(values[upperIdx], lower), min, max);
  return clamp(lower + (upper - lower) * (clampedPos - lowerIdx), min, max);
}

function sampleTwist(values: readonly number[], pos: number): number {
  const maxIndex = values.length - 1;
  if (maxIndex < 0) return 0;
  const clampedPos = Math.min(maxIndex, Math.max(0, pos));
  const lowerIdx = Math.floor(clampedPos), upperIdx = Math.min(maxIndex, Math.ceil(clampedPos));
  const lower = clamp(finiteNumber(values[lowerIdx], 0), 0, 359);
  const upper = clamp(finiteNumber(values[upperIdx], lower), 0, 359);
  return normalizeUnsignedDegrees(normalizeSignedDegrees(lower + normalizeSignedDegrees(upper - lower) * (clampedPos - lowerIdx)));
}

function recipeForStation(station: StationState, stampIndex: number, source: IncrementalFixedStampSource, settings: NormalizedStudioBrushDynamicsSettings): StudioBrushDynamicsRecipe {
  const sample: StudioBrushDynamicsSample = {
    pressure: sampleLinear(source.pressures, station.sourcePos, settings.fallbackPressure, 0, 1),
    tangentialPressure: sampleLinear(source.tangentialPressures, station.sourcePos, 0, -1, 1),
    speed: sampleLinear(source.speeds, station.sourcePos, 0, 0, MAX_POINTER_SPEED),
    tiltX: sampleLinear(source.tiltXs, station.sourcePos, 0, -90, 90),
    tiltY: sampleLinear(source.tiltYs, station.sourcePos, 0, -90, 90),
    twist: sampleTwist(source.twists, station.sourcePos),
    direction: station.direction,
    stampIndex,
  };
  return resolveNormalizedStudioBrushDynamics(normalizeStudioBrushDynamicsSample(sample, settings), settings);
}

function clonePending(cursor: PendingCursorState): PendingCursorState {
  return {
    stationIndex: cursor.stationIndex, nextStampIndex: cursor.nextStampIndex, nextDistance: cursor.nextDistance,
    previousStationDistance: cursor.previousStationDistance, previousSegmentFrame: cursor.previousSegmentFrame,
    stationGap: cursor.stationGap, samplerUpperIndex: cursor.samplerUpperIndex, emittedDabs: cursor.emittedDabs,
    pendingStation: cursor.pendingStation, pendingExtraOffset: cursor.pendingExtraOffset,
  };
}

/**
 * 잠긴 앞 구간(`distance < sanitized[len - 2].cumulative`) 안에서만 고정 도장을 커서에 O(추가분)으로 계획하고,
 * 마지막 선분(`[safeDistance, totalLength)`)은 커서를 진행하지 않는 임시 미리보기 꼬리(`tailDabs`)로 분리 반환한다.
 */
export function planFixedStampBatch(
  existingCursor: FixedStampIncrementalCursor | undefined,
  settings: NormalizedStudioBrushDynamicsSettings,
  baseWidth: number,
  baseOpacity: number,
  seed: number,
  rawMaxDabs: number,
  source: IncrementalFixedStampSource,
  paintedCount: number,
  room: number,
): FixedStampBatchPlan {
  if (!canUseIncrementalFixedStampCursor(settings, source)) return { kind: "fallback" };
  const cursor = existingCursor ?? createFixedStampIncrementalCursor(settings, baseWidth, baseOpacity, seed, rawMaxDabs);
  if (!ingestSourcePoints(cursor, source) || cursor.sanitized.length < 3) return { kind: "fallback" };
  const sanitized = cursor.sanitized;
  const totalLength = sanitized[sanitized.length - 1]!.cumulative;
  const safeDistance = sanitized[sanitized.length - 2]!.cumulative;
  if (!(totalLength > POINT_EPSILON)) {
    return { kind: "incremental", cursor, dabs: [], tailDabs: [], pending: clonePending(cursor) };
  }
  const pending = clonePending(cursor);
  const dabs: StudioDynamicBrushDab[] = [];
  const eff = cursor.settings;
  const minSpacing = STUDIO_BRUSH_DYNAMICS_PROPERTY_LIMITS.spacing.min;

  const advanceDabs = (
    state: PendingCursorState,
    out: StudioDynamicBrushDab[],
    skipTarget: number,
    distanceLimit: number,
    maxUpperIndex: number,
    limitCount: number,
    requireProgressBelowOne: boolean,
  ): void => {
    const emitDab = (station: StationState, recipe: StudioBrushDynamicsRecipe, stampIndex: number, distanceFromPrevious: number): void => {
      state.stationGap = distanceFromPrevious || state.stationGap;
      const size = clamp(applyStudioDynamicBrushMinimumDiameterRatio(recipe.size, eff.width.base, eff.minimumDiameterRatio), STUDIO_BRUSH_DYNAMICS_PROPERTY_LIMITS.width.min, STUDIO_BRUSH_DYNAMICS_PROPERTY_LIMITS.width.max);
      const opacity = clamp01(recipe.opacity * studioBrushStrokeDistanceOpacity(eff, station.distance, stampIndex, recipe, station.direction, state.stationGap));
      const contactFactor = studioDynamicBrushContactFactor(size, opacity, recipe.flow);
      const prevFrame = state.previousSegmentFrame;
      const contactLoadFromStrokeStart = prevFrame ? (prevFrame.contactLoadFromStrokeStart ?? 0) + distanceFromPrevious * ((prevFrame.contactFactor ?? contactFactor) + contactFactor) / 2 : 0;
      const [scatterX, scatterY] = studioBrushScatterAxisOffset(eff, recipe.scatterOffsetX, recipe.scatterOffsetY, station.direction);
      const progress = station.distance / totalLength;
      if (state.emittedDabs >= skipTarget && (!requireProgressBelowOne || progress < 1)) {
        out.push({
          index: stampIndex, progress, sourceX: station.x, sourceY: station.y,
          direction: station.direction, distanceFromPrevious, distanceFromStrokeStart: station.distance,
          contactLoadFromStrokeStart, contactFactor, ...(prevFrame ? { segmentStartFrame: prevFrame } : {}),
          x: station.x + scatterX, y: station.y + scatterY, size, opacity, flow: recipe.flow, spacing: recipe.spacing,
          scatter: recipe.scatter, angle: recipe.angle, roundness: recipe.roundness, ...studioBrushTipFlipFor(eff, stampIndex),
        });
      }
      state.previousSegmentFrame = {
        index: stampIndex, sourceX: station.x, sourceY: station.y, direction: station.direction,
        size, roundness: recipe.roundness, distanceFromStrokeStart: station.distance, contactLoadFromStrokeStart, contactFactor,
      };
      state.emittedDabs += 1;
    };

    while (out.length < limitCount && state.emittedDabs < cursor.maxDabs) {
      if (state.pendingStation) {
        if (state.pendingExtraOffset < state.pendingStation.stampCount) {
          const stampIndex = state.pendingStation.stampIndex + state.pendingExtraOffset;
          emitDab(state.pendingStation, recipeForStation(state.pendingStation, stampIndex, source, eff), stampIndex, 0);
          state.pendingExtraOffset += 1;
          continue;
        }
        state.pendingStation = null; state.pendingExtraOffset = 0;
      }
      if (state.stationIndex >= cursor.stationCap || state.nextDistance >= distanceLimit) break;
      const distance = state.nextDistance;
      while (state.samplerUpperIndex < maxUpperIndex && sanitized[state.samplerUpperIndex]!.cumulative < distance) state.samplerUpperIndex += 1;
      const lower = sanitized[state.samplerUpperIndex - 1]!, upper = sanitized[state.samplerUpperIndex]!;
      const segLen = upper.cumulative - lower.cumulative;
      const amount = segLen > POINT_EPSILON ? clamp01((distance - lower.cumulative) / segLen) : 0;
      const stampIndex = state.nextStampIndex;
      const stampCount = Math.min(cursor.perStationCap, resolveStudioBrushScatterStampCount(eff, stampIndex));
      const station: StationState = {
        x: distance <= POINT_EPSILON ? sanitized[0]!.x : lower.x + (upper.x - lower.x) * amount,
        y: distance <= POINT_EPSILON ? sanitized[0]!.y : lower.y + (upper.y - lower.y) * amount,
        sourcePos: lower.sourceIndex + (upper.sourceIndex - lower.sourceIndex) * amount,
        direction: normalizeSignedDegrees(Math.atan2(upper.y - lower.y, upper.x - lower.x) * 180 / Math.PI),
        distance, stampIndex, stampCount,
      };
      const recipe = recipeForStation(station, stampIndex, source, eff);
      emitDab(station, recipe, stampIndex, state.previousStationDistance === null ? 0 : Math.max(0, distance - state.previousStationDistance));
      state.previousStationDistance = distance;
      state.stationIndex += 1;
      state.nextStampIndex = stampIndex + stampCount;
      state.nextDistance = distance + Math.max(minSpacing, recipe.spacing);
      if (stampCount > 1) { state.pendingStation = station; state.pendingExtraOffset = 1; }
    }
  };

  if (safeDistance > POINT_EPSILON) {
    advanceDabs(pending, dabs, Math.max(pending.emittedDabs, paintedCount), safeDistance, sanitized.length - 2, room, false);
  }
  const tailDabs: StudioDynamicBrushDab[] = [];
  const tailRoom = room - dabs.length;
  if (tailRoom > 0) {
    const tailState = clonePending(pending);
    advanceDabs(tailState, tailDabs, Math.max(tailState.emittedDabs, paintedCount), totalLength, sanitized.length - 1, tailRoom, true);
  }
  return { kind: "incremental", cursor, dabs, tailDabs, pending };
}

export function commitFixedStampBatch(cursor: FixedStampIncrementalCursor, pending: PendingCursorState): void {
  Object.assign(cursor, pending);
}

/** 활성 세션 중 숨겨진 커버리지 백킹을 유지하고, 유휴 만료 또는 백그라운드 전환 시 파기한다. */
export class CoverageIdleParkController {
  private timer: ReturnType<typeof setTimeout> | null = null;
  private visibilityBound = false;
  private readonly handleVisibilityChange = (): void => {
    if (globalThis.document?.visibilityState === "hidden") { this.cancel(); this.onPark(); }
  };

  constructor(private readonly onPark: () => void, private readonly idleMs: number = STUDIO_LIVE_COVERAGE_IDLE_PARK_MS) {}
  get hasPendingTimer(): boolean { return this.timer !== null; }

  schedule(): void {
    this.cancel();
    if (typeof globalThis.document?.addEventListener === "function") {
      globalThis.document.addEventListener("visibilitychange", this.handleVisibilityChange);
      this.visibilityBound = true;
    }
    const handle = setTimeout(() => { this.cancel(); this.onPark(); }, this.idleMs);
    if (typeof handle === "object" && handle !== null && "unref" in handle && typeof (handle as { unref?: unknown }).unref === "function") {
      (handle as { unref: () => void }).unref();
    }
    this.timer = handle;
  }

  cancel(): void {
    if (this.timer !== null) { clearTimeout(this.timer); this.timer = null; }
    if (this.visibilityBound && typeof globalThis.document?.removeEventListener === "function") {
      globalThis.document.removeEventListener("visibilitychange", this.handleVisibilityChange);
    }
    this.visibilityBound = false;
  }
}

export interface PreviewTailPixelRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface LivePreviewTailUpdateParams {
  readonly context: CanvasRenderingContext2D | null;
  readonly source: HTMLCanvasElement | null;
  readonly destination: HTMLCanvasElement | null;
  readonly surfaceUsable: boolean;
  readonly opacity: number;
  readonly marks: readonly StudioDynamicBrushCoverageMark[];
  readonly rect: PreviewTailPixelRect | null;
  readonly contactRect: PreviewTailPixelRect | null;
  readonly applyTransform: (context: CanvasRenderingContext2D, offsetX?: number, offsetY?: number) => void;
  readonly onClearContact: () => void;
  readonly onReliefDirty: (rect: PreviewTailPixelRect, width: number, height: number, opacity: number) => void;
}

function unionPreviewTailRects(a: PreviewTailPixelRect | null, b: PreviewTailPixelRect | null): PreviewTailPixelRect | null {
  if (!a) return b;
  if (!b) return a;
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return { x, y, width: Math.max(a.x + a.width, b.x + b.width) - x, height: Math.max(a.y + a.height, b.y + b.height) - y };
}

/**
 * 증분 고정 도장 커서가 보류한 마지막 선분을 `presentationCanvas`에만 임시 꼬리로 합성하고,
 * 다음 프레임이나 릴리스 전에 이전 꼬리 영역을 확정 비트맵에서 복원해 잔상·중복을 막는다.
 */
export class LivePreviewTailController {
  private rect: PreviewTailPixelRect | null = null;
  private marks: readonly StudioDynamicBrushCoverageMark[] | null = null;
  private scratchCanvas: HTMLCanvasElement | null = null;
  private scratchContext: CanvasRenderingContext2D | null = null;

  takeRect(): PreviewTailPixelRect | null {
    const taken = this.rect;
    this.rect = null;
    this.marks = null;
    return taken;
  }

  clearRect(): void {
    this.rect = null;
    this.marks = null;
  }

  reset(): void {
    this.clearRect();
    if (this.scratchCanvas) releaseStudioLiveOverlayCanvas(this.scratchCanvas);
  }

  dispose(): void {
    this.reset();
    this.scratchCanvas = null;
    this.scratchContext = null;
  }

  update(params: LivePreviewTailUpdateParams): void {
    const nextMarks = params.marks.length > 0 ? params.marks : null;
    this.marks = nextMarks;
    if (!params.context || !params.source || !params.destination || !params.surfaceUsable) {
      this.rect = null;
      return;
    }
    const nextRect = nextMarks ? params.rect : null;
    let restoreRect = unionPreviewTailRects(this.rect, nextRect);
    if (nextRect && params.contactRect) {
      restoreRect = unionPreviewTailRects(restoreRect, params.contactRect);
      params.onClearContact();
    }
    this.rect = nextRect;
    if (!restoreRect) return;
    const opacity = clamp01(params.opacity);
    try {
      params.context.save();
      params.context.setTransform(1, 0, 0, 1, 0, 0);
      params.context.clearRect(restoreRect.x, restoreRect.y, restoreRect.width, restoreRect.height);
      params.context.globalCompositeOperation = "source-over";
      params.context.globalAlpha = opacity;
      params.context.drawImage(params.source, restoreRect.x, restoreRect.y, restoreRect.width, restoreRect.height, restoreRect.x, restoreRect.y, restoreRect.width, restoreRect.height);
      params.context.restore();
      if (nextMarks && nextRect) {
        this.paintMarks(params.context, params.source, nextMarks, nextRect, opacity, params.applyTransform);
        params.onReliefDirty(restoreRect, params.destination.width, params.destination.height, opacity);
      }
    } catch {
      try { params.context.restore(); } catch { /* noop */ }
    }
  }

  repaintIfPresent(
    context: CanvasRenderingContext2D,
    source: HTMLCanvasElement,
    opacity: number,
    applyTransform: (ctx: CanvasRenderingContext2D, offsetX?: number, offsetY?: number) => void,
  ): void {
    if (this.marks && this.rect) {
      this.paintMarks(context, source, this.marks, this.rect, clamp01(opacity), applyTransform);
    }
  }

  private ensureScratch(width: number, height: number): boolean {
    if (width <= 0 || height <= 0 || typeof globalThis.document?.createElement !== "function") return false;
    if (!this.scratchCanvas) {
      const canvas = globalThis.document.createElement("canvas");
      const context = canvas.getContext("2d");
      if (!context) return false;
      this.scratchCanvas = canvas;
      this.scratchContext = context;
    }
    if (this.scratchCanvas.width < width) this.scratchCanvas.width = width;
    if (this.scratchCanvas.height < height) this.scratchCanvas.height = height;
    return this.scratchContext !== null;
  }

  private paintMarks(
    presentationContext: CanvasRenderingContext2D,
    activeCanvas: HTMLCanvasElement,
    marks: readonly StudioDynamicBrushCoverageMark[],
    rect: PreviewTailPixelRect,
    opacity: number,
    applyTransform: (context: CanvasRenderingContext2D, offsetX?: number, offsetY?: number) => void,
  ): void {
    // 반투명 획은 꼬리 영역만 작은 임시 캔버스에 1.0 커버리지로 합친 뒤 opacity로 한 번에 올린다.
    if (opacity < 1 - POINT_EPSILON && this.ensureScratch(rect.width, rect.height)) {
      const scratch = this.scratchCanvas!;
      const scratchContext = this.scratchContext!;
      scratchContext.save();
      scratchContext.setTransform(1, 0, 0, 1, 0, 0);
      scratchContext.clearRect(0, 0, rect.width, rect.height);
      scratchContext.globalCompositeOperation = "source-over";
      scratchContext.globalAlpha = 1;
      scratchContext.drawImage(activeCanvas, rect.x, rect.y, rect.width, rect.height, 0, 0, rect.width, rect.height);
      applyTransform(scratchContext, -rect.x, -rect.y);
      for (const mark of marks) renderStudioDynamicBrushCoverageMark(scratchContext, mark);
      scratchContext.restore();
      presentationContext.save();
      presentationContext.setTransform(1, 0, 0, 1, 0, 0);
      presentationContext.clearRect(rect.x, rect.y, rect.width, rect.height);
      presentationContext.globalCompositeOperation = "source-over";
      presentationContext.globalAlpha = opacity;
      presentationContext.drawImage(scratch, 0, 0, rect.width, rect.height, rect.x, rect.y, rect.width, rect.height);
      presentationContext.restore();
      return;
    }
    presentationContext.save();
    applyTransform(presentationContext);
    presentationContext.globalCompositeOperation = "source-over";
    for (const mark of marks) renderStudioDynamicBrushCoverageMark(presentationContext, mark, opacity);
    presentationContext.restore();
  }
}
