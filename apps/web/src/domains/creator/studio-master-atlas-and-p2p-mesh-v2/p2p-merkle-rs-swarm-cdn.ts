/**
 * ToonStudio P2P 엔진 v2 — 64 KiB OPFS 청크 Merkle-DAG · GF(2^8) Reed-Solomon
 * 패리티 스웜 CDN · WebRTC DataChannel bufferedAmount 배압 스케줄러.
 */

import {
  buildEncodingRow,
  buildMerkleLayers,
  bytesToHex,
  cauchyCoefficient,
  constantTimeHexEqual,
  extractMerkleProof,
  gfInv,
  gfMul,
  hashShardLeaf,
  invertGfMatrix,
  sha256Bytes,
  verifyShardMerkleProof,
  type MerkleProofStep,
  type SwarmEncodedShard,
  type SwarmShardKind,
} from "./p2p-swarm-gf256-merkle";

export {
  gfInv,
  gfMul,
  verifyShardMerkleProof,
  type MerkleProofStep,
  type SwarmEncodedShard,
  type SwarmShardKind,
};

export const DEFAULT_OPFS_SWARM_CHUNK_BYTES = 65_536; // 64 KiB
export const MAX_RS_TOTAL_SHARDS = 255;

export interface SwarmAssetManifest {
  readonly assetId: string;
  readonly originalByteLength: number;
  readonly chunkBytes: number;
  readonly dataShardCount: number;
  readonly parityShardCount: number;
  readonly totalShardCount: number;
  readonly assetSha256Hex: string;
  readonly merkleRootHex: string;
  readonly shardLeafHashesHex: readonly string[];
}

export interface SwarmEncodedBundle {
  readonly manifest: SwarmAssetManifest;
  readonly shards: readonly SwarmEncodedShard[];
}

export interface SwarmReconstructionResult {
  readonly ok: boolean;
  readonly assetBytes: Uint8Array | null;
  readonly recoveredFromErasure: boolean;
  readonly verifiedShardIndices: readonly number[];
  readonly quarantinedShardIndices: readonly number[];
  readonly missingShardIndices: readonly number[];
  readonly failureReasonKo: string | null;
}

export interface SwarmPeerChannelMetrics {
  readonly peerId: string;
  readonly channelState: "open" | "connecting" | "closing" | "closed";
  readonly rttMs: number;
  readonly bufferedAmountBytes: number;
  readonly bufferedAmountLowThresholdBytes: number;
  readonly highWaterMarkBytes: number;
  readonly activeInFlightCount: number;
  readonly maxConcurrentChunks: number;
  readonly availableShardIndices: readonly number[];
}

export interface SwarmTransferAssignment {
  readonly shardIndex: number;
  readonly peerId: string;
  readonly chunkBytes: number;
  readonly rarityPeerCount: number;
  readonly projectedBufferedBytes: number;
  readonly score: number;
}

export interface SwarmTransferPlan {
  readonly assignments: readonly SwarmTransferAssignment[];
  readonly backpressurePausedPeerIds: readonly string[];
  readonly unassignableShardIndices: readonly number[];
  readonly estimatedBackpressureRatio: number;
}

