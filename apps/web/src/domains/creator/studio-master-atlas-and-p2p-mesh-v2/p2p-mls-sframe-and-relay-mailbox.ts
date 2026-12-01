/**
 * ToonStudio P2P 엔진 v2 — RFC 9420 MLS 영감 그룹 Epoch 키 스케줄 & SFrame 패킷 봉인/검증.
 * 단기 HMAC-TURN(TCP/443) 및 AES-GCM-256 암호화 엣지 메일박스를 함께 공개한다.
 *
 * [정직한 프로토콜 범위 고지]
 * - 본 모듈은 RFC 9420 MLS/SFrame의 핵심 키 스케줄·Epoch 회전·인증 암호화를 Web Crypto
 *   (AES-GCM-256 · HKDF-SHA256)로 구현한 ToonStudio 앱 계층 프로토콜이며,
 *   외부 IETF OpenMLS 바이너리 구현이 아닙니다.
 * - NAT/CGNAT 10~20% 차단 환경 대응을 위해 단기 HMAC-TURN(TCP/443) 폴백을 함께 운용합니다.
 */

import {
  DEFAULT_TURN_FALLBACK_URLS,
  EncryptedEdgeMailboxRelay,
  MAX_TURN_CREDENTIAL_TTL_SECONDS,
  MIN_TURN_CREDENTIAL_TTL_SECONDS,
  MIN_TURN_SECRET_BYTES,
  base64ToBytes,
  bytesToBase64,
  bytesToHex,
  concatBytes,
  constantTimeEqualBytes,
  decodeUtf8Bytes,
  encodeUtf8Bytes,
  generateEphemeralTurnSharedSecret,
  generateMailboxSymmetricKeyBytes,
  hkdfSha256,
  importAes256GcmKey,
  issueShortLivedTurnCredentials,
  randomBytes,
  requireCrypto,
  sha256,
  toArrayBuffer,
  validateTurnTcp443FallbackUrls,
  verifyShortLivedTurnCredential,
  type MailboxPurgeAuditEntry,
  type ShortLivedTurnCredentialGrant,
  type StoredEncryptedMailboxEnvelope,
  type TurnFallbackUrlValidation,
} from "./p2p-turn-and-encrypted-mailbox";

export {
  DEFAULT_TURN_FALLBACK_URLS,
  EncryptedEdgeMailboxRelay,
  MAX_TURN_CREDENTIAL_TTL_SECONDS,
  MIN_TURN_CREDENTIAL_TTL_SECONDS,
  MIN_TURN_SECRET_BYTES,
  constantTimeEqualBytes,
  decodeUtf8Bytes,
  encodeUtf8Bytes,
  generateEphemeralTurnSharedSecret,
  generateMailboxSymmetricKeyBytes,
  issueShortLivedTurnCredentials,
  validateTurnTcp443FallbackUrls,
  verifyShortLivedTurnCredential,
  type MailboxPurgeAuditEntry,
  type ShortLivedTurnCredentialGrant,
  type StoredEncryptedMailboxEnvelope,
  type TurnFallbackUrlValidation,
};

export const P2P_V2_PROTOCOL_NOTICE = Object.freeze({
  protocolScopeKo:
    "RFC 9420 MLS 및 SFrame의 Epoch 키 스케줄·인증 암호화 모델을 Web Crypto로 구현한 ToonStudio 앱 계층 프로토콜입니다(외부 OpenMLS 바이너리 미사용).",
  natRealityKo:
    "실제 네트워크의 약 10~20%는 기업 방화벽·CGNAT으로 직접 WebRTC P2P가 차단되므로, 만료 600초 이하 단기 HMAC-TURN(TCP/443) 폴백과 암호화 임시 릴레이를 함께 운용합니다.",
  zeroPlaintextMailboxKo:
    "오프라인 핸드오프 릴레이에는 AES-GCM-256 암호문과 단방향 ACK 해시만 임시 보관되며, 수신 측 서명 ACK 검증 즉시 영구 파기됩니다.",
});

export type MlsMemberRole = "owner" | "assistant" | "freelancer" | "reviewer";

export interface MlsMemberProfileInput {
  readonly memberId: string;
  readonly displayNameKo: string;
  readonly role: MlsMemberRole;
}

export interface MlsGroupMemberState extends MlsMemberProfileInput {
  readonly joinedAtEpoch: number;
  readonly leafCommitmentHex: string;
}

