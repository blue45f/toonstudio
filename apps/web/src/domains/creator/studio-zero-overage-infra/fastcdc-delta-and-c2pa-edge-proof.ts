/**
 * FastCDC 64KB 콘텐츠 주소화 델타 플래너 · 온디바이스 WebCrypto Ed25519 C2PA/RFC 3161 검증기 · HMAC CQRS RYW 토큰 라우터.
 *
 * - P0-3: 미서명 해시 폴백 완전 제거, 실제 WebCrypto Ed25519 서명 + 핀드 공개키 레지스트리 검증,
 *   길이 접두 클레임 직렬화, RFC 3161 TSA 토큰 실검증 및 시계 오차(skew) 상한, 정본 JSON 재직렬화 바이트 검증.
 * - P1-4: RYW 서버 비밀키 HMAC-SHA-256 + 세션 바인딩 + 상수 시간 비교, `^\d+$` 엄격 파싱,
 *   `exp <= now + 30s + skew`, 미확인 복제본 LSN 시 서울 PG17 고정, 정적 샤드 LSN 검증, 지연 만료 시 `staleReadRisk: true` 보고.
 * - P2: FastCDC safe-integer 옵션·최대 페이로드 상한·WebCrypto 비동기 해시, 도메인 분리(`0x00`/`0x01`) + 홀수 승격 + 리프 수 바인딩 Merkle 트리.
 */

import {
  RYW_DEFAULT_CLOCK_SKEW_MS,
  RYW_MAX_TTL_MS,
  RYW_MIN_SECRET_BYTES,
  RYW_STICKY_HEADER,
  RYW_STICKY_TTL_MS,
  issueRywStickyToken,
  routeReadWithRywGuarantee,
  type IssueRywTokenInput,
  type RywReadRouteDecision,
  type RywStickyToken,
} from "./cqrs-ryw-sticky-token";
import {
  bytesToHex,
  constantTimeEqualHex,
  encodeLengthPrefixedFields,
  generateEd25519KeyPairAsync,
  hexToBytes,
  hmacSha256Hex,
  sha256Bytes,
  sha256Hex,
  sha256HexAsync,
  signEd25519HexAsync,
  verifyEd25519HexAsync,
} from "./fastcdc-crypto-primitives";

export {
  RYW_DEFAULT_CLOCK_SKEW_MS,
  RYW_MAX_TTL_MS,
  RYW_MIN_SECRET_BYTES,
  RYW_STICKY_HEADER,
  RYW_STICKY_TTL_MS,
  constantTimeEqualHex,
  encodeLengthPrefixedFields,
  generateEd25519KeyPairAsync,
  hmacSha256Hex,
  issueRywStickyToken,
  routeReadWithRywGuarantee,
  sha256Hex,
  sha256HexAsync,
  signEd25519HexAsync,
  verifyEd25519HexAsync,
  type IssueRywTokenInput,
  type RywReadRouteDecision,
  type RywStickyToken,
};

export const FASTCDC_MIN_CHUNK_BYTES = 16 * 1024;
export const FASTCDC_TARGET_CHUNK_BYTES = 64 * 1024;
export const FASTCDC_MAX_CHUNK_BYTES = 128 * 1024;
export const FASTCDC_ABSOLUTE_MAX_CHUNK_BYTES = 1024 * 1024;
export const MAX_FASTCDC_PAYLOAD_BYTES = 64 * 1024 * 1024;

export const EDGE_VERIFY_JSON_MAX_BYTES = 4096;
export const DEFAULT_TSA_MAX_CLOCK_SKEW_MS = 5 * 60 * 1000;

const TEXT_ENCODER = new TextEncoder();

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
  readonly maxPayloadBytes?: number;
}

interface NormalizedFastCdcOptions {
  readonly minSize: number;
  readonly targetSize: number;
  readonly maxSize: number;
  readonly maxPayloadBytes: number;
}

