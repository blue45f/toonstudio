/**
 * 지각 해시(64-bit aHash/dHash, 알파 프리멀티플라이 · 저엔트로피 감지) 및
 * 옵트인 AI-Cloak 결정론적 고주파 엣지 섭동 엔진(SHA-256 CTR 스트림 · L∞<=6 · PSNR>=38dB).
 */

import { createSha256CtrStream } from "./local-sha256-hmac";

export const MAX_RGBA_PIXELS = 64_000_000; // 64 MP 메모리 안전 상한
const MIN_PERTURBED_PIXEL_RATIO = 0.005;
const MAX_POST_CLOAK_HASH_DISTANCE = 8;

export const HONEST_AI_CLOAK_DISCLOSURE_KO =
  "이 기능은 신경망 경사하강 기반 적대적 공격이 아닌 결정론적 고주파 엣지 섭동입니다. 강한 JPEG 재압축·가우시안 블러·리샘플링 환경에서는 효과가 약화될 수 있으므로 C2PA Soft-Binding 매니페스트와 병행 사용하세요.";

export interface RgbaImageBuffer {
  readonly pixels: Uint8ClampedArray;
  readonly width: number;
  readonly height: number;
}

export interface PerceptualSoftBindingHashes {
  readonly aHashHex64: string;
  readonly dHashHex64: string;
  readonly width: number;
  readonly height: number;
  readonly lumaStdDev: number;
  readonly isLowEntropyFlat: boolean;
  readonly lowEntropyWarningKo?: string;
}

export interface AiCloakPerturbationInput {
  readonly pixels: Uint8ClampedArray;
  readonly width: number;
  readonly height: number;
  readonly optInEnabled?: boolean;
  readonly seed: string;
  readonly maxDelta?: number;
  readonly edgePriority?: number;
  readonly minPsnrDb?: number;
}

export interface AiCloakPerturbationResult {
  readonly ok: boolean;
  readonly status:
    | "applied"
    | "opt-in-required"
    | "no-op"
    | "quality-gate-failed"
    | "invalid-buffer"
    | "invalid-config";
  readonly applied: boolean;
  readonly outputPixels: Uint8ClampedArray;
  readonly psnrDb: number;
  readonly ssimApprox: number;
  readonly maxAbsDelta: number;
  readonly meanAbsDelta: number;
  readonly perturbedPixelRatio: number;
  readonly edgeFocusedRatio: number;
  readonly visualQualityPassed: boolean;
  readonly softBindingDHashDistance: number;
  readonly softBindingAHashDistance: number;
  readonly honestCloakDisclosureKo: string;
  readonly lowEntropyWarningKo?: string;
  readonly reasonKo: string;
}

/** RGBA 버퍼 규격과 64 MP 상한을 검증한다. */
export function isValidRgbaBuffer(buffer: RgbaImageBuffer): boolean {
  if (!Number.isInteger(buffer.width) || !Number.isInteger(buffer.height)) return false;
  if (buffer.width <= 0 || buffer.height <= 0) return false;
  const pixelCount = buffer.width * buffer.height;
  if (pixelCount > MAX_RGBA_PIXELS) return false;
  if (!(buffer.pixels instanceof Uint8ClampedArray)) return false;
  return buffer.pixels.length === pixelCount * 4;
}

function downsamplePremultipliedLuma(buffer: RgbaImageBuffer, targetW: number, targetH: number): Float32Array {
  const grid = new Float32Array(targetW * targetH);
  const scaleX = buffer.width / targetW;
  const scaleY = buffer.height / targetH;
  for (let ty = 0; ty < targetH; ty += 1) {
    const y0 = Math.floor(ty * scaleY);
    const y1 = Math.max(y0 + 1, Math.min(buffer.height, Math.ceil((ty + 1) * scaleY)));
    for (let tx = 0; tx < targetW; tx += 1) {
      const x0 = Math.floor(tx * scaleX);
      const x1 = Math.max(x0 + 1, Math.min(buffer.width, Math.ceil((tx + 1) * scaleX)));
      let sum = 0;
      let count = 0;
      for (let y = y0; y < y1; y += 1) {
        for (let x = x0; x < x1; x += 1) {
          const o = (y * buffer.width + x) * 4;
          const alphaNorm = buffer.pixels[o + 3] / 255;
          sum += (0.299 * buffer.pixels[o] + 0.587 * buffer.pixels[o + 1] + 0.114 * buffer.pixels[o + 2]) * alphaNorm;
          count += 1;
        }
      }
      grid[ty * targetW + tx] = count > 0 ? sum / count : 0;
    }
  }
  return grid;
}

