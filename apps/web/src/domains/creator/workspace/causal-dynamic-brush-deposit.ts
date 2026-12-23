/**
 * Prefix-stable dynamic-brush deposit walker.
 *
 * Unlike the historical whole-stroke planner, this contract never derives a dab from final stroke
 * length or a future point. Live append, pointer-up replay and retained rendering can therefore
 * consume the same deterministic deposit order without changing an accepted prefix.
 */

import {
  applyStudioDynamicBrushMinimumDiameterRatio,
  studioDynamicBrushContactFactor,
  studioDynamicBrushDepositPipelineUsesContinuation,
  resolveStudioBrushDynamicsForCausalSampleInto,
  STUDIO_DYNAMIC_BRUSH_DAB_CAP_RANGE,
  STUDIO_DYNAMIC_BRUSH_DEPOSIT_PIPELINE_CAUSAL_V4,
} from "../brush/studio-brush-dynamics";
import { clamp, clamp01, finiteNumber, normalizeSignedDegrees as normalizedDegrees } from "../brush/studio-brush-dynamics-normalize";
import {
  STUDIO_DYNAMIC_BRUSH_CAUSAL_CONTINUATION_DAB_BUDGET,
  STUDIO_DYNAMIC_BRUSH_CAUSAL_CONTINUATION_SEGMENTS,
  STUDIO_DYNAMIC_BRUSH_CAUSAL_DAB_BUDGET,
} from "../brush/studio-brush-render-budget";
import {
  planStudioBrushScatterExtraStamps,
  resolveStudioBrushScatterStampCount,
  studioBrushScatterAxisOffset,
  studioBrushTipFlipFor,
} from "../brush/studio-brush-dynamics-scatter-count";
import { studioBrushDabInputFields } from "../brush/studio-brush-dab-input-fields";
import { smoothStudioBrushSamplePressure } from "../brush/studio-brush-pressure-smoothing";
import { filterStudioBrushSampleMotion } from "../brush/studio-brush-motion-filter";
import { studioBrushStrokeDistanceOpacity } from "../brush/studio-brush-density-profile";
import {
  STUDIO_CAUSAL_DYNAMIC_BRUSH_MAX_COORDINATE_ABS as MAX_COORDINATE_ABS,
  STUDIO_CAUSAL_DYNAMIC_BRUSH_MAX_POINTER_SPEED as MAX_POINTER_SPEED,
  studioCausalDynamicBrushSampleIsValid as sampleIsValid,
  studioCausalDynamicBrushSegmentFrameIsValid as segmentFrameIsValid,
  type StudioCausalDynamicBrushSampleV2,
} from "../brush/studio-causal-dynamic-brush-deposit-guards";

import type {
  MutableStudioBrushDynamicsRecipe,
  NormalizedStudioBrushDynamicsSettings,
  StudioDynamicBrushDab,
  StudioDynamicBrushSegmentStartFrame,
} from "../brush/studio-brush-dynamics";

export const STUDIO_CAUSAL_DYNAMIC_BRUSH_DEPOSIT_V2_VERSION = 2 as const;
export const STUDIO_CAUSAL_DYNAMIC_BRUSH_DEPOSIT_V3_VERSION = 3 as const;
/**
 * One persisted causal stroke ceiling shared by incremental live deposit, retained replay and
 * vector export. A lower consumer-local default used to make the accepted 1,025th live dab vanish
 * when the same stroke crossed the pointer-up boundary.
 */
export const STUDIO_CAUSAL_DYNAMIC_BRUSH_MAX_DABS =
  STUDIO_DYNAMIC_BRUSH_CAUSAL_DAB_BUDGET;
/** Maximum number of deterministic continuation segments admitted for one persisted stroke. */
export const STUDIO_CAUSAL_DYNAMIC_BRUSH_MAX_SEGMENTS =
  STUDIO_DYNAMIC_BRUSH_CAUSAL_CONTINUATION_SEGMENTS;
/**
 * V3's complete-stroke work ceiling. The per-segment ceiling remains 65,536 so every consumer can
 * retain bounded buffers while one logical DrawEl/CRDT identity spans up to sixteen segments.
 */
export const STUDIO_CAUSAL_DYNAMIC_BRUSH_MAX_TOTAL_DABS =
  STUDIO_DYNAMIC_BRUSH_CAUSAL_CONTINUATION_DAB_BUDGET;
export const DEFAULT_STUDIO_CAUSAL_DYNAMIC_BRUSH_MAX_DABS =
  STUDIO_CAUSAL_DYNAMIC_BRUSH_MAX_DABS;

const POINT_EPSILON = 1e-6;
const ACTIVE_START_TAPER_REFERENCE_MIN_PX = 96;
const ACTIVE_START_TAPER_WIDTH_FACTOR = 12;
// V4 scales the historical 0.25px station floor with the final tip width too. The existing
// 0.05..4096 diameter bounds keep every step positive without changing any dab/mark budget.
const V4_MINIMUM_STATION_SPACING = 0.25 * 0.05 / 4_096;

export type { StudioCausalDynamicBrushSampleV2 };

interface StudioCausalDynamicBrushDepositStateFields {
  readonly previousSample: StudioCausalDynamicBrushSampleV2;
  /** Runtime-only frame of the last emitted dab, carried across incremental append calls. */
  readonly lastDabFrame: StudioDynamicBrushSegmentStartFrame;
  readonly totalDistance: number;
  readonly distanceSinceLastDab: number;
  readonly nextDabIndex: number;
  readonly lastSpacing: number;
  readonly transitionedFromTap: boolean;
  readonly maximumDabs: number;
}

