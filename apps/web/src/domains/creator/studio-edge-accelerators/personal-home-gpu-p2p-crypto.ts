/**
 * 개인 홈 CPU+GPU P2P 원격 렌더 팜용 종단간 암호화(ECDH P-256 · HKDF-SHA256 · AES-256-GCM),
 * 10초 QR + 6자리 SAS 검증, FastCDC 델타 청킹 및 64KB 청크 SHA-256 무결성 검증기.
 */
import {
  FREE_PUBLIC_STUN_SERVERS,
  HOME_P2P_CIPHER_SUITE,
  HOME_P2P_DEFAULT_CHUNK_BYTES,
  HOME_P2P_DEFAULT_QR_TTL_MS,
  HOME_P2P_MAX_CHUNK_BYTES,
  HOME_P2P_PROTOCOL_VERSION,
  HOME_P2P_QR_MAX_TTL_MS,
  HOME_P2P_QR_MIN_TTL_MS,
  type AesGcmEncryptedEnvelope,
  type FastCdcChunkEntry,
  type FastCdcDeltaPlan,
  type HomePeerEcdhKeyPair,
  type HomePeerQrPairingPayload,
  type HomePeerTrustScope,
  type QrPairingDecodeResult,
  type TileChunkReassemblyResult,
  type VerifiedTileChunk,
  type VerifiedTileChunkBundle,
} from "./personal-home-gpu-p2p-types";

const TEXT_ENCODER = new TextEncoder();
const TEXT_DECODER = new TextDecoder();

// FastCDC 결정론적 256-엔트리 Gear 테이블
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

function getSubtleCrypto(): SubtleCrypto {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) throw new Error("WebCrypto SubtleCrypto를 사용할 수 없는 런타임입니다.");
  return subtle;
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

export function bytesToHex(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.byteLength; i += 1) out += bytes[i].toString(16).padStart(2, "0");
  return out;
}

export function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.byteLength; i += 1) binary += String.fromCharCode(bytes[i]);
  return btoa(binary).replace(/\+/gu, "-").replace(/\//gu, "_").replace(/=+$/u, "");
}

export function base64UrlToBytes(encoded: string): Uint8Array {
  const trimmed = encoded.trim();
  if (!trimmed || !/^[A-Za-z0-9_-]+$/u.test(trimmed)) {
    throw new Error("유효하지 않은 Base64url 인코딩입니다.");
  }
  const padded = trimmed.replace(/-/gu, "+").replace(/_/gu, "/")
    + "=".repeat((4 - (trimmed.length % 4)) % 4);
  const binary = atob(padded);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) out[i] = binary.charCodeAt(i);
  return out;
}

export async function computeSha256HexBytes(data: Uint8Array | string): Promise<string> {
  const bytes = typeof data === "string" ? TEXT_ENCODER.encode(data) : data;
  const digest = await getSubtleCrypto().digest("SHA-256", toArrayBuffer(bytes));
  return bytesToHex(new Uint8Array(digest));
}

export function generateRandomNonceHex(byteLength = 16): string {
  const bytes = new Uint8Array(Math.max(12, Math.min(64, Math.floor(byteLength))));
  globalThis.crypto.getRandomValues(bytes);
  return bytesToHex(bytes);
}

/** ECDH P-256 임시 세션 키쌍 생성 및 65바이트 uncompressed 공개키 내보내기. */
export async function generateHomePeerEcdhKeyPair(): Promise<HomePeerEcdhKeyPair> {
  const subtle = getSubtleCrypto();
  const keyPair = await subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
  const publicKeyRaw = new Uint8Array(await subtle.exportKey("raw", keyPair.publicKey));
  return {
    publicKey: keyPair.publicKey,
    privateKey: keyPair.privateKey,
    publicKeyRaw,
    publicKeyBase64Url: bytesToBase64Url(publicKeyRaw),
  };
}