function bitsToHex64(bits: readonly number[]): string {
  let hex = "";
  for (let n = 0; n < 16; n += 1) {
    const b = n * 4;
    const val = ((bits[b] ?? 0) << 3) | ((bits[b + 1] ?? 0) << 2) | ((bits[b + 2] ?? 0) << 1) | (bits[b + 3] ?? 0);
    hex += val.toString(16);
  }
  return hex;
}

/** 알파 프리멀티플라이 기반 64-bit aHash·dHash 지각 해시와 저엔트로피 평탄 이미지 경고를 계산한다. */
export function computePerceptualHashes(buffer: RgbaImageBuffer): PerceptualSoftBindingHashes {
  if (!isValidRgbaBuffer(buffer)) {
    throw new RangeError("RGBA 버퍼 크기 또는 가로·세로 해상도(최대 64 MP)가 올바르지 않습니다.");
  }

  const aGrid = downsamplePremultipliedLuma(buffer, 8, 8);
  let mean = 0;
  for (let i = 0; i < 64; i += 1) mean += aGrid[i];
  mean /= 64;

  let variance = 0;
  for (let i = 0; i < 64; i += 1) {
    const diff = aGrid[i] - mean;
    variance += diff * diff;
  }
  const lumaStdDev = Number(Math.sqrt(variance / 64).toFixed(3));
  const isLowEntropyFlat = lumaStdDev < 2.0;

  const aBits = Array.from({ length: 64 }, (_, i) => (aGrid[i] >= mean ? 1 : 0));
  const dGrid = downsamplePremultipliedLuma(buffer, 9, 8);
  const dBits: number[] = [];
  for (let y = 0; y < 8; y += 1) {
    for (let x = 0; x < 8; x += 1) {
      dBits.push(dGrid[y * 9 + x] < dGrid[y * 9 + x + 1] ? 1 : 0);
    }
  }

  return {
    aHashHex64: bitsToHex64(aBits),
    dHashHex64: bitsToHex64(dBits),
    width: buffer.width,
    height: buffer.height,
    lumaStdDev,
    isLowEntropyFlat,
    lowEntropyWarningKo: isLowEntropyFlat
      ? `저엔트로피 평탄 이미지(휘도 표준편차 ${lumaStdDev})여서 지각 해시 변별력이 낮을 수 있습니다.`
      : undefined,
  };
}

/** 16자리 64-bit 해시 간의 해밍 거리를 계산한다. 잘못된 형식은 Infinity를 반환한다. */
export function hammingDistanceHex64(hexA: string, hexB: string): number {
  if (!/^[0-9a-f]{16}$/i.test(hexA) || !/^[0-9a-f]{16}$/i.test(hexB)) {
    return Number.POSITIVE_INFINITY;
  }
  let dist = 0;
  for (let i = 0; i < 16; i += 1) {
    let xor = Number.parseInt(hexA[i], 16) ^ Number.parseInt(hexB[i], 16);
    while (xor > 0) {
      dist += xor & 1;
      xor >>>= 1;
    }
  }
  return dist;
}

function computePremultipliedEdgeMap(pixels: Uint8ClampedArray, width: number, height: number): Float32Array {
  const pixelCount = width * height;
  const luma = new Float32Array(pixelCount);
  for (let i = 0; i < pixelCount; i += 1) {
    const o = i * 4;
    const alphaNorm = pixels[o + 3] / 255;
    luma[i] = (0.299 * pixels[o] + 0.587 * pixels[o + 1] + 0.114 * pixels[o + 2]) * alphaNorm;
  }
  const grad = new Float32Array(pixelCount);
  let maxGrad = 0;
  for (let y = 0; y < height; y += 1) {
    const y0 = Math.max(0, y - 1);
    const y1 = Math.min(height - 1, y + 1);
    for (let x = 0; x < width; x += 1) {
      const x0 = Math.max(0, x - 1);
      const x1 = Math.min(width - 1, x + 1);
      const mag = Math.hypot(luma[y * width + x1] - luma[y * width + x0], luma[y1 * width + x] - luma[y0 * width + x]);
      grad[y * width + x] = mag;
      if (mag > maxGrad) maxGrad = mag;
    }
  }
  if (maxGrad > 1e-5) {
    for (let i = 0; i < pixelCount; i += 1) grad[i] /= maxGrad;
  }
  return grad;
}

