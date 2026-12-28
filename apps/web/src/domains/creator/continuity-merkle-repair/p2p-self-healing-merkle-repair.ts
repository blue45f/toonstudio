/**
 * 오프라인 P2P 버전 공유 및 분산 에셋 그리드용 자가 치유 머클 복구 프로토콜
 * (Self-Healing Merkle Chunk Repair).
 *
 * - 매니페스트 형상·64자리 SHA-256·패리티 길이·루트 일치 사전 검증(실패 시 크래시 없이 `unrecoverable`)
 * - XOR 패리티 스트라이프(N+1)로 단일 손상·유실 청크를 외부 서버 없이 로컬에서 비트 단위 완벽 복구
 * - 다중 손상 시 평판·지연·가용 청크 비트맵·부하 분산 기반으로 피어를 스케줄링하되,
 *   변조 응답 또는 예외 발생 피어는 즉시 `bannedPeers`에 격리해 후속 청크에서 배제
 * - 피어가 스트라이프의 1개 청크를 복구하면 즉시 같은 스트라이프의 남은 손상 청크에
 *   로컬 XOR 패리티 복구를 연쇄 재시도해 네트워크 왕복을 줄이고 완복구율을 높임
 */

import {
  computeSha256Hex,
} from "../wasm64/opfs-wal-crash-recovery-quota-compactor";
import {
  MAX_SELF_HEALING_CHUNK_COUNT,
  buildChunkMerkleTree,
  buildMerkleLevelsFromLeafHashes,
  computeMerkleLeafHashHex,
  generateMerkleProof,
  hasChunkInBitmap,
  isValidSha256Hex,
  splitBytesIntoChunks,
  verifyMerkleProof,
  type ChunkCorruptionDetection,
  type ChunkMerkleTree,
  type LocalXorReconstructionResult,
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
  MAX_SELF_HEALING_CHUNK_COUNT, SHA256_HEX_PATTERN, buildChunkMerkleTree, buildMerkleLevelsFromLeafHashes,
  computeMerkleInternalHashHex, computeMerkleLeafHashHex, encodeChunkBitmap, generateMerkleProof,
  hasChunkInBitmap, hexToBytes, isValidSha256Hex, joinChunksToBytes, splitBytesIntoChunks, verifyMerkleProof,
} from "./p2p-merkle-primitives";
export type {
  ChunkCorruptionDetection, ChunkMerkleTree, LocalXorReconstructionResult, MerkleInclusionProof,
  MerkleProofSibling, P2pRepairPeerCandidate, PeerRepairPlanEntry, PeerRepairTransferRecord,
  RankedPeerCandidate, RejectedPeerChunkAttempt, SelfHealingAssetManifest, SelfHealingRepairInput,
  SelfHealingRepairReport, SelfHealingRepairStatus, XorParityStripe,
} from "./p2p-merkle-primitives";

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

function resolveSafeMinReputation(value: number | undefined): number {
  return typeof value === "number" && Number.isFinite(value)
    ? clamp(value, 0, 1)
    : DEFAULT_MIN_PEER_REPUTATION;
}

/**
 * 자가 치유 매니페스트의 형상·경계·64-hex·패리티 크기·루트 일치 여부를 검증한다.
 */