export interface MemberEpochKeyEntry {
  readonly roomId: string;
  readonly epoch: number;
  readonly keyId: string;
  readonly epochFingerprintHex: string;
  readonly sframeKey: CryptoKey;
  readonly baseNonce: Uint8Array;
}

export interface MemberEpochKeyring {
  readonly memberId: string;
  readonly roomId: string;
  readonly keysByEpoch: Readonly<Record<number, MemberEpochKeyEntry>>;
}

export interface MlsEpochAuditEntry {
  readonly epoch: number;
  readonly event: "group-init" | "member-added" | "member-removed-rekey";
  readonly subjectMemberId: string;
  readonly activeMemberCount: number;
  readonly treeRootHashHex: string;
  readonly epochFingerprintHex: string;
}

export interface MlsSframeGroupSession {
  readonly roomId: string;
  readonly epoch: number;
  readonly treeRootHashHex: string;
  readonly epochFingerprintHex: string;
  readonly members: readonly MlsGroupMemberState[];
  readonly revokedMemberIds: readonly string[];
  readonly memberKeyrings: Readonly<Record<string, MemberEpochKeyring>>;
  readonly auditLog: readonly MlsEpochAuditEntry[];
  readonly internalEpochSecret: Uint8Array;
  readonly internalLeafSecrets: Readonly<Record<string, Uint8Array>>;
}

export interface SframeSealedPacket {
  readonly roomId: string;
  readonly epoch: number;
  readonly keyId: string;
  readonly senderMemberId: string;
  readonly frameCounter: number;
  readonly aadUtf8: string;
  readonly ciphertextBase64: string;
}

export interface SframeOpenResult {
  readonly ok: boolean;
  readonly plaintext: Uint8Array | null;
  readonly verifiedEpoch: number | null;
  readonly reasonKo: string | null;
}

function buildSframeNonce(baseNonce: Uint8Array, frameCounter: number): Uint8Array {
  const nonce = new Uint8Array(12);
  nonce.set(baseNonce.subarray(0, 12));
  const counterBytes = new Uint8Array(12);
  const view = new DataView(counterBytes.buffer);
  view.setUint32(4, Math.floor(frameCounter / 0x1_0000_0000) >>> 0, false);
  view.setUint32(8, frameCounter >>> 0, false);
  for (let i = 0; i < 12; i += 1) {
    nonce[i] = (nonce[i] ?? 0) ^ (counterBytes[i] ?? 0);
  }
  return nonce;
}

function buildCanonicalSframeAad(
  roomId: string,
  epoch: number,
  keyId: string,
  senderMemberId: string,
  frameCounter: number,
): string {
  return `toonstudio-sframe-v2|${roomId}|${epoch}|${keyId}|${senderMemberId}|${frameCounter}`;
}

async function computeMemberTreeRootHash(
  roomId: string,
  members: readonly MlsGroupMemberState[],
): Promise<Uint8Array> {
  const transcript = [...members]
    .sort((a, b) => a.memberId.localeCompare(b.memberId))
    .map((m) => `${m.memberId}:${m.role}:${m.joinedAtEpoch}:${m.leafCommitmentHex}`)
    .join("|");
  return sha256(encodeUtf8Bytes(`toonstudio-mls-tree-v2|${roomId}|${transcript}`));
}

