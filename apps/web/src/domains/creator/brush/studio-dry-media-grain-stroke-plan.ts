/**
 * 마른 재료의 획을 알갱이 자리로 미리 펼친다. 재료의 결과 한 번 찍는 모양은 `studio-dry-media-anisotropic-grain.ts`에 있다.
 *
 * Renderer-neutral, prefix-stable dry-media grain kernel.
 *
 * The existing dynamic-brush renderer can consume the returned marks as rotated ellipses or
 * capsules. SVG can lower the same contract to paths, while WebGPU can upload the packed float
 * layout of `studio-dry-media-grain-packing.ts`. The kernel deliberately owns no Canvas, SVG, DOM or GPU state.
 *
 * Every random-looking value is a stateless hash of the stroke seed, station index and fibre lane.
 * Consequently an accepted live prefix never changes when more pointer samples arrive, and batch
 * planning is byte-for-byte equivalent to arbitrary streaming chunk boundaries.
 */

import {
  clamp,
  clamp01,
  deterministicUnit,
  mappedPressure,
  mix,
  mixRadians,
  normalizeRadians,
  POINT_EPSILON,
  STUDIO_DRY_MEDIA_ANISOTROPIC_PRESETS_V1,
  type StudioDryMediaAnisotropicMarkShapeV1,
  type StudioDryMediaAnisotropicPresetIdV1,
  type StudioDryMediaAnisotropicPresetV1,
  TAU,
} from "./studio-dry-media-anisotropic-grain";

export const STUDIO_DRY_MEDIA_ANISOTROPIC_GRAIN_VERSION_V1 = 1 as const;

export const STUDIO_DRY_MEDIA_ANISOTROPIC_GRAIN_LIMITS_V1 = Object.freeze({
  coordinateAbs: 1_000_000_000,
  baseWidth: Object.freeze({ min: 0.25, max: 4_096 }),
  stations: Object.freeze({ min: 1, max: 131_072 }),
  marks: Object.freeze({ min: 1, max: 1_048_576 }),
  packedBytes: Object.freeze({ min: 64, max: 256 * 1024 * 1024 }),
});

export const DEFAULT_STUDIO_DRY_MEDIA_MAX_STATIONS_V1 = 131_072;

export const DEFAULT_STUDIO_DRY_MEDIA_MAX_MARKS_V1 = 524_288;

const MIN_STATION_SPACING = 0.25;

export interface StudioDryMediaAnisotropicSampleV1 {
  readonly x: number;
  readonly y: number;
  readonly pressure: number;
  readonly tiltX?: number;
  readonly tiltY?: number;
  readonly twist?: number;
}

export interface StudioDryMediaAnisotropicOptionsV1 {
  readonly presetId: StudioDryMediaAnisotropicPresetIdV1;
  readonly seed: number;
  readonly baseWidth: number;
  readonly maximumStations?: number;
  readonly maximumMarks?: number;
}

export interface StudioDryMediaAnisotropicStationV1 {
  readonly index: number;
  readonly x: number;
  readonly y: number;
  readonly cumulativeDistance: number;
  readonly tangentRadians: number;
  readonly tiltAzimuthRadians: number;
  readonly orientationRadians: number;
  readonly pressure: number;
  readonly tiltMagnitude: number;
  readonly width: number;
  readonly opacity: number;
  readonly flow: number;
  readonly spacing: number;
}

export interface StudioDryMediaAnisotropicMarkV1 {
  readonly version: typeof STUDIO_DRY_MEDIA_ANISOTROPIC_GRAIN_VERSION_V1;
  readonly shape: StudioDryMediaAnisotropicMarkShapeV1;
  readonly stationIndex: number;
  readonly laneIndex: number;
  readonly x: number;
  readonly y: number;
  readonly halfLength: number;
  readonly halfThickness: number;
  readonly angleRadians: number;
  /** Product of station opacity, flow and deterministic lane coverage. */
  readonly alpha: number;
  readonly opacity: number;
  readonly flow: number;
  readonly hardness: number;
  readonly edgeRoughness: number;
  readonly grainFrequency: number;
  readonly grainPhase: number;
  readonly superellipseExponent: number;
}

export interface StudioDryMediaAnisotropicWorkV1 {
  readonly sourceSamples: number;
  readonly evaluatedSegments: number;
  readonly emittedStations: number;
  readonly evaluatedMarkCandidates: number;
  readonly emittedMarks: number;
}

