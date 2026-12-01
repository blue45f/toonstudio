/**
 * 3D 배경 ↔ 2D 캐릭터 조명·그림자·선 굵기 심리스 조화기(Harmonizer).
 *
 * - 2D 캐릭터의 주광 방위각·고도각, OKLCH 그림자 톤, 평균 손그림 펜선 두께, 필압 흔들림(jitter),
 *   셀 음영 단수(2 | 3)를 해석해 3D 배경 셰이더 유니폼을 물리적으로 자연스럽게 합성한다.
 * - 원형 방위각 최단 거리(`355° ↔ 4° = 9°`)와 OKLab ΔE 그림자 색차, 대칭 선굵기 비율 오차로
 *   조화 전/후 이질감 점수(0..100)를 정직하게 계산한다.
 * - `NaN`/`Infinity` 등 비유한 입력은 모두 fail-closed로 감지하며 안전한 유한 범위로 고정한다.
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
  readonly uniforms: SynthesizedBg3DShaderUniforms;
  readonly mismatchBefore: HarmonizationMismatchBreakdown;
  readonly mismatchAfter: HarmonizationMismatchBreakdown;
  readonly harmonizationMismatchScoreBefore: number;
  readonly harmonizationMismatchScoreAfter: number;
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

const DEFAULT_CHARACTER_AZIMUTH_DEG = 35;
const DEFAULT_CHARACTER_ELEVATION_DEG = 42;
const DEFAULT_INK_WIDTH_PX = 2.0;
const DEFAULT_JITTER_PX = 0.45;
const DEFAULT_SHADOW_OKLCH: OklchTriplet = Object.freeze({ l: 0.42, c: 0.055, h: 248 });

export function normalizeAzimuthDeg(deg: number): number {
  if (!Number.isFinite(deg)) return 0;
  const wrapped = deg % 360;
  const positive = wrapped < 0 ? wrapped + 360 : wrapped;
  return Number((positive === 360 ? 0 : positive).toFixed(4));
}

/**
 * 원형 방위각의 최단 각도 차이를 [0, 180] 범위로 계산한다.
 * 예: 355° ↔ 4° = 9° (351°가 아님).
 */
export function computeCircularAzimuthDeltaDeg(azimuthA: number, azimuthB: number): number {
  if (!Number.isFinite(azimuthA) || !Number.isFinite(azimuthB)) return 180;
  const normA = normalizeAzimuthDeg(azimuthA);
  const normB = normalizeAzimuthDeg(azimuthB);
  const direct = Math.abs(normA - normB);
  const shortest = direct > 180 ? 360 - direct : direct;
  return Number(shortest.toFixed(4));
}

export function oklchToOklab(color: OklchTriplet): OklabTriplet {
  const l = Number.isFinite(color.l) ? Math.min(1, Math.max(0, color.l)) : 0.5;
  const c = Number.isFinite(color.c) ? Math.min(0.4, Math.max(0, color.c)) : 0;
  const hRad = (normalizeAzimuthDeg(color.h) * Math.PI) / 180;
  return {
    l,
    a: c * Math.cos(hRad),
    b: c * Math.sin(hRad),
  };
}

/**
 * 두 OKLCH 색상 간의 OKLab 유클리드 색차(ΔE_OK)를 계산한다.
 */
export function computeOklabDeltaE(colorA: OklchTriplet, colorB: OklchTriplet): number {
  const labA = oklchToOklab(colorA);
  const labB = oklchToOklab(colorB);
  const dl = labA.l - labB.l;
  const da = labA.a - labB.a;
  const db = labA.b - labB.b;
  return Number(Math.sqrt(dl * dl + da * da + db * db).toFixed(5));
}

export function formatOklchTripletCss(color: OklchTriplet): string {
  const l = Math.min(1, Math.max(0, Number.isFinite(color.l) ? color.l : 0.42));
  const c = Math.min(0.4, Math.max(0, Number.isFinite(color.c) ? color.c : 0.05));
  const h = normalizeAzimuthDeg(color.h);
  return `oklch(${l.toFixed(3)} ${c.toFixed(3)} ${h.toFixed(1)})`;
}

/**
 * 방위각·고도각(도)을 단위 길이 3차원 광원 방향 벡터 [x, y, z]로 변환한다.
 */
