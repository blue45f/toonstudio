/**
 * CC0 MyPaint 프리셋의 경량 런타임 스탬프 튜닝·선형화 수학 모듈.
 *
 * 원본 `.myb` 전사 카탈로그(`cc0-mypaint-preset-import.ts`)를 정적 그래프에 끌어들이지 않고
 * 스탬프 엔진·기본값 해석기가 필요한 튜닝 테이블과 libmypaint dab 선형화 수학만 제공한다.
 * `cc0-mypaint-stamp-tuning.test.ts`가 원본 카탈로그와 100% 비트 동일성을 검증한다.
 */

/** Brush ids of this import pool: `mypaint-cc0--{preset}`. */
export const STUDIO_CC0_MYPAINT_PRESET_BRUSH_ID_PREFIX = "mypaint-cc0--" as const;

/**
 * Stamp kinds this pool maps onto. Subset of the engine's `StudioStampBrushKind` — declared
 * locally so this runtime leaf module never depends on the stamp engine or the verbatim catalog.
 */
export type StudioCc0MypaintStampKind =
  | "airbrush"
  | "pencil"
  | "ink"
  | "watercolor"
  | "mypaint"
  | "charcoal"
  | "pastel";

/** Mapped stamp tuning — the walker-executable projection of the verbatim `.myb` table. */
export interface StudioCc0MypaintStampTuning {
  readonly spacingRatio: number;
  readonly flow: number;
  readonly hardness: number;
  readonly minSizeRatio: number;
  readonly sizeScale: number;
  readonly scatter: number;
  readonly scatterPressureResponse: number;
  readonly radiusJitter: number;
  readonly opaqueLinearize: number;
  readonly dabsPerPixel: number;
  /** Knife class: standing paint relief along the blade edges (opt-in). */
  readonly reliefBody?: boolean;
  /** Flat-nib geometry from `elliptical_dab_ratio` / `elliptical_dab_angle`. */
  readonly ellipticalRatio?: number;
  readonly ellipticalAngleDegrees?: number;
  /** Pressure response of `opaque`/`opaque_multiply`, normalised to 1 at pressure 0.5. */
  readonly flowPressureResponse?: readonly number[];
  /** Deterministic satellite droplets emitted per station for burst splatter presets. */
  readonly burstDroplets?: number;
}

/** Style-resident dynamics the stamp planner executes for a cc0 preset (absent = legacy path). */
export interface StudioCc0MypaintDabDynamicsStyle {
  readonly scatter: number;
  readonly scatterPressureResponse: number;
  readonly radiusJitter: number;
  readonly ellipticalRatio?: number;
  readonly ellipticalAngleDegrees?: number;
  readonly linearizedFlow: number | null;
  readonly linearizeDabsPerPixel: number | null;
  readonly reliefBody?: boolean;
  readonly flowPressureResponse?: readonly number[];
  readonly burstDroplets?: number;
}

// ---------------------------------------------------------------------------
// libmypaint dab-accumulation linearization (ISC reference, reimplemented)
// ---------------------------------------------------------------------------

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

/**
 * `dabs_per_pixel` estimate for the walker: raw density `2·(DPAR + DPBR)` floored at 1,
 * then interpreted smoothly through `1 + opaque_linearize·(dabs_per_pixel − 1)`.
 */
export function studioLibmypaintDabsPerPixel(
  dabsPerActualRadius: number,
  dabsPerBasicRadius: number,
  opaqueLinearize: number,
): number {
  const safeActual = Number.isFinite(dabsPerActualRadius) ? Math.max(0, dabsPerActualRadius) : 0;
  const safeBasic = Number.isFinite(dabsPerBasicRadius) ? Math.max(0, dabsPerBasicRadius) : 0;
  let dabsPerPixel = (safeActual + safeBasic) * 2;
  if (dabsPerPixel < 1) dabsPerPixel = 1;
  const linearize = clamp01(Number.isFinite(opaqueLinearize) ? opaqueLinearize : 0);
  return 1 + linearize * (dabsPerPixel - 1);
}

