/**
 * P2P 자가 치유 머클 복구 프로토콜의 기본 암호화·트리·비트맵 프리미티브.
 *
 * - 도메인 분리 SHA-256 머클 리프(`0x00`) / 내부 노드(`0x01`)
 * - 엄격한 64자리 소문자 hex 검증 및 비-hex/홀수 길이 거부 `hexToBytes`
 * - 이진 머클 트리 구축 및 O(log N) 포함 증명 생성·검증
 * - 청크 분할·결합 및 피어 가용 청크 비트맵 인코딩·조회
 */

import {
  computeSha256Hex,
} from "../wasm64-wave158-opfs-wal-crash-recovery-and-quota-compactor";

export const SHA256_HEX_PATTERN = /^[0-9a-f]{64}$/;
export const MAX_SELF_HEALING_CHUNK_COUNT = 65_536;

export interface MerkleProofSibling {
  readonly position: "left" | "right";
  readonly hashHex: string;
}

export interface MerkleInclusionProof {
  readonly chunkIndex: number;
  readonly leafHashHex: string;
  readonly siblings: readonly MerkleProofSibling[];
  readonly rootHex: string;
}

export interface ChunkMerkleTree {
  readonly chunkCount: number;
  readonly chunkSizeBytes: number;
  readonly totalByteLength: number;
  readonly rootHex: string;
  readonly leafHashes: readonly string[];
  readonly levels: readonly (readonly string[])[];
}

export interface XorParityStripe {
  readonly stripeIndex: number;
  readonly dataChunkIndices: readonly number[];
  readonly originalChunkLengths: readonly number[];
  readonly stripeBlockByteLength: number;
  readonly parityBytes: Uint8Array;
  readonly paritySha256Hex: string;
}

export interface SelfHealingAssetManifest {
  readonly schema: "toonstudio.p2p-self-healing-merkle.v1";
  readonly assetId: string;
  readonly chunkSizeBytes: number;
  readonly totalByteLength: number;
  readonly chunkCount: number;
  readonly stripeDataChunks: number;
  readonly merkleRootHex: string;
  readonly leafHashes: readonly string[];
  readonly chunkLengths: readonly number[];
  readonly parityStripes: readonly XorParityStripe[];
}

export interface ChunkCorruptionDetection {
  readonly chunkIndex: number;
  readonly reason: "missing" | "length_mismatch" | "hash_mismatch";
  readonly expectedLeafHashHex: string;
  readonly actualLeafHashHex: string | null;
}

export interface LocalXorReconstructionResult {
  readonly ok: boolean;
  readonly stripeIndex: number;
  readonly chunkIndex: number;
  readonly recoveredBytes: Uint8Array | null;
  readonly verifiedLeafHashHex: string | null;
  readonly failureReason:
    | null
    | "chunk_not_in_stripe"
    | "parity_corrupted"
    | "multiple_corruptions_in_stripe"
    | "reconstructed_hash_mismatch";
}

export interface P2pRepairPeerCandidate {
  readonly peerId: string;
  readonly reputationScore: number;
  readonly latencyMs: number;
  readonly availableChunkBitmap: Uint8Array;
}

export interface RankedPeerCandidate {
  readonly peerId: string;
  readonly score: number;
  readonly reputationScore: number;
  readonly latencyMs: number;
}

export interface PeerRepairPlanEntry {
  readonly chunkIndex: number;
  readonly stripeIndex: number;
  readonly primaryPeerId: string | null;
  readonly rankedPeers: readonly RankedPeerCandidate[];
}

export interface PeerRepairTransferRecord {
  readonly chunkIndex: number;
  readonly peerId: string;
  readonly verifiedByMerkleProof: boolean;
}

export interface RejectedPeerChunkAttempt {
  readonly chunkIndex: number;
  readonly peerId: string;
  readonly reasonKo: string;
}

export type SelfHealingRepairStatus =
  | "healthy"
  | "repaired-locally"
  | "repaired-with-peers"
  | "partially-repaired"
  | "unrecoverable";

export interface SelfHealingRepairInput {
  readonly manifest: SelfHealingAssetManifest;
  readonly localChunks: readonly (Uint8Array | null | undefined)[];
  readonly peers?: readonly P2pRepairPeerCandidate[];
  readonly minPeerReputation?: number;
  readonly fetchChunkFromPeer?: (peerId: string, chunkIndex: number) => Uint8Array | null | undefined;
}

export interface SelfHealingRepairReport {
  readonly assetId: string;
  readonly status: SelfHealingRepairStatus;
  readonly manifestValidationErrorKo: string | null;
  readonly corruptedChunks: readonly ChunkCorruptionDetection[];
  readonly repairedLocallyIndices: readonly number[];
  readonly peerRepairPlan: readonly PeerRepairPlanEntry[];
  readonly repairedFromPeers: readonly PeerRepairTransferRecord[];
  readonly rejectedPeerAttempts: readonly RejectedPeerChunkAttempt[];
  readonly bannedPeerIds: readonly string[];
  readonly unresolvedChunkIndices: readonly number[];
  readonly healedChunks: readonly (Uint8Array | null)[];
  readonly expectedMerkleRootHex: string;
  readonly reverifiedMerkleRootHex: string | null;
  readonly merkleRootVerified: boolean;
  readonly summaryKo: string;
}

