/**
 * 웹툰 NPR 5대 셰이딩 프리셋 · Three.js SRGBColorSpace 셀 램프 빌더 · 조명 제거(De-light) PBR 알베도 정규화기.
 *
 * - P1-13: 해상도 비례 블러 반경(단변의 8%) + O(W·H) 러닝-썸(sliding-window) 분리 블러.
 * - P1-14: 블랙포인트 보호(smoothstep), 최대 게인 4× 상한, 하이라이트 클립 시 색상 보존 디새츄레이션.
 * - P1-15: 옵션 유한성(Number.isFinite) 검증, Float32Array 경량 버퍼, 최대 16MP(4096²) 상한, 엄격한 정규화 판정.
 * - P2-1: 알파 가중 블러 및 alpha===0 텍셀 완전 보존으로 투명 컷아웃 경계 헤일로 차단.
 */

export type WebtoonNprPresetId =
  | "rofan-luminous-3band"
  | "modern-drama-2band-clean"
  | "noir-action-hard-ink"
  | "fantasy-dungeon-rim"
  | "monochrome-manga-hatching";

export interface WebtoonNprStylePreset {
  readonly id: WebtoonNprPresetId;
  readonly labelKo: string;
  readonly genreTagKo: string;
  readonly summaryKo: string;
  readonly celBandCount: 2 | 3;
  readonly linearRampStops: readonly number[];
  readonly targetInkPx: number;
  readonly inkLightingMode: "flat" | "lit";
  readonly rimLight: {
    readonly enabled: boolean;
    readonly inLow: number;
    readonly inHigh: number;
    readonly intensity: number;
    readonly tintOklch: string;
  };
  readonly contactAoStrength: number;
  readonly screentoneMode: "none" | "quantized-dot" | "quantized-hatching";
  readonly screentoneRanks: number;
  readonly swatchOklch: readonly [string, string, string];
}

export interface DelightAlbedoOptions {
  readonly strength?: number;
  readonly targetLuminance?: number;
  readonly blurRadiusPx?: number;
  readonly highlightRollOff?: number;
  readonly shadowLift?: number;
  readonly blackPointLuminance?: number;
  readonly maxGain?: number;
}

export interface DelightAlbedoResult {
  readonly width: number;
  readonly height: number;
  readonly appliedBlurRadiusPx: number;
  readonly opaquePixelCount: number;
  readonly outputRgba: Uint8ClampedArray;
  readonly meanLuminanceBefore: number;
  readonly meanLuminanceAfter: number;
  readonly luminanceStdBefore: number;
  readonly luminanceStdAfter: number;
  readonly dynamicRangeBefore: number;
  readonly dynamicRangeAfter: number;
  readonly varianceReductionRatio: number;
  readonly neutralizedBakedLighting: boolean;
}

export const MAX_DELIGHT_PIXEL_COUNT = 4096 * 4096;

const EPSILON = 1e-6;

function roundTo(value: number, digits: number): number {
  const scale = 10 ** digits;
  return Math.round(value * scale) / scale;
}

