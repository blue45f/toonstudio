/**
 * 디자인 100% 보존 비가시 주파수 워터마크(8×8 DCT + QIM) 원본 인증 및 O2O 스캔 검증기.
 *
 * - RGBA 픽셀 버퍼의 청색 채널 8×8 블록 중주파수 DCT 계수에 QIM 방식으로 workId + editionId +
 *   96-bit HMAC-SHA-256 태그를 비가시 임베딩하고 RGB PSNR >= 42 dB를 강제 검증한다.
 * - PSNR 미달 시 픽셀 변경 없이 원본 사본을 반환하며, 64MP 초과·NaN·음수 입력을 차단한다.
 * - 오프라인 단행본·포스터·굿즈 스캔 시 정품 인증, 1회성 팬 리워드 발급(중복 스캔 리플레이 차단),
 *   채널별 유입 분석 집계를 수행한다.
 */

import { bytesToHex, constantTimeEqual, hmacSha256Bytes } from "./hmac-sha256-primitives";

export const MAX_STEGO_PIXELS = 64_000_000;
export const DEFAULT_MIN_PSNR_DB = 42;
export const STEGO_BLOCK_SIZE = 8;

const MAGIC_BYTE_0 = 0x54;
const MAGIC_BYTE_1 = 0x53;
const FORMAT_CODE = 0x01;
const HMAC_TAG_BYTES = 12;
const MAX_ID_BYTES = 28;
const QIM_STEP = 10;
const TEXT_ENCODER = new TextEncoder();
const TEXT_DECODER = new TextDecoder();

const MID_FREQ_SLOTS: readonly (readonly [number, number])[] = [
  [1, 3], [2, 2], [3, 1], [1, 4], [2, 3], [3, 2], [4, 1], [2, 4],
];

const DCT_MATRIX: readonly (readonly number[])[] = (() => {
  const rows: number[][] = [];
  for (let u = 0; u < 8; u += 1) {
    const alpha = u === 0 ? Math.SQRT1_2 / 2 : 0.5;
    const row: number[] = [];
    for (let x = 0; x < 8; x += 1) row.push(alpha * Math.cos(((2 * x + 1) * u * Math.PI) / 16));
    rows.push(row);
  }
  return rows;
})();

export type O2oPhysicalChannel = "print-book" | "poster" | "merchandise" | "exhibition-card";
export type O2oRewardStatus = "REWARD_ISSUED" | "REPLAY_BLOCKED" | "REJECTED_COUNTERFEIT";
export type InvisibleWatermarkEmbedErrorCode =
  | "INVALID_DIMENSIONS" | "IMAGE_TOO_LARGE_64MP" | "BUFFER_LENGTH_MISMATCH"
  | "INVALID_PAYLOAD" | "INSUFFICIENT_CAPACITY" | "PSNR_BELOW_THRESHOLD";
export type InvisibleWatermarkVerifyErrorCode =
  | "INVALID_DIMENSIONS" | "IMAGE_TOO_LARGE_64MP" | "BUFFER_LENGTH_MISMATCH"
  | "EMPTY_SIGNING_KEY" | "NO_WATERMARK_FOUND" | "CHECKSUM_MISMATCH" | "TAMPERED_OR_INVALID_SIGNATURE";

export const O2O_CHANNEL_LABELS_KO: Readonly<Record<O2oPhysicalChannel, string>> = {
  "print-book": "오프라인 단행본", poster: "프로모션 포스터",
  merchandise: "공식 굿즈·패키지", "exhibition-card": "전시·팝업 포토카드",
};

export interface InvisibleWatermarkEmbedInput {
  readonly width: number; readonly height: number; readonly rgba: Uint8ClampedArray;
  readonly workId: string; readonly editionId: string; readonly signingKey: string; readonly minPsnrDb?: number;
}

export type InvisibleWatermarkEmbedResult =
  | {
      readonly ok: true; readonly outputRgba: Uint8ClampedArray; readonly psnrDb: number;
      readonly workId: string; readonly editionId: string; readonly hmacTagHex: string;
      readonly payloadByteLength: number; readonly usedBlocks: number; readonly totalBlocks: number;
    }
  | {
      readonly ok: false; readonly reasonCode: InvisibleWatermarkEmbedErrorCode;
      readonly messageKo: string; readonly outputRgba: Uint8ClampedArray; readonly psnrDb: number;
    };

