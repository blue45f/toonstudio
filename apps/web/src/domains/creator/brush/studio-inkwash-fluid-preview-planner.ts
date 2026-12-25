/**
 * Causal, suffix-only InkWash preview stamp planner and shared stroke/stamp types
 * extracted from `studio-inkwash-fluid.ts`.
 */

/** InkWash §05: gaussian stamps spaced at 0.6 × radius. */
export const STUDIO_INKWASH_STAMP_SPACING_RATIO = 0.6;
/**
 * 획 평균 간격에 해당하는 기준 속도. `speedShrink = 1/(1 + pace*0.85)` 에 들어가므로 이 값이
 * 곧 "보통 속도로 그은 획"의 굵기·농도 배율을 정한다. 환경 변수로 흔들지 않는 고정 상수여야
 * 라이브·커밋·내보내기가 같은 그림을 만든다.
 */
export const STUDIO_INKWASH_NOMINAL_PACE = 0.45;

export interface StudioInkwashFluidStamp {
  readonly x: number;
  readonly y: number;
  readonly radius: number;
  /** Additive per-channel optical density. Water stamps pass ~0. */
  readonly pigment: readonly [number, number, number];
  /** Saturating wetness (MAX, not accumulate). */
  readonly wetness: number;
  /** Coarse-grid motion impulse. Water stamps push; pen stamps stay near 0. */
  readonly velocity: readonly [number, number];
}

export interface StudioInkwashFluidStrokeSample {
  readonly x: number;
  readonly y: number;
  readonly pressure: number;
  readonly timeMs?: number;
}

export interface StudioInkwashFluidStrokeInput {
  readonly tool: "pen" | "water";
  readonly samples: readonly StudioInkwashFluidStrokeSample[];
  readonly radius: number;
  readonly pigmentLoad: number;
  readonly wetnessLoad: number;
  readonly spectralAbsorption?: Readonly<{ r: number; g: number; b: number }>;
  readonly inkColor?: Readonly<{ r: number; g: number; b: number }>;
}

/**
 * Causal, suffix-only preview planner. It emits the same Gaussian/Beer-Lambert material inputs as
 * the committed InkWash deposit without mutating the authoritative shared wash or running Stam.
 * The two explicit scales compensate only for the diffusion/darkening that is deliberately absent
 * from pointer frames; committed pixels and physical constants stay untouched.
 */
export interface StudioInkwashFluidPreviewPlannerOptions {
  readonly tool: "pen" | "water";
  readonly radius: number;
  readonly pigmentLoad: number;
  readonly wetnessLoad: number;
  readonly spectralAbsorption?: Readonly<{ r: number; g: number; b: number }>;
  readonly inkColor?: Readonly<{ r: number; g: number; b: number }>;
}

export interface StudioInkwashFluidPreviewPlannerState {
  readonly tool: "pen" | "water";
  readonly baseRadius: number;
  readonly spacing: number;
  readonly pigmentLoad: number;
  readonly wetnessLoad: number;
  readonly absorption: readonly [number, number, number];
  started: boolean;
  previousX: number;
  previousY: number;
  previousPressure: number;
  untilNextStamp: number;
  meanSegmentLength: number;
  segmentCount: number;
}

export interface StudioInkwashFluidPreviewPlan {
  readonly stamps: readonly StudioInkwashFluidStamp[];
  readonly dirtyBounds: Readonly<{
    x: number;
    y: number;
    width: number;
    height: number;
  }> | null;
}

export function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return value <= min ? min : value >= max ? max : value;
}

export function clamp01(value: number): number {
  return clamp(value, 0, 1);
}

export function safePressure(value: unknown, fallback = 0.55): number {
  return typeof value === "number" && Number.isFinite(value)
    ? clamp01(value)
    : fallback;
}