interface StudioDryMediaNormalizedSampleV1 {
  readonly x: number;
  readonly y: number;
  readonly pressure: number;
  readonly tiltX: number;
  readonly tiltY: number;
  readonly twist: number;
}

export interface StudioDryMediaAnisotropicStateV1 {
  readonly kind: "studio-dry-media-anisotropic-state";
  readonly version: typeof STUDIO_DRY_MEDIA_ANISOTROPIC_GRAIN_VERSION_V1;
  readonly presetId: StudioDryMediaAnisotropicPresetIdV1;
  readonly seed: number;
  readonly baseWidth: number;
  readonly maximumStations: number;
  readonly maximumMarks: number;
  readonly previousSample: StudioDryMediaNormalizedSampleV1;
  readonly lastTangentRadians: number;
  readonly cumulativeDistance: number;
  readonly distanceSinceLastStation: number;
  readonly lastSpacing: number;
  readonly nextStationIndex: number;
  readonly emittedMarkCount: number;
  readonly sourceSampleCount: number;
  readonly evaluatedSegmentCount: number;
  readonly evaluatedMarkCandidateCount: number;
}

export type StudioDryMediaAnisotropicFailureReasonV1 =
  | "invalid-input"
  | "invalid-options"
  | "invalid-state"
  | "station-budget"
  | "mark-budget"
  | "numeric-overflow";

interface StudioDryMediaAnisotropicFailureV1 {
  readonly ok: false;
  readonly reason: StudioDryMediaAnisotropicFailureReasonV1;
}

export type StudioDryMediaAnisotropicBeginResultV1 =
  | Readonly<{
      readonly ok: true;
      readonly state: StudioDryMediaAnisotropicStateV1;
      readonly station: StudioDryMediaAnisotropicStationV1;
      readonly marks: readonly StudioDryMediaAnisotropicMarkV1[];
      readonly work: StudioDryMediaAnisotropicWorkV1;
    }>
  | StudioDryMediaAnisotropicFailureV1;

export type StudioDryMediaAnisotropicAppendResultV1 =
  | Readonly<{
      readonly ok: true;
      readonly state: StudioDryMediaAnisotropicStateV1;
      readonly stations: readonly StudioDryMediaAnisotropicStationV1[];
      readonly marks: readonly StudioDryMediaAnisotropicMarkV1[];
      readonly work: StudioDryMediaAnisotropicWorkV1;
    }>
  | StudioDryMediaAnisotropicFailureV1;

export interface StudioDryMediaAnisotropicPlanInputV1 {
  readonly samples: readonly StudioDryMediaAnisotropicSampleV1[];
  readonly options: StudioDryMediaAnisotropicOptionsV1;
}

export type StudioDryMediaAnisotropicPlanResultV1 =
  | Readonly<{
      readonly ok: true;
      readonly state: StudioDryMediaAnisotropicStateV1;
      readonly stations: readonly StudioDryMediaAnisotropicStationV1[];
      readonly marks: readonly StudioDryMediaAnisotropicMarkV1[];
      readonly work: StudioDryMediaAnisotropicWorkV1;
    }>
  | StudioDryMediaAnisotropicFailureV1;

function failure(
  reason: StudioDryMediaAnisotropicFailureReasonV1,
): StudioDryMediaAnisotropicFailureV1 {
  return Object.freeze({ ok: false, reason });
}

function normalizedSample(
  input: StudioDryMediaAnisotropicSampleV1,
): StudioDryMediaNormalizedSampleV1 | null {
  if (
    typeof input !== "object"
    || input === null
    || !Number.isFinite(input.x)
    || Math.abs(input.x) > STUDIO_DRY_MEDIA_ANISOTROPIC_GRAIN_LIMITS_V1.coordinateAbs
    || !Number.isFinite(input.y)
    || Math.abs(input.y) > STUDIO_DRY_MEDIA_ANISOTROPIC_GRAIN_LIMITS_V1.coordinateAbs
    || !Number.isFinite(input.pressure)
    || input.pressure < 0
    || input.pressure > 1
  ) return null;
  const tiltX = input.tiltX ?? 0;
  const tiltY = input.tiltY ?? 0;
  const twist = input.twist ?? 0;
  if (
    !Number.isFinite(tiltX)
    || tiltX < -90
    || tiltX > 90
    || !Number.isFinite(tiltY)
    || tiltY < -90
    || tiltY > 90
    || !Number.isFinite(twist)
    || twist < 0
    || twist > 359
  ) return null;
  return Object.freeze({
    x: input.x,
    y: input.y,
    pressure: input.pressure,
    tiltX,
    tiltY,
    twist,
  });
}

