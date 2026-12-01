/**
 * C2PA 2.1 호환 Soft-Binding 매니페스트 서명/검증기 및 옵트인 AI-Cloak 창작자 보호 실드.
 *
 * - 로컬 환경에서는 X.509/HSM 서명으로 위장하지 않고 `hmac-local-attestation`으로 정직하게 표기한다.
 * - AI-Cloak 섭동은 창작자가 명시적으로 옵트인(`optInEnabled === true`)한 경우에만 실행한다.
 */

import {
  bytesToHex,
  constantTimeEqualHex,
  hmacSha256Hex,
  sha256Bytes,
  sha256Hex,
} from "./local-sha256-hmac";

export { bytesToHex, constantTimeEqualHex, hmacSha256Hex, sha256Bytes, sha256Hex };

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
}

function isValidRgbaBuffer(buffer: RgbaImageBuffer): boolean {
  return (
    Number.isInteger(buffer.width) &&
    Number.isInteger(buffer.height) &&
    buffer.width > 0 &&
    buffer.height > 0 &&
    buffer.width <= 16_384 &&
    buffer.height <= 16_384 &&
    buffer.pixels instanceof Uint8ClampedArray &&
    buffer.pixels.length === buffer.width * buffer.height * 4
  );
}

function downsampleLumaGrid(buffer: RgbaImageBuffer, targetW: number, targetH: number): Float64Array {
  const grid = new Float64Array(targetW * targetH);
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
          sum += 0.299 * buffer.pixels[o] + 0.587 * buffer.pixels[o + 1] + 0.114 * buffer.pixels[o + 2];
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

/** 64-bit aHash 및 dHash 지각 해시(Soft-Binding 지문)를 계산한다. */
export function computePerceptualHashes(buffer: RgbaImageBuffer): PerceptualSoftBindingHashes {
  if (!isValidRgbaBuffer(buffer)) {
    throw new RangeError("RGBA 버퍼 크기 또는 가로·세로 해상도가 올바르지 않습니다.");
  }

  const aGrid = downsampleLumaGrid(buffer, 8, 8);
  let mean = 0;
  for (let i = 0; i < 64; i += 1) mean += aGrid[i];
  mean /= 64;
  const aBits = Array.from({ length: 64 }, (_, i) => (aGrid[i] >= mean ? 1 : 0));

  const dGrid = downsampleLumaGrid(buffer, 9, 8);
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
  };
}

/** 16자리 64-bit 해시 간의 해밍 거리를 계산한다. */
export function hammingDistanceHex64(hexA: string, hexB: string): number {
  if (hexA.length !== 16 || hexB.length !== 16) return 64;
  let dist = 0;
  for (let i = 0; i < 16; i += 1) {
    const a = Number.parseInt(hexA[i], 16);
    const b = Number.parseInt(hexB[i], 16);
    if (Number.isNaN(a) || Number.isNaN(b)) return 64;
    let xor = a ^ b;
    while (xor > 0) {
      dist += xor & 1;
      xor >>>= 1;
    }
  }
  return dist;
}

export type C2paActionKind = "c2pa.created" | "c2pa.edited";

export interface C2paTrainingMiningEntry {
  readonly use: "notAllowed" | "allowed";
  readonly constraintInfoKo: string;
}

export interface C2paManifestAssertions {
  readonly "c2pa.actions": readonly {
    readonly action: C2paActionKind;
    readonly when: string;
    readonly softwareAgent: string;
    readonly creatorId: string;
    readonly creatorName: string;
  }[];
  readonly "c2pa.training-mining": {
    readonly entries: {
      readonly "c2pa.ai_training": C2paTrainingMiningEntry;
      readonly "c2pa.ai_generative_training": C2paTrainingMiningEntry;
      readonly "c2pa.data_mining": C2paTrainingMiningEntry;
      readonly "c2pa.ai_inference": C2paTrainingMiningEntry;
    };
  };
  readonly "toonstudio.rights-bom": {
    readonly episodeId: string;
    readonly episodeContentHashHex: string;
    readonly rightsBomHashHex: string;
  };
  readonly "c2pa.soft-binding"?: {
    readonly algorithm: "toonstudio-dhash-ahash-64";
    readonly aHashHex64: string;
    readonly dHashHex64: string;
    readonly imageWidth: number;
    readonly imageHeight: number;
  };
}

