/**
 * ToonMesh P2P 연산 품앗이 · 크레딧 원장 · Durable Objects 컷-락 브리지
 * 보안 감사(P0 5건 + P1 1건) 회귀 차단 테스트 스위트.
 */

import { describe, expect, it } from "vitest";

import {
  MAX_CUTLOCK_LEASE_TTL_MS,
  REALTIME_CUTLOCK_HOST,
  REALTIME_CUTLOCK_PROTOCOL_VERSION,
  classifyAndGuardWorkloadForToonMesh,
  computeReferenceTileOutputDigestHex,
  createSampleCutLockDoRoomState,
  createStudioCreditLedgerState,
  decodeCutLockDoEnvelope,
  encodeCutLockDoEnvelope,
  partitionWorkloadIntoAnonymousTiles,
  processCutLockRoomEnvelope,
  redeemStudioComputeCredits,
  sha256ToonMeshHex,
  verifyCreditLedgerHashChain,
  verifyP2pTileSubmissionAndSettleCredits,
  type CutLockDoRoomState,
  type PeerSpotCheckConsensusItem,
  type PeerTileResultItem,
  type ToonMeshTilePartitionResult,
  type ToonMeshWorkloadClassification,
  type ToonMeshWorkloadRequest,
} from "./index";

const BASE_NOW_MS = 1_760_000_000_000;
const VERIFIER_SECRET = "verifier-private-secret-entropy-256bit";

function makePublicWorkload(overrides?: Partial<ToonMeshWorkloadRequest>): ToonMeshWorkloadRequest {
  return {
    jobId: "sec-job-01",
    titleKo: "보안 검증 공개 에셋",
    classification: "public-cc0-asset-bake",
    requestedTier: "tier2-community-p2p-split-tile",
    episodeId: "public-01",
    authorId: "cc0-author",
    widthPx: 1024,
    heightPx: 512,
    tileSizePx: 256,
    filterKernelId: "screentone-halftone-256",
    ...overrides,
  };
}

function buildHonestResults(partition: ToonMeshTilePartitionResult, secret = VERIFIER_SECRET): readonly PeerTileResultItem[] {
  return partition.publicPackets.map((pkt) => ({
    packetNonce: pkt.packetNonce,
    outputSha256Hex: computeReferenceTileOutputDigestHex(pkt, secret),
    computeMs: 11,
  }));
}

function buildTrustedConsensus(
  partition: ToonMeshTilePartitionResult,
  secret = VERIFIER_SECRET,
  verifierPeerId = "peer-independent-auditor",
): readonly PeerSpotCheckConsensusItem[] {
  const spotSet = new Set(partition.spotCheckPacketNonces);
  return partition.publicPackets
    .filter((pkt) => spotSet.has(pkt.packetNonce))
    .map((pkt) => ({
      peerId: verifierPeerId,
      packetNonce: pkt.packetNonce,
      outputSha256Hex: computeReferenceTileOutputDigestHex(pkt, secret),
    }));
}

function makeRoomBase(room: CutLockDoRoomState, seq: number, senderId: string, sentAtMs = BASE_NOW_MS) {
  return {
    protocol: REALTIME_CUTLOCK_PROTOCOL_VERSION,
    host: REALTIME_CUTLOCK_HOST,
    workId: room.workId,
    roomId: room.roomId,
    roomKey: room.roomKey,
    episodeId: room.leaseState.episodeId,
    senderId,
    seq,
    sentAtMs,
  };
}

