/**
 * ToonStudio P2P 엔진 v2 — 순수 영지식 AES-GCM-256 암호화 엣지 메일박스
 * (클라이언트 암·복호화 함수와 불투명 릴레이 저장소의 완전 분리) 및 단기 HMAC-TURN 재공개.
 */

import {
  LOWERCASE_SHA256_HEX_PATTERN,
  assertNonNegativeSafeInteger,
  assertPositiveSafeInteger,
  assertSafeIdentifier,
  base64ToBytes,
  bytesToBase64,
  bytesToHex,
  concatBytes,
  constantTimeEqualBytes,
  encodeLengthPrefixedFields,
  hexToBytes,
  hmacDigest,
  importAes256GcmKey,
  isSafeIdentifier,
  randomBytes,
  requireCrypto,
  sha256,
  toArrayBuffer,
} from "./p2p-crypto-primitives";
import {
  DEFAULT_ALLOWED_TURN_HOSTS,
  DEFAULT_TURN_FALLBACK_URLS,
  MAX_TURN_CREDENTIAL_TTL_SECONDS,
  MIN_TURN_CREDENTIAL_TTL_SECONDS,
  MIN_TURN_SECRET_BYTES,
  generateEphemeralTurnSharedSecret,
  issueShortLivedTurnCredentials,
  validateTurnTcp443FallbackUrls,
  verifyShortLivedTurnCredential,
  type ShortLivedTurnCredentialGrant,
  type TurnFallbackUrlValidation,
} from "./p2p-short-lived-turn";

export {
  DEFAULT_ALLOWED_TURN_HOSTS,
  DEFAULT_TURN_FALLBACK_URLS,
  MAX_TURN_CREDENTIAL_TTL_SECONDS,
  MIN_TURN_CREDENTIAL_TTL_SECONDS,
  MIN_TURN_SECRET_BYTES,
  generateEphemeralTurnSharedSecret,
  issueShortLivedTurnCredentials,
  validateTurnTcp443FallbackUrls,
  verifyShortLivedTurnCredential,
  type ShortLivedTurnCredentialGrant,
  type TurnFallbackUrlValidation,
};

export const DEFAULT_MAX_MAILBOX_TOTAL_ENVELOPES = 128;
export const DEFAULT_MAX_MAILBOX_PER_RECIPIENT = 32;
export const DEFAULT_MAX_MAILBOX_CIPHERTEXT_BYTES = 1_048_576; // 1 MiB
export const DEFAULT_MAX_MAILBOX_AUDIT_ENTRIES = 256;
export const DEFAULT_MAX_FAILED_ACK_ATTEMPTS = 5;

const UNIFORM_RELAY_ACK_ERROR_KO = "ACK 검증에 실패했거나 봉투를 처리할 수 없습니다.";

export interface OpaqueEncryptedMailboxEnvelope {
  readonly envelopeId: string;
  readonly roomId: string;
  readonly senderId: string;
  readonly recipientId: string;
  readonly epoch: number;
  readonly senderSeq: number;
  readonly ivBase64: string;
  readonly ciphertextBase64: string;
  readonly expectedAckDigestHex: string;
  readonly createdAtMs: number;
  readonly expiresAtMs: number;
}

export interface MailboxPurgeAuditEntry {
  readonly envelopeId: string;
  readonly recipientId: string;
  readonly status:
    | "purged-after-verified-ack"
    | "purged-expired"
    | "rejected-ack"
    | "rate-limited-ack";
  readonly timestampMs: number;
}

export interface ClientMailboxReceiverState {
  readonly seenEnvelopeIds: Set<string>;
  readonly maxTrackedIds: number;
}

export function createClientMailboxReceiverState(maxTrackedIds = 4096): ClientMailboxReceiverState {
  return {
    seenEnvelopeIds: new Set<string>(),
    maxTrackedIds: Math.max(64, Math.floor(maxTrackedIds)),
  };
}

export function generateMailboxSymmetricKeyBytes(): Uint8Array {
  return randomBytes(32);
}

function buildMailboxMetadataAad(meta: {
  readonly envelopeId: string;
  readonly roomId: string;
  readonly senderId: string;
  readonly recipientId: string;
  readonly epoch: number;
  readonly senderSeq: number;
  readonly createdAtMs: number;
  readonly expiresAtMs: number;
  readonly expectedAckDigestHex: string;
}): Uint8Array {
  return encodeLengthPrefixedFields([
    "toonstudio-mailbox-aad-v2",
    meta.envelopeId,
    meta.roomId,
    meta.senderId,
    meta.recipientId,
    meta.epoch,
    meta.senderSeq,
    meta.createdAtMs,
    meta.expiresAtMs,
    meta.expectedAckDigestHex,
  ]);
}