function compareBytesLexicographically(a: Uint8Array, b: Uint8Array): number {
  const minLen = Math.min(a.byteLength, b.byteLength);
  for (let i = 0; i < minLen; i += 1) {
    if (a[i] !== b[i]) return a[i] - b[i];
  }
  return a.byteLength - b.byteLength;
}

/** 양쪽 ECDH P-256 공개키와 논스에서 대칭·결정론적 6자리 SAS 코드(`NNN-NNN`)를 유도한다. */
export async function deriveSixDigitSasCode(input: {
  readonly localPublicKeyRaw: Uint8Array;
  readonly remotePublicKeyRaw: Uint8Array;
  readonly sessionNonceHex: string;
}): Promise<string> {
  if (input.localPublicKeyRaw.byteLength !== 65 || input.remotePublicKeyRaw.byteLength !== 65) {
    throw new Error("ECDH P-256 raw 공개키는 65바이트 uncompressed 형식이어야 합니다.");
  }
  if (!/^[0-9a-f]{24,128}$/iu.test(input.sessionNonceHex.trim())) {
    throw new Error("sessionNonceHex는 24~128자리 16진수 문자열이어야 합니다.");
  }

  const ordered = compareBytesLexicographically(input.localPublicKeyRaw, input.remotePublicKeyRaw) <= 0
    ? [input.localPublicKeyRaw, input.remotePublicKeyRaw]
    : [input.remotePublicKeyRaw, input.localPublicKeyRaw];
  const nonceBytes = TEXT_ENCODER.encode(input.sessionNonceHex.trim().toLowerCase());
  const ikm = new Uint8Array(ordered[0].byteLength + ordered[1].byteLength + nonceBytes.byteLength);
  ikm.set(ordered[0], 0);
  ikm.set(ordered[1], ordered[0].byteLength);
  ikm.set(nonceBytes, ordered[0].byteLength + ordered[1].byteLength);

  const subtle = getSubtleCrypto();
  const baseKey = await subtle.importKey("raw", toArrayBuffer(ikm), "HKDF", false, ["deriveBits"]);
  const derivedBits = await subtle.deriveBits(
    {
      name: "HKDF",
      hash: "SHA-256",
      salt: toArrayBuffer(TEXT_ENCODER.encode("toonstudio-sas-salt-v1")),
      info: toArrayBuffer(TEXT_ENCODER.encode("toonstudio-home-p2p-sas-6digit")),
    },
    baseKey,
    32,
  );
  const padded = String(new DataView(derivedBits).getUint32(0, false) % 1_000_000).padStart(6, "0");
  return `${padded.slice(0, 3)}-${padded.slice(3, 6)}`;
}