export type InvisibleWatermarkVerifyResult =
  | { readonly authentic: true; readonly workId: string; readonly editionId: string; readonly hmacTagHex: string; readonly messageKo: string }
  | { readonly authentic: false; readonly reasonCode: InvisibleWatermarkVerifyErrorCode; readonly messageKo: string };

export interface O2oScanAuditRecord {
  readonly scanId: string; readonly timestampMs: number; readonly channel: O2oPhysicalChannel;
  readonly authentic: boolean; readonly workId: string | null; readonly editionId: string | null;
  readonly rewardStatus: O2oRewardStatus; readonly rewardCode: string | null; readonly messageKo: string;
}

export interface O2oAuthenticityRegistry {
  readonly claimedEditionKeys: readonly string[]; readonly scanRecords: readonly O2oScanAuditRecord[];
}

export interface O2oScanVerificationOutput {
  readonly authentic: boolean; readonly rewardIssued: boolean; readonly rewardStatus: O2oRewardStatus;
  readonly rewardCode: string | null; readonly workId: string | null; readonly editionId: string | null;
  readonly messageKo: string; readonly updatedRegistry: O2oAuthenticityRegistry;
}

export interface O2oChannelFunnelBreakdown {
  readonly channel: O2oPhysicalChannel; readonly totalScans: number; readonly authenticScans: number;
  readonly rewardsIssued: number; readonly replayBlocked: number; readonly counterfeitRejected: number;
}

export interface O2oFunnelMetricsSummary {
  readonly totalScans: number; readonly authenticScans: number; readonly counterfeitRejected: number;
  readonly replayBlocked: number; readonly rewardsIssued: number; readonly uniqueVerifiedEditions: number;
  readonly authenticityRatePercent: number; readonly rewardConversionRatePercent: number;
  readonly byChannel: readonly O2oChannelFunnelBreakdown[];
}

function validateImageBuffer(
  width: number, height: number, rgba: Uint8ClampedArray,
): { readonly ok: true; readonly totalPixels: number } | { readonly ok: false; readonly code: "INVALID_DIMENSIONS" | "IMAGE_TOO_LARGE_64MP" | "BUFFER_LENGTH_MISMATCH"; readonly messageKo: string } {
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width < STEGO_BLOCK_SIZE || height < STEGO_BLOCK_SIZE) {
    return { ok: false, code: "INVALID_DIMENSIONS", messageKo: "이미지 가로·세로 크기는 8px 이상의 양의 정수여야 합니다." };
  }
  const totalPixels = width * height;
  if (!Number.isFinite(totalPixels) || totalPixels > MAX_STEGO_PIXELS) {
    return { ok: false, code: "IMAGE_TOO_LARGE_64MP", messageKo: "이미지 해상도가 안전 상한(64MP)을 초과해 처리를 차단했습니다." };
  }
  if (rgba.length !== totalPixels * 4) {
    return { ok: false, code: "BUFFER_LENGTH_MISMATCH", messageKo: "RGBA 픽셀 버퍼 길이가 가로×세로×4와 일치하지 않습니다." };
  }
  return { ok: true, totalPixels };
}

function computeCrc16Ccitt(bytes: Uint8Array, length: number): number {
  let crc = 0xffff;
  for (let i = 0; i < length; i += 1) {
    crc ^= bytes[i] << 8;
    for (let bit = 0; bit < 8; bit += 1) {
      crc = (crc & 0x8000) !== 0 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
    }
  }
  return crc;
}

function computeWatermarkHmacTag(workId: string, editionId: string, signingKey: string): Uint8Array {
  return hmacSha256Bytes(signingKey, `TS1|${workId}|${editionId}`).slice(0, HMAC_TAG_BYTES);
}

function buildPayloadBytes(workId: string, editionId: string, signingKey: string): { readonly payload: Uint8Array; readonly hmacTagHex: string } {
  const workBytes = TEXT_ENCODER.encode(workId);
  const editionBytes = TEXT_ENCODER.encode(editionId);
  const tagBytes = computeWatermarkHmacTag(workId, editionId, signingKey);
  const bodyLen = 5 + workBytes.length + editionBytes.length + HMAC_TAG_BYTES;
  const payload = new Uint8Array(bodyLen + 2);
  let cursor = 0;
  payload[cursor++] = MAGIC_BYTE_0;
  payload[cursor++] = MAGIC_BYTE_1;
  payload[cursor++] = FORMAT_CODE;
  payload[cursor++] = workBytes.length;
  payload.set(workBytes, cursor);
  cursor += workBytes.length;
  payload[cursor++] = editionBytes.length;
  payload.set(editionBytes, cursor);
  cursor += editionBytes.length;
  payload.set(tagBytes, cursor);
  cursor += HMAC_TAG_BYTES;
  const crc = computeCrc16Ccitt(payload, bodyLen);
  payload[cursor++] = (crc >>> 8) & 0xff;
  payload[cursor] = crc & 0xff;
  return { payload, hmacTagHex: bytesToHex(tagBytes) };
}

