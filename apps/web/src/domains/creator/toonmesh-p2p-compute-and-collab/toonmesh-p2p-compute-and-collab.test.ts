// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import fs from "node:fs";
import path from "node:path";
import { createElement } from "react";
import { afterEach, describe, expect, it } from "vitest";

import {
  CREDITS_PER_VERIFIED_CANARY_TILE,
  CREDITS_PER_VERIFIED_REAL_TILE,
  REALTIME_CUTLOCK_HOST,
  REALTIME_CUTLOCK_MAX_FRAME_BYTES,
  REALTIME_CUTLOCK_PROTOCOL_VERSION,
  StudioToonMeshAndCutLockPanel,
  buildRealtimeCutLockWebSocketUrl,
  canonicalizeToonMeshJson,
  classifyAndGuardWorkloadForToonMesh,
  computeReferenceTileOutputDigestHex,
  createSampleCutLockDoRoomState,
  createStudioCreditLedgerState,
  decodeCutLockDoEnvelope,
  encodeCutLockDoEnvelope,
  evaluateWorkerNodeEligibility,
  makeCutLockDoRoomKey,
  partitionWorkloadIntoAnonymousTiles,
  processCutLockRoomEnvelope,
  redeemStudioComputeCredits,
  sha256ToonMeshHex,
  verifyCreditLedgerHashChain,
  verifyP2pTileSubmissionAndSettleCredits,
  type CutLockDoEnvelope,
  type CutLockDoRoomState,
  type PeerSpotCheckConsensusItem,
  type PeerTileResultItem,
  type ToonMeshTilePartitionResult,
  type ToonMeshWorkloadRequest,
  type WorkerDeviceTelemetry,
} from "./index";

afterEach(cleanup);

const BASE_NOW_MS = 1_760_000_000_000;
const TEST_VERIFIER_SECRET = "verifier-secret-256bit-test-key-01";
const TEST_SEED = "seed-deterministic-001";

function makeWorkload(overrides?: Partial<ToonMeshWorkloadRequest>): ToonMeshWorkloadRequest {
  return {
    jobId: "job-001", titleKo: "테스트 작업", classification: "public-cc0-asset-bake",
    requestedTier: "tier2-community-p2p-split-tile", episodeId: "ep-042", authorId: "author-kim",
    cutIds: ["C01", "C02"], widthPx: 1024, heightPx: 512, tileSizePx: 256, filterKernelId: "screentone-halftone-256",
    ...overrides,
  };
}

function makePartition(overrides?: Partial<ToonMeshWorkloadRequest>, seedOverride = TEST_SEED, verifierSecret = TEST_VERIFIER_SECRET): ToonMeshTilePartitionResult {
  return partitionWorkloadIntoAnonymousTiles(makeWorkload(overrides), { seedOverride, verifierSecret });
}

function makeTelemetry(overrides?: Partial<WorkerDeviceTelemetry>): WorkerDeviceTelemetry {
  return {
    deviceId: "dev-01", kind: "desktop", isCharging: true, isWifi: true,
    batteryPercent: 100, thermalState: "nominal", isIdle: true, hasWebGpu: true, optInConsent: true,
    ...overrides,
  };
}

function buildHonestResults(partition: ToonMeshTilePartitionResult, secret = TEST_VERIFIER_SECRET): readonly PeerTileResultItem[] {
  return partition.publicPackets.map((pkt) => ({ packetNonce: pkt.packetNonce, outputSha256Hex: computeReferenceTileOutputDigestHex(pkt, secret), computeMs: 12 }));
}

function buildTrustedConsensus(partition: ToonMeshTilePartitionResult, secret = TEST_VERIFIER_SECRET, verifierPeerId = "peer-verifier-2"): readonly PeerSpotCheckConsensusItem[] {
  const spotSet = new Set(partition.spotCheckPacketNonces);
  return partition.publicPackets
    .filter((pkt) => spotSet.has(pkt.packetNonce))
    .map((pkt) => ({ peerId: verifierPeerId, packetNonce: pkt.packetNonce, outputSha256Hex: computeReferenceTileOutputDigestHex(pkt, secret) }));
}

function makeEnvelopeBase(room: CutLockDoRoomState, seq: number, senderId: string, sentAtMs = BASE_NOW_MS) {
  return { protocol: REALTIME_CUTLOCK_PROTOCOL_VERSION, host: REALTIME_CUTLOCK_HOST, workId: room.workId, roomId: room.roomId, roomKey: room.roomKey, episodeId: room.leaseState.episodeId, senderId, seq, sentAtMs };
}

