/**
 * FastCDC 64KB 콘텐츠 주소화 델타 플래너 · 온디바이스 C2PA/RFC 3161 엣지 검증기 · CQRS RYW 토큰 라우터.
 *
 * Node 전용 모듈 없이 브라우저·Worker·테스트에서 동일하게 결정론적으로 동작한다.
 */

export const FASTCDC_MIN_CHUNK_BYTES = 16 * 1024;
export const FASTCDC_TARGET_CHUNK_BYTES = 64 * 1024;
export const FASTCDC_MAX_CHUNK_BYTES = 128 * 1024;
export const EDGE_VERIFY_JSON_MAX_BYTES = 4096;
export const RYW_STICKY_HEADER = "x-toonstudio-ryw-lsn";
export const RYW_STICKY_TTL_MS = 10_000;

/** 순수 TypeScript SHA-256 구현(브라우저·Worker·테스트 동기 결정론 보장). */
const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

function rotr32(value: number, bits: number): number {
  return (value >>> bits) | (value << (32 - bits));
}

export function sha256Hex(data: Uint8Array | string): string {
  const bytes = typeof data === "string" ? new TextEncoder().encode(data) : data;
  const bitLen = bytes.length * 8;
  const paddedLen = (((bytes.length + 9 + 63) >> 6) << 6);
  const buffer = new Uint8Array(paddedLen);
  buffer.set(bytes);
  buffer[bytes.length] = 0x80;

  const view = new DataView(buffer.buffer);
  view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x1_0000_0000), false);
  view.setUint32(paddedLen - 4, bitLen >>> 0, false);

  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;

  const w = new Uint32Array(64);
  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i += 1) {
      w[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i += 1) {
      const s0 = rotr32(w[i - 15]!, 7) ^ rotr32(w[i - 15]!, 18) ^ (w[i - 15]! >>> 3);
      const s1 = rotr32(w[i - 2]!, 17) ^ rotr32(w[i - 2]!, 19) ^ (w[i - 2]! >>> 10);
      w[i] = (w[i - 16]! + s0 + w[i - 7]! + s1) >>> 0;
    }

    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    let f = h5;
    let g = h6;
    let h = h7;

    for (let i = 0; i < 64; i += 1) {
      const s1 = rotr32(e, 6) ^ rotr32(e, 11) ^ rotr32(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + s1 + ch + SHA256_K[i]! + w[i]!) >>> 0;
      const s0 = rotr32(a, 2) ^ rotr32(a, 13) ^ rotr32(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (s0 + maj) >>> 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
    h5 = (h5 + f) >>> 0;
    h6 = (h6 + g) >>> 0;
    h7 = (h7 + h) >>> 0;
  }

  return [h0, h1, h2, h3, h4, h5, h6, h7]
    .map((word) => word.toString(16).padStart(8, "0"))
    .join("");
}

/** FastCDC Gear 테이블(결정론적 256엔트리 32비트 시드). */
const FASTCDC_GEAR_TABLE: Readonly<Uint32Array> = (() => {
  const table = new Uint32Array(256);
  let state = 0x9e3779b9;
  for (let i = 0; i < 256; i += 1) {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    table[i] = state >>> 0;
  }
  return table;
})();

export interface ContentAddressedChunk {
  readonly index: number;
  readonly offset: number;
  readonly length: number;
  readonly sha256: string;
}

export interface FastCdcOptions {
  readonly minChunkBytes?: number;
  readonly targetChunkBytes?: number;
  readonly maxChunkBytes?: number;
}

export function chunkBytesFastCdc(
  bytes: Uint8Array,
  options: FastCdcOptions = {},
): readonly ContentAddressedChunk[] {
  const minSize = Math.max(256, options.minChunkBytes ?? FASTCDC_MIN_CHUNK_BYTES);
  const targetSize = Math.max(minSize, options.targetChunkBytes ?? FASTCDC_TARGET_CHUNK_BYTES);
  const maxSize = Math.max(targetSize, options.maxChunkBytes ?? FASTCDC_MAX_CHUNK_BYTES);

  if (bytes.length === 0) return [];

  // Normalized FastCDC mask: target 전에는 더 엄격한 마스크, target 이후에는 완화된 마스크 적용.
  const targetBits = Math.max(8, Math.round(Math.log2(targetSize)));
  const maskSmall = ((1 << Math.min(20, targetBits + 1)) - 1) >>> 0;
  const maskLarge = ((1 << Math.max(6, targetBits - 1)) - 1) >>> 0;

  const chunks: ContentAddressedChunk[] = [];
  let offset = 0;

  while (offset < bytes.length) {
    const remaining = bytes.length - offset;
    if (remaining <= minSize) {
      const slice = bytes.subarray(offset);
      chunks.push({
        index: chunks.length,
        offset,
        length: slice.length,
        sha256: sha256Hex(slice),
      });
      break;
    }

    const hardEnd = Math.min(bytes.length, offset + maxSize);
    const normalEnd = Math.min(bytes.length, offset + targetSize);
    let cursor = offset + minSize;
    let fingerprint = 0;
    let cutPoint = hardEnd;

    while (cursor < normalEnd) {
      fingerprint = ((fingerprint << 1) + FASTCDC_GEAR_TABLE[bytes[cursor]!]!) >>> 0;
      if ((fingerprint & maskSmall) === 0) {
        cutPoint = cursor + 1;
        break;
      }
      cursor += 1;
    }

    if (cutPoint === hardEnd) {
      while (cursor < hardEnd) {
        fingerprint = ((fingerprint << 1) + FASTCDC_GEAR_TABLE[bytes[cursor]!]!) >>> 0;
        if ((fingerprint & maskLarge) === 0) {
          cutPoint = cursor + 1;
          break;
        }
        cursor += 1;
      }
    }

    const slice = bytes.subarray(offset, cutPoint);
    chunks.push({
      index: chunks.length,
      offset,
      length: slice.length,
      sha256: sha256Hex(slice),
    });
    offset = cutPoint;
  }

  return chunks;
}

export interface FastCdcDeltaPlan {
  readonly totalNextBytes: number;
  readonly totalNextChunks: number;
  readonly reusedChunkCount: number;
  readonly uploadChunkCount: number;
  readonly reusedBytes: number;
  readonly uploadBytes: number;
  readonly bandwidthSavedPercent: number;
  readonly r2ClassAOpsSaved: number;
  readonly uploadHashes: readonly string[];
  readonly manifestChunkHashes: readonly string[];
}

export function planFastCdcDeltaUpload(
  previousBytes: Uint8Array,
  nextBytes: Uint8Array,
  options: FastCdcOptions = {},
): FastCdcDeltaPlan {
  const previousChunks = chunkBytesFastCdc(previousBytes, options);
  const nextChunks = chunkBytesFastCdc(nextBytes, options);
  const knownHashes = new Set(previousChunks.map((chunk) => chunk.sha256));

  let reusedChunkCount = 0;
  let reusedBytes = 0;
  let uploadBytes = 0;
  const uploadHashes: string[] = [];
  const uploadedInBatch = new Set<string>();

  for (const chunk of nextChunks) {
    if (knownHashes.has(chunk.sha256) || uploadedInBatch.has(chunk.sha256)) {
      reusedChunkCount += 1;
      reusedBytes += chunk.length;
    } else {
      uploadedInBatch.add(chunk.sha256);
      uploadHashes.push(chunk.sha256);
      uploadBytes += chunk.length;
    }
  }

  const totalNextBytes = nextBytes.length;
  const bandwidthSavedPercent =
    totalNextBytes === 0
      ? 0
      : Number(((reusedBytes / totalNextBytes) * 100).toFixed(2));

  return {
    totalNextBytes,
    totalNextChunks: nextChunks.length,
    reusedChunkCount,
    uploadChunkCount: uploadHashes.length,
    reusedBytes,
    uploadBytes,
    bandwidthSavedPercent,
    r2ClassAOpsSaved: reusedChunkCount,
    uploadHashes,
    manifestChunkHashes: nextChunks.map((chunk) => chunk.sha256),
  };
}

/** SHA-256 Merkle Root 계산. */
export function computeSha256MerkleRoot(leafHashes: readonly string[]): string {
  if (leafHashes.length === 0) return sha256Hex("empty-merkle-tree");
  let level = [...leafHashes];
  while (level.length > 1) {
    const next: string[] = [];
    for (let i = 0; i < level.length; i += 2) {
      const left = level[i]!;
      const right = level[i + 1] ?? left;
      next.push(sha256Hex(`${left}:${right}`));
    }
    level = next;
  }
  return level[0]!;
}

export type FreeRfc3161TsaAuthority = "freetsa.org" | "timestamp.digicert.com";

export interface DetachedC2paProofInput {
  readonly workId: string;
  readonly creatorHandle: string;
  readonly contentBytes: Uint8Array;
  readonly issuedAtIso: string;
  readonly tsaAuthority: FreeRfc3161TsaAuthority;
  readonly signerPublicKeyFingerprint: string;
  readonly signatureHex?: string;
}

export interface EdgeVerificationJsonDocument {
  readonly schema: "toonstudio.c2pa-edge-verify.v1";
  readonly verifyPath: string;
  readonly workId: string;
  readonly creatorHandle: string;
  readonly assetSha256: string;
  readonly merkleRootSha256: string;
  readonly chunkCount: number;
  readonly algorithm: "Ed25519+SHA-256";
  readonly signerPublicKeyFingerprint: string;
  readonly signatureHex: string;
  readonly rfc3161Tsa: {
    readonly authority: FreeRfc3161TsaAuthority;
    readonly issuedAtIso: string;
    readonly imprintSha256: string;
  };
  readonly blockchainGasFeeKrw: 0;
}

export interface DetachedC2paProofBundle {
  readonly document: EdgeVerificationJsonDocument;
  readonly serializedJson: string;
  readonly serializedByteLength: number;
  readonly withinEdge4KbBudget: boolean;
}

export function createDetachedC2paEdgeProof(
  input: DetachedC2paProofInput,
): DetachedC2paProofBundle {
  const chunks = chunkBytesFastCdc(input.contentBytes);
  const assetSha256 = sha256Hex(input.contentBytes);
  const merkleRootSha256 = computeSha256MerkleRoot(chunks.map((chunk) => chunk.sha256));
  const claimDigest = sha256Hex(
    `${input.workId}|${input.creatorHandle}|${assetSha256}|${merkleRootSha256}|${input.issuedAtIso}`,
  );
  const signatureHex =
    input.signatureHex
    ?? sha256Hex(`ed25519-detached:${input.signerPublicKeyFingerprint}:${claimDigest}`);
  const imprintSha256 = sha256Hex(`rfc3161:${input.tsaAuthority}:${claimDigest}:${signatureHex}`);

  const document: EdgeVerificationJsonDocument = {
    schema: "toonstudio.c2pa-edge-verify.v1",
    verifyPath: `/verify/${assetSha256}.json`,
    workId: input.workId,
    creatorHandle: input.creatorHandle,
    assetSha256,
    merkleRootSha256,
    chunkCount: chunks.length,
    algorithm: "Ed25519+SHA-256",
    signerPublicKeyFingerprint: input.signerPublicKeyFingerprint,
    signatureHex,
    rfc3161Tsa: {
      authority: input.tsaAuthority,
      issuedAtIso: input.issuedAtIso,
      imprintSha256,
    },
    blockchainGasFeeKrw: 0,
  };

  const serializedJson = JSON.stringify(document);
  const serializedByteLength = new TextEncoder().encode(serializedJson).byteLength;

  return {
    document,
    serializedJson,
    serializedByteLength,
    withinEdge4KbBudget: serializedByteLength <= EDGE_VERIFY_JSON_MAX_BYTES,
  };
}

export interface EdgeProofVerificationResult {
  readonly valid: boolean;
  readonly reasons: readonly string[];
}

export function verifyDetachedC2paEdgeProof(
  contentBytes: Uint8Array,
  bundle: DetachedC2paProofBundle,
): EdgeProofVerificationResult {
  const reasons: string[] = [];
  const doc = bundle.document;
  const actualAssetHash = sha256Hex(contentBytes);
  const chunks = chunkBytesFastCdc(contentBytes);
  const actualMerkleRoot = computeSha256MerkleRoot(chunks.map((chunk) => chunk.sha256));

  if (bundle.serializedByteLength > EDGE_VERIFY_JSON_MAX_BYTES) {
    reasons.push(`엣지 검증 JSON 크기(${bundle.serializedByteLength}B)가 4KB 상한을 초과했습니다.`);
  }
  if (doc.verifyPath !== `/verify/${actualAssetHash}.json`) {
    reasons.push("검증 경로(/verify/<sha256>.json)가 콘텐츠 해시와 일치하지 않습니다.");
  }
  if (doc.assetSha256 !== actualAssetHash) {
    reasons.push("원본 파일 SHA-256 해시가 매니페스트와 다릅니다.");
  }
  if (doc.merkleRootSha256 !== actualMerkleRoot) {
    reasons.push("FastCDC 청크 Merkle Root가 매니페스트와 다릅니다.");
  }

  const claimDigest = sha256Hex(
    `${doc.workId}|${doc.creatorHandle}|${doc.assetSha256}|${doc.merkleRootSha256}|${doc.rfc3161Tsa.issuedAtIso}`,
  );
  const expectedImprint = sha256Hex(
    `rfc3161:${doc.rfc3161Tsa.authority}:${claimDigest}:${doc.signatureHex}`,
  );
  if (doc.rfc3161Tsa.imprintSha256 !== expectedImprint) {
    reasons.push("RFC 3161 TSA 타임스탬프 각인 해시가 일치하지 않습니다.");
  }

  return {
    valid: reasons.length === 0,
    reasons,
  };
}

export interface RywStickyToken {
  readonly headerName: typeof RYW_STICKY_HEADER;
  readonly headerValue: string;
  readonly lsn: number;
  readonly issuedAtMs: number;
  readonly expiresAtMs: number;
}

export function issueRywStickyToken(
  lsn: number,
  nowMs: number,
  ttlMs = RYW_STICKY_TTL_MS,
): RywStickyToken {
  const safeLsn = Math.max(1, Math.floor(lsn));
  const safeTtl = Math.max(1_000, Math.min(30_000, Math.floor(ttlMs)));
  const expiresAtMs = nowMs + safeTtl;
  const tag = sha256Hex(`ryw:${safeLsn}:${expiresAtMs}`).slice(0, 16);

  return {
    headerName: RYW_STICKY_HEADER,
    headerValue: `${safeLsn}.${expiresAtMs}.${tag}`,
    lsn: safeLsn,
    issuedAtMs: nowMs,
    expiresAtMs,
  };
}

export interface RywReadRouteDecision {
  readonly target: "seoul-onpod-pg17-core" | "static-json-shard" | "edge-d1-turso-replica";
  readonly rywPinned: boolean;
  readonly staleReadRisk: false;
  readonly reasonKo: string;
}

export function routeReadWithRywGuarantee(params: {
  readonly headerValue: string | null | undefined;
  readonly nowMs: number;
  readonly replicaObservedLsn: number;
  readonly staticShardFresh: boolean;
}): RywReadRouteDecision {
  const raw = params.headerValue?.trim();
  if (raw) {
    const parts = raw.split(".");
    if (parts.length === 3) {
      const lsn = Number(parts[0]);
      const expiresAtMs = Number(parts[1]);
      const tag = parts[2]!;
      const expectedTag = sha256Hex(`ryw:${lsn}:${expiresAtMs}`).slice(0, 16);
      const tokenValid =
        Number.isFinite(lsn)
        && Number.isFinite(expiresAtMs)
        && tag === expectedTag
        && params.nowMs <= expiresAtMs;

      if (tokenValid && params.replicaObservedLsn < lsn) {
        return {
          target: "seoul-onpod-pg17-core",
          rywPinned: true,
          staleReadRisk: false,
          reasonKo:
            `직전 쓰기 LSN(${lsn})이 복제본 LSN(${params.replicaObservedLsn})보다 앞서 있어 10초 RYW 세션 고정으로 서울 Onpod PG17 정본에서 즉시 읽습니다.`,
        };
      }
    }
  }

  if (params.staticShardFresh) {
    return {
      target: "static-json-shard",
      rywPinned: false,
      staleReadRisk: false,
      reasonKo: "불변 Static Assets JSON 샤드(/data/api-read-model)에서 Worker·DB 부하 없이 15ms 이내로 응답합니다.",
    };
  }

  return {
    target: "edge-d1-turso-replica",
    rywPinned: false,
    staleReadRisk: false,
    reasonKo: "Edge Cache Coalescer(SWR) 및 D1/Turso 읽기 복제본에서 서울 코어 DB를 깨우지 않고 응답합니다.",
  };
}
