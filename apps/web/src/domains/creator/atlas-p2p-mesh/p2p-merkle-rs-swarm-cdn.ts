/**
 * ToonStudio P2P 엔진 v2 — 멀티스트라이프(stripeDataShards=32) 64 KiB OPFS 청크
 * Merkle-DAG · GF(2^8) Reed-Solomon 스웜 CDN · WebRTC DataChannel bufferedAmount 배압 스케줄러.
 *
 * - 16 MiB 초과 대용량 에셋(예: 500 MiB급)도 스트라이프 단위(최대 32 데이터 샤드 + 패리티)로
 *   분할해 GF(2^8) 한계(255) 없이 부호화·복구한다.
 * - 매니페스트 메타데이터(originalByteLength, assetSha256Hex, chunkBytes 등)를 메타데이터 리프로
 *   최종 Merkle 루트에 바인딩하고, 각 샤드 증명 경로의 방향·깊이를 결정론적으로 대조한다.
 */

import {
  LOWERCASE_SHA256_HEX_PATTERN,
  assertSafeIdentifier,
  bytesToHex,
  hexToBytes,
  sha256,
} from "./p2p-crypto-primitives";
import {
  buildEncodingRow,
  buildMerkleLayers,
  cauchyCoefficient,
  constantTimeHexEqual,
  deriveExpectedMerkleDirections,
  extractMerkleProof,
  gfInv,
  gfMul,
  hashCombinedManifestRoot,
  hashManifestMetadataLeaf,
  hashShardLeaf,
  invertGfMatrix,
  verifyMerkleInclusionProof,
  verifyShardMerkleProof,
  type MerkleProofStep,
  type SwarmEncodedShard,
  type SwarmShardKind,
} from "./p2p-swarm-gf256-merkle";

export {
  deriveExpectedMerkleDirections,
  gfInv,
  gfMul,
  verifyShardMerkleProof,
  type MerkleProofStep,
  type SwarmEncodedShard,
  type SwarmShardKind,
};

export const DEFAULT_OPFS_SWARM_CHUNK_BYTES = 65_536; // 64 KiB
export const DEFAULT_STRIPE_DATA_SHARDS = 32;
export const MAX_RS_TOTAL_SHARDS = 255;
export const MAX_SWARM_ASSET_BYTES = 1_073_741_824; // 1 GiB 상한

export interface SwarmStripeManifest {
  readonly stripeIndex: number;
  readonly globalStartShardIndex: number;
  readonly dataShardCount: number;
  readonly parityShardCount: number;
  readonly totalShardCount: number;
  readonly stripeRootHex: string;
  readonly stripeProof: readonly MerkleProofStep[];
  readonly shardLeafHashesHex: readonly string[];
}

