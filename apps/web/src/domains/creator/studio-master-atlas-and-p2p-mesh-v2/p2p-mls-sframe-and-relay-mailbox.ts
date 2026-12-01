/**
 * ToonStudio P2P 엔진 v2 — RFC 9420 MLS 영감 그룹 Epoch 키 스케줄 & 멤버별 독립 키 상태 관리.
 * SFrame 패킷 코덱, 단기 HMAC-TURN, 순수 영지식 엣지 메일박스를 함께 공개한다.
 */

import {
  assertSafeIdentifier,
  bytesToHex,
  concatBytes,
  constantTimeEqualBytes,
  decodeUtf8Bytes,
  encodeLengthPrefixedFields,
  encodeUtf8Bytes,
  generateEcdsaSigningKeyPair,
  hkdfSha256,
  importAes256GcmKey,
  randomBytes,
  sha256,
} from "./p2p-crypto-primitives";
import {
  SFRAME_REPLAY_WINDOW_SIZE,
  deriveEpochMailboxKeyForRecipient,
  openSframeMediaPacket,
  sealSframeMediaPacket,
  type MlsEpochAuditEntry,
  type MlsMemberEpochKeyPackage,
  type MlsMemberLocalKeyState,
  type MlsMemberProfileInput,
  type MlsMemberRole,
  type MlsPublicGroupState,
  type MlsPublicMemberRecord,
  type SenderEpochKeyMaterial,
  type SframeOpenResult,
  type SframeReplayWindowState,
  type SframeSealedPacket,
} from "./p2p-sframe-packet-codec";
import {
  DEFAULT_ALLOWED_TURN_HOSTS,
  DEFAULT_MAX_FAILED_ACK_ATTEMPTS,
  DEFAULT_MAX_MAILBOX_AUDIT_ENTRIES,
  DEFAULT_MAX_MAILBOX_CIPHERTEXT_BYTES,
  DEFAULT_MAX_MAILBOX_PER_RECIPIENT,
  DEFAULT_MAX_MAILBOX_TOTAL_ENVELOPES,
  DEFAULT_TURN_FALLBACK_URLS,
  EncryptedEdgeMailboxRelay,
  MAX_TURN_CREDENTIAL_TTL_SECONDS,
  MIN_TURN_CREDENTIAL_TTL_SECONDS,
  MIN_TURN_SECRET_BYTES,
  createClientMailboxReceiverState,
  generateEphemeralTurnSharedSecret,
  generateMailboxSymmetricKeyBytes,
  issueShortLivedTurnCredentials,
  openClientDeltaEnvelopeAndSignAck,
  sealClientDeltaEnvelope,
  validateTurnTcp443FallbackUrls,
  verifyShortLivedTurnCredential,
  type ClientMailboxReceiverState,
  type EncryptedMailboxRelayOptions,
  type MailboxPurgeAuditEntry,
  type OpaqueEncryptedMailboxEnvelope,
  type ShortLivedTurnCredentialGrant,
  type TurnFallbackUrlValidation,
} from "./p2p-turn-and-encrypted-mailbox";

