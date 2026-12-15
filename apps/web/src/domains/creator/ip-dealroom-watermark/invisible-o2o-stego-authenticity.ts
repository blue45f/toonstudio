/**
 * 디자인 100% 보존 비가시 주파수 워터마크 원본 인증 및 서버·원장 연동 O2O 스캔 검증기.
 */

import {
  STEGO_BLOCK_SIZE, buildKeyedBlockPermutation, buildKeyedSlotOrder, computeCrc16Ccitt,
  computeModifiedBlocksBluePsnrDb, computeRgPerceptualHashHex, computeRgbPsnrDb,
  embedByteInBlock, extractByteFromBlock, readBlueBlock, writeBlueBlock,
} from "./dct-qim-pixel-codec";
import {
  bytesToHex, constantTimeEqual, deriveDomainSigningKey,
  hasUnsafeIdentifierChars, hmacSha256Bytes, serializeCanonicalFields,
} from "./hmac-sha256-primitives";

export { STEGO_BLOCK_SIZE, computeModifiedBlocksBluePsnrDb, computeRgPerceptualHashHex, computeRgbPsnrDb };

export const MAX_STEGO_PIXELS = 64_000_000;
export const DEFAULT_MIN_PSNR_DB = 42;

const MAGIC_BYTE_0 = 0x54;
const MAGIC_BYTE_1 = 0x53;
const FORMAT_CODE = 0x02;
const HMAC_TAG_BYTES = 12;
const MAX_ID_BYTES = 28;
const TEXT_ENCODER = new TextEncoder();
const TEXT_DECODER = new TextDecoder();

export type O2oPhysicalChannel = "print-book" | "poster" | "merchandise" | "exhibition-card";
export type O2oRewardStatus = "REWARD_ISSUED" | "REPLAY_BLOCKED" | "REJECTED_COUNTERFEIT" | "UNREGISTERED_EDITION";
export type InvisibleWatermarkEmbedErrorCode =
  | "INVALID_DIMENSIONS" | "IMAGE_TOO_LARGE_64MP" | "BUFFER_LENGTH_MISMATCH"
  | "INVALID_PAYLOAD" | "INSUFFICIENT_CAPACITY" | "EMBED_VERIFY_FAILED" | "PSNR_BELOW_THRESHOLD";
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
      readonly worstBlockPsnrDb: number; readonly perceptualHashHex: string;
      readonly workId: string; readonly editionId: string; readonly hmacTagHex: string;
      readonly payloadByteLength: number; readonly usedBlocks: number; readonly totalBlocks: number;
    }
  | {
      readonly ok: false; readonly reasonCode: InvisibleWatermarkEmbedErrorCode;
      readonly messageKo: string; readonly outputRgba: Uint8ClampedArray;
      readonly psnrDb: number; readonly worstBlockPsnrDb: number;
    };

export type InvisibleWatermarkVerifyResult =
  | {
      readonly authentic: true; readonly workId: string; readonly editionId: string;
      readonly hmacTagHex: string; readonly perceptualHashHex: string; readonly messageKo: string;
    }
  | { readonly authentic: false; readonly reasonCode: InvisibleWatermarkVerifyErrorCode; readonly messageKo: string };

export interface O2oScanAuditRecord {
  readonly scanId: string; readonly timestampMs: number; readonly channel: O2oPhysicalChannel;
  readonly authentic: boolean; readonly workId: string | null; readonly editionId: string | null;
  readonly rewardStatus: O2oRewardStatus; readonly rewardCode: string | null; readonly messageKo: string;
}