async function deriveEpochMaterial(input: {
  readonly roomId: string;
  readonly epoch: number;
  readonly prevEpochSecret: Uint8Array;
  readonly members: readonly MlsGroupMemberState[];
  readonly leafSecrets: Readonly<Record<string, Uint8Array>>;
}): Promise<{
  readonly epochSecret: Uint8Array;
  readonly treeRootHashHex: string;
  readonly epochFingerprintHex: string;
  readonly keyEntry: MemberEpochKeyEntry;
}> {
  const treeRootHash = await computeMemberTreeRootHash(input.roomId, input.members);
  const commitEntropy = randomBytes(32);
  const activeLeafSecrets = [...input.members]
    .sort((a, b) => a.memberId.localeCompare(b.memberId))
    .map((m) => input.leafSecrets[m.memberId] ?? randomBytes(32));

  const combinedIkm = concatBytes([input.prevEpochSecret, commitEntropy, ...activeLeafSecrets]);
  const epochSecret = await hkdfSha256(
    combinedIkm,
    treeRootHash,
    `toonstudio-mls-epoch-secret-v2:${input.roomId}:${input.epoch}`,
    32,
  );
  const rawSframeKey = await hkdfSha256(
    epochSecret,
    treeRootHash,
    `toonstudio-sframe-aes256gcm-v2:${input.roomId}:${input.epoch}`,
    32,
  );
  const baseNonce = await hkdfSha256(
    epochSecret,
    treeRootHash,
    `toonstudio-sframe-nonce-v2:${input.roomId}:${input.epoch}`,
    12,
  );
  const fingerprintBytes = await sha256(
    concatBytes([encodeUtf8Bytes("fp-v2:"), epochSecret.subarray(0, 16), treeRootHash]),
  );
  const sframeKey = await importAes256GcmKey(rawSframeKey);
  rawSframeKey.fill(0);

  const epochFingerprintHex = bytesToHex(fingerprintBytes).slice(0, 24);
  const treeRootHashHex = bytesToHex(treeRootHash);
  const keyId = `ep-${input.epoch}-${epochFingerprintHex.slice(0, 8)}`;

  return {
    epochSecret,
    treeRootHashHex,
    epochFingerprintHex,
    keyEntry: {
      roomId: input.roomId,
      epoch: input.epoch,
      keyId,
      epochFingerprintHex,
      sframeKey,
      baseNonce,
    },
  };
}

export async function createMlsSframeGroupSession(input: {
  readonly roomId: string;
  readonly initialMembers: readonly MlsMemberProfileInput[];
}): Promise<MlsSframeGroupSession> {
  const roomId = input.roomId.trim();
  if (!roomId) throw new RangeError("roomId는 비어 있을 수 없습니다.");
  if (input.initialMembers.length === 0) {
    throw new RangeError("최소 1명 이상의 초기 멤버가 필요합니다.");
  }

  const seen = new Set<string>();
  const leafSecrets: Record<string, Uint8Array> = {};
  const members: MlsGroupMemberState[] = [];

  for (const profile of input.initialMembers) {
    const memberId = profile.memberId.trim();
    if (!memberId || seen.has(memberId)) {
      throw new RangeError(`유효하지 않거나 중복된 memberId입니다: ${profile.memberId}`);
    }
    seen.add(memberId);
    const secret = randomBytes(32);
    leafSecrets[memberId] = secret;
    const commitment = bytesToHex(await sha256(concatBytes([encodeUtf8Bytes(memberId), secret])));
    members.push({
      memberId,
      displayNameKo: profile.displayNameKo.trim() || memberId,
      role: profile.role,
      joinedAtEpoch: 1,
      leafCommitmentHex: commitment,
    });
  }

  const derived = await deriveEpochMaterial({
    roomId,
    epoch: 1,
    prevEpochSecret: randomBytes(32),
    members,
    leafSecrets,
  });

  const memberKeyrings: Record<string, MemberEpochKeyring> = {};
  for (const member of members) {
    memberKeyrings[member.memberId] = {
      memberId: member.memberId,
      roomId,
      keysByEpoch: { 1: derived.keyEntry },
    };
  }

  return {
    roomId,
    epoch: 1,
    treeRootHashHex: derived.treeRootHashHex,
    epochFingerprintHex: derived.epochFingerprintHex,
    members,
    revokedMemberIds: [],
    memberKeyrings,
    auditLog: [
      {
        epoch: 1,
        event: "group-init",
        subjectMemberId: members[0]?.memberId ?? "owner",
        activeMemberCount: members.length,
        treeRootHashHex: derived.treeRootHashHex,
        epochFingerprintHex: derived.epochFingerprintHex,
      },
    ],
    internalEpochSecret: derived.epochSecret,
    internalLeafSecrets: leafSecrets,
  };
}