export {
  DEFAULT_ALLOWED_TURN_HOSTS,
  DEFAULT_MAX_FAILED_ACK_ATTEMPTS,
  DEFAULT_MAX_MAILBOX_AUDIT_ENTRIES,
  DEFAULT_MAX_MAILBOX_CIPHERTEXT_BYTES,
  DEFAULT_MAX_MAILBOX_PER_RECIPIENT,
  DEFAULT_MAX_MAILBOX_TOTAL_ENVELOPES,
  DEFAULT_TURN_FALLBACK_URLS,
  EncryptedEdgeMailboxRelay,
  MAX_TURN_CREDENTIAL_TTL_SECONDS,
  MIN_TURN_CREDENTIAL_TTL_SECONDS,
  MIN_TURN_SECRET_BYTES,
  SFRAME_REPLAY_WINDOW_SIZE,
  constantTimeEqualBytes,
  createClientMailboxReceiverState,
  decodeUtf8Bytes,
  deriveEpochMailboxKeyForRecipient,
  encodeUtf8Bytes,
  generateEphemeralTurnSharedSecret,
  generateMailboxSymmetricKeyBytes,
  issueShortLivedTurnCredentials,
  openClientDeltaEnvelopeAndSignAck,
  openSframeMediaPacket,
  sealClientDeltaEnvelope,
  sealSframeMediaPacket,
  validateTurnTcp443FallbackUrls,
  verifyShortLivedTurnCredential,
  type ClientMailboxReceiverState,
  type EncryptedMailboxRelayOptions,
  type MailboxPurgeAuditEntry,
  type MlsEpochAuditEntry,
  type MlsMemberEpochKeyPackage,
  type MlsMemberLocalKeyState,
  type MlsMemberProfileInput,
  type MlsMemberRole,
  type MlsPublicGroupState,
  type MlsPublicMemberRecord,
  type OpaqueEncryptedMailboxEnvelope,
  type SenderEpochKeyMaterial,
  type SframeOpenResult,
  type SframeReplayWindowState,
  type SframeSealedPacket,
  type ShortLivedTurnCredentialGrant,
  type TurnFallbackUrlValidation,
};

export const P2P_V2_PROTOCOL_NOTICE = Object.freeze({
  protocolScopeKo:
    "RFC 9420 MLS 및 SFrame의 Epoch 키 스케줄·송신자별 독립 Nonce·인증 암호화 모델을 Web Crypto로 구현한 ToonStudio 앱 계층 프로토콜입니다(외부 OpenMLS 바이너리 미사용).",
  natRealityKo:
    "실제 네트워크의 약 10~20%는 기업 방화벽·CGNAT으로 직접 WebRTC P2P가 차단되므로, 만료 600초 이하 단기 HMAC-TURN(TCP/443) 폴백과 암호화 임시 릴레이를 함께 운용합니다.",
  zeroPlaintextMailboxKo:
    "오프라인 핸드오프 릴레이는 불투명 AES-GCM-256 암호문과 단방향 ACK 해시만 취급하며(평문·키 0바이트), 수신 측 서명 ACK 검증 즉시 영구 파기됩니다.",
});

export interface MlsGroupCommitBundle {
  readonly publicGroup: MlsPublicGroupState;
  readonly memberStates: Map<string, MlsMemberLocalKeyState>;
  readonly memberKeyPackages: Map<string, MlsMemberEpochKeyPackage>;
  readonly coordinatorEpochSecret: Uint8Array;
}

async function computeMemberTreeRootHash(
  roomId: string,
  members: readonly MlsPublicMemberRecord[],
): Promise<Uint8Array> {
  const sorted = [...members].sort((a, b) => a.memberId.localeCompare(b.memberId));
  const fields: (string | number)[] = ["toonstudio-mls-tree-v2", roomId, sorted.length];
  for (const m of sorted) {
    fields.push(m.memberId, m.role, m.joinedAtEpoch, m.leafCommitmentHex);
  }
  return sha256(encodeLengthPrefixedFields(fields));
}

function zeroizeEpochMaterials(
  localState: MlsMemberLocalKeyState,
  minKeepEpoch: number,
): void {
  for (const [epoch, senderMap] of localState.senderKeysByEpoch.entries()) {
    if (epoch < minKeepEpoch) {
      for (const material of senderMap.values()) material.baseNonce.fill(0);
      senderMap.clear();
      localState.senderKeysByEpoch.delete(epoch);
      localState.outboundCounters.delete(epoch);
    }
  }
  for (const [epoch, rootSecret] of localState.mailboxRootByEpoch.entries()) {
    if (epoch < minKeepEpoch) {
      rootSecret.fill(0);
      localState.mailboxRootByEpoch.delete(epoch);
    }
  }
  for (const key of localState.replayWindows.keys()) {
    const sep = key.indexOf(":");
    const ep = Number(key.slice(0, sep));
    if (Number.isSafeInteger(ep) && ep < minKeepEpoch) {
      localState.replayWindows.delete(key);
    }
  }
}

