/**
 * 3D 배경 ↔ 2D 캐릭터 조명·그림자·선 굵기 심리스 조화기(Harmonizer).
 *
 * - 2D 캐릭터의 주광 방위각·고도각, OKLCH 그림자 톤, 평균 손그림 펜선 두께, 필압 흔들림(jitter),
 *   셀 음영 단수(2 | 3)를 해석해 3D 배경 셰이더 유니폼을 물리적으로 자연스럽게 합성한다.
 * - 원형 방위각 최단 거리(`355° ↔ 4° = 9°`)와 OKLab ΔE 그림자 색차, 대칭 선굵기 비율 오차로
 *   조화 전/후 이질감 점수(0..100) 및 부호 있는 변화량(`mismatchDeltaPoints`)을 정직하게 계산한다.
 * - 이미 일치한 배경은 불필요하게 악화시키지 않고 보존하며, `NaN`/`Infinity` 입력은 fail-closed로 처리한다.
 */

export type CelBandCount = 2 | 3;

export interface OklchTriplet {
  readonly l: number;
  readonly c: number;
  readonly h: number;
}

export interface OklabTriplet {
  readonly l: number;
  readonly a: number;
  readonly b: number;
}

export interface Character2DLayerDescriptor {
  readonly keyLightAzimuthDeg: number;
  readonly keyLightElevationDeg: number;
  readonly shadowColorOklch: OklchTriplet;
  readonly avgInkLineWidthPx: number;
  readonly strokeJitterAmplitudePx: number;
  readonly celBandCount: CelBandCount;
  readonly rimLightPreference?: number;
}

export interface Background3DShaderState {
  readonly keyLightAzimuthDeg: number;
  readonly keyLightElevationDeg: number;
  readonly ambientShadowTintOklch: OklchTriplet;
  readonly outlineWidthNearPx: number;
  readonly outlineWidthFarPx: number;
  readonly handJitterAmplitudePx: number;
  readonly celBandCount: CelBandCount;
  readonly rimLightStrength?: number;
}

export interface ToonRampStop {
  readonly threshold: number;
  readonly luminance: number;
}

export interface SynthesizedBg3DShaderUniforms {
  readonly outlineWidthNearPx: number;
  readonly outlineWidthFarPx: number;
  readonly handJitterAmplitudePx: number;
  readonly ambientShadowTintOklch: OklchTriplet;
  readonly ambientShadowTintCss: string;
  readonly keyLightAzimuthDeg: number;
  readonly keyLightElevationDeg: number;
  readonly keyLightDirNormalized: readonly [number, number, number];
  readonly rimLightStrength: number;
  readonly celBandCount: CelBandCount;
  readonly toonRampStops: readonly ToonRampStop[];
}

export interface HarmonizationMismatchBreakdown {
  readonly score: number;
  readonly azimuthDeltaDeg: number;
  readonly elevationDeltaDeg: number;
  readonly shadowDeltaEOk: number;
  readonly lineWeightRatio: number;
  readonly celBandMismatch: boolean;
}

export interface Harmonize3DTo2DInput {
  readonly character2d: Character2DLayerDescriptor;
  readonly currentBg3d?: Background3DShaderState;
}

export interface Harmonize3DTo2DResult {
  readonly ok: boolean;
  readonly status: "harmonized" | "clamped-fallback";
  readonly sanitizedFields: readonly string[];
  readonly preservedExistingAlignment: boolean;
  readonly uniforms: SynthesizedBg3DShaderUniforms;
  readonly mismatchBefore: HarmonizationMismatchBreakdown;
  readonly mismatchAfter: HarmonizationMismatchBreakdown;
  readonly harmonizationMismatchScoreBefore: number;
  readonly harmonizationMismatchScoreAfter: number;
  /** 부호 있는 이질감 변화량(양수 = 개선, 0 = 동일, 음수 = 회귀). */
  readonly mismatchDeltaPoints: number;
  /** 하위 호환 별칭(부호 유지, 회귀를 0으로 숨기지 않음). */
  readonly mismatchReductionPoints: number;
  readonly summaryKo: string;
}