export async function encodeSwarmAssetWithMerkleRs(input: {
  readonly assetId: string;
  readonly assetBytes: Uint8Array;
  readonly chunkBytes?: number;
  readonly parityShards?: number;
}): Promise<SwarmEncodedBundle> {
  const assetId = input.assetId.trim();
  if (!assetId) throw new RangeError("assetId는 비어 있을 수 없습니다.");

  const chunkBytes = input.chunkBytes ?? DEFAULT_OPFS_SWARM_CHUNK_BYTES;
  const parityShardCount = input.parityShards ?? 2;
  if (!Number.isInteger(chunkBytes) || chunkBytes <= 0) {
    throw new RangeError("chunkBytes는 양의 정수여야 합니다.");
  }
  if (!Number.isInteger(parityShardCount) || parityShardCount < 1) {
    throw new RangeError("parityShards는 1 이상의 정수여야 합니다.");
  }

  const originalByteLength = input.assetBytes.byteLength;
  const dataShardCount = Math.max(1, Math.ceil(originalByteLength / chunkBytes));
  const totalShardCount = dataShardCount + parityShardCount;
  if (totalShardCount > MAX_RS_TOTAL_SHARDS) {
    throw new RangeError(
      `GF(2^8) 스웜 샤드 총합(${totalShardCount})이 상한(${MAX_RS_TOTAL_SHARDS})을 초과했습니다.`,
    );
  }

  const dataPayloads: Uint8Array[] = [];
  for (let d = 0; d < dataShardCount; d += 1) {
    const shard = new Uint8Array(chunkBytes);
    const start = d * chunkBytes;
    const end = Math.min(originalByteLength, start + chunkBytes);
    if (start < end) shard.set(input.assetBytes.subarray(start, end), 0);
    dataPayloads.push(shard);
  }

  const parityPayloads: Uint8Array[] = [];
  for (let p = 0; p < parityShardCount; p += 1) {
    const parity = new Uint8Array(chunkBytes);
    for (let d = 0; d < dataShardCount; d += 1) {
      const coeff = cauchyCoefficient(dataShardCount, p, d);
      const src = dataPayloads[d];
      if (!src) continue;
      for (let b = 0; b < chunkBytes; b += 1) {
        parity[b] = (parity[b] ?? 0) ^ gfMul(coeff, src[b] ?? 0);
      }
    }
    parityPayloads.push(parity);
  }

  const allPayloads: readonly Uint8Array[] = [...dataPayloads, ...parityPayloads];
  const leafHashes: Uint8Array[] = [];
  for (let i = 0; i < totalShardCount; i += 1) {
    const kind: SwarmShardKind = i < dataShardCount ? "data" : "parity";
    const payload = allPayloads[i];
    if (!payload) throw new Error(`샤드 ${i} 페이로드가 누락되었습니다.`);
    leafHashes.push(await hashShardLeaf(i, kind, payload));
  }

  const layers = await buildMerkleLayers(leafHashes);
  const rootBytes = layers[layers.length - 1]?.[0];
  if (!rootBytes) throw new Error("Merkle 루트 해시를 계산하지 못했습니다.");

  const merkleRootHex = bytesToHex(rootBytes);
  const assetSha256Hex = bytesToHex(await sha256Bytes(input.assetBytes));
  const shards: SwarmEncodedShard[] = allPayloads.map((payload, index) => {
    const leafHash = leafHashes[index];
    return {
      shardIndex: index,
      kind: index < dataShardCount ? "data" : "parity",
      byteLength: chunkBytes,
      payload,
      leafHashHex: leafHash ? bytesToHex(leafHash) : "",
      merkleProof: extractMerkleProof(layers, index),
    };
  });

  return {
    manifest: {
      assetId,
      originalByteLength,
      chunkBytes,
      dataShardCount,
      parityShardCount,
      totalShardCount,
      assetSha256Hex,
      merkleRootHex,
      shardLeafHashesHex: shards.map((item) => item.leafHashHex),
    },
    shards,
  };
}