interface QualityMeasurement {
  readonly rawPsnrDb: number;
  readonly psnrDb: number;
  readonly ssimApprox: number;
  readonly maxAbsDelta: number;
  readonly meanAbsDelta: number;
  readonly perturbedPixelRatio: number;
  readonly edgeFocusedRatio: number;
}

function measureFinalRgbQuality(
  original: Uint8ClampedArray,
  modified: Uint8ClampedArray,
  edgeMap: Float32Array,
  lumX: Float32Array,
  lumY: Float32Array,
): QualityMeasurement {
  const pixelCount = original.length / 4;
  let mseSum = 0;
  let absSum = 0;
  let maxAbs = 0;
  let perturbedPixels = 0;
  let edgeEnergy = 0;
  let totalEnergy = 0;
  let meanX = 0;
  let meanY = 0;

  for (let i = 0; i < pixelCount; i += 1) {
    const o = i * 4;
    let pixelChanged = false;
    let pixelDeltaSum = 0;
    for (let c = 0; c < 3; c += 1) {
      const diff = Math.abs(modified[o + c] - original[o + c]);
      if (diff > 0) pixelChanged = true;
      if (diff > maxAbs) maxAbs = diff;
      pixelDeltaSum += diff;
      mseSum += diff * diff;
    }
    if (pixelChanged) perturbedPixels += 1;
    absSum += pixelDeltaSum;
    totalEnergy += pixelDeltaSum;
    if (edgeMap[i] >= 0.25) edgeEnergy += pixelDeltaSum;

    const aX = original[o + 3] / 255;
    const aY = modified[o + 3] / 255;
    const lx = (0.299 * original[o] + 0.587 * original[o + 1] + 0.114 * original[o + 2]) * aX;
    const ly = (0.299 * modified[o] + 0.587 * modified[o + 1] + 0.114 * modified[o + 2]) * aY;
    lumX[i] = lx;
    lumY[i] = ly;
    meanX += lx;
    meanY += ly;
  }

  const channels = Math.max(1, pixelCount * 3);
  const mse = mseSum / channels;
  const rawPsnrDb = mse <= 1e-12 ? 99.9 : 10 * Math.log10((255 * 255) / mse);
  meanX /= Math.max(1, pixelCount);
  meanY /= Math.max(1, pixelCount);

  let varX = 0;
  let varY = 0;
  let covXY = 0;
  for (let i = 0; i < pixelCount; i += 1) {
    const dx = lumX[i] - meanX;
    const dy = lumY[i] - meanY;
    varX += dx * dx;
    varY += dy * dy;
    covXY += dx * dy;
  }
  const denom = Math.max(1, pixelCount - 1);
  const c1 = (0.01 * 255) ** 2;
  const c2 = (0.03 * 255) ** 2;
  const ssimRaw =
    ((2 * meanX * meanY + c1) * (2 * (covXY / denom) + c2)) /
    ((meanX * meanX + meanY * meanY + c1) * (varX / denom + varY / denom + c2));

  return {
    rawPsnrDb,
    psnrDb: Number(rawPsnrDb.toFixed(2)),
    ssimApprox: Number(Math.min(1, Math.max(0, ssimRaw)).toFixed(4)),
    maxAbsDelta: maxAbs,
    meanAbsDelta: Number((absSum / channels).toFixed(3)),
    perturbedPixelRatio: Number((perturbedPixels / Math.max(1, pixelCount)).toFixed(4)),
    edgeFocusedRatio: totalEnergy > 0 ? Number((edgeEnergy / totalEnergy).toFixed(3)) : 0,
  };
}

/**
 * 옵트인 AI-Cloak 결정론적 고주파 엣지 섭동 엔진(SHA-256 CTR 스트림).
 * - 미옵트인, 잘못된 버퍼/설정, 0-변화 평탄 이미지, 품질 게이트 실패 시 모두 원본 픽셀을 반환한다.
 */