function sampleBetween(
  start: StudioDryMediaNormalizedSampleV1,
  end: StudioDryMediaNormalizedSampleV1,
  amount: number,
): StudioDryMediaNormalizedSampleV1 {
  const t = clamp01(amount);
  return {
    x: mix(start.x, end.x, t),
    y: mix(start.y, end.y, t),
    pressure: mix(start.pressure, end.pressure, t),
    tiltX: mix(start.tiltX, end.tiltX, t),
    tiltY: mix(start.tiltY, end.tiltY, t),
    twist: mix(start.twist, end.twist, t),
  };
}

function optionsAreValid(options: StudioDryMediaAnisotropicOptionsV1): boolean {
  if (typeof options !== "object" || options === null) return false;
  const maximumStations =
    options.maximumStations ?? DEFAULT_STUDIO_DRY_MEDIA_MAX_STATIONS_V1;
  const maximumMarks =
    options.maximumMarks ?? DEFAULT_STUDIO_DRY_MEDIA_MAX_MARKS_V1;
  return Object.hasOwn(STUDIO_DRY_MEDIA_ANISOTROPIC_PRESETS_V1, options.presetId)
    && Number.isSafeInteger(options.seed)
    && options.seed >= 0
    && options.seed <= 0xffff_ffff
    && Number.isFinite(options.baseWidth)
    && options.baseWidth >= STUDIO_DRY_MEDIA_ANISOTROPIC_GRAIN_LIMITS_V1.baseWidth.min
    && options.baseWidth <= STUDIO_DRY_MEDIA_ANISOTROPIC_GRAIN_LIMITS_V1.baseWidth.max
    && Number.isSafeInteger(maximumStations)
    && maximumStations >= STUDIO_DRY_MEDIA_ANISOTROPIC_GRAIN_LIMITS_V1.stations.min
    && maximumStations <= STUDIO_DRY_MEDIA_ANISOTROPIC_GRAIN_LIMITS_V1.stations.max
    && Number.isSafeInteger(maximumMarks)
    && maximumMarks >= STUDIO_DRY_MEDIA_ANISOTROPIC_GRAIN_LIMITS_V1.marks.min
    && maximumMarks <= STUDIO_DRY_MEDIA_ANISOTROPIC_GRAIN_LIMITS_V1.marks.max;
}

function stateIsValid(state: StudioDryMediaAnisotropicStateV1): boolean {
  if (
    typeof state !== "object"
    || state === null
    || state.kind !== "studio-dry-media-anisotropic-state"
    || state.version !== STUDIO_DRY_MEDIA_ANISOTROPIC_GRAIN_VERSION_V1
    || !Object.hasOwn(STUDIO_DRY_MEDIA_ANISOTROPIC_PRESETS_V1, state.presetId)
    || normalizedSample(state.previousSample) === null
    || !Number.isSafeInteger(state.seed)
    || state.seed < 0
    || state.seed > 0xffff_ffff
    || !Number.isFinite(state.baseWidth)
    || state.baseWidth < STUDIO_DRY_MEDIA_ANISOTROPIC_GRAIN_LIMITS_V1.baseWidth.min
    || state.baseWidth > STUDIO_DRY_MEDIA_ANISOTROPIC_GRAIN_LIMITS_V1.baseWidth.max
    || !Number.isSafeInteger(state.maximumStations)
    || state.maximumStations < STUDIO_DRY_MEDIA_ANISOTROPIC_GRAIN_LIMITS_V1.stations.min
    || state.maximumStations > STUDIO_DRY_MEDIA_ANISOTROPIC_GRAIN_LIMITS_V1.stations.max
    || !Number.isSafeInteger(state.maximumMarks)
    || state.maximumMarks < STUDIO_DRY_MEDIA_ANISOTROPIC_GRAIN_LIMITS_V1.marks.min
    || state.maximumMarks > STUDIO_DRY_MEDIA_ANISOTROPIC_GRAIN_LIMITS_V1.marks.max
  ) return false;
  const finiteNonNegative = [
    state.cumulativeDistance,
    state.distanceSinceLastStation,
    state.lastSpacing,
  ].every((value) => Number.isFinite(value) && value >= 0);
  return Number.isFinite(state.lastTangentRadians)
    && finiteNonNegative
    && state.lastSpacing >= MIN_STATION_SPACING
    && Number.isSafeInteger(state.nextStationIndex)
    && state.nextStationIndex >= 1
    && state.nextStationIndex <= state.maximumStations
    && Number.isSafeInteger(state.emittedMarkCount)
    && state.emittedMarkCount >= 0
    && state.emittedMarkCount <= state.maximumMarks
    && Number.isSafeInteger(state.sourceSampleCount)
    && state.sourceSampleCount >= 1
    && Number.isSafeInteger(state.evaluatedSegmentCount)
    && state.evaluatedSegmentCount >= 0
    && Number.isSafeInteger(state.evaluatedMarkCandidateCount)
    && state.evaluatedMarkCandidateCount >= state.emittedMarkCount;
}

