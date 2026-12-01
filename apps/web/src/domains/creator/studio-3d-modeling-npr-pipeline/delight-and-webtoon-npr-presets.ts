/**
 * 웹툰 NPR 5대 셰이딩 프리셋 · Three.js SRGBColorSpace 셀 램프 빌더 · 조명 제거(De-light) PBR 알베도 정규화기.
 *
 * - Three.js 0.184 규격: SRGBColorSpace DataTexture는 RGBAFormat + UnsignedByteType 필수,
 *   .r 채널이 툰 조도 램프 lookup에 사용된다.
 * - 기본 posterize(x, N)의 하이라이트 탈락((N-1)/N) 버그를 수정한 quantizeToneRank 제공.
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
}

export interface DelightAlbedoResult {
  readonly width: number;
  readonly height: number;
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

const EPSILON = 1e-6;

function roundTo(value: number, digits: number): number {
  const scale = 10 ** digits;
  return Math.round(value * scale) / scale;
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
  const clamped = Math.min(1, Math.max(0, linearValue));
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

/**
 * Three.js SRGBColorSpace DataTexture 규격(RGBAFormat + UnsignedByteType)에 맞는
 * 셀 램프 RGBA 바이트 배열을 생성한다. (.r 채널이 툰 조도 lookup에 사용됨)
 */
export function buildSrgbToonGradientRampBytes(linearStops: readonly number[]): Uint8Array {
  if (linearStops.length === 0) {
    throw new RangeError("linearStops는 최소 1개 이상의 명암 단계를 포함해야 합니다.");
  }
  const bytes = new Uint8Array(linearStops.length * 4);
  for (let i = 0; i < linearStops.length; i += 1) {
    const srgbByte = linearToSrgbByte(linearStops[i] ?? 1);
    const offset = i * 4;
    bytes[offset] = srgbByte;
    bytes[offset + 1] = srgbByte;
    bytes[offset + 2] = srgbByte;
    bytes[offset + 3] = 255;
  }
  return bytes;
}

/**
 * Three.js 기본 posterize(x, steps)의 하이라이트 탈락((N-1)/N 상한) 버그를 수정한 양자화 함수.
 */
export function quantizeToneRank(value: number, steps: number): number {
  const safeSteps = Math.max(2, Math.floor(steps));
  const clamped = Math.min(1, Math.max(0, value));
  const bucket = Math.min(safeSteps - 1, Math.floor(clamped * safeSteps));
  return bucket / (safeSteps - 1);
}

function computeSeparableBoxBlur(
  input: Float64Array,
  width: number,
  height: number,
  radius: number,
): Float64Array {
  const temp = new Float64Array(width * height);
  const out = new Float64Array(width * height);
  const r = Math.max(1, Math.floor(radius));

  for (let y = 0; y < height; y += 1) {
    const row = y * width;
    for (let x = 0; x < width; x += 1) {
      let sum = 0;
      let count = 0;
      const x0 = Math.max(0, x - r);
      const x1 = Math.min(width - 1, x + r);
      for (let kx = x0; kx <= x1; kx += 1) {
        sum += input[row + kx] ?? 0;
        count += 1;
      }
      temp[row + x] = sum / Math.max(1, count);
    }
  }

  for (let x = 0; x < width; x += 1) {
    for (let y = 0; y < height; y += 1) {
      let sum = 0;
      let count = 0;
      const y0 = Math.max(0, y - r);
      const y1 = Math.min(height - 1, y + r);
      for (let ky = y0; ky <= y1; ky += 1) {
        sum += temp[ky * width + x] ?? 0;
        count += 1;
      }
      out[y * width + x] = sum / Math.max(1, count);
    }
  }
  return out;
}

function summarizeLuminance(values: Float64Array): {
  mean: number;
  std: number;
  range: number;
} {
  let sum = 0;
  let minVal = Number.POSITIVE_INFINITY;
  let maxVal = Number.NEGATIVE_INFINITY;
  for (let i = 0; i < values.length; i += 1) {
    const v = values[i] ?? 0;
    sum += v;
    if (v < minVal) minVal = v;
    if (v > maxVal) maxVal = v;
  }
  const mean = sum / Math.max(1, values.length);
  let varSum = 0;
  for (let i = 0; i < values.length; i += 1) {
    const diff = (values[i] ?? 0) - mean;
    varSum += diff * diff;
  }
  return {
    mean,
    std: Math.sqrt(varSum / Math.max(1, values.length)),
    range: maxVal - minVal,
  };
}