export function applyDeterministicAiCloakPerturbation(input: AiCloakPerturbationInput): AiCloakPerturbationResult {
  const buffer: RgbaImageBuffer = { pixels: input.pixels, width: input.width, height: input.height };
  if (!isValidRgbaBuffer(buffer)) {
    return {
      ok: false, status: "invalid-buffer", applied: false, outputPixels: new Uint8ClampedArray(0),
      psnrDb: 0, ssimApprox: 0, maxAbsDelta: 0, meanAbsDelta: 0, perturbedPixelRatio: 0, edgeFocusedRatio: 0,
      visualQualityPassed: false, softBindingDHashDistance: Number.POSITIVE_INFINITY,
      softBindingAHashDistance: Number.POSITIVE_INFINITY, honestCloakDisclosureKo: HONEST_AI_CLOAK_DISCLOSURE_KO,
      reasonKo: "RGBA 픽셀 버퍼 길이 또는 가로·세로 크기(최대 64 MP)가 유효하지 않아 작업을 중단했습니다.",
    };
  }

  const originalCopy = new Uint8ClampedArray(input.pixels);
  if (input.optInEnabled !== true) {
    return {
      ok: false, status: "opt-in-required", applied: false, outputPixels: originalCopy,
      psnrDb: 99.9, ssimApprox: 1, maxAbsDelta: 0, meanAbsDelta: 0, perturbedPixelRatio: 0, edgeFocusedRatio: 0,
      visualQualityPassed: true, softBindingDHashDistance: 0, softBindingAHashDistance: 0,
      honestCloakDisclosureKo: HONEST_AI_CLOAK_DISCLOSURE_KO,
      reasonKo: "AI-Cloak 방어 노이즈는 창작자의 명시적 옵트인(활성화) 이후에만 적용됩니다.",
    };
  }

  const maxDelta = input.maxDelta ?? 4;
  const edgePriority = input.edgePriority ?? 0.78;
  const minPsnrDb = input.minPsnrDb ?? 38;
  if (
    !Number.isFinite(maxDelta) || maxDelta < 1 || maxDelta > 6 ||
    !Number.isFinite(edgePriority) || edgePriority < 0 || edgePriority > 1 ||
    !Number.isFinite(minPsnrDb) || minPsnrDb < 38 || minPsnrDb > 70 ||
    input.seed.trim().length === 0
  ) {
    return {
      ok: false, status: "invalid-config", applied: false, outputPixels: originalCopy,
      psnrDb: 99.9, ssimApprox: 1, maxAbsDelta: 0, meanAbsDelta: 0, perturbedPixelRatio: 0, edgeFocusedRatio: 0,
      visualQualityPassed: false, softBindingDHashDistance: 0, softBindingAHashDistance: 0,
      honestCloakDisclosureKo: HONEST_AI_CLOAK_DISCLOSURE_KO,
      reasonKo: "AI-Cloak 파라미터가 안전 예산(maxDelta 1~6, PSNR >= 38dB, 시드 필수)을 벗어났습니다.",
    };
  }

  const origHashes = computePerceptualHashes(buffer);
  const edgeMap = computePremultipliedEdgeMap(input.pixels, input.width, input.height);
  const pixelCount = input.width * input.height;
  const rawDeltas = new Int8Array(pixelCount * 3);
  const ctr = createSha256CtrStream(input.seed);
  const maxDeltaInt = Math.floor(maxDelta);

  for (let y = 0; y < input.height; y += 1) {
    for (let x = 0; x < input.width; x += 1) {
      const idx = y * input.width + x;
      // 완전 투명 픽셀(alpha === 0)에는 불필요한 RGB 노이즈를 주입하지 않음
      if (input.pixels[idx * 4 + 3] === 0) continue;
      const edgeWeight = edgeMap[idx];
      const baseScale = (1 - edgePriority) * 0.25 + edgePriority * Math.pow(edgeWeight, 0.7);
      const hfCarrier = (x + y) % 2 === 0 ? 1 : -1;
      for (let c = 0; c < 3; c += 1) {
        const sign = ctr.nextUnit() < 0.5 ? -hfCarrier : hfCarrier;
        const mag = Math.min(maxDeltaInt, Math.round(maxDelta * baseScale * (0.45 + 0.55 * ctr.nextUnit())));
        rawDeltas[idx * 3 + c] = sign * mag;
      }
    }
  }

  const lumX = new Float32Array(pixelCount);
  const lumY = new Float32Array(pixelCount);
  const working = new Uint8ClampedArray(input.pixels.length);
  let scale = 1.0;
  let metrics = measureFinalRgbQuality(input.pixels, originalCopy, edgeMap, lumX, lumY);
  let dHashDist = 0;
  let aHashDist = 0;

  for (let attempt = 0; attempt < 6; attempt += 1) {
    for (let i = 0; i < pixelCount; i += 1) {
      const o = i * 4;
      for (let c = 0; c < 3; c += 1) {
        const bounded = Math.max(-maxDeltaInt, Math.min(maxDeltaInt, Math.round(rawDeltas[i * 3 + c] * scale)));
        working[o + c] = Math.max(0, Math.min(255, input.pixels[o + c] + bounded));
      }
      working[o + 3] = input.pixels[o + 3];
    }
    metrics = measureFinalRgbQuality(input.pixels, working, edgeMap, lumX, lumY);
    const cloakHashes = computePerceptualHashes({ pixels: working, width: input.width, height: input.height });
    dHashDist = hammingDistanceHex64(origHashes.dHashHex64, cloakHashes.dHashHex64);
    aHashDist = hammingDistanceHex64(origHashes.aHashHex64, cloakHashes.aHashHex64);
    // 반올림 전 rawPsnrDb 기준으로 엄격 비교 + aHash/dHash 모두 <= 8 보존 확인
    if (
      metrics.rawPsnrDb >= minPsnrDb &&
      metrics.maxAbsDelta <= maxDelta &&
      dHashDist <= MAX_POST_CLOAK_HASH_DISTANCE &&
      aHashDist <= MAX_POST_CLOAK_HASH_DISTANCE
    ) {
      break;
    }
    scale *= 0.72;
  }

  // 0-변화 또는 미미한 변화 비율 시 거짓 성공 금지(no-op 실패 반환 + 원본 유지)
  if (metrics.maxAbsDelta === 0 || metrics.perturbedPixelRatio < MIN_PERTURBED_PIXEL_RATIO) {
    return {
      ok: false, status: "no-op", applied: false, outputPixels: originalCopy,
      psnrDb: 99.9, ssimApprox: 1, maxAbsDelta: 0, meanAbsDelta: 0,
      perturbedPixelRatio: metrics.perturbedPixelRatio, edgeFocusedRatio: 0,
      visualQualityPassed: false, softBindingDHashDistance: 0, softBindingAHashDistance: 0,
      honestCloakDisclosureKo: HONEST_AI_CLOAK_DISCLOSURE_KO,
      lowEntropyWarningKo: origHashes.lowEntropyWarningKo,
      reasonKo: "평탄·무텍스처 이미지이거나 강도가 너무 낮아 유효한 섭동 픽셀이 생성되지 않았습니다(no-op).",
    };
  }

  const qualityPassed =
    metrics.rawPsnrDb >= minPsnrDb &&
    metrics.maxAbsDelta <= maxDelta &&
    dHashDist <= MAX_POST_CLOAK_HASH_DISTANCE &&
    aHashDist <= MAX_POST_CLOAK_HASH_DISTANCE;

  if (!qualityPassed) {
    return {
      ok: false, status: "quality-gate-failed", applied: false, outputPixels: originalCopy,
      psnrDb: metrics.psnrDb, ssimApprox: metrics.ssimApprox, maxAbsDelta: metrics.maxAbsDelta,
      meanAbsDelta: metrics.meanAbsDelta, perturbedPixelRatio: metrics.perturbedPixelRatio,
      edgeFocusedRatio: metrics.edgeFocusedRatio, visualQualityPassed: false,
      softBindingDHashDistance: dHashDist, softBindingAHashDistance: aHashDist,
      honestCloakDisclosureKo: HONEST_AI_CLOAK_DISCLOSURE_KO,
      lowEntropyWarningKo: origHashes.lowEntropyWarningKo,
      reasonKo: `시각 품질 또는 Soft-Binding 보존 기준(PSNR >= ${minPsnrDb}dB, aHash/dHash <= 8)을 충족하지 못해 원본 픽셀을 유지했습니다.`,
    };
  }

  return {
    ok: true, status: "applied", applied: true, outputPixels: working,
    psnrDb: metrics.psnrDb, ssimApprox: metrics.ssimApprox, maxAbsDelta: metrics.maxAbsDelta,
    meanAbsDelta: metrics.meanAbsDelta, perturbedPixelRatio: metrics.perturbedPixelRatio,
    edgeFocusedRatio: metrics.edgeFocusedRatio, visualQualityPassed: true,
    softBindingDHashDistance: dHashDist, softBindingAHashDistance: aHashDist,
    honestCloakDisclosureKo: HONEST_AI_CLOAK_DISCLOSURE_KO,
    lowEntropyWarningKo: origHashes.lowEntropyWarningKo,
    reasonKo: `엣지 영역 우선 결정론적 섭동 적용 완료 (PSNR ${metrics.psnrDb} dB, L∞ ${metrics.maxAbsDelta}, dHash=${dHashDist}/aHash=${aHashDist}).`,
  };
}