function forwardDct8x8(block: Float64Array): Float64Array {
  const temp = new Float64Array(64);
  for (let y = 0; y < 8; y += 1) {
    const rowOff = y * 8;
    for (let v = 0; v < 8; v += 1) {
      const cv = DCT_MATRIX[v];
      let sum = 0;
      for (let x = 0; x < 8; x += 1) sum += block[rowOff + x] * cv[x];
      temp[rowOff + v] = sum;
    }
  }
  const out = new Float64Array(64);
  for (let u = 0; u < 8; u += 1) {
    const cu = DCT_MATRIX[u];
    const outRow = u * 8;
    for (let v = 0; v < 8; v += 1) {
      let sum = 0;
      for (let y = 0; y < 8; y += 1) sum += cu[y] * temp[y * 8 + v];
      out[outRow + v] = sum;
    }
  }
  return out;
}

function inverseDct8x8(coeffs: Float64Array): Float64Array {
  const temp = new Float64Array(64);
  for (let u = 0; u < 8; u += 1) {
    const rowOff = u * 8;
    for (let x = 0; x < 8; x += 1) {
      let sum = 0;
      for (let v = 0; v < 8; v += 1) sum += coeffs[rowOff + v] * DCT_MATRIX[v][x];
      temp[rowOff + x] = sum;
    }
  }
  const out = new Float64Array(64);
  for (let y = 0; y < 8; y += 1) {
    const outRow = y * 8;
    for (let x = 0; x < 8; x += 1) {
      let sum = 0;
      for (let u = 0; u < 8; u += 1) sum += DCT_MATRIX[u][y] * temp[u * 8 + x];
      out[outRow + x] = sum;
    }
  }
  return out;
}

function quantizeQim(value: number, bit: 0 | 1, preferPositiveBias: boolean): number {
  const half = QIM_STEP / 2;
  if (bit === 0) return Math.round(value / QIM_STEP) * QIM_STEP;
  if (Math.abs(value) < 1e-6) return preferPositiveBias ? half : -half;
  return Math.round((value - half) / QIM_STEP) * QIM_STEP + half;
}

function decodeQimBit(value: number): { readonly bit: 0 | 1; readonly margin: number } {
  const half = QIM_STEP / 2;
  const dist0 = Math.abs(value - Math.round(value / QIM_STEP) * QIM_STEP);
  const dist1 = Math.abs(value - (Math.round((value - half) / QIM_STEP) * QIM_STEP + half));
  return dist0 <= dist1 ? { bit: 0, margin: dist1 - dist0 } : { bit: 1, margin: dist0 - dist1 };
}

function readBlueBlock(rgba: Uint8ClampedArray, width: number, bx: number, by: number): Float64Array {
  const block = new Float64Array(64);
  const startX = bx * STEGO_BLOCK_SIZE;
  const startY = by * STEGO_BLOCK_SIZE;
  for (let y = 0; y < 8; y += 1) {
    const rowBase = (startY + y) * width + startX;
    for (let x = 0; x < 8; x += 1) block[y * 8 + x] = rgba[(rowBase + x) * 4 + 2];
  }
  return block;
}

function writeBlueBlock(rgba: Uint8ClampedArray, width: number, bx: number, by: number, block: Uint8ClampedArray): void {
  const startX = bx * STEGO_BLOCK_SIZE;
  const startY = by * STEGO_BLOCK_SIZE;
  for (let y = 0; y < 8; y += 1) {
    const rowBase = (startY + y) * width + startX;
    for (let x = 0; x < 8; x += 1) rgba[(rowBase + x) * 4 + 2] = block[y * 8 + x];
  }
}

