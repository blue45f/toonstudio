// @vitest-environment jsdom
/// <reference types="node" />

import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import {
  ANCHORED_CORE_TOOL_SLOTS,
  EncryptedEdgeMailboxRelay,
  Level1StarterCutEngine,
  StudioMasterAtlasAndP2pV2Panel,
  assertAnchoredToolSlotsInvariant,
  createClientMailboxReceiverState,
  createMlsSframeGroupSession,
  createSkillTreeLedger,
  decodeUtf8Bytes,
  deriveEpochMailboxKeyForRecipient,
  encodeSwarmAssetWithMerkleRs,
  encodeUtf8Bytes,
  generateEphemeralTurnSharedSecret,
  generateMailboxSymmetricKeyBytes,
  issueShortLivedTurnCredentials,
  matchesMixedKoreanQuery,
  openClientDeltaEnvelopeAndSignAck,
  openSframeMediaPacket,
  reconstructSwarmAssetFromShards,
  removeMemberAndAdvanceEpoch,
  resolveAnchoredWorkspaceSnapshot,
  sealClientDeltaEnvelope,
  sealSframeMediaPacket,
  searchMasterAtlas,
  summarizeSkillTreeLedger,
  tryUpdateMicroChallengeStatus,
  validateSkillTreeDag,
  validateTurnTcp443FallbackUrls,
  verifyShardMerkleProof,
  verifyShortLivedTurnCredential,
  type MicroChallengeNode,
  type StarterCameraAngleId,
} from "./index";

afterEach(() => {
  cleanup();
});