export interface StudioCausalDynamicBrushDepositStateV2
  extends StudioCausalDynamicBrushDepositStateFields {
  readonly kind: "studio-causal-dynamic-brush-deposit-state";
  readonly version: typeof STUDIO_CAUSAL_DYNAMIC_BRUSH_DEPOSIT_V2_VERSION;
}

export interface StudioCausalDynamicBrushDepositStateV3
  extends StudioCausalDynamicBrushDepositStateFields {
  readonly kind: "studio-causal-dynamic-brush-deposit-state";
  readonly version: typeof STUDIO_CAUSAL_DYNAMIC_BRUSH_DEPOSIT_V3_VERSION;
}

export type StudioCausalDynamicBrushDepositFailureReasonV2 =
  | "dab-budget"
  | "invalid-input"
  | "invalid-state"
  | "numeric-overflow";

export type StudioCausalDynamicBrushDepositBeginResultV2 =
  | Readonly<{
      ok: true;
      state: StudioCausalDynamicBrushDepositStateV2;
      dab: StudioDynamicBrushDab;
      /** Present only with a scatter count: the tap position's remaining stamps (indices 1..). */
      extraDabs?: readonly StudioDynamicBrushDab[];
    }>
  | Readonly<{
      ok: false;
      reason: StudioCausalDynamicBrushDepositFailureReasonV2;
    }>;

export type StudioCausalDynamicBrushDepositAppendResultV2 =
  | Readonly<{
      ok: true;
      state: StudioCausalDynamicBrushDepositStateV2;
      dabs: readonly StudioDynamicBrushDab[];
      /** The returned first dab replaces the pointer-down tap instead of appending after it. */
      replaceInitialTap: boolean;
      /** True when this append accepted the immutable prefix and discarded later depositions. */
      dabCapped: boolean;
    }>
  | Readonly<{
      ok: false;
      reason: StudioCausalDynamicBrushDepositFailureReasonV2;
    }>;

export type StudioCausalDynamicBrushDepositBeginResultV3 =
  | Readonly<{
      ok: true;
      state: StudioCausalDynamicBrushDepositStateV3;
      dab: StudioDynamicBrushDab;
      extraDabs?: readonly StudioDynamicBrushDab[];
    }>
  | Readonly<{
      ok: false;
      reason: StudioCausalDynamicBrushDepositFailureReasonV2;
    }>;

export type StudioCausalDynamicBrushDepositAppendResultV3 =
  | Readonly<{
      ok: true;
      state: StudioCausalDynamicBrushDepositStateV3;
      dabs: readonly StudioDynamicBrushDab[];
      replaceInitialTap: boolean;
      /** True only after the explicit complete-stroke V3 ceiling is reached. */
      dabCapped: boolean;
    }>
  | Readonly<{
      ok: false;
      reason: StudioCausalDynamicBrushDepositFailureReasonV2;
    }>;

export interface StudioCausalDynamicBrushDepositPlanInputV2 {
  readonly points: readonly number[];
  readonly pressures?: readonly number[] | null;
  readonly tangentialPressures?: readonly number[] | null;
  readonly speeds?: readonly number[] | null;
  readonly tiltXs?: readonly number[] | null;
  readonly tiltYs?: readonly number[] | null;
  readonly twists?: readonly number[] | null;
  readonly settings: NormalizedStudioBrushDynamicsSettings;
  readonly maximumDabs?: number;
}

export type StudioCausalDynamicBrushDepositPlanResultV2 =
  | Readonly<{
      ok: true;
      dabs: readonly StudioDynamicBrushDab[];
      state: StudioCausalDynamicBrushDepositStateV2;
      sourcePointCount: number;
      /** True when the source continues beyond the immutable maximum-dab prefix. */
      dabCapped: boolean;
    }>
  | Readonly<{
      ok: false;
      reason: StudioCausalDynamicBrushDepositFailureReasonV2;
    }>;

export type StudioCausalDynamicBrushDepositPlanInputV3 =
  StudioCausalDynamicBrushDepositPlanInputV2;

export type StudioCausalDynamicBrushDepositPlanResultV3 =
  | Readonly<{
      ok: true;
      dabs: readonly StudioDynamicBrushDab[];
      state: StudioCausalDynamicBrushDepositStateV3;
      sourcePointCount: number;
      /** True only after the explicit complete-stroke V3 ceiling is reached. */
      dabCapped: boolean;
    }>
  | Readonly<{
      ok: false;
      reason: StudioCausalDynamicBrushDepositFailureReasonV2;
    }>;

export interface StudioCausalDynamicBrushDepositSegmentV3 {
  readonly kind: "studio-causal-dynamic-brush-deposit-segment";
  readonly version: 3;
  readonly segmentIndex: number;
  readonly firstDabIndex: number;
  readonly nextDabIndex: number;
  readonly dabs: readonly StudioDynamicBrushDab[];
}

export type StudioCausalDynamicBrushDepositSegmentPlanResultV3 =
  | Readonly<{
      ok: true;
      segments: readonly StudioCausalDynamicBrushDepositSegmentV3[];
      state: StudioCausalDynamicBrushDepositStateV3;
      sourcePointCount: number;
      dabCount: number;
      /** True only when the explicit sixteen-segment document ceiling was reached. */
      continuationCapped: boolean;
    }>
  | Readonly<{
      ok: false;
      reason: StudioCausalDynamicBrushDepositFailureReasonV2;
    }>;