describe("1. ToonMesh 제로-리크 3-Tier 라우터", () => {
  it("미공개 연재 원고의 공용 P2P 요청을 무조건 차단하고 Tier 1 로컬로 우회한다", () => {
    const decision = classifyAndGuardWorkloadForToonMesh(
      makeWorkload({ classification: "unpublished-manuscript", requestedTier: "tier2-community-p2p-split-tile", hasPrivateHomeFarm: false }),
    );
    expect(decision.effectiveTier).toBe("tier1-private-home-farm");
    expect(decision.executionTarget).toBe("local-webgpu-wasm64");
    expect(decision.wasBlockedPublicP2p).toBe(true);
    expect(decision.wasReroutedForPrivacy).toBe(true);
    expect(decision.securityPolicyCode).toBe("PRIVACY_LOCKED_LOCAL");
    expect(decision.rationaleKo).toContain("미공개 연재 원고");
  });

  it("작가 개인 화풍 LoRA의 공용 P2P 요청을 차단하고 개인 홈팜(Tier 1)으로 우회한다", () => {
    const decision = classifyAndGuardWorkloadForToonMesh(
      makeWorkload({ classification: "private-artist-lora", requestedTier: "tier2-community-p2p-split-tile", hasPrivateHomeFarm: true }),
    );
    expect(decision.effectiveTier).toBe("tier1-private-home-farm");
    expect(decision.executionTarget).toBe("private-home-farm");
    expect(decision.wasBlockedPublicP2p).toBe(true);
    expect(decision.wasReroutedForPrivacy).toBe(true);
  });

  it("개인 작업 컷(personal-cut)도 공용 P2P 전송을 차단한다", () => {
    const decision = classifyAndGuardWorkloadForToonMesh(
      makeWorkload({ classification: "personal-cut", requestedTier: "tier2-community-p2p-split-tile" }),
    );
    expect(decision.effectiveTier).toBe("tier1-private-home-farm");
    expect(decision.wasBlockedPublicP2p).toBe(true);
  });

  it("미공개 원고는 Tier 3 옵트인 플래그가 true여도 외부 버스트로 보내지 않는다", () => {
    const decision = classifyAndGuardWorkloadForToonMesh(
      makeWorkload({ classification: "unpublished-manuscript", requestedTier: "tier3-onpod-burst-optin", onpodBurstOptIn: true }),
    );
    expect(decision.effectiveTier).toBe("tier1-private-home-farm");
    expect(decision.wasReroutedForPrivacy).toBe(true);
    expect(decision.wasBlockedUnoptedBurst).toBe(true);
  });

  it("공개 CC0 스토어 에셋 베이크는 Tier 2 커뮤니티 P2P에 허용하고 메타데이터 제거를 요구한다", () => {
    const decision = classifyAndGuardWorkloadForToonMesh(
      makeWorkload({ classification: "public-cc0-asset-bake", requestedTier: "tier2-community-p2p-split-tile" }),
    );
    expect(decision.effectiveTier).toBe("tier2-community-p2p-split-tile");
    expect(decision.executionTarget).toBe("community-p2p-mesh");
    expect(decision.wasBlockedPublicP2p).toBe(false);
    expect(decision.metadataStripRequired).toBe(true);
  });

  it("공개 회차 현지화·숏폼 변환은 Tier 2 커뮤니티 P2P에 배정할 수 있다", () => {
    const loc = classifyAndGuardWorkloadForToonMesh(makeWorkload({ classification: "published-episode-localization" }));
    const shorts = classifyAndGuardWorkloadForToonMesh(makeWorkload({ classification: "published-episode-shorts" }));
    expect(loc.effectiveTier).toBe("tier2-community-p2p-split-tile");
    expect(shorts.effectiveTier).toBe("tier2-community-p2p-split-tile");
  });

  it("익명 분할 타일 필터는 Tier 2 커뮤니티 P2P를 허용한다", () => {
    const decision = classifyAndGuardWorkloadForToonMesh(makeWorkload({ classification: "anonymized-split-tile-filter" }));
    expect(decision.effectiveTier).toBe("tier2-community-p2p-split-tile");
    expect(decision.securityPolicyCode).toBe("COMMUNITY_SPLIT_TILE_ALLOWED");
  });

  it("Tier 3 OnPod 버스트는 옵트인이 꺼져 있거나 미지정이면 기본 차단해 크레딧을 보호한다", () => {
    const omitted = classifyAndGuardWorkloadForToonMesh(makeWorkload({ requestedTier: "tier3-onpod-burst-optin" }));
    const explicitFalse = classifyAndGuardWorkloadForToonMesh(makeWorkload({ requestedTier: "tier3-onpod-burst-optin", onpodBurstOptIn: false }));
    expect(omitted.effectiveTier).toBe("tier1-private-home-farm");
    expect(omitted.wasBlockedUnoptedBurst).toBe(true);
    expect(explicitFalse.effectiveTier).toBe("tier1-private-home-farm");
    expect(explicitFalse.securityPolicyCode).toBe("UNOPTED_BURST_GUARDED");
  });

  it("공개 작업에 명시적 옵트인(onpodBurstOptIn: true)을 켜면 Tier 3 OnPod 버스트를 허용한다", () => {
    const decision = classifyAndGuardWorkloadForToonMesh(
      makeWorkload({ classification: "public-cc0-asset-bake", requestedTier: "tier3-onpod-burst-optin", onpodBurstOptIn: true }),
    );
    expect(decision.effectiveTier).toBe("tier3-onpod-burst-optin");
    expect(decision.executionTarget).toBe("onpod-burst");
    expect(decision.securityPolicyCode).toBe("ONPOD_BURST_OPTED_IN");
  });
});