describe("보안 회귀 [P0-1] 카나리·스폿체크 위조 차단, 256비트 엔트로피 및 오라클 방지", () => {
  it("공개 패킷 필드만으로 계산한 단순 SHA-256은 비공개 카나리 정답을 위조할 수 없다", () => {
    const partition = partitionWorkloadIntoAnonymousTiles(makePublicWorkload(), {
      seedOverride: "seed-unforgeable",
      verifierSecret: VERIFIER_SECRET,
    });
    const forgedFromPublicOnly: readonly PeerTileResultItem[] = partition.publicPackets.map((pkt) => ({
      packetNonce: pkt.packetNonce,
      outputSha256Hex: sha256ToonMeshHex(
        `toonmesh-tile-out/v1|${pkt.packetNonce}|${pkt.filterKernelId}|${pkt.tileWidthPx}x${pkt.tileHeightPx}|${pkt.inputPayloadHex}`,
      ),
      computeMs: 2,
    }));
    const res = verifyP2pTileSubmissionAndSettleCredits(
      createStudioCreditLedgerState(),
      partition,
      { submissionId: "sub-forge", batchId: partition.batchId, peerId: "peer-attacker", submittedAtMs: BASE_NOW_MS, results: forgedFromPublicOnly },
      { trustedPeerConsensusResults: buildTrustedConsensus(partition) },
    );
    expect(res.accepted).toBe(false);
    expect(res.rejectionReason).toBe("batch-verification-failed");
    expect(res.creditsAwarded).toBe(0);
    expect(JSON.stringify(partition.publicPackets)).not.toContain(VERIFIER_SECRET);
  });

  it("검증자 전용 참조 커널 출력 해시(referenceKernelEvaluator)로 카나리 정답을 생성·검증한다", () => {
    const refKernel = (pkt: { readonly packetNonce: string; readonly inputPayloadHex: string }) =>
      sha256ToonMeshHex(`custom-pixel-kernel-ref|${pkt.packetNonce}|${pkt.inputPayloadHex}`);
    const partition = partitionWorkloadIntoAnonymousTiles(makePublicWorkload(), {
      seedOverride: "seed-ref-kernel",
      referenceKernelEvaluator: refKernel,
    });
    const honestResults = partition.publicPackets.map((pkt) => ({
      packetNonce: pkt.packetNonce,
      outputSha256Hex: refKernel(pkt),
      computeMs: 9,
    }));
    const spotSet = new Set(partition.spotCheckPacketNonces);
    const consensus = partition.publicPackets
      .filter((pkt) => spotSet.has(pkt.packetNonce))
      .map((pkt) => ({ peerId: "peer-ref-2", packetNonce: pkt.packetNonce, outputSha256Hex: refKernel(pkt) }));

    const settled = verifyP2pTileSubmissionAndSettleCredits(
      createStudioCreditLedgerState(),
      partition,
      { submissionId: "sub-ref-ok", batchId: partition.batchId, peerId: "peer-honest", submittedAtMs: BASE_NOW_MS, results: honestResults },
      { trustedPeerConsensusResults: consensus },
    );
    expect(settled.accepted).toBe(true);
    expect(settled.creditsAwarded).toBeGreaterThan(0);
  });

  it("기본 시드 미지정 시 동일 jobId라도 매 호출 256비트 난수로 서로 다른 batchId·난스를 생성한다", () => {
    const a = partitionWorkloadIntoAnonymousTiles(makePublicWorkload({ jobId: "identical-job" }));
    const b = partitionWorkloadIntoAnonymousTiles(makePublicWorkload({ jobId: "identical-job" }));
    expect(a.batchId).not.toBe(b.batchId);
    expect(a.publicPackets[0]?.packetNonce).not.toBe(b.publicPackets[0]?.packetNonce);
  });

  it("독립 스폿체크 합의가 누락되거나 자기 투표뿐이거나 일부만 존재하면 정산을 보류한다", () => {
    const partition = partitionWorkloadIntoAnonymousTiles(makePublicWorkload(), {
      seedOverride: "seed-spot",
      verifierSecret: VERIFIER_SECRET,
    });
    expect(partition.spotCheckPacketNonces.length).toBeGreaterThanOrEqual(2);
    const results = buildHonestResults(partition);

    // 1) 합의 전혀 없음
    const noConsensus = verifyP2pTileSubmissionAndSettleCredits(
      createStudioCreditLedgerState(),
      partition,
      { submissionId: "sub-no-spot", batchId: partition.batchId, peerId: "peer-1", submittedAtMs: BASE_NOW_MS, results },
    );
    expect(noConsensus.accepted).toBe(false);
    expect(noConsensus.rejectionReason).toBe("spot-check-consensus-missing");
    expect(noConsensus.creditsAwarded).toBe(0);

    // 2) 제출자 자기 투표(peerId 동일)는 무시되어 보류
    const selfVoteOnly = verifyP2pTileSubmissionAndSettleCredits(
      createStudioCreditLedgerState(),
      partition,
      { submissionId: "sub-self-vote", batchId: partition.batchId, peerId: "peer-1", submittedAtMs: BASE_NOW_MS, results },
      { trustedPeerConsensusResults: buildTrustedConsensus(partition, VERIFIER_SECRET, "peer-1") },
    );
    expect(selfVoteOnly.accepted).toBe(false);
    expect(selfVoteOnly.rejectionReason).toBe("spot-check-consensus-missing");

    // 3) 스폿체크 대상 중 일부만 존재해도 보류
    const partialConsensus = buildTrustedConsensus(partition).slice(0, 1);
    const partial = verifyP2pTileSubmissionAndSettleCredits(
      createStudioCreditLedgerState(),
      partition,
      { submissionId: "sub-partial-spot", batchId: partition.batchId, peerId: "peer-1", submittedAtMs: BASE_NOW_MS, results },
      { trustedPeerConsensusResults: partialConsensus },
    );
    expect(partial.accepted).toBe(false);
    expect(partial.rejectionReason).toBe("spot-check-consensus-missing");
  });

  it("오라클 방지: 카나리 누락·카나리 변조·일반 타일 누락·스폿체크 불일치가 모두 동일한 외부 오류 코드와 문구를 반환한다", () => {
    const partition = partitionWorkloadIntoAnonymousTiles(makePublicWorkload(), {
      seedOverride: "seed-oracle",
      verifierSecret: VERIFIER_SECRET,
    });
    const canaryNonce = partition.privateCanaryAnswers[0].packetNonce;
    const realNonce = partition.spotCheckPacketNonces[0];
    const honest = buildHonestResults(partition);
    const consensus = buildTrustedConsensus(partition);

    const dropCanary = verifyP2pTileSubmissionAndSettleCredits(
      createStudioCreditLedgerState(), partition,
      { submissionId: "o1", batchId: partition.batchId, peerId: "p1", submittedAtMs: BASE_NOW_MS, results: honest.filter((r) => r.packetNonce !== canaryNonce) },
      { trustedPeerConsensusResults: consensus },
    );
    const tamperCanary = verifyP2pTileSubmissionAndSettleCredits(
      createStudioCreditLedgerState(), partition,
      { submissionId: "o2", batchId: partition.batchId, peerId: "p2", submittedAtMs: BASE_NOW_MS, results: honest.map((r) => (r.packetNonce === canaryNonce ? { ...r, outputSha256Hex: "9".repeat(64) } : r)) },
      { trustedPeerConsensusResults: consensus },
    );
    const dropReal = verifyP2pTileSubmissionAndSettleCredits(
      createStudioCreditLedgerState(), partition,
      { submissionId: "o3", batchId: partition.batchId, peerId: "p3", submittedAtMs: BASE_NOW_MS, results: honest.filter((r) => r.packetNonce !== realNonce) },
      { trustedPeerConsensusResults: consensus },
    );
    const mismatchSpot = verifyP2pTileSubmissionAndSettleCredits(
      createStudioCreditLedgerState(), partition,
      { submissionId: "o4", batchId: partition.batchId, peerId: "p4", submittedAtMs: BASE_NOW_MS, results: honest },
      { trustedPeerConsensusResults: consensus.map((c, idx) => (idx === 0 ? { ...c, outputSha256Hex: "8".repeat(64) } : c)) },
    );

    const codes = [dropCanary, tamperCanary, dropReal, mismatchSpot].map((r) => r.rejectionReason);
    const summaries = [dropCanary, tamperCanary, dropReal, mismatchSpot].map((r) => r.summaryKo);
    expect(new Set(codes)).toEqual(new Set(["batch-verification-failed"]));
    expect(new Set(summaries).size).toBe(1);
    expect(summaries[0]).not.toContain("카나리");
  });
});