function embedByteInBlock(sourceBlock: Float64Array, byteValue: number): Uint8ClampedArray {
  const working = new Float64Array(sourceBlock);
  let meanB = 0;
  for (let i = 0; i < 64; i += 1) meanB += working[i];
  const preferPositive = meanB / 64 < 128;

  const candidate = new Uint8ClampedArray(64);
  for (let pass = 0; pass < 4; pass += 1) {
    const coeffs = forwardDct8x8(working);
    for (let bitIndex = 0; bitIndex < 8; bitIndex += 1) {
      const bit = ((byteValue >>> (7 - bitIndex)) & 1) as 0 | 1;
      const [u, v] = MID_FREQ_SLOTS[bitIndex];
      coeffs[u * 8 + v] = quantizeQim(coeffs[u * 8 + v], bit, preferPositive);
    }
    const spatial = inverseDct8x8(coeffs);
    for (let i = 0; i < 64; i += 1) {
      const rounded = Math.round(spatial[i]);
      candidate[i] = rounded < 0 ? 0 : rounded > 255 ? 255 : rounded;
    }

    const checkBlock = new Float64Array(64);
    for (let i = 0; i < 64; i += 1) checkBlock[i] = candidate[i];
    const verifyCoeffs = forwardDct8x8(checkBlock);
    let allMatched = true;
    for (let bitIndex = 0; bitIndex < 8; bitIndex += 1) {
      const expectedBit = ((byteValue >>> (7 - bitIndex)) & 1) as 0 | 1;
      const [u, v] = MID_FREQ_SLOTS[bitIndex];
      const decoded = decodeQimBit(verifyCoeffs[u * 8 + v]);
      if (decoded.bit !== expectedBit || decoded.margin < 0.8) {
        allMatched = false;
        break;
      }
    }
    if (allMatched) return candidate;

    for (let i = 0; i < 64; i += 1) {
      if (working[i] < 4) working[i] = Math.min(4, working[i] + 1.5);
      else if (working[i] > 251) working[i] = Math.max(251, working[i] - 1.5);
      else working[i] = candidate[i];
    }
  }
  return candidate;
}

function extractByteFromBlock(rgba: Uint8ClampedArray, width: number, bx: number, by: number): number {
  const coeffs = forwardDct8x8(readBlueBlock(rgba, width, bx, by));
  let byteValue = 0;
  for (let bitIndex = 0; bitIndex < 8; bitIndex += 1) {
    const [u, v] = MID_FREQ_SLOTS[bitIndex];
    byteValue = (byteValue << 1) | decodeQimBit(coeffs[u * 8 + v]).bit;
  }
  return byteValue;
}

/** 두 RGBA 버퍼 간의 RGB PSNR(dB)을 정밀 계산한다. */
export function computeRgbPsnrDb(original: Uint8ClampedArray, modified: Uint8ClampedArray): number {
  if (original.length !== modified.length || original.length === 0) return 0;
  const pixelCount = original.length / 4;
  let squaredErrorSum = 0;
  for (let p = 0; p < pixelCount; p += 1) {
    const base = p * 4;
    const dr = original[base] - modified[base];
    const dg = original[base + 1] - modified[base + 1];
    const db = original[base + 2] - modified[base + 2];
    squaredErrorSum += dr * dr + dg * dg + db * db;
  }
  if (squaredErrorSum === 0) return 99.99;
  const mse = squaredErrorSum / (pixelCount * 3);
  return Math.round(10 * Math.log10((255 * 255) / mse) * 100) / 100;
}