describe("2. 워커 기기 안전 게이트(배터리·Wi-Fi·발열·옵트인)", () => {
  it("참여 동의(optInConsent)가 꺼져 있으면 데스크톱도 차단한다", () => {
    const res = evaluateWorkerNodeEligibility(makeTelemetry({ optInConsent: false }));
    expect(res.eligible).toBe(false);
    expect(res.blockReasons).toContain("opt-in-consent-missing");
    expect(res.computeBackend).toBe("none");
  });

  it("기기 비유휴 상태(isIdle: false)에서는 품앗이 연산을 즉시 중지한다", () => {
    const res = evaluateWorkerNodeEligibility(makeTelemetry({ isIdle: false }));
    expect(res.eligible).toBe(false);
    expect(res.blockReasons).toContain("device-not-idle");
  });

  it("데스크톱 유휴 + 동의 + 정상 발열 + WebGPU 조합은 최대 8타일을 허용한다", () => {
    const res = evaluateWorkerNodeEligibility(makeTelemetry());
    expect(res.eligible).toBe(true);
    expect(res.computeBackend).toBe("webgpu");
    expect(res.maxConcurrentTiles).toBe(8);
  });

  it("데스크톱 fair·serious 발열은 동시 타일 수를 단계적으로 낮춰 허용한다", () => {
    const fair = evaluateWorkerNodeEligibility(makeTelemetry({ thermalState: "fair" }));
    const serious = evaluateWorkerNodeEligibility(makeTelemetry({ thermalState: "serious" }));
    expect(fair.eligible).toBe(true);
    expect(fair.maxConcurrentTiles).toBe(6);
    expect(serious.eligible).toBe(true);
    expect(serious.maxConcurrentTiles).toBe(4);
  });

  it("데스크톱 발열이 critical이면 품앗이를 차단한다", () => {
    const res = evaluateWorkerNodeEligibility(makeTelemetry({ thermalState: "critical" }));
    expect(res.eligible).toBe(false);
    expect(res.blockReasons).toContain("thermal-critical");
  });

  it("WebGPU가 없는 데스크톱은 WASM64 CPU 백엔드로 폴백한다", () => {
    const res = evaluateWorkerNodeEligibility(makeTelemetry({ hasWebGpu: false }));
    expect(res.eligible).toBe(true);
    expect(res.computeBackend).toBe("wasm64-cpu");
    expect(res.maxConcurrentTiles).toBe(4);
  });

  it("모바일은 충전·Wi-Fi·배터리 80% 이상·정상 발열·유휴·동의를 모두 충족해야 허용한다", () => {
    const res = evaluateWorkerNodeEligibility(
      makeTelemetry({ kind: "mobile", isCharging: true, isWifi: true, batteryPercent: 80, thermalState: "nominal", isIdle: true, optInConsent: true }),
    );
    expect(res.eligible).toBe(true);
    expect(res.maxConcurrentTiles).toBe(2);
  });

  it("모바일 미충전, 셀룰러(Wi-Fi 꺼짐), 배터리 79% 조건을 각각 차단한다", () => {
    expect(evaluateWorkerNodeEligibility(makeTelemetry({ kind: "mobile", isCharging: false, batteryPercent: 95 })).blockReasons).toContain("mobile-not-charging");
    expect(evaluateWorkerNodeEligibility(makeTelemetry({ kind: "mobile", isWifi: false, batteryPercent: 95 })).blockReasons).toContain("mobile-not-wifi");
    expect(evaluateWorkerNodeEligibility(makeTelemetry({ kind: "mobile", batteryPercent: 79 })).blockReasons).toContain("mobile-battery-below-80");
  });

  it("모바일 발열이 fair/serious이면 차단하고 복합 위반 사유를 모두 반환한다", () => {
    const res = evaluateWorkerNodeEligibility(
      makeTelemetry({ kind: "mobile", isCharging: false, isWifi: false, batteryPercent: 52, thermalState: "fair" }),
    );
    expect(res.eligible).toBe(false);
    expect(res.blockReasons).toEqual(["mobile-not-charging", "mobile-not-wifi", "mobile-battery-below-80", "mobile-thermal-not-nominal"]);
  });
});

describe("3. 익명 256×256 분할 타일 패킷 & 비공개 카나리 주입", () => {
  it("전송 패킷에서 회차 ID·작가 ID·컷 ID·컷 좌표를 완전 제거한다", () => {
    const partition = makePartition({ episodeId: "secret-ep-999", authorId: "secret-author-kim", cutIds: ["CUT-TOP-SECRET"] });
    expect(partition.strippedMetadataFields).toEqual(["cutCoordinates", "episodeId", "authorId", "cutIds"]);
    const serialized = JSON.stringify(partition.publicPackets);
    expect(serialized).not.toContain("secret-ep-999");
    expect(serialized).not.toContain("secret-author-kim");
    expect(serialized).not.toContain("CUT-TOP-SECRET");
    expect(serialized).not.toContain("isCanary");
    expect(serialized).not.toContain(TEST_VERIFIER_SECRET);
  });

  it("작은·중간·큰 그리드 모두에서 배치의 10% 이상(최소 1장) 카나리 타일을 주입한다", () => {
    const parts = [
      makePartition({ widthPx: 256, heightPx: 256 }),
      makePartition({ widthPx: 1024, heightPx: 768 }),
      makePartition({ widthPx: 2560, heightPx: 1024 }),
    ];
    for (const part of parts) {
      expect(part.canaryTileCount).toBeGreaterThanOrEqual(1);
      expect(part.privateCanaryAnswers).toHaveLength(part.canaryTileCount);
      expect(part.canaryTileCount / part.publicPackets.length).toBeGreaterThanOrEqual(0.1);
    }
  });

  it("전송 패킷만으로 카나리 여부를 구분할 수 없도록 동일 스키마로 섞어 배치한다", () => {
    const partition = makePartition({ widthPx: 1024, heightPx: 768 });
    const canaryNonces = new Set(partition.privateCanaryAnswers.map((s) => s.packetNonce));
    for (let i = 0; i < partition.publicPackets.length; i += 1) {
      const pkt = partition.publicPackets[i];
      expect(pkt.tileIndex).toBe(i);
      expect(pkt.packetNonce.startsWith("tm-")).toBe(true);
      expect(pkt.tileWidthPx).toBe(256);
      expect(pkt.tileHeightPx).toBe(256);
      expect(Object.keys(pkt).sort()).toEqual(["filterKernelId", "inputPayloadHex", "packetNonce", "tileHeightPx", "tileIndex", "tileWidthPx"]);
    }
    expect(canaryNonces.size).toBe(partition.canaryTileCount);
  });

  it("명시 seedOverride가 같으면 결정론적 패킷을, 다르면 다른 난스를 생성한다", () => {
    const a = makePartition({}, "same-seed");
    const b = makePartition({}, "same-seed");
    const c = makePartition({}, "other-seed");
    expect(a.publicPackets).toEqual(b.publicPackets);
    expect(a.privateCanaryAnswers).toEqual(b.privateCanaryAnswers);
    expect(a.publicPackets[0]?.packetNonce).not.toBe(c.publicPackets[0]?.packetNonce);
  });

  it("미공개 원고가 분할기에 들어오면 Tier 1로 우회하고 publicPackets를 빈 배열로 차단한다", () => {
    const partition = makePartition({ classification: "unpublished-manuscript", requestedTier: "tier2-community-p2p-split-tile" });
    expect(partition.effectiveTier).toBe("tier1-private-home-farm");
    expect(partition.routingDecision.wasBlockedPublicP2p).toBe(true);
    expect(partition.publicPackets).toHaveLength(0);
    expect(partition.privateCanaryAnswers).toHaveLength(0);
  });
});