/**
 * libmypaint opacity linearization: `alpha_dab = 1 − (1 − opaque)^(1/dabs_per_pixel)`.
 */
export function studioLibmypaintLinearizedDabAlpha(
  opaque: number,
  dabsPerPixel: number,
): number {
  const target = clamp01(Number.isFinite(opaque) ? opaque : 0);
  if (!Number.isFinite(dabsPerPixel) || dabsPerPixel <= 1) return target;
  return 1 - Math.pow(1 - target, 1 / dabsPerPixel);
}

/** Resolve the style-resident dynamics for a cc0 tuning at the final (post-override) flow. */
export function resolveStudioCc0MypaintDabDynamicsStyle(
  tuning: StudioCc0MypaintStampTuning,
  resolvedFlow: number,
): StudioCc0MypaintDabDynamicsStyle {
  const linearizeDabsPerPixel = tuning.opaqueLinearize > 0
    ? 1 + clamp01(tuning.opaqueLinearize) * (Math.max(1, tuning.dabsPerPixel) - 1)
    : null;
  const linearizedFlow = linearizeDabsPerPixel === null
    ? null
    : studioLibmypaintLinearizedDabAlpha(resolvedFlow, linearizeDabsPerPixel);
  return Object.freeze({
    scatter: tuning.scatter,
    scatterPressureResponse: tuning.scatterPressureResponse,
    radiusJitter: tuning.radiusJitter,
    linearizedFlow,
    linearizeDabsPerPixel,
    ...(tuning.reliefBody === true ? { reliefBody: true } : {}),
    ...(tuning.ellipticalRatio && tuning.ellipticalRatio > 1
      ? {
          ellipticalRatio: tuning.ellipticalRatio,
          ellipticalAngleDegrees: tuning.ellipticalAngleDegrees ?? 0,
        }
      : {}),
    ...(tuning.flowPressureResponse
      ? { flowPressureResponse: tuning.flowPressureResponse }
      : {}),
    ...(tuning.burstDroplets && tuning.burstDroplets > 0
      ? { burstDroplets: tuning.burstDroplets }
      : {}),
  });
}

// ---------------------------------------------------------------------------
// Compact runtime lookup table (synced 1:1 with STUDIO_CC0_MYPAINT_PRESET_IMPORTS)
// ---------------------------------------------------------------------------

const DISCRETE_SPACING_RATIO = 1;

const LINEAR_FLOW_RESPONSE: readonly number[] = Object.freeze([
  0, 0.125, 0.25, 0.375, 0.5, 0.625, 0.75, 0.875, 1, 1.125, 1.25, 1.375, 1.5, 1.625, 1.75, 1.875, 2,
]);
const STEP_ON_FLOW_RESPONSE: readonly number[] = Object.freeze([
  0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1,
]);
const SLOW_INK_FLOW_RESPONSE: readonly number[] = Object.freeze([
  0, 0, 0, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1,
]);

interface StudioCc0MypaintRuntimeTuningEntry {
  readonly kind: StudioCc0MypaintStampKind;
  readonly discreteCarrier: boolean;
  readonly tuning: StudioCc0MypaintStampTuning;
}

function runtimeEntry(
  presetId: string,
  kind: StudioCc0MypaintStampKind,
  tuning: StudioCc0MypaintStampTuning,
): readonly [string, StudioCc0MypaintRuntimeTuningEntry] {
  const frozenTuning = Object.freeze(
    tuning.flowPressureResponse
      ? { ...tuning, flowPressureResponse: Object.freeze(tuning.flowPressureResponse) }
      : tuning,
  );
  return [
    `${STUDIO_CC0_MYPAINT_PRESET_BRUSH_ID_PREFIX}${presetId}`,
    Object.freeze({
      kind,
      discreteCarrier:
        frozenTuning.spacingRatio >= DISCRETE_SPACING_RATIO
        || (frozenTuning.burstDroplets ?? 0) > 0,
      tuning: frozenTuning,
    }),
  ];
}