/** 시각 품질 손상 없이(PSNR >= 42 dB 강제) 비가시 주파수 워터마크를 RGBA 버퍼에 삽입한다. */
export function embedInvisibleWatermarkRgba(input: InvisibleWatermarkEmbedInput): InvisibleWatermarkEmbedResult {
  const originalCopy = new Uint8ClampedArray(input.rgba);
  const dimCheck = validateImageBuffer(input.width, input.height, input.rgba);
  if (!dimCheck.ok) {
    return { ok: false, reasonCode: dimCheck.code, messageKo: dimCheck.messageKo, outputRgba: originalCopy, psnrDb: 99.99 };
  }

  const workId = input.workId.trim();
  const editionId = input.editionId.trim();
  const minPsnrDb = input.minPsnrDb ?? DEFAULT_MIN_PSNR_DB;
  if (
    !workId || !editionId || !input.signingKey.trim() ||
    TEXT_ENCODER.encode(workId).length > MAX_ID_BYTES ||
    TEXT_ENCODER.encode(editionId).length > MAX_ID_BYTES ||
    !Number.isFinite(minPsnrDb) || minPsnrDb <= 0
  ) {
    return {
      ok: false, reasonCode: "INVALID_PAYLOAD",
      messageKo: "작품 ID·에디션 ID(각 28바이트 이내), 서명 키, PSNR 기준값을 확인해 주세요.",
      outputRgba: originalCopy, psnrDb: 99.99,
    };
  }

  const blocksX = Math.floor(input.width / STEGO_BLOCK_SIZE);
  const blocksY = Math.floor(input.height / STEGO_BLOCK_SIZE);
  const totalBlocks = blocksX * blocksY;
  const { payload, hmacTagHex } = buildPayloadBytes(workId, editionId, input.signingKey);
  if (payload.length > totalBlocks) {
    return {
      ok: false, reasonCode: "INSUFFICIENT_CAPACITY",
      messageKo: `이미지 8×8 블록 수(${totalBlocks})가 워터마크 페이로드(${payload.length}바이트)보다 부족합니다.`,
      outputRgba: originalCopy, psnrDb: 99.99,
    };
  }

  const stegoRgba = new Uint8ClampedArray(input.rgba);
  for (let byteIndex = 0; byteIndex < payload.length; byteIndex += 1) {
    const bx = byteIndex % blocksX;
    const by = Math.floor(byteIndex / blocksX);
    writeBlueBlock(stegoRgba, input.width, bx, by, embedByteInBlock(readBlueBlock(stegoRgba, input.width, bx, by), payload[byteIndex]));
  }

  const psnrDb = computeRgbPsnrDb(input.rgba, stegoRgba);
  if (psnrDb < minPsnrDb) {
    return {
      ok: false, reasonCode: "PSNR_BELOW_THRESHOLD",
      messageKo: `산출된 시각 품질(${psnrDb.toFixed(2)} dB)이 최소 기준(${minPsnrDb} dB)에 미달해 원본을 그대로 유지했습니다.`,
      outputRgba: originalCopy, psnrDb,
    };
  }

  return {
    ok: true, outputRgba: stegoRgba, psnrDb, workId, editionId, hmacTagHex,
    payloadByteLength: payload.length, usedBlocks: payload.length, totalBlocks,
  };
}

/** RGBA 버퍼에서 비가시 워터마크를 추출하고 CRC-16 및 HMAC-SHA-256 위변조를 검증한다. */
export function extractAndVerifyInvisibleWatermark(params: {
  readonly width: number; readonly height: number; readonly rgba: Uint8ClampedArray; readonly signingKey: string;
}): InvisibleWatermarkVerifyResult {
  const { width, height, rgba, signingKey } = params;
  const dimCheck = validateImageBuffer(width, height, rgba);
  if (!dimCheck.ok) return { authentic: false, reasonCode: dimCheck.code, messageKo: dimCheck.messageKo };
  if (!signingKey.trim()) return { authentic: false, reasonCode: "EMPTY_SIGNING_KEY", messageKo: "정품 검증용 서명 키가 비어 있습니다." };

  const blocksX = Math.floor(width / STEGO_BLOCK_SIZE);
  const totalBlocks = blocksX * Math.floor(height / STEGO_BLOCK_SIZE);
  if (totalBlocks < 20) return { authentic: false, reasonCode: "NO_WATERMARK_FOUND", messageKo: "워터마크 헤더를 읽을 수 없는 크기입니다." };

  const readByteAt = (index: number): number => extractByteFromBlock(rgba, width, index % blocksX, Math.floor(index / blocksX));
  if (readByteAt(0) !== MAGIC_BYTE_0 || readByteAt(1) !== MAGIC_BYTE_1 || readByteAt(2) !== FORMAT_CODE) {
    return { authentic: false, reasonCode: "NO_WATERMARK_FOUND", messageKo: "유효한 비가시 원본 인증 워터마크가 감지되지 않았습니다." };
  }

  const workLen = readByteAt(3);
  if (workLen === 0 || workLen > MAX_ID_BYTES || 5 + workLen >= totalBlocks) {
    return { authentic: false, reasonCode: "NO_WATERMARK_FOUND", messageKo: "작품 ID 길이가 손상되어 인증을 중단했습니다." };
  }
  const editionLen = readByteAt(4 + workLen);
  const totalLen = 5 + workLen + editionLen + HMAC_TAG_BYTES + 2;
  if (editionLen === 0 || editionLen > MAX_ID_BYTES || totalLen > totalBlocks) {
    return { authentic: false, reasonCode: "NO_WATERMARK_FOUND", messageKo: "에디션 페이로드 구조가 손상되었습니다." };
  }

  const raw = new Uint8Array(totalLen);
  for (let i = 0; i < totalLen; i += 1) raw[i] = readByteAt(i);
  const bodyLen = totalLen - 2;
  if (computeCrc16Ccitt(raw, bodyLen) !== ((raw[bodyLen] << 8) | raw[bodyLen + 1])) {
    return { authentic: false, reasonCode: "CHECKSUM_MISMATCH", messageKo: "픽셀 위변조 또는 손상으로 체크섬 검증에 실패했습니다." };
  }

  const workId = TEXT_DECODER.decode(raw.slice(4, 4 + workLen));
  const editionStart = 5 + workLen;
  const editionId = TEXT_DECODER.decode(raw.slice(editionStart, editionStart + editionLen));
  const embeddedTagHex = bytesToHex(raw.slice(editionStart + editionLen, bodyLen));
  const expectedTagHex = bytesToHex(computeWatermarkHmacTag(workId, editionId, signingKey));
  if (!constantTimeEqual(embeddedTagHex, expectedTagHex)) {
    return { authentic: false, reasonCode: "TAMPERED_OR_INVALID_SIGNATURE", messageKo: "비가시 워터마크 HMAC 서명이 일치하지 않습니다. 위변조되었거나 비공식 복제물입니다." };
  }

  return { authentic: true, workId, editionId, hmacTagHex: embeddedTagHex, messageKo: `정품 인증 완료 · 작품 ${workId} / 에디션 ${editionId}` };
}