/**
 * 조명 제거(De-light) PBR 알베도 텍스처 정규화기.
 * 구워진 방향성 그림자·과노출 하이라이트의 저주파 휘도 편차를 결정론적으로 평탄화하여
 * 2D 컷 재조명 시 발생하는 이중 그림자 충돌을 제거한다.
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
  if (rgba.length !== pixelCount * 4) {
    throw new RangeError(
      `RGBA 버퍼 길이(${rgba.length})가 width*height*4(${pixelCount * 4})와 일치하지 않습니다.`,
    );
  }

  const strength = Math.min(1, Math.max(0, options?.strength ?? 0.85));
  const highlightRollOff = Math.min(1, Math.max(0, options?.highlightRollOff ?? 0.35));
  const shadowLift = Math.min(1, Math.max(0, options?.shadowLift ?? 0.25));
  const blurRadiusPx =
    options?.blurRadiusPx ?? Math.max(1, Math.min(8, Math.floor(Math.min(width, height) / 3)));

  const linearR = new Float64Array(pixelCount);
  const linearG = new Float64Array(pixelCount);
  const linearB = new Float64Array(pixelCount);
  const lumBefore = new Float64Array(pixelCount);

  for (let i = 0; i < pixelCount; i += 1) {
    const o = i * 4;
    const r = srgbByteToLinear(rgba[o] ?? 0);
    const g = srgbByteToLinear(rgba[o + 1] ?? 0);
    const b = srgbByteToLinear(rgba[o + 2] ?? 0);
    linearR[i] = r;
    linearG[i] = g;
    linearB[i] = b;
    lumBefore[i] = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  }

  const beforeStats = summarizeLuminance(lumBefore);
  const targetLuminance = Math.min(
    0.85,
    Math.max(0.18, options?.targetLuminance ?? Math.max(0.32, Math.min(0.62, beforeStats.mean))),
  );
  const lowFreqField = computeSeparableBoxBlur(lumBefore, width, height, blurRadiusPx);

  const outputRgba = new Uint8ClampedArray(pixelCount * 4);
  const lumAfter = new Float64Array(pixelCount);

  for (let i = 0; i < pixelCount; i += 1) {
    const o = i * 4;
    const y = lumBefore[i] ?? 0;
    const lowY = Math.max(0.03, lowFreqField[i] ?? targetLuminance);

    const highPassY = y * (targetLuminance / lowY);
    let balancedY = y * (1 - strength) + highPassY * strength;
    if (balancedY < targetLuminance) {
      balancedY += (targetLuminance - balancedY) * shadowLift * strength;
    } else if (balancedY > targetLuminance) {
      balancedY -= (balancedY - targetLuminance) * highlightRollOff * strength;
    }
    balancedY = Math.min(0.98, Math.max(0.02, balancedY));

    const gain = y > EPSILON ? balancedY / y : 1;
    const rOut = y > EPSILON ? Math.min(1, Math.max(0, (linearR[i] ?? 0) * gain)) : balancedY;
    const gOut = y > EPSILON ? Math.min(1, Math.max(0, (linearG[i] ?? 0) * gain)) : balancedY;
    const bOut = y > EPSILON ? Math.min(1, Math.max(0, (linearB[i] ?? 0) * gain)) : balancedY;

    const rByte = linearToSrgbByte(rOut);
    const gByte = linearToSrgbByte(gOut);
    const bByte = linearToSrgbByte(bOut);

    outputRgba[o] = rByte;
    outputRgba[o + 1] = gByte;
    outputRgba[o + 2] = bByte;
    outputRgba[o + 3] = rgba[o + 3] ?? 255;

    lumAfter[i] =
      0.2126 * srgbByteToLinear(rByte) +
      0.7152 * srgbByteToLinear(gByte) +
      0.0722 * srgbByteToLinear(bByte);
  }

  const afterStats = summarizeLuminance(lumAfter);
  const varianceReductionRatio =
    beforeStats.std > EPSILON
      ? roundTo(Math.max(0, 1 - afterStats.std / beforeStats.std), 4)
      : 0;

  return {
    width,
    height,
    outputRgba,
    meanLuminanceBefore: roundTo(beforeStats.mean, 4),
    meanLuminanceAfter: roundTo(afterStats.mean, 4),
    luminanceStdBefore: roundTo(beforeStats.std, 4),
    luminanceStdAfter: roundTo(afterStats.std, 4),
    dynamicRangeBefore: roundTo(beforeStats.range, 4),
    dynamicRangeAfter: roundTo(afterStats.range, 4),
    varianceReductionRatio,
    neutralizedBakedLighting: afterStats.std < beforeStats.std || beforeStats.std <= 0.02,
  };
}