export function finite(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

export function spectralColor(input: StudioInkwashFluidStrokeInput): [number, number, number] {
  const spec = input.spectralAbsorption ?? { r: 1, g: 0.96, b: 0.88 };
  const color = input.inkColor;
  if (!color) return [spec.r, spec.g, spec.b];
  const reflectanceR = clamp(color.r / 255, 0.02, 0.98);
  const reflectanceG = clamp(color.g / 255, 0.02, 0.98);
  const reflectanceB = clamp(color.b / 255, 0.02, 0.98);
  return [
    -Math.log(reflectanceR) * spec.r,
    -Math.log(reflectanceG) * spec.g,
    -Math.log(reflectanceB) * spec.b,
  ];
}

export function createStudioInkwashFluidPreviewPlanner(
  options: StudioInkwashFluidPreviewPlannerOptions,
): StudioInkwashFluidPreviewPlannerState {
  const baseRadius = Math.max(0.75, options.radius);
  const absorption = spectralColor({
    tool: options.tool,
    samples: [],
    radius: options.radius,
    pigmentLoad: options.pigmentLoad,
    wetnessLoad: options.wetnessLoad,
    ...(options.spectralAbsorption
      ? { spectralAbsorption: options.spectralAbsorption }
      : {}),
    ...(options.inkColor ? { inkColor: options.inkColor } : {}),
  });
  return {
    tool: options.tool,
    baseRadius,
    spacing: Math.max(
      0.35,
      baseRadius * STUDIO_INKWASH_STAMP_SPACING_RATIO,
    ),
    pigmentLoad: Math.max(0, options.pigmentLoad),
    wetnessLoad: clamp01(options.wetnessLoad),
    absorption,
    started: false,
    previousX: 0,
    previousY: 0,
    previousPressure: 0.55,
    untilNextStamp: 0,
    meanSegmentLength: 0,
    segmentCount: 0,
  };
}

/**
 * Emits only new stamps for an accepted sample suffix. Chunk boundaries are invisible: persistent
 * arc-length phase, previous pressure and the running local pace all live in the planner state.
 */
export function planStudioInkwashFluidPreviewStamps(
  state: StudioInkwashFluidPreviewPlannerState,
  inputSamples: readonly StudioInkwashFluidStrokeSample[],
): StudioInkwashFluidPreviewPlan {
  const samples = inputSamples.filter(
    (sample) => finite(sample.x) && finite(sample.y),
  );
  if (samples.length === 0) return { stamps: [], dirtyBounds: null };

  const stamps: StudioInkwashFluidStamp[] = [];
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  const isWater = state.tool === "water";

  const emit = (
    x: number,
    y: number,
    pressure: number,
    directionX: number,
    directionY: number,
    speed: number,
  ): void => {
    const normalizedPressure = safePressure(pressure, state.previousPressure);
    const speedShrink = 1 / (1 + speed * (isWater ? 0.35 : 0.85));
    const pressureGrow = 0.35 + 0.65 * normalizedPressure;
    // The committed deposit computes radius and density from exactly these terms. Any
    // preview-only factor here is a promise the commit does not keep — the live/commit fidelity
    // gate measures that difference directly.
    const radius = state.baseRadius * pressureGrow * speedShrink;
    const densityScale =
      state.pigmentLoad
      * (0.4 + 0.6 * normalizedPressure)
      * speedShrink;
    const impulse = isWater
      ? 0.55 * Math.min(1.8, 0.35 + speed * 8)
      : 0;
    const stamp: StudioInkwashFluidStamp = {
      x,
      y,
      radius,
      pigment: isWater || densityScale <= 0
        ? [0, 0, 0]
        : [
          state.absorption[0] * densityScale,
          state.absorption[1] * densityScale,
          state.absorption[2] * densityScale,
        ],
      wetness: isWater
        ? state.wetnessLoad * (0.55 + 0.45 * normalizedPressure)
        : state.wetnessLoad,
      velocity: isWater
        ? [directionX * impulse, directionY * impulse]
        : [0, 0],
    };
    stamps.push(stamp);
    const reach = radius * 2 + 1;
    minX = Math.min(minX, x - reach);
    minY = Math.min(minY, y - reach);
    maxX = Math.max(maxX, x + reach);
    maxY = Math.max(maxY, y + reach);
  };

  let firstIndex = 0;
  if (!state.started) {
    const first = samples[0]!;
    const initialPressure = safePressure(first.pressure);
    emit(
      first.x,
      first.y,
      initialPressure,
      0,
      0,
      STUDIO_INKWASH_NOMINAL_PACE,
    );
    state.started = true;
    state.previousX = first.x;
    state.previousY = first.y;
    state.previousPressure = initialPressure;
    state.untilNextStamp = state.spacing;
    firstIndex = 1;
  }

  for (let index = firstIndex; index < samples.length; index += 1) {
    const sample = samples[index]!;
    const dx = sample.x - state.previousX;
    const dy = sample.y - state.previousY;
    const span = Math.hypot(dx, dy);
    const currentPressure = safePressure(sample.pressure, state.previousPressure);
    if (span <= 1e-9) {
      state.previousX = sample.x;
      state.previousY = sample.y;
      state.previousPressure = currentPressure;
      continue;
    }

    const referenceSegment = state.segmentCount === 0
      ? span
      : state.meanSegmentLength;
    const relativePace = referenceSegment > 1e-6
      ? span / referenceSegment
      : 1;
    const speed =
      STUDIO_INKWASH_NOMINAL_PACE * Math.min(4, relativePace);
    const directionX = dx / span;
    const directionY = dy / span;

    for (
      let travelled = state.untilNextStamp;
      travelled <= span + 1e-9;
      travelled += state.spacing
    ) {
      const amount = travelled / span;
      emit(
        state.previousX + dx * amount,
        state.previousY + dy * amount,
        state.previousPressure
          + (currentPressure - state.previousPressure) * amount,
        directionX,
        directionY,
        speed,
      );
      state.untilNextStamp = travelled + state.spacing;
    }
    state.untilNextStamp -= span;
    state.meanSegmentLength = (
      state.meanSegmentLength * state.segmentCount + span
    ) / (state.segmentCount + 1);
    state.segmentCount += 1;
    state.previousX = sample.x;
    state.previousY = sample.y;
    state.previousPressure = currentPressure;
  }

  return {
    stamps,
    dirtyBounds: stamps.length === 0
      ? null
      : {
          x: Math.floor(minX),
          y: Math.floor(minY),
          width: Math.max(1, Math.ceil(maxX) - Math.floor(minX) + 1),
          height: Math.max(1, Math.ceil(maxY) - Math.floor(minY) + 1),
        },
  };
}