/** 오프라인 스캔 검증 + 1회성 팬 리워드 발급(중복 스캔 리플레이 차단)을 수행한다. */
export function verifyO2oPhysicalScan(params: {
  readonly registry: O2oAuthenticityRegistry; readonly width: number; readonly height: number;
  readonly rgba: Uint8ClampedArray; readonly signingKey: string;
  readonly channel: O2oPhysicalChannel; readonly timestampMs: number;
}): O2oScanVerificationOutput {
  const { registry, width, height, rgba, signingKey, channel, timestampMs } = params;
  const safeTime = Number.isFinite(timestampMs) && timestampMs >= 0 ? Math.trunc(timestampMs) : 0;
  const scanId = `SCAN-${(registry.scanRecords.length + 1).toString().padStart(4, "0")}`;
  const verify = extractAndVerifyInvisibleWatermark({ width, height, rgba, signingKey });

  if (!verify.authentic) {
    const record: O2oScanAuditRecord = {
      scanId, timestampMs: safeTime, channel, authentic: false, workId: null, editionId: null,
      rewardStatus: "REJECTED_COUNTERFEIT", rewardCode: null, messageKo: verify.messageKo,
    };
    return {
      authentic: false, rewardIssued: false, rewardStatus: "REJECTED_COUNTERFEIT", rewardCode: null,
      workId: null, editionId: null, messageKo: verify.messageKo,
      updatedRegistry: { claimedEditionKeys: registry.claimedEditionKeys, scanRecords: [...registry.scanRecords, record] },
    };
  }

  const editionKey = `${verify.workId}::${verify.editionId}`;
  if (registry.claimedEditionKeys.includes(editionKey)) {
    const messageKo = `정품(${verify.editionId})이지만 이미 1회성 팬 리워드가 발급되어 중복 수령을 차단했습니다.`;
    const record: O2oScanAuditRecord = {
      scanId, timestampMs: safeTime, channel, authentic: true, workId: verify.workId, editionId: verify.editionId,
      rewardStatus: "REPLAY_BLOCKED", rewardCode: null, messageKo,
    };
    return {
      authentic: true, rewardIssued: false, rewardStatus: "REPLAY_BLOCKED", rewardCode: null,
      workId: verify.workId, editionId: verify.editionId, messageKo,
      updatedRegistry: { claimedEditionKeys: registry.claimedEditionKeys, scanRecords: [...registry.scanRecords, record] },
    };
  }

  const rewardCode = `RWD-${verify.hmacTagHex.slice(0, 8).toUpperCase()}`;
  const messageKo = `오프라인 ${O2O_CHANNEL_LABELS_KO[channel]} 정품 인증 완료 · 1회성 팬 리워드(${rewardCode})를 발급했습니다.`;
  const record: O2oScanAuditRecord = {
    scanId, timestampMs: safeTime, channel, authentic: true, workId: verify.workId, editionId: verify.editionId,
    rewardStatus: "REWARD_ISSUED", rewardCode, messageKo,
  };
  return {
    authentic: true, rewardIssued: true, rewardStatus: "REWARD_ISSUED", rewardCode,
    workId: verify.workId, editionId: verify.editionId, messageKo,
    updatedRegistry: {
      claimedEditionKeys: [...registry.claimedEditionKeys, editionKey],
      scanRecords: [...registry.scanRecords, record],
    },
  };
}