describe("보안 회귀 [P0-2] 배치 불일치·미배정 피어·재전송 무한 발행 차단", () => {
  it("batchId 불일치 제출은 즉시 batch-mismatch로 차단한다", () => {
    const partition = partitionWorkloadIntoAnonymousTiles(makePublicWorkload(), {
      seedOverride: "seed-batch-id",
      verifierSecret: VERIFIER_SECRET,
    });
    const res = verifyP2pTileSubmissionAndSettleCredits(
      createStudioCreditLedgerState(),
      partition,
      { submissionId: "sub-wrong-batch", batchId: "tm-batch-forged", peerId: "peer-a", submittedAtMs: BASE_NOW_MS, results: buildHonestResults(partition) },
      { trustedPeerConsensusResults: buildTrustedConsensus(partition) },
    );
    expect(res.accepted).toBe(false);
    expect(res.rejectionReason).toBe("batch-mismatch");
    expect(res.creditsAwarded).toBe(0);
  });

  it("동일 배치 재전송(동일 submissionId 또는 새 submissionId)으로 크레딧을 중복 발행할 수 없다", () => {
    const partition = partitionWorkloadIntoAnonymousTiles(makePublicWorkload(), {
      seedOverride: "seed-replay",
      verifierSecret: VERIFIER_SECRET,
      assignedPeerId: "peer-a",
    });
    const honest = buildHonestResults(partition);
    const consensus = buildTrustedConsensus(partition);

    const first = verifyP2pTileSubmissionAndSettleCredits(
      createStudioCreditLedgerState(), partition,
      { submissionId: "sub-1", batchId: partition.batchId, peerId: "peer-a", submittedAtMs: BASE_NOW_MS, results: honest },
      { trustedPeerConsensusResults: consensus },
    );
    expect(first.accepted).toBe(true);
    const balAfterFirst = first.state.balancesByAccount["peer-a"];

    // 동일 submissionId 재전송
    const replaySameId = verifyP2pTileSubmissionAndSettleCredits(
      first.state, partition,
      { submissionId: "sub-1", batchId: partition.batchId, peerId: "peer-a", submittedAtMs: BASE_NOW_MS + 1000, results: honest },
      { trustedPeerConsensusResults: consensus },
    );
    // 새 submissionId로 같은 batchId|peerId 재전송
    const replayNewId = verifyP2pTileSubmissionAndSettleCredits(
      first.state, partition,
      { submissionId: "sub-2-spoofed", batchId: partition.batchId, peerId: "peer-a", submittedAtMs: BASE_NOW_MS + 2000, results: honest },
      { trustedPeerConsensusResults: consensus },
    );

    expect(replaySameId.accepted).toBe(false);
    expect(replaySameId.rejectionReason).toBe("duplicate-submission");
    expect(replaySameId.creditsAwarded).toBe(0);
    expect(replayNewId.accepted).toBe(false);
    expect(replayNewId.rejectionReason).toBe("duplicate-submission");
    expect(replayNewId.state.balancesByAccount["peer-a"]).toBe(balAfterFirst);
  });

  it("배정되지 않은 타 피어(unassigned-peer)의 제출을 차단한다", () => {
    const partition = partitionWorkloadIntoAnonymousTiles(makePublicWorkload(), {
      seedOverride: "seed-assigned",
      verifierSecret: VERIFIER_SECRET,
      assignedPeerId: "peer-owner",
    });
    const res = verifyP2pTileSubmissionAndSettleCredits(
      createStudioCreditLedgerState(),
      partition,
      { submissionId: "sub-hijack", batchId: partition.batchId, peerId: "peer-hijacker", submittedAtMs: BASE_NOW_MS, results: buildHonestResults(partition) },
      { trustedPeerConsensusResults: buildTrustedConsensus(partition) },
    );
    expect(res.accepted).toBe(false);
    expect(res.rejectionReason).toBe("unassigned-peer");
    expect(res.creditsAwarded).toBe(0);
  });
});