export async function reconstructSwarmAssetFromShards(
  manifest: SwarmAssetManifest,
  receivedShards: readonly SwarmEncodedShard[],
): Promise<SwarmReconstructionResult> {
  const verifiedByIndex = new Map<number, SwarmEncodedShard>();
  const quarantinedSet = new Set<number>();

  for (const shard of receivedShards) {
    const validProof = await verifyShardMerkleProof(
      shard,
      manifest.merkleRootHex,
      manifest.chunkBytes,
      manifest.dataShardCount,
      manifest.totalShardCount,
    );
    const expectedLeaf = manifest.shardLeafHashesHex[shard.shardIndex];
    const leafMatchesManifest =
      typeof expectedLeaf === "string" && constantTimeHexEqual(shard.leafHashHex, expectedLeaf);

    if (!validProof || !leafMatchesManifest) {
      quarantinedSet.add(shard.shardIndex);
      continue;
    }
    if (!verifiedByIndex.has(shard.shardIndex)) {
      verifiedByIndex.set(shard.shardIndex, shard);
    }
  }

  const verifiedShardIndices = [...verifiedByIndex.keys()].sort((a, b) => a - b);
  const quarantinedShardIndices = [...quarantinedSet].sort((a, b) => a - b);
  const missingShardIndices: number[] = [];
  for (let i = 0; i < manifest.totalShardCount; i += 1) {
    if (!verifiedByIndex.has(i)) missingShardIndices.push(i);
  }

  if (verifiedShardIndices.length < manifest.dataShardCount) {
    return {
      ok: false,
      assetBytes: null,
      recoveredFromErasure: false,
      verifiedShardIndices,
      quarantinedShardIndices,
      missingShardIndices,
      failureReasonKo: `검증 통과 샤드가 부족합니다(필요 ${manifest.dataShardCount}개, 유효 ${verifiedShardIndices.length}개, 격리 ${quarantinedShardIndices.length}개).`,
    };
  }

  const allDataPresent = Array.from({ length: manifest.dataShardCount }, (_, idx) => idx).every(
    (idx) => verifiedByIndex.has(idx),
  );

  const recoveredDataShards: Uint8Array[] = [];
  if (allDataPresent) {
    for (let d = 0; d < manifest.dataShardCount; d += 1) {
      const shard = verifiedByIndex.get(d);
      if (!shard) {
        return {
          ok: false,
          assetBytes: null,
          recoveredFromErasure: false,
          verifiedShardIndices,
          quarantinedShardIndices,
          missingShardIndices,
          failureReasonKo: `데이터 샤드 ${d}를 찾을 수 없습니다.`,
        };
      }
      recoveredDataShards.push(new Uint8Array(shard.payload));
    }
  } else {
    const selectedIndices = verifiedShardIndices.slice(0, manifest.dataShardCount);
    const selectedPayloads: Uint8Array[] = [];
    for (const idx of selectedIndices) {
      const shard = verifiedByIndex.get(idx);
      if (!shard) {
        return {
          ok: false,
          assetBytes: null,
          recoveredFromErasure: true,
          verifiedShardIndices,
          quarantinedShardIndices,
          missingShardIndices,
          failureReasonKo: `선택된 샤드 ${idx}를 찾을 수 없습니다.`,
        };
      }
      selectedPayloads.push(shard.payload);
    }
    const inverseMatrix = invertGfMatrix(
      selectedIndices.map((idx) => buildEncodingRow(idx, manifest.dataShardCount)),
    );
    for (let d = 0; d < manifest.dataShardCount; d += 1) {
      const recovered = new Uint8Array(manifest.chunkBytes);
      const invRow = inverseMatrix[d];
      if (!invRow) continue;
      for (let j = 0; j < manifest.dataShardCount; j += 1) {
        const coeff = invRow[j] ?? 0;
        if (coeff === 0) continue;
        const src = selectedPayloads[j];
        if (!src) continue;
        for (let b = 0; b < manifest.chunkBytes; b += 1) {
          recovered[b] = (recovered[b] ?? 0) ^ gfMul(coeff, src[b] ?? 0);
        }
      }
      recoveredDataShards.push(recovered);
    }
  }

  const reconstructed = new Uint8Array(manifest.originalByteLength);
  let offset = 0;
  for (let d = 0; d < recoveredDataShards.length && offset < manifest.originalByteLength; d += 1) {
    const chunk = recoveredDataShards[d];
    if (!chunk) continue;
    const take = Math.min(manifest.chunkBytes, manifest.originalByteLength - offset);
    reconstructed.set(chunk.subarray(0, take), offset);
    offset += take;
  }

  const reconstructedHashHex = bytesToHex(await sha256Bytes(reconstructed));
  if (!constantTimeHexEqual(reconstructedHashHex, manifest.assetSha256Hex)) {
    return {
      ok: false,
      assetBytes: null,
      recoveredFromErasure: !allDataPresent,
      verifiedShardIndices,
      quarantinedShardIndices,
      missingShardIndices,
      failureReasonKo: "복구된 최종 바이트의 SHA-256 해시가 매니페스트와 일치하지 않습니다.",
    };
  }

  return {
    ok: true,
    assetBytes: reconstructed,
    recoveredFromErasure: !allDataPresent,
    verifiedShardIndices,
    quarantinedShardIndices,
    missingShardIndices,
    failureReasonKo: null,
  };
}