const RUNTIME_TUNING_BY_BRUSH_ID: ReadonlyMap<string, StudioCc0MypaintRuntimeTuningEntry> = new Map([
  runtimeEntry("charcoal", "charcoal", {
    spacingRatio: 0.1, flow: 0.3, hardness: 0.2, minSizeRatio: 1, sizeScale: 1,
    scatter: 1.6, scatterPressureResponse: -1.4, radiusJitter: 0, opaqueLinearize: 0, dabsPerPixel: 10,
    flowPressureResponse: [0, 0.08854166666666666, 0.18749999999999997, 0.29687499999999994, 0.41666666666666663, 0.5468749999999999, 0.6875, 0.8385416666666666, 1, 1.1718749999999998, 1.3541666666666665, 1.546875, 1.7499999999999998, 1.9635416666666665, 2.1874999999999996, 2.4218749999999996, 2.6666666666666665],
  }),
  runtimeEntry("charcoal-tanda", "charcoal", {
    spacingRatio: 0.1, flow: 0.45, hardness: 0.9, minSizeRatio: 0.5488, sizeScale: 1,
    scatter: 1, scatterPressureResponse: 0, radiusJitter: 0, opaqueLinearize: 1, dabsPerPixel: 10,
    flowPressureResponse: [0, 0.3854182083395, 0.5833333333333334, 0.6527777777777778, 0.7222222222222222, 0.7916666666666666, 0.8611111111111112, 0.9305555555555556, 1, 1.0694444444444444, 1.1388888888888888, 1.2083333333333333, 1.2777777777777777, 1.347222222222222, 1.4166666666666665, 1.486111111111111, 1.5555555555555554],
  }),
  runtimeEntry("2b-pencil", "pencil", {
    spacingRatio: 0.125, flow: 0.075, hardness: 0.2, minSizeRatio: 0.3773, sizeScale: 1,
    scatter: 0.5, scatterPressureResponse: -0.3, radiusJitter: 0, opaqueLinearize: 0, dabsPerPixel: 8,
    flowPressureResponse: LINEAR_FLOW_RESPONSE,
  }),
  runtimeEntry("dry-brush", "charcoal", {
    spacingRatio: 0.0417, flow: 0.45, hardness: 0.2, minSizeRatio: 1, sizeScale: 1,
    scatter: 0, scatterPressureResponse: 1.4, radiusJitter: 0.1, opaqueLinearize: 0, dabsPerPixel: 24,
    flowPressureResponse: [0, 0.11284722222222222, 0.22916666666666669, 0.34895833333333337, 0.47222222222222227, 0.5989583333333334, 0.7291666666666666, 0.8628472222222222, 1, 1.140625, 1.284722222222222, 1.4322916666666667, 1.5833333333333333, 1.7378472222222223, 1.8958333333333335, 2.0572916666666665, 2.2222222222222223],
  }),
  runtimeEntry("splatter", "airbrush", {
    spacingRatio: 0.65, flow: 0.575, hardness: 0.88, minSizeRatio: 1, sizeScale: 1,
    scatter: 2, scatterPressureResponse: 0, radiusJitter: 1.5, opaqueLinearize: 0.9, dabsPerPixel: 1,
    burstDroplets: 5,
    flowPressureResponse: [0.3478260869565218, 0.4293478260869566, 0.5108695652173914, 0.5923913043478262, 0.673913043478261, 0.7554347826086957, 0.8369565217391305, 0.9184782608695652, 1, 1.0815217391304348, 1.1630434782608696, 1.2445652173913044, 1.3260869565217392, 1.4076086956521738, 1.4891304347826086, 1.5706521739130435, 1.6521739130434783],
  }),
  runtimeEntry("ink-blot", "mypaint", {
    spacingRatio: 0.1506, flow: 0.5, hardness: 0.28, minSizeRatio: 1, sizeScale: 1,
    scatter: 0.17, scatterPressureResponse: 0, radiusJitter: 0.63, opaqueLinearize: 0.9, dabsPerPixel: 6.64,
    flowPressureResponse: LINEAR_FLOW_RESPONSE,
  }),
  runtimeEntry("kabura", "ink", {
    spacingRatio: 0.0954, flow: 0.9686, hardness: 0.43, minSizeRatio: 0.185, sizeScale: 1,
    scatter: 0, scatterPressureResponse: 0, radiusJitter: 0, opaqueLinearize: 0.29, dabsPerPixel: 10.48,
    flowPressureResponse: [0, 0.30925593299876925, 0.4245281061624326, 0.4994475277876124, 0.577253449323601, 0.6440255355163864, 0.7107976217091717, 0.850409850735123, 1, 1.032448578317671, 1.032448578317671, 1.032448578317671, 1.032448578317671, 1.032448578317671, 1.032448578317671, 1.032448578317671, 1.032448578317671],
  }),
  runtimeEntry("watercolor-fringe", "watercolor", {
    spacingRatio: 0.0481, flow: 0.7752, hardness: 0.9, minSizeRatio: 1, sizeScale: 1,
    scatter: 0.35, scatterPressureResponse: 0, radiusJitter: 0.5, opaqueLinearize: 0.9, dabsPerPixel: 20.78,
    flowPressureResponse: [0, 0.7670604378421167, 0.8003375181503858, 0.8336145984586547, 0.866891678766924, 0.900168759075193, 0.9334458393834619, 0.9667229196917311, 1, 1.0332770803082691, 1.0665541606165383, 1.0998312409248072, 1.1331083212330764, 1.1663854015413453, 1.1996624818496142, 1.2329395621578836, 1.2662166424661525],
  }),
  runtimeEntry("watercolor-expressive", "watercolor", {
    spacingRatio: 0.0625, flow: 1, hardness: 0.23, minSizeRatio: 0.0236, sizeScale: 1,
    scatter: 0, scatterPressureResponse: 0.8, radiusJitter: 0, opaqueLinearize: 0.9, dabsPerPixel: 16,
    flowPressureResponse: [0, 0.9113775916104733, 0.9838867293704311, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1],
  }),
  runtimeEntry("oil-paint", "mypaint", {
    spacingRatio: 0.0417, flow: 1, hardness: 0.8, minSizeRatio: 0.1003, sizeScale: 1,
    scatter: 0.6, scatterPressureResponse: 0, radiusJitter: 0, opaqueLinearize: 0.9, dabsPerPixel: 24,
    flowPressureResponse: [0, 0.719107597826247, 0.8877471031854303, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1],
  }),
  runtimeEntry("pastel", "pastel", {
    spacingRatio: 0.0703, flow: 0.887, hardness: 0.8, minSizeRatio: 1, sizeScale: 1,
    scatter: 0.35, scatterPressureResponse: 0, radiusJitter: 1.08, opaqueLinearize: 0.45, dabsPerPixel: 14.22,
    flowPressureResponse: [0.18899130649238546, 0.39850470596750454, 0.49757999876687825, 0.5813166656390653, 0.6650533325112523, 0.748789999383439, 0.8325266662556261, 0.916263333127813, 1, 1.0837366668721868, 1.1283063074172268, 1.1283063074172268, 1.1283063074172268, 1.1283063074172268, 1.1283063074172268, 1.1283063074172268, 1.1283063074172268],
  }),
  runtimeEntry("calligraphy", "ink", {
    spacingRatio: 0.2273, flow: 1, hardness: 0.74, minSizeRatio: 0.6065, sizeScale: 1,
    scatter: 0, scatterPressureResponse: 0, radiusJitter: 0, opaqueLinearize: 0, dabsPerPixel: 4.4,
    ellipticalRatio: 5.46, ellipticalAngleDegrees: 45.92,
    flowPressureResponse: STEP_ON_FLOW_RESPONSE,
  }),
  runtimeEntry("marker-fat", "ink", {
    spacingRatio: 0.1429, flow: 1, hardness: 1, minSizeRatio: 1, sizeScale: 1,
    scatter: 0, scatterPressureResponse: 0, radiusJitter: 0, opaqueLinearize: 0.9, dabsPerPixel: 7,
    ellipticalRatio: 10, ellipticalAngleDegrees: 113.08,
    flowPressureResponse: STEP_ON_FLOW_RESPONSE,
  }),
  runtimeEntry("marker-small", "ink", {
    spacingRatio: 0.25, flow: 1, hardness: 0.8, minSizeRatio: 1, sizeScale: 1,
    scatter: 0, scatterPressureResponse: 0, radiusJitter: 0, opaqueLinearize: 0.9, dabsPerPixel: 4,
    ellipticalRatio: 8, ellipticalAngleDegrees: 113.08,
    flowPressureResponse: STEP_ON_FLOW_RESPONSE,
  }),
  runtimeEntry("slow-ink", "ink", {
    spacingRatio: 0.25, flow: 1, hardness: 0.8, minSizeRatio: 0.6065, sizeScale: 1,
    scatter: 0, scatterPressureResponse: 0, radiusJitter: 0, opaqueLinearize: 0.9, dabsPerPixel: 4,
    flowPressureResponse: SLOW_INK_FLOW_RESPONSE,
  }),
  runtimeEntry("knife", "ink", {
    spacingRatio: 0.087, flow: 0.5, hardness: 0.8, minSizeRatio: 1, sizeScale: 1,
    scatter: 0, scatterPressureResponse: 0, radiusJitter: 0, opaqueLinearize: 0.9, dabsPerPixel: 11.5,
    ellipticalRatio: 6.52, ellipticalAngleDegrees: 90, reliefBody: true,
    flowPressureResponse: LINEAR_FLOW_RESPONSE,
  }),
  runtimeEntry("spray", "airbrush", {
    spacingRatio: 0.1027, flow: 0.5, hardness: 0.43, minSizeRatio: 1, sizeScale: 1,
    scatter: 2, scatterPressureResponse: 0, radiusJitter: 0.28, opaqueLinearize: 0, dabsPerPixel: 9.74,
    flowPressureResponse: LINEAR_FLOW_RESPONSE,
  }),
]);