/** 6자리 SAS 코드를 상수시간 비교로 검증한다. */
export function verifySixDigitSasHandshake(localSas: string, remoteSas: string): boolean {
  const a = localSas.replace(/[^0-9]/gu, "");
  const b = remoteSas.replace(/[^0-9]/gu, "");
  if (a.length !== 6 || b.length !== 6) return false;
  let diff = 0;
  for (let i = 0; i < 6; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** ECDH P-256 공유 비밀에서 HKDF-SHA256으로 세션 전용 AES-256-GCM 키를 유도한다. */
export async function deriveHomePeerAesGcmKey(input: {
  readonly localPrivateKey: CryptoKey;
  readonly remotePublicKeyRaw: Uint8Array;
  readonly sessionId: string;
  readonly sessionNonceHex: string;
}): Promise<CryptoKey> {
  const subtle = getSubtleCrypto();
  const remotePublicKey = await subtle.importKey(
    "raw",
    toArrayBuffer(input.remotePublicKeyRaw),
    { name: "ECDH", namedCurve: "P-256" },
    false,
    [],
  );
  const sharedBits = await subtle.deriveBits({ name: "ECDH", public: remotePublicKey }, input.localPrivateKey, 256);
  const hkdfKey = await subtle.importKey("raw", sharedBits, "HKDF", false, ["deriveKey"]);
  return subtle.deriveKey(
    {
      name: "HKDF",
      hash: "SHA-256",
      salt: toArrayBuffer(TEXT_ENCODER.encode(input.sessionNonceHex.trim().toLowerCase())),
      info: toArrayBuffer(TEXT_ENCODER.encode(`toonstudio-home-p2p-aes256gcm:${input.sessionId}`)),
    },
    hkdfKey,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

/** AES-256-GCM으로 제어·타일 페이로드를 AAD와 함께 종단간 암호화한다. */
export async function encryptP2pPayloadAesGcm(
  aesKey: CryptoKey,
  plaintext: Uint8Array,
  aadText: string,
): Promise<AesGcmEncryptedEnvelope> {
  const iv = new Uint8Array(12);
  globalThis.crypto.getRandomValues(iv);
  const encrypted = await getSubtleCrypto().encrypt(
    { name: "AES-GCM", iv: toArrayBuffer(iv), additionalData: toArrayBuffer(TEXT_ENCODER.encode(aadText)) },
    aesKey,
    toArrayBuffer(plaintext),
  );
  return {
    cipherSuite: HOME_P2P_CIPHER_SUITE,
    ivBase64Url: bytesToBase64Url(iv),
    ciphertextBase64Url: bytesToBase64Url(new Uint8Array(encrypted)),
    aadText,
  };
}

/** AES-256-GCM 암호문을 복호화하며 AAD 불일치·태그 변조 시 예외를 발생시킨다. */
export async function decryptP2pPayloadAesGcm(
  aesKey: CryptoKey,
  envelope: AesGcmEncryptedEnvelope,
  expectedAadText: string,
): Promise<Uint8Array> {
  if (envelope.aadText !== expectedAadText) {
    throw new Error("E2EE AAD 메타데이터가 일치하지 않아 복호화를 거부했습니다.");
  }
  const decrypted = await getSubtleCrypto().decrypt(
    {
      name: "AES-GCM",
      iv: toArrayBuffer(base64UrlToBytes(envelope.ivBase64Url)),
      additionalData: toArrayBuffer(TEXT_ENCODER.encode(expectedAadText)),
    },
    aesKey,
    toArrayBuffer(base64UrlToBytes(envelope.ciphertextBase64Url)),
  );
  return new Uint8Array(decrypted);
}

/** 10초 QR 페어링용 공개 메타데이터 토큰을 생성한다(개인키·시크릿 미포함). */
export function encodeHomePeerQrPairingPayload(input: {
  readonly sessionId: string;
  readonly issuerDeviceId: string;
  readonly trustScope: HomePeerTrustScope;
  readonly publicKeyBase64Url: string;
  readonly sessionNonceHex?: string;
  readonly stunServers?: readonly string[];
  readonly nowMs?: number;
  readonly ttlMs?: number;
}): { readonly qrUri: string; readonly payload: HomePeerQrPairingPayload } {
  const nowMs = input.nowMs ?? Date.now();
  const ttlMs = input.ttlMs ?? HOME_P2P_DEFAULT_QR_TTL_MS;
  if (ttlMs < HOME_P2P_QR_MIN_TTL_MS || ttlMs > HOME_P2P_QR_MAX_TTL_MS) {
    throw new Error(`QR 페어링 TTL은 ${HOME_P2P_QR_MIN_TTL_MS}ms ~ ${HOME_P2P_QR_MAX_TTL_MS}ms 범위여야 합니다.`);
  }
  if (base64UrlToBytes(input.publicKeyBase64Url).byteLength !== 65) {
    throw new Error("QR 페어링 공개키는 65바이트 P-256 uncompressed 키여야 합니다.");
  }
  const stunServers = (input.stunServers ?? FREE_PUBLIC_STUN_SERVERS).filter((s) => s.startsWith("stun:"));
  if (stunServers.length === 0) throw new Error("최소 1개 이상의 무료 STUN 서버(stun:...)가 필요합니다.");

  const payload: HomePeerQrPairingPayload = {
    protocol: HOME_P2P_PROTOCOL_VERSION,
    cipherSuite: HOME_P2P_CIPHER_SUITE,
    sessionId: input.sessionId.trim(),
    issuerDeviceId: input.issuerDeviceId.trim(),
    trustScope: input.trustScope,
    publicKeyBase64Url: input.publicKeyBase64Url.trim(),
    sessionNonceHex: input.sessionNonceHex ?? generateRandomNonceHex(16),
    stunServers,
    issuedAtMs: nowMs,
    expiresAtMs: nowMs + ttlMs,
  };
  const encoded = bytesToBase64Url(TEXT_ENCODER.encode(JSON.stringify(payload)));
  return { qrUri: `toonstudio-p2p://pair?v=1&d=${encoded}`, payload };
}

/** 스캔된 QR 페어링 URI를 검증·역직렬화하며 만료·시계 오차·유료 TURN 혼입을 차단한다. */
export function decodeHomePeerQrPairingPayload(
  qrUri: string,
  options: { readonly nowMs?: number; readonly maxClockSkewMs?: number } = {},
): QrPairingDecodeResult {
  const nowMs = options.nowMs ?? Date.now();
  const maxClockSkewMs = options.maxClockSkewMs ?? 30_000;
  try {
    const parsedUrl = new URL(qrUri.trim());
    if (parsedUrl.protocol !== "toonstudio-p2p:" || parsedUrl.hostname !== "pair") {
      return { ok: false, payload: null, reason: "지원하지 않는 QR 페어링 URI 형식입니다." };
    }
    const rawData = parsedUrl.searchParams.get("d");
    if (!rawData) return { ok: false, payload: null, reason: "QR 페이로드 데이터(d)가 비어 있습니다." };

    const data = JSON.parse(TEXT_DECODER.decode(base64UrlToBytes(rawData))) as Partial<HomePeerQrPairingPayload>;
    if (data.protocol !== HOME_P2P_PROTOCOL_VERSION || data.cipherSuite !== HOME_P2P_CIPHER_SUITE) {
      return { ok: false, payload: null, reason: "프로토콜 버전 또는 암호 스위트가 일치하지 않습니다." };
    }
    if (
      typeof data.sessionId !== "string" || !data.sessionId.trim()
      || typeof data.issuerDeviceId !== "string" || !data.issuerDeviceId.trim()
      || typeof data.publicKeyBase64Url !== "string" || typeof data.sessionNonceHex !== "string"
    ) {
      return { ok: false, payload: null, reason: "필수 페어링 필드가 누락되었습니다." };
    }
    if (base64UrlToBytes(data.publicKeyBase64Url).byteLength !== 65) {
      return { ok: false, payload: null, reason: "P-256 공개키 길이가 올바르지 않습니다." };
    }
    if (
      typeof data.issuedAtMs !== "number" || typeof data.expiresAtMs !== "number"
      || data.expiresAtMs <= data.issuedAtMs || data.expiresAtMs - data.issuedAtMs > HOME_P2P_QR_MAX_TTL_MS
    ) {
      return { ok: false, payload: null, reason: "QR 토큰 유효기간 범위가 비정상입니다." };
    }
    if (nowMs > data.expiresAtMs) return { ok: false, payload: null, reason: "QR 페어링 토큰이 만료되었습니다." };
    if (data.issuedAtMs - nowMs > maxClockSkewMs) return { ok: false, payload: null, reason: "기기 시계 오차가 허용 범위를 초과했습니다." };
    if (!Array.isArray(data.stunServers) || data.stunServers.some((s) => !String(s).startsWith("stun:"))) {
      return { ok: false, payload: null, reason: "QR 페어링에는 무료 STUN(stun:...) 외의 릴레이를 포함할 수 없습니다." };
    }
    return { ok: true, payload: data as HomePeerQrPairingPayload, reason: null };
  } catch {
    return { ok: false, payload: null, reason: "QR 페어링 페이로드를 해독할 수 없습니다." };
  }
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

/** FastCDC 콘텐츠 정의 청킹으로 이전 타일 버퍼 대비 변경된 델타 청크만 추출한다. */
export async function planFastCdcDeltaChunks(
  previousBytes: Uint8Array | null,
  currentBytes: Uint8Array,
  options: { readonly minChunkBytes?: number; readonly avgChunkBytes?: number; readonly maxChunkBytes?: number } = {},
): Promise<FastCdcDeltaPlan> {
  const minSize = Math.max(512, Math.floor(options.minChunkBytes ?? 2048));
  const avgSize = Math.max(minSize * 2, Math.floor(options.avgChunkBytes ?? 8192));
  const maxSize = Math.min(HOME_P2P_MAX_CHUNK_BYTES, Math.max(avgSize * 2, Math.floor(options.maxChunkBytes ?? 32768)));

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

/** 4K 타일 페이로드를 최대 64KB 청크로 분할하고 청크별·전체 SHA-256 체크섬을 부착한다. */
export async function splitPayloadIntoVerifiedTileChunks(
  jobId: string,
  payload: Uint8Array,
  options: { readonly chunkSizeBytes?: number } = {},
): Promise<VerifiedTileChunkBundle> {
  const chunkSizeBytes = Math.min(
    HOME_P2P_MAX_CHUNK_BYTES,
    Math.max(1024, Math.floor(options.chunkSizeBytes ?? HOME_P2P_DEFAULT_CHUNK_BYTES)),
  );
  const totalSha256Hex = await computeSha256HexBytes(payload);
  const totalChunks = Math.max(1, Math.ceil(payload.byteLength / chunkSizeBytes));
  const chunks: VerifiedTileChunk[] = [];

  for (let sequenceIndex = 0; sequenceIndex < totalChunks; sequenceIndex += 1) {
    const byteOffset = sequenceIndex * chunkSizeBytes;
    const slice = payload.subarray(byteOffset, Math.min(payload.byteLength, byteOffset + chunkSizeBytes));
    chunks.push({
      jobId,
      sequenceIndex,
      totalChunks,
      byteOffset,
      byteLength: slice.byteLength,
      chunkSha256Hex: await computeSha256HexBytes(slice),
      payload: slice,
    });
  }
  return { jobId, totalBytes: payload.byteLength, totalSha256Hex, chunkSizeBytes, chunks };
}

/** 수신된 64KB `tiles` 청크 배열을 SHA-256 대조 후 무결성 재조립한다. */
export async function verifyAndReassembleTileChunks(
  chunks: readonly VerifiedTileChunk[],
  expectedTotalSha256Hex: string,
): Promise<TileChunkReassemblyResult> {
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

  const expectedTotalChunks = chunks[0].totalChunks;
  const byIndex = new Map<number, VerifiedTileChunk>();
  const corruptedChunkIndexes: number[] = [];

  for (const chunk of chunks) {
    if (chunk.totalChunks !== expectedTotalChunks || chunk.byteLength !== chunk.payload.byteLength) {
      corruptedChunkIndexes.push(chunk.sequenceIndex);
      continue;
    }
    if ((await computeSha256HexBytes(chunk.payload)) !== chunk.chunkSha256Hex) {
      corruptedChunkIndexes.push(chunk.sequenceIndex);
      continue;
    }
    byIndex.set(chunk.sequenceIndex, chunk);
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
      reason: `타일 청크 무결성 검증 실패(손상=${corruptedChunkIndexes.length}건, 누락=${missingChunkIndexes.length}건).`,
    };
  }

  let totalBytes = 0;
  for (let i = 0; i < expectedTotalChunks; i += 1) totalBytes += byIndex.get(i)!.payload.byteLength;
  const reassembled = new Uint8Array(totalBytes);
  let cursor = 0;
  for (let i = 0; i < expectedTotalChunks; i += 1) {
    const part = byIndex.get(i)!.payload;
    reassembled.set(part, cursor);
    cursor += part.byteLength;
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