describe("보안 회귀 [P0-3] 크레딧 교환 가격 클라이언트 신뢰 제거(정본 카탈로그 강제)", () => {
  it("클라이언트가 costCredits: 1 또는 음수·0원을 조작해 보내도 카탈로그 정가(24 CR)만 차감한다", () => {
    const ledger = createStudioCreditLedgerState({ "artist-1": 50 });
    const res = redeemStudioComputeCredits(ledger, {
      accountId: "artist-1",
      itemId: "gift-store-3d-street-pack",
      costCredits: 1,
      category: "pro-days",
      itemLabelKo: "조작된 무료 항목",
      timestampMs: BASE_NOW_MS,
    });
    expect(res.ok).toBe(true);
    expect(res.chargedCredits).toBe(24);
    expect(res.balanceAfter).toBe(26);
    expect(res.receipt?.category).toBe("store-3d-asset");
    expect(res.receipt?.itemLabelKo).toBe("스토어 3D 배경 소품 팩");
    expect(verifyCreditLedgerHashChain(res.state).valid).toBe(true);
  });

  it("잔액이 10 CR일 때 costCredits: 1로 조작해도 정가 24 CR 기준으로 잔액 부족 거부한다", () => {
    const ledger = createStudioCreditLedgerState({ "artist-low": 10 });
    const res = redeemStudioComputeCredits(ledger, {
      accountId: "artist-low",
      itemId: "gift-store-3d-street-pack",
      costCredits: 1,
      timestampMs: BASE_NOW_MS,
    });
    expect(res.ok).toBe(false);
    expect(res.reason).toBe("insufficient-balance");
    expect(res.chargedCredits).toBe(0);
    expect(res.balanceAfter).toBe(10);
  });

  it("카탈로그에 없는 itemId는 unknown-item으로 거부한다", () => {
    const res = redeemStudioComputeCredits(createStudioCreditLedgerState({ "artist-1": 999 }), {
      accountId: "artist-1",
      itemId: "gift-custom-hack",
      costCredits: 1,
      timestampMs: BASE_NOW_MS,
    });
    expect(res.ok).toBe(false);
    expect(res.reason).toBe("unknown-item");
    expect(res.balanceAfter).toBe(999);
  });
});

