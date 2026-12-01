/**
 * 오프라인 P2P 버전 공유 및 분산 에셋 그리드용 자가 치유 머클 복구 프로토콜
 * (Self-Healing Merkle Chunk Repair).
 *
 * - XOR 패리티 스트라이프(N+1)로 단일 손상·유실 청크를 외부 서버 없이
 *   로컬에서 비트 단위 완벽 복구(`reconstructCorruptedChunk`)
 * - 다중 손상 시 평판·지연·가용 청크 비트맵·부하 분산 기반으로 정상 피어 후보를 스케줄링하고,
 *   수신 청크마다 머클 포함 증명을 교차 검증해 비잔틴(변조) 피어를 자동 배제한 뒤 전체 루트를 재검증
 */

import {
  computeSha256Hex,
} from "../wasm64-wave158-opfs-wal-crash-recovery-and-quota-compactor";
import {
  buildChunkMerkleTree,
  buildMerkleLevelsFromLeafHashes,
  computeMerkleInternalHashHex,
  computeMerkleLeafHashHex,
  encodeChunkBitmap,
  generateMerkleProof,
  hasChunkInBitmap,
  joinChunksToBytes,
  splitBytesIntoChunks,
  verifyMerkleProof,
  type ChunkCorruptionDetection,
  type ChunkMerkleTree,
  type LocalXorReconstructionResult,
  type MerkleInclusionProof,
  type MerkleProofSibling,
  type P2pRepairPeerCandidate,
  type PeerRepairPlanEntry,
  type PeerRepairTransferRecord,
  type RankedPeerCandidate,
  type RejectedPeerChunkAttempt,
  type SelfHealingAssetManifest,
  type SelfHealingRepairInput,
  type SelfHealingRepairReport,
  type SelfHealingRepairStatus,
  type XorParityStripe,
} from "./p2p-merkle-primitives";

export {
  buildChunkMerkleTree,
  buildMerkleLevelsFromLeafHashes,
  computeMerkleInternalHashHex,
  computeMerkleLeafHashHex,
  encodeChunkBitmap,
  generateMerkleProof,
  hasChunkInBitmap,
  joinChunksToBytes,
  splitBytesIntoChunks,
  verifyMerkleProof,
  type ChunkCorruptionDetection,
  type ChunkMerkleTree,
  type LocalXorReconstructionResult,
  type MerkleInclusionProof,
  type MerkleProofSibling,
  type P2pRepairPeerCandidate,
  type PeerRepairPlanEntry,
  type PeerRepairTransferRecord,
  type RankedPeerCandidate,
  type RejectedPeerChunkAttempt,
  type SelfHealingAssetManifest,
  type SelfHealingRepairInput,
  type SelfHealingRepairReport,
  type SelfHealingRepairStatus,
  type XorParityStripe,
};

const DEFAULT_CHUNK_SIZE_BYTES = 4096;
const DEFAULT_STRIPE_DATA_CHUNKS = 4;
const DEFAULT_MIN_PEER_REPUTATION = 0.2;

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, value));
}

function round4(value: number): number {
  if (!Number.isFinite(value)) return 0;
  const rounded = Math.round(value * 10_000) / 10_000;
  return Object.is(rounded, -0) ? 0 : rounded;
}

/**
 * 원본 바이트와 스트라이프 폭(N)으로부터 머클 루트 + N+1 XOR 패리티 스트라이프 매니페스트를 생성한다.
 */