export async function addMemberAndAdvanceEpoch(
  session: MlsSframeGroupSession,
  newMember: MlsMemberProfileInput,
): Promise<MlsSframeGroupSession> {
  const memberId = newMember.memberId.trim();
  if (!memberId) throw new RangeError("추가할 memberId가 비어 있습니다.");
  if (session.members.some((m) => m.memberId === memberId)) {
    throw new RangeError(`이미 그룹에 존재하는 멤버입니다: ${memberId}`);
  }

  const nextEpoch = session.epoch + 1;
  const leafSecret = randomBytes(32);
  const commitment = bytesToHex(await sha256(concatBytes([encodeUtf8Bytes(memberId), leafSecret])));

  const nextLeafSecrets: Record<string, Uint8Array> = {
    ...session.internalLeafSecrets,
    [memberId]: leafSecret,
  };
  const nextMembers: readonly MlsGroupMemberState[] = [
    ...session.members,
    {
      memberId,
      displayNameKo: newMember.displayNameKo.trim() || memberId,
      role: newMember.role,
      joinedAtEpoch: nextEpoch,
      leafCommitmentHex: commitment,
    },
  ];

  const derived = await deriveEpochMaterial({
    roomId: session.roomId,
    epoch: nextEpoch,
    prevEpochSecret: session.internalEpochSecret,
    members: nextMembers,
    leafSecrets: nextLeafSecrets,
  });

  const nextKeyrings: Record<string, MemberEpochKeyring> = { ...session.memberKeyrings };
  for (const member of nextMembers) {
    const existing = nextKeyrings[member.memberId];
    nextKeyrings[member.memberId] = {
      memberId: member.memberId,
      roomId: session.roomId,
      keysByEpoch: { ...(existing?.keysByEpoch ?? {}), [nextEpoch]: derived.keyEntry },
    };
  }

  return {
    ...session,
    epoch: nextEpoch,
    treeRootHashHex: derived.treeRootHashHex,
    epochFingerprintHex: derived.epochFingerprintHex,
    members: nextMembers,
    revokedMemberIds: session.revokedMemberIds.filter((id) => id !== memberId),
    memberKeyrings: nextKeyrings,
    auditLog: [
      ...session.auditLog,
      {
        epoch: nextEpoch,
        event: "member-added",
        subjectMemberId: memberId,
        activeMemberCount: nextMembers.length,
        treeRootHashHex: derived.treeRootHashHex,
        epochFingerprintHex: derived.epochFingerprintHex,
      },
    ],
    internalEpochSecret: derived.epochSecret,
    internalLeafSecrets: nextLeafSecrets,
  };
}

export async function removeMemberAndAdvanceEpoch(
  session: MlsSframeGroupSession,
  targetMemberId: string,
): Promise<MlsSframeGroupSession> {
  const normalizedId = targetMemberId.trim();
  if (!session.members.some((m) => m.memberId === normalizedId)) {
    throw new RangeError(`제거 대상 멤버를 찾을 수 없습니다: ${targetMemberId}`);
  }
  if (session.members.length <= 1) {
    throw new RangeError("그룹의 마지막 남은 멤버는 제거할 수 없습니다.");
  }

  const nextEpoch = session.epoch + 1;
  const remaining = session.members.filter((m) => m.memberId !== normalizedId);
  const nextLeafSecrets: Record<string, Uint8Array> = {};
  const rotatedMembers: MlsGroupMemberState[] = [];
  for (const member of remaining) {
    const secret = randomBytes(32);
    nextLeafSecrets[member.memberId] = secret;
    const commitment = bytesToHex(
      await sha256(concatBytes([encodeUtf8Bytes(member.memberId), secret])),
    );
    rotatedMembers.push({ ...member, leafCommitmentHex: commitment });
  }

  const derived = await deriveEpochMaterial({
    roomId: session.roomId,
    epoch: nextEpoch,
    prevEpochSecret: randomBytes(32),
    members: rotatedMembers,
    leafSecrets: nextLeafSecrets,
  });

  const nextKeyrings: Record<string, MemberEpochKeyring> = { ...session.memberKeyrings };
  for (const member of rotatedMembers) {
    const existing = nextKeyrings[member.memberId];
    nextKeyrings[member.memberId] = {
      memberId: member.memberId,
      roomId: session.roomId,
      keysByEpoch: { ...(existing?.keysByEpoch ?? {}), [nextEpoch]: derived.keyEntry },
    };
  }

  return {
    ...session,
    epoch: nextEpoch,
    treeRootHashHex: derived.treeRootHashHex,
    epochFingerprintHex: derived.epochFingerprintHex,
    members: rotatedMembers,
    revokedMemberIds: [...new Set([...session.revokedMemberIds, normalizedId])],
    memberKeyrings: nextKeyrings,
    auditLog: [
      ...session.auditLog,
      {
        epoch: nextEpoch,
        event: "member-removed-rekey",
        subjectMemberId: normalizedId,
        activeMemberCount: rotatedMembers.length,
        treeRootHashHex: derived.treeRootHashHex,
        epochFingerprintHex: derived.epochFingerprintHex,
      },
    ],
    internalEpochSecret: derived.epochSecret,
    internalLeafSecrets: nextLeafSecrets,
  };
}

