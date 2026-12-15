/**
 * ToonStudio P2P 엔진 v2 — SFrame 패킷 봉인/검증(송신자별 독립 Nonce · ECDSA 서명 · 리플레이 윈도) 및
 * MLS Epoch 기반 메일박스 대칭키 파생 코덱.
 */

import {
  assertPositiveSafeInteger,
  assertSafeIdentifier,
  base64ToBytes,
  bytesToBase64,
  concatBytes,
  encodeLengthPrefixedFields,
  hkdfSha256,
  requireCrypto,
  signEcdsaP256,
  toArrayBuffer,
  verifyEcdsaP256,
} from "./p2p-crypto-primitives";

export const SFRAME_REPLAY_WINDOW_SIZE = 1024;
const MAX_SFRAME_FRAME_COUNTER = 0xffff_fffe;

export type MlsMemberRole = "owner" | "assistant" | "freelancer" | "reviewer";

export interface MlsMemberProfileInput {
  readonly memberId: string;
  readonly displayNameKo: string;
  readonly role: MlsMemberRole;
}

export interface MlsPublicMemberRecord extends MlsMemberProfileInput {
  readonly joinedAtEpoch: number;
  readonly leafCommitmentHex: string;
  readonly verifyKey: CryptoKey;
}

export interface MlsEpochAuditEntry {
  readonly epoch: number;
  readonly minAcceptedEpoch: number;
  readonly event: "group-init" | "member-added" | "member-removed-rekey";
  readonly subjectMemberId: string;
  readonly activeMemberCount: number;
  readonly treeRootHashHex: string;
  readonly epochFingerprintHex: string;
}

export interface MlsPublicGroupState {
  readonly roomId: string;
  readonly epoch: number;
  readonly minAcceptedEpoch: number;
  readonly treeRootHashHex: string;
  readonly epochFingerprintHex: string;
  readonly members: readonly MlsPublicMemberRecord[];
  readonly revokedMemberIds: readonly string[];
  readonly auditLog: readonly MlsEpochAuditEntry[];
}

export interface SenderEpochKeyMaterial {
  readonly roomId: string;
  readonly epoch: number;
  readonly senderMemberId: string;
  readonly keyId: string;
  readonly sframeKey: CryptoKey;
  readonly baseNonce: Uint8Array;
}

export interface MlsMemberEpochKeyPackage {
  readonly recipientMemberId: string;
  readonly roomId: string;
  readonly epoch: number;
  readonly minAcceptedEpoch: number;
  readonly epochFingerprintHex: string;
  readonly senderKeysByMember: ReadonlyMap<string, SenderEpochKeyMaterial>;
  readonly epochMailboxRootSecret: Uint8Array;
}

export interface SframeReplayWindowState {
  highestCounter: number;
  readonly seenCounters: Set<number>;
}

export interface MlsMemberLocalKeyState {
  readonly memberId: string;
  readonly roomId: string;
  leafSecret: Uint8Array;
  readonly senderSignKey: CryptoKey;
  readonly senderVerifyKey: CryptoKey;
  currentEpoch: number;
  minAcceptedEpoch: number;
  readonly senderKeysByEpoch: Map<number, Map<string, SenderEpochKeyMaterial>>;
  readonly mailboxRootByEpoch: Map<number, Uint8Array>;
  readonly outboundCounters: Map<number, number>;
  readonly replayWindows: Map<string, SframeReplayWindowState>;
}

export interface SframeSealedPacket {
  readonly roomId: string;
  readonly epoch: number;
  readonly keyId: string;
  readonly senderMemberId: string;
  readonly frameCounter: number;
  readonly ciphertextBase64: string;
  readonly senderSignatureBase64: string;
}