describe("Fable 5.2 하드닝 회귀 — P0-1 · P1-2 · P1-9 · P2-23 (MLS/SFrame 암호 격리)", () => {
  it("P0-1: 송신자별 독립 Nonce/키 파생 · 내부 단조 frameCounter · 송신자 사칭 차단 · 리플레이 차단을 보장한다", async () => {
    const bundle = await createMlsSframeGroupSession({
      roomId: "room-p0-audit",
      initialMembers: [
        { memberId: "owner", displayNameKo: "작가", role: "owner" },
        { memberId: "assist", displayNameKo: "어시스턴트", role: "assistant" },
      ],
    });

    const ownerState = bundle.memberStates.get("owner")!;
    const assistState = bundle.memberStates.get("assist")!;
    const samePlaintext = encodeUtf8Bytes("동일 프레임 평문 테스트");

    // 두 멤버가 동일 평문으로 첫 패킷을 보내도 frameCounter=0 이지만 송신자별 독립 (key, baseNonce)로 암호문이 달라진다
    const ownerPkt0 = await sealSframeMediaPacket({
      publicGroup: bundle.publicGroup,
      localState: ownerState,
      plaintext: samePlaintext,
    });
    const assistPkt0 = await sealSframeMediaPacket({
      publicGroup: bundle.publicGroup,
      localState: assistState,
      plaintext: samePlaintext,
    });
    const ownerPkt1 = await sealSframeMediaPacket({
      publicGroup: bundle.publicGroup,
      localState: ownerState,
      plaintext: samePlaintext,
    });

    expect(ownerPkt0.frameCounter).toBe(0);
    expect(assistPkt0.frameCounter).toBe(0);
    expect(ownerPkt1.frameCounter).toBe(1);
    expect(ownerPkt0.keyId).not.toBe(assistPkt0.keyId);
    expect(ownerPkt0.ciphertextBase64).not.toBe(assistPkt0.ciphertextBase64);
    expect(ownerPkt0.ciphertextBase64).not.toBe(ownerPkt1.ciphertextBase64);

    // 정상 복호화 성공 + 동일 패킷 재전송(리플레이) 즉시 거부
    const firstOpen = await openSframeMediaPacket({
      publicGroup: bundle.publicGroup,
      localState: assistState,
      packet: ownerPkt0,
    });
    expect(firstOpen.ok).toBe(true);

    const replayOpen = await openSframeMediaPacket({
      publicGroup: bundle.publicGroup,
      localState: assistState,
      packet: ownerPkt0,
    });
    expect(replayOpen.ok).toBe(false);
    expect(replayOpen.reasonKo).toMatch(/리플레이|중복/u);

    // 송신자 사칭 시도: assist가 보낸 패킷의 senderMemberId만 owner로 바꿔치기하면 ECDSA/AAD 검증으로 차단
    const spoofedPacket = { ...assistPkt0, senderMemberId: "owner" };
    const spoofOpen = await openSframeMediaPacket({
      publicGroup: bundle.publicGroup,
      localState: ownerState,
      packet: spoofedPacket,
    });
    expect(spoofOpen.ok).toBe(false);
  });

  it("P1-2 · P1-9 · P2-23: 외주 추방 시 구 Epoch 주입·과거 봉인·타 멤버 비밀 격리·메일박스 키 회수를 증명한다", async () => {
    const ep1 = await createMlsSframeGroupSession({
      roomId: "room-offboard-audit",
      initialMembers: [
        { memberId: "owner", displayNameKo: "작가", role: "owner" },
        { memberId: "assist", displayNameKo: "어시스턴트", role: "assistant" },
        { memberId: "freelancer", displayNameKo: "외주", role: "freelancer" },
      ],
    });

    // P1-9: 공개 그룹 상태에는 리프 비밀 0바이트, 각 멤버는 자기 리프 비밀만 독립 보유
    const ownerLeafHex = Array.from(ep1.memberStates.get("owner")!.leafSecret, (b) =>
      b.toString(16).padStart(2, "0"),
    ).join("");
    const freelancerLeafHex = Array.from(ep1.memberStates.get("freelancer")!.leafSecret, (b) =>
      b.toString(16).padStart(2, "0"),
    ).join("");
    expect(ownerLeafHex).not.toBe(freelancerLeafHex);
    expect(JSON.stringify(ep1.publicGroup)).not.toContain(ownerLeafHex);
    expect(JSON.stringify(ep1.publicGroup)).not.toContain(freelancerLeafHex);

    // 추방 직전 외주가 봉인해 둔 Epoch 1 패킷 + Epoch 1 메일박스 키 확보
    const freelancerOldState = ep1.memberStates.get("freelancer")!;
    const preEvictPacket = await sealSframeMediaPacket({
      publicGroup: ep1.publicGroup,
      localState: freelancerOldState,
      plaintext: encodeUtf8Bytes("추방 전 Epoch 1 패킷"),
    });
    const oldEpoch1MailboxKey = await deriveEpochMailboxKeyForRecipient({
      localState: freelancerOldState,
      epoch: 1,
      recipientId: "assist",
    });

    // 외주 추방 -> Epoch 2, minAcceptedEpoch = 2
    const ep2 = await removeMemberAndAdvanceEpoch(ep1, "freelancer");
    expect(ep2.publicGroup.epoch).toBe(2);
    expect(ep2.publicGroup.minAcceptedEpoch).toBe(2);
    expect(ep2.memberStates.has("freelancer")).toBe(false);
    // 추방된 외주의 리프 비밀이 fill(0)으로 영구 폐기되었는지 확인
    expect(freelancerOldState.leafSecret.every((b) => b === 0)).toBe(true);
    // 잔류 멤버의 구 Epoch 1 키도 즉시 폐기됨
    expect(ep2.memberStates.get("assist")!.senderKeysByEpoch.has(1)).toBe(false);

    // P1-2: 추방된 외주가 구 Epoch 1 패킷을 잔류 멤버에게 주입 시도 -> minAcceptedEpoch & 활성 멤버 검증 차단
    const injectOld = await openSframeMediaPacket({
      publicGroup: ep2.publicGroup,
      localState: ep2.memberStates.get("assist")!,
      packet: preEvictPacket,
    });
    expect(injectOld.ok).toBe(false);

    // P1-2: 구 Epoch 상태(currentEpoch=0)로 봉인 시도 -> 즉시 에러
    await expect(
      sealSframeMediaPacket({
        publicGroup: ep2.publicGroup,
        localState: freelancerOldState,
        plaintext: encodeUtf8Bytes("추방 후 불법 봉인"),
      }),
    ).rejects.toThrow();

    // P2-23: Epoch 2 MLS 파생 메일박스 키로 봉인한 봉투는 추방된 외주의 Epoch 1 키로 복호화 불가
    const ep2MailboxKeyOwner = await deriveEpochMailboxKeyForRecipient({
      localState: ep2.memberStates.get("owner")!,
      epoch: 2,
      recipientId: "assist",
    });
    const ep2MailboxKeyAssist = await deriveEpochMailboxKeyForRecipient({
      localState: ep2.memberStates.get("assist")!,
      epoch: 2,
      recipientId: "assist",
    });
    const sealedMbx = await sealClientDeltaEnvelope({
      roomId: "room-offboard-audit",
      senderId: "owner",
      recipientId: "assist",
      epoch: 2,
      senderSeq: 0,
      plaintextDelta: encodeUtf8Bytes("Epoch 2 기밀 델타"),
      sharedKeyBytes: ep2MailboxKeyOwner,
      nowMs: 1_800_000_000_000,
    });
    const revokedMbxOpen = await openClientDeltaEnvelopeAndSignAck({
      envelope: sealedMbx,
      expectedRecipientId: "assist",
      minAcceptedEpoch: 2,
      sharedKeyBytes: oldEpoch1MailboxKey,
      nowMs: 1_800_000_001_000,
    });
    expect(revokedMbxOpen.ok).toBe(false);

    const activeMbxOpen = await openClientDeltaEnvelopeAndSignAck({
      envelope: sealedMbx,
      expectedRecipientId: "assist",
      minAcceptedEpoch: 2,
      sharedKeyBytes: ep2MailboxKeyAssist,
      nowMs: 1_800_000_001_000,
    });
    expect(activeMbxOpen.ok).toBe(true);
    expect(decodeUtf8Bytes(activeMbxOpen.plaintextDelta!)).toBe("Epoch 2 기밀 델타");
  });
});