function stateFieldsAreValid(
  state:
    | StudioCausalDynamicBrushDepositStateV2
    | StudioCausalDynamicBrushDepositStateV3,
  maximumAllowedDabs: number,
  minimumSpacing: number,
): boolean {
  return state?.kind === "studio-causal-dynamic-brush-deposit-state"
    && sampleIsValid(state.previousSample)
    && segmentFrameIsValid(state.lastDabFrame)
    && Number.isFinite(state.totalDistance)
    && state.totalDistance >= 0
    && Number.isFinite(state.distanceSinceLastDab)
    && state.distanceSinceLastDab >= 0
    && Number.isSafeInteger(state.nextDabIndex)
    && state.nextDabIndex >= 1
    && Number.isFinite(state.lastSpacing)
    && state.lastSpacing >= minimumSpacing
    && typeof state.transitionedFromTap === "boolean"
    && Number.isSafeInteger(state.maximumDabs)
    && state.maximumDabs >= STUDIO_DYNAMIC_BRUSH_DAB_CAP_RANGE.min
    && state.maximumDabs <= maximumAllowedDabs;
}

function stateIsValidV2(
  state: StudioCausalDynamicBrushDepositStateV2,
  minimumSpacing: number,
): boolean {
  return state?.version === STUDIO_CAUSAL_DYNAMIC_BRUSH_DEPOSIT_V2_VERSION
    && stateFieldsAreValid(state, STUDIO_CAUSAL_DYNAMIC_BRUSH_MAX_DABS, minimumSpacing);
}

function stateIsValidV3(
  state: StudioCausalDynamicBrushDepositStateV3,
  minimumSpacing: number,
): boolean {
  return state?.version === STUDIO_CAUSAL_DYNAMIC_BRUSH_DEPOSIT_V3_VERSION
    && stateFieldsAreValid(state, STUDIO_CAUSAL_DYNAMIC_BRUSH_MAX_TOTAL_DABS, minimumSpacing);
}

function minimumStationSpacing(settings: NormalizedStudioBrushDynamicsSettings): number {
  return settings.depositPipeline === STUDIO_DYNAMIC_BRUSH_DEPOSIT_PIPELINE_CAUSAL_V4
    ? V4_MINIMUM_STATION_SPACING
    : 0.25;
}

function frozenSample(
  sample: StudioCausalDynamicBrushSampleV2
): StudioCausalDynamicBrushSampleV2 {
  return Object.freeze({ ...sample });
}

function frozenSegmentFrame(
  frame: StudioDynamicBrushSegmentStartFrame,
): StudioDynamicBrushSegmentStartFrame {
  return Object.freeze({ ...frame });
}

function segmentFrameFromDab(
  dab: StudioDynamicBrushDab,
): StudioDynamicBrushSegmentStartFrame {
  if (
    dab.distanceFromStrokeStart !== undefined
    && dab.contactLoadFromStrokeStart !== undefined
    && dab.contactFactor !== undefined
  ) {
    return Object.freeze({
      index: dab.index, sourceX: dab.sourceX, sourceY: dab.sourceY,
      direction: dab.direction ?? dab.angle, size: dab.size, roundness: dab.roundness,
      distanceFromStrokeStart: dab.distanceFromStrokeStart,
      contactLoadFromStrokeStart: dab.contactLoadFromStrokeStart,
      contactFactor: dab.contactFactor,
    });
  }
  return Object.freeze({
    index: dab.index, sourceX: dab.sourceX, sourceY: dab.sourceY,
    direction: dab.direction ?? dab.angle, size: dab.size, roundness: dab.roundness,
    ...(dab.distanceFromStrokeStart === undefined ? {} : { distanceFromStrokeStart: dab.distanceFromStrokeStart }),
    ...(dab.contactLoadFromStrokeStart === undefined ? {} : { contactLoadFromStrokeStart: dab.contactLoadFromStrokeStart }),
    ...(dab.contactFactor === undefined ? {} : { contactFactor: dab.contactFactor }),
  });
}

function frozenStateV2(
  state: StudioCausalDynamicBrushDepositStateFields,
): StudioCausalDynamicBrushDepositStateV2 {
  return Object.freeze({
    kind: "studio-causal-dynamic-brush-deposit-state",
    version: STUDIO_CAUSAL_DYNAMIC_BRUSH_DEPOSIT_V2_VERSION,
    ...state,
    previousSample: frozenSample(state.previousSample),
    lastDabFrame: frozenSegmentFrame(state.lastDabFrame),
  });
}

function frozenStateV3(
  state: StudioCausalDynamicBrushDepositStateFields,
): StudioCausalDynamicBrushDepositStateV3 {
  return Object.freeze({
    kind: "studio-causal-dynamic-brush-deposit-state",
    version: STUDIO_CAUSAL_DYNAMIC_BRUSH_DEPOSIT_V3_VERSION,
    ...state,
    previousSample: frozenSample(state.previousSample),
    lastDabFrame: frozenSegmentFrame(state.lastDabFrame),
  });
}

interface MutableCausalSample {
  x: number;
  y: number;
  pressure: number;
  tangentialPressure: number;
  speed: number;
  tiltX: number;
  tiltY: number;
  twist: number;
}