export function zeroizeEvictedMemberLocalState(localState: MlsMemberLocalKeyState): void {
  localState.leafSecret.fill(0);
  zeroizeEpochMaterials(localState, Number.MAX_SAFE_INTEGER);
  localState.replayWindows.clear();
  localState.outboundCounters.clear();
  localState.currentEpoch = 0;
  localState.minAcceptedEpoch = Number.MAX_SAFE_INTEGER;
}

export function applyEpochKeyPackageToMember(
  localState: MlsMemberLocalKeyState,
  pkg: MlsMemberEpochKeyPackage,
): void {
  if (localState.memberId !== pkg.recipientMemberId || localState.roomId !== pkg.roomId) {
    throw new RangeError("Epoch 키 패키지의 대상 멤버 또는 룸 ID가 일치하지 않습니다.");
  }
  const clonedSenders = new Map<string, SenderEpochKeyMaterial>();
  for (const [senderId, mat] of pkg.senderKeysByMember.entries()) {
    clonedSenders.set(senderId, { ...mat, baseNonce: new Uint8Array(mat.baseNonce) });
  }
  localState.senderKeysByEpoch.set(pkg.epoch, clonedSenders);
  localState.mailboxRootByEpoch.set(pkg.epoch, new Uint8Array(pkg.epochMailboxRootSecret));
  localState.currentEpoch = pkg.epoch;
  if (pkg.minAcceptedEpoch > localState.minAcceptedEpoch) {
    localState.minAcceptedEpoch = pkg.minAcceptedEpoch;
  }
  zeroizeEpochMaterials(localState, localState.minAcceptedEpoch);
}

async function buildEpochPackages(input: {
  readonly roomId: string;
  readonly epoch: number;
  readonly minAcceptedEpoch: number;
  readonly prevEpochSecret: Uint8Array;
  readonly members: readonly MlsPublicMemberRecord[];
  readonly memberLeafSecrets: ReadonlyMap<string, Uint8Array>;
}): Promise<{
  readonly epochSecret: Uint8Array;
  readonly treeRootHashHex: string;
  readonly epochFingerprintHex: string;
  readonly memberKeyPackages: Map<string, MlsMemberEpochKeyPackage>;
}> {
  const treeRootHash = await computeMemberTreeRootHash(input.roomId, input.members);
  const commitEntropy = randomBytes(32);
  const sortedMembers = [...input.members].sort((a, b) => a.memberId.localeCompare(b.memberId));
  const leafInputs = sortedMembers.map(
    (m) => input.memberLeafSecrets.get(m.memberId) ?? randomBytes(32),
  );

  const epochSecret = await hkdfSha256(
    concatBytes([input.prevEpochSecret, commitEntropy, ...leafInputs]),
    treeRootHash,
    encodeLengthPrefixedFields(["toonstudio-mls-epoch-secret-v2", input.roomId, input.epoch]),
    32,
  );
  const epochMailboxRootSecret = await hkdfSha256(
    epochSecret,
    treeRootHash,
    encodeLengthPrefixedFields(["toonstudio-mls-mailbox-root-v2", input.roomId, input.epoch]),
    32,
  );
  const fpBytes = await sha256(
    encodeLengthPrefixedFields([
      "toonstudio-mls-fp-v2",
      input.roomId,
      input.epoch,
      epochSecret.subarray(0, 16),
      treeRootHash,
    ]),
  );
  const epochFingerprintHex = bytesToHex(fpBytes).slice(0, 24);
  const treeRootHashHex = bytesToHex(treeRootHash);

  const senderKeysByMember = new Map<string, SenderEpochKeyMaterial>();
  for (const sender of sortedMembers) {
    const rawSenderKey = await hkdfSha256(
      epochSecret,
      treeRootHash,
      encodeLengthPrefixedFields([
        "toonstudio-sframe-sender-key-v2",
        input.roomId,
        input.epoch,
        sender.memberId,
      ]),
      32,
    );
    const senderBaseNonce = await hkdfSha256(
      epochSecret,
      treeRootHash,
      encodeLengthPrefixedFields([
        "toonstudio-sframe-sender-nonce-v2",
        input.roomId,
        input.epoch,
        sender.memberId,
      ]),
      12,
    );
    const keyIdDigest = await sha256(
      encodeLengthPrefixedFields([
        "toonstudio-sframe-kid-v2",
        input.roomId,
        input.epoch,
        sender.memberId,
        epochFingerprintHex,
      ]),
    );
    const sframeKey = await importAes256GcmKey(rawSenderKey);
    rawSenderKey.fill(0);

    senderKeysByMember.set(sender.memberId, {
      roomId: input.roomId,
      epoch: input.epoch,
      senderMemberId: sender.memberId,
      keyId: `ep-${input.epoch}-${bytesToHex(keyIdDigest).slice(0, 10)}`,
      sframeKey,
      baseNonce: senderBaseNonce,
    });
  }

  const memberKeyPackages = new Map<string, MlsMemberEpochKeyPackage>();
  for (const recipient of sortedMembers) {
    const clonedSenderMap = new Map<string, SenderEpochKeyMaterial>();
    for (const [sid, mat] of senderKeysByMember.entries()) {
      clonedSenderMap.set(sid, { ...mat, baseNonce: new Uint8Array(mat.baseNonce) });
    }
    memberKeyPackages.set(recipient.memberId, {
      recipientMemberId: recipient.memberId,
      roomId: input.roomId,
      epoch: input.epoch,
      minAcceptedEpoch: input.minAcceptedEpoch,
      epochFingerprintHex,
      senderKeysByMember: clonedSenderMap,
      epochMailboxRootSecret: new Uint8Array(epochMailboxRootSecret),
    });
  }
  epochMailboxRootSecret.fill(0);
  for (const mat of senderKeysByMember.values()) mat.baseNonce.fill(0);

  return { epochSecret, treeRootHashHex, epochFingerprintHex, memberKeyPackages };
}

