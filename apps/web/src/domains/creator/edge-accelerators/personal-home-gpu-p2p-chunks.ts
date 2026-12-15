/**
 * 개인 홈 CPU+GPU P2P 원격 렌더 팜용 FastCDC 콘텐츠 정의 델타 청킹 및
 * 64KB `tiles` 청크 SHA-256 무결성·제어 채널 메타데이터 바인딩 검증기.
 */
import { computeSha256HexBytes } from "./personal-home-gpu-p2p-crypto";
import {
  HOME_P2P_DEFAULT_CHUNK_BYTES,
  HOME_P2P_MAX_CHUNKS_PER_JOB,
  HOME_P2P_MAX_CHUNK_BYTES,
  type FastCdcChunkEntry,
  type FastCdcDeltaPlan,
  type TileChunkReassemblyResult,
  type VerifiedTileChunk,
  type VerifiedTileChunkBundle,
} from "./personal-home-gpu-p2p-types";

const FASTCDC_GEAR_TABLE: Readonly<Uint32Array> = (() => {
  const table = new Uint32Array(256);
  let state = 0x9e3779b9;
  for (let i = 0; i < 256; i += 1) {
    state = (state + 0x9e3779b9) >>> 0;
    let z = state;
    z = Math.imul(z ^ (z >>> 16), 0x85ebca6b) >>> 0;
    z = Math.imul(z ^ (z >>> 13), 0xc2b2ae35) >>> 0;
    table[i] = (z ^ (z >>> 16)) >>> 0;
  }
  return table;
})();

function resolvePositiveBoundedInt(raw: number | undefined, fallback: number, min: number, max: number): number {
  const candidate = raw === undefined ? fallback : raw;
  if (!Number.isFinite(candidate)) throw new Error("청크 크기 옵션은 유한한 숫자여야 합니다.");
  return Math.min(max, Math.max(min, Math.floor(candidate)));
}

function cutFastCdcBoundaries(
  bytes: Uint8Array,
  minSize: number,
  avgSize: number,
  maxSize: number,
): Array<{ readonly offset: number; readonly length: number }> {
  if (bytes.byteLength === 0) return [];
  const boundaries: Array<{ readonly offset: number; readonly length: number }> = [];
  const mask = ((1 << Math.max(6, Math.round(Math.log2(avgSize)))) - 1) >>> 0;
  let offset = 0;

  while (offset < bytes.byteLength) {
    const remaining = bytes.byteLength - offset;
    if (remaining <= minSize) {
      boundaries.push({ offset, length: remaining });
      break;
    }
    const limit = Math.min(remaining, maxSize);
    let fingerprint = 0;
    let cut = limit;
    for (let pos = minSize; pos < limit; pos += 1) {
      fingerprint = ((fingerprint << 1) + FASTCDC_GEAR_TABLE[bytes[offset + pos]]) >>> 0;
      if ((fingerprint & mask) === 0) {
        cut = pos + 1;
        break;
      }
    }
    boundaries.push({ offset, length: cut });
    offset += cut;
  }
  return boundaries;
}