export const HARMONIZER_SAFE_BOUNDS = Object.freeze({
  minElevationDeg: -15,
  maxElevationDeg: 89,
  minOutlinePx: 0.35,
  maxOutlinePx: 8.0,
  minJitterPx: 0,
  maxJitterPx: 3.0,
  minShadowL: 0.08,
  maxShadowL: 0.92,
  minShadowC: 0,
  maxShadowC: 0.32,
  minRimStrength: 0.05,
  maxRimStrength: 0.85,
});

export const HARMONIZER_DEFAULTS = Object.freeze({
  characterAzimuthDeg: 35,
  characterElevationDeg: 42,
  bgAzimuthDeg: 148,
  bgElevationDeg: 74,
  inkWidthPx: 2.0,
  bgOutlineNearPx: 0.55,
  bgOutlineFarPx: 0.3,
  jitterPx: 0.45,
  rimLightStrength: 0.08,
  shadowOklch: Object.freeze<OklchTriplet>({ l: 0.42, c: 0.055, h: 248 }),
  bgShadowOklch: Object.freeze<OklchTriplet>({ l: 0.31, c: 0.012, h: 120 }),
});

export const MAX_OKLAB_DELTA_E_PENALTY = 1;

export function isFiniteOklchTriplet(color: OklchTriplet | null | undefined): color is OklchTriplet {
  return Boolean(
    color &&
      Number.isFinite(color.l) &&
      Number.isFinite(color.c) &&
      Number.isFinite(color.h),
  );
}

/**
 * 방위각을 소수 넷째 자리에서 먼저 반올림한 뒤 `[0, 360)` 구간으로 정규화한다.
 * 예: `359.99996` / `-1e-6` → `0` (`360` 반환 방지).
 */
export function normalizeAzimuthDeg(deg: number): number {
  if (!Number.isFinite(deg)) return 0;
  const wrapped = ((deg % 360) + 360) % 360;
  const rounded = Math.round(wrapped * 10_000) / 10_000;
  const normalized = rounded % 360;
  return normalized === 0 ? 0 : normalized;
}

/**
 * 원형 방위각의 최단 각도 차이를 `[0, 180]` 범위로 계산한다.
 * 예: `355° ↔ 4° = 9°` (`351°`가 아님).
 */
export function computeCircularAzimuthDeltaDeg(azimuthA: number, azimuthB: number): number {
  if (!Number.isFinite(azimuthA) || !Number.isFinite(azimuthB)) return 180;
  const normA = normalizeAzimuthDeg(azimuthA);
  const normB = normalizeAzimuthDeg(azimuthB);
  const direct = Math.abs(normA - normB);
  const shortest = direct > 180 ? 360 - direct : direct;
  return Number(shortest.toFixed(4));
}

/**
 * OKLCH 색상을 직교 OKLab 좌표로 변환한다. 비유한 입력은 fail-closed로 `NaN` 좌표를 반환한다.
 */
export function oklchToOklab(color: OklchTriplet): OklabTriplet {
  if (!isFiniteOklchTriplet(color)) {
    return { l: Number.NaN, a: Number.NaN, b: Number.NaN };
  }
  const l = Math.min(1, Math.max(0, color.l));
  const c = Math.min(0.4, Math.max(0, color.c));
  const hRad = (normalizeAzimuthDeg(color.h) * Math.PI) / 180;
  return {
    l,
    a: c * Math.cos(hRad),
    b: c * Math.sin(hRad),
  };
}

/**
 * 두 OKLCH 색상 간의 OKLab 유클리드 색차(ΔE_OK)를 계산한다.
 * 비유한 색상 입력 시 일치(0)로 오판하지 않고 최대 페널티(`1.0`)를 반환한다.
 */
export function computeOklabDeltaE(colorA: OklchTriplet, colorB: OklchTriplet): number {
  if (!isFiniteOklchTriplet(colorA) || !isFiniteOklchTriplet(colorB)) {
    return MAX_OKLAB_DELTA_E_PENALTY;
  }
  const labA = oklchToOklab(colorA);
  const labB = oklchToOklab(colorB);
  const dl = labA.l - labB.l;
  const da = labA.a - labB.a;
  const db = labA.b - labB.b;
  return Number(Math.sqrt(dl * dl + da * da + db * db).toFixed(5));
}