export interface O2oAuthenticityRegistry {
  readonly claimAuthorityMode?: "server-ledger-required";
  readonly authorizedEditionCodes?: Readonly<Record<string, string>>;
  readonly claimedEditionKeys: readonly string[];
  readonly scanRecords: readonly O2oScanAuditRecord[];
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

export function buildO2oEditionClaimKey(workId: string, editionId: string): string {
  return serializeCanonicalFields(["o2o-claim-v1", workId.trim(), editionId.trim()]);
}

function validateImageBuffer(
  width: number, height: number, rgba: Uint8ClampedArray,
): { readonly ok: true; readonly totalPixels: number } | { readonly ok: false; readonly code: "INVALID_DIMENSIONS" | "IMAGE_TOO_LARGE_64MP" | "BUFFER_LENGTH_MISMATCH"; readonly messageKo: string } {
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width < STEGO_BLOCK_SIZE || height < STEGO_BLOCK_SIZE) {
    return { ok: false, code: "INVALID_DIMENSIONS", messageKo: "이미지 가로·세로 크기는 8px 이상의 양의 정수여야 합니다." };
  }
  const totalPixels = width * height;
  if (!Number.isSafeInteger(totalPixels) || totalPixels > MAX_STEGO_PIXELS) {
    return { ok: false, code: "IMAGE_TOO_LARGE_64MP", messageKo: "이미지 해상도가 안전 상한(64MP)을 초과해 처리를 차단했습니다." };
  }
  if (rgba.length !== totalPixels * 4) {
    return { ok: false, code: "BUFFER_LENGTH_MISMATCH", messageKo: "RGBA 픽셀 버퍼 길이가 가로×세로×4와 일치하지 않습니다." };
  }
  return { ok: true, totalPixels };
}

function computeWatermarkHmacTag(
  workId: string, editionId: string, perceptualHashHex: string, stegoKey: string,
): Uint8Array {
  return hmacSha256Bytes(
    stegoKey,
    serializeCanonicalFields(["stego-tag-v1", workId, editionId, perceptualHashHex]),
  ).slice(0, HMAC_TAG_BYTES);
}

function buildPayloadBytes(workId: string, editionId: string, perceptualHashHex: string, stegoKey: string): {
  readonly payload: Uint8Array; readonly hmacTagHex: string;
} {
  const workBytes = TEXT_ENCODER.encode(workId);
  const editionBytes = TEXT_ENCODER.encode(editionId);
  const tagBytes = computeWatermarkHmacTag(workId, editionId, perceptualHashHex, stegoKey);
  const bodyLen = 5 + workBytes.length + editionBytes.length + HMAC_TAG_BYTES;
  const payload = new Uint8Array(bodyLen + 2);
  let cursor = 0;
  payload[cursor++] = MAGIC_BYTE_0; payload[cursor++] = MAGIC_BYTE_1; payload[cursor++] = FORMAT_CODE;
  payload[cursor++] = workBytes.length; payload.set(workBytes, cursor); cursor += workBytes.length;
  payload[cursor++] = editionBytes.length; payload.set(editionBytes, cursor); cursor += editionBytes.length;
  payload.set(tagBytes, cursor); cursor += HMAC_TAG_BYTES;
  const crc = computeCrc16Ccitt(payload, bodyLen);
  payload[cursor++] = (crc >>> 8) & 0xff;
  payload[cursor] = crc & 0xff;
  return { payload, hmacTagHex: bytesToHex(tagBytes) };
}