/**
 * True only for brush ids of REGISTERED cc0 presets. An unknown `mypaint-cc0--*` suffix returns
 * false, so the stamp engine refuses the lane instead of guessing a renderer (fail-closed).
 */
export function isStudioCc0MypaintPresetBrushId(brushId: string | null | undefined): boolean {
  return typeof brushId === "string" && RUNTIME_TUNING_BY_BRUSH_ID.has(brushId);
}

/**
 * True when an imported preset deposits intentionally separated marks rather than a continuous
 * carrier (`spacingRatio >= 1`).
 */
export function studioCc0MypaintPresetUsesIntentionalDiscreteCarrier(
  brushId: string | null | undefined,
): boolean {
  if (!brushId) return false;
  return RUNTIME_TUNING_BY_BRUSH_ID.get(brushId)?.discreteCarrier ?? false;
}

/** Stamp kind for a registered cc0 preset id; null for everything else (incl. unknown suffixes). */
export function resolveStudioCc0MypaintStampBrushKind(
  brushId: string | null | undefined,
): StudioCc0MypaintStampKind | null {
  if (!brushId) return null;
  return RUNTIME_TUNING_BY_BRUSH_ID.get(brushId)?.kind ?? null;
}

export function resolveStudioCc0MypaintStampTuning(
  brushId: string | null | undefined,
): StudioCc0MypaintStampTuning | null {
  if (!brushId) return null;
  return RUNTIME_TUNING_BY_BRUSH_ID.get(brushId)?.tuning ?? null;
}