/** O2O 오프라인 스캔 유입·정품률·리워드 전환 지표를 안전 집계한다(NaN·음수 방어). */
export function aggregateO2oFunnelMetrics(registry: O2oAuthenticityRegistry): O2oFunnelMetricsSummary {
  const channels: readonly O2oPhysicalChannel[] = ["print-book", "poster", "merchandise", "exhibition-card"];
  const channelMap = new Map<O2oPhysicalChannel, { total: number; authentic: number; rewards: number; replay: number; counterfeit: number }>(
    channels.map((ch) => [ch, { total: 0, authentic: 0, rewards: 0, replay: 0, counterfeit: 0 }]),
  );

  let totalScans = 0;
  let authenticScans = 0;
  let counterfeitRejected = 0;
  let replayBlocked = 0;
  let rewardsIssued = 0;
  const uniqueEditions = new Set<string>();

  for (const record of registry.scanRecords) {
    const bucket = channelMap.get(record.channel);
    if (!bucket) continue;
    totalScans += 1;
    bucket.total += 1;
    if (record.authentic) {
      authenticScans += 1;
      bucket.authentic += 1;
      if (record.workId && record.editionId) uniqueEditions.add(`${record.workId}::${record.editionId}`);
    }
    if (record.rewardStatus === "REWARD_ISSUED") { rewardsIssued += 1; bucket.rewards += 1; }
    else if (record.rewardStatus === "REPLAY_BLOCKED") { replayBlocked += 1; bucket.replay += 1; }
    else { counterfeitRejected += 1; bucket.counterfeit += 1; }
  }

  return {
    totalScans, authenticScans, counterfeitRejected, replayBlocked, rewardsIssued,
    uniqueVerifiedEditions: uniqueEditions.size,
    authenticityRatePercent: totalScans > 0 ? Math.round((authenticScans / totalScans) * 1000) / 10 : 0,
    rewardConversionRatePercent: authenticScans > 0 ? Math.round((rewardsIssued / authenticScans) * 1000) / 10 : 0,
    byChannel: channels.map((channel) => {
      const b = channelMap.get(channel) ?? { total: 0, authentic: 0, rewards: 0, replay: 0, counterfeit: 0 };
      return {
        channel, totalScans: b.total, authenticScans: b.authentic,
        rewardsIssued: b.rewards, replayBlocked: b.replay, counterfeitRejected: b.counterfeit,
      };
    }),
  };
}

/** UI·테스트용 결정론적 표지 아트워크 RGBA 픽셀 버퍼(기본 64×64)를 생성한다. */
export function createSampleCoverArtworkRgba(width = 64, height = 64): Uint8ClampedArray {
  const safeW = Math.max(STEGO_BLOCK_SIZE, Math.trunc(width));
  const safeH = Math.max(STEGO_BLOCK_SIZE, Math.trunc(height));
  const rgba = new Uint8ClampedArray(safeW * safeH * 4);
  for (let y = 0; y < safeH; y += 1) {
    for (let x = 0; x < safeW; x += 1) {
      const idx = (y * safeW + x) * 4;
      rgba[idx] = Math.max(0, Math.min(255, 180 + Math.round(40 * Math.sin(x * 0.14))));
      rgba[idx + 1] = Math.max(0, Math.min(255, 175 + Math.round(35 * Math.cos(y * 0.12))));
      rgba[idx + 2] = Math.max(0, Math.min(255, 155 + Math.round(45 * Math.sin((x + y) * 0.09))));
      rgba[idx + 3] = 255;
    }
  }
  return rgba;
}