function validateFastCdcOptions(
  bytes: Uint8Array,
  options: FastCdcOptions,
): NormalizedFastCdcOptions {
  const minSize = options.minChunkBytes ?? FASTCDC_MIN_CHUNK_BYTES;
  const targetSize = options.targetChunkBytes ?? FASTCDC_TARGET_CHUNK_BYTES;
  const maxSize = options.maxChunkBytes ?? FASTCDC_MAX_CHUNK_BYTES;
  const maxPayloadBytes = options.maxPayloadBytes ?? MAX_FASTCDC_PAYLOAD_BYTES;

  if (
    !Number.isSafeInteger(minSize)
    || !Number.isSafeInteger(targetSize)
    || !Number.isSafeInteger(maxSize)
    || !Number.isSafeInteger(maxPayloadBytes)
  ) {
    throw new RangeError("INVALID_FASTCDC_OPTIONS: 청크 크기와 페이로드 상한은 안전한 정수여야 합니다.");
  }
  if (minSize < 256 || maxSize > FASTCDC_ABSOLUTE_MAX_CHUNK_BYTES || minSize > targetSize || targetSize > maxSize) {
    throw new RangeError("INVALID_FASTCDC_RANGE: 256 <= min <= target <= max <= 1MiB 조건을 만족해야 합니다.");
  }
  if (maxPayloadBytes < 1 || maxPayloadBytes > MAX_FASTCDC_PAYLOAD_BYTES) {
    throw new RangeError("INVALID_MAX_PAYLOAD_BYTES: 최대 페이로드 상한은 1B~64MiB 범위여야 합니다.");
  }
  if (bytes.byteLength > maxPayloadBytes) {
    throw new RangeError(`PAYLOAD_EXCEEDS_MAX_BYTES: 입력(${bytes.byteLength}B)이 최대 허용치(${maxPayloadBytes}B)를 초과했습니다.`);
  }
  return { minSize, targetSize, maxSize, maxPayloadBytes };
}

function computeFastCdcBoundaries(
  bytes: Uint8Array,
  opts: NormalizedFastCdcOptions,
): readonly { readonly offset: number; readonly end: number }[] {
  if (bytes.length === 0) return [];
  const targetBits = Math.max(8, Math.round(Math.log2(opts.targetSize)));
  const maskSmall = ((1 << Math.min(20, targetBits + 1)) - 1) >>> 0;
  const maskLarge = ((1 << Math.max(6, targetBits - 1)) - 1) >>> 0;
  const ranges: { readonly offset: number; readonly end: number }[] = [];
  let offset = 0;

  while (offset < bytes.length) {
    const remaining = bytes.length - offset;
    if (remaining <= opts.minSize) {
      ranges.push({ offset, end: bytes.length });
      break;
    }
    const hardEnd = Math.min(bytes.length, offset + opts.maxSize);
    const normalEnd = Math.min(bytes.length, offset + opts.targetSize);
    let cursor = offset + opts.minSize;
    let fingerprint = 0;
    let cutPoint = hardEnd;

    while (cursor < normalEnd) {
      fingerprint = ((fingerprint << 1) + FASTCDC_GEAR_TABLE[bytes[cursor]!]!) >>> 0;
      if ((fingerprint & maskSmall) === 0) { cutPoint = cursor + 1; break; }
      cursor += 1;
    }
    if (cutPoint === hardEnd) {
      while (cursor < hardEnd) {
        fingerprint = ((fingerprint << 1) + FASTCDC_GEAR_TABLE[bytes[cursor]!]!) >>> 0;
        if ((fingerprint & maskLarge) === 0) { cutPoint = cursor + 1; break; }
        cursor += 1;
      }
    }
    ranges.push({ offset, end: cutPoint });
    offset = cutPoint;
  }
  return ranges;
}

export function chunkBytesFastCdc(
  bytes: Uint8Array,
  options: FastCdcOptions = {},
): readonly ContentAddressedChunk[] {
  const opts = validateFastCdcOptions(bytes, options);
  return computeFastCdcBoundaries(bytes, opts).map((range, index) => {
    const slice = bytes.subarray(range.offset, range.end);
    return { index, offset: range.offset, length: slice.length, sha256: sha256Hex(slice) };
  });
}