export function createSelfHealingAssetPackage(options: {
  readonly assetId: string;
  readonly data: Uint8Array;
  readonly chunkSizeBytes?: number;
  readonly stripeDataChunks?: number;
}): {
  readonly manifest: SelfHealingAssetManifest;
  readonly chunks: readonly Uint8Array[];
  readonly tree: ChunkMerkleTree;
} {
  const chunkSizeBytes = Math.max(16, Math.floor(options.chunkSizeBytes ?? DEFAULT_CHUNK_SIZE_BYTES));
  const stripeDataChunks = Math.max(2, Math.floor(options.stripeDataChunks ?? DEFAULT_STRIPE_DATA_CHUNKS));
  const chunks = splitBytesIntoChunks(options.data, chunkSizeBytes);
  const tree = buildChunkMerkleTree(chunks, chunkSizeBytes);
  const chunkLengths = chunks.map((c) => c.length);

  const parityStripes: XorParityStripe[] = [];
  for (let start = 0; start < chunks.length; start += stripeDataChunks) {
    const stripeIndex = parityStripes.length;
    const end = Math.min(chunks.length, start + stripeDataChunks);
    const dataChunkIndices: number[] = [];
    const originalChunkLengths: number[] = [];
    let maxLen = 0;

    for (let idx = start; idx < end; idx += 1) {
      const chunkLen = chunks[idx]?.length ?? 0;
      dataChunkIndices.push(idx);
      originalChunkLengths.push(chunkLen);
      if (chunkLen > maxLen) maxLen = chunkLen;
    }

    const parityBytes = new Uint8Array(maxLen);
    for (const chunkIdx of dataChunkIndices) {
      const chunk = chunks[chunkIdx];
      if (chunk === undefined) continue;
      for (let b = 0; b < chunk.length; b += 1) {
        parityBytes[b] = (parityBytes[b] ?? 0) ^ (chunk[b] ?? 0);
      }
    }

    parityStripes.push({
      stripeIndex,
      dataChunkIndices,
      originalChunkLengths,
      stripeBlockByteLength: maxLen,
      parityBytes,
      paritySha256Hex: computeSha256Hex(parityBytes),
    });
  }

  return {
    manifest: {
      schema: "toonstudio.p2p-self-healing-merkle.v1",
      assetId: options.assetId,
      chunkSizeBytes,
      totalByteLength: options.data.length,
      chunkCount: chunks.length,
      stripeDataChunks,
      merkleRootHex: tree.rootHex,
      leafHashes: tree.leafHashes,
      chunkLengths,
      parityStripes,
    },
    chunks,
    tree,
  };
}

/** 로컬 청크 배열을 매니페스트 리프 해시·길이와 대조해 손상/누락 청크를 즉시 탐지한다. */
export function detectCorruptedChunks(
  localChunks: readonly (Uint8Array | null | undefined)[],
  manifest: SelfHealingAssetManifest,
): readonly ChunkCorruptionDetection[] {
  const detections: ChunkCorruptionDetection[] = [];
  for (let i = 0; i < manifest.chunkCount; i += 1) {
    const expectedHash = manifest.leafHashes[i] ?? "";
    const expectedLen = manifest.chunkLengths[i] ?? 0;
    const candidate = localChunks[i];
    if (candidate === null || candidate === undefined) {
      detections.push({ chunkIndex: i, reason: "missing", expectedLeafHashHex: expectedHash, actualLeafHashHex: null });
      continue;
    }
    const actualHash = computeMerkleLeafHashHex(i, candidate);
    if (candidate.length !== expectedLen) {
      detections.push({ chunkIndex: i, reason: "length_mismatch", expectedLeafHashHex: expectedHash, actualLeafHashHex: actualHash });
    } else if (actualHash !== expectedHash) {
      detections.push({ chunkIndex: i, reason: "hash_mismatch", expectedLeafHashHex: expectedHash, actualLeafHashHex: actualHash });
    }
  }
  return detections;
}

/**
 * XOR 패리티 스트라이프(N+1)를 이용해 단일 손상 청크를 외부 서버 없이 로컬에서 비트 단위로 완벽 복구한다.
 */
export function reconstructCorruptedChunk(
  corruptedChunkIndex: number,
  localChunks: readonly (Uint8Array | null | undefined)[],
  stripe: XorParityStripe,
  expectedLeafHashes: readonly string[],
): LocalXorReconstructionResult {
  const posInStripe = stripe.dataChunkIndices.indexOf(corruptedChunkIndex);
  if (posInStripe < 0) {
    return {
      ok: false,
      stripeIndex: stripe.stripeIndex,
      chunkIndex: corruptedChunkIndex,
      recoveredBytes: null,
      verifiedLeafHashHex: null,
      failureReason: "chunk_not_in_stripe",
    };
  }
  if (computeSha256Hex(stripe.parityBytes) !== stripe.paritySha256Hex) {
    return {
      ok: false,
      stripeIndex: stripe.stripeIndex,
      chunkIndex: corruptedChunkIndex,
      recoveredBytes: null,
      verifiedLeafHashHex: null,
      failureReason: "parity_corrupted",
    };
  }

  const reconstructed = new Uint8Array(stripe.stripeBlockByteLength);
  reconstructed.set(stripe.parityBytes, 0);

  for (let i = 0; i < stripe.dataChunkIndices.length; i += 1) {
    const siblingIdx = stripe.dataChunkIndices[i] ?? -1;
    if (siblingIdx === corruptedChunkIndex) continue;
    const siblingBytes = localChunks[siblingIdx];
    const siblingExpectedLen = stripe.originalChunkLengths[i] ?? 0;
    const siblingExpectedHash = expectedLeafHashes[siblingIdx] ?? "";
    if (
      siblingBytes === null ||
      siblingBytes === undefined ||
      siblingBytes.length !== siblingExpectedLen ||
      computeMerkleLeafHashHex(siblingIdx, siblingBytes) !== siblingExpectedHash
    ) {
      return {
        ok: false,
        stripeIndex: stripe.stripeIndex,
        chunkIndex: corruptedChunkIndex,
        recoveredBytes: null,
        verifiedLeafHashHex: null,
        failureReason: "multiple_corruptions_in_stripe",
      };
    }
    for (let b = 0; b < siblingBytes.length; b += 1) {
      reconstructed[b] = (reconstructed[b] ?? 0) ^ (siblingBytes[b] ?? 0);
    }
  }

  const trimmed = reconstructed.slice(0, stripe.originalChunkLengths[posInStripe] ?? 0);
  const actualHash = computeMerkleLeafHashHex(corruptedChunkIndex, trimmed);
  if (actualHash !== (expectedLeafHashes[corruptedChunkIndex] ?? "")) {
    return {
      ok: false,
      stripeIndex: stripe.stripeIndex,
      chunkIndex: corruptedChunkIndex,
      recoveredBytes: null,
      verifiedLeafHashHex: actualHash,
      failureReason: "reconstructed_hash_mismatch",
    };
  }

  return {
    ok: true,
    stripeIndex: stripe.stripeIndex,
    chunkIndex: corruptedChunkIndex,
    recoveredBytes: trimmed,
    verifiedLeafHashHex: actualHash,
    failureReason: null,
  };
}