export function formatOklchTripletCss(color: OklchTriplet): string {
  const l = Math.min(
    1,
    Math.max(0, Number.isFinite(color.l) ? color.l : HARMONIZER_DEFAULTS.shadowOklch.l),
  );
  const c = Math.min(
    0.4,
    Math.max(0, Number.isFinite(color.c) ? color.c : HARMONIZER_DEFAULTS.shadowOklch.c),
  );
  const h = normalizeAzimuthDeg(
    Number.isFinite(color.h) ? color.h : HARMONIZER_DEFAULTS.shadowOklch.h,
  );
  return `oklch(${l.toFixed(3)} ${c.toFixed(3)} ${h.toFixed(1)})`;
}

/**
 * 방위각·고도각(도)을 단위 길이 3차원 광원 방향 벡터 `[x, y, z]`로 변환한다.
 *
 * 좌표 규약(오른손 좌표계, Y-up, 표면→광원 `to-light` 방향):
 * - `azimuth = 0°, elevation = 0°` → `[0, 0, 1]` (`+Z`)
 * - `azimuth = 90°, elevation = 0°` → `[1, 0, 0]` (`+X`)
 * - `elevation = 90°` (천정) → `[0, 1, 0]` (`+Y`, 89°로 몰래 깎지 않음)
 * - `elevation = -90°` (천저) → `[0, -1, 0]` (`-Y`)
 */
export function sphericalAnglesToUnitDir(
  azimuthDeg: number,
  elevationDeg: number,
): readonly [number, number, number] {
  const safeAz = Number.isFinite(azimuthDeg)
    ? normalizeAzimuthDeg(azimuthDeg)
    : HARMONIZER_DEFAULTS.characterAzimuthDeg;
  const safeEl = Number.isFinite(elevationDeg)
    ? Math.min(90, Math.max(-90, elevationDeg))
    : HARMONIZER_DEFAULTS.characterElevationDeg;

  const azRad = (safeAz * Math.PI) / 180;
  const elRad = (safeEl * Math.PI) / 180;
  const cosEl = Math.cos(elRad);
  const rawX = cosEl * Math.sin(azRad);
  const rawY = Math.sin(elRad);
  const rawZ = cosEl * Math.cos(azRad);
  const len = Math.hypot(rawX, rawY, rawZ) || 1;

  const clean = (v: number): number => {
    const rounded = Number((v / len).toFixed(5));
    return Math.abs(rounded) < 1e-12 ? 0 : rounded;
  };
  return [clean(rawX), clean(rawY), clean(rawZ)] as const;
}

function sanitizeFiniteNumber(
  value: number,
  min: number,
  max: number,
  fallback: number,
  fieldName: string,
  sanitizedFields: string[],
): number {
  if (!Number.isFinite(value)) {
    sanitizedFields.push(fieldName);
    return fallback;
  }
  const clamped = Math.min(max, Math.max(min, value));
  if (clamped !== value) {
    sanitizedFields.push(fieldName);
  }
  return clamped;
}

function sanitizeOklchTriplet(
  value: OklchTriplet | null | undefined,
  prefix: string,
  fallback: OklchTriplet,
  sanitizedFields: string[],
): OklchTriplet {
  if (!value) {
    sanitizedFields.push(prefix);
    return fallback;
  }
  const l = sanitizeFiniteNumber(
    value.l,
    HARMONIZER_SAFE_BOUNDS.minShadowL,
    HARMONIZER_SAFE_BOUNDS.maxShadowL,
    fallback.l,
    `${prefix}.l`,
    sanitizedFields,
  );
  const c = sanitizeFiniteNumber(
    value.c,
    HARMONIZER_SAFE_BOUNDS.minShadowC,
    HARMONIZER_SAFE_BOUNDS.maxShadowC,
    fallback.c,
    `${prefix}.c`,
    sanitizedFields,
  );
  let h = fallback.h;
  if (!Number.isFinite(value.h)) {
    sanitizedFields.push(`${prefix}.h`);
  } else {
    h = normalizeAzimuthDeg(value.h);
  }
  return {
    l: Number(l.toFixed(4)),
    c: Number(c.toFixed(4)),
    h: Number(h.toFixed(2)),
  };
}

function sanitizeCelBandCount(
  value: unknown,
  fieldName: string,
  sanitizedFields: string[],
): CelBandCount {
  if (value === 2 || value === 3) return value;
  sanitizedFields.push(fieldName);
  return 2;
}