export async function createMlsSframeGroupSession(input: {
  readonly roomId: string;
  readonly initialMembers: readonly MlsMemberProfileInput[];
}): Promise<MlsGroupCommitBundle> {
  const roomId = assertSafeIdentifier(input.roomId, "roomId");
  if (input.initialMembers.length === 0) {
    throw new RangeError("최소 1명 이상의 초기 멤버가 필요합니다.");
  }

  const seen = new Set<string>();
  const publicMembers: MlsPublicMemberRecord[] = [];
  const memberStates = new Map<string, MlsMemberLocalKeyState>();
  const leafSecretsForInit = new Map<string, Uint8Array>();

  for (const profile of input.initialMembers) {
    const memberId = assertSafeIdentifier(profile.memberId, "memberId");
    if (seen.has(memberId)) throw new RangeError(`중복된 memberId입니다: ${memberId}`);
    seen.add(memberId);

    const leafSecret = randomBytes(32);
    const keyPair = await generateEcdsaSigningKeyPair();
    const commitment = bytesToHex(
      await sha256(encodeLengthPrefixedFields(["leaf-commit-v2", roomId, memberId, leafSecret])),
    );

    leafSecretsForInit.set(memberId, leafSecret);
    publicMembers.push({
      memberId,
      displayNameKo: profile.displayNameKo.trim() || memberId,
      role: profile.role,
      joinedAtEpoch: 1,
      leafCommitmentHex: commitment,
      verifyKey: keyPair.publicKey,
    });
    memberStates.set(memberId, {
      memberId,
      roomId,
      leafSecret,
      senderSignKey: keyPair.privateKey,
      senderVerifyKey: keyPair.publicKey,
      currentEpoch: 1,
      minAcceptedEpoch: 1,
      senderKeysByEpoch: new Map(),
      mailboxRootByEpoch: new Map(),
      outboundCounters: new Map(),
      replayWindows: new Map(),
    });
  }

  const derived = await buildEpochPackages({
    roomId,
    epoch: 1,
    minAcceptedEpoch: 1,
    prevEpochSecret: randomBytes(32),
    members: publicMembers,
    memberLeafSecrets: leafSecretsForInit,
  });

  for (const [memberId, pkg] of derived.memberKeyPackages.entries()) {
    const localState = memberStates.get(memberId);
    if (localState) applyEpochKeyPackageToMember(localState, pkg);
  }

  return {
    publicGroup: {
      roomId,
      epoch: 1,
      minAcceptedEpoch: 1,
      treeRootHashHex: derived.treeRootHashHex,
      epochFingerprintHex: derived.epochFingerprintHex,
      members: publicMembers,
      revokedMemberIds: [],
      auditLog: [
        {
          epoch: 1,
          minAcceptedEpoch: 1,
          event: "group-init",
          subjectMemberId: publicMembers[0]?.memberId ?? "owner",
          activeMemberCount: publicMembers.length,
          treeRootHashHex: derived.treeRootHashHex,
          epochFingerprintHex: derived.epochFingerprintHex,
        },
      ],
    },
    memberStates,
    memberKeyPackages: derived.memberKeyPackages,
    coordinatorEpochSecret: derived.epochSecret,
  };
}

