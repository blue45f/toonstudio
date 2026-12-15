/**
 * 개인 홈 CPU+GPU P2P 원격 렌더 팜용 종단간 암호화(ECDH P-256 · HKDF-SHA256 · 양방향 분리 AES-256-GCM),
 * 커밋-리빌 + ECDH 공유 비밀 기반 6자리 SAS, 단조 카운터 Nonce · 슬라이딩 리플레이 윈도 및 엄격 QR 파서.
 */
import {
  FREE_PUBLIC_STUN_SERVERS,
  HOME_P2P_CIPHER_SUITE,
  HOME_P2P_DEFAULT_QR_TTL_MS,
  HOME_P2P_PROTOCOL_VERSION,
  HOME_P2P_QR_MAX_TTL_MS,
  HOME_P2P_QR_MIN_TTL_MS,
  type AesGcmEncryptedEnvelope,
  type DirectionalHomePeerSessionKeys,
  type HomePeerDirection,
  type HomePeerEcdhKeyPair,
  type HomePeerQrPairingPayload,
  type HomePeerRole,
  type HomePeerTrustScope,
  type QrPairingDecodeResult,
  type SasConfirmationChannel,
} from "./personal-home-gpu-p2p-types";

const TEXT_ENCODER = new TextEncoder();
const TEXT_DECODER = new TextDecoder();
const STRICT_NONCE_HEX_PATTERN = /^[0-9a-f]{24,128}$/iu;
const STRICT_SHA256_HEX_PATTERN = /^[0-9a-f]{64}$/u;
const STRICT_STUN_URI_PATTERN = /^stun:[a-z0-9.-]+(?::(\d{1,5}))?$/iu;
const VALID_TRUST_SCOPES = new Set<string>(["same-account-device", "nda-authorized-teammate"]);
const MAX_AEAD_SEQUENCE = 2 ** 48 - 1;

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

function isStrictStunServerUri(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const match = STRICT_STUN_URI_PATTERN.exec(value);
  if (!match) return false;
  if (match[1] !== undefined) {
    const port = Number(match[1]);
    if (!Number.isSafeInteger(port) || port < 1 || port > 65535) return false;
  }
  return true;
}

function buildStructuredAad(
  direction: HomePeerDirection,
  sessionId: string,
  sequenceNumber: number,
  callerAad: string,
): string {
  return `${HOME_P2P_CIPHER_SUITE}|${direction}|${sessionId}|seq=${sequenceNumber}|${callerAad}`;
}