/** FastCDC 콘텐츠 정의 청킹으로 이전 타일 버퍼 대비 변경된 델타 청크만 추출한다(NaN 옵션 거부). */
export async function planFastCdcDeltaChunks(
  previousBytes: Uint8Array | null,
  currentBytes: Uint8Array,
  options: { readonly minChunkBytes?: number; readonly avgChunkBytes?: number; readonly maxChunkBytes?: number } = {},
): Promise<FastCdcDeltaPlan> {
  const minSize = resolvePositiveBoundedInt(options.minChunkBytes, 2048, 512, 16384);
  const avgSize = resolvePositiveBoundedInt(options.avgChunkBytes, 8192, minSize * 2, 32768);
  const maxSize = resolvePositiveBoundedInt(options.maxChunkBytes, 32768, avgSize * 2, HOME_P2P_MAX_CHUNK_BYTES);

  const previousHashes = new Set<string>();
  if (previousBytes && previousBytes.byteLength > 0) {
    for (const seg of cutFastCdcBoundaries(previousBytes, minSize, avgSize, maxSize)) {
      previousHashes.add(await computeSha256HexBytes(previousBytes.subarray(seg.offset, seg.offset + seg.length)));
    }
  }

  const currentBounds = cutFastCdcBoundaries(currentBytes, minSize, avgSize, maxSize);
  const changedChunks: FastCdcChunkEntry[] = [];
  let reusedChunksCount = 0;
  let bytesToTransmit = 0;

  for (let index = 0; index < currentBounds.length; index += 1) {
    const seg = currentBounds[index];
    const slice = currentBytes.subarray(seg.offset, seg.offset + seg.length);
    const sha256Hex = await computeSha256HexBytes(slice);
    if (!previousHashes.has(sha256Hex)) {
      bytesToTransmit += seg.length;
      changedChunks.push({ index, offset: seg.offset, length: seg.length, sha256Hex, changed: true, bytes: slice });
    } else {
      reusedChunksCount += 1;
    }
  }

  const bytesSavedByDelta = Math.max(0, currentBytes.byteLength - bytesToTransmit);
  return {
    totalBytes: currentBytes.byteLength,
    totalChunks: currentBounds.length,
    changedChunks,
    reusedChunksCount,
    bytesToTransmit,
    bytesSavedByDelta,
    deltaSavingsPercent: currentBytes.byteLength > 0 ? Number(((bytesSavedByDelta / currentBytes.byteLength) * 100).toFixed(2)) : 0,
  };
}

/** 4K 타일 페이로드를 최대 64KB 청크로 분할하고 청크별·전체 SHA-256 체크섬을 부착한다(NaN 옵션 거부). */
export async function splitPayloadIntoVerifiedTileChunks(
  jobId: string,
  payload: Uint8Array,
  options: { readonly chunkSizeBytes?: number } = {},
): Promise<VerifiedTileChunkBundle> {
  if (!jobId.trim()) throw new Error("jobId는 비어 있을 수 없습니다.");
  const chunkSizeBytes = resolvePositiveBoundedInt(options.chunkSizeBytes, HOME_P2P_DEFAULT_CHUNK_BYTES, 1024, HOME_P2P_MAX_CHUNK_BYTES);
  const totalSha256Hex = await computeSha256HexBytes(payload);
  const totalChunks = Math.max(1, Math.ceil(payload.byteLength / chunkSizeBytes));
  if (totalChunks > HOME_P2P_MAX_CHUNKS_PER_JOB) {
    throw new Error(`단일 작업 청크 수(${totalChunks})가 상한(${HOME_P2P_MAX_CHUNKS_PER_JOB})을 초과했습니다.`);
  }
  const chunks: VerifiedTileChunk[] = [];
  for (let sequenceIndex = 0; sequenceIndex < totalChunks; sequenceIndex += 1) {
    const byteOffset = sequenceIndex * chunkSizeBytes;
    const slice = payload.subarray(byteOffset, Math.min(payload.byteLength, byteOffset + chunkSizeBytes));
    chunks.push({
      jobId: jobId.trim(),
      sequenceIndex,
      totalChunks,
      byteOffset,
      byteLength: slice.byteLength,
      chunkSha256Hex: await computeSha256HexBytes(slice),
      payload: slice.slice(),
    });
  }
  return { jobId: jobId.trim(), totalBytes: payload.byteLength, totalSha256Hex, chunkSizeBytes, chunks };
}

/**
 * 인증된 제어 채널의 기대 메타데이터(`expectedJobId`, `expectedTotalChunks`, `expectedTotalSha256Hex`)에
 * 바인딩해 64KB 청크의 jobId·시퀀스 범위·중복·byteOffset 연속성·SHA-256 무결성을 전수 검증·재조립한다.
 */