const INTERPOLATED_SAMPLE_SCRATCH: MutableCausalSample = {
  x: 0, y: 0, pressure: 0.5, tangentialPressure: 0, speed: 0, tiltX: 0, tiltY: 0, twist: 0,
};

function sampleBetweenInto(
  start: StudioCausalDynamicBrushSampleV2,
  end: StudioCausalDynamicBrushSampleV2,
  amount: number,
  out: MutableCausalSample,
): StudioCausalDynamicBrushSampleV2 {
  const t = clamp01(amount);
  out.x = start.x + (end.x - start.x) * t;
  out.y = start.y + (end.y - start.y) * t;
  out.pressure = start.pressure + (end.pressure - start.pressure) * t;
  out.tangentialPressure = start.tangentialPressure + (end.tangentialPressure - start.tangentialPressure) * t;
  out.speed = start.speed + (end.speed - start.speed) * t;
  out.tiltX = start.tiltX + (end.tiltX - start.tiltX) * t;
  out.tiltY = start.tiltY + (end.tiltY - start.tiltY) * t;
  out.twist = start.twist + (end.twist - start.twist) * t;
  return out;
}

const DAB_RECIPE_SCRATCH: MutableStudioBrushDynamicsRecipe = {
  size: 0, width: 0, opacity: 0, flow: 0, spacing: 0, scatter: 0,
  scatterOffsetX: 0, scatterOffsetY: 0, scatterAngle: 0, angle: 0, roundness: 0,
};
let lastDabAtSpacing = 0.25;

function dabAt(
  settings: NormalizedStudioBrushDynamicsSettings,
  sample: StudioCausalDynamicBrushSampleV2,
  direction: number,
  index: number,
  cumulativeDistance: number,
  applyStartTaper: boolean,
  distanceFromPrevious = 0,
  segmentStartFrame?: StudioDynamicBrushSegmentStartFrame,
): StudioDynamicBrushDab | null {
  const recipe = resolveStudioBrushDynamicsForCausalSampleInto(
    sample.pressure, sample.tangentialPressure, sample.speed,
    sample.tiltX, sample.tiltY, sample.twist, direction, index, settings, DAB_RECIPE_SCRATCH,
  );
  let taperSize = 1;
  let taperOpacity = 1;
  if (applyStartTaper && settings.taper.enabled) {
    const taper = settings.taper;
    const reference = Math.max(
      ACTIVE_START_TAPER_REFERENCE_MIN_PX,
      settings.width.base * ACTIVE_START_TAPER_WIDTH_FACTOR,
    );
    const tProgress = clamp01(cumulativeDistance / reference);
    if (taper.startLength > 0 && tProgress < taper.startLength) {
      const linear = clamp01(tProgress / taper.startLength);
      const eased = taper.curve === 1 ? linear : Math.pow(linear, taper.curve);
      taperSize = clamp(taper.minSizeRatio + (1 - taper.minSizeRatio) * eased, 0, 8);
      taperOpacity = clamp01(taper.minOpacityRatio + (1 - taper.minOpacityRatio) * eased);
    }
  }
  const size = clamp(
    applyStudioDynamicBrushMinimumDiameterRatio(
      recipe.size * taperSize,
      settings.width.base,
      settings.minimumDiameterRatio,
    ),
    0.05,
    4_096,
  );
  const opacity = clamp01(
    recipe.opacity * taperOpacity * studioBrushStrokeDistanceOpacity(settings, cumulativeDistance, index, recipe, direction),
  );
  const spacingScale = settings.depositPipeline === STUDIO_DYNAMIC_BRUSH_DEPOSIT_PIPELINE_CAUSAL_V4
    && settings.spacingRatio !== null && size < recipe.size
    ? size / recipe.size
    : 1;
  const spacing = Math.max(0.25, recipe.spacing) * spacingScale;
  const contactFactor = studioDynamicBrushContactFactor(size, opacity, recipe.flow);
  const boundedDistanceFromPrevious = Math.max(0, distanceFromPrevious);
  const contactLoadFromStrokeStart = segmentStartFrame
    ? (segmentStartFrame.contactLoadFromStrokeStart ?? 0)
      + boundedDistanceFromPrevious * ((segmentStartFrame.contactFactor ?? contactFactor) + contactFactor) / 2
    : 0;
  if (
    !Number.isFinite(size) || !Number.isFinite(opacity) || !Number.isFinite(spacing)
    || !Number.isFinite(recipe.flow) || !Number.isFinite(recipe.scatter)
    || !Number.isFinite(recipe.scatterOffsetX) || !Number.isFinite(recipe.scatterOffsetY)
    || !Number.isFinite(recipe.angle) || !Number.isFinite(recipe.roundness)
  ) return null;
  let scatterX = 0;
  let scatterY = 0;
  if (recipe.scatterOffsetX !== 0 || recipe.scatterOffsetY !== 0) {
    [scatterX, scatterY] = studioBrushScatterAxisOffset(settings, recipe.scatterOffsetX, recipe.scatterOffsetY, direction);
  }
  const resolvedSpacing = settings.depositPipeline === STUDIO_DYNAMIC_BRUSH_DEPOSIT_PIPELINE_CAUSAL_V4 ? spacing : recipe.spacing;
  const hasTipFlip = (settings.tipFlipX ?? 0) > 0 || (settings.tipFlipY ?? 0) > 0;
  const flipFields = hasTipFlip ? studioBrushTipFlipFor(settings, index) : null;
  const inputFields = studioBrushDabInputFields(settings, sample, direction);
  const frame = segmentStartFrame
    ? (Object.isFrozen(segmentStartFrame) ? segmentStartFrame : frozenSegmentFrame(segmentStartFrame))
    : undefined;
  lastDabAtSpacing = spacing;
  const startDist = Math.max(0, cumulativeDistance);
  const worldX = sample.x + scatterX, worldY = sample.y + scatterY;
  const hasFlip = flipFields !== null && Boolean(flipFields.flipX || flipFields.flipY);
  const hasInputFields = inputFields.subColorMix !== undefined || inputFields.strokeColorShift !== undefined
    || inputFields.textureDepthScale !== undefined;
  if (!hasFlip && !hasInputFields) {
    if (frame !== undefined) {
      return {
        index, progress: 0, sourceX: sample.x, sourceY: sample.y, direction,
        distanceFromPrevious: boundedDistanceFromPrevious, distanceFromStrokeStart: startDist,
        contactLoadFromStrokeStart, contactFactor, segmentStartFrame: frame,
        x: worldX, y: worldY, size, opacity, flow: recipe.flow, spacing: resolvedSpacing,
        scatter: recipe.scatter, angle: recipe.angle, roundness: recipe.roundness,
      };
    }
    return {
      index, progress: 0, sourceX: sample.x, sourceY: sample.y, direction,
      distanceFromPrevious: boundedDistanceFromPrevious, distanceFromStrokeStart: startDist,
      contactLoadFromStrokeStart, contactFactor,
      x: worldX, y: worldY, size, opacity, flow: recipe.flow, spacing: resolvedSpacing,
      scatter: recipe.scatter, angle: recipe.angle, roundness: recipe.roundness,
    };
  }
  return {
    index, progress: 0, sourceX: sample.x, sourceY: sample.y, direction,
    distanceFromPrevious: boundedDistanceFromPrevious, distanceFromStrokeStart: startDist,
    contactLoadFromStrokeStart, contactFactor,
    ...(frame ? { segmentStartFrame: frame } : {}),
    x: worldX, y: worldY, size, opacity, flow: recipe.flow, spacing: resolvedSpacing,
    scatter: recipe.scatter, angle: recipe.angle, roundness: recipe.roundness,
    ...(hasFlip ? flipFields! : {}),
    ...(hasInputFields ? inputFields : {}),
  };
}