describe("Fable 5.2 하드닝 회귀 — P1-3 · P1-4 · P1-5 · P1-8 (메일박스 & TURN)", () => {
  it("P1-3·P1-4·P1-5: 메타데이터 길이접두 AAD 검증 · 리플레이 차단 · 만료 스윕 · 유계 큐 · 속도제한 · 동시잠금", async () => {
    const relay = new EncryptedEdgeMailboxRelay({
      maxTotalEnvelopes: 2,
      maxEnvelopesPerRecipient: 2,
      maxAuditEntries: 8,
      maxFailedAckAttempts: 2,
    });
    const key = generateMailboxSymmetricKeyBytes();
    const receiverState = createClientMailboxReceiverState();
    const t0 = 1_800_000_000_000;

    const env1 = await sealClientDeltaEnvelope({
      roomId: "room-mbx",
      senderId: "sender-a",
      recipientId: "recv-b",
      epoch: 1,
      senderSeq: 0,
      plaintextDelta: encodeUtf8Bytes("델타-1"),
      sharedKeyBytes: key,
      ttlSeconds: 60,
      nowMs: t0,
    });
    expect(relay.putSealedEnvelope(env1, t0).accepted).toBe(true);

    // P1-4: 메타데이터(expiresAtMs / senderSeq) 변조 시 재계산된 AAD 불일치로 복호화 거부
    const tamperedMeta = { ...env1, expiresAtMs: env1.expiresAtMs + 1000 };
    const metaCheck = await openClientDeltaEnvelopeAndSignAck({
      envelope: tamperedMeta,
      expectedRecipientId: "recv-b",
      sharedKeyBytes: key,
      receiverState,
      nowMs: t0 + 1000,
    });
    expect(metaCheck.ok).toBe(false);

    // P1-5: 동시 수신 체크아웃 잠금(두 번째 동시 수신 거부) + 해제 후 정상 수신
    const co1 = relay.checkoutSealedEnvelope(env1.envelopeId, "recv-b", t0 + 1000);
    const co2 = relay.checkoutSealedEnvelope(env1.envelopeId, "recv-b", t0 + 1000);
    expect(co1.envelope).not.toBeNull();
    expect(co2.envelope).toBeNull();
    relay.releaseInFlightEnvelope(env1.envelopeId, "recv-b");

    // P1-4: 정상 복호화 후 동일 봉투 재전달(리플레이) 차단
    const open1 = await openClientDeltaEnvelopeAndSignAck({
      envelope: env1,
      expectedRecipientId: "recv-b",
      sharedKeyBytes: key,
      receiverState,
      nowMs: t0 + 2000,
    });
    expect(open1.ok).toBe(true);
    const replay = await openClientDeltaEnvelopeAndSignAck({
      envelope: env1,
      expectedRecipientId: "recv-b",
      sharedKeyBytes: key,
      receiverState,
      nowMs: t0 + 3000,
    });
    expect(replay.ok).toBe(false);

    // P1-5: 존재하지 않는 ID와 잘못된 ACK 서명이 동일 오류 메시지 반환(오라클 방지) + 속도 제한
    const missingAck = await relay.acknowledgeAndPurge({
      envelopeId: "mbx-nonexistent",
      recipientId: "recv-b",
      ackSignatureHex: "11".repeat(32),
      nowMs: t0 + 4000,
    });
    const wrongSig1 = await relay.acknowledgeAndPurge({
      envelopeId: env1.envelopeId,
      recipientId: "recv-b",
      ackSignatureHex: "22".repeat(32),
      nowMs: t0 + 4000,
    });
    expect(missingAck.reasonKo).toBe(wrongSig1.reasonKo);
    await relay.acknowledgeAndPurge({
      envelopeId: env1.envelopeId,
      recipientId: "recv-b",
      ackSignatureHex: "33".repeat(32),
      nowMs: t0 + 4100,
    });
    // 2회 실패 후 속도 제한 도달 -> 진짜 ACK도 거부됨
    const rateLimited = await relay.acknowledgeAndPurge({
      envelopeId: env1.envelopeId,
      recipientId: "recv-b",
      ackSignatureHex: open1.ackSignatureHex!,
      nowMs: t0 + 4200,
    });
    expect(rateLimited.purged).toBe(false);

    // P1-5: 만료 스윕 즉시 실행 + 감사 링버퍼 상한(<= 8) 유지
    expect(relay.getSealedEnvelope(env1.envelopeId, t0 + 70_000)).toBeNull();
    expect(relay.getPurgeAuditLog().length).toBeLessThanOrEqual(8);
  });

  it("P1-8 · P2: TURN RFC 7065 엄격 파서 · allowlist · userId 거부 · grantMac URL 바인딩 · 실 TTL 검증", async () => {
    const secret = generateEphemeralTurnSharedSecret();
    const nowSec = 1_800_000_000;

    // userinfo(@), 경로, 프래그먼트, 중복 쿼리, 미등록 호스트 모두 차단
    expect(validateTurnTcp443FallbackUrls(["turns:evil@relay-kr.toonstudio.cloud:443?transport=tcp"]).valid).toBe(false);
    expect(validateTurnTcp443FallbackUrls(["turns:relay-kr.toonstudio.cloud:443/path?transport=tcp"]).valid).toBe(false);
    expect(validateTurnTcp443FallbackUrls(["turns:relay-kr.toonstudio.cloud:443?transport=tcp#frag"]).valid).toBe(false);
    expect(validateTurnTcp443FallbackUrls(["turns:evil.example.com:443?transport=tcp"]).valid).toBe(false);

    // userId 문자 삭제 충돌 금지 -> 특수문자 포함 시 즉시 거부
    await expect(
      issueShortLivedTurnCredentials({
        userId: "alice!bob",
        ttlSeconds: 300,
        nowEpochSeconds: nowSec,
        sharedSecretBytes: secret,
      }),
    ).rejects.toThrow();

    const grant = await issueShortLivedTurnCredentials({
      userId: "alice_01",
      ttlSeconds: 300,
      nowEpochSeconds: nowSec,
      sharedSecretBytes: secret,
    });

    // URL 변조(다른 allowlist 호스트로 바꿔치기) -> grantMacHex 검증 즉시 실패
    const urlTampered = {
      ...grant,
      urls: ["turns:relay-ap.toonstudio.cloud:443?transport=tcp"],
    };
    expect(
      (await verifyShortLivedTurnCredential({ grant: urlTampered, sharedSecretBytes: secret, nowEpochSeconds: nowSec + 10 })).valid,
    ).toBe(false);

    // 과거 시점으로 nowEpochSeconds를 조작해 잔여 TTL이 600초를 초과하면 거부
    expect(
      (await verifyShortLivedTurnCredential({ grant, sharedSecretBytes: secret, nowEpochSeconds: nowSec - 400 })).valid,
    ).toBe(false);
  });
});