export function validateSelfHealingManifest(
  manifest: SelfHealingAssetManifest,
): { readonly valid: true; readonly levels: readonly (readonly string[])[] } | { readonly valid: false; readonly reasonKo: string } {
  if (!manifest || typeof manifest !== "object") {
    return { valid: false, reasonKo: "매니페스트 객체가 비어 있어요." };
  }
  if (!Number.isInteger(manifest.chunkCount) || manifest.chunkCount < 1 || manifest.chunkCount > MAX_SELF_HEALING_CHUNK_COUNT) {
    return { valid: false, reasonKo: `chunkCount는 1..${String(MAX_SELF_HEALING_CHUNK_COUNT)} 정수여야 해요.` };
  }
  if (!Number.isInteger(manifest.chunkSizeBytes) || manifest.chunkSizeBytes < 16) {
    return { valid: false, reasonKo: "chunkSizeBytes는 16 이상의 정수여야 해요." };
  }
  if (!Array.isArray(manifest.leafHashes) || manifest.leafHashes.length !== manifest.chunkCount) {
    return { valid: false, reasonKo: "leafHashes 길이가 chunkCount와 일치하지 않아요." };
  }
  if (!Array.isArray(manifest.chunkLengths) || manifest.chunkLengths.length !== manifest.chunkCount) {
    return { valid: false, reasonKo: "chunkLengths 길이가 chunkCount와 일치하지 않아요." };
  }
  for (let i = 0; i < manifest.chunkCount; i += 1) {
    const len = manifest.chunkLengths[i];
    if (typeof len !== "number" || !Number.isInteger(len) || len < 0 || len > manifest.chunkSizeBytes) {
      return { valid: false, reasonKo: `${String(i)}번 청크 길이가 유효 범위를 벗어났어요.` };
    }
    if (!isValidSha256Hex(manifest.leafHashes[i])) {
      return { valid: false, reasonKo: `${String(i)}번 리프 해시가 소문자 64자리 hex가 아니에요.` };
    }
  }
  if (!isValidSha256Hex(manifest.merkleRootHex)) {
    return { valid: false, reasonKo: "merkleRootHex가 소문자 64자리 hex가 아니에요." };
  }
  if (!Number.isInteger(manifest.stripeDataChunks) || manifest.stripeDataChunks < 2) {
    return { valid: false, reasonKo: "stripeDataChunks는 2 이상의 정수여야 해요." };
  }
  if (!Array.isArray(manifest.parityStripes)) {
    return { valid: false, reasonKo: "parityStripes 배열이 누락됐어요." };
  }
  for (let s = 0; s < manifest.parityStripes.length; s += 1) {
    const stripe = manifest.parityStripes[s];
    if (
      !stripe ||
      !(stripe.parityBytes instanceof Uint8Array) ||
      !Number.isInteger(stripe.stripeBlockByteLength) ||
      stripe.stripeBlockByteLength < 0 ||
      stripe.stripeBlockByteLength > manifest.chunkSizeBytes ||
      stripe.parityBytes.length !== stripe.stripeBlockByteLength ||
      !isValidSha256Hex(stripe.paritySha256Hex) ||
      !Array.isArray(stripe.dataChunkIndices) ||
      !Array.isArray(stripe.originalChunkLengths) ||
      stripe.dataChunkIndices.length !== stripe.originalChunkLengths.length
    ) {
      return { valid: false, reasonKo: `${String(s)}번 패리티 스트라이프 형상 또는 길이가 유효하지 않아요.` };
    }
  }

  const levels = buildMerkleLevelsFromLeafHashes(manifest.leafHashes);
  const recomputedRoot = levels[levels.length - 1]?.[0] ?? "";
  if (recomputedRoot !== manifest.merkleRootHex) {
    return { valid: false, reasonKo: "leafHashes로 재계산한 머클 루트가 manifest.merkleRootHex와 일치하지 않아요." };
  }

  return { valid: true, levels };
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
  if (
    stripe.parityBytes.length !== stripe.stripeBlockByteLength ||
    computeSha256Hex(stripe.parityBytes) !== stripe.paritySha256Hex
  ) {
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
  minPeerReputation?: number,
  bannedPeerIds?: ReadonlySet<string>,
): readonly PeerRepairPlanEntry[] {
  const safeMinRep = resolveSafeMinReputation(minPeerReputation);
  const safeStripeWidth = Number.isInteger(stripeDataChunks) && stripeDataChunks >= 2 ? stripeDataChunks : 2;
  const assignedLoad = new Map<string, number>();
  const sortedChunks = [...unresolvedChunkIndices].sort((a, b) => a - b);
  const plan: PeerRepairPlanEntry[] = [];

  for (const chunkIndex of sortedChunks) {
    const stripeIndex = Math.floor(chunkIndex / safeStripeWidth);
    const eligible: RankedPeerCandidate[] = [];

    for (const peer of peers) {
      if (bannedPeerIds !== undefined && bannedPeerIds.has(peer.peerId)) continue;
      if (typeof peer.reputationScore !== "number" || !Number.isFinite(peer.reputationScore)) continue;
      const rep = clamp(peer.reputationScore, 0, 1);
      if (rep < safeMinRep || !hasChunkInBitmap(peer.availableChunkBitmap, chunkIndex)) continue;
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

function tryLocalXorForChunk(
  chunkIndex: number,
  manifest: SelfHealingAssetManifest,
  merkleLevels: readonly (readonly string[])[],
  healedChunks: (Uint8Array | null)[],
): boolean {
  const stripe = manifest.parityStripes[Math.floor(chunkIndex / manifest.stripeDataChunks)];
  if (stripe === undefined) return false;
  const localAttempt = reconstructCorruptedChunk(chunkIndex, healedChunks, stripe, manifest.leafHashes);
  if (!localAttempt.ok || localAttempt.recoveredBytes === null) return false;
  const proof = generateMerkleProof(merkleLevels, chunkIndex);
  if (!verifyMerkleProof(chunkIndex, localAttempt.recoveredBytes, proof, manifest.merkleRootHex)) {
    return false;
  }
  healedChunks[chunkIndex] = localAttempt.recoveredBytes;
  return true;
}

/**
 * 전체 자가 치유 머클 복구 파이프라인을 실행한다:
 * 0) 매니페스트 형상·루트 검증 → 1) 손상 탐지 → 2) 로컬 XOR 패리티 복구 →
 * 3) 비잔틴 배제·예외 격리 피어 복구 + 스트라이프 XOR 연쇄 재시도 → 4) 전체 머클 루트 재검증.
 */
export function runSelfHealingMerkleRepair(input: SelfHealingRepairInput): SelfHealingRepairReport {
  const { manifest } = input;
  const validation = validateSelfHealingManifest(manifest);
  if (!validation.valid) {
    const assetId = typeof manifest?.assetId === "string" ? manifest.assetId : "unknown-asset";
    const expectedRoot = typeof manifest?.merkleRootHex === "string" ? manifest.merkleRootHex : "";
    return {
      assetId,
      status: "unrecoverable",
      manifestValidationErrorKo: validation.reasonKo,
      corruptedChunks: [],
      repairedLocallyIndices: [],
      peerRepairPlan: [],
      repairedFromPeers: [],
      rejectedPeerAttempts: [],
      bannedPeerIds: [],
      unresolvedChunkIndices: [],
      healedChunks: [],
      expectedMerkleRootHex: expectedRoot,
      reverifiedMerkleRootHex: null,
      merkleRootVerified: false,
      summaryKo: `[${assetId}] 매니페스트 무결성 검증 실패로 복구를 중단했어요: ${validation.reasonKo}`,
    };
  }

  const merkleLevels = validation.levels;
  const healedChunks: (Uint8Array | null)[] = Array.from({ length: manifest.chunkCount }, (_, i) => {
    const raw = input.localChunks[i];
    return raw !== null && raw !== undefined ? raw.slice() : null;
  });

  const corruptedChunks = detectCorruptedChunks(healedChunks, manifest);
  const repairedLocallyIndices: number[] = [];
  const remainingSet = new Set<number>();

  for (const fault of corruptedChunks) {
    if (tryLocalXorForChunk(fault.chunkIndex, manifest, merkleLevels, healedChunks)) {
      repairedLocallyIndices.push(fault.chunkIndex);
    } else {
      remainingSet.add(fault.chunkIndex);
    }
  }

  const safeMinReputation = resolveSafeMinReputation(input.minPeerReputation);
  const bannedPeers = new Set<string>();
  const peerRepairPlan: PeerRepairPlanEntry[] = [];
  const plannedChunkSet = new Set<number>();
  const repairedFromPeers: PeerRepairTransferRecord[] = [];
  const rejectedPeerAttempts: RejectedPeerChunkAttempt[] = [];
  const peers = input.peers ?? [];

  while (remainingSet.size > 0) {
    const roundPlan = schedulePeerChunkRepairs(
      Array.from(remainingSet),
      manifest.stripeDataChunks,
      peers,
      safeMinReputation,
      bannedPeers,
    );
    for (const entry of roundPlan) {
      if (!plannedChunkSet.has(entry.chunkIndex)) {
        plannedChunkSet.add(entry.chunkIndex);
        peerRepairPlan.push(entry);
      }
    }

    if (input.fetchChunkFromPeer === undefined) break;

    let madeProgress = false;
    for (const entry of roundPlan) {
      if (!remainingSet.has(entry.chunkIndex)) continue;
      const proof = generateMerkleProof(merkleLevels, entry.chunkIndex);
      const expectedLen = manifest.chunkLengths[entry.chunkIndex] ?? 0;

      for (const candidate of entry.rankedPeers) {
        if (bannedPeers.has(candidate.peerId)) continue;
        let fetched: Uint8Array | null | undefined;
        try {
          fetched = input.fetchChunkFromPeer(candidate.peerId, entry.chunkIndex);
        } catch (caught) {
          bannedPeers.add(candidate.peerId);
          rejectedPeerAttempts.push({
            chunkIndex: entry.chunkIndex,
            peerId: candidate.peerId,
            reasonKo: `피어 조회 중 예외가 발생해 즉시 격리했어요: ${caught instanceof Error ? caught.message : String(caught)}`,
          });
          continue;
        }
        if (fetched === null || fetched === undefined) {
          rejectedPeerAttempts.push({
            chunkIndex: entry.chunkIndex,
            peerId: candidate.peerId,
            reasonKo: "피어가 요청 청크를 응답하지 못했어요.",
          });
          continue;
        }
        if (fetched.length !== expectedLen || !verifyMerkleProof(entry.chunkIndex, fetched, proof, manifest.merkleRootHex)) {
          bannedPeers.add(candidate.peerId);
          rejectedPeerAttempts.push({
            chunkIndex: entry.chunkIndex,
            peerId: candidate.peerId,
            reasonKo: "수신 청크가 머클 포함 증명 검증에 실패해 비잔틴 피어로 즉시 격리했어요.",
          });
          continue;
        }

        healedChunks[entry.chunkIndex] = fetched.slice();
        repairedFromPeers.push({ chunkIndex: entry.chunkIndex, peerId: candidate.peerId, verifiedByMerkleProof: true });
        remainingSet.delete(entry.chunkIndex);
        madeProgress = true;

        // 피어 복구 직후 같은 스트라이프의 남은 손상 청크에 로컬 XOR 패리티 연쇄 복구 시도
        const healedStripeIdx = Math.floor(entry.chunkIndex / manifest.stripeDataChunks);
        let xorProgress = true;
        while (xorProgress) {
          xorProgress = false;
          for (const otherIdx of Array.from(remainingSet)) {
            if (Math.floor(otherIdx / manifest.stripeDataChunks) !== healedStripeIdx) continue;
            if (tryLocalXorForChunk(otherIdx, manifest, merkleLevels, healedChunks)) {
              repairedLocallyIndices.push(otherIdx);
              remainingSet.delete(otherIdx);
              xorProgress = true;
            }
          }
        }
        break;
      }
    }

    if (!madeProgress) break;
  }

  const unresolvedChunkIndices = Array.from(remainingSet).sort((a, b) => a - b);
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

  const bannedPeerIds = Array.from(bannedPeers).sort();
  const summaryKo =
    `[${manifest.assetId}] 손상 ${String(corruptedChunks.length)}청크 탐지 · ` +
    `로컬 XOR 복구 ${String(repairedLocallyIndices.length)}건 · ` +
    `피어 복구 ${String(repairedFromPeers.length)}건(거부 ${String(rejectedPeerAttempts.length)}건, 격리 피어 ${String(bannedPeerIds.length)}개) · ` +
    `머클 루트 재검증 ${merkleRootVerified ? "통과" : "미완료"}.`;

  return {
    assetId: manifest.assetId,
    status,
    manifestValidationErrorKo: null,
    corruptedChunks,
    repairedLocallyIndices,
    peerRepairPlan,
    repairedFromPeers,
    rejectedPeerAttempts,
    bannedPeerIds,
    unresolvedChunkIndices,
    healedChunks,
    expectedMerkleRootHex: manifest.merkleRootHex,
    reverifiedMerkleRootHex,
    merkleRootVerified,
    summaryKo,
  };
}