export interface SwarmAssetManifest {
  readonly assetId: string;
  readonly originalByteLength: number;
  readonly chunkBytes: number;
  readonly stripeDataShards: number;
  readonly dataShardCount: number;
  readonly parityShardCount: number;
  readonly totalShardCount: number;
  readonly stripeCount: number;
  readonly assetSha256Hex: string;
  readonly metadataLeafHashHex: string;
  readonly stripesMerkleRootHex: string;
  readonly merkleRootHex: string;
  readonly stripes: readonly SwarmStripeManifest[];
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

/**
 * 멀티스트라이프 GF(2^8) Reed-Solomon + 2단계 Merkle-DAG + 메타데이터 루트 바인딩으로
 * 대용량 에셋(16 MiB 초과 포함)을 부호화한다.
 */
export async function encodeSwarmAssetWithMerkleRs(input: {
  readonly assetId: string;
  readonly assetBytes: Uint8Array;
  readonly chunkBytes?: number;
  readonly parityShards?: number;
  readonly stripeDataShards?: number;
}): Promise<SwarmEncodedBundle> {
  const assetId = assertSafeIdentifier(input.assetId, "assetId");
  const chunkBytes = input.chunkBytes ?? DEFAULT_OPFS_SWARM_CHUNK_BYTES;
  const parityShardCount = input.parityShards ?? 2;
  const stripeDataShards = input.stripeDataShards ?? DEFAULT_STRIPE_DATA_SHARDS;

  if (!Number.isSafeInteger(chunkBytes) || chunkBytes <= 0) {
    throw new RangeError("chunkBytes는 양의 정수여야 합니다.");
  }
  if (!Number.isSafeInteger(parityShardCount) || parityShardCount < 1) {
    throw new RangeError("parityShards는 1 이상의 정수여야 합니다.");
  }
  if (
    !Number.isSafeInteger(stripeDataShards) ||
    stripeDataShards < 1 ||
    stripeDataShards + parityShardCount > MAX_RS_TOTAL_SHARDS
  ) {
    throw new RangeError(
      `단일 스트라이프 샤드 합(${stripeDataShards + parityShardCount})은 2..${MAX_RS_TOTAL_SHARDS} 범위여야 합니다.`,
    );
  }

  const originalByteLength = input.assetBytes.byteLength;
  if (originalByteLength > MAX_SWARM_ASSET_BYTES) {
    throw new RangeError(`에셋 크기가 허용 상한(${MAX_SWARM_ASSET_BYTES}B)을 초과했습니다.`);
  }

  const dataShardCount = Math.max(1, Math.ceil(originalByteLength / chunkBytes));
  const stripeCount = Math.ceil(dataShardCount / stripeDataShards);

  const allShards: SwarmEncodedShard[] = [];
  const allLeafHashesHex: string[] = [];
  const stripeRootBytesList: Uint8Array[] = [];
  const provisionalStripes: {
    readonly stripeIndex: number;
    readonly globalStartShardIndex: number;
    readonly dataShardCount: number;
    readonly parityShardCount: number;
    readonly totalShardCount: number;
    readonly stripeRootHex: string;
    readonly shardLeafHashesHex: readonly string[];
  }[] = [];

  let globalShardCursor = 0;
  for (let s = 0; s < stripeCount; s += 1) {
    const startDataIdx = s * stripeDataShards;
    const stripeDataCount = Math.min(stripeDataShards, dataShardCount - startDataIdx);
    const stripeTotalCount = stripeDataCount + parityShardCount;

    const dataPayloads: Uint8Array[] = [];
    for (let d = 0; d < stripeDataCount; d += 1) {
      const shard = new Uint8Array(chunkBytes);
      const byteStart = (startDataIdx + d) * chunkBytes;
      const byteEnd = Math.min(originalByteLength, byteStart + chunkBytes);
      if (byteStart < byteEnd) {
        shard.set(input.assetBytes.subarray(byteStart, byteEnd), 0);
      }
      dataPayloads.push(shard);
    }

    const parityPayloads: Uint8Array[] = [];
    for (let p = 0; p < parityShardCount; p += 1) {
      const parity = new Uint8Array(chunkBytes);
      for (let d = 0; d < stripeDataCount; d += 1) {
        const coeff = cauchyCoefficient(stripeDataCount, p, d);
        const src = dataPayloads[d];
        if (!src) continue;
        for (let b = 0; b < chunkBytes; b += 1) {
          parity[b] = (parity[b] ?? 0) ^ gfMul(coeff, src[b] ?? 0);
        }
      }
      parityPayloads.push(parity);
    }

    const stripePayloads: readonly Uint8Array[] = [...dataPayloads, ...parityPayloads];
    const leafHashes: Uint8Array[] = [];
    for (let localIdx = 0; localIdx < stripeTotalCount; localIdx += 1) {
      const kind: SwarmShardKind = localIdx < stripeDataCount ? "data" : "parity";
      const payload = stripePayloads[localIdx];
      if (!payload) throw new Error(`스트라이프 ${s} 샤드 ${localIdx} 페이로드가 누락되었습니다.`);
      leafHashes.push(await hashShardLeaf(s, localIdx, kind, payload));
    }

    const stripeLayers = await buildMerkleLayers(leafHashes);
    const stripeRootBytes = stripeLayers[stripeLayers.length - 1]?.[0];
    if (!stripeRootBytes) throw new Error(`스트라이프 ${s} Merkle 루트 계산에 실패했습니다.`);

    const stripeRootHex = bytesToHex(stripeRootBytes);
    stripeRootBytesList.push(stripeRootBytes);

    const stripeLeafHexes: string[] = [];
    for (let localIdx = 0; localIdx < stripeTotalCount; localIdx += 1) {
      const payload = stripePayloads[localIdx];
      const leafHash = leafHashes[localIdx];
      if (!payload || !leafHash) continue;
      const leafHex = bytesToHex(leafHash);
      stripeLeafHexes.push(leafHex);
      allLeafHashesHex.push(leafHex);
      allShards.push({
        shardIndex: globalShardCursor + localIdx,
        stripeIndex: s,
        localShardIndex: localIdx,
        kind: localIdx < stripeDataCount ? "data" : "parity",
        byteLength: chunkBytes,
        payload,
        leafHashHex: leafHex,
        merkleProof: extractMerkleProof(stripeLayers, localIdx),
      });
    }

    provisionalStripes.push({
      stripeIndex: s,
      globalStartShardIndex: globalShardCursor,
      dataShardCount: stripeDataCount,
      parityShardCount,
      totalShardCount: stripeTotalCount,
      stripeRootHex,
      shardLeafHashesHex: stripeLeafHexes,
    });
    globalShardCursor += stripeTotalCount;
  }

  const topLayers = await buildMerkleLayers(stripeRootBytesList);
  const stripesMerkleRootBytes = topLayers[topLayers.length - 1]?.[0];
  if (!stripesMerkleRootBytes) throw new Error("상위 스트라이프 Merkle 루트 계산에 실패했습니다.");
  const stripesMerkleRootHex = bytesToHex(stripesMerkleRootBytes);

  const assetSha256Hex = bytesToHex(await sha256(input.assetBytes));
  const metadataLeafBytes = await hashManifestMetadataLeaf({
    assetId,
    originalByteLength,
    chunkBytes,
    stripeDataShards,
    dataShardCount,
    parityShardCount,
    stripeCount,
    assetSha256Hex,
  });
  const finalRootBytes = await hashCombinedManifestRoot(metadataLeafBytes, stripesMerkleRootBytes);

  const stripes: SwarmStripeManifest[] = provisionalStripes.map((item, idx) => ({
    ...item,
    stripeProof: extractMerkleProof(topLayers, idx),
  }));

  return {
    manifest: {
      assetId,
      originalByteLength,
      chunkBytes,
      stripeDataShards,
      dataShardCount,
      parityShardCount,
      totalShardCount: globalShardCursor,
      stripeCount,
      assetSha256Hex,
      metadataLeafHashHex: bytesToHex(metadataLeafBytes),
      stripesMerkleRootHex,
      merkleRootHex: bytesToHex(finalRootBytes),
      stripes,
      shardLeafHashesHex: allLeafHashesHex,
    },
    shards: allShards,
  };
}

async function verifyManifestIntegrity(manifest: SwarmAssetManifest): Promise<string | null> {
  if (
    !Number.isSafeInteger(manifest.originalByteLength) ||
    manifest.originalByteLength < 0 ||
    manifest.originalByteLength > MAX_SWARM_ASSET_BYTES
  ) {
    return "매니페스트 originalByteLength가 허용 범위를 벗어났습니다.";
  }
  if (!Number.isSafeInteger(manifest.chunkBytes) || manifest.chunkBytes <= 0) {
    return "매니페스트 chunkBytes가 유효하지 않습니다.";
  }
  if (!Number.isSafeInteger(manifest.dataShardCount) || manifest.dataShardCount < 1) {
    return "매니페스트 dataShardCount가 유효하지 않습니다.";
  }
  if (!Number.isSafeInteger(manifest.parityShardCount) || manifest.parityShardCount < 1) {
    return "매니페스트 parityShardCount가 유효하지 않습니다.";
  }
  const capacityBytes = manifest.dataShardCount * manifest.chunkBytes;
  if (
    capacityBytes < manifest.originalByteLength ||
    (manifest.originalByteLength > 0 && capacityBytes - manifest.originalByteLength >= manifest.chunkBytes)
  ) {
    return "매니페스트 샤드 용량과 originalByteLength가 일관되지 않습니다.";
  }
  if (
    !LOWERCASE_SHA256_HEX_PATTERN.test(manifest.assetSha256Hex) ||
    !LOWERCASE_SHA256_HEX_PATTERN.test(manifest.metadataLeafHashHex) ||
    !LOWERCASE_SHA256_HEX_PATTERN.test(manifest.stripesMerkleRootHex) ||
    !LOWERCASE_SHA256_HEX_PATTERN.test(manifest.merkleRootHex)
  ) {
    return "매니페스트 해시 필드가 소문자 SHA-256 hex 규격에 맞지 않습니다.";
  }
  if (manifest.stripes.length !== manifest.stripeCount || manifest.stripeCount < 1) {
    return "매니페스트 스트라이프 수가 일치하지 않습니다.";
  }

  const recomputedMeta = await hashManifestMetadataLeaf({
    assetId: manifest.assetId,
    originalByteLength: manifest.originalByteLength,
    chunkBytes: manifest.chunkBytes,
    stripeDataShards: manifest.stripeDataShards,
    dataShardCount: manifest.dataShardCount,
    parityShardCount: manifest.parityShardCount,
    stripeCount: manifest.stripeCount,
    assetSha256Hex: manifest.assetSha256Hex,
  });
  if (!constantTimeHexEqual(bytesToHex(recomputedMeta), manifest.metadataLeafHashHex)) {
    return "매니페스트 메타데이터 리프 해시가 일치하지 않습니다(메타데이터 변조 감지).";
  }

  const stripesRootBytes = hexToBytes(manifest.stripesMerkleRootHex);
  if (!stripesRootBytes || stripesRootBytes.byteLength !== 32) {
    return "매니페스트 stripesMerkleRootHex 형식이 잘못되었습니다.";
  }
  const recomputedFinal = await hashCombinedManifestRoot(recomputedMeta, stripesRootBytes);
  if (!constantTimeHexEqual(bytesToHex(recomputedFinal), manifest.merkleRootHex)) {
    return "매니페스트 최종 Merkle 루트 바인딩 검증에 실패했습니다.";
  }

  let dataSum = 0;
  let totalSum = 0;
  for (let i = 0; i < manifest.stripes.length; i += 1) {
    const stripe = manifest.stripes[i];
    if (!stripe || stripe.stripeIndex !== i || stripe.globalStartShardIndex !== totalSum) {
      return `스트라이프 ${i} 인덱스 정렬이 매니페스트와 일치하지 않습니다.`;
    }
    if (stripe.dataShardCount + stripe.parityShardCount !== stripe.totalShardCount) {
      return `스트라이프 ${i} 샤드 합계가 일치하지 않습니다.`;
    }
    if (stripe.totalShardCount > MAX_RS_TOTAL_SHARDS) {
      return `스트라이프 ${i} 샤드 수가 GF(2^8) 상한을 초과했습니다.`;
    }
    const stripeRootBytes = hexToBytes(stripe.stripeRootHex);
    if (!stripeRootBytes || stripeRootBytes.byteLength !== 32) {
      return `스트라이프 ${i} 루트 해시 형식이 잘못되었습니다.`;
    }
    const stripeIncluded = await verifyMerkleInclusionProof(
      stripeRootBytes,
      i,
      manifest.stripeCount,
      stripe.stripeProof,
      manifest.stripesMerkleRootHex,
    );
    if (!stripeIncluded) {
      return `스트라이프 ${i} 루트가 상위 Merkle 루트에 포함되지 않습니다.`;
    }
    dataSum += stripe.dataShardCount;
    totalSum += stripe.totalShardCount;
  }
  if (dataSum !== manifest.dataShardCount || totalSum !== manifest.totalShardCount) {
    return "전체 스트라이프 샤드 총합이 매니페스트와 일치하지 않습니다.";
  }
  return null;
}

/**
 * 매니페스트 루트 바인딩 검증 → 변조 샤드 즉시 격리 → 스트라이프별 GF(2^8) 복구 →
 * 최종 SHA-256 대조까지 end-to-end 수행한다.
 */
export async function reconstructSwarmAssetFromShards(
  manifest: SwarmAssetManifest,
  receivedShards: readonly SwarmEncodedShard[],
): Promise<SwarmReconstructionResult> {
  const manifestError = await verifyManifestIntegrity(manifest);
  if (manifestError) {
    return {
      ok: false,
      assetBytes: null,
      recoveredFromErasure: false,
      verifiedShardIndices: [],
      quarantinedShardIndices: [],
      missingShardIndices: [],
      failureReasonKo: manifestError,
    };
  }

  const verifiedByStripe = new Map<number, Map<number, SwarmEncodedShard>>();
  const verifiedGlobalSet = new Set<number>();
  const quarantinedSet = new Set<number>();

  for (const shard of receivedShards) {
    const stripe = manifest.stripes[shard.stripeIndex];
    if (
      !stripe ||
      shard.shardIndex !== stripe.globalStartShardIndex + shard.localShardIndex
    ) {
      quarantinedSet.add(shard.shardIndex);
      continue;
    }

    const validProof = await verifyShardMerkleProof(
      shard,
      stripe.stripeRootHex,
      manifest.chunkBytes,
      stripe.dataShardCount,
      stripe.totalShardCount,
    );
    const expectedLeaf = stripe.shardLeafHashesHex[shard.localShardIndex];
    const leafMatches =
      typeof expectedLeaf === "string" && constantTimeHexEqual(shard.leafHashHex, expectedLeaf);

    if (!validProof || !leafMatches) {
      quarantinedSet.add(shard.shardIndex);
      continue;
    }

    let stripeMap = verifiedByStripe.get(shard.stripeIndex);
    if (!stripeMap) {
      stripeMap = new Map<number, SwarmEncodedShard>();
      verifiedByStripe.set(shard.stripeIndex, stripeMap);
    }
    if (!stripeMap.has(shard.localShardIndex)) {
      stripeMap.set(shard.localShardIndex, shard);
      verifiedGlobalSet.add(shard.shardIndex);
    }
  }

  const verifiedShardIndices = [...verifiedGlobalSet].sort((a, b) => a - b);
  const quarantinedShardIndices = [...quarantinedSet].sort((a, b) => a - b);
  const missingShardIndices: number[] = [];
  for (let i = 0; i < manifest.totalShardCount; i += 1) {
    if (!verifiedGlobalSet.has(i)) missingShardIndices.push(i);
  }

  let recoveredFromErasure = false;
  const reconstructed = new Uint8Array(manifest.originalByteLength);
  let byteOffset = 0;

  for (const stripe of manifest.stripes) {
    const stripeMap = verifiedByStripe.get(stripe.stripeIndex);
    const validLocalIndices = stripeMap ? [...stripeMap.keys()].sort((a, b) => a - b) : [];
    if (!stripeMap || validLocalIndices.length < stripe.dataShardCount) {
      return {
        ok: false,
        assetBytes: null,
        recoveredFromErasure,
        verifiedShardIndices,
        quarantinedShardIndices,
        missingShardIndices,
        failureReasonKo: `스트라이프 #${stripe.stripeIndex} 유효 샤드 부족(필요 ${stripe.dataShardCount}개, 유효 ${validLocalIndices.length}개, 격리 ${quarantinedShardIndices.length}개).`,
      };
    }

    const allDataPresent = Array.from({ length: stripe.dataShardCount }, (_, idx) => idx).every(
      (idx) => stripeMap.has(idx),
    );
    const stripeDataChunks: Uint8Array[] = [];

    if (allDataPresent) {
      for (let d = 0; d < stripe.dataShardCount; d += 1) {
        const shard = stripeMap.get(d);
        if (!shard) {
          return {
            ok: false,
            assetBytes: null,
            recoveredFromErasure,
            verifiedShardIndices,
            quarantinedShardIndices,
            missingShardIndices,
            failureReasonKo: `스트라이프 #${stripe.stripeIndex} 데이터 샤드 ${d}를 찾을 수 없습니다.`,
          };
        }
        stripeDataChunks.push(shard.payload);
      }
    } else {
      recoveredFromErasure = true;
      const selectedLocal = validLocalIndices.slice(0, stripe.dataShardCount);
      const selectedPayloads: Uint8Array[] = [];
      for (const localIdx of selectedLocal) {
        const shard = stripeMap.get(localIdx);
        if (!shard) {
          return {
            ok: false,
            assetBytes: null,
            recoveredFromErasure: true,
            verifiedShardIndices,
            quarantinedShardIndices,
            missingShardIndices,
            failureReasonKo: `스트라이프 #${stripe.stripeIndex} 선택 샤드 ${localIdx} 누락.`,
          };
        }
        selectedPayloads.push(shard.payload);
      }

      const inverseMatrix = invertGfMatrix(
        selectedLocal.map((localIdx) => buildEncodingRow(localIdx, stripe.dataShardCount)),
      );
      for (let d = 0; d < stripe.dataShardCount; d += 1) {
        const recovered = new Uint8Array(manifest.chunkBytes);
        const invRow = inverseMatrix[d];
        if (!invRow) continue;
        for (let j = 0; j < stripe.dataShardCount; j += 1) {
          const coeff = invRow[j] ?? 0;
          if (coeff === 0) continue;
          const src = selectedPayloads[j];
          if (!src) continue;
          for (let b = 0; b < manifest.chunkBytes; b += 1) {
            recovered[b] = (recovered[b] ?? 0) ^ gfMul(coeff, src[b] ?? 0);
          }
        }
        stripeDataChunks.push(recovered);
      }
    }

    for (let d = 0; d < stripeDataChunks.length && byteOffset < manifest.originalByteLength; d += 1) {
      const chunk = stripeDataChunks[d];
      if (!chunk) continue;
      const take = Math.min(manifest.chunkBytes, manifest.originalByteLength - byteOffset);
      reconstructed.set(chunk.subarray(0, take), byteOffset);
      byteOffset += take;
    }
  }

  const reconstructedHashHex = bytesToHex(await sha256(reconstructed));
  if (!constantTimeHexEqual(reconstructedHashHex, manifest.assetSha256Hex)) {
    return {
      ok: false,
      assetBytes: null,
      recoveredFromErasure,
      verifiedShardIndices,
      quarantinedShardIndices,
      missingShardIndices,
      failureReasonKo: "복구된 최종 바이트의 SHA-256 해시가 매니페스트와 일치하지 않습니다.",
    };
  }

  return {
    ok: true,
    assetBytes: reconstructed,
    recoveredFromErasure,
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