describe("Fable 5.2 하드닝 회귀 — P1-7 · P2 (멀티스트라이프 Merkle-RS · 앵커 NaN · 초성 · Kahn · 시계)", () => {
  it("P1-7 · P2: 260개 데이터 샤드(9스트라이프) 다중 손실·변조 복구 + 메타데이터/경로 변조 거부", async () => {
    // 260 × 32B = 8,320B (255 샤드 상한 초과 케이스 -> 9개 스트라이프로 분할)
    const largePayload = new Uint8Array(260 * 32);
    for (let i = 0; i < largePayload.byteLength; i += 1) {
      largePayload[i] = (i * 29 + 7) & 0xff;
    }
    const bundle = await encodeSwarmAssetWithMerkleRs({
      assetId: "episode-500mb-stripe-sim",
      assetBytes: largePayload,
      chunkBytes: 32,
      parityShards: 2,
      stripeDataShards: 32,
    });
    expect(bundle.manifest.dataShardCount).toBe(260);
    expect(bundle.manifest.stripeCount).toBe(9);

    // 스트라이프 0의 샤드 #0 유실 + 스트라이프 4의 첫 샤드 1비트 변조 + 스트라이프 8의 첫 샤드 유실
    const stripe4Start = bundle.manifest.stripes[4]!.globalStartShardIndex;
    const stripe8Start = bundle.manifest.stripes[8]!.globalStartShardIndex;
    const incoming = bundle.shards
      .filter((s) => s.shardIndex !== 0 && s.shardIndex !== stripe8Start)
      .map((s) => {
        if (s.shardIndex === stripe4Start) {
          const bad = new Uint8Array(s.payload);
          bad[3] = (bad[3] ?? 0) ^ 0x01;
          return { ...s, payload: bad };
        }
        return s;
      });

    const recovered = await reconstructSwarmAssetFromShards(bundle.manifest, incoming);
    expect(recovered.ok).toBe(true);
    expect(recovered.quarantinedShardIndices).toEqual([stripe4Start]);
    expect(recovered.assetBytes).toEqual(largePayload);

    // P2: 매니페스트 originalByteLength 변조 시 루트 바인딩 실패
    const forgedManifest = { ...bundle.manifest, originalByteLength: largePayload.byteLength - 1 };
    const metaFail = await reconstructSwarmAssetFromShards(forgedManifest, bundle.shards);
    expect(metaFail.ok).toBe(false);

    // P2: Merkle 경로 방향(left <-> right) 위변조 차단
    const shard0 = bundle.shards[0]!;
    const badDirShard = {
      ...shard0,
      merkleProof: shard0.merkleProof.map((step, i) =>
        i === 0 ? { ...step, position: step.position === "left" ? ("right" as const) : ("left" as const) } : step,
      ),
    };
    const stripe0 = bundle.manifest.stripes[0]!;
    expect(
      await verifyShardMerkleProof(
        badDirShard,
        stripe0.stripeRootHex,
        bundle.manifest.chunkBytes,
        stripe0.dataShardCount,
        stripe0.totalShardCount,
      ),
    ).toBe(false);
  });

  it("P1-6 · P2: NaN 앵커 우회 차단 · 겹자음/혼합 초성 검색 · Kahn DAG · 프로토타입/상태전이 · 레벨-1 완료 잠금", () => {
    // P1-6: NaN / Infinity 좌표 즉시 위반 판정
    const nanSlots = ANCHORED_CORE_TOOL_SLOTS.map((slot, idx) =>
      idx === 1 ? { ...slot, dockXpx: Number.NaN } : slot,
    );
    const nanReport = assertAnchoredToolSlotsInvariant(nanSlots);
    expect(nanReport.valid).toBe(false);
    expect(nanReport.maxCoordinateDriftPx).toBe(Number.POSITIVE_INFINITY);

    // P1-6: 타깃 불일치 맥락 액션 및 숙련도 미달 액션 위반 탐지
    const snap = resolveAnchoredWorkspaceSnapshot({ proficiency: "beginner", selectionTarget: "stroke" });
    const crossTargetRow = {
      ...snap.contextSlotRow,
      actions: [
        {
          id: "balloon-tail-aim",
          labelKo: "말꼬리",
          plainTipKo: "타깃 위반",
          minProficiency: "pro" as const,
          shortcutHint: "Q",
        },
      ],
    };
    const rowReport = assertAnchoredToolSlotsInvariant(ANCHORED_CORE_TOOL_SLOTS, crossTargetRow, {
      proficiency: "beginner",
    });
    expect(rowReport.valid).toBe(false);
    expect(rowReport.violations.length).toBeGreaterThanOrEqual(2);

    // P2: NFC + 겹자음(ㄳ -> ㄱㅅ -> 구상) + 문자별 혼합 매칭("배ㄱ", "3ㄷ")
    expect(matchesMixedKoreanQuery("배경", "배ㄱ")).toBe(true);
    expect(matchesMixedKoreanQuery("3단계", "3ㄷ")).toBe(true);
    expect(searchMasterAtlas("배ㄱ").some((h) => h.stage.id === "stage-2-bg3d")).toBe(true);
    expect(searchMasterAtlas("3ㄷ").some((h) => h.stage.id === "stage-3-inking")).toBe(true);
    expect(searchMasterAtlas("ㄳ").some((h) => h.stage.id === "stage-1-concept")).toBe(true);
    expect(searchMasterAtlas("말풍선".normalize("NFD")).some((h) => h.stage.id === "stage-5-lettering")).toBe(true);

    // P2: 반복형 Kahn DAG 순환 감지 + 프로토타입 키 및 상태 전이 차단
    const cyclicNodes: readonly MicroChallengeNode[] = [
      { id: "a", stageId: "stage-1-concept", titleKo: "A", goalKo: "A", durationSeconds: 120, prerequisites: ["b"] },
      { id: "b", stageId: "stage-1-concept", titleKo: "B", goalKo: "B", durationSeconds: 120, prerequisites: ["a"] },
    ];
    expect(validateSkillTreeDag(cyclicNodes).valid).toBe(false);
    expect(() => createSkillTreeLedger(cyclicNodes)).toThrow(/DAG/u);
    expect(() => summarizeSkillTreeLedger(createSkillTreeLedger(), cyclicNodes)).toThrow(/DAG/u);

    const ledger = createSkillTreeLedger();
    expect(tryUpdateMicroChallengeStatus(ledger, "__proto__", "start").ok).toBe(false);
    expect(tryUpdateMicroChallengeStatus(ledger, "mc-bg3d-horizon-match", "start").ok).toBe(false);
    expect(tryUpdateMicroChallengeStatus(ledger, "mc-clean-contour", "pause").ok).toBe(false);

    // P2: Level1 완료 잠금 + angleId 화이트리스트 검증
    let now = 100;
    const engine = new Level1StarterCutEngine({ nowMs: () => now });
    expect(
      engine.applyGesture({ kind: "select-bg3d-angle", angleId: "__proto__" as StarterCameraAngleId }).accepted,
    ).toBe(false);
    now += 5000;
    engine.applyGesture({ kind: "draw-stroke", strokePointCount: 5, pathLengthPx: 50 });
    now += 5000;
    engine.applyGesture({ kind: "insert-dialogue", text: "좋아!" });
    now += 5000;
    engine.applyGesture({ kind: "select-bg3d-angle", angleId: "eye-level-street" });
    now += 5000;
    expect(engine.applyGesture({ kind: "save-vertical-preview" }).accepted).toBe(true);
    // 완료 후 추가 제스처 잠금
    expect(
      engine.applyGesture({ kind: "insert-dialogue", text: "완료 후 수정 시도" }).accepted,
    ).toBe(false);
  });

  it("P2 UI: 구형 Safari addListener 모션 폴백 및 TURN role=status 출력을 검증한다", async () => {
    let reduced = false;
    const legacyListeners = new Set<(event: MediaQueryListEvent) => void>();
    const originalMatchMedia = window.matchMedia;
    Object.defineProperty(window, "matchMedia", {
      configurable: true,
      writable: true,
      value: () => ({
        get matches() {
          return reduced;
        },
        media: "(prefers-reduced-motion: reduce)",
        addListener: (cb: (event: MediaQueryListEvent) => void) => {
          legacyListeners.add(cb);
        },
        removeListener: (cb: (event: MediaQueryListEvent) => void) => {
          legacyListeners.delete(cb);
        },
      }),
    });

    try {
      render(<StudioMasterAtlasAndP2pV2Panel initialTab="p2p-security" />);
      const root = screen.getByLabelText("ToonStudio 마스터 아틀라스 및 P2P v2 워크스페이스");
      expect(root.getAttribute("data-reduced-motion")).toBe("false");
      act(() => {
        reduced = true;
        for (const cb of legacyListeners) cb({ matches: true } as MediaQueryListEvent);
      });
      expect(root.getAttribute("data-reduced-motion")).toBe("true");

      fireEvent.click(screen.getByRole("button", { name: /단기 TURN 발급·검증/u }));
      await waitFor(() => {
        expect(screen.getByText(/\[로컬 시뮬레이션\] 상수시간 HMAC \+ URL grantMac 검증 통과/u)).toBeTruthy();
      });
      const turnStatus = screen
        .getAllByRole("status")
        .find((el) => el.textContent?.includes("로컬 시뮬레이션"));
      expect(turnStatus).toBeTruthy();
    } finally {
      Object.defineProperty(window, "matchMedia", {
        configurable: true,
        writable: true,
        value: originalMatchMedia,
      });
    }
  });
});