export function sphericalAnglesToUnitDir(
  azimuthDeg: number,
  elevationDeg: number,
): readonly [number, number, number] {
  const safeAzRad = (normalizeAzimuthDeg(azimuthDeg) * Math.PI) / 180;
  const safeEl = Math.min(
    HARMONIZER_SAFE_BOUNDS.maxElevationDeg,
    Math.max(
      HARMONIZER_SAFE_BOUNDS.minElevationDeg,
      Number.isFinite(elevationDeg) ? elevationDeg : DEFAULT_CHARACTER_ELEVATION_DEG,
    ),
  );
  const safeElRad = (safeEl * Math.PI) / 180;
  const cosEl = Math.cos(safeElRad);
  const x = cosEl * Math.sin(safeAzRad);
  const y = Math.sin(safeElRad);
  const z = cosEl * Math.cos(safeAzRad);
  const len = Math.hypot(x, y, z) || 1;
  return [
    Number((x / len).toFixed(5)),
    Number((y / len).toFixed(5)),
    Number((z / len).toFixed(5)),
  ] as const;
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
  sanitizedFields: string[],
): OklchTriplet {
  if (!value) {
    sanitizedFields.push(prefix);
    return DEFAULT_SHADOW_OKLCH;
  }
  const l = sanitizeFiniteNumber(
    value.l,
    HARMONIZER_SAFE_BOUNDS.minShadowL,
    HARMONIZER_SAFE_BOUNDS.maxShadowL,
    DEFAULT_SHADOW_OKLCH.l,
    `${prefix}.l`,
    sanitizedFields,
  );
  const c = sanitizeFiniteNumber(
    value.c,
    HARMONIZER_SAFE_BOUNDS.minShadowC,
    HARMONIZER_SAFE_BOUNDS.maxShadowC,
    DEFAULT_SHADOW_OKLCH.c,
    `${prefix}.c`,
    sanitizedFields,
  );
  let h = DEFAULT_SHADOW_OKLCH.h;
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
 */
export function computeHarmonizationMismatch(
  character2d: Character2DLayerDescriptor,
  bg3d: Background3DShaderState,
): HarmonizationMismatchBreakdown {
  const azimuthDeltaDeg = computeCircularAzimuthDeltaDeg(
    character2d.keyLightAzimuthDeg,
    bg3d.keyLightAzimuthDeg,
  );
  const charEl = Number.isFinite(character2d.keyLightElevationDeg)
    ? character2d.keyLightElevationDeg
    : DEFAULT_CHARACTER_ELEVATION_DEG;
  const bgEl = Number.isFinite(bg3d.keyLightElevationDeg) ? bg3d.keyLightElevationDeg : 60;
  const elevationDeltaDeg = Number(Math.abs(charEl - bgEl).toFixed(3));
  const shadowDeltaEOk = computeOklabDeltaE(character2d.shadowColorOklch, bg3d.ambientShadowTintOklch);

  const safeCharInk =
    Number.isFinite(character2d.avgInkLineWidthPx) && character2d.avgInkLineWidthPx > 0.1
      ? character2d.avgInkLineWidthPx
      : DEFAULT_INK_WIDTH_PX;
  const safeBgOutline =
    Number.isFinite(bg3d.outlineWidthNearPx) && bg3d.outlineWidthNearPx > 0.1
      ? bg3d.outlineWidthNearPx
      : 1.0;
  const lineWeightRatio = Number((safeBgOutline / safeCharInk).toFixed(4));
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
    keyLightAzimuthDeg: 148,
    keyLightElevationDeg: 74,
    ambientShadowTintOklch: { l: 0.31, c: 0.012, h: 120 },
    outlineWidthNearPx: 0.55,
    outlineWidthFarPx: 0.3,
    handJitterAmplitudePx: 0,
    celBandCount: 3,
    rimLightStrength: 0.08,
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

  let keyLightAzimuthDeg = DEFAULT_CHARACTER_AZIMUTH_DEG;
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
      DEFAULT_CHARACTER_ELEVATION_DEG,
      "character2d.keyLightElevationDeg",
      sanitizedFields,
    ).toFixed(2),
  );

  const shadowColorOklch = sanitizeOklchTriplet(
    rawChar.shadowColorOklch,
    "character2d.shadowColorOklch",
    sanitizedFields,
  );

  const avgInkLineWidthPx = Number(
    sanitizeFiniteNumber(
      rawChar.avgInkLineWidthPx,
      HARMONIZER_SAFE_BOUNDS.minOutlinePx,
      HARMONIZER_SAFE_BOUNDS.maxOutlinePx,
      DEFAULT_INK_WIDTH_PX,
      "character2d.avgInkLineWidthPx",
      sanitizedFields,
    ).toFixed(3),
  );

  const strokeJitterAmplitudePx = Number(
    sanitizeFiniteNumber(
      rawChar.strokeJitterAmplitudePx,
      HARMONIZER_SAFE_BOUNDS.minJitterPx,
      HARMONIZER_SAFE_BOUNDS.maxJitterPx,
      DEFAULT_JITTER_PX,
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
      0.52 - (keyLightElevationDeg / 180) + (celBandCount === 2 ? 0.08 : 0.02),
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
    : (sanitizedFields.push("currentBg3d.keyLightAzimuthDeg"), 148);
  const bgEl = sanitizeFiniteNumber(
    rawBg.keyLightElevationDeg,
    HARMONIZER_SAFE_BOUNDS.minElevationDeg,
    HARMONIZER_SAFE_BOUNDS.maxElevationDeg,
    74,
    "currentBg3d.keyLightElevationDeg",
    sanitizedFields,
  );
  const bgShadow = sanitizeOklchTriplet(
    rawBg.ambientShadowTintOklch,
    "currentBg3d.ambientShadowTintOklch",
    sanitizedFields,
  );
  const bgOutlineNear = sanitizeFiniteNumber(
    rawBg.outlineWidthNearPx,
    HARMONIZER_SAFE_BOUNDS.minOutlinePx,
    HARMONIZER_SAFE_BOUNDS.maxOutlinePx,
    0.6,
    "currentBg3d.outlineWidthNearPx",
    sanitizedFields,
  );
  const bgOutlineFar = sanitizeFiniteNumber(
    rawBg.outlineWidthFarPx,
    0.2,
    bgOutlineNear,
    Math.min(0.3, bgOutlineNear),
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

  // 배경 선 굵기는 전경 캐릭터를 해치지 않도록 92% 근경, 45% 원경으로 원근 감쇠한다.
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
    l: Number(
      Math.min(HARMONIZER_SAFE_BOUNDS.maxShadowL, shadowColorOklch.l + 0.025).toFixed(4),
    ),
    c: Number(Math.max(0, shadowColorOklch.c * 0.92).toFixed(4)),
    h: shadowColorOklch.h,
  };

  const uniforms: SynthesizedBg3DShaderUniforms = {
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

  const harmonizedBgState: Background3DShaderState = {
    keyLightAzimuthDeg: uniforms.keyLightAzimuthDeg,
    keyLightElevationDeg: uniforms.keyLightElevationDeg,
    ambientShadowTintOklch: uniforms.ambientShadowTintOklch,
    outlineWidthNearPx: uniforms.outlineWidthNearPx,
    outlineWidthFarPx: uniforms.outlineWidthFarPx,
    handJitterAmplitudePx: uniforms.handJitterAmplitudePx,
    celBandCount: uniforms.celBandCount,
    rimLightStrength: uniforms.rimLightStrength,
  };

  const mismatchBefore = computeHarmonizationMismatch(cleanChar, cleanBeforeBg);
  const mismatchAfter = computeHarmonizationMismatch(cleanChar, harmonizedBgState);
  const mismatchReductionPoints = Math.max(0, mismatchBefore.score - mismatchAfter.score);
  const ok = sanitizedFields.length === 0;

  return {
    ok,
    status: ok ? "harmonized" : "clamped-fallback",
    sanitizedFields,
    uniforms,
    mismatchBefore,
    mismatchAfter,
    harmonizationMismatchScoreBefore: mismatchBefore.score,
    harmonizationMismatchScoreAfter: mismatchAfter.score,
    mismatchReductionPoints,
    summaryKo: ok
      ? `3D 배경 조명·그림자·선굵기 동기화 완료 (이질감 ${mismatchBefore.score} → ${mismatchAfter.score})`
      : `비유한·범위초과 입력 ${sanitizedFields.length}건을 안전 경계로 보정했습니다 (이질감 ${mismatchBefore.score} → ${mismatchAfter.score})`,
  };
}