export async function addMemberAndAdvanceEpoch(
  bundle: MlsGroupCommitBundle,
  newMember: MlsMemberProfileInput,
): Promise<MlsGroupCommitBundle> {
  const memberId = assertSafeIdentifier(newMember.memberId, "memberId");
  if (bundle.publicGroup.members.some((m) => m.memberId === memberId)) {
    throw new RangeError(`이미 그룹에 존재하는 멤버입니다: ${memberId}`);
  }

  const nextEpoch = bundle.publicGroup.epoch + 1;
  const leafSecret = randomBytes(32);
  const keyPair = await generateEcdsaSigningKeyPair();
  const commitment = bytesToHex(
    await sha256(
      encodeLengthPrefixedFields(["leaf-commit-v2", bundle.publicGroup.roomId, memberId, leafSecret]),
    ),
  );

  const nextPublicMembers: readonly MlsPublicMemberRecord[] = [
    ...bundle.publicGroup.members,
    {
      memberId,
      displayNameKo: newMember.displayNameKo.trim() || memberId,
      role: newMember.role,
      joinedAtEpoch: nextEpoch,
      leafCommitmentHex: commitment,
      verifyKey: keyPair.publicKey,
    },
  ];

  const nextMemberStates = new Map<string, MlsMemberLocalKeyState>(bundle.memberStates);
  nextMemberStates.set(memberId, {
    memberId,
    roomId: bundle.publicGroup.roomId,
    leafSecret,
    senderSignKey: keyPair.privateKey,
    senderVerifyKey: keyPair.publicKey,
    currentEpoch: nextEpoch,
    minAcceptedEpoch: bundle.publicGroup.minAcceptedEpoch,
    senderKeysByEpoch: new Map(),
    mailboxRootByEpoch: new Map(),
    outboundCounters: new Map(),
    replayWindows: new Map(),
  });

  const leafSecretMap = new Map<string, Uint8Array>();
  for (const [id, st] of nextMemberStates.entries()) leafSecretMap.set(id, st.leafSecret);

  const derived = await buildEpochPackages({
    roomId: bundle.publicGroup.roomId,
    epoch: nextEpoch,
    minAcceptedEpoch: bundle.publicGroup.minAcceptedEpoch,
    prevEpochSecret: bundle.coordinatorEpochSecret,
    members: nextPublicMembers,
    memberLeafSecrets: leafSecretMap,
  });

  for (const [id, pkg] of derived.memberKeyPackages.entries()) {
    const localState = nextMemberStates.get(id);
    if (localState) applyEpochKeyPackageToMember(localState, pkg);
  }

  return {
    publicGroup: {
      ...bundle.publicGroup,
      epoch: nextEpoch,
      treeRootHashHex: derived.treeRootHashHex,
      epochFingerprintHex: derived.epochFingerprintHex,
      members: nextPublicMembers,
      revokedMemberIds: bundle.publicGroup.revokedMemberIds.filter((id) => id !== memberId),
      auditLog: [
        ...bundle.publicGroup.auditLog,
        {
          epoch: nextEpoch,
          minAcceptedEpoch: bundle.publicGroup.minAcceptedEpoch,
          event: "member-added",
          subjectMemberId: memberId,
          activeMemberCount: nextPublicMembers.length,
          treeRootHashHex: derived.treeRootHashHex,
          epochFingerprintHex: derived.epochFingerprintHex,
        },
      ],
    },
    memberStates: nextMemberStates,
    memberKeyPackages: derived.memberKeyPackages,
    coordinatorEpochSecret: derived.epochSecret,
  };
}