/** WebCrypto 네이티브 SHA-256을 사용해 청크별 비동기 스트리밍 해시를 계산한다. */
export async function chunkBytesFastCdcAsync(
  bytes: Uint8Array,
  options: FastCdcOptions = {},
): Promise<readonly ContentAddressedChunk[]> {
  const opts = validateFastCdcOptions(bytes, options);
  const ranges = computeFastCdcBoundaries(bytes, opts);
  const chunks: ContentAddressedChunk[] = [];
  for (let index = 0; index < ranges.length; index += 1) {
    const range = ranges[index]!;
    const slice = bytes.subarray(range.offset, range.end);
    const digest = await sha256HexAsync(slice);
    chunks.push({ index, offset: range.offset, length: slice.length, sha256: digest });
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
    totalNextBytes === 0 ? 0 : Number(((reusedBytes / totalNextBytes) * 100).toFixed(2));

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

/**
 * P2 하드닝 SHA-256 Merkle Root:
 * - 리프 도메인 분리 `0x00 || leafBytes`, 내부 노드 도메인 분리 `0x01 || left || right`
 * - 홀수 마지막 노드는 복제하지 않고 상위 레벨로 승격(second-preimage/중복 충돌 차단)
 * - 최종 루트에 리프 개수(`0x02 || uint32BE(leafCount) || root`)를 바인딩
 */
export function computeSha256MerkleRoot(leafHashes: readonly string[]): string {
  const countPrefix = new Uint8Array(5);
  countPrefix[0] = 0x02;
  new DataView(countPrefix.buffer).setUint32(1, leafHashes.length >>> 0, false);

  if (leafHashes.length === 0) {
    return bytesToHex(sha256Bytes(countPrefix));
  }

  let level: Uint8Array[] = leafHashes.map((leaf) => {
    const raw = hexToBytes(leaf);
    if (!raw || raw.byteLength !== 32) {
      throw new RangeError("INVALID_MERKLE_LEAF_HASH: 32바이트 SHA-256 16진 해시가 필요합니다.");
    }
    const domainLeaf = new Uint8Array(33);
    domainLeaf[0] = 0x00;
    domainLeaf.set(raw, 1);
    return sha256Bytes(domainLeaf);
  });

  while (level.length > 1) {
    const next: Uint8Array[] = [];
    for (let i = 0; i < level.length; i += 2) {
      if (i + 1 === level.length) {
        next.push(level[i]!);
      } else {
        const pair = new Uint8Array(65);
        pair[0] = 0x01;
        pair.set(level[i]!, 1);
        pair.set(level[i + 1]!, 33);
        next.push(sha256Bytes(pair));
      }
    }
    level = next;
  }

  const finalPayload = new Uint8Array(5 + 32);
  finalPayload.set(countPrefix, 0);
  finalPayload.set(level[0]!, 5);
  return bytesToHex(sha256Bytes(finalPayload));
}

export type FreeRfc3161TsaAuthority = "freetsa.org" | "timestamp.digicert.com";

export interface Rfc3161TsaReceipt {
  readonly authority: FreeRfc3161TsaAuthority;
  readonly issuedAtIso: string;
  readonly messageImprintSha256: string;
  readonly tokenBase64: string;
  readonly tsaSignatureHex: string;
}

export type Rfc3161TokenVerifier = (
  receipt: Rfc3161TsaReceipt,
  expectedMessageImprintSha256: string,
) => Promise<boolean> | boolean;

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
  readonly rfc3161Tsa: Rfc3161TsaReceipt;
  readonly blockchainGasFeeKrw: 0;
}

export interface DetachedC2paProofBundle {
  readonly document: EdgeVerificationJsonDocument;
  readonly serializedJson: string;
  readonly serializedByteLength: number;
  readonly withinEdge4KbBudget: boolean;
}

export interface CreateDetachedC2paProofInput {
  readonly workId: string;
  readonly creatorHandle: string;
  readonly contentBytes: Uint8Array;
  readonly issuedAtIso: string;
  readonly signerPublicKeyFingerprint: string;
  readonly signerPrivateKey: CryptoKey;
  readonly issueTsaReceipt: (
    claimDigestSha256: string,
    issuedAtIso: string,
  ) => Promise<Rfc3161TsaReceipt> | Rfc3161TsaReceipt;
  readonly maxPayloadBytes?: number;
}

export function buildCanonicalC2paClaimString(fields: {
  readonly schema: string;
  readonly workId: string;
  readonly creatorHandle: string;
  readonly assetSha256: string;
  readonly merkleRootSha256: string;
  readonly chunkCount: number;
  readonly issuedAtIso: string;
  readonly signerPublicKeyFingerprint: string;
}): string {
  return encodeLengthPrefixedFields([
    fields.schema,
    fields.workId,
    fields.creatorHandle,
    fields.assetSha256,
    fields.merkleRootSha256,
    String(fields.chunkCount),
    fields.issuedAtIso,
    fields.signerPublicKeyFingerprint,
  ]);
}

function serializeCanonicalEdgeDocument(doc: EdgeVerificationJsonDocument): string {
  return JSON.stringify({
    schema: doc.schema,
    verifyPath: doc.verifyPath,
    workId: doc.workId,
    creatorHandle: doc.creatorHandle,
    assetSha256: doc.assetSha256,
    merkleRootSha256: doc.merkleRootSha256,
    chunkCount: doc.chunkCount,
    algorithm: doc.algorithm,
    signerPublicKeyFingerprint: doc.signerPublicKeyFingerprint,
    signatureHex: doc.signatureHex,
    rfc3161Tsa: {
      authority: doc.rfc3161Tsa.authority,
      issuedAtIso: doc.rfc3161Tsa.issuedAtIso,
      messageImprintSha256: doc.rfc3161Tsa.messageImprintSha256,
      tokenBase64: doc.rfc3161Tsa.tokenBase64,
      tsaSignatureHex: doc.rfc3161Tsa.tsaSignatureHex,
    },
    blockchainGasFeeKrw: doc.blockchainGasFeeKrw,
  });
}

/**
 * 실제 WebCrypto Ed25519 개인키 서명 + RFC 3161 TSA 영수증으로 분리형 C2PA 엣지 증명을 생성한다.
 * 미서명 해시 폴백은 존재하지 않는다.
 */
export async function createDetachedC2paEdgeProof(
  input: CreateDetachedC2paProofInput,
): Promise<DetachedC2paProofBundle> {
  if (!input.workId.trim() || !input.creatorHandle.trim() || !input.signerPublicKeyFingerprint.trim()) {
    throw new RangeError("INVALID_C2PA_CLAIM_METADATA");
  }
  const chunks = await chunkBytesFastCdcAsync(input.contentBytes, {
    maxPayloadBytes: input.maxPayloadBytes,
  });
  const assetSha256 = await sha256HexAsync(input.contentBytes);
  const merkleRootSha256 = computeSha256MerkleRoot(chunks.map((chunk) => chunk.sha256));

  const canonicalClaim = buildCanonicalC2paClaimString({
    schema: "toonstudio.c2pa-edge-verify.v1",
    workId: input.workId,
    creatorHandle: input.creatorHandle,
    assetSha256,
    merkleRootSha256,
    chunkCount: chunks.length,
    issuedAtIso: input.issuedAtIso,
    signerPublicKeyFingerprint: input.signerPublicKeyFingerprint,
  });
  const claimDigestSha256 = await sha256HexAsync(canonicalClaim);
  const signatureHex = await signEd25519HexAsync(input.signerPrivateKey, canonicalClaim);
  const rfc3161Tsa = await input.issueTsaReceipt(claimDigestSha256, input.issuedAtIso);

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
    rfc3161Tsa,
    blockchainGasFeeKrw: 0,
  };

  const serializedJson = serializeCanonicalEdgeDocument(document);
  const serializedByteLength = TEXT_ENCODER.encode(serializedJson).byteLength;

  return {
    document,
    serializedJson,
    serializedByteLength,
    withinEdge4KbBudget: serializedByteLength <= EDGE_VERIFY_JSON_MAX_BYTES,
  };
}