function frozenState(
  state: Omit<StudioDryMediaAnisotropicStateV1, "kind" | "version">,
): StudioDryMediaAnisotropicStateV1 {
  return Object.freeze({
    kind: "studio-dry-media-anisotropic-state",
    version: STUDIO_DRY_MEDIA_ANISOTROPIC_GRAIN_VERSION_V1,
    ...state,
    previousSample: Object.freeze({ ...state.previousSample }),
  });
}

function tiltMetrics(
  sample: StudioDryMediaNormalizedSampleV1,
): Readonly<{ magnitude: number; azimuth: number }> {
  const length = Math.hypot(sample.tiltX, sample.tiltY);
  if (length <= POINT_EPSILON) return { magnitude: 0, azimuth: 0 };
  return {
    magnitude: clamp01(length / 90),
    azimuth: Math.atan2(sample.tiltY, sample.tiltX),
  };
}

function createStation(
  index: number,
  sample: StudioDryMediaNormalizedSampleV1,
  cumulativeDistance: number,
  tangentRadians: number,
  baseWidth: number,
  preset: StudioDryMediaAnisotropicPresetV1,
): StudioDryMediaAnisotropicStationV1 | null {
  const tilt = tiltMetrics(sample);
  const tiltMix = tilt.magnitude * preset.tiltOrientationInfluence;
  const tiltOrTangent = tilt.magnitude > 0
    ? mixRadians(tangentRadians, tilt.azimuth, tiltMix)
    : tangentRadians;
  const orientationRadians = normalizeRadians(
    tiltOrTangent + sample.twist / 360 * TAU * preset.twistInfluence,
  );
  const width = baseWidth * mappedPressure(
    sample.pressure,
    preset.widthScale.minimum,
    preset.widthScale.maximum,
    preset.widthScale.pressureCurve,
  );
  const opacity = mappedPressure(
    sample.pressure,
    preset.opacityScale.minimum,
    preset.opacityScale.maximum,
    preset.opacityScale.pressureCurve,
  );
  const flow = mappedPressure(
    sample.pressure,
    preset.flowScale.minimum,
    preset.flowScale.maximum,
    preset.flowScale.pressureCurve,
  );
  const spacing = Math.max(
    MIN_STATION_SPACING,
    preset.minimumSpacing,
    width * preset.spacingRatio,
  );
  const numeric = [
    cumulativeDistance,
    tangentRadians,
    tilt.azimuth,
    orientationRadians,
    width,
    opacity,
    flow,
    spacing,
  ];
  if (!numeric.every(Number.isFinite) || width <= 0 || spacing <= 0) return null;
  return Object.freeze({
    index,
    x: sample.x,
    y: sample.y,
    cumulativeDistance,
    tangentRadians: normalizeRadians(tangentRadians),
    tiltAzimuthRadians: normalizeRadians(tilt.azimuth),
    orientationRadians,
    pressure: sample.pressure,
    tiltMagnitude: tilt.magnitude,
    width,
    opacity: clamp01(opacity),
    flow: clamp01(flow),
    spacing,
  });
}