const LEAF_DOMAIN_TAG = 0x00;
const INTERNAL_DOMAIN_TAG = 0x01;
const DEFAULT_CHUNK_SIZE_BYTES = 4096;
const STRICT_EVEN_HEX_PATTERN = /^[0-9a-f]+$/i;

/** 값이 정확한 소문자 64자리 SHA-256 16진수 문자열인지 검사한다. */
export function isValidSha256Hex(value: unknown): value is string {
  return typeof value === "string" && SHA256_HEX_PATTERN.test(value);
}

/**
 * 16진수 문자열을 엄격하게 바이트 배열로 디코딩한다.
 * 빈 문자열·홀수 길이·비-hex 문자가 포함되면 0x00/절삭 없이 즉시 예외를 발생시킨다.
 */
export function hexToBytes(hex: string): Uint8Array {
  if (typeof hex !== "string" || hex.length === 0 || hex.length % 2 !== 0 || !STRICT_EVEN_HEX_PATTERN.test(hex)) {
    throw new RangeError(`유효하지 않은 16진수 문자열이에요(짝수 길이 hex 필요): "${String(hex).slice(0, 24)}"`);
  }
  const byteLen = hex.length / 2;
  const out = new Uint8Array(byteLen);
  for (let i = 0; i < byteLen; i += 1) {
    out[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

/** 도메인 태그 `0x00` + 청크 인덱스(4B BE) + 페이로드로 리프 SHA-256 해시를 계산한다. */
export function computeMerkleLeafHashHex(chunkIndex: number, chunkBytes: Uint8Array): string {
  const framed = new Uint8Array(5 + chunkBytes.length);
  framed[0] = LEAF_DOMAIN_TAG;
  const view = new DataView(framed.buffer, framed.byteOffset, framed.byteLength);
  view.setUint32(1, chunkIndex >>> 0, false);
  framed.set(chunkBytes, 5);
  return computeSha256Hex(framed);
}

/** 도메인 태그 `0x01` + 좌/우 32바이트 해시로 내부 머클 노드 SHA-256 해시를 계산한다. */
export function computeMerkleInternalHashHex(leftHashHex: string, rightHashHex: string): string {
  if (!isValidSha256Hex(leftHashHex) || !isValidSha256Hex(rightHashHex)) {
    throw new RangeError("내부 머클 노드 해시 입력은 소문자 64자리 SHA-256 hex여야 해요.");
  }
  const left = hexToBytes(leftHashHex);
  const right = hexToBytes(rightHashHex);
  const framed = new Uint8Array(1 + left.length + right.length);
  framed[0] = INTERNAL_DOMAIN_TAG;
  framed.set(left, 1);
  framed.set(right, 1 + left.length);
  return computeSha256Hex(framed);
}

/** 바이트 배열을 고정 크기 청크 배열로 분할한다. */
export function splitBytesIntoChunks(
  data: Uint8Array,
  chunkSizeBytes = DEFAULT_CHUNK_SIZE_BYTES,
): readonly Uint8Array[] {
  const safeSize = Math.max(16, Math.floor(chunkSizeBytes));
  if (data.length === 0) return [new Uint8Array(0)];
  const chunks: Uint8Array[] = [];
  for (let offset = 0; offset < data.length; offset += safeSize) {
    chunks.push(data.slice(offset, Math.min(data.length, offset + safeSize)));
  }
  return chunks;
}

/** 청크 배열을 원래 바이트 배열로 재결합한다. */
export function joinChunksToBytes(chunks: readonly Uint8Array[]): Uint8Array {
  let total = 0;
  for (let i = 0; i < chunks.length; i += 1) total += chunks[i]?.length ?? 0;
  const out = new Uint8Array(total);
  let offset = 0;
  for (let i = 0; i < chunks.length; i += 1) {
    const chunk = chunks[i];
    if (chunk === undefined) continue;
    out.set(chunk, offset);
    offset += chunk.length;
  }
  return out;
}

/** 청크 가용 비트맵을 생성한다. */
export function encodeChunkBitmap(
  chunkCount: number,
  availableChunkIndices: readonly number[],
): Uint8Array {
  const bitmap = new Uint8Array(Math.ceil(Math.max(0, chunkCount) / 8));
  for (let i = 0; i < availableChunkIndices.length; i += 1) {
    const idx = availableChunkIndices[i];
    if (idx === undefined || idx < 0 || idx >= chunkCount) continue;
    const byteIdx = idx >> 3;
    bitmap[byteIdx] = (bitmap[byteIdx] ?? 0) | (1 << (idx & 7));
  }
  return bitmap;
}

/** 비트맵에서 특정 청크의 보유 여부를 조회한다. */
export function hasChunkInBitmap(bitmap: Uint8Array, chunkIndex: number): boolean {
  if (chunkIndex < 0) return false;
  const byteIdx = chunkIndex >> 3;
  if (byteIdx >= bitmap.length) return false;
  return (((bitmap[byteIdx] ?? 0) >>> (chunkIndex & 7)) & 1) === 1;
}

/** 리프 해시 목록만으로 머클 루트와 전체 레벨을 재구축한다. */
export function buildMerkleLevelsFromLeafHashes(
  leafHashes: readonly string[],
): readonly (readonly string[])[] {
  if (leafHashes.length === 0) {
    throw new RangeError("리프 해시 목록이 비어 있어요.");
  }
  for (let i = 0; i < leafHashes.length; i += 1) {
    if (!isValidSha256Hex(leafHashes[i])) {
      throw new RangeError(`${String(i)}번 리프 해시가 유효한 64자리 SHA-256 hex가 아니에요.`);
    }
  }
  const levels: (readonly string[])[] = [[...leafHashes]];
  let current: readonly string[] = leafHashes;
  while (current.length > 1) {
    const next: string[] = [];
    for (let i = 0; i < current.length; i += 2) {
      const left = current[i] ?? "";
      const right = current[i + 1] ?? left;
      next.push(computeMerkleInternalHashHex(left, right));
    }
    levels.push(next);
    current = next;
  }
  return levels;
}

/** 청크 배열에서 이진 머클 트리를 구축한다. */
export function buildChunkMerkleTree(
  chunks: readonly Uint8Array[],
  chunkSizeBytes = DEFAULT_CHUNK_SIZE_BYTES,
): ChunkMerkleTree {
  if (chunks.length === 0) {
    throw new RangeError("머클 트리를 생성하려면 최소 1개 이상의 청크가 필요해요.");
  }
  const leafHashes: string[] = [];
  let totalByteLength = 0;
  for (let i = 0; i < chunks.length; i += 1) {
    const chunk = chunks[i] ?? new Uint8Array(0);
    totalByteLength += chunk.length;
    leafHashes.push(computeMerkleLeafHashHex(i, chunk));
  }
  const levels = buildMerkleLevelsFromLeafHashes(leafHashes);
  const rootLevel = levels[levels.length - 1] ?? [];
  return {
    chunkCount: chunks.length,
    chunkSizeBytes: Math.max(16, Math.floor(chunkSizeBytes)),
    totalByteLength,
    rootHex: rootLevel[0] ?? "",
    leafHashes,
    levels,
  };
}

/** 특정 청크 인덱스에 대한 머클 포함 증명(O(log N))을 생성한다. */
export function generateMerkleProof(
  levels: readonly (readonly string[])[],
  chunkIndex: number,
): MerkleInclusionProof {
  const leafLevel = levels[0];
  if (leafLevel === undefined || chunkIndex < 0 || chunkIndex >= leafLevel.length) {
    throw new RangeError(`청크 인덱스(${String(chunkIndex)})가 머클 트리 범위를 벗어났어요.`);
  }
  const siblings: MerkleProofSibling[] = [];
  let cursor = chunkIndex;
  for (let lv = 0; lv < levels.length - 1; lv += 1) {
    const row = levels[lv] ?? [];
    const isRight = cursor % 2 === 1;
    const siblingIdx = isRight ? cursor - 1 : Math.min(cursor + 1, row.length - 1);
    siblings.push({ position: isRight ? "left" : "right", hashHex: row[siblingIdx] ?? "" });
    cursor = Math.floor(cursor / 2);
  }
  const rootLevel = levels[levels.length - 1] ?? [];
  return {
    chunkIndex,
    leafHashHex: leafLevel[chunkIndex] ?? "",
    siblings,
    rootHex: rootLevel[0] ?? "",
  };
}

/** 청크 바이트가 주어진 머클 포함 증명과 기대 루트에 정확히 일치하는지 검증한다. */
export function verifyMerkleProof(
  chunkIndex: number,
  chunkBytes: Uint8Array,
  proof: MerkleInclusionProof,
  expectedRootHex: string,
): boolean {
  if (proof.chunkIndex !== chunkIndex) return false;
  if (!isValidSha256Hex(expectedRootHex) || !isValidSha256Hex(proof.leafHashHex) || !isValidSha256Hex(proof.rootHex)) {
    return false;
  }
  let hashHex = computeMerkleLeafHashHex(chunkIndex, chunkBytes);
  if (hashHex !== proof.leafHashHex) return false;
  for (let i = 0; i < proof.siblings.length; i += 1) {
    const sibling = proof.siblings[i];
    if (sibling === undefined || !isValidSha256Hex(sibling.hashHex)) return false;
    hashHex =
      sibling.position === "left"
        ? computeMerkleInternalHashHex(sibling.hashHex, hashHex)
        : computeMerkleInternalHashHex(hashHex, sibling.hashHex);
  }
  return hashHex === expectedRootHex && proof.rootHex === expectedRootHex;
}
