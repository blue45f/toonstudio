// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import {
  DEFAULT_MIN_PSNR_DB,
  DEFAULT_PRE_REGISTRATION_PAYMENT_POLICY,
  StudioIpDealroomStoryFandomPanel,
  aggregateO2oFunnelMetrics,
  allocateKrwLargestRemainder,
  appendVdrWatermarkAuditEntry,
  buildAvailsMatrix,
  constantTimeEqual,
  createPersonaRoyaltyLedger,
  createSampleCoverArtworkRgba,
  createSampleIpDealRoomState,
  createSampleRoyaltyAndEscrowState,
  createSampleStoryAndCanonState,
  createSeasonEscrowCampaign,
  diagnoseEpisodeTensionAndCliche,
  embedInvisibleWatermarkRgba,
  extractAndVerifyInvisibleWatermark,
  generateOptionAgreementDraft,
  hmacSha256Hex,
  issueCanonApprovalToken,
  issueNdaAccessToken,
  lockDealOptionCommitment,
  promoteCanonChangeWithGate,
  recordPersonaUsageSettlement,
  refundUnspentEscrowOnCancellation,
  releaseMilestoneEscrow,
  simulateCanonBlastRadius,
  validateLocalNoTrainPolicy,
  verifyNdaAccessToken,
  verifyO2oPhysicalScan,
  verifyRightsBomReadiness,
  verifyRoyaltyLedgerConservation,
  verifyVdrAuditLogIntegrity,
  type CanonWorldGraph,
} from "./index";

const TEST_SIGNING_SALT = ["unit", "test", "signing", "salt"].join("-");

