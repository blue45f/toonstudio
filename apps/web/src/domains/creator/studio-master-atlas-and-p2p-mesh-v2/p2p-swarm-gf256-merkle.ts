/**
 * GF(2^8) 갈루아 체 산술 · Cauchy Reed-Solomon 행렬 역전 ·
 * 도메인 분리 SHA-256 Merkle-DAG(엄격 깊이·좌우 방향 유도 검증 + 메타데이터 리프 바인딩).
 */

import {
  LOWERCASE_SHA256_HEX_PATTERN,
  bytesToHex,
  encodeLengthPrefixedFields,
  hexToBytes,
  sha256,
} from "./p2p-crypto-primitives";

export type SwarmShardKind = "data" | "parity";

export interface MerkleProofStep {
  readonly position: "left" | "right";
  readonly siblingHashHex: string;
}

export interface SwarmEncodedShard {
  readonly shardIndex: number;
  readonly stripeIndex: number;
  readonly localShardIndex: number;
  readonly kind: SwarmShardKind;
  readonly byteLength: number;
  readonly payload: Uint8Array;
  readonly leafHashHex: string;
  readonly merkleProof: readonly MerkleProofStep[];
}

const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);

(() => {
  let value = 1;
  for (let i = 0; i < 255; i += 1) {
    GF_EXP[i] = value;
    GF_LOG[value] = i;
    value <<= 1;
    if ((value & 0x100) !== 0) value ^= 0x11d;
  }
  for (let i = 255; i < 512; i += 1) {
    GF_EXP[i] = GF_EXP[i - 255] ?? 1;
  }
})();

export function gfMul(a: number, b: number): number {
  const lhs = a & 0xff;
  const rhs = b & 0xff;
  if (lhs === 0 || rhs === 0) return 0;
  return GF_EXP[(GF_LOG[lhs] ?? 0) + (GF_LOG[rhs] ?? 0)] ?? 0;
}

export function gfInv(a: number): number {
  const value = a & 0xff;
  if (value === 0) throw new RangeError("GF(2^8)에서 0의 역원은 존재하지 않습니다.");
  return GF_EXP[255 - (GF_LOG[value] ?? 0)] ?? 1;
}

export function cauchyCoefficient(
  dataShardCount: number,
  parityIndex: number,
  dataIndex: number,
): number {
  return gfInv((dataShardCount + parityIndex) ^ dataIndex);
}

export function buildEncodingRow(localShardIndex: number, dataShardCount: number): Uint8Array {
  const row = new Uint8Array(dataShardCount);
  if (localShardIndex < dataShardCount) {
    row[localShardIndex] = 1;
    return row;
  }
  const parityIndex = localShardIndex - dataShardCount;
  for (let col = 0; col < dataShardCount; col += 1) {
    row[col] = cauchyCoefficient(dataShardCount, parityIndex, col);
  }
  return row;
}

export function invertGfMatrix(matrix: readonly Uint8Array[]): Uint8Array[] {
  const size = matrix.length;
  const left = matrix.map((row) => new Uint8Array(row));
  const right = Array.from({ length: size }, (_, r) => {
    const row = new Uint8Array(size);
    row[r] = 1;
    return row;
  });

  for (let col = 0; col < size; col += 1) {
    let pivotRow = -1;
    for (let r = col; r < size; r += 1) {
      if ((left[r]?.[col] ?? 0) !== 0) {
        pivotRow = r;
        break;
      }
    }
    if (pivotRow === -1) throw new Error("GF(2^8) 복구 행렬이 가역이 아닙니다.");
    if (pivotRow !== col) {
      const colLeft = left[col];
      const colRight = right[col];
      const pivLeft = left[pivotRow];
      const pivRight = right[pivotRow];
      if (!colLeft || !colRight || !pivLeft || !pivRight) {
        throw new Error("GF(2^8) 행렬 피벗 교환 중 행 인덱스가 범위를 벗어났습니다.");
      }
      left[col] = pivLeft;
      right[col] = pivRight;
      left[pivotRow] = colLeft;
      right[pivotRow] = colRight;
    }

    const pivotLeftRow = left[col];
    const pivotRightRow = right[col];
    if (!pivotLeftRow || !pivotRightRow) throw new Error("GF(2^8) 피벗 행을 찾을 수 없습니다.");

    const invPivot = gfInv(pivotLeftRow[col] ?? 0);
    for (let c = 0; c < size; c += 1) {
      pivotLeftRow[c] = gfMul(pivotLeftRow[c] ?? 0, invPivot);
      pivotRightRow[c] = gfMul(pivotRightRow[c] ?? 0, invPivot);
    }
    for (let r = 0; r < size; r += 1) {
      if (r === col) continue;
      const targetLeftRow = left[r];
      const targetRightRow = right[r];
      if (!targetLeftRow || !targetRightRow) continue;
      const factor = targetLeftRow[col] ?? 0;
      if (factor === 0) continue;
      for (let c = 0; c < size; c += 1) {
        targetLeftRow[c] = (targetLeftRow[c] ?? 0) ^ gfMul(factor, pivotLeftRow[c] ?? 0);
        targetRightRow[c] = (targetRightRow[c] ?? 0) ^ gfMul(factor, pivotRightRow[c] ?? 0);
      }
    }
  }
  return right;
}