describe("4. 순수 ES2017 FIPS 180-4 SHA-256 표준 벡터 및 해시 체인 검증", () => {
  it("빈 문자열('')의 공식 FIPS 180-4 SHA-256 벡터와 일치한다", () => {
    expect(sha256ToonMeshHex("")).toBe("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
  });

  it("'abc' 및 448비트 멀티블록 공식 SHA-256 벡터와 일치한다", () => {
    expect(sha256ToonMeshHex("abc")).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
    expect(sha256ToonMeshHex("abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq")).toBe(
      "248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1",
    );
  });

  it("한글 UTF-8과 키 순서가 다른 객체의 정규 JSON 해시를 결정론적으로 산출한다", () => {
    const h1 = sha256ToonMeshHex(canonicalizeToonMeshJson({ b: 2, a: "웹툰원고" }));
    const h2 = sha256ToonMeshHex(canonicalizeToonMeshJson({ a: "웹툰원고", b: 2 }));
    expect(h1).toBe(h2);
    expect(h1).toHaveLength(64);
  });

  it("크레딧 원장 영수증이 하나라도 변조되면 해시 체인 검증이 실패한다", () => {
    const redeemed = redeemStudioComputeCredits(createStudioCreditLedgerState({ "peer-a": 40 }), {
      accountId: "peer-a",
      itemId: "gift-brush-ink-pro",
      timestampMs: BASE_NOW_MS,
    });
    expect(verifyCreditLedgerHashChain(redeemed.state).valid).toBe(true);
    const tampered = verifyCreditLedgerHashChain({
      ...redeemed.state,
      entries: redeemed.state.entries.map((entry) => ({ ...entry, deltaCredits: -1 })),
    });
    expect(tampered.valid).toBe(false);
    expect(tampered.brokenAtSeq).toBe(1);
  });
});

describe("5. 카나리 검증 · 비잔틴 슬래싱/격리 · 비현금성 스튜디오 크레딧 원장", () => {
  it("정직한 배치와 독립 스폿체크 합의를 통과해 비현금성 크레딧을 정산한다", () => {
    const partition = makePartition({ widthPx: 768, heightPx: 512 });
    const res = verifyP2pTileSubmissionAndSettleCredits(
      createStudioCreditLedgerState(),
      partition,
      { submissionId: "sub-honest-1", batchId: partition.batchId, peerId: "peer-honest", submittedAtMs: BASE_NOW_MS, results: buildHonestResults(partition) },
      { trustedPeerConsensusResults: buildTrustedConsensus(partition) },
    );
    const expectedCredits = partition.realTileCount * CREDITS_PER_VERIFIED_REAL_TILE + partition.canaryTileCount * CREDITS_PER_VERIFIED_CANARY_TILE;
    expect(res.accepted).toBe(true);
    expect(res.creditsAwarded).toBe(expectedCredits);
    expect(res.isCashRedeemable).toBe(false);
    expect(res.isCryptoToken).toBe(false);
    expect(res.receipt?.isCashRedeemable).toBe(false);
    expect(res.receipt?.isCryptoToken).toBe(false);
    expect(res.state.balancesByAccount["peer-honest"]).toBe(expectedCredits);
    expect(verifyCreditLedgerHashChain(res.state).valid).toBe(true);
  });

  it("카나리 타일 다이제스트가 위변조되면 보상 0 처리 및 평판을 삭감한다", () => {
    const partition = makePartition();
    const targetCanary = partition.privateCanaryAnswers[0].packetNonce;
    const tampered = buildHonestResults(partition).map((item) =>
      item.packetNonce === targetCanary ? { ...item, outputSha256Hex: "f".repeat(64) } : item,
    );
    const res = verifyP2pTileSubmissionAndSettleCredits(
      createStudioCreditLedgerState(),
      partition,
      { submissionId: "sub-cheat-1", batchId: partition.batchId, peerId: "peer-cheater", submittedAtMs: BASE_NOW_MS, results: tampered },
      { trustedPeerConsensusResults: buildTrustedConsensus(partition) },
    );
    expect(res.accepted).toBe(false);
    expect(res.rejectionReason).toBe("batch-verification-failed");
    expect(res.creditsAwarded).toBe(0);
    expect(res.peerReputationAfter.reputation).toBeCloseTo(0.5, 3);
    expect(res.peerReputationAfter.banned).toBe(false);
    expect(verifyCreditLedgerHashChain(res.state).valid).toBe(true);
  });

  it("카나리 타일을 누락한 제출도 즉시 거부하고 평판을 삭감한다", () => {
    const partition = makePartition();
    const targetCanary = partition.privateCanaryAnswers[0].packetNonce;
    const res = verifyP2pTileSubmissionAndSettleCredits(
      createStudioCreditLedgerState(),
      partition,
      { submissionId: "sub-missing-canary", batchId: partition.batchId, peerId: "peer-skip", submittedAtMs: BASE_NOW_MS, results: buildHonestResults(partition).filter((r) => r.packetNonce !== targetCanary) },
      { trustedPeerConsensusResults: buildTrustedConsensus(partition) },
    );
    expect(res.accepted).toBe(false);
    expect(res.rejectionReason).toBe("batch-verification-failed");
    expect(res.creditsAwarded).toBe(0);
  });

  it("반복 부정 피어는 평판 0.4 미만으로 떨어져 영구 격리(banned: true)되고 후속 제출도 차단된다", () => {
    const partition = makePartition();
    const targetCanary = partition.privateCanaryAnswers[0].packetNonce;
    const tampered = buildHonestResults(partition).map((item) =>
      item.packetNonce === targetCanary ? { ...item, outputSha256Hex: "0".repeat(64) } : item,
    );
    const first = verifyP2pTileSubmissionAndSettleCredits(
      createStudioCreditLedgerState(),
      partition,
      { submissionId: "sub-c1", batchId: partition.batchId, peerId: "peer-repeat", submittedAtMs: BASE_NOW_MS, results: tampered },
      { trustedPeerConsensusResults: buildTrustedConsensus(partition) },
    );
    const second = verifyP2pTileSubmissionAndSettleCredits(
      first.state,
      partition,
      { submissionId: "sub-c2", batchId: partition.batchId, peerId: "peer-repeat", submittedAtMs: BASE_NOW_MS + 1000, results: tampered },
      { trustedPeerConsensusResults: buildTrustedConsensus(partition) },
    );
    expect(second.peerReputationAfter.reputation).toBeLessThan(0.4);
    expect(second.peerReputationAfter.banned).toBe(true);

    const thirdHonest = verifyP2pTileSubmissionAndSettleCredits(
      second.state,
      partition,
      { submissionId: "sub-c3-honest", batchId: partition.batchId, peerId: "peer-repeat", submittedAtMs: BASE_NOW_MS + 2000, results: buildHonestResults(partition) },
      { trustedPeerConsensusResults: buildTrustedConsensus(partition) },
    );
    expect(thirdHonest.accepted).toBe(false);
    expect(thirdHonest.rejectionReason).toBe("peer-banned");
    expect(thirdHonest.creditsAwarded).toBe(0);
  });

  it("독립 피어 스폿체크 타일 합의가 불일치하면 보상 0 처리 및 평판을 삭감한다", () => {
    const partition = makePartition();
    const mismatchConsensus = buildTrustedConsensus(partition).map((item, idx) =>
      idx === 0 ? { ...item, outputSha256Hex: "a".repeat(64) } : item,
    );
    const res = verifyP2pTileSubmissionAndSettleCredits(
      createStudioCreditLedgerState(),
      partition,
      { submissionId: "sub-spot-fail", batchId: partition.batchId, peerId: "peer-spot", submittedAtMs: BASE_NOW_MS, results: buildHonestResults(partition) },
      { trustedPeerConsensusResults: mismatchConsensus },
    );
    expect(res.accepted).toBe(false);
    expect(res.rejectionReason).toBe("batch-verification-failed");
    expect(res.creditsAwarded).toBe(0);
    expect(res.peerReputationAfter.reputation).toBeCloseTo(0.5, 3);
  });

  it("일반 타일이 누락된 불완전 배치도 동일한 오라클 차단 코드로 정산을 거부한다", () => {
    const partition = makePartition();
    const realNonce = partition.spotCheckPacketNonces[0];
    const res = verifyP2pTileSubmissionAndSettleCredits(
      createStudioCreditLedgerState(),
      partition,
      { submissionId: "sub-incomplete", batchId: partition.batchId, peerId: "peer-inc", submittedAtMs: BASE_NOW_MS, results: buildHonestResults(partition).filter((r) => r.packetNonce !== realNonce) },
      { trustedPeerConsensusResults: buildTrustedConsensus(partition) },
    );
    expect(res.accepted).toBe(false);
    expect(res.rejectionReason).toBe("batch-verification-failed");
    expect(res.creditsAwarded).toBe(0);
  });

  it("적립한 크레딧을 정본 카탈로그 항목(3D 에셋·Pro 7일권)으로 교환한다", () => {
    const r1 = redeemStudioComputeCredits(createStudioCreditLedgerState({ "artist-1": 100 }), {
      accountId: "artist-1", itemId: "gift-store-3d-street-pack", timestampMs: BASE_NOW_MS,
    });
    const r2 = redeemStudioComputeCredits(r1.state, {
      accountId: "artist-1", itemId: "gift-pro-days-7", timestampMs: BASE_NOW_MS + 1000,
    });
    expect(r1.ok).toBe(true);
    expect(r2.ok).toBe(true);
    expect(r2.balanceAfter).toBe(36);
    expect(r2.isCashRedeemable).toBe(false);
    expect(r2.isCryptoToken).toBe(false);
    expect(verifyCreditLedgerHashChain(r2.state).valid).toBe(true);
  });

  it("크레딧 잔액 부족이나 미등록 항목 요청은 원장을 변경하지 않고 거부한다", () => {
    const ledger = createStudioCreditLedgerState({ "artist-low": 10 });
    const insufficient = redeemStudioComputeCredits(ledger, { accountId: "artist-low", itemId: "gift-brush-ink-pro", timestampMs: BASE_NOW_MS });
    const unknown = redeemStudioComputeCredits(ledger, { accountId: "artist-low", itemId: "gift-does-not-exist", timestampMs: BASE_NOW_MS });
    expect(insufficient.ok).toBe(false);
    expect(insufficient.reason).toBe("insufficient-balance");
    expect(insufficient.balanceAfter).toBe(10);
    expect(unknown.ok).toBe(false);
    expect(unknown.reason).toBe("unknown-item");
  });
});

describe("6. Cloudflare Durable Objects(realtime.toonstudio.cloud) Wave 164 컷-락 브리지", () => {
  it("실제 realtime.toonstudio.cloud URL과 roomKey를 생성하고 봉투 인코딩·디코딩 왕복이 일치한다", () => {
    const room = createSampleCutLockDoRoomState(BASE_NOW_MS);
    expect(buildRealtimeCutLockWebSocketUrl("work-1", "room-a")).toBe("wss://realtime.toonstudio.cloud/v1/rooms/work-1/room-a");
    expect(makeCutLockDoRoomKey("work-1", "room-a")).toBe("work:work-1:room:room-a");

    const env: CutLockDoEnvelope = {
      ...makeEnvelopeBase(room, 1, "asst-seoyeon"),
      kind: "acquire-lease",
      payload: { cutId: "C03", stage: "line-art", assistantId: "asst-seoyeon", nowMs: BASE_NOW_MS },
    };
    const decoded = decodeCutLockDoEnvelope(encodeCutLockDoEnvelope(env));
    expect(decoded.ok).toBe(true);
    if (decoded.ok) expect(decoded.envelope).toEqual(env);
  });

  it("손상된 JSON, 16KiB 초과 프레임, 바이너리 필드, 타 룸 메시지를 Fail-Closed 차단한다", () => {
    const room = createSampleCutLockDoRoomState(BASE_NOW_MS);
    expect(decodeCutLockDoEnvelope("{broken json").ok).toBe(false);
    expect(decodeCutLockDoEnvelope("x".repeat(REALTIME_CUTLOCK_MAX_FRAME_BYTES + 10)).ok).toBe(false);

    const binaryDecoded = decodeCutLockDoEnvelope(
      JSON.stringify({ ...makeEnvelopeBase(room, 1, "asst-doyun"), kind: "sync-snapshot", payload: { nowMs: BASE_NOW_MS, pixelBytes: "AAAA" } }),
    );
    expect(binaryDecoded.ok).toBe(false);
    if (!binaryDecoded.ok) expect(binaryDecoded.errorCode).toBe("binary-media-forbidden");

    const wrongRoom = processCutLockRoomEnvelope(
      room,
      { ...makeEnvelopeBase(room, 2, "asst-doyun"), workId: "other-work", roomKey: "work:other-work:room:studio-ep-042", kind: "sync-snapshot", payload: { nowMs: BASE_NOW_MS } },
      { serverNowMs: BASE_NOW_MS },
    );
    expect(wrongRoom.ok).toBe(false);
    expect(wrongRoom.errorCode).toBe("room-mismatch");
  });

  it("Durable Objects 봉투로 컷-락 획득·연장·반납을 수행하고 브로드캐스트와 번다운을 반환한다", () => {
    const room0 = createSampleCutLockDoRoomState(BASE_NOW_MS);
    const acq = processCutLockRoomEnvelope(
      room0,
      encodeCutLockDoEnvelope({ ...makeEnvelopeBase(room0, 1, "asst-seoyeon"), kind: "acquire-lease", payload: { cutId: "C03", stage: "line-art", assistantId: "asst-seoyeon", nowMs: BASE_NOW_MS } }),
      { serverNowMs: BASE_NOW_MS, sessionAssistantId: "asst-seoyeon" },
    );
    const token = acq.holderFencingToken ?? 0;
    expect(acq.ok).toBe(true);
    expect(token).toBeGreaterThan(4);
    expect(acq.broadcastEnvelope?.activeLeaseCount).toBe(5);

    const ren = processCutLockRoomEnvelope(
      acq.roomState,
      { ...makeEnvelopeBase(acq.roomState, 2, "asst-seoyeon", BASE_NOW_MS + 60_000), kind: "renew-lease", payload: { cutId: "C03", stage: "line-art", assistantId: "asst-seoyeon", fencingToken: token, nowMs: BASE_NOW_MS + 60_000 } },
      { serverNowMs: BASE_NOW_MS + 60_000, sessionAssistantId: "asst-seoyeon" },
    );
    expect(ren.ok).toBe(true);

    const rel = processCutLockRoomEnvelope(
      ren.roomState,
      { ...makeEnvelopeBase(ren.roomState, 3, "asst-seoyeon", BASE_NOW_MS + 120_000), kind: "release-lease", payload: { cutId: "C03", stage: "line-art", assistantId: "asst-seoyeon", fencingToken: token, nowMs: BASE_NOW_MS + 120_000 } },
      { serverNowMs: BASE_NOW_MS + 120_000, sessionAssistantId: "asst-seoyeon" },
    );
    expect(rel.ok).toBe(true);
    expect(rel.broadcastEnvelope?.activeLeaseCount).toBe(4);
  });

  it("만료 리스를 회수하고 새 리스 발급 시 단조 증가한 펜싱 토큰을 부여한다", () => {
    const room0 = createSampleCutLockDoRoomState(BASE_NOW_MS);
    const futureMs = BASE_NOW_MS + 40 * 60 * 1000;
    const reclaimed = processCutLockRoomEnvelope(
      room0,
      { ...makeEnvelopeBase(room0, 1, "coordinator", futureMs), kind: "reclaim-expired", payload: { nowMs: futureMs } },
      { serverNowMs: futureMs },
    );
    expect(reclaimed.ok).toBe(true);
    expect(reclaimed.reclaimResult?.reclaimedCount).toBe(4);

    const reacquired = processCutLockRoomEnvelope(
      reclaimed.roomState,
      { ...makeEnvelopeBase(reclaimed.roomState, 2, "asst-seoyeon", futureMs + 1000), kind: "acquire-lease", payload: { cutId: "C02", stage: "line-art", assistantId: "asst-seoyeon", nowMs: futureMs + 1000 } },
      { serverNowMs: futureMs + 1000, sessionAssistantId: "asst-seoyeon" },
    );
    expect(reacquired.ok).toBe(true);
    expect(reacquired.holderFencingToken).toBe(5);
  });

  it("구버전 펜싱 토큰 좀비 패치는 Fail-Closed로 차단하고 룸 상태를 오염시키지 않는다", () => {
    const room0 = createSampleCutLockDoRoomState(BASE_NOW_MS);
    const res = processCutLockRoomEnvelope(
      room0,
      {
        ...makeEnvelopeBase(room0, 1, "asst-doyun"),
        kind: "merge-patches",
        payload: {
          nowMs: BASE_NOW_MS,
          patches: [
            {
              patchId: "zombie-01", cutId: "C02", stage: "line-art", authorId: "asst-doyun", fencingToken: 1, baseRevision: 0,
              submittedAtMs: BASE_NOW_MS, opKind: "stroke-batch", layerPath: "cuts/C02/line-art/zombie.layer",
              payloadDigestHex: "11".repeat(32), progressDeltaHours: 2, summaryKo: "구토큰 좀비 패치",
            },
          ],
        },
      },
      { serverNowMs: BASE_NOW_MS, sessionAssistantId: "asst-doyun" },
    );
    expect(res.ok).toBe(false);
    expect(res.errorCode).toBe("stale-fencing-token");
    expect(res.mergeResult?.staleTokenRejectionCount).toBe(1);
    expect(res.roomState.stateSha256Hex).toBe(room0.stateSha256Hex);
  });

  it("서로 다른 컷·공정 병렬 패치는 도착 순서와 무관하게 동일한 병합 해시와 번다운을 산출한다", () => {
    const room0 = createSampleCutLockDoRoomState(BASE_NOW_MS);
    const patchA = {
      patchId: "p-a", cutId: "C01", stage: "shading" as const, authorId: "asst-jihu", fencingToken: 1, baseRevision: 0,
      submittedAtMs: BASE_NOW_MS, opKind: "cel-shading" as const, layerPath: "cuts/C01/shading/a.layer",
      payloadDigestHex: "aa".repeat(32), progressDeltaHours: 1, summaryKo: "명암 A",
    };
    const patchB = {
      patchId: "p-b", cutId: "C02", stage: "line-art" as const, authorId: "asst-doyun", fencingToken: 4, baseRevision: 0,
      submittedAtMs: BASE_NOW_MS + 1000, opKind: "stroke-batch" as const, layerPath: "cuts/C02/line-art/b.layer",
      payloadDigestHex: "bb".repeat(32), progressDeltaHours: 1.5, summaryKo: "선화 B",
    };
    const orderAB = processCutLockRoomEnvelope(
      room0,
      { ...makeEnvelopeBase(room0, 1, "room-merger"), kind: "merge-patches", payload: { nowMs: BASE_NOW_MS + 2000, patches: [patchA, patchB] } },
      { serverNowMs: BASE_NOW_MS + 2000 },
    );
    const orderBA = processCutLockRoomEnvelope(
      room0,
      { ...makeEnvelopeBase(room0, 1, "room-merger"), kind: "merge-patches", payload: { nowMs: BASE_NOW_MS + 2000, patches: [patchB, patchA] } },
      { serverNowMs: BASE_NOW_MS + 2000 },
    );
    const baseline = processCutLockRoomEnvelope(
      room0,
      { ...makeEnvelopeBase(room0, 1, "sync"), kind: "sync-snapshot", payload: { nowMs: BASE_NOW_MS } },
      { serverNowMs: BASE_NOW_MS },
    );
    expect(orderAB.ok).toBe(true);
    expect(orderBA.ok).toBe(true);
    expect(orderAB.mergeResult?.mergeStateSha256Hex).toBe(orderBA.mergeResult?.mergeStateSha256Hex);
    expect(orderAB.roomState.stateSha256Hex).toBe(orderBA.roomState.stateSha256Hex);
    expect(orderAB.burndownReport.remainingEffortHours).toBeLessThan(baseline.burndownReport.remainingEffortHours);
  });
});

describe("7. StudioToonMeshAndCutLockPanel UI 렌더링 및 상호작용", () => {
  it("한국어·영문 모드로 렌더링되고 원시 색상·transition-all·44px 미만 버튼이 없다", () => {
    render(createElement(StudioToonMeshAndCutLockPanel, { locale: "ko" }));
    const panel = screen.getByTestId("studio-toonmesh-cutlock-panel");
    expect(panel.querySelector("h2")?.textContent).toContain("ToonMesh");
    expect(/[가-힣]/u.test(panel.querySelector("h2")?.textContent ?? "")).toBe(true);
    expect(screen.getByTestId("toonmesh-noncash-badge").textContent).toContain("현금 환전 불가");

    const buttons = panel.querySelectorAll("button");
    expect(buttons.length).toBeGreaterThan(8);
    buttons.forEach((btn) => {
      expect(btn.className).toContain("min-h-11");
      expect(btn.className).not.toContain("transition-all");
    });

    cleanup();
    render(createElement(StudioToonMeshAndCutLockPanel, { locale: "en" }));
    const enTitle = screen.getByTestId("studio-toonmesh-cutlock-panel").querySelector("h2")?.textContent ?? "";
    expect(/[가-힣]/u.test(enTitle)).toBe(false);

    const dir = path.dirname(new URL(import.meta.url).pathname);
    const uiSource = fs.readFileSync(path.join(dir, "StudioToonMeshAndCutLockPanel.tsx"), "utf8");
    expect(uiSource).not.toMatch(/#[0-9a-fA-F]{3,8}\b/u);
    expect(uiSource).not.toMatch(/\brgba?\s*\(/u);
    expect(uiSource).not.toMatch(/\bhsla?\s*\(/u);
    expect(uiSource).not.toContain("transition-all");
  });

  it("3-Tier 원고 보안 방패에서 미공개 원고는 Tier 2 요청에도 로컬에 잠기고 공개 CC0는 허용된다", () => {
    render(createElement(StudioToonMeshAndCutLockPanel, { locale: "ko" }));
    const verdict = screen.getByTestId("toonmesh-routing-verdict");
    expect(verdict.getAttribute("data-effective-tier")).toBe("tier1-private-home-farm");
    expect(verdict.getAttribute("data-blocked-public-p2p")).toBe("true");

    fireEvent.click(screen.getByTestId("toonmesh-class-public-cc0-asset-bake"));
    expect(verdict.getAttribute("data-effective-tier")).toBe("tier2-community-p2p-split-tile");
    expect(verdict.getAttribute("data-blocked-public-p2p")).toBe("false");

    fireEvent.click(screen.getByTestId("toonmesh-tier-tier3-onpod-burst-optin"));
    expect(verdict.getAttribute("data-effective-tier")).toBe("tier1-private-home-farm");
    fireEvent.click(screen.getByTestId("toonmesh-burst-optin-toggle"));
    expect(verdict.getAttribute("data-effective-tier")).toBe("tier3-onpod-burst-optin");
  });

  it("유휴 품앗이 옵트인·기기 게이트·카나리 검증 정산·변조 차단·선물 교환이 실시간 반영된다", () => {
    render(createElement(StudioToonMeshAndCutLockPanel, { locale: "ko" }));
    const gate = screen.getByTestId("toonmesh-eligibility-status");
    expect(gate.getAttribute("data-eligible")).toBe("false");

    fireEvent.click(screen.getByTestId("toonmesh-worker-optin-toggle"));
    expect(gate.getAttribute("data-eligible")).toBe("true");
    fireEvent.click(screen.getByTestId("toonmesh-device-mobile-battery-low"));
    expect(gate.getAttribute("data-eligible")).toBe("false");

    expect(screen.getByTestId("toonmesh-credit-balance").textContent).toBe("24 CR");
    fireEvent.click(screen.getByTestId("toonmesh-run-honest-batch"));
    expect(screen.getByTestId("toonmesh-credit-balance").textContent).toBe("37 CR");

    fireEvent.click(screen.getByTestId("toonmesh-run-cheater-batch"));
    expect(screen.getByTestId("toonmesh-credit-balance").textContent).toBe("37 CR");
    expect(screen.getByTestId("toonmesh-ledger-feedback").textContent).toContain("무결성 검증 실패");

    fireEvent.click(screen.getByTestId("toonmesh-redeem-brush-pack"));
    expect(screen.getByTestId("toonmesh-credit-balance").textContent).toBe("21 CR");
  });

  it("Durable Objects 컷-락 협업실 버튼으로 C03 획득·구토큰 좀비 차단·만료 회수가 동작한다", () => {
    render(createElement(StudioToonMeshAndCutLockPanel, { locale: "ko" }));
    expect(screen.getByTestId("toonmesh-do-endpoint").textContent).toContain("wss://realtime.toonstudio.cloud/v1/rooms/");
    expect(screen.getByTestId("toonmesh-active-lease-count").textContent).toBe("4");

    fireEvent.click(screen.getByTestId("toonmesh-do-acquire-c03"));
    expect(screen.getByTestId("toonmesh-active-lease-count").textContent).toBe("5");

    fireEvent.click(screen.getByTestId("toonmesh-do-stale-patch"));
    expect(screen.getByTestId("toonmesh-do-feedback").textContent).toContain("좀비 패치");

    fireEvent.click(screen.getByTestId("toonmesh-do-reclaim-expired"));
    expect(screen.getByTestId("toonmesh-active-lease-count").textContent).toBe("0");
  });
});