function buildMailboxAckMessage(
  envelopeId: string,
  roomId: string,
  recipientId: string,
  epoch: number,
): Uint8Array {
  return encodeLengthPrefixedFields([
    "toonstudio-mailbox-ack-v2",
    envelopeId,
    roomId,
    recipientId,
    epoch,
  ]);
}

/**
 * [클라이언트 전용] 오프라인 델타를 AES-GCM-256으로 봉인해 불투명 암호문 봉투를 생성한다.
 */
export async function sealClientDeltaEnvelope(input: {
  readonly roomId: string;
  readonly senderId: string;
  readonly recipientId: string;
  readonly epoch: number;
  readonly senderSeq: number;
  readonly plaintextDelta: Uint8Array;
  readonly sharedKeyBytes: Uint8Array;
  readonly ttlSeconds?: number;
  readonly nowMs?: number;
}): Promise<OpaqueEncryptedMailboxEnvelope> {
  const roomId = assertSafeIdentifier(input.roomId, "roomId");
  const senderId = assertSafeIdentifier(input.senderId, "senderId");
  const recipientId = assertSafeIdentifier(input.recipientId, "recipientId");
  const epoch = assertPositiveSafeInteger(input.epoch, "epoch");
  const senderSeq = assertNonNegativeSafeInteger(input.senderSeq, "senderSeq");
  const ttlSeconds = input.ttlSeconds ?? 3600;
  if (!Number.isFinite(ttlSeconds) || ttlSeconds < 30 || ttlSeconds > 86_400) {
    throw new RangeError("메일박스 보관 TTL은 30초~86,400초 범위여야 합니다.");
  }
  if (input.plaintextDelta.byteLength > DEFAULT_MAX_MAILBOX_CIPHERTEXT_BYTES - 64) {
    throw new RangeError("메일박스 델타 크기가 최대 허용 바이트 상한을 초과했습니다.");
  }

  const nowMs = Math.floor(input.nowMs ?? Date.now());
  const expiresAtMs = Math.floor(nowMs + ttlSeconds * 1000);
  const envelopeId = `mbx-${bytesToHex(randomBytes(12))}`;
  const iv = randomBytes(12);
  const ackSecretBytes = randomBytes(32);

  const expectedAckSig = await hmacDigest(
    ackSecretBytes,
    buildMailboxAckMessage(envelopeId, roomId, recipientId, epoch),
    "SHA-256",
  );
  const expectedAckDigestHex = bytesToHex(await sha256(expectedAckSig));
  const aadBytes = buildMailboxMetadataAad({
    envelopeId,
    roomId,
    senderId,
    recipientId,
    epoch,
    senderSeq,
    createdAtMs: nowMs,
    expiresAtMs,
    expectedAckDigestHex,
  });

  const aesKey = await importAes256GcmKey(input.sharedKeyBytes);
  const innerPlaintext = concatBytes([ackSecretBytes, input.plaintextDelta]);
  ackSecretBytes.fill(0);

  const cipherBuffer = await requireCrypto().subtle.encrypt(
    {
      name: "AES-GCM",
      iv: toArrayBuffer(iv),
      additionalData: toArrayBuffer(aadBytes),
      tagLength: 128,
    },
    aesKey,
    toArrayBuffer(innerPlaintext),
  );
  innerPlaintext.fill(0);

  return {
    envelopeId,
    roomId,
    senderId,
    recipientId,
    epoch,
    senderSeq,
    ivBase64: bytesToBase64(iv),
    ciphertextBase64: bytesToBase64(new Uint8Array(cipherBuffer)),
    expectedAckDigestHex,
    createdAtMs: nowMs,
    expiresAtMs,
  };
}

/**
 * [클라이언트 전용] 봉투 필드로 길이 접두 AAD를 직접 재계산해 AES-GCM-256 복호화·리플레이 차단·서명 ACK를 수행한다.
 */