export async function removeMemberAndAdvanceEpoch(
  bundle: MlsGroupCommitBundle,
  targetMemberId: string,
): Promise<MlsGroupCommitBundle> {
  const normalizedId = assertSafeIdentifier(targetMemberId, "targetMemberId");
  if (!bundle.publicGroup.members.some((m) => m.memberId === normalizedId)) {
    throw new RangeError(`제거 대상 멤버를 찾을 수 없습니다: ${targetMemberId}`);
  }
  if (bundle.publicGroup.members.length <= 1) {
    throw new RangeError("그룹의 마지막 남은 멤버는 제거할 수 없습니다.");
  }

  const nextEpoch = bundle.publicGroup.epoch + 1;
  const nextMinAcceptedEpoch = nextEpoch;
  const nextMemberStates = new Map<string, MlsMemberLocalKeyState>(bundle.memberStates);

  const evictedState = nextMemberStates.get(normalizedId);
  if (evictedState) {
    zeroizeEvictedMemberLocalState(evictedState);
    nextMemberStates.delete(normalizedId);
  }
  bundle.coordinatorEpochSecret.fill(0);

  const rotatedPublicMembers: MlsPublicMemberRecord[] = [];
  const leafSecretMap = new Map<string, Uint8Array>();
  for (const member of bundle.publicGroup.members) {
    if (member.memberId === normalizedId) continue;
    const localState = nextMemberStates.get(member.memberId);
    if (!localState) continue;
    localState.leafSecret.fill(0);
    const freshLeaf = randomBytes(32);
    localState.leafSecret = freshLeaf;
    leafSecretMap.set(member.memberId, freshLeaf);
    const commitment = bytesToHex(
      await sha256(
        encodeLengthPrefixedFields([
          "leaf-commit-v2",
          bundle.publicGroup.roomId,
          member.memberId,
          freshLeaf,
        ]),
      ),
    );
    rotatedPublicMembers.push({ ...member, leafCommitmentHex: commitment });
  }

  const derived = await buildEpochPackages({
    roomId: bundle.publicGroup.roomId,
    epoch: nextEpoch,
    minAcceptedEpoch: nextMinAcceptedEpoch,
    prevEpochSecret: randomBytes(32),
    members: rotatedPublicMembers,
    memberLeafSecrets: leafSecretMap,
  });

  for (const [id, pkg] of derived.memberKeyPackages.entries()) {
    const localState = nextMemberStates.get(id);
    if (localState) applyEpochKeyPackageToMember(localState, pkg);
  }

  return {
    publicGroup: {
      ...bundle.publicGroup,
      epoch: nextEpoch,
      minAcceptedEpoch: nextMinAcceptedEpoch,
      treeRootHashHex: derived.treeRootHashHex,
      epochFingerprintHex: derived.epochFingerprintHex,
      members: rotatedPublicMembers,
      revokedMemberIds: [...new Set([...bundle.publicGroup.revokedMemberIds, normalizedId])],
      auditLog: [
        ...bundle.publicGroup.auditLog,
        {
          epoch: nextEpoch,
          minAcceptedEpoch: nextMinAcceptedEpoch,
          event: "member-removed-rekey",
          subjectMemberId: normalizedId,
          activeMemberCount: rotatedPublicMembers.length,
          treeRootHashHex: derived.treeRootHashHex,
          epochFingerprintHex: derived.epochFingerprintHex,
        },
      ],
    },
    memberStates: nextMemberStates,
    memberKeyPackages: derived.memberKeyPackages,
    coordinatorEpochSecret: derived.epochSecret,
  };
}