export function constantTimeHexEqual(a: string, b: string): boolean {
  if (!LOWERCASE_SHA256_HEX_PATTERN.test(a) || !LOWERCASE_SHA256_HEX_PATTERN.test(b)) {
    return false;
  }
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

export async function hashShardLeaf(
  stripeIndex: number,
  localShardIndex: number,
  kind: SwarmShardKind,
  payload: Uint8Array,
): Promise<Uint8Array> {
  // 0x00 도메인 분리 프리픽스 + uint32BE(stripeIndex) + uint32BE(localShardIndex) + uint8(kind) + payload
  const framed = new Uint8Array(1 + 4 + 4 + 1 + payload.byteLength);
  framed[0] = 0x00;
  const view = new DataView(framed.buffer);
  view.setUint32(1, stripeIndex >>> 0, false);
  view.setUint32(5, localShardIndex >>> 0, false);
  framed[9] = kind === "parity" ? 1 : 0;
  framed.set(payload, 10);
  return sha256(framed);
}

export async function hashMerkleNode(left: Uint8Array, right: Uint8Array): Promise<Uint8Array> {
  const framed = new Uint8Array(1 + left.byteLength + right.byteLength);
  framed[0] = 0x01;
  framed.set(left, 1);
  framed.set(right, 1 + left.byteLength);
  return sha256(framed);
}

/**
 * 매니페스트 메타데이터(크기·해시·청크·스트라이프 구조)를 도메인 분리 리프(0x02)로 해싱한다.
 */
export async function hashManifestMetadataLeaf(meta: {
  readonly assetId: string;
  readonly originalByteLength: number;
  readonly chunkBytes: number;
  readonly stripeDataShards: number;
  readonly dataShardCount: number;
  readonly parityShardCount: number;
  readonly stripeCount: number;
  readonly assetSha256Hex: string;
}): Promise<Uint8Array> {
  const encoded = encodeLengthPrefixedFields([
    "toonstudio-swarm-manifest-v2",
    meta.assetId,
    meta.originalByteLength,
    meta.chunkBytes,
    meta.stripeDataShards,
    meta.dataShardCount,
    meta.parityShardCount,
    meta.stripeCount,
    meta.assetSha256Hex,
  ]);
  const framed = new Uint8Array(1 + encoded.byteLength);
  framed[0] = 0x02;
  framed.set(encoded, 1);
  return sha256(framed);
}

/**
 * 최종 매니페스트 루트 = SHA-256(0x03 || metadataLeafHash || stripesMerkleRoot).
 */
export async function hashCombinedManifestRoot(
  metadataLeafHash: Uint8Array,
  stripesMerkleRoot: Uint8Array,
): Promise<Uint8Array> {
  const framed = new Uint8Array(1 + metadataLeafHash.byteLength + stripesMerkleRoot.byteLength);
  framed[0] = 0x03;
  framed.set(metadataLeafHash, 1);
  framed.set(stripesMerkleRoot, 1 + metadataLeafHash.byteLength);
  return sha256(framed);
}

export async function buildMerkleLayers(leaves: readonly Uint8Array[]): Promise<Uint8Array[][]> {
  let current: Uint8Array[] = leaves.map((leaf) => new Uint8Array(leaf));
  const layers: Uint8Array[][] = [current];
  while (current.length > 1) {
    const next: Uint8Array[] = [];
    for (let i = 0; i < current.length; i += 2) {
      const left = current[i];
      if (!left) continue;
      const right = current[i + 1] ?? left;
      next.push(await hashMerkleNode(left, right));
    }
    layers.push(next);
    current = next;
  }
  return layers;
}

export function extractMerkleProof(
  layers: readonly Uint8Array[][],
  leafIndex: number,
): MerkleProofStep[] {
  const proof: MerkleProofStep[] = [];
  let idx = leafIndex;
  for (let level = 0; level < layers.length - 1; level += 1) {
    const nodes = layers[level];
    if (!nodes) continue;
    const isRight = idx % 2 === 1;
    const siblingIdx = isRight ? idx - 1 : idx + 1;
    const sibling = nodes[siblingIdx] ?? nodes[idx];
    if (!sibling) continue;
    proof.push({
      position: isRight ? "left" : "right",
      siblingHashHex: bytesToHex(sibling),
    });
    idx = Math.floor(idx / 2);
  }
  return proof;
}

/**
 * leafIndex와 totalLeafCount로부터 기대 Merkle 경로 방향(left/right)과 깊이를 결정론적으로 유도한다.
 */
export function deriveExpectedMerkleDirections(
  leafIndex: number,
  totalLeafCount: number,
): readonly ("left" | "right")[] {
  if (!Number.isSafeInteger(leafIndex) || !Number.isSafeInteger(totalLeafCount)) return [];
  if (totalLeafCount <= 1 || leafIndex < 0 || leafIndex >= totalLeafCount) return [];
  const directions: ("left" | "right")[] = [];
  let idx = leafIndex;
  let width = totalLeafCount;
  while (width > 1) {
    directions.push(idx % 2 === 1 ? "left" : "right");
    idx = Math.floor(idx / 2);
    width = Math.ceil(width / 2);
  }
  return directions;
}

export async function verifyMerkleInclusionProof(
  leafHash: Uint8Array,
  leafIndex: number,
  totalLeafCount: number,
  proof: readonly MerkleProofStep[],
  expectedRootHex: string,
): Promise<boolean> {
  if (!LOWERCASE_SHA256_HEX_PATTERN.test(expectedRootHex)) return false;
  if (!Number.isSafeInteger(leafIndex) || !Number.isSafeInteger(totalLeafCount)) return false;
  if (totalLeafCount < 1 || leafIndex < 0 || leafIndex >= totalLeafCount) return false;

  const expectedDirs = deriveExpectedMerkleDirections(leafIndex, totalLeafCount);
  if (proof.length !== expectedDirs.length) return false;

  let current: Uint8Array = new Uint8Array(leafHash);
  for (let level = 0; level < proof.length; level += 1) {
    const step = proof[level];
    const expectedDir = expectedDirs[level];
    if (!step || step.position !== expectedDir) return false;
    if (!LOWERCASE_SHA256_HEX_PATTERN.test(step.siblingHashHex)) return false;
    const sibling = hexToBytes(step.siblingHashHex);
    if (!sibling || sibling.byteLength !== 32) return false;
    current =
      expectedDir === "left"
        ? await hashMerkleNode(sibling, current)
        : await hashMerkleNode(current, sibling);
  }
  return constantTimeHexEqual(bytesToHex(current), expectedRootHex);
}

export async function verifyShardMerkleProof(
  shard: SwarmEncodedShard,
  expectedStripeRootHex: string,
  expectedChunkBytes: number,
  expectedStripeDataShards: number,
  expectedStripeTotalShards: number,
): Promise<boolean> {
  if (
    !Number.isSafeInteger(shard.localShardIndex) ||
    shard.localShardIndex < 0 ||
    shard.localShardIndex >= expectedStripeTotalShards
  ) {
    return false;
  }
  const expectedKind: SwarmShardKind =
    shard.localShardIndex < expectedStripeDataShards ? "data" : "parity";
  if (shard.kind !== expectedKind) return false;
  if (shard.payload.byteLength !== expectedChunkBytes || shard.byteLength !== expectedChunkBytes) {
    return false;
  }
  if (!LOWERCASE_SHA256_HEX_PATTERN.test(shard.leafHashHex)) return false;

  const leafHash = await hashShardLeaf(
    shard.stripeIndex,
    shard.localShardIndex,
    shard.kind,
    shard.payload,
  );
  if (!constantTimeHexEqual(bytesToHex(leafHash), shard.leafHashHex)) return false;

  return verifyMerkleInclusionProof(
    leafHash,
    shard.localShardIndex,
    expectedStripeTotalShards,
    shard.merkleProof,
    expectedStripeRootHex,
  );
}
