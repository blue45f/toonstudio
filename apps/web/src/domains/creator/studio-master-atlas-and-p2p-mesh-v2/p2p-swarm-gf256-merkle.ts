/**
 * GF(2^8) 갈루아 체 산술 · Cauchy Reed-Solomon 행렬 역전 · SHA-256 도메인 분리 Merkle-DAG 유틸리티.
 */

export type SwarmShardKind = "data" | "parity";

export interface MerkleProofStep {
  readonly position: "left" | "right";
  readonly siblingHashHex: string;
}

export interface SwarmEncodedShard {
  readonly shardIndex: number;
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
    if ((value & 0x100) !== 0) {
      value ^= 0x11d;
    }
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
  if (value === 0) {
    throw new RangeError("GF(2^8)에서 0의 역원은 존재하지 않습니다.");
  }
  return GF_EXP[255 - (GF_LOG[value] ?? 0)] ?? 1;
}

export function cauchyCoefficient(
  dataShardCount: number,
  parityIndex: number,
  dataIndex: number,
): number {
  const x = dataShardCount + parityIndex;
  const y = dataIndex;
  return gfInv(x ^ y);
}

export function buildEncodingRow(shardIndex: number, dataShardCount: number): Uint8Array {
  const row = new Uint8Array(dataShardCount);
  if (shardIndex < dataShardCount) {
    row[shardIndex] = 1;
    return row;
  }
  const parityIndex = shardIndex - dataShardCount;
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
    if (pivotRow === -1) {
      throw new Error("GF(2^8) 복구 행렬이 가역이 아닙니다.");
    }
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
    if (!pivotLeftRow || !pivotRightRow) {
      throw new Error("GF(2^8) 피벗 행을 찾을 수 없습니다.");
    }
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

function getSubtleCrypto(): SubtleCrypto {
  if (typeof globalThis.crypto === "undefined" || !globalThis.crypto.subtle) {
    throw new Error("Web Crypto subtle API를 사용할 수 없는 런타임입니다.");
  }
  return globalThis.crypto.subtle;
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

export function bytesToHex(bytes: Uint8Array): string {
  let hex = "";
  for (const byte of bytes) {
    hex += byte.toString(16).padStart(2, "0");
  }
  return hex;
}

function hexToBytes(hex: string): Uint8Array | null {
  if (hex.length % 2 !== 0 || !/^[0-9a-fA-F]+$/.test(hex)) return null;
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i += 1) {
    out[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

export function constantTimeHexEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

export async function sha256Bytes(data: Uint8Array): Promise<Uint8Array> {
  const digest = await getSubtleCrypto().digest("SHA-256", toArrayBuffer(data));
  return new Uint8Array(digest);
}

export async function hashShardLeaf(
  shardIndex: number,
  kind: SwarmShardKind,
  payload: Uint8Array,
): Promise<Uint8Array> {
  const framed = new Uint8Array(1 + 4 + 1 + payload.byteLength);
  framed[0] = 0x00;
  new DataView(framed.buffer).setUint32(1, shardIndex >>> 0, false);
  framed[5] = kind === "parity" ? 1 : 0;
  framed.set(payload, 6);
  return sha256Bytes(framed);
}

async function hashMerkleNode(left: Uint8Array, right: Uint8Array): Promise<Uint8Array> {
  const framed = new Uint8Array(1 + left.byteLength + right.byteLength);
  framed[0] = 0x01;
  framed.set(left, 1);
  framed.set(right, 1 + left.byteLength);
  return sha256Bytes(framed);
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

export async function verifyShardMerkleProof(
  shard: SwarmEncodedShard,
  expectedMerkleRootHex: string,
  expectedChunkBytes: number,
  expectedDataShardCount: number,
  expectedTotalShardCount: number,
): Promise<boolean> {
  if (
    !Number.isInteger(shard.shardIndex) ||
    shard.shardIndex < 0 ||
    shard.shardIndex >= expectedTotalShardCount
  ) {
    return false;
  }
  const expectedKind: SwarmShardKind =
    shard.shardIndex < expectedDataShardCount ? "data" : "parity";
  if (shard.kind !== expectedKind) return false;
  if (shard.payload.byteLength !== expectedChunkBytes || shard.byteLength !== expectedChunkBytes) {
    return false;
  }

  let current = await hashShardLeaf(shard.shardIndex, shard.kind, shard.payload);
  if (!constantTimeHexEqual(bytesToHex(current), shard.leafHashHex)) return false;

  for (const step of shard.merkleProof) {
    const sibling = hexToBytes(step.siblingHashHex);
    if (!sibling || sibling.byteLength !== 32) return false;
    current =
      step.position === "left"
        ? await hashMerkleNode(sibling, current)
        : await hashMerkleNode(current, sibling);
  }
  return constantTimeHexEqual(bytesToHex(current), expectedMerkleRootHex);
}