function buildToonRampStops(celBandCount: CelBandCount, shadowL: number): readonly ToonRampStop[] {
  const lowLum = Number(Math.min(0.62, Math.max(0.18, shadowL * 0.9)).toFixed(3));
  if (celBandCount === 2) {
    return Object.freeze([
      Object.freeze({ threshold: 0.48, luminance: lowLum }),
      Object.freeze({ threshold: 0.52, luminance: 0.96 }),
    ]);
  }
  const midLum = Number(((lowLum + 0.96) * 0.54).toFixed(3));
  return Object.freeze([
    Object.freeze({ threshold: 0.34, luminance: lowLum }),
    Object.freeze({ threshold: 0.66, luminance: midLum }),
    Object.freeze({ threshold: 0.72, luminance: 0.97 }),
  ]);
}

/**
 * 2D 캐릭터 기준과 3D 배경 상태 사이의 이질감 점수(0..100)를 계산한다.
 * 비유한 입력이 하나라도 포함되면 fail-closed 최대 이질감(100)을 반환한다.
 */
export function computeHarmonizationMismatch(
  character2d: Character2DLayerDescriptor,
  bg3d: Background3DShaderState,
): HarmonizationMismatchBreakdown {
  const inputsValid =
    Number.isFinite(character2d.keyLightAzimuthDeg) &&
    Number.isFinite(bg3d.keyLightAzimuthDeg) &&
    Number.isFinite(character2d.keyLightElevationDeg) &&
    Number.isFinite(bg3d.keyLightElevationDeg) &&
    isFiniteOklchTriplet(character2d.shadowColorOklch) &&
    isFiniteOklchTriplet(bg3d.ambientShadowTintOklch) &&
    Number.isFinite(character2d.avgInkLineWidthPx) &&
    character2d.avgInkLineWidthPx > 0 &&
    Number.isFinite(bg3d.outlineWidthNearPx) &&
    bg3d.outlineWidthNearPx > 0 &&
    (character2d.celBandCount === 2 || character2d.celBandCount === 3) &&
    (bg3d.celBandCount === 2 || bg3d.celBandCount === 3);

  if (!inputsValid) {
    return {
      score: 100,
      azimuthDeltaDeg: 180,
      elevationDeltaDeg: 180,
      shadowDeltaEOk: MAX_OKLAB_DELTA_E_PENALTY,
      lineWeightRatio: 0,
      celBandMismatch: true,
    };
  }

  const azimuthDeltaDeg = computeCircularAzimuthDeltaDeg(
    character2d.keyLightAzimuthDeg,
    bg3d.keyLightAzimuthDeg,
  );
  const elevationDeltaDeg = Number(
    Math.abs(character2d.keyLightElevationDeg - bg3d.keyLightElevationDeg).toFixed(3),
  );
  const shadowDeltaEOk = computeOklabDeltaE(character2d.shadowColorOklch, bg3d.ambientShadowTintOklch);

  const lineWeightRatio = Number(
    (bg3d.outlineWidthNearPx / character2d.avgInkLineWidthPx).toFixed(4),
  );
  const lineWeightLogError = Math.abs(Math.log2(lineWeightRatio));
  const celBandMismatch = character2d.celBandCount !== bg3d.celBandCount;

  const azPenalty = Math.min(1, azimuthDeltaDeg / 90);
  const elPenalty = Math.min(1, elevationDeltaDeg / 60);
  const colorPenalty = Math.min(1, shadowDeltaEOk / 0.35);
  const linePenalty = Math.min(1, lineWeightLogError / 1.5);
  const celPenalty = celBandMismatch ? 1 : 0;

  const weighted =
    azPenalty * 0.38 +
    elPenalty * 0.12 +
    colorPenalty * 0.28 +
    linePenalty * 0.16 +
    celPenalty * 0.06;
  const score = Math.round(Math.min(100, Math.max(0, weighted * 100)));

  return {
    score,
    azimuthDeltaDeg,
    elevationDeltaDeg,
    shadowDeltaEOk,
    lineWeightRatio,
    celBandMismatch,
  };
}

