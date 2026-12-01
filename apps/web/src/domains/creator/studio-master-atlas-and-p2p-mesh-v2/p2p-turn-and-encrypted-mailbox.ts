/**
 * Web Crypto 공통 프리미티브 · 단기 HMAC-TURN(TCP/443 폴백) 검증기 · AES-GCM-256 암호화 엣지 메일박스.
 */

export const MAX_TURN_CREDENTIAL_TTL_SECONDS = 600;
export const MIN_TURN_CREDENTIAL_TTL_SECONDS = 30;
export const MIN_TURN_SECRET_BYTES = 32;
export const DEFAULT_TURN_FALLBACK_URLS: readonly string[] = Object.freeze([
  "turns:relay-kr.toonstudio.cloud:443?transport=tcp",
]);

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

export function encodeUtf8Bytes(text: string): Uint8Array {
  return textEncoder.encode(text);
}

export function decodeUtf8Bytes(bytes: Uint8Array): string {
  return textDecoder.decode(bytes);
}

export function requireCrypto(): Crypto {
  if (
    typeof globalThis.crypto === "undefined" ||
    typeof globalThis.crypto.getRandomValues !== "function" ||
    !globalThis.crypto.subtle
  ) {
    throw new Error("안전한 Web Crypto(getRandomValues/subtle) 런타임이 필요합니다.");
  }
  return globalThis.crypto;
}

export function randomBytes(byteLength: number): Uint8Array {
  const out = new Uint8Array(byteLength);
  requireCrypto().getRandomValues(out);
  return out;
}

export function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

export function concatBytes(parts: readonly Uint8Array[]): Uint8Array {
  let total = 0;
  for (const part of parts) total += part.byteLength;
  const out = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.byteLength;
  }
  return out;
}

export function bytesToHex(bytes: Uint8Array): string {
  let hex = "";
  for (const byte of bytes) hex += byte.toString(16).padStart(2, "0");
  return hex;
}

export function hexToBytes(hex: string): Uint8Array | null {
  if (hex.length === 0 || hex.length % 2 !== 0 || !/^[0-9a-fA-F]+$/.test(hex)) return null;
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i += 1) {
    out[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

export function base64ToBytes(encoded: string): Uint8Array | null {
  try {
    const binary = atob(encoded);
    const out = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) out[i] = binary.charCodeAt(i);
    return out;
  } catch {
    return null;
  }
}

export function constantTimeEqualBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.byteLength !== b.byteLength) return false;
  let diff = 0;
  for (let i = 0; i < a.byteLength; i += 1) {
    diff |= (a[i] ?? 0) ^ (b[i] ?? 0);
  }
  return diff === 0;
}

export async function sha256(bytes: Uint8Array): Promise<Uint8Array> {
  const digest = await requireCrypto().subtle.digest("SHA-256", toArrayBuffer(bytes));
  return new Uint8Array(digest);
}

export async function hkdfSha256(
  ikm: Uint8Array,
  salt: Uint8Array,
  infoUtf8: string,
  lengthBytes: number,
): Promise<Uint8Array> {
  const subtle = requireCrypto().subtle;
  const baseKey = await subtle.importKey("raw", toArrayBuffer(ikm), "HKDF", false, ["deriveBits"]);
  const bits = await subtle.deriveBits(
    {
      name: "HKDF",
      hash: "SHA-256",
      salt: toArrayBuffer(salt),
      info: toArrayBuffer(textEncoder.encode(infoUtf8)),
    },
    baseKey,
    lengthBytes * 8,
  );
  return new Uint8Array(bits);
}

export async function hmacDigest(
  secretBytes: Uint8Array,
  messageBytes: Uint8Array,
  algorithm: "SHA-256" | "SHA-1" = "SHA-256",
): Promise<Uint8Array> {
  const subtle = requireCrypto().subtle;
  const key = await subtle.importKey(
    "raw",
    toArrayBuffer(secretBytes),
    { name: "HMAC", hash: algorithm },
    false,
    ["sign"],
  );
  const sig = await subtle.sign("HMAC", key, toArrayBuffer(messageBytes));
  return new Uint8Array(sig);
}