/** 지각 해시 바인딩 + 키 순열 + 라운드트립 검증 + 비희석 PSNR(>= 42 dB) 강제 비가시 워터마크 삽입. */
export function embedInvisibleWatermarkRgba(input: InvisibleWatermarkEmbedInput): InvisibleWatermarkEmbedResult {
  const dimCheck = validateImageBuffer(input.width, input.height, input.rgba);
  if (!dimCheck.ok) {
    return { ok: false, reasonCode: dimCheck.code, messageKo: dimCheck.messageKo, outputRgba: input.rgba, psnrDb: 99.99, worstBlockPsnrDb: 99.99 };
  }

  const workId = typeof input.workId === "string" ? input.workId.trim() : "";
  const editionId = typeof input.editionId === "string" ? input.editionId.trim() : "";
  const requestedMinPsnr = input.minPsnrDb ?? DEFAULT_MIN_PSNR_DB;
  if (
    !workId || !editionId || !input.signingKey.trim() ||
    hasUnsafeIdentifierChars(workId) || hasUnsafeIdentifierChars(editionId) ||
    TEXT_ENCODER.encode(workId).length > MAX_ID_BYTES ||
    TEXT_ENCODER.encode(editionId).length > MAX_ID_BYTES || !Number.isFinite(requestedMinPsnr)
  ) {
    return {
      ok: false, reasonCode: "INVALID_PAYLOAD",
      messageKo: "작품 ID·에디션 ID(각 28바이트 이내, 구분자 금지), 서명 키, PSNR 기준값을 확인해 주세요.",
      outputRgba: input.rgba, psnrDb: 99.99, worstBlockPsnrDb: 99.99,
    };
  }

  const effectiveMinPsnrDb = Math.max(DEFAULT_MIN_PSNR_DB, requestedMinPsnr);
  const blocksX = Math.floor(input.width / STEGO_BLOCK_SIZE);
  const blocksY = Math.floor(input.height / STEGO_BLOCK_SIZE);
  const totalBlocks = blocksX * blocksY;
  const stegoKey = deriveDomainSigningKey(input.signingKey, "stego-v1");
  const perceptualHashHex = computeRgPerceptualHashHex(input.rgba, input.width, input.height);
  const { payload, hmacTagHex } = buildPayloadBytes(workId, editionId, perceptualHashHex, stegoKey);

  if (payload.length > totalBlocks) {
    return {
      ok: false, reasonCode: "INSUFFICIENT_CAPACITY",
      messageKo: `이미지 8×8 블록 수(${totalBlocks})가 워터마크 페이로드(${payload.length}바이트)보다 부족합니다.`,
      outputRgba: input.rgba, psnrDb: 99.99, worstBlockPsnrDb: 99.99,
    };
  }

  const blockOrder = buildKeyedBlockPermutation(stegoKey, blocksX, blocksY);
  const stegoRgba = new Uint8ClampedArray(input.rgba);
  const modifiedBlockIndices: number[] = [];

  for (let byteIndex = 0; byteIndex < payload.length; byteIndex += 1) {
    const blockIdx = blockOrder[byteIndex];
    const bx = blockIdx % blocksX; const by = Math.floor(blockIdx / blocksX);
    const slotOrder = buildKeyedSlotOrder(stegoKey, byteIndex);
    const embedded = embedByteInBlock(readBlueBlock(stegoRgba, input.width, bx, by), payload[byteIndex], slotOrder);
    if (!embedded.ok) {
      return {
        ok: false, reasonCode: "EMBED_VERIFY_FAILED",
        messageKo: "포화 영역 등의 영향으로 일부 블록의 비가시 비트 인코딩 검증에 실패해 원본을 그대로 유지했습니다.",
        outputRgba: input.rgba, psnrDb: 99.99, worstBlockPsnrDb: 99.99,
      };
    }
    writeBlueBlock(stegoRgba, input.width, bx, by, embedded.block);
    modifiedBlockIndices.push(blockIdx);
  }

  const { modifiedBlocksPsnrDb, worstBlockPsnrDb } = computeModifiedBlocksBluePsnrDb({
    original: input.rgba, modified: stegoRgba, width: input.width, blocksX, modifiedBlockIndices,
  });
  if (modifiedBlocksPsnrDb < effectiveMinPsnrDb || worstBlockPsnrDb < effectiveMinPsnrDb) {
    return {
      ok: false, reasonCode: "PSNR_BELOW_THRESHOLD",
      messageKo: `수정 블록 Blue PSNR(${modifiedBlocksPsnrDb.toFixed(2)} dB, 최악 ${worstBlockPsnrDb.toFixed(2)} dB)이 기준(${effectiveMinPsnrDb} dB)에 미달해 원본을 유지했습니다.`,
      outputRgba: input.rgba, psnrDb: modifiedBlocksPsnrDb, worstBlockPsnrDb,
    };
  }

  const roundTrip = extractAndVerifyInvisibleWatermark({ width: input.width, height: input.height, rgba: stegoRgba, signingKey: input.signingKey });
  if (!roundTrip.authentic || roundTrip.workId !== workId || roundTrip.editionId !== editionId) {
    return {
      ok: false, reasonCode: "EMBED_VERIFY_FAILED",
      messageKo: "삽입 직후 라운드트립 복원 검증에 실패해 원본을 그대로 반환했습니다.",
      outputRgba: input.rgba, psnrDb: modifiedBlocksPsnrDb, worstBlockPsnrDb,
    };
  }

  return {
    ok: true, outputRgba: stegoRgba, psnrDb: modifiedBlocksPsnrDb, worstBlockPsnrDb,
    perceptualHashHex, workId, editionId, hmacTagHex,
    payloadByteLength: payload.length, usedBlocks: payload.length, totalBlocks,
  };
}