export async function openClientDeltaEnvelopeAndSignAck(input: {
  readonly envelope: OpaqueEncryptedMailboxEnvelope;
  readonly expectedRecipientId: string;
  readonly minAcceptedEpoch?: number;
  readonly sharedKeyBytes: Uint8Array;
  readonly receiverState?: ClientMailboxReceiverState;
  readonly nowMs?: number;
}): Promise<{
  readonly ok: boolean;
  readonly plaintextDelta: Uint8Array | null;
  readonly ackSignatureHex: string | null;
  readonly reasonKo: string | null;
}> {
  const { envelope, receiverState } = input;
  const nowMs = Math.floor(input.nowMs ?? Date.now());
  const minAcceptedEpoch = input.minAcceptedEpoch ?? 1;

  if (receiverState?.seenEnvelopeIds.has(envelope.envelopeId)) {
    return { ok: false, plaintextDelta: null, ackSignatureHex: null, reasonKo: "이미 처리된 봉투 ID입니다(리플레이 차단)." };
  }
  if (envelope.recipientId !== input.expectedRecipientId) {
    return { ok: false, plaintextDelta: null, ackSignatureHex: null, reasonKo: "요청 수신자와 봉투 수신자가 일치하지 않습니다." };
  }
  if (!Number.isSafeInteger(envelope.epoch) || envelope.epoch < minAcceptedEpoch) {
    return { ok: false, plaintextDelta: null, ackSignatureHex: null, reasonKo: "허용 최소 Epoch 미만 봉투입니다(권한 회수 이후 구 Epoch 차단)." };
  }
  if (nowMs >= envelope.expiresAtMs) {
    return { ok: false, plaintextDelta: null, ackSignatureHex: null, reasonKo: "만료된 암호화 봉투입니다." };
  }

  const iv = base64ToBytes(envelope.ivBase64);
  const cipherBytes = base64ToBytes(envelope.ciphertextBase64);
  if (!iv || iv.byteLength !== 12 || !cipherBytes || cipherBytes.byteLength < 48) {
    return { ok: false, plaintextDelta: null, ackSignatureHex: null, reasonKo: "암호문 봉투 형식이 손상되었습니다." };
  }

  const recomputedAad = buildMailboxMetadataAad({
    envelopeId: envelope.envelopeId,
    roomId: envelope.roomId,
    senderId: envelope.senderId,
    recipientId: envelope.recipientId,
    epoch: envelope.epoch,
    senderSeq: envelope.senderSeq,
    createdAtMs: envelope.createdAtMs,
    expiresAtMs: envelope.expiresAtMs,
    expectedAckDigestHex: envelope.expectedAckDigestHex,
  });

  try {
    const aesKey = await importAes256GcmKey(input.sharedKeyBytes);
    const plainBuffer = await requireCrypto().subtle.decrypt(
      {
        name: "AES-GCM",
        iv: toArrayBuffer(iv),
        additionalData: toArrayBuffer(recomputedAad),
        tagLength: 128,
      },
      aesKey,
      toArrayBuffer(cipherBytes),
    );
    const inner = new Uint8Array(plainBuffer);
    const ackSecret = inner.subarray(0, 32);
    const plaintextDelta = new Uint8Array(inner.subarray(32));
    const ackSig = await hmacDigest(
      ackSecret,
      buildMailboxAckMessage(
        envelope.envelopeId,
        envelope.roomId,
        envelope.recipientId,
        envelope.epoch,
      ),
      "SHA-256",
    );
    inner.fill(0);

    if (receiverState) {
      if (receiverState.seenEnvelopeIds.size >= receiverState.maxTrackedIds) {
        const oldest = receiverState.seenEnvelopeIds.values().next().value;
        if (typeof oldest === "string") receiverState.seenEnvelopeIds.delete(oldest);
      }
      receiverState.seenEnvelopeIds.add(envelope.envelopeId);
    }
    return { ok: true, plaintextDelta, ackSignatureHex: bytesToHex(ackSig), reasonKo: null };
  } catch {
    return {
      ok: false,
      plaintextDelta: null,
      ackSignatureHex: null,
      reasonKo: "AES-GCM-256 복호화 실패 — 키 불일치 또는 메타데이터/암호문 변조가 감지되었습니다.",
    };
  }
}

export interface EncryptedMailboxRelayOptions {
  readonly maxTotalEnvelopes?: number;
  readonly maxEnvelopesPerRecipient?: number;
  readonly maxCiphertextBytes?: number;
  readonly maxAuditEntries?: number;
  readonly maxFailedAckAttempts?: number;
}