export interface C2paSoftBindingManifest {
  readonly specVersion: "2.1";
  readonly manifestId: string;
  readonly title: string;
  readonly signatureMode: "hmac-local-attestation";
  readonly honestDisclosureKo: string;
  readonly assertions: C2paManifestAssertions;
  readonly canonicalPayloadSha256Hex: string;
  readonly hmacSha256Hex: string;
}

export interface CreateC2paManifestInput {
  readonly episodeId: string;
  readonly title: string;
  readonly creatorId: string;
  readonly creatorName: string;
  readonly softwareAgent?: string;
  readonly actionType: C2paActionKind;
  readonly createdAtIso: string;
  readonly episodePayloadOrHash: string;
  readonly rightsBomPayloadOrHash: string;
  readonly allowAiTraining?: boolean;
  readonly imageBuffer?: RgbaImageBuffer;
  readonly localAttestationSecret: string;
}

export interface C2paVerificationResult {
  readonly valid: boolean;
  readonly signatureModeVerified: boolean;
  readonly payloadDigestMatched: boolean;
  readonly hmacMatched: boolean;
  readonly doNotTrainDeclared: boolean;
  readonly softBindingChecked: boolean;
  readonly softBindingMatched: boolean;
  readonly dHashDistance: number | null;
  readonly aHashDistance: number | null;
  readonly reasonsKo: readonly string[];
}

function normalizeSha256OrHash(value: string): string {
  const trimmed = value.trim().toLowerCase();
  return /^[0-9a-f]{64}$/.test(trimmed) ? trimmed : sha256Hex(value);
}

function canonicalizeJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map((item) => canonicalizeJson(item)).join(",")}]`;
  const record = value as Record<string, unknown>;
  const keys = Object.keys(record).filter((k) => record[k] !== undefined).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalizeJson(record[k])}`).join(",")}}`;
}

function buildManifestSigningPayload(
  manifest: Pick<C2paSoftBindingManifest, "specVersion" | "manifestId" | "title" | "signatureMode" | "assertions">,
): string {
  return canonicalizeJson({
    specVersion: manifest.specVersion,
    manifestId: manifest.manifestId,
    title: manifest.title,
    signatureMode: manifest.signatureMode,
    assertions: manifest.assertions,
  });
}

/** C2PA 2.1 호환 Soft-Binding 매니페스트와 로컬 HMAC-SHA256 무결성 증명을 생성한다. */
export function createC2paSoftBindingManifest(input: CreateC2paManifestInput): C2paSoftBindingManifest {
  if (input.localAttestationSecret.trim().length < 8) {
    throw new Error("로컬 무결성 서명 키는 최소 8자 이상이어야 합니다.");
  }

  const allowTraining = input.allowAiTraining === true;
  const trainingUse: "allowed" | "notAllowed" = allowTraining ? "allowed" : "notAllowed";
  const trainingNote = allowTraining
    ? "창작자가 명시적으로 학습 활용을 허용했습니다."
    : "창작자가 AI 학습·데이터 마이닝 금지(Do-Not-Train)를 선언했습니다.";

  const softBinding = input.imageBuffer ? computePerceptualHashes(input.imageBuffer) : undefined;
  const episodeContentHashHex = normalizeSha256OrHash(input.episodePayloadOrHash);
  const rightsBomHashHex = normalizeSha256OrHash(input.rightsBomPayloadOrHash);

  const assertions: C2paManifestAssertions = {
    "c2pa.actions": [
      {
        action: input.actionType,
        when: input.createdAtIso,
        softwareAgent: input.softwareAgent ?? "ToonStudio Local Authoring Runtime",
        creatorId: input.creatorId,
        creatorName: input.creatorName,
      },
    ],
    "c2pa.training-mining": {
      entries: {
        "c2pa.ai_training": { use: trainingUse, constraintInfoKo: trainingNote },
        "c2pa.ai_generative_training": { use: trainingUse, constraintInfoKo: trainingNote },
        "c2pa.data_mining": { use: trainingUse, constraintInfoKo: trainingNote },
        "c2pa.ai_inference": { use: trainingUse, constraintInfoKo: trainingNote },
      },
    },
    "toonstudio.rights-bom": { episodeId: input.episodeId, episodeContentHashHex, rightsBomHashHex },
    ...(softBinding
      ? {
          "c2pa.soft-binding": {
            algorithm: "toonstudio-dhash-ahash-64" as const,
            aHashHex64: softBinding.aHashHex64,
            dHashHex64: softBinding.dHashHex64,
            imageWidth: softBinding.width,
            imageHeight: softBinding.height,
          },
        }
      : {}),
  };

  const manifestId = `urn:uuid:toonstudio-c2pa-${sha256Hex(`${input.episodeId}|${episodeContentHashHex}|${input.createdAtIso}`).slice(0, 24)}`;
  const unsigned = {
    specVersion: "2.1" as const,
    manifestId,
    title: input.title,
    signatureMode: "hmac-local-attestation" as const,
    assertions,
  };
  const canonical = buildManifestSigningPayload(unsigned);

  return {
    ...unsigned,
    honestDisclosureKo:
      "브라우저 로컬 HMAC-SHA256 무결성 증명(hmac-local-attestation)입니다. 외부 인증기관(CA) X.509 또는 HSM 하드웨어 서명이 아닙니다.",
    canonicalPayloadSha256Hex: sha256Hex(canonical),
    hmacSha256Hex: hmacSha256Hex(input.localAttestationSecret, canonical),
  };
}

/** C2PA Soft-Binding 매니페스트 변조 여부와 이미지 지각 해시 연속성을 검증한다. */
export function verifyC2paSoftBindingManifest(
  manifest: C2paSoftBindingManifest,
  localAttestationSecret: string,
  options: { readonly currentImage?: RgbaImageBuffer; readonly maxHammingDistance?: number } = {},
): C2paVerificationResult {
  const reasonsKo: string[] = [];
  const signatureModeVerified = manifest.specVersion === "2.1" && manifest.signatureMode === "hmac-local-attestation";
  if (!signatureModeVerified) reasonsKo.push("지원되지 않는 C2PA 규격 버전 또는 서명 모드입니다.");

  const canonical = buildManifestSigningPayload(manifest);
  const payloadDigestMatched = constantTimeEqualHex(sha256Hex(canonical), manifest.canonicalPayloadSha256Hex);
  if (!payloadDigestMatched) reasonsKo.push("매니페스트 본문(assertions)의 SHA-256 해시가 일치하지 않아 변조가 감지되었습니다.");

  const recomputedHmac = localAttestationSecret.trim().length > 0 ? hmacSha256Hex(localAttestationSecret, canonical) : "";
  const hmacMatched = recomputedHmac.length === 64 && constantTimeEqualHex(recomputedHmac, manifest.hmacSha256Hex);
  if (!hmacMatched) reasonsKo.push("HMAC-SHA256 무결성 서명이 일치하지 않거나 검증 키가 다릅니다.");

  const entries = manifest.assertions["c2pa.training-mining"].entries;
  const doNotTrainDeclared =
    entries["c2pa.ai_training"].use === "notAllowed" &&
    entries["c2pa.ai_generative_training"].use === "notAllowed" &&
    entries["c2pa.data_mining"].use === "notAllowed";

  let softBindingChecked = false;
  let softBindingMatched = true;
  let dHashDistance: number | null = null;
  let aHashDistance: number | null = null;

  if (options.currentImage) {
    softBindingChecked = true;
    const binding = manifest.assertions["c2pa.soft-binding"];
    if (!binding) {
      softBindingMatched = false;
      reasonsKo.push("매니페스트에 Soft-Binding 지각 해시가 등록되어 있지 않습니다.");
    } else if (!isValidRgbaBuffer(options.currentImage)) {
      softBindingMatched = false;
      reasonsKo.push("비교 대상 이미지 버퍼 규격이 잘못되어 Soft-Binding 검증을 중단했습니다.");
    } else {
      const currentHashes = computePerceptualHashes(options.currentImage);
      const maxDist = options.maxHammingDistance ?? 8;
      dHashDistance = hammingDistanceHex64(binding.dHashHex64, currentHashes.dHashHex64);
      aHashDistance = hammingDistanceHex64(binding.aHashHex64, currentHashes.aHashHex64);
      softBindingMatched = dHashDistance <= maxDist && aHashDistance <= maxDist;
      if (!softBindingMatched) {
        reasonsKo.push(`이미지 지각 해시 거리가 허용치(${maxDist}비트)를 초과했습니다(dHash=${dHashDistance}, aHash=${aHashDistance}).`);
      }
    }
  }

  return {
    valid: signatureModeVerified && payloadDigestMatched && hmacMatched && softBindingMatched,
    signatureModeVerified,
    payloadDigestMatched,
    hmacMatched,
    doNotTrainDeclared,
    softBindingChecked,
    softBindingMatched,
    dHashDistance,
    aHashDistance,
    reasonsKo,
  };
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
  readonly status: "applied" | "opt-in-required" | "invalid-buffer" | "invalid-config";
  readonly applied: boolean;
  readonly outputPixels: Uint8ClampedArray;
  readonly psnrDb: number;
  readonly ssimApprox: number;
  readonly maxAbsDelta: number;
  readonly meanAbsDelta: number;
  readonly edgeFocusedRatio: number;
  readonly visualQualityPassed: boolean;
  readonly softBindingDHashDistance: number;
  readonly reasonKo: string;
}

function createSeededPrng(seed: string): () => number {
  const digest = sha256Bytes(`ai-cloak-prng|${seed}`);
  const view = new DataView(digest.buffer);
  let state = view.getUint32(0, false) ^ view.getUint32(4, false) ^ 0x9e3779b9;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function computeEdgeStrengthMap(pixels: Uint8ClampedArray, width: number, height: number): Float64Array {
  const pixelCount = width * height;
  const luma = new Float64Array(pixelCount);
  for (let i = 0; i < pixelCount; i += 1) {
    const o = i * 4;
    luma[i] = 0.299 * pixels[o] + 0.587 * pixels[o + 1] + 0.114 * pixels[o + 2];
  }
  const grad = new Float64Array(pixelCount);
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
  if (maxGrad > 1e-6) {
    for (let i = 0; i < pixelCount; i += 1) grad[i] /= maxGrad;
  }
  return grad;
}

function measureRgbQuality(original: Uint8ClampedArray, modified: Uint8ClampedArray) {
  const pixelCount = original.length / 4;
  let mseSum = 0;
  let absSum = 0;
  let maxAbs = 0;
  let meanX = 0;
  let meanY = 0;
  const lumX = new Float64Array(pixelCount);
  const lumY = new Float64Array(pixelCount);

  for (let i = 0; i < pixelCount; i += 1) {
    const o = i * 4;
    for (let c = 0; c < 3; c += 1) {
      const diff = Math.abs(modified[o + c] - original[o + c]);
      if (diff > maxAbs) maxAbs = diff;
      absSum += diff;
      mseSum += diff * diff;
    }
    const lx = 0.299 * original[o] + 0.587 * original[o + 1] + 0.114 * original[o + 2];
    const ly = 0.299 * modified[o] + 0.587 * modified[o + 1] + 0.114 * modified[o + 2];
    lumX[i] = lx;
    lumY[i] = ly;
    meanX += lx;
    meanY += ly;
  }

  const channels = Math.max(1, pixelCount * 3);
  const mse = mseSum / channels;
  const psnrDb = mse <= 1e-12 ? 99.9 : Number((10 * Math.log10((255 * 255) / mse)).toFixed(2));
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
  const ssimRaw = ((2 * meanX * meanY + c1) * (2 * (covXY / denom) + c2)) /
    ((meanX * meanX + meanY * meanY + c1) * (varX / denom + varY / denom + c2));

  return {
    psnrDb,
    ssimApprox: Number(Math.min(1, Math.max(0, ssimRaw)).toFixed(4)),
    maxAbsDelta: maxAbs,
    meanAbsDelta: Number((absSum / channels).toFixed(3)),
  };
}

/** 옵트인 AI-Cloak 고주파 엣지 우선 저지각 L∞(<=6, PSNR>=38dB) 결정론적 섭동 엔진. */
export function applyDeterministicAiCloakPerturbation(input: AiCloakPerturbationInput): AiCloakPerturbationResult {
  const buffer: RgbaImageBuffer = { pixels: input.pixels, width: input.width, height: input.height };
  if (!isValidRgbaBuffer(buffer)) {
    return {
      ok: false, status: "invalid-buffer", applied: false, outputPixels: new Uint8ClampedArray(0),
      psnrDb: 0, ssimApprox: 0, maxAbsDelta: 0, meanAbsDelta: 0, edgeFocusedRatio: 0,
      visualQualityPassed: false, softBindingDHashDistance: 64,
      reasonKo: "RGBA 픽셀 버퍼 길이 또는 가로·세로 크기가 유효하지 않아 작업을 중단했습니다.",
    };
  }

  const copy = new Uint8ClampedArray(input.pixels);
  if (input.optInEnabled !== true) {
    return {
      ok: false, status: "opt-in-required", applied: false, outputPixels: copy,
      psnrDb: 99.9, ssimApprox: 1, maxAbsDelta: 0, meanAbsDelta: 0, edgeFocusedRatio: 0,
      visualQualityPassed: true, softBindingDHashDistance: 0,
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
      ok: false, status: "invalid-config", applied: false, outputPixels: copy,
      psnrDb: 99.9, ssimApprox: 1, maxAbsDelta: 0, meanAbsDelta: 0, edgeFocusedRatio: 0,
      visualQualityPassed: false, softBindingDHashDistance: 0,
      reasonKo: "AI-Cloak 파라미터가 안전 예산(maxDelta 1~6, PSNR >= 38dB, 시드 필수)을 벗어났습니다.",
    };
  }

  const edgeMap = computeEdgeStrengthMap(input.pixels, input.width, input.height);
  const pixelCount = input.width * input.height;
  const rawDeltas = new Int8Array(pixelCount * 3);
  const prng = createSeededPrng(input.seed);

  let edgeDeltaEnergy = 0;
  let totalDeltaEnergy = 0;
  for (let y = 0; y < input.height; y += 1) {
    for (let x = 0; x < input.width; x += 1) {
      const idx = y * input.width + x;
      const edgeWeight = edgeMap[idx];
      const baseScale = (1 - edgePriority) * 0.25 + edgePriority * Math.pow(edgeWeight, 0.7);
      const hfCarrier = (x + y) % 2 === 0 ? 1 : -1;
      for (let c = 0; c < 3; c += 1) {
        const sign = prng() < 0.5 ? -hfCarrier : hfCarrier;
        const mag = Math.min(Math.floor(maxDelta), Math.round(maxDelta * baseScale * (0.45 + 0.55 * prng())));
        rawDeltas[idx * 3 + c] = sign * mag;
        totalDeltaEnergy += mag;
        if (edgeWeight >= 0.25) edgeDeltaEnergy += mag;
      }
    }
  }

  let scale = 1.0;
  let output = new Uint8ClampedArray(input.pixels);
  let metrics = measureRgbQuality(input.pixels, output);

  for (let attempt = 0; attempt < 6; attempt += 1) {
    output = new Uint8ClampedArray(input.pixels);
    for (let i = 0; i < pixelCount; i += 1) {
      const o = i * 4;
      for (let c = 0; c < 3; c += 1) {
        const bounded = Math.max(-Math.floor(maxDelta), Math.min(Math.floor(maxDelta), Math.round(rawDeltas[i * 3 + c] * scale)));
        output[o + c] = Math.max(0, Math.min(255, input.pixels[o + c] + bounded));
      }
      output[o + 3] = input.pixels[o + 3];
    }
    metrics = measureRgbQuality(input.pixels, output);
    if (metrics.psnrDb >= minPsnrDb && metrics.maxAbsDelta <= maxDelta) break;
    scale *= 0.72;
  }

  const origHashes = computePerceptualHashes(buffer);
  const cloakHashes = computePerceptualHashes({ pixels: output, width: input.width, height: input.height });
  const visualQualityPassed = metrics.psnrDb >= minPsnrDb && metrics.maxAbsDelta <= maxDelta;

  return {
    ok: visualQualityPassed,
    status: "applied",
    applied: true,
    outputPixels: output,
    psnrDb: metrics.psnrDb,
    ssimApprox: metrics.ssimApprox,
    maxAbsDelta: metrics.maxAbsDelta,
    meanAbsDelta: metrics.meanAbsDelta,
    edgeFocusedRatio: totalDeltaEnergy > 0 ? Number((edgeDeltaEnergy / totalDeltaEnergy).toFixed(3)) : 0,
    visualQualityPassed,
    softBindingDHashDistance: hammingDistanceHex64(origHashes.dHashHex64, cloakHashes.dHashHex64),
    reasonKo: visualQualityPassed
      ? `엣지 영역 우선 AI-Cloak 섭동 적용 완료 (PSNR ${metrics.psnrDb} dB, L∞ ${metrics.maxAbsDelta}).`
      : `시각 품질 하한(${minPsnrDb} dB)을 충족하지 못했습니다.`,
  };
}