/**
 * 다중 손상으로 로컬 XOR 복구가 불가능한 청크들에 대해
 * 평판·지연·가용 청크 비트맵·부하 분산을 반영한 결정적 피어 복구 스케줄을 수립한다.
 */
export function schedulePeerChunkRepairs(
  unresolvedChunkIndices: readonly number[],
  stripeDataChunks: number,
  peers: readonly P2pRepairPeerCandidate[],
  minPeerReputation = DEFAULT_MIN_PEER_REPUTATION,
): readonly PeerRepairPlanEntry[] {
  const assignedLoad = new Map<string, number>();
  const sortedChunks = [...unresolvedChunkIndices].sort((a, b) => a - b);
  const plan: PeerRepairPlanEntry[] = [];

  for (const chunkIndex of sortedChunks) {
    const stripeIndex = Math.floor(chunkIndex / Math.max(2, stripeDataChunks));
    const eligible: RankedPeerCandidate[] = [];

    for (const peer of peers) {
      const rep = clamp(peer.reputationScore, 0, 1);
      if (rep < minPeerReputation || !hasChunkInBitmap(peer.availableChunkBitmap, chunkIndex)) continue;
      const latency = Math.max(0, Number.isFinite(peer.latencyMs) ? peer.latencyMs : 9999);
      const load = assignedLoad.get(peer.peerId) ?? 0;
      const score = round4((rep * 0.65 + (1 / (1 + latency / 100)) * 0.35) * (1 / (1 + load * 0.2)));
      eligible.push({ peerId: peer.peerId, score, reputationScore: round4(rep), latencyMs: latency });
    }

    eligible.sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      if (a.latencyMs !== b.latencyMs) return a.latencyMs - b.latencyMs;
      return a.peerId < b.peerId ? -1 : a.peerId > b.peerId ? 1 : 0;
    });

    const primaryPeerId = eligible[0]?.peerId ?? null;
    if (primaryPeerId !== null) assignedLoad.set(primaryPeerId, (assignedLoad.get(primaryPeerId) ?? 0) + 1);
    plan.push({ chunkIndex, stripeIndex, primaryPeerId, rankedPeers: eligible });
  }

  return plan;
}

/**
 * 전체 자가 치유 머클 복구 파이프라인을 실행한다:
 * 1) 손상 탐지 → 2) 로컬 XOR 패리티 복구 → 3) 다중 손상 피어 스케줄링 & 머클 증명 검증 → 4) 전체 루트 재검증.
 */