describe("보안 회귀 [P0-4] DO 컷-락 서버 시계 강제 · TTL 상한 · 중첩 깊이 Fail-Closed", () => {
  it("클라이언트가 payload.nowMs를 과거/미래로 조작해도 서버 권위 시각(serverNowMs)으로 강제 판정한다", () => {
    const room0 = createSampleCutLockDoRoomState(BASE_NOW_MS);
    // 서버 시각은 아직 만료 전(BASE_NOW_MS)인데 클라이언트가 미래 nowMs로 강제 회수 시도 -> 0건 회수!
    const fakeReclaim = processCutLockRoomEnvelope(
      room0,
      { ...makeRoomBase(room0, 1, "attacker", BASE_NOW_MS + 999_999_999), kind: "reclaim-expired", payload: { nowMs: BASE_NOW_MS + 999_999_999 } },
      { serverNowMs: BASE_NOW_MS },
    );
    expect(fakeReclaim.reclaimResult?.reclaimedCount).toBe(0);

    // 서버 시각은 만료 후(+40분)인데 클라이언트가 과거 nowMs로 리스 연장 시도 -> lease-expired 거부!
    const expiredServerNow = BASE_NOW_MS + 40 * 60 * 1000;
    const fakeRenew = processCutLockRoomEnvelope(
      fakeReclaim.roomState,
      { ...makeRoomBase(fakeReclaim.roomState, 1, "asst-doyun", BASE_NOW_MS), kind: "renew-lease", payload: { cutId: "C02", stage: "line-art", assistantId: "asst-doyun", fencingToken: 4, nowMs: BASE_NOW_MS } },
      { serverNowMs: expiredServerNow, sessionAssistantId: "asst-doyun" },
    );
    expect(fakeRenew.ok).toBe(false);
    expect(fakeRenew.renewResult?.reason).toBe("lease-expired");
  });

  it("MAX_CUTLOCK_LEASE_TTL_MS(30분) 초과·0 이하·비유한 TTL은 invalid-ttl로 Fail-Closed 거부한다", () => {
    const room0 = createSampleCutLockDoRoomState(BASE_NOW_MS);
    const oversized = processCutLockRoomEnvelope(
      room0,
      { ...makeRoomBase(room0, 1, "asst-seoyeon"), kind: "acquire-lease", payload: { cutId: "C03", stage: "line-art", assistantId: "asst-seoyeon", nowMs: BASE_NOW_MS, leaseDurationMs: MAX_CUTLOCK_LEASE_TTL_MS + 1 } },
      { serverNowMs: BASE_NOW_MS, sessionAssistantId: "asst-seoyeon" },
    );
    const zeroTtl = processCutLockRoomEnvelope(
      room0,
      { ...makeRoomBase(room0, 1, "asst-seoyeon"), kind: "acquire-lease", payload: { cutId: "C03", stage: "line-art", assistantId: "asst-seoyeon", nowMs: BASE_NOW_MS, leaseDurationMs: 0 } },
      { serverNowMs: BASE_NOW_MS, sessionAssistantId: "asst-seoyeon" },
    );
    const hugeRenew = processCutLockRoomEnvelope(
      room0,
      { ...makeRoomBase(room0, 1, "asst-doyun"), kind: "renew-lease", payload: { cutId: "C02", stage: "line-art", assistantId: "asst-doyun", fencingToken: 4, nowMs: BASE_NOW_MS, extendDurationMs: 100 * 365 * 86_400_000 } },
      { serverNowMs: BASE_NOW_MS, sessionAssistantId: "asst-doyun" },
    );
    expect(oversized.ok).toBe(false);
    expect(oversized.errorCode).toBe("invalid-ttl");
    expect(zeroTtl.ok).toBe(false);
    expect(zeroTtl.errorCode).toBe("invalid-ttl");
    expect(hugeRenew.ok).toBe(false);
    expect(hugeRenew.errorCode).toBe("invalid-ttl");
  });

  it("JSON 중첩 깊이 8단계 초과 프레임은 내부 바이너리 우회 시도를 포함해 Fail-Closed로 차단한다", () => {
    const room0 = createSampleCutLockDoRoomState(BASE_NOW_MS);
    let nested: Record<string, unknown> = { pixelBytes: "HIDDEN_BASE64" };
    for (let i = 0; i < 10; i += 1) {
      nested = { wrap: nested };
    }
    const raw = JSON.stringify({
      ...makeRoomBase(room0, 1, "asst-doyun"),
      kind: "sync-snapshot",
      payload: { nowMs: BASE_NOW_MS, extra: nested },
    });
    const decoded = decodeCutLockDoEnvelope(raw);
    expect(decoded.ok).toBe(false);
    if (!decoded.ok) expect(decoded.errorCode).toBe("binary-media-forbidden");
  });
});