export function createDefaultUnharmonizedBg3D(): Background3DShaderState {
  return {
    keyLightAzimuthDeg: HARMONIZER_DEFAULTS.bgAzimuthDeg,
    keyLightElevationDeg: HARMONIZER_DEFAULTS.bgElevationDeg,
    ambientShadowTintOklch: HARMONIZER_DEFAULTS.bgShadowOklch,
    outlineWidthNearPx: HARMONIZER_DEFAULTS.bgOutlineNearPx,
    outlineWidthFarPx: HARMONIZER_DEFAULTS.bgOutlineFarPx,
    handJitterAmplitudePx: 0,
    celBandCount: 3,
    rimLightStrength: HARMONIZER_DEFAULTS.rimLightStrength,
  };
}

export function createDemoCharacter2DDescriptor(): Character2DLayerDescriptor {
  return {
    keyLightAzimuthDeg: 355,
    keyLightElevationDeg: 34,
    shadowColorOklch: { l: 0.44, c: 0.075, h: 245 },
    avgInkLineWidthPx: 2.2,
    strokeJitterAmplitudePx: 0.65,
    celBandCount: 2,
    rimLightPreference: 0.36,
  };
}

/**
 * 2D 캐릭터 레이어 서술자에서 3D 배경 셰이더 유니폼을 합성하고 조화 전·후 점수를 반환한다.
 */