/**
 * 순수 영지식 엣지 메일박스 릴레이 (평문·복호화 키 인자 0건, 유계 큐·만료 스윕·ACK 속도 제한·in-flight 잠금).
 */
export class EncryptedEdgeMailboxRelay {
  private readonly envelopes = new Map<string, OpaqueEncryptedMailboxEnvelope>();
  private readonly inFlightLocks = new Map<string, string>();
  private readonly failedAckCounts = new Map<string, number>();
  private readonly auditRing: MailboxPurgeAuditEntry[] = [];

  private readonly maxTotalEnvelopes: number;
  private readonly maxEnvelopesPerRecipient: number;
  private readonly maxCiphertextBytes: number;
  private readonly maxAuditEntries: number;
  private readonly maxFailedAckAttempts: number;

  public constructor(options: EncryptedMailboxRelayOptions = {}) {
    this.maxTotalEnvelopes = Math.max(1, options.maxTotalEnvelopes ?? DEFAULT_MAX_MAILBOX_TOTAL_ENVELOPES);
    this.maxEnvelopesPerRecipient = Math.max(
      1,
      options.maxEnvelopesPerRecipient ?? DEFAULT_MAX_MAILBOX_PER_RECIPIENT,
    );
    this.maxCiphertextBytes = Math.max(
      256,
      options.maxCiphertextBytes ?? DEFAULT_MAX_MAILBOX_CIPHERTEXT_BYTES,
    );
    this.maxAuditEntries = Math.min(
      DEFAULT_MAX_MAILBOX_AUDIT_ENTRIES,
      Math.max(8, options.maxAuditEntries ?? DEFAULT_MAX_MAILBOX_AUDIT_ENTRIES),
    );
    this.maxFailedAckAttempts = Math.max(
      1,
      options.maxFailedAckAttempts ?? DEFAULT_MAX_FAILED_ACK_ATTEMPTS,
    );
  }

  private pushAudit(entry: MailboxPurgeAuditEntry): void {
    if (this.auditRing.length >= this.maxAuditEntries) this.auditRing.shift();
    this.auditRing.push(entry);
  }

  private sweepExpired(nowMs: number): void {
    for (const [id, envelope] of this.envelopes.entries()) {
      if (nowMs >= envelope.expiresAtMs) {
        this.envelopes.delete(id);
        this.inFlightLocks.delete(id);
        this.failedAckCounts.delete(id);
        this.pushAudit({
          envelopeId: id,
          recipientId: envelope.recipientId,
          status: "purged-expired",
          timestampMs: Math.floor(nowMs),
        });
      }
    }
  }

  public putSealedEnvelope(
    envelope: OpaqueEncryptedMailboxEnvelope,
    nowMs = Date.now(),
  ): { readonly accepted: boolean; readonly reasonKo: string | null } {
    this.sweepExpired(nowMs);
    if (
      !isSafeIdentifier(envelope.envelopeId) ||
      !isSafeIdentifier(envelope.roomId) ||
      !isSafeIdentifier(envelope.senderId) ||
      !isSafeIdentifier(envelope.recipientId) ||
      !LOWERCASE_SHA256_HEX_PATTERN.test(envelope.expectedAckDigestHex)
    ) {
      return { accepted: false, reasonKo: "봉투 메타데이터 식별자 또는 ACK 해시 형식이 유효하지 않습니다." };
    }
    if (nowMs >= envelope.expiresAtMs || envelope.expiresAtMs <= envelope.createdAtMs) {
      return { accepted: false, reasonKo: "이미 만료되었거나 유효 기간이 잘못된 봉투입니다." };
    }
    if (this.envelopes.has(envelope.envelopeId)) {
      return { accepted: false, reasonKo: "중복된 봉투 ID는 적재할 수 없습니다." };
    }

    const cipherBytes = base64ToBytes(envelope.ciphertextBase64);
    if (!cipherBytes || cipherBytes.byteLength < 48 || cipherBytes.byteLength > this.maxCiphertextBytes) {
      return { accepted: false, reasonKo: "암호문 크기가 허용 상한을 벗어났습니다." };
    }
    if (this.envelopes.size >= this.maxTotalEnvelopes) {
      return { accepted: false, reasonKo: "릴레이 전체 보관 상한에 도달했습니다." };
    }

    let recipientCount = 0;
    for (const item of this.envelopes.values()) {
      if (item.recipientId === envelope.recipientId) recipientCount += 1;
    }
    if (recipientCount >= this.maxEnvelopesPerRecipient) {
      return { accepted: false, reasonKo: "수신자별 메일박스 보관 상한에 도달했습니다." };
    }
    this.envelopes.set(envelope.envelopeId, { ...envelope });
    return { accepted: true, reasonKo: null };
  }