/** 키 기반 순열 추출 + R·G 지각 해시 바인딩 + CRC-16 + HMAC-SHA-256 위변조·복사 공격을 검증한다. */
export function extractAndVerifyInvisibleWatermark(params: {
  readonly width: number; readonly height: number; readonly rgba: Uint8ClampedArray; readonly signingKey: string;
}): InvisibleWatermarkVerifyResult {
  const { width, height, rgba, signingKey } = params;
  const dimCheck = validateImageBuffer(width, height, rgba);
  if (!dimCheck.ok) return { authentic: false, reasonCode: dimCheck.code, messageKo: dimCheck.messageKo };
  if (!signingKey.trim()) return { authentic: false, reasonCode: "EMPTY_SIGNING_KEY", messageKo: "정품 검증용 서명 키가 비어 있습니다." };

  const blocksX = Math.floor(width / STEGO_BLOCK_SIZE);
  const blocksY = Math.floor(height / STEGO_BLOCK_SIZE);
  const totalBlocks = blocksX * blocksY;
  if (totalBlocks < 20) return { authentic: false, reasonCode: "NO_WATERMARK_FOUND", messageKo: "워터마크 헤더를 읽을 수 없는 크기입니다." };

  const stegoKey = deriveDomainSigningKey(signingKey, "stego-v1");
  const blockOrder = buildKeyedBlockPermutation(stegoKey, blocksX, blocksY);
  const readByteAt = (index: number): number => {
    const blockIdx = blockOrder[index];
    return extractByteFromBlock(rgba, width, blockIdx % blocksX, Math.floor(blockIdx / blocksX), buildKeyedSlotOrder(stegoKey, index));
  };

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
  const perceptualHashHex = computeRgPerceptualHashHex(rgba, width, height);
  const expectedTagHex = bytesToHex(computeWatermarkHmacTag(workId, editionId, perceptualHashHex, stegoKey));

  if (!constantTimeEqual(embeddedTagHex, expectedTagHex)) {
    return {
      authentic: false, reasonCode: "TAMPERED_OR_INVALID_SIGNATURE",
      messageKo: "이미지 지각 해시 바인딩 또는 HMAC 서명이 일치하지 않습니다. 복사·위변조 이미지입니다.",
    };
  }
  return {
    authentic: true, workId, editionId, hmacTagHex: embeddedTagHex, perceptualHashHex,
    messageKo: `정품 원본 바인딩 인증 완료 · 작품 ${workId} / 에디션 ${editionId}`,
  };
}