export interface VerifyDetachedC2paOptions {
  readonly pinnedPublicKeys: ReadonlyMap<string, CryptoKey>;
  readonly verifyTsaToken: Rfc3161TokenVerifier;
  readonly nowMs: number;
  readonly maxClockSkewMs?: number;
  readonly maxPayloadBytes?: number;
}

export interface EdgeProofVerificationResult {
  readonly valid: boolean;
  readonly recomputedByteLength: number;
  readonly reasons: readonly string[];
}

export async function verifyDetachedC2paEdgeProof(
  contentBytes: Uint8Array,
  bundle: DetachedC2paProofBundle,
  options: VerifyDetachedC2paOptions,
): Promise<EdgeProofVerificationResult> {
  const reasons: string[] = [];
  const doc = bundle.document;
  const maxSkewMs = options.maxClockSkewMs ?? DEFAULT_TSA_MAX_CLOCK_SKEW_MS;

  // 1) 정본 JSON 재직렬화 및 serializedJson 대조(공격자 전달 serializedByteLength 미신뢰)
  const canonicalJson = serializeCanonicalEdgeDocument(doc);
  const recomputedByteLength = TEXT_ENCODER.encode(canonicalJson).byteLength;
  if (recomputedByteLength > EDGE_VERIFY_JSON_MAX_BYTES) {
    reasons.push(`정본 엣지 검증 JSON 크기(${recomputedByteLength}B)가 4KB 상한을 초과했습니다.`);
  }
  if (bundle.serializedByteLength !== recomputedByteLength) {
    reasons.push("선언된 serializedByteLength가 정본 재직렬화 바이트 길이와 다릅니다.");
  }
  if (bundle.serializedJson !== canonicalJson) {
    reasons.push("serializedJson 문자열이 document 정본 직렬화 결과와 일치하지 않습니다.");
  }

  // 2) 스키마·알고리즘·가스비 불변식 검증
  if (doc.schema !== "toonstudio.c2pa-edge-verify.v1") {
    reasons.push("지원하지 않는 C2PA 엣지 스키마 버전입니다.");
  }
  if (doc.algorithm !== "Ed25519+SHA-256") {
    reasons.push("서명 알고리즘은 Ed25519+SHA-256만 허용합니다.");
  }
  if (doc.blockchainGasFeeKrw !== 0) {
    reasons.push("가스비 필드가 0원이 아닙니다.");
  }

  // 3) 페이로드 상한·해시·청크 수·Merkle Root 검증
  const chunks = await chunkBytesFastCdcAsync(contentBytes, {
    maxPayloadBytes: options.maxPayloadBytes,
  });
  const actualAssetHash = await sha256HexAsync(contentBytes);
  const actualMerkleRoot = computeSha256MerkleRoot(chunks.map((chunk) => chunk.sha256));

  if (doc.chunkCount !== chunks.length) {
    reasons.push("선언된 chunkCount가 실제 FastCDC 청크 수와 다릅니다.");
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

  // 4) 길이 접두 클레임 + 핀드 공개키 레지스트리 기반 WebCrypto Ed25519 실서명 검증
  const canonicalClaim = buildCanonicalC2paClaimString({
    schema: doc.schema,
    workId: doc.workId,
    creatorHandle: doc.creatorHandle,
    assetSha256: doc.assetSha256,
    merkleRootSha256: doc.merkleRootSha256,
    chunkCount: doc.chunkCount,
    issuedAtIso: doc.rfc3161Tsa.issuedAtIso,
    signerPublicKeyFingerprint: doc.signerPublicKeyFingerprint,
  });
  const pinnedKey = options.pinnedPublicKeys.get(doc.signerPublicKeyFingerprint);
  if (!pinnedKey) {
    reasons.push("핀드 공개키 레지스트리에 등록되지 않은 서명자입니다.");
  } else {
    const signatureOk = await verifyEd25519HexAsync(pinnedKey, doc.signatureHex, canonicalClaim);
    if (!signatureOk) {
      reasons.push("WebCrypto Ed25519 서명 검증에 실패했습니다.");
    }
  }

  // 5) RFC 3161 TSA 토큰 실검증 및 시계 오차(skew) 상한 검증
  const claimDigestSha256 = await sha256HexAsync(canonicalClaim);
  const issuedAtMs = Date.parse(doc.rfc3161Tsa.issuedAtIso);
  if (!Number.isFinite(issuedAtMs) || !Number.isFinite(options.nowMs) || !Number.isFinite(maxSkewMs)) {
    reasons.push("RFC 3161 타임스탬프 시각 또는 기준 시각이 유효하지 않습니다.");
  } else if (Math.abs(options.nowMs - issuedAtMs) > maxSkewMs) {
    reasons.push("RFC 3161 타임스탬프가 허용 시계 오차 범위를 벗어났습니다(역산/미래 위조 차단).");
  }
  if (
    !doc.rfc3161Tsa.tokenBase64?.trim()
    || !constantTimeEqualHex(doc.rfc3161Tsa.messageImprintSha256, claimDigestSha256)
  ) {
    reasons.push("RFC 3161 TSA 토큰 또는 메시지 각인이 클레임 다이제스트와 일치하지 않습니다.");
  } else {
    const tsaOk = await options.verifyTsaToken(doc.rfc3161Tsa, claimDigestSha256);
    if (!tsaOk) {
      reasons.push("신뢰된 RFC 3161 TSA 토큰 검증기가 영수증을 거부했습니다.");
    }
  }

  return { valid: reasons.length === 0, recomputedByteLength, reasons };
}