  public getSealedEnvelope(envelopeId: string, nowMs = Date.now()): OpaqueEncryptedMailboxEnvelope | null {
    this.sweepExpired(nowMs);
    const record = this.envelopes.get(envelopeId);
    return record ? { ...record } : null;
  }

  public checkoutSealedEnvelope(
    envelopeId: string,
    recipientId: string,
    nowMs = Date.now(),
  ): { readonly envelope: OpaqueEncryptedMailboxEnvelope | null; readonly reasonKo: string | null } {
    this.sweepExpired(nowMs);
    const record = this.envelopes.get(envelopeId);
    if (!record || record.recipientId !== recipientId) {
      return { envelope: null, reasonKo: UNIFORM_RELAY_ACK_ERROR_KO };
    }
    if (this.inFlightLocks.has(envelopeId)) {
      return { envelope: null, reasonKo: "해당 봉투가 이미 다른 세션에서 수신 처리 중입니다." };
    }
    this.inFlightLocks.set(envelopeId, recipientId);
    return { envelope: { ...record }, reasonKo: null };
  }

  public releaseInFlightEnvelope(envelopeId: string, recipientId: string): void {
    if (this.inFlightLocks.get(envelopeId) === recipientId) {
      this.inFlightLocks.delete(envelopeId);
    }
  }

  public inspectRelayStorageSnapshot(nowMs = Date.now()): readonly OpaqueEncryptedMailboxEnvelope[] {
    this.sweepExpired(nowMs);
    return [...this.envelopes.values()].map((item) => ({ ...item }));
  }

  public getPurgeAuditLog(): readonly MailboxPurgeAuditEntry[] {
    return [...this.auditRing];
  }

  public async acknowledgeAndPurge(input: {
    readonly envelopeId: string;
    readonly recipientId: string;
    readonly ackSignatureHex: string;
    readonly nowMs?: number;
  }): Promise<{ readonly purged: boolean; readonly reasonKo: string | null }> {
    const nowMs = Math.floor(input.nowMs ?? Date.now());
    this.sweepExpired(nowMs);

    const attempts = this.failedAckCounts.get(input.envelopeId) ?? 0;
    if (attempts >= this.maxFailedAckAttempts) {
      this.pushAudit({
        envelopeId: input.envelopeId,
        recipientId: input.recipientId,
        status: "rate-limited-ack",
        timestampMs: nowMs,
      });
      return { purged: false, reasonKo: UNIFORM_RELAY_ACK_ERROR_KO };
    }

    const record = this.envelopes.get(input.envelopeId);
    const sigBytes = hexToBytes(input.ackSignatureHex);
    const expectedDigestBytes = record ? hexToBytes(record.expectedAckDigestHex) : null;
    if (!record || record.recipientId !== input.recipientId || !sigBytes || !expectedDigestBytes) {
      this.failedAckCounts.set(input.envelopeId, attempts + 1);
      this.pushAudit({
        envelopeId: input.envelopeId,
        recipientId: input.recipientId,
        status: "rejected-ack",
        timestampMs: nowMs,
      });
      return { purged: false, reasonKo: UNIFORM_RELAY_ACK_ERROR_KO };
    }

    const computedDigest = await sha256(sigBytes);
    if (!constantTimeEqualBytes(computedDigest, expectedDigestBytes)) {
      this.failedAckCounts.set(input.envelopeId, attempts + 1);
      this.pushAudit({
        envelopeId: input.envelopeId,
        recipientId: input.recipientId,
        status: "rejected-ack",
        timestampMs: nowMs,
      });
      return { purged: false, reasonKo: UNIFORM_RELAY_ACK_ERROR_KO };
    }

    this.envelopes.delete(input.envelopeId);
    this.inFlightLocks.delete(input.envelopeId);
    this.failedAckCounts.delete(input.envelopeId);
    this.pushAudit({
      envelopeId: input.envelopeId,
      recipientId: input.recipientId,
      status: "purged-after-verified-ack",
      timestampMs: nowMs,
    });
    return { purged: true, reasonKo: null };
  }
}