describe("보안 회귀 [P0-5] 인증 발신자 결속 · 브로드캐스트 토큰 비노출 · 단조 seq 재전송 차단", () => {
  it("sessionAssistantId와 senderId·assistantId·patch.authorId 중 하나라도 다르면 unauthorized-sender로 차단하고 피해자 seq를 소모하지 않는다", () => {
    const room0 = createSampleCutLockDoRoomState(BASE_NOW_MS);
    const spoofedAcquire = processCutLockRoomEnvelope(
      room0,
      { ...makeRoomBase(room0, 99, "asst-seoyeon"), kind: "acquire-lease", payload: { cutId: "C03", stage: "line-art", assistantId: "asst-doyun", nowMs: BASE_NOW_MS } },
      { serverNowMs: BASE_NOW_MS, sessionAssistantId: "asst-seoyeon" },
    );
    const spoofedPatch = processCutLockRoomEnvelope(
      room0,
      {
        ...makeRoomBase(room0, 99, "asst-seoyeon"),
        kind: "merge-patches",
        payload: {
          nowMs: BASE_NOW_MS,
          patches: [
            {
              patchId: "spoof-p1", cutId: "C02", stage: "line-art", authorId: "asst-doyun", fencingToken: 4, baseRevision: 0,
              submittedAtMs: BASE_NOW_MS, opKind: "stroke-batch", layerPath: "cuts/C02/line-art/a.layer",
              payloadDigestHex: "cc".repeat(32), progressDeltaHours: 0.5, summaryKo: "위장 패치",
            },
          ],
        },
      },
      { serverNowMs: BASE_NOW_MS, sessionAssistantId: "asst-seoyeon" },
    );
    expect(spoofedAcquire.ok).toBe(false);
    expect(spoofedAcquire.errorCode).toBe("unauthorized-sender");
    expect(spoofedPatch.ok).toBe(false);
    expect(spoofedPatch.errorCode).toBe("unauthorized-sender");
    expect(spoofedPatch.roomState.lastSeqBySender["asst-seoyeon"]).toBeUndefined();
  });

  it("공개 브로드캐스트 봉투(activeLeases)에는 fencingToken을 절대 노출하지 않는다", () => {
    const room0 = createSampleCutLockDoRoomState(BASE_NOW_MS);
    const acq = processCutLockRoomEnvelope(
      room0,
      { ...makeRoomBase(room0, 1, "asst-seoyeon"), kind: "acquire-lease", payload: { cutId: "C03", stage: "line-art", assistantId: "asst-seoyeon", nowMs: BASE_NOW_MS } },
      { serverNowMs: BASE_NOW_MS, sessionAssistantId: "asst-seoyeon" },
    );
    expect(acq.ok).toBe(true);
    expect(acq.holderFencingToken).toBe(5);
    expect(acq.broadcastEnvelope).not.toBeNull();
    const serializedBroadcast = JSON.stringify(acq.broadcastEnvelope);
    expect(serializedBroadcast).not.toContain("fencingToken");
    for (const lease of acq.broadcastEnvelope?.activeLeases ?? []) {
      expect("fencingToken" in lease).toBe(false);
    }
  });

  it("발신자별 단조 증가 seq를 강제해 캡처 프레임 재전송·비정수 seq를 차단한다", () => {
    const room0 = createSampleCutLockDoRoomState(BASE_NOW_MS);
    const frame1 = encodeCutLockDoEnvelope({
      ...makeRoomBase(room0, 5, "asst-seoyeon"),
      kind: "acquire-lease",
      payload: { cutId: "C03", stage: "line-art", assistantId: "asst-seoyeon", nowMs: BASE_NOW_MS },
    });
    const first = processCutLockRoomEnvelope(room0, frame1, { serverNowMs: BASE_NOW_MS, sessionAssistantId: "asst-seoyeon" });
    expect(first.ok).toBe(true);
    expect(first.roomState.lastSeqBySender["asst-seoyeon"]).toBe(5);

    const replaySameSeq = processCutLockRoomEnvelope(first.roomState, frame1, { serverNowMs: BASE_NOW_MS + 1000, sessionAssistantId: "asst-seoyeon" });
    const replayLowerSeq = processCutLockRoomEnvelope(
      first.roomState,
      { ...makeRoomBase(first.roomState, 4, "asst-seoyeon"), kind: "sync-snapshot", payload: { nowMs: BASE_NOW_MS + 2000 } },
      { serverNowMs: BASE_NOW_MS + 2000, sessionAssistantId: "asst-seoyeon" },
    );
    const floatSeq = decodeCutLockDoEnvelope(
      JSON.stringify({ ...makeRoomBase(first.roomState, 6.5, "asst-seoyeon"), kind: "sync-snapshot", payload: { nowMs: BASE_NOW_MS } }),
    );
    expect(replaySameSeq.ok).toBe(false);
    expect(replaySameSeq.errorCode).toBe("replayed-sequence");
    expect(replayLowerSeq.ok).toBe(false);
    expect(replayLowerSeq.errorCode).toBe("replayed-sequence");
    expect(floatSeq.ok).toBe(false);
  });
});