function buildDeterministicCounterIv(direction: HomePeerDirection, sequenceNumber: number): Uint8Array {
  if (!Number.isSafeInteger(sequenceNumber) || sequenceNumber < 1 || sequenceNumber > MAX_AEAD_SEQUENCE) {
    throw new Error(`AEAD 시퀀스 번호는 1..${MAX_AEAD_SEQUENCE} 범위의 안전 정수여야 합니다.`);
  }
  const iv = new Uint8Array(12);
  const view = new DataView(iv.buffer);
  view.setUint32(0, direction === "initiator-to-responder" ? 0x54534952 : 0x54535249, false);
  view.setUint32(4, Math.floor(sequenceNumber / 0x1_0000_0000), false);
  view.setUint32(8, sequenceNumber >>> 0, false);
  return iv;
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
  const safeLen = Number.isFinite(byteLength) ? Math.max(12, Math.min(64, Math.floor(byteLength))) : 16;
  const bytes = new Uint8Array(safeLen);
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

/** ZRTP 스타일 커밋-리빌: 공개키와 논스·세션 ID에 대한 선행 커밋 해시를 생성한다. */
export async function createPublicKeyCommitment(input: {
  readonly publicKeyRaw: Uint8Array;
  readonly sessionId: string;
  readonly sessionNonceHex: string;
}): Promise<string> {
  if (input.publicKeyRaw.byteLength !== 65) throw new Error("P-256 raw 공개키는 65바이트여야 합니다.");
  if (!STRICT_NONCE_HEX_PATTERN.test(input.sessionNonceHex.trim())) {
    throw new Error("sessionNonceHex는 24~128자리 16진수여야 합니다.");
  }
  return computeSha256HexBytes(
    `commit-v1|${input.sessionId.trim()}|${input.sessionNonceHex.trim().toLowerCase()}|${bytesToHex(input.publicKeyRaw)}`,
  );
}

/** 공개된 상대 공개키가 선행 커밋 해시와 일치하는지 상수시간 검증한다. */
export async function verifyPublicKeyCommitment(input: {
  readonly commitmentHex: string;
  readonly publicKeyRaw: Uint8Array;
  readonly sessionId: string;
  readonly sessionNonceHex: string;
}): Promise<boolean> {
  const target = input.commitmentHex.trim().toLowerCase();
  if (!STRICT_SHA256_HEX_PATTERN.test(target)) return false;
  const computed = await createPublicKeyCommitment({
    publicKeyRaw: input.publicKeyRaw,
    sessionId: input.sessionId,
    sessionNonceHex: input.sessionNonceHex,
  });
  let diff = 0;
  for (let i = 0; i < 64; i += 1) diff |= computed.charCodeAt(i) ^ target.charCodeAt(i);
  return diff === 0;
}

async function computeEcdhSharedSecret(localPrivateKey: CryptoKey, remotePublicKeyRaw: Uint8Array): Promise<ArrayBuffer> {
  if (remotePublicKeyRaw.byteLength !== 65) throw new Error("상대 ECDH P-256 raw 공개키는 65바이트여야 합니다.");
  const subtle = getSubtleCrypto();
  const remotePublicKey = await subtle.importKey(
    "raw",
    toArrayBuffer(remotePublicKeyRaw),
    { name: "ECDH", namedCurve: "P-256" },
    false,
    [],
  );
  return subtle.deriveBits({ name: "ECDH", public: remotePublicKey }, localPrivateKey, 256);
}

/**
 * MITM 오프라인 크래킹을 차단하기 위해 ECDH 공유 비밀 + 양쪽 역할별 공개키 + sessionId + nonce +
 * 선행 커밋 해시 트랜스크립트에서 HKDF-SHA256으로 6자리 SAS 코드(`NNN-NNN`)를 유도한다.
 */
export async function deriveSixDigitSasCode(input: {
  readonly localPrivateKey: CryptoKey;
  readonly remotePublicKeyRaw: Uint8Array;
  readonly initiatorPublicKeyRaw: Uint8Array;
  readonly responderPublicKeyRaw: Uint8Array;
  readonly sessionId: string;
  readonly sessionNonceHex: string;
  readonly initiatorCommitmentHex?: string;
}): Promise<string> {
  if (input.initiatorPublicKeyRaw.byteLength !== 65 || input.responderPublicKeyRaw.byteLength !== 65) {
    throw new Error("initiator/responder P-256 raw 공개키는 각각 65바이트여야 합니다.");
  }
  if (!input.sessionId.trim()) throw new Error("sessionId는 비어 있을 수 없습니다.");
  if (!STRICT_NONCE_HEX_PATTERN.test(input.sessionNonceHex.trim())) {
    throw new Error("sessionNonceHex는 24~128자리 16진수여야 합니다.");
  }
  if (input.initiatorCommitmentHex !== undefined) {
    const validCommit = await verifyPublicKeyCommitment({
      commitmentHex: input.initiatorCommitmentHex,
      publicKeyRaw: input.initiatorPublicKeyRaw,
      sessionId: input.sessionId,
      sessionNonceHex: input.sessionNonceHex,
    });
    if (!validCommit) throw new Error("선행 공개키 커밋 해시(commit-then-reveal)가 일치하지 않습니다.");
  }

  const sharedBits = await computeEcdhSharedSecret(input.localPrivateKey, input.remotePublicKeyRaw);
  const subtle = getSubtleCrypto();
  const baseKey = await subtle.importKey("raw", sharedBits, "HKDF", false, ["deriveBits"]);
  const transcriptInfo = [
    "toonstudio-home-p2p-sas-v2",
    input.sessionId.trim(),
    `init=${bytesToHex(input.initiatorPublicKeyRaw)}`,
    `resp=${bytesToHex(input.responderPublicKeyRaw)}`,
    ...(input.initiatorCommitmentHex ? [`commit=${input.initiatorCommitmentHex.trim().toLowerCase()}`] : []),
  ].join("|");

  const derivedBits = await subtle.deriveBits(
    {
      name: "HKDF",
      hash: "SHA-256",
      salt: toArrayBuffer(TEXT_ENCODER.encode(input.sessionNonceHex.trim().toLowerCase())),
      info: toArrayBuffer(TEXT_ENCODER.encode(transcriptInfo)),
    },
    baseKey,
    32,
  );
  const padded = String(new DataView(derivedBits).getUint32(0, false) % 1_000_000).padStart(6, "0");
  return `${padded.slice(0, 3)}-${padded.slice(3, 6)}`;
}

/** 대면 화면/음성(out-of-band)으로 확인한 6자리 SAS만 상수시간 검증하며 원격 채널 비교를 거부한다. */
export function verifySixDigitSasHandshake(input: {
  readonly localDisplayedSas: string;
  readonly userEnteredPeerSas: string;
  readonly confirmationChannel: SasConfirmationChannel;
}): boolean {
  if (input.confirmationChannel !== "out-of-band-visual-or-voice") return false;
  const a = input.localDisplayedSas.replace(/[^0-9]/gu, "");
  const b = input.userEnteredPeerSas.replace(/[^0-9]/gu, "");
  if (a.length !== 6 || b.length !== 6) return false;
  let diff = 0;
  for (let i = 0; i < 6; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** ECDH P-256 공유 비밀에서 방향별 + 양쪽 공개키·세션 ID 바인딩 송신/수신 AES-256-GCM 키를 분리 유도한다. */
export async function deriveDirectionalHomePeerSessionKeys(input: {
  readonly role: HomePeerRole;
  readonly localPrivateKey: CryptoKey;
  readonly remotePublicKeyRaw: Uint8Array;
  readonly initiatorPublicKeyRaw: Uint8Array;
  readonly responderPublicKeyRaw: Uint8Array;
  readonly sessionId: string;
  readonly sessionNonceHex: string;
}): Promise<DirectionalHomePeerSessionKeys> {
  if (!STRICT_NONCE_HEX_PATTERN.test(input.sessionNonceHex.trim())) {
    throw new Error("sessionNonceHex는 24~128자리 16진수여야 합니다.");
  }
  if (!input.sessionId.trim()) throw new Error("sessionId가 비어 있습니다.");

  const sharedBits = await computeEcdhSharedSecret(input.localPrivateKey, input.remotePublicKeyRaw);
  const subtle = getSubtleCrypto();
  const hkdfKey = await subtle.importKey("raw", sharedBits, "HKDF", false, ["deriveKey"]);
  const salt = toArrayBuffer(TEXT_ENCODER.encode(input.sessionNonceHex.trim().toLowerCase()));
  const pkPair = `init=${bytesToHex(input.initiatorPublicKeyRaw)}|resp=${bytesToHex(input.responderPublicKeyRaw)}`;

  const deriveDirKey = (direction: HomePeerDirection, usage: KeyUsage) =>
    subtle.deriveKey(
      {
        name: "HKDF",
        hash: "SHA-256",
        salt,
        info: toArrayBuffer(TEXT_ENCODER.encode(`toonstudio-home-p2p-aes256gcm|${direction}|${input.sessionId.trim()}|${pkPair}`)),
      },
      hkdfKey,
      { name: "AES-GCM", length: 256 },
      false,
      [usage],
    );

  const sendDirection: HomePeerDirection =
    input.role === "initiator" ? "initiator-to-responder" : "responder-to-initiator";
  const receiveDirection: HomePeerDirection =
    input.role === "initiator" ? "responder-to-initiator" : "initiator-to-responder";

  const [sendKey, receiveKey] = await Promise.all([
    deriveDirKey(sendDirection, "encrypt"),
    deriveDirKey(receiveDirection, "decrypt"),
  ]);

  return { role: input.role, sessionId: input.sessionId.trim(), sendDirection, receiveDirection, sendKey, receiveKey };
}

/** 슬라이딩 리플레이 윈도(재전송·중복 시퀀스 차단). */
export class HomePeerReplayWindow {
  private readonly windowSize: number;
  private highestSequence = 0;
  private readonly seen = new Set<number>();

  constructor(windowSize = 1024) {
    if (!Number.isSafeInteger(windowSize) || windowSize < 16 || windowSize > 65536) {
      throw new Error("리플레이 윈도 크기는 16..65536 범위의 안전 정수여야 합니다.");
    }
    this.windowSize = windowSize;
  }

  accept(sequenceNumber: number): boolean {
    if (!Number.isSafeInteger(sequenceNumber) || sequenceNumber < 1 || sequenceNumber > MAX_AEAD_SEQUENCE) return false;
    if (this.seen.has(sequenceNumber)) return false;
    if (this.highestSequence > this.windowSize && sequenceNumber <= this.highestSequence - this.windowSize) return false;
    this.seen.add(sequenceNumber);
    if (sequenceNumber > this.highestSequence) {
      this.highestSequence = sequenceNumber;
      const floor = this.highestSequence - this.windowSize;
      for (const old of this.seen) {
        if (old <= floor) this.seen.delete(old);
      }
    }
    return true;
  }
}

/** 단조 증가 카운터 Nonce(12바이트) + 방향·시퀀스 바인딩 AAD로 페이로드를 AES-256-GCM 암호화한다. */
export async function encryptP2pPayloadAesGcm(input: {
  readonly sessionKeys: DirectionalHomePeerSessionKeys;
  readonly sequenceNumber: number;
  readonly plaintext: Uint8Array;
  readonly aadText: string;
}): Promise<AesGcmEncryptedEnvelope> {
  const iv = buildDeterministicCounterIv(input.sessionKeys.sendDirection, input.sequenceNumber);
  const fullAad = buildStructuredAad(
    input.sessionKeys.sendDirection,
    input.sessionKeys.sessionId,
    input.sequenceNumber,
    input.aadText,
  );
  const encrypted = await getSubtleCrypto().encrypt(
    { name: "AES-GCM", iv: toArrayBuffer(iv), additionalData: toArrayBuffer(TEXT_ENCODER.encode(fullAad)) },
    input.sessionKeys.sendKey,
    toArrayBuffer(input.plaintext),
  );
  return {
    cipherSuite: HOME_P2P_CIPHER_SUITE,
    sessionId: input.sessionKeys.sessionId,
    direction: input.sessionKeys.sendDirection,
    sequenceNumber: input.sequenceNumber,
    ivBase64Url: bytesToBase64Url(iv),
    ciphertextBase64Url: bytesToBase64Url(new Uint8Array(encrypted)),
    aadText: input.aadText,
  };
}

/** cipherSuite·12바이트 IV·방향·리플레이 윈도·AAD를 검증한 뒤 AES-256-GCM 복호화한다. */
export async function decryptP2pPayloadAesGcm(input: {
  readonly sessionKeys: DirectionalHomePeerSessionKeys;
  readonly envelope: AesGcmEncryptedEnvelope;
  readonly expectedAadText: string;
  readonly replayWindow: HomePeerReplayWindow;
}): Promise<Uint8Array> {
  const { envelope, sessionKeys } = input;
  if (envelope.cipherSuite !== HOME_P2P_CIPHER_SUITE) {
    throw new Error(`지원하지 않는 암호 스위트입니다: ${String(envelope.cipherSuite)}`);
  }
  if (envelope.sessionId !== sessionKeys.sessionId || envelope.direction !== sessionKeys.receiveDirection) {
    throw new Error("세션 ID 또는 방향(reflection 의심)이 일치하지 않아 복호화를 거부했습니다.");
  }
  if (envelope.aadText !== input.expectedAadText) {
    throw new Error("E2EE AAD 메타데이터가 일치하지 않아 복호화를 거부했습니다.");
  }
  const iv = base64UrlToBytes(envelope.ivBase64Url);
  if (iv.byteLength !== 12) throw new Error(`AES-256-GCM IV는 정확히 12바이트여야 합니다(실제 ${iv.byteLength}B).`);
  const expectedIv = buildDeterministicCounterIv(sessionKeys.receiveDirection, envelope.sequenceNumber);
  for (let i = 0; i < 12; i += 1) {
    if (iv[i] !== expectedIv[i]) throw new Error("단조 카운터 Nonce가 시퀀스 번호와 일치하지 않습니다.");
  }
  const fullAad = buildStructuredAad(
    sessionKeys.receiveDirection,
    sessionKeys.sessionId,
    envelope.sequenceNumber,
    input.expectedAadText,
  );
  const decrypted = await getSubtleCrypto().decrypt(
    { name: "AES-GCM", iv: toArrayBuffer(iv), additionalData: toArrayBuffer(TEXT_ENCODER.encode(fullAad)) },
    sessionKeys.receiveKey,
    toArrayBuffer(base64UrlToBytes(envelope.ciphertextBase64Url)),
  );
  if (!input.replayWindow.accept(envelope.sequenceNumber)) {
    throw new Error(`재전송(replay) 또는 윈도 만료 시퀀스(${envelope.sequenceNumber})가 감지되어 폐기했습니다.`);
  }
  return new Uint8Array(decrypted);
}

/** 10초 QR 페어링용 공개 메타데이터 토큰을 생성한다(선행 커밋 해시 포함, 개인키·TURN 제외). */
export async function encodeHomePeerQrPairingPayload(input: {
  readonly sessionId: string;
  readonly issuerDeviceId: string;
  readonly trustScope: HomePeerTrustScope;
  readonly publicKeyBase64Url: string;
  readonly sessionNonceHex?: string;
  readonly stunServers?: readonly string[];
  readonly nowMs?: number;
  readonly ttlMs?: number;
}): Promise<{ readonly qrUri: string; readonly payload: HomePeerQrPairingPayload }> {
  const nowMs = input.nowMs ?? Date.now();
  const ttlMs = input.ttlMs ?? HOME_P2P_DEFAULT_QR_TTL_MS;
  if (!Number.isSafeInteger(ttlMs) || ttlMs < HOME_P2P_QR_MIN_TTL_MS || ttlMs > HOME_P2P_QR_MAX_TTL_MS) {
    throw new Error(`QR 페어링 TTL은 ${HOME_P2P_QR_MIN_TTL_MS}ms ~ ${HOME_P2P_QR_MAX_TTL_MS}ms 안전 정수여야 합니다.`);
  }
  if (!VALID_TRUST_SCOPES.has(input.trustScope)) {
    throw new Error(`유효하지 않은 trustScope입니다: ${String(input.trustScope)}`);
  }
  const pubRaw = base64UrlToBytes(input.publicKeyBase64Url);
  if (pubRaw.byteLength !== 65) throw new Error("QR 페어링 공개키는 65바이트 P-256 uncompressed 키여야 합니다.");
  const nonceHex = (input.sessionNonceHex ?? generateRandomNonceHex(16)).trim().toLowerCase();
  if (!STRICT_NONCE_HEX_PATTERN.test(nonceHex)) throw new Error("sessionNonceHex는 24~128자리 16진수여야 합니다.");

  const candidateStun = input.stunServers ?? FREE_PUBLIC_STUN_SERVERS;
  if (!Array.isArray(candidateStun) || candidateStun.length === 0 || !candidateStun.every(isStrictStunServerUri)) {
    throw new Error("QR 페어링에는 정규화 검증된 무료 STUN 문자열(stun:host[:port])만 허용합니다.");
  }

  const publicKeyCommitmentHex = await createPublicKeyCommitment({
    publicKeyRaw: pubRaw,
    sessionId: input.sessionId,
    sessionNonceHex: nonceHex,
  });

  const payload: HomePeerQrPairingPayload = {
    protocol: HOME_P2P_PROTOCOL_VERSION,
    cipherSuite: HOME_P2P_CIPHER_SUITE,
    sessionId: input.sessionId.trim(),
    issuerDeviceId: input.issuerDeviceId.trim(),
    unverifiedClaimedTrustScope: input.trustScope,
    trustVerified: false,
    publicKeyBase64Url: input.publicKeyBase64Url.trim(),
    publicKeyCommitmentHex,
    sessionNonceHex: nonceHex,
    stunServers: [...candidateStun],
    issuedAtMs: nowMs,
    expiresAtMs: nowMs + ttlMs,
  };
  const encoded = bytesToBase64Url(TEXT_ENCODER.encode(JSON.stringify(payload)));
  return { qrUri: `toonstudio-p2p://pair?v=1&d=${encoded}`, payload };
}

/** 스캔된 QR 페어링 URI를 엄격 검증한다(TURN 밀수·배열·빈 논스·미검증 trustScope 차단). */
export async function decodeHomePeerQrPairingPayload(
  qrUri: string,
  options: { readonly nowMs?: number; readonly maxClockSkewMs?: number } = {},
): Promise<QrPairingDecodeResult> {
  const nowMs = options.nowMs ?? Date.now();
  const maxClockSkewMs = options.maxClockSkewMs ?? 30_000;
  try {
    const parsedUrl = new URL(qrUri.trim());
    if (parsedUrl.protocol !== "toonstudio-p2p:" || parsedUrl.hostname !== "pair") {
      return { ok: false, payload: null, reason: "지원하지 않는 QR 페어링 URI 형식입니다." };
    }
    const rawData = parsedUrl.searchParams.get("d");
    if (!rawData) return { ok: false, payload: null, reason: "QR 페이로드 데이터(d)가 비어 있습니다." };

    const data = JSON.parse(TEXT_DECODER.decode(base64UrlToBytes(rawData))) as Record<string, unknown>;
    if (data.protocol !== HOME_P2P_PROTOCOL_VERSION || data.cipherSuite !== HOME_P2P_CIPHER_SUITE) {
      return { ok: false, payload: null, reason: "프로토콜 버전 또는 암호 스위트가 일치하지 않습니다." };
    }
    if (
      typeof data.sessionId !== "string" || !data.sessionId.trim()
      || typeof data.issuerDeviceId !== "string" || !data.issuerDeviceId.trim()
      || typeof data.publicKeyBase64Url !== "string"
      || typeof data.publicKeyCommitmentHex !== "string"
      || typeof data.sessionNonceHex !== "string"
    ) {
      return { ok: false, payload: null, reason: "필수 페어링 필드가 누락되었거나 문자열이 아닙니다." };
    }
    if (!STRICT_NONCE_HEX_PATTERN.test(data.sessionNonceHex)) {
      return { ok: false, payload: null, reason: "sessionNonceHex는 24~128자리 16진수여야 합니다." };
    }
    if (typeof data.unverifiedClaimedTrustScope !== "string" || !VALID_TRUST_SCOPES.has(data.unverifiedClaimedTrustScope)) {
      return { ok: false, payload: null, reason: "unverifiedClaimedTrustScope가 허용된 enum 값이 아닙니다." };
    }
    const pubRaw = base64UrlToBytes(data.publicKeyBase64Url);
    if (pubRaw.byteLength !== 65) return { ok: false, payload: null, reason: "P-256 공개키 길이가 올바르지 않습니다." };

    const commitValid = await verifyPublicKeyCommitment({
      commitmentHex: data.publicKeyCommitmentHex,
      publicKeyRaw: pubRaw,
      sessionId: data.sessionId,
      sessionNonceHex: data.sessionNonceHex,
    });
    if (!commitValid) return { ok: false, payload: null, reason: "QR 공개키 커밋 해시가 일치하지 않습니다." };

    if (
      typeof data.issuedAtMs !== "number" || !Number.isSafeInteger(data.issuedAtMs)
      || typeof data.expiresAtMs !== "number" || !Number.isSafeInteger(data.expiresAtMs)
      || data.expiresAtMs <= data.issuedAtMs || data.expiresAtMs - data.issuedAtMs > HOME_P2P_QR_MAX_TTL_MS
    ) {
      return { ok: false, payload: null, reason: "QR 토큰 유효기간 범위가 비정상입니다." };
    }
    if (nowMs > data.expiresAtMs) return { ok: false, payload: null, reason: "QR 페어링 토큰이 만료되었습니다." };
    if (data.issuedAtMs - nowMs > maxClockSkewMs) return { ok: false, payload: null, reason: "기기 시계 오차가 허용 범위를 초과했습니다." };
    if (!Array.isArray(data.stunServers) || data.stunServers.length === 0 || !data.stunServers.every(isStrictStunServerUri)) {
      return { ok: false, payload: null, reason: "QR stunServers에 비문자열·배열·TURN 릴레이가 포함되어 차단했습니다." };
    }

    return {
      ok: true,
      payload: {
        protocol: HOME_P2P_PROTOCOL_VERSION,
        cipherSuite: HOME_P2P_CIPHER_SUITE,
        sessionId: data.sessionId.trim(),
        issuerDeviceId: data.issuerDeviceId.trim(),
        unverifiedClaimedTrustScope: data.unverifiedClaimedTrustScope as HomePeerTrustScope,
        trustVerified: false,
        publicKeyBase64Url: data.publicKeyBase64Url.trim(),
        publicKeyCommitmentHex: data.publicKeyCommitmentHex.trim().toLowerCase(),
        sessionNonceHex: data.sessionNonceHex.trim().toLowerCase(),
        stunServers: [...data.stunServers],
        issuedAtMs: data.issuedAtMs,
        expiresAtMs: data.expiresAtMs,
      },
      reason: null,
    };
  } catch {
    return { ok: false, payload: null, reason: "QR 페어링 페이로드를 해독할 수 없습니다." };
  }
}