export async function importAes256GcmKey(rawKeyBytes: Uint8Array): Promise<CryptoKey> {
  if (rawKeyBytes.byteLength !== 32) {
    throw new RangeError("AES-GCM-256 키는 정확히 32바이트여야 합니다.");
  }
  return requireCrypto().subtle.importKey(
    "raw",
    toArrayBuffer(rawKeyBytes),
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

// ============================================================================
// 단기 HMAC 인증 TURN(TCP/443 폴백)
// ============================================================================

export interface ShortLivedTurnCredentialGrant {
  readonly username: string;
  readonly credential: string;
  readonly algorithm: "SHA-256" | "SHA-1";
  readonly ttlSeconds: number;
  readonly issuedAtEpochSeconds: number;
  readonly expiresAtEpochSeconds: number;
  readonly urls: readonly string[];
  readonly transportPolicy: "tls-tcp-443-fallback";
}

export interface TurnFallbackUrlValidation {
  readonly valid: boolean;
  readonly reasonKo: string | null;
}

export function validateTurnTcp443FallbackUrls(urls: readonly string[]): TurnFallbackUrlValidation {
  if (urls.length === 0) {
    return { valid: false, reasonKo: "최소 1개의 TURN 폴백 URL이 필요합니다." };
  }
  for (const rawUrl of urls) {
    const trimmed = rawUrl.trim();
    if (!trimmed.startsWith("turns:")) {
      return {
        valid: false,
        reasonKo: `비암호화 TURN URL은 허용되지 않습니다(turns: 필수): ${trimmed}`,
      };
    }
    let parsed: URL;
    try {
      parsed = new URL(trimmed.replace(/^turns:/, "https://"));
    } catch {
      return { valid: false, reasonKo: `잘못된 TURN URL 구문입니다: ${trimmed}` };
    }
    const port = parsed.port || "443";
    const transport = parsed.searchParams.get("transport");
    if (!parsed.hostname || port !== "443" || transport !== "tcp") {
      return {
        valid: false,
        reasonKo: `방화벽 폴백은 TCP/443(turns:<host>:443?transport=tcp) 규격만 허용합니다: ${trimmed}`,
      };
    }
  }
  return { valid: true, reasonKo: null };
}

export function generateEphemeralTurnSharedSecret(): Uint8Array {
  return randomBytes(MIN_TURN_SECRET_BYTES);
}

export async function issueShortLivedTurnCredentials(input: {
  readonly userId: string;
  readonly ttlSeconds: number;
  readonly nowEpochSeconds: number;
  readonly sharedSecretBytes: Uint8Array;
  readonly fallbackUrls?: readonly string[];
  readonly algorithm?: "SHA-256" | "SHA-1";
}): Promise<ShortLivedTurnCredentialGrant> {
  const sanitizedUserId = input.userId.trim().replace(/[^a-zA-Z0-9._-]/g, "");
  if (!sanitizedUserId) throw new RangeError("유효한 userId가 필요합니다.");
  if (!Number.isFinite(input.nowEpochSeconds) || input.nowEpochSeconds <= 0) {
    throw new RangeError("nowEpochSeconds는 유한한 양수여야 합니다.");
  }
  if (
    !Number.isFinite(input.ttlSeconds) ||
    input.ttlSeconds < MIN_TURN_CREDENTIAL_TTL_SECONDS ||
    input.ttlSeconds > MAX_TURN_CREDENTIAL_TTL_SECONDS
  ) {
    throw new RangeError(
      `TURN 자격증명 TTL은 ${MIN_TURN_CREDENTIAL_TTL_SECONDS}초 이상 ${MAX_TURN_CREDENTIAL_TTL_SECONDS}초 이하여야 합니다.`,
    );
  }
  if (input.sharedSecretBytes.byteLength < MIN_TURN_SECRET_BYTES) {
    throw new RangeError(`TURN HMAC 비밀키는 최소 ${MIN_TURN_SECRET_BYTES}바이트 이상이어야 합니다.`);
  }

  const urls = input.fallbackUrls ?? DEFAULT_TURN_FALLBACK_URLS;
  const urlValidation = validateTurnTcp443FallbackUrls(urls);
  if (!urlValidation.valid) {
    throw new RangeError(urlValidation.reasonKo ?? "유효하지 않은 TURN 폴백 URL입니다.");
  }

  const ttlSeconds = Math.floor(input.ttlSeconds);
  const issuedAtEpochSeconds = Math.floor(input.nowEpochSeconds);
  const expiresAtEpochSeconds = issuedAtEpochSeconds + ttlSeconds;
  const algorithm = input.algorithm ?? "SHA-256";
  const username = `${expiresAtEpochSeconds}:${sanitizedUserId}`;
  const mac = await hmacDigest(input.sharedSecretBytes, textEncoder.encode(username), algorithm);

  return {
    username,
    credential: bytesToBase64(mac),
    algorithm,
    ttlSeconds,
    issuedAtEpochSeconds,
    expiresAtEpochSeconds,
    urls: [...urls],
    transportPolicy: "tls-tcp-443-fallback",
  };
}

export async function verifyShortLivedTurnCredential(input: {
  readonly grant: ShortLivedTurnCredentialGrant;
  readonly sharedSecretBytes: Uint8Array;
  readonly nowEpochSeconds: number;
}): Promise<{ readonly valid: boolean; readonly reasonKo: string | null }> {
  const { grant, sharedSecretBytes, nowEpochSeconds } = input;
  if (!Number.isFinite(nowEpochSeconds) || nowEpochSeconds <= 0) {
    return { valid: false, reasonKo: "검증 기준 시각이 유한하지 않습니다." };
  }
  if (sharedSecretBytes.byteLength < MIN_TURN_SECRET_BYTES) {
    return { valid: false, reasonKo: "검증 비밀키 길이가 안전 기준 미만입니다." };
  }
  if (
    !Number.isFinite(grant.ttlSeconds) ||
    grant.ttlSeconds < MIN_TURN_CREDENTIAL_TTL_SECONDS ||
    grant.ttlSeconds > MAX_TURN_CREDENTIAL_TTL_SECONDS
  ) {
    return { valid: false, reasonKo: "허용 TTL 상한(600초)을 벗어난 자격증명입니다." };
  }
  const urlCheck = validateTurnTcp443FallbackUrls(grant.urls);
  if (!urlCheck.valid) return { valid: false, reasonKo: urlCheck.reasonKo };

  const sepIdx = grant.username.indexOf(":");
  if (sepIdx <= 0) return { valid: false, reasonKo: "TURN username 형식이 올바르지 않습니다." };
  const parsedExpiry = Number(grant.username.slice(0, sepIdx));
  if (!Number.isFinite(parsedExpiry) || parsedExpiry !== grant.expiresAtEpochSeconds) {
    return { valid: false, reasonKo: "TURN 만료 타임스탬프가 위변조되었습니다." };
  }
  if (nowEpochSeconds >= parsedExpiry) {
    return { valid: false, reasonKo: "TURN 임시 자격증명이 만료되었습니다." };
  }

  const suppliedMac = base64ToBytes(grant.credential);
  if (!suppliedMac) return { valid: false, reasonKo: "TURN credential Base64 디코딩에 실패했습니다." };
  const expectedMac = await hmacDigest(
    sharedSecretBytes,
    textEncoder.encode(grant.username),
    grant.algorithm,
  );
  if (!constantTimeEqualBytes(suppliedMac, expectedMac)) {
    return { valid: false, reasonKo: "TURN HMAC 서명이 일치하지 않습니다." };
  }
  return { valid: true, reasonKo: null };
}

// ============================================================================
// AES-GCM-256 암호화 엣지 메일박스 (영지식 릴레이 · ACK 즉시 파기)
// ============================================================================

export interface StoredEncryptedMailboxEnvelope {
  readonly envelopeId: string;
  readonly roomId: string;
  readonly senderId: string;
  readonly recipientId: string;
  readonly ivBase64: string;
  readonly ciphertextBase64: string;
  readonly aadUtf8: string;
  readonly expectedAckDigestHex: string;
  readonly createdAtMs: number;
  readonly expiresAtMs: number;
}

export interface MailboxPurgeAuditEntry {
  readonly envelopeId: string;
  readonly recipientId: string;
  readonly status: "purged-after-verified-ack" | "rejected-invalid-ack";
  readonly timestampMs: number;
}

export function generateMailboxSymmetricKeyBytes(): Uint8Array {
  return randomBytes(32);
}

async function buildClientSealedEnvelope(input: {
  readonly roomId: string;
  readonly senderId: string;
  readonly recipientId: string;
  readonly plaintextDelta: Uint8Array;
  readonly sharedKeyBytes: Uint8Array;
  readonly ttlSeconds: number;
  readonly nowMs: number;
}): Promise<StoredEncryptedMailboxEnvelope> {
  const roomId = input.roomId.trim();
  const senderId = input.senderId.trim();
  const recipientId = input.recipientId.trim();
  if (!roomId || !senderId || !recipientId) {
    throw new RangeError("roomId, senderId, recipientId는 비어 있을 수 없습니다.");
  }
  if (!Number.isFinite(input.ttlSeconds) || input.ttlSeconds < 30 || input.ttlSeconds > 86_400) {
    throw new RangeError("메일박스 보관 TTL은 30초~86,400초 범위여야 합니다.");
  }

  const aesKey = await importAes256GcmKey(input.sharedKeyBytes);
  const envelopeId = `mbx-${bytesToHex(randomBytes(8))}`;
  const iv = randomBytes(12);
  const ackSecretBytes = randomBytes(32);
  const innerPlaintext = concatBytes([ackSecretBytes, input.plaintextDelta]);
  const aadUtf8 = `toonstudio-mailbox-v2|${envelopeId}|${roomId}|${senderId}|${recipientId}`;

  const cipherBuffer = await requireCrypto().subtle.encrypt(
    {
      name: "AES-GCM",
      iv: toArrayBuffer(iv),
      additionalData: toArrayBuffer(textEncoder.encode(aadUtf8)),
      tagLength: 128,
    },
    aesKey,
    toArrayBuffer(innerPlaintext),
  );
  innerPlaintext.fill(0);

  const ackMessage = textEncoder.encode(`toonstudio-mailbox-ack-v2|${envelopeId}|${recipientId}`);
  const expectedAckSig = await hmacDigest(ackSecretBytes, ackMessage, "SHA-256");
  ackSecretBytes.fill(0);
  const expectedAckDigestHex = bytesToHex(await sha256(expectedAckSig));

  return {
    envelopeId,
    roomId,
    senderId,
    recipientId,
    ivBase64: bytesToBase64(iv),
    ciphertextBase64: bytesToBase64(new Uint8Array(cipherBuffer)),
    aadUtf8,
    expectedAckDigestHex,
    createdAtMs: Math.floor(input.nowMs),
    expiresAtMs: Math.floor(input.nowMs + input.ttlSeconds * 1000),
  };
}

export class EncryptedEdgeMailboxRelay {
  private readonly envelopes = new Map<string, StoredEncryptedMailboxEnvelope>();
  private readonly purgeAuditLog: MailboxPurgeAuditEntry[] = [];

  public async enqueueEncryptedDeltaEnvelope(input: {
    readonly roomId: string;
    readonly senderId: string;
    readonly recipientId: string;
    readonly plaintextDelta: Uint8Array;
    readonly sharedKeyBytes: Uint8Array;
    readonly ttlSeconds?: number;
    readonly nowMs?: number;
  }): Promise<StoredEncryptedMailboxEnvelope> {
    const sealed = await buildClientSealedEnvelope({
      roomId: input.roomId,
      senderId: input.senderId,
      recipientId: input.recipientId,
      plaintextDelta: input.plaintextDelta,
      sharedKeyBytes: input.sharedKeyBytes,
      ttlSeconds: input.ttlSeconds ?? 3600,
      nowMs: input.nowMs ?? Date.now(),
    });
    this.envelopes.set(sealed.envelopeId, sealed);
    return sealed;
  }

  public getPendingEnvelope(envelopeId: string): StoredEncryptedMailboxEnvelope | null {
    return this.envelopes.get(envelopeId) ?? null;
  }

  public inspectRelayStorageSnapshot(): readonly StoredEncryptedMailboxEnvelope[] {
    return [...this.envelopes.values()];
  }

  public getPurgeAuditLog(): readonly MailboxPurgeAuditEntry[] {
    return [...this.purgeAuditLog];
  }

  public async acknowledgeAndPurgeEnvelope(input: {
    readonly envelopeId: string;
    readonly recipientId: string;
    readonly ackSignatureHex: string;
    readonly nowMs?: number;
  }): Promise<{ readonly purged: boolean; readonly reasonKo: string | null }> {
    const nowMs = input.nowMs ?? Date.now();
    const record = this.envelopes.get(input.envelopeId);
    if (!record) {
      return { purged: false, reasonKo: "해당 봉투가 이미 파기되었거나 존재하지 않습니다." };
    }
    if (record.recipientId !== input.recipientId) {
      this.purgeAuditLog.push({
        envelopeId: input.envelopeId,
        recipientId: input.recipientId,
        status: "rejected-invalid-ack",
        timestampMs: Math.floor(nowMs),
      });
      return { purged: false, reasonKo: "수신자 ID가 봉투 대상과 일치하지 않습니다." };
    }

    const sigBytes = hexToBytes(input.ackSignatureHex);
    const expectedDigestBytes = hexToBytes(record.expectedAckDigestHex);
    if (!sigBytes || !expectedDigestBytes) {
      this.purgeAuditLog.push({
        envelopeId: input.envelopeId,
        recipientId: input.recipientId,
        status: "rejected-invalid-ack",
        timestampMs: Math.floor(nowMs),
      });
      return { purged: false, reasonKo: "ACK 서명 형식이 올바르지 않습니다." };
    }

    const computedDigest = await sha256(sigBytes);
    if (!constantTimeEqualBytes(computedDigest, expectedDigestBytes)) {
      this.purgeAuditLog.push({
        envelopeId: input.envelopeId,
        recipientId: input.recipientId,
        status: "rejected-invalid-ack",
        timestampMs: Math.floor(nowMs),
      });
      return { purged: false, reasonKo: "서명된 ACK 검증 실패 — 봉투를 파기하지 않았습니다." };
    }

    this.envelopes.delete(input.envelopeId);
    this.purgeAuditLog.push({
      envelopeId: input.envelopeId,
      recipientId: input.recipientId,
      status: "purged-after-verified-ack",
      timestampMs: Math.floor(nowMs),
    });
    return { purged: true, reasonKo: null };
  }

  public async receiveDecryptAndAcknowledgeEnvelope(input: {
    readonly envelopeId: string;
    readonly recipientId: string;
    readonly sharedKeyBytes: Uint8Array;
    readonly nowMs?: number;
  }): Promise<{
    readonly ok: boolean;
    readonly plaintextDelta: Uint8Array | null;
    readonly ackSignatureHex: string | null;
    readonly purgedFromRelay: boolean;
    readonly reasonKo: string | null;
  }> {
    const nowMs = input.nowMs ?? Date.now();
    const record = this.envelopes.get(input.envelopeId);
    if (!record) {
      return {
        ok: false,
        plaintextDelta: null,
        ackSignatureHex: null,
        purgedFromRelay: false,
        reasonKo: "수신할 암호화 봉투가 릴레이에 없습니다.",
      };
    }
    if (nowMs >= record.expiresAtMs) {
      this.envelopes.delete(input.envelopeId);
      return {
        ok: false,
        plaintextDelta: null,
        ackSignatureHex: null,
        purgedFromRelay: true,
        reasonKo: "보관 시간이 만료되어 봉투가 자동 파기되었습니다.",
      };
    }
    if (record.recipientId !== input.recipientId) {
      return {
        ok: false,
        plaintextDelta: null,
        ackSignatureHex: null,
        purgedFromRelay: false,
        reasonKo: "요청한 수신자 ID와 봉투 수신자가 다릅니다.",
      };
    }

    const iv = base64ToBytes(record.ivBase64);
    const cipherBytes = base64ToBytes(record.ciphertextBase64);
    if (!iv || iv.byteLength !== 12 || !cipherBytes || cipherBytes.byteLength < 48) {
      return {
        ok: false,
        plaintextDelta: null,
        ackSignatureHex: null,
        purgedFromRelay: false,
        reasonKo: "암호문 봉투 구조가 손상되었습니다.",
      };
    }

    try {
      const aesKey = await importAes256GcmKey(input.sharedKeyBytes);
      const plainBuffer = await requireCrypto().subtle.decrypt(
        {
          name: "AES-GCM",
          iv: toArrayBuffer(iv),
          additionalData: toArrayBuffer(textEncoder.encode(record.aadUtf8)),
          tagLength: 128,
        },
        aesKey,
        toArrayBuffer(cipherBytes),
      );
      const inner = new Uint8Array(plainBuffer);
      const ackSecret = inner.subarray(0, 32);
      const plaintextDelta = new Uint8Array(inner.subarray(32));
      const ackMessage = textEncoder.encode(
        `toonstudio-mailbox-ack-v2|${record.envelopeId}|${record.recipientId}`,
      );
      const ackSignatureHex = bytesToHex(await hmacDigest(ackSecret, ackMessage, "SHA-256"));
      inner.fill(0);

      const purgeResult = await this.acknowledgeAndPurgeEnvelope({
        envelopeId: record.envelopeId,
        recipientId: record.recipientId,
        ackSignatureHex,
        nowMs,
      });
      return {
        ok: purgeResult.purged,
        plaintextDelta,
        ackSignatureHex,
        purgedFromRelay: purgeResult.purged,
        reasonKo: purgeResult.reasonKo,
      };
    } catch {
      return {
        ok: false,
        plaintextDelta: null,
        ackSignatureHex: null,
        purgedFromRelay: false,
        reasonKo: "AES-GCM-256 복호화 실패 — 공유 키가 다르거나 암호문이 변조되었습니다.",
      };
    }
  }
}