function assertFiniteOptional(name: string, value: number | undefined): void {
  if (value !== undefined && !Number.isFinite(value)) {
    throw new RangeError(`${name} 옵션은 유한한 숫자여야 합니다(입력: ${String(value)}).`);
  }
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - edge0) / Math.max(EPSILON, edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

export const WEBTOON_NPR_STYLE_PRESETS: readonly WebtoonNprStylePreset[] = Object.freeze([
  {
    id: "rofan-luminous-3band",
    labelKo: "로판 화사한 3단 셀",
    genreTagKo: "로맨스 판타지",
    summaryKo: "따뜻한 피부 톤과 부드러운 3단 명암, 은은한 역광 프레넬 림을 조합한 로판 주연 프리셋",
    celBandCount: 3,
    linearRampStops: [0.28, 0.62, 1.0],
    targetInkPx: 1.5,
    inkLightingMode: "lit",
    rimLight: { enabled: true, inLow: 0.56, inHigh: 0.78, intensity: 0.42, tintOklch: "oklch(0.92 0.06 72)" },
    contactAoStrength: 0.24,
    screentoneMode: "none",
    screentoneRanks: 0,
    swatchOklch: ["oklch(0.92 0.04 68)", "oklch(0.76 0.08 42)", "oklch(0.46 0.06 38)"],
  },
  {
    id: "modern-drama-2band-clean",
    labelKo: "현대 드라마 2단 깔끔 선화",
    genreTagKo: "현대극 · 일상",
    summaryKo: "선명한 2단 셀 경계와 1.4px 등방 선화로 배경과 캐릭터 이질감을 최소화한 현대극 프리셋",
    celBandCount: 2,
    linearRampStops: [0.46, 1.0],
    targetInkPx: 1.4,
    inkLightingMode: "flat",
    rimLight: { enabled: true, inLow: 0.65, inHigh: 0.84, intensity: 0.2, tintOklch: "oklch(0.88 0.04 225)" },
    contactAoStrength: 0.32,
    screentoneMode: "none",
    screentoneRanks: 0,
    swatchOklch: ["oklch(0.94 0.015 80)", "oklch(0.72 0.04 225)", "oklch(0.32 0.02 68)"],
  },
  {
    id: "noir-action-hard-ink",
    labelKo: "느와르·액션 하드 잉크+스크린톤",
    genreTagKo: "액션 · 스릴러",
    summaryKo: "2.2px 강인한 외곽선과 4단계 양자화 스크린톤으로 타격감과 그림자 대비를 강조한 프리셋",
    celBandCount: 2,
    linearRampStops: [0.16, 1.0],
    targetInkPx: 2.2,
    inkLightingMode: "flat",
    rimLight: { enabled: true, inLow: 0.52, inHigh: 0.7, intensity: 0.58, tintOklch: "oklch(0.84 0.14 42)" },
    contactAoStrength: 0.55,
    screentoneMode: "quantized-dot",
    screentoneRanks: 4,
    swatchOklch: ["oklch(0.88 0.03 70)", "oklch(0.42 0.03 65)", "oklch(0.18 0.015 65)"],
  },
  {
    id: "fantasy-dungeon-rim",
    labelKo: "판타지 던전 고대비 림라이트",
    genreTagKo: "헌터 · 다크 판타지",
    summaryKo: "깊은 3단 암부와 날카로운 청록·앰버 림라이트, 강한 접촉 AO로 던전 공간감을 살린 프리셋",
    celBandCount: 3,
    linearRampStops: [0.15, 0.42, 1.0],
    targetInkPx: 1.8,
    inkLightingMode: "flat",
    rimLight: { enabled: true, inLow: 0.48, inHigh: 0.68, intensity: 0.72, tintOklch: "oklch(0.80 0.12 210)" },
    contactAoStrength: 0.62,
    screentoneMode: "quantized-dot",
    screentoneRanks: 3,
    swatchOklch: ["oklch(0.80 0.12 210)", "oklch(0.48 0.07 220)", "oklch(0.20 0.02 230)"],
  },
  {
    id: "monochrome-manga-hatching",
    labelKo: "흑백 만화 해칭+톤 분리",
    genreTagKo: "흑백 출판 · 단행본",
    summaryKo: "휘도 5단계 양자화 후 fwidth 경계 해칭 레이어를 매핑해 무아레를 원천 차단한 출판 프리셋",
    celBandCount: 3,
    linearRampStops: [0.15, 0.5, 1.0],
    targetInkPx: 1.9,
    inkLightingMode: "flat",
    rimLight: { enabled: false, inLow: 0.7, inHigh: 0.85, intensity: 0, tintOklch: "oklch(0.95 0.005 80)" },
    contactAoStrength: 0.48,
    screentoneMode: "quantized-hatching",
    screentoneRanks: 5,
    swatchOklch: ["oklch(0.96 0.005 80)", "oklch(0.62 0.008 75)", "oklch(0.20 0.008 70)"],
  },
]);

export function linearToSrgbByte(linearValue: number): number {
  const clamped = Math.min(1, Math.max(0, Number.isFinite(linearValue) ? linearValue : 0));
  const encoded =
    clamped <= 0.0031308
      ? clamped * 12.92
      : 1.055 * clamped ** (1 / 2.4) - 0.055;
  return Math.round(Math.min(255, Math.max(0, encoded * 255)));
}

export function srgbByteToLinear(byteValue: number): number {
  const norm = Math.min(255, Math.max(0, byteValue)) / 255;
  return norm <= 0.04045 ? norm / 12.92 : ((norm + 0.055) / 1.055) ** 2.4;
}

export function buildSrgbToonGradientRampBytes(linearStops: readonly number[]): Uint8Array {
  if (linearStops.length === 0) {
    throw new RangeError("linearStops는 최소 1개 이상의 명암 단계를 포함해야 합니다.");
  }
  const bytes = new Uint8Array(linearStops.length * 4);
  for (let i = 0; i < linearStops.length; i += 1) {
    const raw = linearStops[i];
    if (raw === undefined || !Number.isFinite(raw)) {
      throw new RangeError("linearStops의 모든 값은 유한 숫자여야 합니다.");
    }
    const srgbByte = linearToSrgbByte(raw);
    const offset = i * 4;
    bytes[offset] = srgbByte;
    bytes[offset + 1] = srgbByte;
    bytes[offset + 2] = srgbByte;
    bytes[offset + 3] = 255;
  }
  return bytes;
}

export function quantizeToneRank(value: number, steps: number): number {
  const safeSteps = Math.max(2, Math.floor(Number.isFinite(steps) ? steps : 2));
  const clamped = Math.min(1, Math.max(0, Number.isFinite(value) ? value : 0));
  const bucket = Math.min(safeSteps - 1, Math.floor(clamped * safeSteps));
  return bucket / (safeSteps - 1);
}

/**
 * O(W·H) 알파 가중 분리 러닝-썸(sliding-window) 박스 블러.
 * 투명(alpha=0) 텍셀은 가중치 0으로 제외하여 컷아웃 경계 헤일로 번짐을 차단한다.
 */
function computeAlphaWeightedRunningBlur(
  lum: Float32Array,
  alphaWeight: Float32Array,
  width: number,
  height: number,
  radius: number,
): Float32Array {
  const r = Math.max(1, Math.floor(radius));
  const pixelCount = width * height;
  const hLum = new Float32Array(pixelCount);
  const hAlpha = new Float32Array(pixelCount);

  // 가로 패스 (O(W) 슬라이딩 윈도우)
  for (let y = 0; y < height; y += 1) {
    const row = y * width;
    let sumL = 0;
    let sumA = 0;
    const initEnd = Math.min(width - 1, r);
    for (let x = 0; x <= initEnd; x += 1) {
      const a = alphaWeight[row + x] ?? 0;
      sumL += (lum[row + x] ?? 0) * a;
      sumA += a;
    }
    for (let x = 0; x < width; x += 1) {
      hLum[row + x] = sumL;
      hAlpha[row + x] = sumA;
      const leave = x - r;
      if (leave >= 0) {
        const aL = alphaWeight[row + leave] ?? 0;
        sumL -= (lum[row + leave] ?? 0) * aL;
        sumA -= aL;
      }
      const enter = x + r + 1;
      if (enter < width) {
        const aE = alphaWeight[row + enter] ?? 0;
        sumL += (lum[row + enter] ?? 0) * aE;
        sumA += aE;
      }
    }
  }

  // 세로 패스 (O(H) 슬라이딩 윈도우)
  const out = new Float32Array(pixelCount);
  for (let x = 0; x < width; x += 1) {
    let sumL = 0;
    let sumA = 0;
    const initEnd = Math.min(height - 1, r);
    for (let y = 0; y <= initEnd; y += 1) {
      sumL += hLum[y * width + x] ?? 0;
      sumA += hAlpha[y * width + x] ?? 0;
    }
    for (let y = 0; y < height; y += 1) {
      out[y * width + x] = sumA > EPSILON ? sumL / sumA : 0;
      const leave = y - r;
      if (leave >= 0) {
        sumL -= hLum[leave * width + x] ?? 0;
        sumA -= hAlpha[leave * width + x] ?? 0;
      }
      const enter = y + r + 1;
      if (enter < height) {
        sumL += hLum[enter * width + x] ?? 0;
        sumA += hAlpha[enter * width + x] ?? 0;
      }
    }
  }
  return out;
}

/**
 * 클립 시 색상 틀어짐(hue shift)을 막는 하이라이트 보존 디새츄레이션.
 */
function desaturateOnHighlightClip(
  r: number,
  g: number,
  b: number,
  targetY: number,
): readonly [number, number, number] {
  const maxC = Math.max(r, g, b);
  if (maxC <= 1) {
    return [Math.max(0, r), Math.max(0, g), Math.max(0, b)];
  }
  const y = Math.min(0.99, Math.max(0, targetY));
  const denom = Math.max(EPSILON, maxC - y);
  const t = Math.min(1, Math.max(0, (1 - y) / denom));
  return [
    Math.min(1, Math.max(0, y + (r - y) * t)),
    Math.min(1, Math.max(0, y + (g - y) * t)),
    Math.min(1, Math.max(0, y + (b - y) * t)),
  ];
}

function summarizeOpaqueLuminance(
  values: Float32Array,
  alphaWeight: Float32Array,
): { mean: number; std: number; range: number; count: number } {
  let sum = 0;
  let weightSum = 0;
  let count = 0;
  let minVal = Number.POSITIVE_INFINITY;
  let maxVal = Number.NEGATIVE_INFINITY;

  for (let i = 0; i < values.length; i += 1) {
    const a = alphaWeight[i] ?? 0;
    if (a <= 0) continue;
    const v = values[i] ?? 0;
    sum += v * a;
    weightSum += a;
    count += 1;
    if (v < minVal) minVal = v;
    if (v > maxVal) maxVal = v;
  }

  if (count === 0 || weightSum <= EPSILON) {
    return { mean: 0, std: 0, range: 0, count: 0 };
  }
  const mean = sum / weightSum;
  let varSum = 0;
  for (let i = 0; i < values.length; i += 1) {
    const a = alphaWeight[i] ?? 0;
    if (a <= 0) continue;
    const diff = (values[i] ?? 0) - mean;
    varSum += diff * diff * a;
  }
  return {
    mean,
    std: Math.sqrt(varSum / weightSum),
    range: maxVal - minVal,
    count,
  };
}

/**
 * 조명 제거(De-light) PBR 알베도 텍스처 정규화기.
 * - 해상도 비례 블러 반경(단변 8%)으로 국소 알베도 디테일(머리카락·피부·의상)을 유지하면서 저주파 조명장만 평탄화한다.
 * - 블랙포인트(잉크선·동공)를 보호하고 최대 게인(기본 4×)을 제한해 암부 노이즈 증폭을 차단한다.
 */
export function delightRgbAlbedos(
  rgba: Uint8ClampedArray | Uint8Array,
  width: number,
  height: number,
  options?: DelightAlbedoOptions,
): DelightAlbedoResult {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width <= 0 || height <= 0) {
    throw new RangeError("width와 height는 양의 정수여야 합니다.");
  }
  const pixelCount = width * height;
  if (pixelCount > MAX_DELIGHT_PIXEL_COUNT) {
    throw new RangeError(
      `텍스처 픽셀 수(${pixelCount})가 안전 상한(${MAX_DELIGHT_PIXEL_COUNT})을 초과했습니다.`,
    );
  }
  if (rgba.length !== pixelCount * 4) {
    throw new RangeError(
      `RGBA 버퍼 길이(${rgba.length})가 width*height*4(${pixelCount * 4})와 일치하지 않습니다.`,
    );
  }

  assertFiniteOptional("strength", options?.strength);
  assertFiniteOptional("targetLuminance", options?.targetLuminance);
  assertFiniteOptional("blurRadiusPx", options?.blurRadiusPx);
  assertFiniteOptional("highlightRollOff", options?.highlightRollOff);
  assertFiniteOptional("shadowLift", options?.shadowLift);
  assertFiniteOptional("blackPointLuminance", options?.blackPointLuminance);
  assertFiniteOptional("maxGain", options?.maxGain);

  const strength = Math.min(1, Math.max(0, options?.strength ?? 0.85));
  const highlightRollOff = Math.min(1, Math.max(0, options?.highlightRollOff ?? 0.3));
  const shadowLift = Math.min(1, Math.max(0, options?.shadowLift ?? 0.18));
  const blackPoint = Math.min(0.1, Math.max(0.005, options?.blackPointLuminance ?? 0.015));
  const maxGain = Math.min(6, Math.max(1, options?.maxGain ?? 4.0));

  const proportionalDefaultRadius = Math.max(2, Math.round(Math.min(width, height) * 0.08));
  const blurRadiusPx =
    options?.blurRadiusPx !== undefined
      ? Math.max(1, Math.min(Math.max(width, height), Math.floor(options.blurRadiusPx)))
      : proportionalDefaultRadius;

  // 메모리 절감: Float32Array 3개(휘도 · 알파 가중치 · 블러 조명장)만 할당
  const lumBefore = new Float32Array(pixelCount);
  const alphaWeight = new Float32Array(pixelCount);

  for (let i = 0; i < pixelCount; i += 1) {
    const o = i * 4;
    const aByte = rgba[o + 3] ?? 0;
    alphaWeight[i] = aByte / 255;
    if (aByte === 0) continue;
    const r = srgbByteToLinear(rgba[o] ?? 0);
    const g = srgbByteToLinear(rgba[o + 1] ?? 0);
    const b = srgbByteToLinear(rgba[o + 2] ?? 0);
    lumBefore[i] = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  }

  const beforeStats = summarizeOpaqueLuminance(lumBefore, alphaWeight);
  const targetLuminance = Math.min(
    0.85,
    Math.max(0.18, options?.targetLuminance ?? Math.max(0.3, Math.min(0.62, beforeStats.mean))),
  );
  const lowFreqField = computeAlphaWeightedRunningBlur(
    lumBefore,
    alphaWeight,
    width,
    height,
    blurRadiusPx,
  );

  const outputRgba = new Uint8ClampedArray(pixelCount * 4);
  const lumAfter = new Float32Array(pixelCount);

  for (let i = 0; i < pixelCount; i += 1) {
    const o = i * 4;
    const aByte = rgba[o + 3] ?? 0;
    if (aByte === 0) {
      outputRgba[o] = rgba[o] ?? 0;
      outputRgba[o + 1] = rgba[o + 1] ?? 0;
      outputRgba[o + 2] = rgba[o + 2] ?? 0;
      outputRgba[o + 3] = 0;
      continue;
    }

    const rLin = srgbByteToLinear(rgba[o] ?? 0);
    const gLin = srgbByteToLinear(rgba[o + 1] ?? 0);
    const bLin = srgbByteToLinear(rgba[o + 2] ?? 0);
    const y = lumBefore[i] ?? 0;

    // 블랙포인트 보호: 순수 검은 잉크선·동공(y <= blackPoint)은 회색으로 들뜨지 않도록 보존
    const blackProtectionWeight = smoothstep(blackPoint, blackPoint * 4, y);
    const effStrength = strength * blackProtectionWeight;

    const lowY = Math.max(blackPoint * 2, lowFreqField[i] ?? targetLuminance);
    const highPassY = y * (targetLuminance / lowY);
    let balancedY = y * (1 - effStrength) + highPassY * effStrength;
    if (balancedY < targetLuminance) {
      balancedY += (targetLuminance - balancedY) * shadowLift * effStrength;
    } else if (balancedY > targetLuminance) {
      balancedY -= (balancedY - targetLuminance) * highlightRollOff * effStrength;
    }
    balancedY = Math.min(0.98, Math.max(0, balancedY));

    const rawGain = y > EPSILON ? balancedY / y : 1;
    const clampedGain = Math.min(maxGain, Math.max(1 / maxGain, rawGain));
    const [rOut, gOut, bOut] = desaturateOnHighlightClip(
      rLin * clampedGain,
      gLin * clampedGain,
      bLin * clampedGain,
      balancedY,
    );

    const rByte = linearToSrgbByte(rOut);
    const gByte = linearToSrgbByte(gOut);
    const bByte = linearToSrgbByte(bOut);

    outputRgba[o] = rByte;
    outputRgba[o + 1] = gByte;
    outputRgba[o + 2] = bByte;
    outputRgba[o + 3] = aByte;

    lumAfter[i] =
      0.2126 * srgbByteToLinear(rByte) +
      0.7152 * srgbByteToLinear(gByte) +
      0.0722 * srgbByteToLinear(bByte);
  }

  const afterStats = summarizeOpaqueLuminance(lumAfter, alphaWeight);
  const varianceReductionRatio =
    beforeStats.std > EPSILON
      ? roundTo(Math.max(0, 1 - afterStats.std / beforeStats.std), 4)
      : 0;
  const neutralizedBakedLighting =
    beforeStats.count > 0 &&
    afterStats.mean > 0.01 &&
    (beforeStats.std <= 0.02
      ? afterStats.std <= beforeStats.std + 0.005
      : afterStats.std < beforeStats.std * 0.95);

  return {
    width,
    height,
    appliedBlurRadiusPx: blurRadiusPx,
    opaquePixelCount: beforeStats.count,
    outputRgba,
    meanLuminanceBefore: roundTo(beforeStats.mean, 4),
    meanLuminanceAfter: roundTo(afterStats.mean, 4),
    luminanceStdBefore: roundTo(beforeStats.std, 4),
    luminanceStdAfter: roundTo(afterStats.std, 4),
    dynamicRangeBefore: roundTo(beforeStats.range, 4),
    dynamicRangeAfter: roundTo(afterStats.range, 4),
    varianceReductionRatio,
    neutralizedBakedLighting,
  };
}