function failure(
  reason: StudioCausalDynamicBrushDepositFailureReasonV2
): Readonly<{
  ok: false;
  reason: StudioCausalDynamicBrushDepositFailureReasonV2;
}> {
  return Object.freeze({ ok: false, reason });
}

const NO_EXTRA_STAMPS: readonly StudioDynamicBrushDab[] = Object.freeze([]);

/** Scatter-count stamps `[firstIndex, endIndex)` at the primary's position, each with its own seed. */
function scatterExtraStamps(
  settings: NormalizedStudioBrushDynamicsSettings,
  primary: StudioDynamicBrushDab,
  sample: StudioCausalDynamicBrushSampleV2,
  applyStartTaper: boolean,
  firstIndex: number,
  endIndex: number,
): readonly StudioDynamicBrushDab[] | null {
  if (firstIndex >= endIndex) return NO_EXTRA_STAMPS;
  const stamps = planStudioBrushScatterExtraStamps(primary, firstIndex, endIndex, (index, previous) => dabAt(
    settings, sample, primary.direction ?? 0, index, primary.distanceFromStrokeStart ?? 0,
    applyStartTaper, 0, segmentFrameFromDab(previous),
  ));
  return stamps && Object.freeze(stamps);
}

function beginTapFields(
  sample: StudioCausalDynamicBrushSampleV2,
  settings: NormalizedStudioBrushDynamicsSettings,
  maximumDabs: number,
): Readonly<{
  begun: Readonly<{ dab: StudioDynamicBrushDab; extraDabs?: readonly StudioDynamicBrushDab[] }>;
  fields: StudioCausalDynamicBrushDepositStateFields;
}> | null {
  const initialDab = dabAt(settings, sample, 0, 0, 0, false);
  if (!initialDab) return null;
  const initialSpacing = lastDabAtSpacing;
  const extraDabs = scatterExtraStamps(
    settings, initialDab, sample, false, 1,
    Math.min(maximumDabs, resolveStudioBrushScatterStampCount(settings, 0)),
  );
  if (!extraDabs) return null;
  return {
    begun: { dab: initialDab, ...(extraDabs.length > 0 ? { extraDabs } : {}) },
    fields: {
      previousSample: sample,
      lastDabFrame: segmentFrameFromDab(extraDabs.at(-1) ?? initialDab),
      totalDistance: 0,
      distanceSinceLastDab: 0,
      nextDabIndex: 1 + extraDabs.length,
      lastSpacing: initialSpacing,
      transitionedFromTap: false,
      maximumDabs,
    },
  };
}

/** Every dab a successful begin deposited, in index order (one unless a scatter count is set). */
export function studioCausalDynamicBrushBeginDabs(
  begun: Readonly<{ dab: StudioDynamicBrushDab; extraDabs?: readonly StudioDynamicBrushDab[] }>,
): readonly StudioDynamicBrushDab[] {
  return begun.extraDabs ? [begun.dab, ...begun.extraDabs] : [begun.dab];
}