function createMarks(
  station: StudioDryMediaAnisotropicStationV1,
  preset: StudioDryMediaAnisotropicPresetV1,
  seed: number,
): Readonly<{
  marks: readonly StudioDryMediaAnisotropicMarkV1[];
  evaluatedCandidates: number;
}> | null {
  const marks: StudioDryMediaAnisotropicMarkV1[] = [];
  const tangentCosine = Math.cos(station.tangentRadians);
  const tangentSine = Math.sin(station.tangentRadians);
  const normalX = -tangentSine;
  const normalY = tangentCosine;

  for (let laneIndex = 0; laneIndex < preset.laneCount; laneIndex += 1) {
    const enabled = laneIndex < preset.minimumLaneCount
      || deterministicUnit(seed, station.index, laneIndex, 0) < preset.density;
    if (!enabled) continue;
    const laneUnit = preset.laneCount <= 1
      ? 0
      : laneIndex / (preset.laneCount - 1) * 2 - 1;
    const lateralNoise =
      deterministicUnit(seed, station.index, laneIndex, 1) * 2 - 1;
    const longitudinalNoise =
      deterministicUnit(seed, station.index, laneIndex, 2) * 2 - 1;
    const lateralOffset = station.width
      * preset.lateralSpread
      * clamp(laneUnit * 0.82 + lateralNoise * 0.28, -1, 1);
    const longitudinalOffset = station.spacing
      * preset.longitudinalJitter
      * longitudinalNoise;
    const halfLength = station.width * mix(
      preset.halfLengthRatio.minimum,
      preset.halfLengthRatio.maximum,
      deterministicUnit(seed, station.index, laneIndex, 3),
    );
    const sampledHalfThickness = station.width * mix(
      preset.halfThicknessRatio.minimum,
      preset.halfThicknessRatio.maximum,
      deterministicUnit(seed, station.index, laneIndex, 4),
    );
    const halfThickness = Math.max(
      0.08,
      Math.min(sampledHalfThickness, halfLength / preset.minimumAspectRatio),
    );
    const angleRadians = normalizeRadians(
      station.orientationRadians
        + (deterministicUnit(seed, station.index, laneIndex, 5) * 2 - 1)
          * preset.orientationJitterRadians,
    );
    const laneCoverage =
      0.58 + deterministicUnit(seed, station.index, laneIndex, 6) * 0.42;
    const alpha = clamp01(station.opacity * station.flow * laneCoverage);
    const mark: StudioDryMediaAnisotropicMarkV1 = Object.freeze({
      version: STUDIO_DRY_MEDIA_ANISOTROPIC_GRAIN_VERSION_V1,
      shape: preset.shape,
      stationIndex: station.index,
      laneIndex,
      x:
        station.x
        + tangentCosine * longitudinalOffset
        + normalX * lateralOffset,
      y:
        station.y
        + tangentSine * longitudinalOffset
        + normalY * lateralOffset,
      halfLength,
      halfThickness,
      angleRadians,
      alpha,
      opacity: station.opacity,
      flow: station.flow,
      hardness: mix(
        preset.hardness.minimum,
        preset.hardness.maximum,
        deterministicUnit(seed, station.index, laneIndex, 7),
      ),
      edgeRoughness: mix(
        preset.edgeRoughness.minimum,
        preset.edgeRoughness.maximum,
        deterministicUnit(seed, station.index, laneIndex, 8),
      ),
      grainFrequency: mix(
        preset.grainFrequency.minimum,
        preset.grainFrequency.maximum,
        deterministicUnit(seed, station.index, laneIndex, 9),
      ),
      grainPhase: deterministicUnit(seed, station.index, laneIndex, 10) * TAU,
      superellipseExponent: mix(
        preset.superellipseExponent.minimum,
        preset.superellipseExponent.maximum,
        deterministicUnit(seed, station.index, laneIndex, 11),
      ),
    });
    const numeric = [
      mark.x,
      mark.y,
      mark.halfLength,
      mark.halfThickness,
      mark.angleRadians,
      mark.alpha,
      mark.opacity,
      mark.flow,
      mark.hardness,
      mark.edgeRoughness,
      mark.grainFrequency,
      mark.grainPhase,
      mark.superellipseExponent,
    ];
    if (
      !numeric.every(Number.isFinite)
      || mark.halfLength <= 0
      || mark.halfThickness <= 0
      || mark.halfLength / mark.halfThickness + POINT_EPSILON
        < preset.minimumAspectRatio
    ) return null;
    marks.push(mark);
  }
  return Object.freeze({
    marks: Object.freeze(marks),
    evaluatedCandidates: preset.laneCount,
  });
}