describe("보안 회귀 [P1-6] 제로-리크 Allowlist 전환 및 분할기 빈 패킷 강제", () => {
  it("공개 4종 Allowlist에 정확히 일치하지 않는 오타·대소문자·공백·미지 값은 무조건 Tier 1로 Fail-Closed 라우팅한다", () => {
    const invalidInputs = [
      "PUBLIC-CC0-ASSET-BAKE",
      "public-cc0-asset-bakes",
      " public-cc0-asset-bake ",
      "unknown-custom-type",
      "",
    ];
    for (const rawClass of invalidInputs) {
      const decision = classifyAndGuardWorkloadForToonMesh(
        makePublicWorkload({ classification: rawClass as ToonMeshWorkloadClassification }),
      );
      expect(decision.effectiveTier).toBe("tier1-private-home-farm");
      expect(decision.wasBlockedPublicP2p).toBe(true);
      expect(decision.securityPolicyCode).toBe("PRIVACY_LOCKED_LOCAL");
    }
  });

  it("Tier 2 공용 P2P가 아닌 모든 작업(비공개·미지·미동의 Tier 3·Tier 1)은 분할기에서 publicPackets 0건으로 차단한다", () => {
    const blockedJobs: readonly ToonMeshWorkloadRequest[] = [
      makePublicWorkload({ classification: "unpublished-manuscript" }),
      makePublicWorkload({ classification: "private-artist-lora" }),
      makePublicWorkload({ classification: "TYPO-CLASS" as ToonMeshWorkloadClassification }),
      makePublicWorkload({ requestedTier: "tier3-onpod-burst-optin", onpodBurstOptIn: false }),
      makePublicWorkload({ requestedTier: "tier1-private-home-farm" }),
    ];
    for (const job of blockedJobs) {
      const part = partitionWorkloadIntoAnonymousTiles(job, { verifierSecret: VERIFIER_SECRET });
      expect(part.effectiveTier).not.toBe("tier2-community-p2p-split-tile");
      expect(part.publicPackets).toEqual([]);
      expect(part.privateCanaryAnswers).toEqual([]);
      expect(part.realTileCount).toBe(0);
      expect(part.canaryTileCount).toBe(0);
    }
  });
});