export function beginStudioCausalDynamicBrushDepositV2(
  sample: StudioCausalDynamicBrushSampleV2,
  settings: NormalizedStudioBrushDynamicsSettings,
  maximumDabs = DEFAULT_STUDIO_CAUSAL_DYNAMIC_BRUSH_MAX_DABS
): StudioCausalDynamicBrushDepositBeginResultV2 {
  if (
    !sampleIsValid(sample)
    || !Number.isSafeInteger(maximumDabs)
    || maximumDabs < STUDIO_DYNAMIC_BRUSH_DAB_CAP_RANGE.min
    || maximumDabs > STUDIO_CAUSAL_DYNAMIC_BRUSH_MAX_DABS
  ) return failure("invalid-input");
  const tap = beginTapFields(sample, settings, maximumDabs);
  if (!tap) return failure("numeric-overflow");
  return Object.freeze({ ok: true, ...tap.begun, state: frozenStateV2(tap.fields) });
}

export function beginStudioCausalDynamicBrushDepositV3(
  sample: StudioCausalDynamicBrushSampleV2,
  settings: NormalizedStudioBrushDynamicsSettings,
  maximumDabs = STUDIO_CAUSAL_DYNAMIC_BRUSH_MAX_TOTAL_DABS,
): StudioCausalDynamicBrushDepositBeginResultV3 {
  if (
    !studioDynamicBrushDepositPipelineUsesContinuation(settings.depositPipeline)
    || !sampleIsValid(sample)
    || !Number.isSafeInteger(maximumDabs)
    || maximumDabs < STUDIO_DYNAMIC_BRUSH_DAB_CAP_RANGE.min
    || maximumDabs > STUDIO_CAUSAL_DYNAMIC_BRUSH_MAX_TOTAL_DABS
  ) return failure("invalid-input");
  const tap = beginTapFields(sample, settings, maximumDabs);
  if (!tap) return failure("numeric-overflow");
  return Object.freeze({ ok: true, ...tap.begun, state: frozenStateV3(tap.fields) });
}

type StudioCausalDynamicBrushDepositAppendCoreResult =
  | Readonly<{
      ok: true;
      state: StudioCausalDynamicBrushDepositStateFields;
      dabs: readonly StudioDynamicBrushDab[];
      replaceInitialTap: boolean;
      dabCapped: boolean;
    }>
  | Readonly<{
      ok: false;
      reason: StudioCausalDynamicBrushDepositFailureReasonV2;
    }>;

function appendStudioCausalDynamicBrushDepositsCore(
  state: StudioCausalDynamicBrushDepositStateFields,
  samples: readonly StudioCausalDynamicBrushSampleV2[],
  settings: NormalizedStudioBrushDynamicsSettings,
): StudioCausalDynamicBrushDepositAppendCoreResult {
  if (!Array.isArray(samples)) return failure("invalid-state");
  let previousSample = state.previousSample;
  let lastDabFrame = state.lastDabFrame;
  let totalDistance = state.totalDistance;
  let distanceSinceLastDab = state.distanceSinceLastDab;
  let nextDabIndex = state.nextDabIndex;
  let lastSpacing = state.lastSpacing;
  let transitionedFromTap = state.transitionedFromTap;
  let replaceInitialTap = false;
  let dabCapped = false;
  const dabs: StudioDynamicBrushDab[] = [];

  for (const raw of samples) {
    if (!sampleIsValid(raw)) return failure("invalid-input");
    // 필압 평활: 앞 샘플이 이미 거른 필압을 들고 있어 실시간 덧붙이기와 저장 뒤 재생이 같다.
    // 모션 필터링: 앞 샘플이 이미 거른 좌표를 들고 있어 일반 계획과 같은 경로가 된다.
    const moved = filterStudioBrushSampleMotion(
      previousSample, raw, settings.motionFilter, settings.motionFilterExpression,
    );
    const next = smoothStudioBrushSamplePressure(previousSample, moved, settings.pressureSmoothing);
    const start = previousSample;
    const dx = next.x - start.x;
    const dy = next.y - start.y;
    const segmentLength = Math.hypot(dx, dy);
    if (!Number.isFinite(segmentLength)) return failure("numeric-overflow");
    if (segmentLength <= POINT_EPSILON) {
      previousSample = next;
      continue;
    }

    const direction = normalizedDegrees(Math.atan2(dy, dx) * 180 / Math.PI);
    if (!transitionedFromTap) {
      const taperedStart = dabAt(settings, start, direction, 0, 0, true, 0);
      if (!taperedStart) return failure("numeric-overflow");
      const startSpacing = lastDabAtSpacing;
      const startExtras = scatterExtraStamps(settings, taperedStart, start, true, 1, nextDabIndex);
      if (!startExtras) return failure("numeric-overflow");
      if (startExtras.length === 0) {
        dabs.push(taperedStart);
        lastDabFrame = segmentFrameFromDab(taperedStart);
      } else {
        dabs.push(taperedStart, ...startExtras);
        lastDabFrame = segmentFrameFromDab(startExtras[startExtras.length - 1]!);
      }
      lastSpacing = startSpacing;
      transitionedFromTap = true;
      replaceInitialTap = true;
    }

    let segmentOffset = 0;
    let remainingToNext = Math.max(0, lastSpacing - distanceSinceLastDab);
    while (remainingToNext <= segmentLength - segmentOffset + POINT_EPSILON) {
      if (nextDabIndex >= state.maximumDabs) {
        dabCapped = true;
        segmentOffset = segmentLength;
        distanceSinceLastDab = 0;
        break;
      }
      segmentOffset += remainingToNext;
      const amount = clamp01(segmentOffset / segmentLength);
      const sampled = sampleBetweenInto(start, next, amount, INTERPOLATED_SAMPLE_SCRATCH);
      const cumulativeDistance = totalDistance + segmentOffset;
      const planned = dabAt(
        settings, sampled, direction, nextDabIndex, cumulativeDistance, true, lastSpacing, lastDabFrame,
      );
      if (!planned) return failure("numeric-overflow");
      const plannedSpacing = lastDabAtSpacing;
      const stampEnd = nextDabIndex + resolveStudioBrushScatterStampCount(settings, nextDabIndex);
      const extras = scatterExtraStamps(
        settings, planned, sampled, true, nextDabIndex + 1, Math.min(state.maximumDabs, stampEnd),
      );
      if (!extras) return failure("numeric-overflow");
      if (extras.length === 0) {
        dabs.push(planned);
        lastDabFrame = segmentFrameFromDab(planned);
      } else {
        dabs.push(planned, ...extras);
        lastDabFrame = segmentFrameFromDab(extras[extras.length - 1]!);
      }
      nextDabIndex += 1 + extras.length;
      if (stampEnd > state.maximumDabs) dabCapped = true;
      lastSpacing = plannedSpacing;
      distanceSinceLastDab = 0;
      remainingToNext = lastSpacing;
      if (remainingToNext <= POINT_EPSILON) remainingToNext = 0.25;
    }
    distanceSinceLastDab += Math.max(0, segmentLength - segmentOffset);
    totalDistance += segmentLength;
    previousSample = next;
  }

  return Object.freeze({
    ok: true,
    dabs: Object.freeze(dabs),
    replaceInitialTap,
    dabCapped,
    state: {
      previousSample,
      lastDabFrame,
      totalDistance,
      distanceSinceLastDab,
      nextDabIndex,
      lastSpacing,
      transitionedFromTap,
      maximumDabs: state.maximumDabs,
    },
  });
}