export async function verifyAndReassembleTileChunks(input: {
  readonly chunks: readonly VerifiedTileChunk[];
  readonly expectedJobId: string;
  readonly expectedTotalChunks: number;
  readonly expectedTotalSha256Hex: string;
}): Promise<TileChunkReassemblyResult> {
  const { chunks, expectedJobId, expectedTotalChunks, expectedTotalSha256Hex } = input;
  if (!expectedJobId.trim() || !Number.isSafeInteger(expectedTotalChunks) || expectedTotalChunks < 1 || expectedTotalChunks > HOME_P2P_MAX_CHUNKS_PER_JOB) {
    return {
      ok: false,
      payload: null,
      computedTotalSha256Hex: null,
      corruptedChunkIndexes: [],
      missingChunkIndexes: [],
      reason: `유효하지 않은 기대 작업 메타데이터(expectedTotalChunks=${String(expectedTotalChunks)})입니다.`,
    };
  }
  if (chunks.length === 0) {
    return {
      ok: false,
      payload: null,
      computedTotalSha256Hex: null,
      corruptedChunkIndexes: [],
      missingChunkIndexes: [0],
      reason: "수신된 타일 청크가 비어 있습니다.",
    };
  }

  const byIndex = new Map<number, VerifiedTileChunk>();
  const corruptedChunkIndexes: number[] = [];

  for (const chunk of chunks) {
    const seq = chunk.sequenceIndex;
    const invalidRange = !Number.isSafeInteger(seq) || seq < 0 || seq >= expectedTotalChunks;
    const invalidMeta =
      chunk.jobId !== expectedJobId
      || chunk.totalChunks !== expectedTotalChunks
      || chunk.byteLength !== chunk.payload.byteLength
      || !Number.isSafeInteger(chunk.byteOffset)
      || chunk.byteOffset < 0
      || byIndex.has(seq);

    if (invalidRange || invalidMeta) {
      corruptedChunkIndexes.push(Number.isSafeInteger(seq) ? seq : -1);
      continue;
    }
    if ((await computeSha256HexBytes(chunk.payload)) !== chunk.chunkSha256Hex) {
      corruptedChunkIndexes.push(seq);
      continue;
    }
    byIndex.set(seq, chunk);
  }

  const missingChunkIndexes: number[] = [];
  for (let i = 0; i < expectedTotalChunks; i += 1) {
    if (!byIndex.has(i) && !corruptedChunkIndexes.includes(i)) missingChunkIndexes.push(i);
  }
  if (corruptedChunkIndexes.length > 0 || missingChunkIndexes.length > 0) {
    return {
      ok: false,
      payload: null,
      computedTotalSha256Hex: null,
      corruptedChunkIndexes,
      missingChunkIndexes,
      reason: `타일 청크 바인딩/무결성 검증 실패(손상·중복=${corruptedChunkIndexes.length}건, 누락=${missingChunkIndexes.length}건).`,
    };
  }

  let expectedOffset = 0;
  for (let i = 0; i < expectedTotalChunks; i += 1) {
    const part = byIndex.get(i)!;
    if (part.byteOffset !== expectedOffset) {
      return {
        ok: false,
        payload: null,
        computedTotalSha256Hex: null,
        corruptedChunkIndexes: [i],
        missingChunkIndexes: [],
        reason: `청크 #${i}의 byteOffset(${part.byteOffset})이 연속 오프셋(${expectedOffset})과 불일치합니다.`,
      };
    }
    expectedOffset += part.byteLength;
  }

  const reassembled = new Uint8Array(expectedOffset);
  for (let i = 0; i < expectedTotalChunks; i += 1) {
    const part = byIndex.get(i)!;
    reassembled.set(part.payload, part.byteOffset);
  }

  const computedTotalSha256Hex = await computeSha256HexBytes(reassembled);
  if (computedTotalSha256Hex !== expectedTotalSha256Hex) {
    return {
      ok: false,
      payload: null,
      computedTotalSha256Hex,
      corruptedChunkIndexes: [],
      missingChunkIndexes: [],
      reason: "재조립된 전체 타일 페이로드의 SHA-256 체크섬이 기대값과 일치하지 않습니다.",
    };
  }
  return { ok: true, payload: reassembled, computedTotalSha256Hex, corruptedChunkIndexes: [], missingChunkIndexes: [], reason: null };
}