export function runSelfHealingMerkleRepair(input: SelfHealingRepairInput): SelfHealingRepairReport {
  const { manifest } = input;
  const healedChunks: (Uint8Array | null)[] = Array.from({ length: manifest.chunkCount }, (_, i) => {
    const raw = input.localChunks[i];
    return raw !== null && raw !== undefined ? raw.slice() : null;
  });

  const corruptedChunks = detectCorruptedChunks(healedChunks, manifest);
  const merkleLevels = buildMerkleLevelsFromLeafHashes(manifest.leafHashes);
  const repairedLocallyIndices: number[] = [];
  const stillCorrupted: number[] = [];

  for (const fault of corruptedChunks) {
    const stripe = manifest.parityStripes[Math.floor(fault.chunkIndex / manifest.stripeDataChunks)];
    if (stripe !== undefined) {
      const localAttempt = reconstructCorruptedChunk(fault.chunkIndex, healedChunks, stripe, manifest.leafHashes);
      if (localAttempt.ok && localAttempt.recoveredBytes !== null) {
        const proof = generateMerkleProof(merkleLevels, fault.chunkIndex);
        if (verifyMerkleProof(fault.chunkIndex, localAttempt.recoveredBytes, proof, manifest.merkleRootHex)) {
          healedChunks[fault.chunkIndex] = localAttempt.recoveredBytes;
          repairedLocallyIndices.push(fault.chunkIndex);
          continue;
        }
      }
    }
    stillCorrupted.push(fault.chunkIndex);
  }

  const peerRepairPlan = schedulePeerChunkRepairs(
    stillCorrupted,
    manifest.stripeDataChunks,
    input.peers ?? [],
    input.minPeerReputation ?? DEFAULT_MIN_PEER_REPUTATION,
  );
  const repairedFromPeers: PeerRepairTransferRecord[] = [];
  const rejectedPeerAttempts: RejectedPeerChunkAttempt[] = [];
  const unresolvedChunkIndices: number[] = [];

  for (const entry of peerRepairPlan) {
    const proof = generateMerkleProof(merkleLevels, entry.chunkIndex);
    const expectedLen = manifest.chunkLengths[entry.chunkIndex] ?? 0;
    let recovered = false;

    if (input.fetchChunkFromPeer !== undefined) {
      for (const candidate of entry.rankedPeers) {
        const fetched = input.fetchChunkFromPeer(candidate.peerId, entry.chunkIndex);
        if (fetched === null || fetched === undefined) {
          rejectedPeerAttempts.push({
            chunkIndex: entry.chunkIndex,
            peerId: candidate.peerId,
            reasonKo: "피어가 요청 청크를 응답하지 못했어요.",
          });
          continue;
        }
        if (fetched.length !== expectedLen || !verifyMerkleProof(entry.chunkIndex, fetched, proof, manifest.merkleRootHex)) {
          rejectedPeerAttempts.push({
            chunkIndex: entry.chunkIndex,
            peerId: candidate.peerId,
            reasonKo: "수신 청크가 머클 포함 증명 검증에 실패해 변조 청크로 차단했어요.",
          });
          continue;
        }
        healedChunks[entry.chunkIndex] = fetched.slice();
        repairedFromPeers.push({ chunkIndex: entry.chunkIndex, peerId: candidate.peerId, verifiedByMerkleProof: true });
        recovered = true;
        break;
      }
    }

    if (!recovered) unresolvedChunkIndices.push(entry.chunkIndex);
  }

  let reverifiedMerkleRootHex: string | null = null;
  let merkleRootVerified = false;
  if (unresolvedChunkIndices.length === 0) {
    const completeChunks = healedChunks.filter((c): c is Uint8Array => c !== null);
    if (completeChunks.length === manifest.chunkCount) {
      const rebuilt = buildChunkMerkleTree(completeChunks, manifest.chunkSizeBytes);
      reverifiedMerkleRootHex = rebuilt.rootHex;
      merkleRootVerified = rebuilt.rootHex === manifest.merkleRootHex;
    }
  }

  let status: SelfHealingRepairStatus;
  if (corruptedChunks.length === 0 && merkleRootVerified) status = "healthy";
  else if (merkleRootVerified && repairedFromPeers.length === 0) status = "repaired-locally";
  else if (merkleRootVerified) status = "repaired-with-peers";
  else if (repairedLocallyIndices.length > 0 || repairedFromPeers.length > 0) status = "partially-repaired";
  else status = "unrecoverable";

  const summaryKo =
    `[${manifest.assetId}] 손상 ${String(corruptedChunks.length)}청크 탐지 · ` +
    `로컬 XOR 복구 ${String(repairedLocallyIndices.length)}건 · ` +
    `피어 복구 ${String(repairedFromPeers.length)}건(거부 ${String(rejectedPeerAttempts.length)}건) · ` +
    `머클 루트 재검증 ${merkleRootVerified ? "통과" : "미완료"}.`;

  return {
    assetId: manifest.assetId,
    status,
    corruptedChunks,
    repairedLocallyIndices,
    peerRepairPlan,
    repairedFromPeers,
    rejectedPeerAttempts,
    unresolvedChunkIndices,
    healedChunks,
    expectedMerkleRootHex: manifest.merkleRootHex,
    reverifiedMerkleRootHex,
    merkleRootVerified,
    summaryKo,
  };
}