/** 오프라인 스캔 검증 + 서버/원장 측 1회성 팬 리워드 소비 상태 검증(중복 스캔 리플레이 차단)을 수행한다. */
export function verifyO2oPhysicalScan(params: {
  readonly registry: O2oAuthenticityRegistry; readonly width: number; readonly height: number;
  readonly rgba: Uint8ClampedArray; readonly signingKey: string;
  readonly channel: O2oPhysicalChannel; readonly timestampMs: number;
}): O2oScanVerificationOutput {
  const { registry, width, height, rgba, signingKey, channel, timestampMs } = params;
  const safeTime = Number.isSafeInteger(timestampMs) && timestampMs >= 0 ? timestampMs : 0;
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
      updatedRegistry: { ...registry, claimAuthorityMode: "server-ledger-required", scanRecords: [...registry.scanRecords, record] },
    };
  }

  const claimKey = buildO2oEditionClaimKey(verify.workId, verify.editionId);
  const serverCode = registry.authorizedEditionCodes?.[claimKey];
  if (registry.authorizedEditionCodes && !serverCode) {
    const messageKo = `서버·원장에 등록되지 않은 에디션(${verify.editionId})은 리워드를 발급할 수 없습니다.`;
    const record: O2oScanAuditRecord = {
      scanId, timestampMs: safeTime, channel, authentic: true, workId: verify.workId, editionId: verify.editionId,
      rewardStatus: "UNREGISTERED_EDITION", rewardCode: null, messageKo,
    };
    return {
      authentic: true, rewardIssued: false, rewardStatus: "UNREGISTERED_EDITION", rewardCode: null,
      workId: verify.workId, editionId: verify.editionId, messageKo,
      updatedRegistry: { ...registry, claimAuthorityMode: "server-ledger-required", scanRecords: [...registry.scanRecords, record] },
    };
  }

  if (registry.claimedEditionKeys.includes(claimKey)) {
    const messageKo = `정품(${verify.editionId})이지만 서버·원장 소비 상태상 이미 1회성 리워드가 수령되어 중복 발급을 차단했습니다.`;
    const record: O2oScanAuditRecord = {
      scanId, timestampMs: safeTime, channel, authentic: true, workId: verify.workId, editionId: verify.editionId,
      rewardStatus: "REPLAY_BLOCKED", rewardCode: null, messageKo,
    };
    return {
      authentic: true, rewardIssued: false, rewardStatus: "REPLAY_BLOCKED", rewardCode: null,
      workId: verify.workId, editionId: verify.editionId, messageKo,
      updatedRegistry: { ...registry, claimAuthorityMode: "server-ledger-required", scanRecords: [...registry.scanRecords, record] },
    };
  }

  const rewardCode = serverCode ?? `RWD-${verify.hmacTagHex.slice(0, 8).toUpperCase()}`;
  const messageKo = `오프라인 ${O2O_CHANNEL_LABELS_KO[channel]} 정품 인증 완료 · 서버·원장 기준 1회성 팬 리워드(${rewardCode})를 소비 발급했습니다.`;
  const record: O2oScanAuditRecord = {
    scanId, timestampMs: safeTime, channel, authentic: true, workId: verify.workId, editionId: verify.editionId,
    rewardStatus: "REWARD_ISSUED", rewardCode, messageKo,
  };
  return {
    authentic: true, rewardIssued: true, rewardStatus: "REWARD_ISSUED", rewardCode,
    workId: verify.workId, editionId: verify.editionId, messageKo,
    updatedRegistry: {
      ...registry, claimAuthorityMode: "server-ledger-required",
      claimedEditionKeys: [...registry.claimedEditionKeys, claimKey],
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

  let totalScans = 0; let authenticScans = 0; let counterfeitRejected = 0; let replayBlocked = 0; let rewardsIssued = 0;
  const uniqueEditions = new Set<string>();
  for (const record of registry.scanRecords) {
    const bucket = channelMap.get(record.channel);
    if (!bucket) continue;
    totalScans += 1; bucket.total += 1;
    if (record.authentic) {
      authenticScans += 1; bucket.authentic += 1;
      if (record.workId && record.editionId) uniqueEditions.add(buildO2oEditionClaimKey(record.workId, record.editionId));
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
      return { channel, totalScans: b.total, authenticScans: b.authentic, rewardsIssued: b.rewards, replayBlocked: b.replay, counterfeitRejected: b.counterfeit };
    }),
  };
}

/** UI·테스트용 결정론적 표지 아트워크 RGBA 픽셀 버퍼(기본 64×64)를 생성한다. */
export function createSampleCoverArtworkRgba(width = 64, height = 64, variantSeed = 0): Uint8ClampedArray {
  const safeW = Math.max(STEGO_BLOCK_SIZE, Math.trunc(width));
  const safeH = Math.max(STEGO_BLOCK_SIZE, Math.trunc(height));
  const rgba = new Uint8ClampedArray(safeW * safeH * 4);
  for (let y = 0; y < safeH; y += 1) {
    for (let x = 0; x < safeW; x += 1) {
      const idx = (y * safeW + x) * 4;
      rgba[idx] = Math.max(24, Math.min(230, 160 + Math.round(40 * Math.sin(x * 0.14 + variantSeed))));
      rgba[idx + 1] = Math.max(24, Math.min(230, 155 + Math.round(35 * Math.cos(y * 0.12 - variantSeed))));
      rgba[idx + 2] = Math.max(24, Math.min(230, 145 + Math.round(40 * Math.sin((x + y) * 0.09 + variantSeed))));
      rgba[idx + 3] = 255;
    }
  }
  return rgba;
}