export function scheduleSwarmChunkTransfers(input: {
  readonly missingShardIndices: readonly number[];
  readonly chunkBytes: number;
  readonly peers: readonly SwarmPeerChannelMetrics[];
}): SwarmTransferPlan {
  const chunkBytes = Math.max(1, Math.round(input.chunkBytes));
  const pausedPeerIds: string[] = [];

  interface MutablePeerState {
    readonly peer: SwarmPeerChannelMetrics;
    readonly availableSet: ReadonlySet<number>;
    projectedBufferedBytes: number;
    projectedInFlight: number;
  }

  const openPeers: MutablePeerState[] = [];
  for (const peer of input.peers) {
    const congested =
      peer.channelState !== "open" ||
      peer.bufferedAmountBytes >= peer.highWaterMarkBytes ||
      peer.activeInFlightCount >= peer.maxConcurrentChunks ||
      peer.highWaterMarkBytes <= 0;
    if (congested) {
      pausedPeerIds.push(peer.peerId);
      continue;
    }
    openPeers.push({
      peer,
      availableSet: new Set(peer.availableShardIndices),
      projectedBufferedBytes: Math.max(0, peer.bufferedAmountBytes),
      projectedInFlight: Math.max(0, peer.activeInFlightCount),
    });
  }

  const rarityList = [...new Set(input.missingShardIndices)]
    .map((shardIndex) => {
      let count = 0;
      for (const state of openPeers) {
        if (state.availableSet.has(shardIndex)) count += 1;
      }
      return { shardIndex, rarityPeerCount: count };
    })
    .sort((a, b) => a.rarityPeerCount - b.rarityPeerCount || a.shardIndex - b.shardIndex);

  const assignments: SwarmTransferAssignment[] = [];
  const unassignableShardIndices: number[] = [];

  for (const item of rarityList) {
    let bestPeer: MutablePeerState | null = null;
    let bestScore = Number.POSITIVE_INFINITY;

    for (const candidate of openPeers) {
      if (!candidate.availableSet.has(item.shardIndex)) continue;
      if (candidate.projectedInFlight >= candidate.peer.maxConcurrentChunks) continue;
      const nextBuffered = candidate.projectedBufferedBytes + chunkBytes;
      if (nextBuffered > candidate.peer.highWaterMarkBytes) continue;

      const overLowPenalty =
        candidate.projectedBufferedBytes > candidate.peer.bufferedAmountLowThresholdBytes ? 120 : 0;
      const utilizationRatio = nextBuffered / Math.max(1, candidate.peer.highWaterMarkBytes);
      const score =
        Math.max(1, candidate.peer.rttMs) +
        utilizationRatio * 200 +
        candidate.projectedInFlight * 18 +
        overLowPenalty;
      if (score < bestScore) {
        bestScore = score;
        bestPeer = candidate;
      }
    }

    if (!bestPeer) {
      unassignableShardIndices.push(item.shardIndex);
      continue;
    }

    bestPeer.projectedBufferedBytes += chunkBytes;
    bestPeer.projectedInFlight += 1;
    assignments.push({
      shardIndex: item.shardIndex,
      peerId: bestPeer.peer.peerId,
      chunkBytes,
      rarityPeerCount: item.rarityPeerCount,
      projectedBufferedBytes: bestPeer.projectedBufferedBytes,
      score: Math.round(bestScore * 10) / 10,
    });
  }

  const totalPeers = input.peers.length;
  return {
    assignments,
    backpressurePausedPeerIds: pausedPeerIds,
    unassignableShardIndices,
    estimatedBackpressureRatio:
      totalPeers === 0 ? 0 : Math.round((pausedPeerIds.length / totalPeers) * 1000) / 1000,
  };
}