export interface SframeOpenResult {
  readonly ok: boolean;
  readonly plaintext: Uint8Array | null;
  readonly verifiedEpoch: number | null;
  readonly verifiedSenderId: string | null;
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

function buildSframeAadBytes(
  roomId: string,
  epoch: number,
  keyId: string,
  senderMemberId: string,
  frameCounter: number,
): Uint8Array {
  return encodeLengthPrefixedFields([
    "toonstudio-sframe-aad-v2",
    roomId,
    epoch,
    keyId,
    senderMemberId,
    frameCounter,
  ]);
}

/**
 * P2-23: 현재 활성 Epoch의 MLS 비밀에서 수신자별 메일박스 대칭키(32바이트)를 HKDF 파생한다.
 */
export async function deriveEpochMailboxKeyForRecipient(input: {
  readonly localState: MlsMemberLocalKeyState;
  readonly epoch: number;
  readonly recipientId: string;
}): Promise<Uint8Array> {
  const epoch = assertPositiveSafeInteger(input.epoch, "epoch");
  const recipientId = assertSafeIdentifier(input.recipientId, "recipientId");
  if (epoch < input.localState.minAcceptedEpoch) {
    throw new Error(`Epoch ${epoch}는 폐기되어 메일박스 키를 파생할 수 없습니다.`);
  }
  const epochMailboxRoot = input.localState.mailboxRootByEpoch.get(epoch);
  if (!epochMailboxRoot) {
    throw new Error(`멤버(${input.localState.memberId})에게 Epoch ${epoch} 메일박스 루트 비밀이 없습니다.`);
  }
  return hkdfSha256(
    epochMailboxRoot,
    encodeLengthPrefixedFields(["toonstudio-mailbox-salt-v2", input.localState.roomId, epoch]),
    encodeLengthPrefixedFields([
      "toonstudio-mailbox-recipient-key-v2",
      input.localState.roomId,
      epoch,
      recipientId,
    ]),
    32,
  );
}

/**
 * 현재 활성 Epoch의 송신자 전용 키·솔트와 내부 단조 카운터로 SFrame 패킷을 봉인·서명한다.
 */
export async function sealSframeMediaPacket(input: {
  readonly publicGroup: MlsPublicGroupState;
  readonly localState: MlsMemberLocalKeyState;
  readonly plaintext: Uint8Array;
}): Promise<SframeSealedPacket> {
  const { publicGroup, localState } = input;
  if (localState.roomId !== publicGroup.roomId) {
    throw new Error("멤버 로컬 상태와 공개 그룹의 roomId가 일치하지 않습니다.");
  }
  const activeEpoch = assertPositiveSafeInteger(publicGroup.epoch, "epoch");
  if (localState.currentEpoch !== activeEpoch || activeEpoch < publicGroup.minAcceptedEpoch) {
    throw new Error(
      `현재 활성 Epoch(${activeEpoch})에서만 봉인할 수 있습니다(로컬 Epoch=${localState.currentEpoch}).`,
    );
  }
  if (!publicGroup.members.some((m) => m.memberId === localState.memberId)) {
    throw new Error(`멤버(${localState.memberId})는 현재 활성 그룹 멤버가 아닙니다.`);
  }

  const senderMaterial = localState.senderKeysByEpoch.get(activeEpoch)?.get(localState.memberId);
  if (!senderMaterial) {
    throw new Error(`멤버(${localState.memberId})의 Epoch ${activeEpoch} 송신 키를 찾을 수 없습니다.`);
  }

  const nextCounter = localState.outboundCounters.get(activeEpoch) ?? 0;
  if (!Number.isSafeInteger(nextCounter) || nextCounter < 0 || nextCounter > MAX_SFRAME_FRAME_COUNTER) {
    throw new RangeError("SFrame 단조 frameCounter 상한에 도달했습니다. Epoch 키 회전이 필요합니다.");
  }
  localState.outboundCounters.set(activeEpoch, nextCounter + 1);

  const nonce = buildSframeNonce(senderMaterial.baseNonce, nextCounter);
  const aadBytes = buildSframeAadBytes(
    publicGroup.roomId,
    activeEpoch,
    senderMaterial.keyId,
    localState.memberId,
    nextCounter,
  );
  const cipherBuffer = await requireCrypto().subtle.encrypt(
    {
      name: "AES-GCM",
      iv: toArrayBuffer(nonce),
      additionalData: toArrayBuffer(aadBytes),
      tagLength: 128,
    },
    senderMaterial.sframeKey,
    toArrayBuffer(input.plaintext),
  );
  const cipherBytes = new Uint8Array(cipherBuffer);
  const senderSig = await signEcdsaP256(
    localState.senderSignKey,
    concatBytes([aadBytes, cipherBytes]),
  );

  return {
    roomId: publicGroup.roomId,
    epoch: activeEpoch,
    keyId: senderMaterial.keyId,
    senderMemberId: localState.memberId,
    frameCounter: nextCounter,
    ciphertextBase64: bytesToBase64(cipherBytes),
    senderSignatureBase64: bytesToBase64(senderSig),
  };
}

/**
 * SFrame 패킷의 Epoch 하한 · 활성 송신자 · keyId · ECDSA 송신자 서명 · AES-GCM · 슬라이딩 리플레이 윈도를 검증한다.
 */
export async function openSframeMediaPacket(input: {
  readonly publicGroup: MlsPublicGroupState;
  readonly localState: MlsMemberLocalKeyState;
  readonly packet: SframeSealedPacket;
}): Promise<SframeOpenResult> {
  const { publicGroup, localState, packet } = input;
  if (packet.roomId !== publicGroup.roomId || localState.roomId !== publicGroup.roomId) {
    return { ok: false, plaintext: null, verifiedEpoch: null, verifiedSenderId: null, reasonKo: "패킷 roomId가 현재 룸과 일치하지 않습니다." };
  }
  if (!Number.isSafeInteger(packet.epoch) || packet.epoch < 1) {
    return { ok: false, plaintext: null, verifiedEpoch: null, verifiedSenderId: null, reasonKo: "유효하지 않은 패킷 Epoch 값입니다." };
  }
  if (!Number.isSafeInteger(packet.frameCounter) || packet.frameCounter < 0 || packet.frameCounter > MAX_SFRAME_FRAME_COUNTER) {
    return { ok: false, plaintext: null, verifiedEpoch: null, verifiedSenderId: null, reasonKo: "유효하지 않은 SFrame frameCounter 값입니다." };
  }
  if (packet.epoch < publicGroup.minAcceptedEpoch || packet.epoch < localState.minAcceptedEpoch) {
    return {
      ok: false,
      plaintext: null,
      verifiedEpoch: null,
      verifiedSenderId: null,
      reasonKo: `폐기된 구 Epoch(${packet.epoch}) 패킷입니다(최소 허용 Epoch=${Math.max(publicGroup.minAcceptedEpoch, localState.minAcceptedEpoch)}).`,
    };
  }

  const senderRecord = publicGroup.members.find((m) => m.memberId === packet.senderMemberId);
  if (!senderRecord) {
    return {
      ok: false,
      plaintext: null,
      verifiedEpoch: null,
      verifiedSenderId: null,
      reasonKo: `송신자(${packet.senderMemberId})는 현재 활성 멤버가 아닙니다(권한 회수 또는 미등록).`,
    };
  }

  const senderMaterial = localState.senderKeysByEpoch.get(packet.epoch)?.get(packet.senderMemberId);
  if (!senderMaterial) {
    return {
      ok: false,
      plaintext: null,
      verifiedEpoch: null,
      verifiedSenderId: null,
      reasonKo: `수신자(${localState.memberId})에게 Epoch ${packet.epoch} 복호화 키가 없습니다.`,
    };
  }
  if (packet.keyId !== senderMaterial.keyId) {
    return { ok: false, plaintext: null, verifiedEpoch: null, verifiedSenderId: null, reasonKo: "패킷 keyId가 송신자 Epoch 키와 일치하지 않습니다." };
  }

  const windowKey = `${packet.epoch}:${packet.senderMemberId}`;
  const existingWindow = localState.replayWindows.get(windowKey);
  if (
    existingWindow &&
    (existingWindow.seenCounters.has(packet.frameCounter) ||
      packet.frameCounter + SFRAME_REPLAY_WINDOW_SIZE <= existingWindow.highestCounter)
  ) {
    return {
      ok: false,
      plaintext: null,
      verifiedEpoch: null,
      verifiedSenderId: null,
      reasonKo: "중복 또는 리플레이 윈도 밖 frameCounter가 감지되어 거부되었습니다.",
    };
  }

  const cipherBytes = base64ToBytes(packet.ciphertextBase64);
  const sigBytes = base64ToBytes(packet.senderSignatureBase64);
  if (!cipherBytes || cipherBytes.byteLength < 16 || !sigBytes) {
    return { ok: false, plaintext: null, verifiedEpoch: null, verifiedSenderId: null, reasonKo: "SFrame 암호문 또는 서명 인코딩이 손상되었습니다." };
  }

  const aadBytes = buildSframeAadBytes(
    packet.roomId,
    packet.epoch,
    packet.keyId,
    packet.senderMemberId,
    packet.frameCounter,
  );
  const sigValid = await verifyEcdsaP256(
    senderRecord.verifyKey,
    sigBytes,
    concatBytes([aadBytes, cipherBytes]),
  );
  if (!sigValid) {
    return {
      ok: false,
      plaintext: null,
      verifiedEpoch: null,
      verifiedSenderId: null,
      reasonKo: "ECDSA 송신자 서명 검증 실패 — 송신자 사칭 또는 패킷 변조가 감지되었습니다.",
    };
  }

  const nonce = buildSframeNonce(senderMaterial.baseNonce, packet.frameCounter);
  try {
    const plainBuffer = await requireCrypto().subtle.decrypt(
      {
        name: "AES-GCM",
        iv: toArrayBuffer(nonce),
        additionalData: toArrayBuffer(aadBytes),
        tagLength: 128,
      },
      senderMaterial.sframeKey,
      toArrayBuffer(cipherBytes),
    );

    const win = existingWindow ?? { highestCounter: -1, seenCounters: new Set<number>() };
    win.seenCounters.add(packet.frameCounter);
    if (packet.frameCounter > win.highestCounter) {
      win.highestCounter = packet.frameCounter;
      const minKeep = win.highestCounter - SFRAME_REPLAY_WINDOW_SIZE;
      for (const oldCounter of win.seenCounters) {
        if (oldCounter <= minKeep) win.seenCounters.delete(oldCounter);
      }
    }
    localState.replayWindows.set(windowKey, win);

    return {
      ok: true,
      plaintext: new Uint8Array(plainBuffer),
      verifiedEpoch: packet.epoch,
      verifiedSenderId: packet.senderMemberId,
      reasonKo: null,
    };
  } catch {
    return {
      ok: false,
      plaintext: null,
      verifiedEpoch: null,
      verifiedSenderId: null,
      reasonKo: "AES-GCM 인증 태그 검증 실패 — 키 불일치 또는 패킷 변조가 감지되었습니다.",
    };
  }
}