export function harmonize3dBackgroundTo2dCharacter(
  input: Harmonize3DTo2DInput,
): Harmonize3DTo2DResult {
  const sanitizedFields: string[] = [];
  const rawChar = input.character2d;

  let keyLightAzimuthDeg: number = HARMONIZER_DEFAULTS.characterAzimuthDeg;
  if (!Number.isFinite(rawChar.keyLightAzimuthDeg)) {
    sanitizedFields.push("character2d.keyLightAzimuthDeg");
  } else {
    keyLightAzimuthDeg = normalizeAzimuthDeg(rawChar.keyLightAzimuthDeg);
  }

  const keyLightElevationDeg = Number(
    sanitizeFiniteNumber(
      rawChar.keyLightElevationDeg,
      HARMONIZER_SAFE_BOUNDS.minElevationDeg,
      HARMONIZER_SAFE_BOUNDS.maxElevationDeg,
      HARMONIZER_DEFAULTS.characterElevationDeg,
      "character2d.keyLightElevationDeg",
      sanitizedFields,
    ).toFixed(2),
  );

  const shadowColorOklch = sanitizeOklchTriplet(
    rawChar.shadowColorOklch,
    "character2d.shadowColorOklch",
    HARMONIZER_DEFAULTS.shadowOklch,
    sanitizedFields,
  );

  const avgInkLineWidthPx = Number(
    sanitizeFiniteNumber(
      rawChar.avgInkLineWidthPx,
      HARMONIZER_SAFE_BOUNDS.minOutlinePx,
      HARMONIZER_SAFE_BOUNDS.maxOutlinePx,
      HARMONIZER_DEFAULTS.inkWidthPx,
      "character2d.avgInkLineWidthPx",
      sanitizedFields,
    ).toFixed(3),
  );

  const strokeJitterAmplitudePx = Number(
    sanitizeFiniteNumber(
      rawChar.strokeJitterAmplitudePx,
      HARMONIZER_SAFE_BOUNDS.minJitterPx,
      HARMONIZER_SAFE_BOUNDS.maxJitterPx,
      HARMONIZER_DEFAULTS.jitterPx,
      "character2d.strokeJitterAmplitudePx",
      sanitizedFields,
    ).toFixed(3),
  );

  const celBandCount = sanitizeCelBandCount(
    rawChar.celBandCount,
    "character2d.celBandCount",
    sanitizedFields,
  );

  const defaultRim = Math.min(
    HARMONIZER_SAFE_BOUNDS.maxRimStrength,
    Math.max(
      HARMONIZER_SAFE_BOUNDS.minRimStrength,
      0.52 - keyLightElevationDeg / 180 + (celBandCount === 2 ? 0.08 : 0.02),
    ),
  );
  const rimLightStrength = Number(
    (rawChar.rimLightPreference !== undefined
      ? sanitizeFiniteNumber(
          rawChar.rimLightPreference,
          HARMONIZER_SAFE_BOUNDS.minRimStrength,
          HARMONIZER_SAFE_BOUNDS.maxRimStrength,
          defaultRim,
          "character2d.rimLightPreference",
          sanitizedFields,
        )
      : defaultRim
    ).toFixed(3),
  );

  const cleanChar: Character2DLayerDescriptor = {
    keyLightAzimuthDeg,
    keyLightElevationDeg,
    shadowColorOklch,
    avgInkLineWidthPx,
    strokeJitterAmplitudePx,
    celBandCount,
    rimLightPreference: rimLightStrength,
  };

  const rawBg = input.currentBg3d ?? createDefaultUnharmonizedBg3D();
  const bgAz = Number.isFinite(rawBg.keyLightAzimuthDeg)
    ? normalizeAzimuthDeg(rawBg.keyLightAzimuthDeg)
    : (sanitizedFields.push("currentBg3d.keyLightAzimuthDeg"), HARMONIZER_DEFAULTS.bgAzimuthDeg);
  const bgEl = sanitizeFiniteNumber(
    rawBg.keyLightElevationDeg,
    HARMONIZER_SAFE_BOUNDS.minElevationDeg,
    HARMONIZER_SAFE_BOUNDS.maxElevationDeg,
    HARMONIZER_DEFAULTS.bgElevationDeg,
    "currentBg3d.keyLightElevationDeg",
    sanitizedFields,
  );
  const bgShadow = sanitizeOklchTriplet(
    rawBg.ambientShadowTintOklch,
    "currentBg3d.ambientShadowTintOklch",
    HARMONIZER_DEFAULTS.bgShadowOklch,
    sanitizedFields,
  );
  const bgOutlineNear = sanitizeFiniteNumber(
    rawBg.outlineWidthNearPx,
    HARMONIZER_SAFE_BOUNDS.minOutlinePx,
    HARMONIZER_SAFE_BOUNDS.maxOutlinePx,
    HARMONIZER_DEFAULTS.bgOutlineNearPx,
    "currentBg3d.outlineWidthNearPx",
    sanitizedFields,
  );
  const bgOutlineFar = sanitizeFiniteNumber(
    rawBg.outlineWidthFarPx,
    0.2,
    bgOutlineNear,
    Math.min(HARMONIZER_DEFAULTS.bgOutlineFarPx, bgOutlineNear),
    "currentBg3d.outlineWidthFarPx",
    sanitizedFields,
  );
  const bgJitter = sanitizeFiniteNumber(
    rawBg.handJitterAmplitudePx,
    HARMONIZER_SAFE_BOUNDS.minJitterPx,
    HARMONIZER_SAFE_BOUNDS.maxJitterPx,
    0,
    "currentBg3d.handJitterAmplitudePx",
    sanitizedFields,
  );
  const bgCelBand = sanitizeCelBandCount(
    rawBg.celBandCount,
    "currentBg3d.celBandCount",
    sanitizedFields,
  );

  const cleanBeforeBg: Background3DShaderState = {
    keyLightAzimuthDeg: bgAz,
    keyLightElevationDeg: bgEl,
    ambientShadowTintOklch: bgShadow,
    outlineWidthNearPx: bgOutlineNear,
    outlineWidthFarPx: bgOutlineFar,
    handJitterAmplitudePx: bgJitter,
    celBandCount: bgCelBand,
  };

  const outlineWidthNearPx = Number(
    Math.min(
      HARMONIZER_SAFE_BOUNDS.maxOutlinePx,
      Math.max(HARMONIZER_SAFE_BOUNDS.minOutlinePx, avgInkLineWidthPx * 0.92),
    ).toFixed(3),
  );
  const outlineWidthFarPx = Number(
    Math.min(outlineWidthNearPx, Math.max(0.2, outlineWidthNearPx * 0.45)).toFixed(3),
  );
  const handJitterAmplitudePx = Number(
    Math.min(
      HARMONIZER_SAFE_BOUNDS.maxJitterPx,
      Math.max(HARMONIZER_SAFE_BOUNDS.minJitterPx, strokeJitterAmplitudePx * 0.85),
    ).toFixed(3),
  );
  const ambientShadowTintOklch: OklchTriplet = {
    l: Number(Math.min(HARMONIZER_SAFE_BOUNDS.maxShadowL, shadowColorOklch.l + 0.025).toFixed(4)),
    c: Number(Math.max(0, shadowColorOklch.c * 0.92).toFixed(4)),
    h: shadowColorOklch.h,
  };

  let uniforms: SynthesizedBg3DShaderUniforms = {
    outlineWidthNearPx,
    outlineWidthFarPx,
    handJitterAmplitudePx,
    ambientShadowTintOklch,
    ambientShadowTintCss: formatOklchTripletCss(ambientShadowTintOklch),
    keyLightAzimuthDeg,
    keyLightElevationDeg,
    keyLightDirNormalized: sphericalAnglesToUnitDir(keyLightAzimuthDeg, keyLightElevationDeg),
    rimLightStrength,
    celBandCount,
    toonRampStops: buildToonRampStops(celBandCount, ambientShadowTintOklch.l),
  };

  const mismatchBefore = computeHarmonizationMismatch(cleanChar, cleanBeforeBg);
  let mismatchAfter = computeHarmonizationMismatch(cleanChar, {
    keyLightAzimuthDeg: uniforms.keyLightAzimuthDeg,
    keyLightElevationDeg: uniforms.keyLightElevationDeg,
    ambientShadowTintOklch: uniforms.ambientShadowTintOklch,
    outlineWidthNearPx: uniforms.outlineWidthNearPx,
    outlineWidthFarPx: uniforms.outlineWidthFarPx,
    handJitterAmplitudePx: uniforms.handJitterAmplitudePx,
    celBandCount: uniforms.celBandCount,
    rimLightStrength: uniforms.rimLightStrength,
  });

  const ok = sanitizedFields.length === 0;
  let preservedExistingAlignment = false;

  // 이미 더 잘 정렬된 배경은 스타일 오프셋으로 악화시키지 않고 기존 일치 값을 유지한다.
  if (ok && mismatchAfter.score >= mismatchBefore.score) {
    preservedExistingAlignment = true;
    uniforms = {
      outlineWidthNearPx: cleanBeforeBg.outlineWidthNearPx,
      outlineWidthFarPx: cleanBeforeBg.outlineWidthFarPx,
      handJitterAmplitudePx: cleanBeforeBg.handJitterAmplitudePx,
      ambientShadowTintOklch: cleanBeforeBg.ambientShadowTintOklch,
      ambientShadowTintCss: formatOklchTripletCss(cleanBeforeBg.ambientShadowTintOklch),
      keyLightAzimuthDeg: cleanBeforeBg.keyLightAzimuthDeg,
      keyLightElevationDeg: cleanBeforeBg.keyLightElevationDeg,
      keyLightDirNormalized: sphericalAnglesToUnitDir(
        cleanBeforeBg.keyLightAzimuthDeg,
        cleanBeforeBg.keyLightElevationDeg,
      ),
      rimLightStrength,
      celBandCount: cleanBeforeBg.celBandCount,
      toonRampStops: buildToonRampStops(cleanBeforeBg.celBandCount, cleanBeforeBg.ambientShadowTintOklch.l),
    };
    mismatchAfter = mismatchBefore;
  }

  const mismatchDeltaPoints = mismatchBefore.score - mismatchAfter.score;

  return {
    ok,
    status: ok ? "harmonized" : "clamped-fallback",
    sanitizedFields,
    preservedExistingAlignment,
    uniforms,
    mismatchBefore,
    mismatchAfter,
    harmonizationMismatchScoreBefore: mismatchBefore.score,
    harmonizationMismatchScoreAfter: mismatchAfter.score,
    mismatchDeltaPoints,
    mismatchReductionPoints: mismatchDeltaPoints,
    summaryKo: !ok
      ? `비유한·범위초과 입력 ${sanitizedFields.length}건을 안전 경계로 보정했습니다 (이질감 ${mismatchBefore.score} → ${mismatchAfter.score})`
      : preservedExistingAlignment
        ? `기존 3D 배경 정렬이 이미 최적 상태라 값을 유지했습니다 (이질감 ${mismatchAfter.score})`
        : `3D 배경 조명·그림자·선굵기 동기화 완료 (이질감 ${mismatchBefore.score} → ${mismatchAfter.score})`,
  };
}