function emptyWork(sourceSamples: number): StudioDryMediaAnisotropicWorkV1 {
  return Object.freeze({
    sourceSamples,
    evaluatedSegments: 0,
    emittedStations: 0,
    evaluatedMarkCandidates: 0,
    emittedMarks: 0,
  });
}

export function beginStudioDryMediaAnisotropicGrainV1(
  sampleInput: StudioDryMediaAnisotropicSampleV1,
  options: StudioDryMediaAnisotropicOptionsV1,
): StudioDryMediaAnisotropicBeginResultV1 {
  if (!optionsAreValid(options)) return failure("invalid-options");
  const sample = normalizedSample(sampleInput);
  if (!sample) return failure("invalid-input");
  const preset = STUDIO_DRY_MEDIA_ANISOTROPIC_PRESETS_V1[options.presetId];
  const maximumStations =
    options.maximumStations ?? DEFAULT_STUDIO_DRY_MEDIA_MAX_STATIONS_V1;
  const maximumMarks =
    options.maximumMarks ?? DEFAULT_STUDIO_DRY_MEDIA_MAX_MARKS_V1;
  const tilt = tiltMetrics(sample);
  const initialTangent = tilt.magnitude > 0
    ? tilt.azimuth
    : normalizeRadians(sample.twist / 360 * TAU);
  const station = createStation(
    0,
    sample,
    0,
    initialTangent,
    options.baseWidth,
    preset,
  );
  if (!station) return failure("numeric-overflow");
  const plannedMarks = createMarks(station, preset, options.seed);
  if (!plannedMarks) return failure("numeric-overflow");
  if (plannedMarks.marks.length > maximumMarks) return failure("mark-budget");
  const state = frozenState({
    presetId: options.presetId,
    seed: options.seed,
    baseWidth: options.baseWidth,
    maximumStations,
    maximumMarks,
    previousSample: sample,
    lastTangentRadians: initialTangent,
    cumulativeDistance: 0,
    distanceSinceLastStation: 0,
    lastSpacing: station.spacing,
    nextStationIndex: 1,
    emittedMarkCount: plannedMarks.marks.length,
    sourceSampleCount: 1,
    evaluatedSegmentCount: 0,
    evaluatedMarkCandidateCount: plannedMarks.evaluatedCandidates,
  });
  return Object.freeze({
    ok: true,
    state,
    station,
    marks: plannedMarks.marks,
    work: Object.freeze({
      ...emptyWork(1),
      emittedStations: 1,
      evaluatedMarkCandidates: plannedMarks.evaluatedCandidates,
      emittedMarks: plannedMarks.marks.length,
    }),
  });
}