export function appendStudioCausalDynamicBrushDepositsV2(
  state: StudioCausalDynamicBrushDepositStateV2,
  samples: readonly StudioCausalDynamicBrushSampleV2[],
  settings: NormalizedStudioBrushDynamicsSettings
): StudioCausalDynamicBrushDepositAppendResultV2 {
  if (!stateIsValidV2(state, minimumStationSpacing(settings))) return failure("invalid-state");
  const appended = appendStudioCausalDynamicBrushDepositsCore(
    state,
    samples,
    settings,
  );
  if (!appended.ok) return appended;
  return Object.freeze({
    ...appended,
    state: frozenStateV2(appended.state),
  });
}

export function appendStudioCausalDynamicBrushDepositsV3(
  state: StudioCausalDynamicBrushDepositStateV3,
  samples: readonly StudioCausalDynamicBrushSampleV2[],
  settings: NormalizedStudioBrushDynamicsSettings,
): StudioCausalDynamicBrushDepositAppendResultV3 {
  if (
    !stateIsValidV3(state, minimumStationSpacing(settings))
    || !studioDynamicBrushDepositPipelineUsesContinuation(settings.depositPipeline)
  ) {
    return failure("invalid-state");
  }
  const appended = appendStudioCausalDynamicBrushDepositsCore(
    state,
    samples,
    settings,
  );
  if (!appended.ok) return appended;
  return Object.freeze({
    ...appended,
    state: frozenStateV3(appended.state),
  });
}

function pointsCoordinatesValid(points: readonly number[]): boolean {
  for (let i = 0; i < points.length; i += 1) {
    const coord = points[i];
    if (typeof coord !== "number" || !Number.isFinite(coord) || Math.abs(coord) > MAX_COORDINATE_ABS) return false;
  }
  return true;
}

function sampleAtUnchecked(
  input: StudioCausalDynamicBrushDepositPlanInputV2,
  index: number,
): StudioCausalDynamicBrushSampleV2 {
  return {
    x: input.points[index * 2]!,
    y: input.points[index * 2 + 1]!,
    pressure: clamp01(finiteNumber(input.pressures?.[index], input.settings.fallbackPressure)),
    tangentialPressure: clamp(finiteNumber(input.tangentialPressures?.[index], 0), -1, 1),
    speed: clamp(finiteNumber(input.speeds?.[index], 0), 0, MAX_POINTER_SPEED),
    tiltX: clamp(finiteNumber(input.tiltXs?.[index], 0), -90, 90),
    tiltY: clamp(finiteNumber(input.tiltYs?.[index], 0), -90, 90),
    twist: clamp(finiteNumber(input.twists?.[index], 0), 0, 359),
  };
}

const STREAM_SAMPLES_BUFFER: StudioCausalDynamicBrushSampleV2[] = [];

function preparePlanTrailingSamples(
  input: StudioCausalDynamicBrushDepositPlanInputV2,
  pointCount: number,
): readonly StudioCausalDynamicBrushSampleV2[] {
  const count = pointCount - 1;
  if (STREAM_SAMPLES_BUFFER.length < count) STREAM_SAMPLES_BUFFER.length = count;
  for (let index = 1; index < pointCount; index += 1) {
    STREAM_SAMPLES_BUFFER[index - 1] = sampleAtUnchecked(input, index);
  }
  STREAM_SAMPLES_BUFFER.length = count;
  return STREAM_SAMPLES_BUFFER;
}