export async function sealSframeMediaPacket(input: {
  readonly keyring: MemberEpochKeyring;
  readonly epoch: number;
  readonly frameCounter: number;
  readonly plaintext: Uint8Array;
}): Promise<SframeSealedPacket> {
  if (
    !Number.isInteger(input.frameCounter) ||
    input.frameCounter < 0 ||
    input.frameCounter > 0xffffffff
  ) {
    throw new RangeError("frameCounter는 0 이상 32비트 정수여야 합니다.");
  }
  const keyEntry = input.keyring.keysByEpoch[input.epoch];
  if (!keyEntry) {
    throw new Error(`멤버(${input.keyring.memberId})는 Epoch ${input.epoch} 키를 보유하지 않습니다.`);
  }

  const nonce = buildSframeNonce(keyEntry.baseNonce, input.frameCounter);
  const aadUtf8 = buildCanonicalSframeAad(
    keyEntry.roomId,
    input.epoch,
    keyEntry.keyId,
    input.keyring.memberId,
    input.frameCounter,
  );
  const cipherBuffer = await requireCrypto().subtle.encrypt(
    {
      name: "AES-GCM",
      iv: toArrayBuffer(nonce),
      additionalData: toArrayBuffer(encodeUtf8Bytes(aadUtf8)),
      tagLength: 128,
    },
    keyEntry.sframeKey,
    toArrayBuffer(input.plaintext),
  );

  return {
    roomId: keyEntry.roomId,
    epoch: input.epoch,
    keyId: keyEntry.keyId,
    senderMemberId: input.keyring.memberId,
    frameCounter: input.frameCounter,
    aadUtf8,
    ciphertextBase64: bytesToBase64(new Uint8Array(cipherBuffer)),
  };
}

export async function openSframeMediaPacket(input: {
  readonly keyring: MemberEpochKeyring;
  readonly packet: SframeSealedPacket;
  readonly forceAttemptWithEpoch?: number;
}): Promise<SframeOpenResult> {
  const { keyring, packet } = input;
  const lookupEpoch = input.forceAttemptWithEpoch ?? packet.epoch;
  const keyEntry = keyring.keysByEpoch[lookupEpoch];
  if (!keyEntry) {
    return {
      ok: false,
      plaintext: null,
      verifiedEpoch: null,
      reasonKo: `멤버(${keyring.memberId})에게 Epoch ${lookupEpoch} 복호화 키가 없습니다(권한 회수 또는 합류 이전 Epoch).`,
    };
  }

  const expectedAad = buildCanonicalSframeAad(
    packet.roomId,
    packet.epoch,
    packet.keyId,
    packet.senderMemberId,
    packet.frameCounter,
  );
  if (expectedAad !== packet.aadUtf8) {
    return {
      ok: false,
      plaintext: null,
      verifiedEpoch: null,
      reasonKo: "SFrame 헤더 AAD가 패킷 메타데이터와 일치하지 않습니다(헤더 변조 의심).",
    };
  }

  const cipherBytes = base64ToBytes(packet.ciphertextBase64);
  if (!cipherBytes || cipherBytes.byteLength < 16) {
    return { ok: false, plaintext: null, verifiedEpoch: null, reasonKo: "SFrame 암호문 형식이 손상되었습니다." };
  }

  const nonce = buildSframeNonce(keyEntry.baseNonce, packet.frameCounter);
  try {
    const plainBuffer = await requireCrypto().subtle.decrypt(
      {
        name: "AES-GCM",
        iv: toArrayBuffer(nonce),
        additionalData: toArrayBuffer(encodeUtf8Bytes(expectedAad)),
        tagLength: 128,
      },
      keyEntry.sframeKey,
      toArrayBuffer(cipherBytes),
    );
    return {
      ok: true,
      plaintext: new Uint8Array(plainBuffer),
      verifiedEpoch: keyEntry.epoch,
      reasonKo: null,
    };
  } catch {
    return {
      ok: false,
      plaintext: null,
      verifiedEpoch: null,
      reasonKo: "AES-GCM 인증 태그 검증 실패 — 키 불일치 또는 패킷 변조가 감지되었습니다.",
    };
  }
}