export function appendStudioDryMediaAnisotropicGrainV1(
  state: StudioDryMediaAnisotropicStateV1,
  sampleInputs: readonly StudioDryMediaAnisotropicSampleV1[],
): StudioDryMediaAnisotropicAppendResultV1 {
  if (!stateIsValid(state)) return failure("invalid-state");
  if (!Array.isArray(sampleInputs)) return failure("invalid-input");

  const preset = STUDIO_DRY_MEDIA_ANISOTROPIC_PRESETS_V1[state.presetId];
  let previousSample = state.previousSample;
  let lastTangentRadians = state.lastTangentRadians;
  let cumulativeDistance = state.cumulativeDistance;
  let distanceSinceLastStation = state.distanceSinceLastStation;
  let lastSpacing = state.lastSpacing;
  let nextStationIndex = state.nextStationIndex;
  let emittedMarkCount = state.emittedMarkCount;
  let evaluatedSegments = 0;
  let evaluatedMarkCandidates = 0;
  const stations: StudioDryMediaAnisotropicStationV1[] = [];
  const marks: StudioDryMediaAnisotropicMarkV1[] = [];

  for (const sampleInput of sampleInputs) {
    const nextSample = normalizedSample(sampleInput);
    if (!nextSample) return failure("invalid-input");
    evaluatedSegments += 1;
    const dx = nextSample.x - previousSample.x;
    const dy = nextSample.y - previousSample.y;
    const segmentLength = Math.hypot(dx, dy);
    if (!Number.isFinite(segmentLength)) return failure("numeric-overflow");
    if (segmentLength <= POINT_EPSILON) {
      previousSample = nextSample;
      continue;
    }

    const rawTangent = Math.atan2(dy, dx);
    const segmentTangent = mixRadians(
      lastTangentRadians,
      rawTangent,
      preset.tangentResponse,
    );
    let segmentOffset = 0;
    let remainingToNext = Math.max(
      MIN_STATION_SPACING,
      lastSpacing - distanceSinceLastStation,
    );
    while (
      remainingToNext <= segmentLength - segmentOffset + POINT_EPSILON
    ) {
      if (nextStationIndex >= state.maximumStations) {
        return failure("station-budget");
      }
      segmentOffset += remainingToNext;
      const amount = clamp01(segmentOffset / segmentLength);
      const sampled = sampleBetween(previousSample, nextSample, amount);
      const station = createStation(
        nextStationIndex,
        sampled,
        cumulativeDistance + segmentOffset,
        segmentTangent,
        state.baseWidth,
        preset,
      );
      if (!station) return failure("numeric-overflow");
      const plannedMarks = createMarks(station, preset, state.seed);
      if (!plannedMarks) return failure("numeric-overflow");
      evaluatedMarkCandidates += plannedMarks.evaluatedCandidates;
      if (
        emittedMarkCount + marks.length + plannedMarks.marks.length
          > state.maximumMarks
      ) return failure("mark-budget");
      stations.push(station);
      marks.push(...plannedMarks.marks);
      nextStationIndex += 1;
      lastSpacing = station.spacing;
      distanceSinceLastStation = 0;
      remainingToNext = lastSpacing;
    }
    distanceSinceLastStation += Math.max(0, segmentLength - segmentOffset);
    cumulativeDistance += segmentLength;
    lastTangentRadians = segmentTangent;
    previousSample = nextSample;
  }

  emittedMarkCount += marks.length;
  const nextState = frozenState({
    presetId: state.presetId,
    seed: state.seed,
    baseWidth: state.baseWidth,
    maximumStations: state.maximumStations,
    maximumMarks: state.maximumMarks,
    previousSample,
    lastTangentRadians,
    cumulativeDistance,
    distanceSinceLastStation,
    lastSpacing,
    nextStationIndex,
    emittedMarkCount,
    sourceSampleCount: state.sourceSampleCount + sampleInputs.length,
    evaluatedSegmentCount: state.evaluatedSegmentCount + evaluatedSegments,
    evaluatedMarkCandidateCount:
      state.evaluatedMarkCandidateCount + evaluatedMarkCandidates,
  });
  return Object.freeze({
    ok: true,
    state: nextState,
    stations: Object.freeze(stations),
    marks: Object.freeze(marks),
    work: Object.freeze({
      sourceSamples: sampleInputs.length,
      evaluatedSegments,
      emittedStations: stations.length,
      evaluatedMarkCandidates,
      emittedMarks: marks.length,
    }),
  });
}

export function planStudioDryMediaAnisotropicGrainV1(
  input: StudioDryMediaAnisotropicPlanInputV1,
): StudioDryMediaAnisotropicPlanResultV1 {
  if (
    typeof input !== "object"
    || input === null
    || !Array.isArray(input.samples)
    || input.samples.length < 1
  ) return failure("invalid-input");
  const begun = beginStudioDryMediaAnisotropicGrainV1(
    input.samples[0]!,
    input.options,
  );
  if (!begun.ok) return begun;
  const appended = appendStudioDryMediaAnisotropicGrainV1(
    begun.state,
    input.samples.slice(1),
  );
  if (!appended.ok) return appended;
  const stations = Object.freeze([begun.station, ...appended.stations]);
  const marks = Object.freeze([...begun.marks, ...appended.marks]);
  return Object.freeze({
    ok: true,
    state: appended.state,
    stations,
    marks,
    work: Object.freeze({
      sourceSamples: input.samples.length,
      evaluatedSegments: appended.work.evaluatedSegments,
      emittedStations: stations.length,
      evaluatedMarkCandidates:
        begun.work.evaluatedMarkCandidates
        + appended.work.evaluatedMarkCandidates,
      emittedMarks: marks.length,
    }),
  });
}