export function planStudioCausalDynamicBrushDepositsV2(
  input: StudioCausalDynamicBrushDepositPlanInputV2
): StudioCausalDynamicBrushDepositPlanResultV2 {
  if (
    !input
    || !Array.isArray(input.points)
    || input.points.length < 2
    || input.points.length % 2 !== 0
    || !pointsCoordinatesValid(input.points)
  ) return failure("invalid-input");
  const pointCount = input.points.length / 2;
  const begun = beginStudioCausalDynamicBrushDepositV2(
    sampleAtUnchecked(input, 0),
    input.settings,
    input.maximumDabs,
  );
  if (!begun.ok) return begun;
  const appended = appendStudioCausalDynamicBrushDepositsV2(
    begun.state,
    preparePlanTrailingSamples(input, pointCount),
    input.settings,
  );
  if (!appended.ok) return appended;
  const dabs = appended.replaceInitialTap
    ? appended.dabs
    : [...studioCausalDynamicBrushBeginDabs(begun), ...appended.dabs];
  return Object.freeze({
    ok: true,
    dabs: Object.freeze(dabs),
    state: appended.state,
    sourcePointCount: pointCount,
    dabCapped: appended.dabCapped,
  });
}

export function planStudioCausalDynamicBrushDepositsV3(
  input: StudioCausalDynamicBrushDepositPlanInputV3,
): StudioCausalDynamicBrushDepositPlanResultV3 {
  if (
    !input
    || !studioDynamicBrushDepositPipelineUsesContinuation(input.settings?.depositPipeline)
    || !Array.isArray(input.points)
    || input.points.length < 2
    || input.points.length % 2 !== 0
    || !pointsCoordinatesValid(input.points)
  ) return failure("invalid-input");
  const pointCount = input.points.length / 2;
  const begun = beginStudioCausalDynamicBrushDepositV3(
    sampleAtUnchecked(input, 0),
    input.settings,
    input.maximumDabs ?? STUDIO_CAUSAL_DYNAMIC_BRUSH_MAX_TOTAL_DABS,
  );
  if (!begun.ok) return begun;
  const appended = appendStudioCausalDynamicBrushDepositsV3(
    begun.state,
    preparePlanTrailingSamples(input, pointCount),
    input.settings,
  );
  if (!appended.ok) return appended;
  const dabs = appended.replaceInitialTap
    ? appended.dabs
    : [...studioCausalDynamicBrushBeginDabs(begun), ...appended.dabs];
  return Object.freeze({
    ok: true,
    dabs: Object.freeze(dabs),
    state: appended.state,
    sourcePointCount: pointCount,
    dabCapped: appended.dabCapped,
  });
}

/**
 * Plans the continuation-aware V3 representation without changing V2 replay.
 *
 * A V2 snapshot still freezes its historical first 65,536 dabs. Only a snapshot whose persisted
 * deposit pipeline explicitly opts into `causal-deposit-v3-segmented` reaches this function.
 * Segment boundaries never duplicate a dab and preserve each global dab index, so joining the
 * arrays produces the exact same causal sequence as one large planner invocation.
 */
export function planStudioCausalDynamicBrushDepositSegmentsV3(
  input: StudioCausalDynamicBrushDepositPlanInputV2,
): StudioCausalDynamicBrushDepositSegmentPlanResultV3 {
  if (!studioDynamicBrushDepositPipelineUsesContinuation(
    input?.settings?.depositPipeline,
  )) {
    return failure("invalid-input");
  }
  const planned = planStudioCausalDynamicBrushDepositsV3({
    ...input,
    maximumDabs: STUDIO_CAUSAL_DYNAMIC_BRUSH_MAX_TOTAL_DABS,
  });
  if (!planned.ok) return planned;

  const totalDabs = planned.dabs.length;
  const segments: StudioCausalDynamicBrushDepositSegmentV3[] = totalDabs > 0 && totalDabs <= STUDIO_CAUSAL_DYNAMIC_BRUSH_MAX_DABS
    ? [Object.freeze({
        kind: "studio-causal-dynamic-brush-deposit-segment",
        version: 3, segmentIndex: 0, firstDabIndex: 0, nextDabIndex: totalDabs, dabs: planned.dabs,
      })]
    : [];
  if (totalDabs > STUDIO_CAUSAL_DYNAMIC_BRUSH_MAX_DABS) {
    for (let firstDabIndex = 0, segmentIndex = 0; firstDabIndex < totalDabs; firstDabIndex += STUDIO_CAUSAL_DYNAMIC_BRUSH_MAX_DABS, segmentIndex += 1) {
      const nextDabIndex = Math.min(totalDabs, firstDabIndex + STUDIO_CAUSAL_DYNAMIC_BRUSH_MAX_DABS);
      segments.push(Object.freeze({
        kind: "studio-causal-dynamic-brush-deposit-segment",
        version: 3, segmentIndex, firstDabIndex, nextDabIndex, dabs: Object.freeze(planned.dabs.slice(firstDabIndex, nextDabIndex)),
      }));
    }
  }
  return Object.freeze({
    ok: true,
    segments: Object.freeze(segments),
    state: planned.state,
    sourcePointCount: planned.sourcePointCount,
    dabCount: planned.dabs.length,
    continuationCapped: planned.dabCapped,
  });
}