describe("studio-ip-dealroom-story-and-fandom: B2B IP 딜룸 VDR · 서사/세계관 게이트 · 비가시 O2O 인증 · 로열티/시즌 에스크로", () => {
  afterEach(() => {
    cleanup();
  });

  it("RFC 2104 HMAC-SHA-256 테스트 벡터와 상수 시간 비교를 정확히 수행한다", () => {
    const mac = hmacSha256Hex("key", "The quick brown fox jumps over the lazy dog");
    expect(mac).toBe("f7bc83f430538424b13298e6aa6fb143ef4d59a14946175997479dbc2d1a3cd8");
    expect(constantTimeEqual(mac, mac)).toBe(true);
    expect(constantTimeEqual(mac, `${mac.slice(0, -1)}0`)).toBe(false);
    expect(constantTimeEqual("short", "longer-string")).toBe(false);
  });

  it("B2B IP 딜룸 VDR: Rights BOM 차단, 6×6 Avails 매트릭스, 이중 독점 계약 잠금을 검증한다", () => {
    const seed = createSampleIpDealRoomState();
    const bomOk = verifyRightsBomReadiness(seed.bomAssets);
    expect(bomOk.isDealRoomReady).toBe(true);
    expect(bomOk.clearedAssets).toBe(3);

    // 미검증/비학습 미보증 에셋 1건이라도 있으면 Fail-Closed 차단
    const bomBad = verifyRightsBomReadiness([
      ...seed.bomAssets,
      {
        assetId: "BOM-BAD", title: "미확인 외부 텍스처", category: "brush-texture",
        licenseStatus: "unverified", humanAuthoredRatio: 0.5, aiTrainingOptOut: false, provenanceNote: "미확인",
      },
    ]);
    expect(bomBad.isDealRoomReady).toBe(false);
    expect(bomBad.blockingReasonsKo.length).toBeGreaterThanOrEqual(2);

    const matrix = buildAvailsMatrix({
      workId: seed.workId, bomVerification: bomOk, commitments: seed.commitments, referenceEpochMs: seed.referenceEpochMs,
    });
    expect(matrix.cells).toHaveLength(36);
    expect(matrix.cells.find((c) => c.territory === "KR" && c.medium === "webtoon")?.status).toBe("exclusive-locked");
    expect(matrix.cells.find((c) => c.territory === "KR" && c.medium === "drama")?.status).toBe("available");

    // 겹치는 국가·매체·기간 이중 독점 차단 (KR webtoon 및 GLOBAL webtoon 모두 차단)
    const conflictKr = lockDealOptionCommitment({
      bomVerification: bomOk,
      existingCommitments: seed.commitments,
      proposal: {
        commitmentId: "OPT-DUP-KR", workId: seed.workId, partnerName: "중복 시도사",
        territory: "KR", medium: "webtoon", exclusivity: "exclusive",
        startEpochMs: seed.referenceEpochMs, endEpochMs: seed.referenceEpochMs + 100_000_000, optionFeeKrw: 50_000_000,
      },
    });
    expect(conflictKr.ok).toBe(false);
    if (!conflictKr.ok) expect(conflictKr.reasonCode).toBe("DOUBLE_OPTION_CONFLICT");

    const conflictGlobal = lockDealOptionCommitment({
      bomVerification: bomOk,
      existingCommitments: seed.commitments,
      proposal: {
        commitmentId: "OPT-DUP-GLOBAL", workId: seed.workId, partnerName: "글로벌 중복사",
        territory: "GLOBAL", medium: "print-book", exclusivity: "exclusive",
        startEpochMs: seed.referenceEpochMs, endEpochMs: seed.referenceEpochMs + 100_000_000, optionFeeKrw: 90_000_000,
      },
    });
    expect(conflictGlobal.ok).toBe(false);
    if (!conflictGlobal.ok) expect(conflictGlobal.reasonCode).toBe("DOUBLE_OPTION_CONFLICT");

    // 비충돌 매체(KR drama)는 정상 잠금 + 표준 옵션 계약 초안에 외부 전자서명 경계 명시
    const dramaProposal = {
      commitmentId: "OPT-KR-DRAMA-03", workId: seed.workId, partnerName: "청람 영상 제작사",
      territory: "KR" as const, medium: "drama" as const, exclusivity: "exclusive" as const,
      startEpochMs: seed.referenceEpochMs, endEpochMs: seed.referenceEpochMs + 180 * 86_400_000, optionFeeKrw: 80_000_000,
    };
    const draft = generateOptionAgreementDraft({
      workId: seed.workId, workTitleKo: seed.workTitleKo, rightsHolderName: seed.rightsHolderName,
      proposal: dramaProposal, bomVerification: bomOk, existingCommitments: seed.commitments,
    });
    expect(draft.ok).toBe(true);
    expect(draft.externalEsignRequired).toBe(true);
    expect(draft.legalCounselRequired).toBe(true);
    expect(draft.markdownKo).toContain("외부 공인 전자계약");

    const locked = lockDealOptionCommitment({
      bomVerification: bomOk, existingCommitments: seed.commitments, proposal: dramaProposal,
    });
    expect(locked.ok).toBe(true);
    expect(locked.updatedCommitments).toHaveLength(seed.commitments.length + 1);
  });

  it("NDA 만료 열람 토큰: 변조·만료·유효 시각 전 차단과 워터마크 감사 로그 해시 체인을 검증한다", () => {
    const issuedAtMs = Date.UTC(2026, 3, 1, 0, 0, 0);
    const ttlMs = 3_600_000;
    const { token, payload } = issueNdaAccessToken(
      {
        tokenId: "TOK-1", workId: "IP-01", viewerEmail: "buyer@partner.example", viewerOrg: "글로벌 프로덕션",
        ndaAgreementId: "NDA-001", issuedAtMs, ttlMs, allowedTerritories: ["US"], allowedMedia: ["animation"],
      },
      TEST_SIGNING_SALT,
    );

    const valid = verifyNdaAccessToken(token, TEST_SIGNING_SALT, issuedAtMs + 60_000);
    expect(valid.valid).toBe(true);
    if (valid.valid) expect(valid.watermarkBannerKo).toContain(payload.watermarkCode);

    // 서명 1글자 변조 차단
    const tampered = `${token.slice(0, -1)}${token.endsWith("a") ? "b" : "a"}`;
    const tamperedRes = verifyNdaAccessToken(tampered, TEST_SIGNING_SALT, issuedAtMs + 60_000);
    expect(tamperedRes.valid).toBe(false);
    if (!tamperedRes.valid) expect(tamperedRes.reasonCode).toBe("SIGNATURE_MISMATCH");

    // 만료 시각 초과 차단
    const expiredRes = verifyNdaAccessToken(token, TEST_SIGNING_SALT, issuedAtMs + ttlMs + 1);
    expect(expiredRes.valid).toBe(false);
    if (!expiredRes.valid) expect(expiredRes.reasonCode).toBe("TOKEN_EXPIRED");

    // 발급 이전 시각 차단
    const earlyRes = verifyNdaAccessToken(token, TEST_SIGNING_SALT, issuedAtMs - 120_000);
    expect(earlyRes.valid).toBe(false);
    if (!earlyRes.valid) expect(earlyRes.reasonCode).toBe("TOKEN_NOT_YET_VALID");

    // 해시 체인 감사 로그 무결성 및 변조 탐지
    const log1 = appendVdrWatermarkAuditEntry({
      log: [], payload, action: "view-avails", resourceLabel: "US Avails", timestampMs: issuedAtMs + 10_000,
    });
    const log2 = appendVdrWatermarkAuditEntry({
      log: log1, payload, action: "export-option-draft", resourceLabel: "옵션 초안", timestampMs: issuedAtMs + 20_000,
    });
    expect(verifyVdrAuditLogIntegrity(log2)).toBe(true);
    const corruptedLog = [log2[0], { ...log2[1], resourceLabel: "임의 변조" }];
    expect(verifyVdrAuditLogIntegrity(corruptedLog)).toBe(false);
  });

  it("서사 5막 긴장도·클리셰 진단과 100% 로컬 AI 비학습 보증 차단을 검증한다", () => {
    const sample = createSampleStoryAndCanonState();
    const okDiag = diagnoseEpisodeTensionAndCliche({
      episodeTitle: sample.episodeTitle, privacyPolicy: sample.privacyPolicy, beats: sample.beats,
    });
    expect(okDiag.ok).toBe(true);
    expect(okDiag.privacyVerified).toBe(true);
    expect(okDiag.clicheAlerts.length).toBeGreaterThanOrEqual(2);
    expect(okDiag.curvePoints).toHaveLength(5);

    // AI 비학습 플래그 위반 시 Fail-Closed 차단
    const badPolicy = validateLocalNoTrainPolicy({
      storageScope: "cloud-sync", localOnlyNoTrain: false, externalTrainingOptIn: true, telemetryPayloadExport: true,
    });
    expect(badPolicy.ok).toBe(false);
    expect(badPolicy.violationsKo).toHaveLength(4);

    const blockedDiag = diagnoseEpisodeTensionAndCliche({
      episodeTitle: sample.episodeTitle,
      privacyPolicy: { ...sample.privacyPolicy, localOnlyNoTrain: false },
      beats: sample.beats,
    });
    expect(blockedDiag.ok).toBe(false);
    expect(blockedDiag.privacyVerified).toBe(false);

    // NaN 긴장도 거부
    const nanDiag = diagnoseEpisodeTensionAndCliche({
      episodeTitle: sample.episodeTitle,
      privacyPolicy: sample.privacyPolicy,
      beats: [{ ...sample.beats[0], tensionScore: Number.NaN }],
    });
    expect(nanDiag.ok).toBe(false);
  });

  it("크로스미디어 세계관 순환 그래프 BFS 파급효과와 미승인·위조 정본 승격 차단을 검증한다", () => {
    const sample = createSampleStoryAndCanonState();
    const cyclicGraph: CanonWorldGraph = {
      ...sample.graph,
      edges: [
        ...sample.graph.edges,
        { fromId: "GAME-QUEST-09", toId: "CANON-RULE-ARCHIVE-COST", relationLabelKo: "역참조 순환", severityWeight: 3 },
        { fromId: "VIDEO-TEASER-SHOT12", toId: "WEBTOON-EP14-CUT28", relationLabelKo: "컷 순환 참조", severityWeight: 2 },
      ],
    };

    const sim = simulateCanonBlastRadius(cyclicGraph, sample.proposal);
    expect(sim.ok).toBe(true);
    expect(sim.impactedItems).toHaveLength(4);
    expect(sim.detectedCycles.length).toBeGreaterThanOrEqual(2);
    expect(sim.blastRadiusSeverity).toBe("critical");

    const nowMs = Date.UTC(2026, 4, 1);
    // 1) 승인 토큰 누락 -> 차단
    const noTokenRes = promoteCanonChangeWithGate({
      graph: cyclicGraph, proposal: sample.proposal, approvalToken: null, signingKey: TEST_SIGNING_SALT, nowMs,
    });
    expect(noTokenRes.promoted).toBe(false);
    if (!noTokenRes.promoted) expect(noTokenRes.reasonCode).toBe("MISSING_APPROVAL_TOKEN");

    // 2) 비원작자(editor) 권한 토큰 -> 차단
    const editorToken = issueCanonApprovalToken({
      tokenId: "APPR-ED", proposal: sample.proposal, simulation: sim, approverId: "ed-1",
      approverRole: "editor", approvedAtMs: nowMs, ttlMs: 3_600_000, signingKey: TEST_SIGNING_SALT,
    });
    const unauthRes = promoteCanonChangeWithGate({
      graph: cyclicGraph, proposal: sample.proposal, approvalToken: editorToken, signingKey: TEST_SIGNING_SALT, nowMs,
    });
    expect(unauthRes.promoted).toBe(false);
    if (!unauthRes.promoted) expect(unauthRes.reasonCode).toBe("UNAUTHORIZED_ROLE");

    // 3) 원작자 정상 승인 토큰 -> 정본 승격 성공, 변경값 위조 시 차단
    const ownerToken = issueCanonApprovalToken({
      tokenId: "APPR-OWNER", proposal: sample.proposal, simulation: sim, approverId: "creator-seoyeon",
      approverRole: "creator-owner", approvedAtMs: nowMs, ttlMs: 3_600_000, signingKey: TEST_SIGNING_SALT,
    });
    const tamperedValRes = promoteCanonChangeWithGate({
      graph: cyclicGraph,
      proposal: { ...sample.proposal, afterValue: "임의로 바꾼 값" },
      approvalToken: ownerToken,
      signingKey: TEST_SIGNING_SALT,
      nowMs,
    });
    expect(tamperedValRes.promoted).toBe(false);
    if (!tamperedValRes.promoted) expect(tamperedValRes.reasonCode).toBe("DIGEST_MISMATCH");

    const promotedRes = promoteCanonChangeWithGate({
      graph: cyclicGraph, proposal: sample.proposal, approvalToken: ownerToken, signingKey: TEST_SIGNING_SALT, nowMs,
    });
    expect(promotedRes.promoted).toBe(true);
    if (promotedRes.promoted) {
      expect(promotedRes.promotedNode.revision).toBe(2);
      expect(promotedRes.promotedNode.currentValue).toBe(sample.proposal.afterValue);
    }
  });

  it("비가시 O2O 스테가노그래피: PSNR >= 42 dB, 기준 미달 시 원본 반환, 위변조·리플레이·64MP 차단을 검증한다", () => {
    const artwork = createSampleCoverArtworkRgba(64, 64);
    const embedded = embedInvisibleWatermarkRgba({
      width: 64, height: 64, rgba: artwork, workId: "IP-SILVER-01", editionId: "BOOK-0001", signingKey: TEST_SIGNING_SALT,
    });
    expect(embedded.ok).toBe(true);
    if (!embedded.ok) return;
    expect(embedded.psnrDb).toBeGreaterThanOrEqual(DEFAULT_MIN_PSNR_DB);

    const extracted = extractAndVerifyInvisibleWatermark({
      width: 64, height: 64, rgba: embedded.outputRgba, signingKey: TEST_SIGNING_SALT,
    });
    expect(extracted.authentic).toBe(true);
    if (extracted.authentic) {
      expect(extracted.workId).toBe("IP-SILVER-01");
      expect(extracted.editionId).toBe("BOOK-0001");
      expect(extracted.hmacTagHex).toBe(embedded.hmacTagHex);
    }

    // 극단적 순흑(0,0,0) 버퍼에서도 PSNR >= 42 dB 및 정상 추출 보장
    const solidBlack = new Uint8ClampedArray(64 * 64 * 4);
    for (let i = 3; i < solidBlack.length; i += 4) solidBlack[i] = 255;
    const blackEmbed = embedInvisibleWatermarkRgba({
      width: 64, height: 64, rgba: solidBlack, workId: "IP-DARK", editionId: "ED-01", signingKey: TEST_SIGNING_SALT,
    });
    expect(blackEmbed.ok).toBe(true);
    if (blackEmbed.ok) {
      expect(blackEmbed.psnrDb).toBeGreaterThanOrEqual(42);
      const blackVerify = extractAndVerifyInvisibleWatermark({
        width: 64, height: 64, rgba: blackEmbed.outputRgba, signingKey: TEST_SIGNING_SALT,
      });
      expect(blackVerify.authentic).toBe(true);
    }

    // PSNR 기준(90 dB) 미달 시 Fail-Closed 및 원본 픽셀 100% 보존 반환
    const strictFail = embedInvisibleWatermarkRgba({
      width: 64, height: 64, rgba: artwork, workId: "IP-SILVER-01", editionId: "BOOK-0001",
      signingKey: TEST_SIGNING_SALT, minPsnrDb: 90,
    });
    expect(strictFail.ok).toBe(false);
    if (!strictFail.ok) expect(strictFail.reasonCode).toBe("PSNR_BELOW_THRESHOLD");
    expect(Array.from(strictFail.outputRgba)).toEqual(Array.from(artwork));

    // 64MP 초과 및 NaN 입력 차단
    const hugeRes = embedInvisibleWatermarkRgba({
      width: 9000, height: 9000, rgba: new Uint8ClampedArray(4),
      workId: "IP-X", editionId: "ED-1", signingKey: TEST_SIGNING_SALT,
    });
    expect(hugeRes.ok).toBe(false);
    if (!hugeRes.ok) expect(hugeRes.reasonCode).toBe("IMAGE_TOO_LARGE_64MP");

    const nanRes = embedInvisibleWatermarkRgba({
      width: Number.NaN, height: 64, rgba: artwork, workId: "IP-X", editionId: "ED-1", signingKey: TEST_SIGNING_SALT,
    });
    expect(nanRes.ok).toBe(false);

    // O2O 스캔: 최초 정품 리워드 발급 -> 동일 에디션 중복 스캔 리플레이 차단 -> 위변조 차단 + 유입 집계
    const emptyReg = { claimedEditionKeys: [], scanRecords: [] };
    const scan1 = verifyO2oPhysicalScan({
      registry: emptyReg, width: 64, height: 64, rgba: embedded.outputRgba,
      signingKey: TEST_SIGNING_SALT, channel: "print-book", timestampMs: 1_000,
    });
    expect(scan1.authentic).toBe(true);
    expect(scan1.rewardIssued).toBe(true);
    expect(scan1.rewardStatus).toBe("REWARD_ISSUED");

    const scan2Replay = verifyO2oPhysicalScan({
      registry: scan1.updatedRegistry, width: 64, height: 64, rgba: embedded.outputRgba,
      signingKey: TEST_SIGNING_SALT, channel: "print-book", timestampMs: 2_000,
    });
    expect(scan2Replay.authentic).toBe(true);
    expect(scan2Replay.rewardIssued).toBe(false);
    expect(scan2Replay.rewardStatus).toBe("REPLAY_BLOCKED");

    const tamperedPixels = new Uint8ClampedArray(embedded.outputRgba);
    for (let i = 0; i < 40 * 4; i += 4) tamperedPixels[i + 2] = (tamperedPixels[i + 2] + 90) % 256;
    const scan3Tampered = verifyO2oPhysicalScan({
      registry: scan2Replay.updatedRegistry, width: 64, height: 64, rgba: tamperedPixels,
      signingKey: TEST_SIGNING_SALT, channel: "poster", timestampMs: 3_000,
    });
    expect(scan3Tampered.authentic).toBe(false);
    expect(scan3Tampered.rewardStatus).toBe("REJECTED_COUNTERFEIT");

    const funnel = aggregateO2oFunnelMetrics(scan3Tampered.updatedRegistry);
    expect(funnel.totalScans).toBe(3);
    expect(funnel.authenticScans).toBe(2);
    expect(funnel.rewardsIssued).toBe(1);
    expect(funnel.replayBlocked).toBe(1);
    expect(funnel.counterfeitRejected).toBe(1);
    expect(aggregateO2oFunnelMetrics(emptyReg).authenticityRatePercent).toBe(0);
  });

  it("캐릭터 로열티 정수 KRW 최대 잉여법 1원 보존, 지분/NaN 거부, 시즌 에스크로 해제·환불·결제 비활성 모드를 검증한다", () => {
    const unevenStakeholders = [
      { stakeholderId: "a", displayName: "원작자 A", role: "original-creator" as const, shareBps: 3333 },
      { stakeholderId: "b", displayName: "공동작가 B", role: "co-writer" as const, shareBps: 3333 },
      { stakeholderId: "c", displayName: "운영 C", role: "platform-ops" as const, shareBps: 3334 },
    ];
    for (const gross of [0, 1, 7, 10_003, 999_999, 123_456_789]) {
      const split = allocateKrwLargestRemainder(gross, unevenStakeholders);
      expect(split.ok).toBe(true);
      if (split.ok) {
        expect(split.sumAllocatedKrw).toBe(gross);
        expect(split.allocations.every((a) => Number.isSafeInteger(a.amountKrw))).toBe(true);
      }
    }

    // 음수·소수·NaN·지분 합계 !== 10000 bps 즉시 차단
    expect(allocateKrwLargestRemainder(-100, unevenStakeholders).ok).toBe(false);
    expect(allocateKrwLargestRemainder(100.5, unevenStakeholders).ok).toBe(false);
    expect(allocateKrwLargestRemainder(Number.NaN, unevenStakeholders).ok).toBe(false);
    const badBps = allocateKrwLargestRemainder(10_000, [
      { stakeholderId: "a", displayName: "A", role: "original-creator", shareBps: 6000 },
      { stakeholderId: "b", displayName: "B", role: "platform-ops", shareBps: 3999 },
    ]);
    expect(badBps.ok).toBe(false);
    if (!badBps.ok) expect(badBps.reasonCode).toBe("SHARE_SUM_NOT_10000_BPS");

    // 사업자 등록 전 모드(paymentsEnabled: false) 기본값 및 실결제 모드 요청 차단
    const { ledger } = createSampleRoyaltyAndEscrowState();
    expect(ledger.policy).toEqual(DEFAULT_PRE_REGISTRATION_PAYMENT_POLICY);
    expect(ledger.policy.paymentsEnabled).toBe(false);
    const liveDenied = recordPersonaUsageSettlement({
      ledger,
      requestedMode: "live-pg-adapter",
      event: {
        eventId: "EVT-LIVE-DENY", personaId: "P1", characterName: "강서연",
        usageType: "persona-chat", unitCount: 1, unitPriceKrw: 500, timestampMs: 1_000,
      },
    });
    expect(liveDenied.ok).toBe(false);
    if (!liveDenied.ok) expect(liveDenied.reasonCode).toBe("LIVE_PAYMENT_DISABLED_PRE_REGISTRATION");
    expect(verifyRoyaltyLedgerConservation(ledger).conservedExact).toBe(true);

    // 시즌 에스크로: 순차 완결 검증 게이트 + 비균등 후원금 중단 시 1원 단위 환불 보존
    const customLedger = createPersonaRoyaltyLedger({ workId: "IP-C", stakeholders: unevenStakeholders });
    expect(customLedger.policy.paymentsEnabled).toBe(false);

    const campaign = createSeasonEscrowCampaign({
      campaignId: "ESC-UNEVEN", workId: "IP-SILVER-01", seasonTitleKo: "시즌 1 테스트",
      milestones: [
        { milestoneId: "M1", episodeRangeLabel: "1~4화", requiredEpisodeCount: 4, releaseBps: 3333 },
        { milestoneId: "M2", episodeRangeLabel: "5~8화", requiredEpisodeCount: 8, releaseBps: 6667 },
      ],
      pledges: [
        { pledgeId: "P1", backerId: "f1", backerDisplayName: "후원자 1", amountKrw: 33_333, tierLabel: "T1", creditListed: true },
        { pledgeId: "P2", backerId: "f2", backerDisplayName: "후원자 2", amountKrw: 33_333, tierLabel: "T1", creditListed: true },
        { pledgeId: "P3", backerId: "f3", backerDisplayName: "후원자 3", amountKrw: 33_335, tierLabel: "T2", creditListed: false },
      ],
    });

    // 선행 마일스톤 미통과 시 M2 해제 차단
    const skipRes = releaseMilestoneEscrow({
      campaign, milestoneId: "M2",
      proof: { deliveredEpisodeCount: 8, rightsBomVerified: true, proofHash: "sha256-proof-002", verifiedAtMs: 2_000 },
    });
    expect(skipRes.ok).toBe(false);
    if (!skipRes.ok) expect(skipRes.reasonCode).toBe("PREVIOUS_MILESTONE_INCOMPLETE");

    // 완결 화수 미달 시 M1 해제 차단
    const shortRes = releaseMilestoneEscrow({
      campaign, milestoneId: "M1",
      proof: { deliveredEpisodeCount: 2, rightsBomVerified: true, proofHash: "sha256-proof-001", verifiedAtMs: 2_000 },
    });
    expect(shortRes.ok).toBe(false);
    if (!shortRes.ok) expect(shortRes.reasonCode).toBe("COMPLETION_VERIFICATION_FAILED");

    // M1 정상 해제 후 시즌 중단 -> 미집행 잔액 1원 단위 보존 환불 검증
    const m1Ok = releaseMilestoneEscrow({
      campaign, milestoneId: "M1",
      proof: { deliveredEpisodeCount: 4, rightsBomVerified: true, proofHash: "sha256-proof-001", verifiedAtMs: 2_000 },
    });
    expect(m1Ok.ok).toBe(true);
    const refundRes = refundUnspentEscrowOnCancellation(m1Ok.updatedCampaign);
    expect(refundRes.ok).toBe(true);
    if (refundRes.ok) {
      expect(refundRes.updatedCampaign.totalReleasedKrw + refundRes.updatedCampaign.totalRefundedKrw).toBe(campaign.totalEscrowKrw);
      expect(refundRes.refunds.reduce((sum, r) => sum + r.refundAmountKrw, 0)).toBe(refundRes.unspentEscrowKrw);
    }
  });

  it("Calm Atelier UI 패널: WAI-ARIA 4탭 키보드 포커스 이동·수정자 키 가드·전체 패널 마운트 및 인터랙션을 검증한다", () => {
    render(<StudioIpDealroomStoryFandomPanel localPreviewKey={TEST_SIGNING_SALT} />);
    const tabs = screen.getAllByRole("tab");
    const panels = screen.getAllByRole("tabpanel", { hidden: true });
    expect(tabs).toHaveLength(4);
    expect(panels).toHaveLength(4);
    expect(panels[0].hidden).toBe(false);
    expect(panels[1].hidden).toBe(true);

    // 수정자 키(Alt/Ctrl/Meta)와 함께 누르면 탭 전환 무시
    tabs[0].focus();
    fireEvent.keyDown(tabs[0], { key: "ArrowRight", altKey: true });
    expect(tabs[0].getAttribute("aria-selected")).toBe("true");
    fireEvent.keyDown(tabs[0], { key: "ArrowRight", ctrlKey: true });
    expect(tabs[0].getAttribute("aria-selected")).toBe("true");
    fireEvent.keyDown(tabs[0], { key: "ArrowRight", metaKey: true });
    expect(tabs[0].getAttribute("aria-selected")).toBe("true");

    // ArrowRight -> 2번 탭 이동 및 포커스 검증, End -> 4번 탭, Home -> 1번 탭
    fireEvent.keyDown(tabs[0], { key: "ArrowRight" });
    expect(tabs[1].getAttribute("aria-selected")).toBe("true");
    expect(document.activeElement).toBe(tabs[1]);
    expect(panels[1].hidden).toBe(false);

    fireEvent.keyDown(tabs[1], { key: "End" });
    expect(tabs[3].getAttribute("aria-selected")).toBe("true");
    expect(document.activeElement).toBe(tabs[3]);

    fireEvent.keyDown(tabs[3], { key: "ArrowLeft" });
    expect(tabs[2].getAttribute("aria-selected")).toBe("true");
    expect(document.activeElement).toBe(tabs[2]);

    // 탭 3(비가시 O2O) 삽입 + 정품 스캔 + 리플레이 차단 인터랙션 검증
    fireEvent.click(screen.getByRole("button", { name: "비가시 워터마크 삽입 (64×64 표지)" }));
    expect(screen.getByRole("status").textContent).toContain("PSNR");
    fireEvent.click(screen.getByRole("button", { name: "정품 스캔 & 1회성 리워드 수령" }));
    expect(screen.getByRole("status").textContent).toContain("1회성 팬 리워드");
    fireEvent.click(screen.getByRole("button", { name: "정품 스캔 & 1회성 리워드 수령" }));
    expect(screen.getByRole("status").textContent).toContain("중복 수령을 차단");

    // Home으로 탭 1 복귀
    fireEvent.keyDown(tabs[2], { key: "Home" });
    expect(tabs[0].getAttribute("aria-selected")).toBe("true");
    expect(document.activeElement).toBe(tabs[0]);
  });

  it("UI 패널의 Calm Atelier 클래스·접근성 규율 및 전 탭 인터랙션(이중 잠금·승인 게이트·에스크로 환불)을 검증한다", () => {
    const { container } = render(<StudioIpDealroomStoryFandomPanel localPreviewKey={TEST_SIGNING_SALT} />);
    const html = container.innerHTML;
    expect(html).toContain("#FAF8F3");
    expect(html).toContain("#1F4435");
    expect(html).toContain("forced-colors:focus-visible:outline-[Highlight]");
    expect(html).toContain("motion-reduce:active:scale-100");
    expect(html).toContain("tabular-nums");

    // 탭 1: KR 드라마 신규 옵션 잠금 후 동일 조건 재시도 시 이중 독점 차단
    const lockBtn = screen.getByRole("button", { name: "독점 옵션 잠금 등록" });
    fireEvent.click(lockBtn);
    expect(screen.getByRole("status").textContent).toContain("독점 옵션을 잠금 등록했습니다");
    fireEvent.click(lockBtn);
    expect(screen.getByRole("status").textContent).toContain("이중 독점 잠금 차단");

    // 탭 2: 미승인 정본 차단 -> 창작자 토큰 발급 -> 정본 승격
    const tabs = screen.getAllByRole("tab");
    fireEvent.click(tabs[1]);
    fireEvent.click(screen.getByRole("button", { name: "미승인 정본 승격 시도 (차단 검증)" }));
    expect(screen.getByRole("status").textContent).toContain("차단되었습니다");
    fireEvent.click(screen.getByRole("button", { name: "창작자 승인 토큰 발급" }));
    fireEvent.click(screen.getByRole("button", { name: "승인 토큰 검증 후 정본 승격" }));
    expect(screen.getByRole("status").textContent).toContain("정본(개정 2)으로 승격했습니다");

    // 탭 4: 로열티 원장 기록 + 1단계 마일스톤 해제 + 중단 자동 환불
    fireEvent.click(tabs[3]);
    fireEvent.click(screen.getByRole("button", { name: "사용량 원장 기록 및 1원 단위 분배" }));
    expect(screen.getByRole("status").textContent).toContain("1원 오차 없이 자동 분배");
    fireEvent.click(screen.getByRole("button", { name: "다음 마일스톤 완결 검증 후 정산 해제" }));
    expect(screen.getByRole("status").textContent).toContain("단계 정산이 해제되었습니다");
    fireEvent.click(screen.getByRole("button", { name: "시즌 중단 · 미집행분 후원자 자동 환불 계산" }));
    expect(screen.getByRole("status").textContent).toContain("1원 오차 없이 환불 계산했습니다");
  });
});
