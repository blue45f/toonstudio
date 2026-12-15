// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { allocateProportionalIntegerKrw } from "./krw-largest-remainder-math";
import {
  MAX_CANON_TRAVERSAL_DEPTH,
  StudioIpDealroomStoryFandomPanel,
  allocateKrwLargestRemainder,
  appendVdrWatermarkAuditEntry,
  buildAvailsMatrix,
  buildO2oEditionClaimKey,
  createBusinessRegistrationAttestation,
  createPersonaRoyaltyLedger,
  createSampleCoverArtworkRgba,
  createSampleIpDealRoomState,
  createSampleStoryAndCanonState,
  createSeasonEscrowCampaign,
  deriveDomainSigningKey,
  diagnoseEpisodeTensionAndCliche,
  embedInvisibleWatermarkRgba,
  extractAndVerifyInvisibleWatermark,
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
  type CanonWorldGraph,
  type OptionExclusivity,
  type StoryActId,
} from "./index";

const MASTER_KEY = ["adversarial", "audit", "master", "key"].join("-");
const ATTEST_KEY = ["business", "registration", "attest", "key"].join("-");

describe("studio-ip-dealroom-story-and-fandom: P0·P1·P2 적대적 보안·무결성 회귀 테스트", () => {
  afterEach(() => {
    cleanup();
  });

  it("P0 #1 & P2 #11: untrimmed workId 우회, 비정상 exclusivity, 중복 commitmentId, 반열린 구간 경계를 검증한다", () => {
    const seed = createSampleIpDealRoomState();
    const bomOk = verifyRightsBomReadiness(seed.bomAssets);

    // 1) 앞뒤 공백 workId로 이중 독점 우회 시도 -> 반드시 차단
    const untrimmedBypass = lockDealOptionCommitment({
      bomVerification: bomOk, existingCommitments: seed.commitments,
      proposal: {
        commitmentId: "OPT-BYPASS-SPACE", workId: `  ${seed.workId}  `, partnerName: "우회 시도사",
        territory: "KR", medium: "webtoon", exclusivity: "exclusive",
        startEpochMs: seed.referenceEpochMs, endEpochMs: seed.referenceEpochMs + 86_400_000, optionFeeKrw: 10_000_000,
      },
    });
    expect(untrimmedBypass.ok).toBe(false);
    if (!untrimmedBypass.ok) expect(untrimmedBypass.reasonCode).toBe("DOUBLE_OPTION_CONFLICT");

    // 2) 런타임 비정상 exclusivity, 중복 commitmentId, 비정수 epoch 차단
    const badExcl = lockDealOptionCommitment({
      bomVerification: bomOk, existingCommitments: seed.commitments,
      proposal: {
        commitmentId: "OPT-BAD-EXCL", workId: seed.workId, partnerName: "테스트",
        territory: "US", medium: "game", exclusivity: "semi-exclusive" as OptionExclusivity,
        startEpochMs: seed.referenceEpochMs, endEpochMs: seed.referenceEpochMs + 86_400_000, optionFeeKrw: 1_000,
      },
    });
    expect(badExcl.ok).toBe(false);
    if (!badExcl.ok) expect(badExcl.reasonCode).toBe("INVALID_PROPOSAL_INPUT");

    const dupId = lockDealOptionCommitment({
      bomVerification: bomOk, existingCommitments: seed.commitments,
      proposal: {
        commitmentId: "  OPT-KR-WEBTOON-01  ", workId: seed.workId, partnerName: "중복 ID사",
        territory: "US", medium: "game", exclusivity: "exclusive",
        startEpochMs: seed.referenceEpochMs, endEpochMs: seed.referenceEpochMs + 86_400_000, optionFeeKrw: 1_000,
      },
    });
    expect(dupId.ok).toBe(false);
    if (!dupId.ok) expect(dupId.reasonCode).toBe("DUPLICATE_COMMITMENT_ID");

    const floatEpoch = lockDealOptionCommitment({
      bomVerification: bomOk, existingCommitments: seed.commitments,
      proposal: {
        commitmentId: "OPT-FLOAT", workId: seed.workId, partnerName: "소수시각",
        territory: "US", medium: "game", exclusivity: "exclusive",
        startEpochMs: seed.referenceEpochMs + 0.5, endEpochMs: seed.referenceEpochMs + 86_400_000, optionFeeKrw: 1_000,
      },
    });
    expect(floatEpoch.ok).toBe(false);

    // 3) P2 #11 반열린 구간: 기존 종료 시각과 정확히 맞닿아 시작하는 갱신 계약은 허용 + 미래 계약은 현재 Avails를 잠그지 않음
    const existingKrEnd = seed.commitments[0].endEpochMs;
    const renewal = lockDealOptionCommitment({
      bomVerification: bomOk, existingCommitments: seed.commitments,
      proposal: {
        commitmentId: "OPT-KR-RENEWAL", workId: seed.workId, partnerName: "연장 파트너",
        territory: "KR", medium: "webtoon", exclusivity: "exclusive",
        startEpochMs: existingKrEnd, endEpochMs: existingKrEnd + 365 * 86_400_000, optionFeeKrw: 50_000_000,
      },
    });
    expect(renewal.ok).toBe(true);

    const futureOnlyMatrix = buildAvailsMatrix({
      workId: seed.workId, bomVerification: bomOk,
      commitments: [{
        commitmentId: "OPT-FUTURE", workId: seed.workId, partnerName: "미래 파트너",
        territory: "EU", medium: "drama", exclusivity: "exclusive", status: "option-locked",
        startEpochMs: seed.referenceEpochMs + 10_000_000, endEpochMs: seed.referenceEpochMs + 20_000_000, optionFeeKrw: 1_000,
      }],
      referenceEpochMs: seed.referenceEpochMs,
    });
    expect(futureOnlyMatrix.cells.find((c) => c.territory === "EU" && c.medium === "drama")?.status).toBe("available");
  });

  it("P0 #2 · P1 #7 · P1 #8: 워터마크 복사 공격 차단, 포화 블록 Fail-Closed, minPsnrDb 42dB 우회 방어를 검증한다", () => {
    const genuineArt = createSampleCoverArtworkRgba(64, 64, 0);
    const counterfeitArt = createSampleCoverArtworkRgba(64, 64, 3);

    const embedded = embedInvisibleWatermarkRgba({
      width: 64, height: 64, rgba: genuineArt, workId: "IP-AUTH-01", editionId: "ED-0001", signingKey: MASTER_KEY,
    });
    expect(embedded.ok).toBe(true);
    if (!embedded.ok) return;

    // P0 #2: 정품의 전체 Blue 채널(QIM 페이로드 100%)을 위조 이미지(다른 R/G 시각 콘텐츠)로 복사
    const copiedToCounterfeit = new Uint8ClampedArray(counterfeitArt);
    for (let i = 0; i < copiedToCounterfeit.length; i += 4) {
      copiedToCounterfeit[i + 2] = embedded.outputRgba[i + 2];
    }
    const copyAttackVerify = extractAndVerifyInvisibleWatermark({
      width: 64, height: 64, rgba: copiedToCounterfeit, signingKey: MASTER_KEY,
    });
    expect(copyAttackVerify.authentic).toBe(false);
    if (!copyAttackVerify.authentic) expect(copyAttackVerify.reasonCode).toBe("TAMPERED_OR_INVALID_SIGNATURE");

    // 다른 키로는 순열 자체가 달라 추출 불가
    const wrongKeyVerify = extractAndVerifyInvisibleWatermark({
      width: 64, height: 64, rgba: embedded.outputRgba, signingKey: "different-key",
    });
    expect(wrongKeyVerify.authentic).toBe(false);

    // P1 #7 & P1 #8: 순백(255,255,255) 포화 이미지 + minPsnrDb=0.001 우회 시도 -> 반드시 Fail-Closed 및 원본 보존
    const pureWhite = new Uint8ClampedArray(64 * 64 * 4).fill(255);
    const saturatedRes = embedInvisibleWatermarkRgba({
      width: 64, height: 64, rgba: pureWhite, workId: "IP-W", editionId: "ED-W",
      signingKey: MASTER_KEY, minPsnrDb: 0.001,
    });
    expect(saturatedRes.ok).toBe(false);
    if (!saturatedRes.ok) expect(["PSNR_BELOW_THRESHOLD", "EMBED_VERIFY_FAILED"]).toContain(saturatedRes.reasonCode);
    expect(saturatedRes.outputRgba).toBe(pureWhite);

    // 서버/원장 미등록 에디션 리워드 차단 + 구분자 모호성 없는 정규화 클레임 키
    expect(buildO2oEditionClaimKey("A::B", "C")).not.toBe(buildO2oEditionClaimKey("A", "B::C"));
    const unregScan = verifyO2oPhysicalScan({
      registry: {
        claimAuthorityMode: "server-ledger-required",
        authorizedEditionCodes: { [buildO2oEditionClaimKey("IP-AUTH-01", "OTHER-ED")]: "SRV-999" },
        claimedEditionKeys: [], scanRecords: [],
      },
      width: 64, height: 64, rgba: embedded.outputRgba, signingKey: MASTER_KEY, channel: "poster", timestampMs: 5_000,
    });
    expect(unregScan.rewardIssued).toBe(false);
    expect(unregScan.rewardStatus).toBe("UNREGISTERED_EDITION");
  });

  it("P0 #3 · P2 #14 · P2 #17: 도메인 분리 키, 미주입 세션 키 Fail-Closed, 비원작자 권한 차단, NDA 예외 처리를 검증한다", () => {
    const kNda = deriveDomainSigningKey(MASTER_KEY, "nda-v1");
    const kCanon = deriveDomainSigningKey(MASTER_KEY, "canon-v1");
    const kStego = deriveDomainSigningKey(MASTER_KEY, "stego-v1");
    expect(new Set([kNda, kCanon, kStego]).size).toBe(3);

    // P2 #14: 빈 tokenId / 빈 허용 목록 거부, 트림 전후 watermarkCode 일치, 감사 로그 역행 타임스탬프 거부
    expect(() => issueNdaAccessToken({
      tokenId: "   ", workId: "IP-1", viewerEmail: "a@b.c", viewerOrg: "Org", ndaAgreementId: "NDA-1",
      issuedAtMs: 1_000, ttlMs: 10_000, allowedTerritories: ["KR"], allowedMedia: ["webtoon"],
    }, MASTER_KEY)).toThrow();

    const issuedTrimmed = issueNdaAccessToken({
      tokenId: " TOK-T ", workId: " IP-1 ", viewerEmail: " Buyer@Example.COM ", viewerOrg: " Org ",
      ndaAgreementId: " NDA-1 ", issuedAtMs: 100_000, ttlMs: 60_000, allowedTerritories: ["KR"], allowedMedia: ["webtoon"],
    }, ` ${MASTER_KEY} `);
    expect(verifyNdaAccessToken(issuedTrimmed.token, MASTER_KEY, 100_000 + 60_000).valid).toBe(true);
    // 만료 시각 +1ms는 클록 스큐 유예 없이 즉시 만료 거부
    const exactExpired = verifyNdaAccessToken(issuedTrimmed.token, MASTER_KEY, 100_000 + 60_001);
    expect(exactExpired.valid).toBe(false);
    if (!exactExpired.valid) expect(exactExpired.reasonCode).toBe("TOKEN_EXPIRED");

    const log1 = appendVdrWatermarkAuditEntry({ log: [], payload: issuedTrimmed.payload, action: "view-avails", resourceLabel: "R1", timestampMs: 200_000 });
    expect(() => appendVdrWatermarkAuditEntry({ log: log1, payload: issuedTrimmed.payload, action: "view-avails", resourceLabel: "R2", timestampMs: 199_999 })).toThrow();

    // P0 #3: 키 미주입 패널은 서명 작업 Fail-Closed + role="alert"
    render(<StudioIpDealroomStoryFandomPanel />);
    fireEvent.click(screen.getByRole("button", { name: "HMAC-SHA-256 만료 토큰 발급 및 열람 기록" }));
    expect(screen.getByRole("alert").textContent).toContain("서명 세션 키가 없어");
    cleanup();

    // P0 #3 & P2 #17: editor 세션은 정본 승격 차단 + 빈 NDA 이메일 입력 시 예외 미전파(role="alert")
    render(
      <StudioIpDealroomStoryFandomPanel
        sessionSigningKey={MASTER_KEY}
        authenticatedSession={{ actorId: "editor-kim", actorRole: "editor" }}
      />,
    );
    const emailInput = screen.getByLabelText("NDA 서명자 이메일");
    fireEvent.change(emailInput, { target: { value: "   " } });
    fireEvent.click(screen.getByRole("button", { name: "HMAC-SHA-256 만료 토큰 발급 및 열람 기록" }));
    expect(screen.getByRole("alert").textContent).toContain("이메일");

    fireEvent.click(screen.getAllByRole("tab")[1]);
    fireEvent.click(screen.getByRole("button", { name: "창작자 승인 토큰 발급" }));
    fireEvent.click(screen.getByRole("button", { name: "승인 토큰 검증 후 정본 승격" }));
    expect(screen.getByRole("alert").textContent).toContain("creator-owner");
  });

  it("P1 #4 · P1 #5 · P1 #6 · P2 #12: 구분자 거부, 형제 사이클·최대 가중치·깊이 절단, 토큰 리플레이·미래시각, 엄격 정책을 검증한다", () => {
    const sample = createSampleStoryAndCanonState();

    // P1 #4: 파이프 구분자 포함 ID 차단
    expect(verifyRightsBomReadiness([{
      assetId: "A|B", title: "위험 ID", category: "character-sheet",
      licenseStatus: "cleared-commercial", humanAuthoredRatio: 1, aiTrainingOptOut: true, provenanceNote: "ok",
    }]).isDealRoomReady).toBe(false);

    // P1 #5: 형제 사이클(A->B, A->C, B->C, C->B) + 간선 순서 무관 최대 가중치 + NaN 가중치 차단 + beforeValue 불일치 차단
    const siblingCycleGraph: CanonWorldGraph = {
      workId: "W1",
      nodes: [
        { nodeId: "A", label: "루트", domain: "canon-rule", referenceCode: "R0", summary: "", currentValue: "rule-initial", revision: 1 },
        { nodeId: "B", label: "노드 B", domain: "novel", referenceCode: "R1", summary: "", currentValue: "b", revision: 1 },
        { nodeId: "C", label: "노드 C", domain: "webtoon", referenceCode: "R2", summary: "", currentValue: "c", revision: 1 },
      ],
      edges: [
        { fromId: "A", toId: "B", relationLabelKo: "약한 의존", severityWeight: 1 },
        { fromId: "A", toId: "C", relationLabelKo: "약한 의존", severityWeight: 1 },
        { fromId: "B", toId: "C", relationLabelKo: "강한 의존", severityWeight: 3 },
        { fromId: "C", toId: "B", relationLabelKo: "역참조", severityWeight: 2 },
      ],
    };
    const prop = { proposalId: "P1", targetNodeId: "A", fieldLabelKo: "규칙", beforeValue: "rule-initial", afterValue: "rule-updated", proposerName: "작가", rationaleKo: "수정" };
    const sim = simulateCanonBlastRadius(siblingCycleGraph, prop);
    expect(sim.ok).toBe(true);
    expect(sim.detectedCycles.length).toBeGreaterThanOrEqual(1);
    expect(sim.impactedItems.find((i) => i.nodeId === "C")?.severityWeight).toBe(3);

    expect(simulateCanonBlastRadius(siblingCycleGraph, { ...prop, beforeValue: "stale" }).ok).toBe(false);
    expect(simulateCanonBlastRadius({
      ...siblingCycleGraph,
      edges: [{ fromId: "A", toId: "B", relationLabelKo: "NaN", severityWeight: Number.NaN as 1 }],
    }, prop).ok).toBe(false);

    // 깊이 33 체인 -> truncated: true & ok: false
    const deepNodes = Array.from({ length: MAX_CANON_TRAVERSAL_DEPTH + 2 }, (_, idx) => ({
      nodeId: `N${idx}`, label: `노드 ${idx}`, domain: "novel" as const, referenceCode: `R${idx}`, summary: "", currentValue: "x", revision: 1,
    }));
    const deepEdges = Array.from({ length: MAX_CANON_TRAVERSAL_DEPTH + 1 }, (_, idx) => ({
      fromId: `N${idx}`, toId: `N${idx + 1}`, relationLabelKo: "연쇄", severityWeight: 1 as const,
    }));
    const deepSim = simulateCanonBlastRadius({ workId: "WD", nodes: deepNodes, edges: deepEdges }, { ...prop, targetNodeId: "N0", beforeValue: "x" });
    expect(deepSim.ok).toBe(false);
    expect(deepSim.truncated).toBe(true);

    // P1 #6: 미래 타임스탬프 거부 + 소비된 토큰 리플레이 거부
    const token = issueCanonApprovalToken({
      tokenId: "TOK-REPLAY-1", proposal: prop, simulation: sim, approverId: "owner",
      approverRole: "creator-owner", approvedAtMs: 10_000, ttlMs: 100_000, signingKey: MASTER_KEY,
    });
    const futureRes = promoteCanonChangeWithGate({
      graph: siblingCycleGraph, proposal: prop, approvalToken: token, signingKey: MASTER_KEY, nowMs: 9_999,
    });
    expect(futureRes.promoted).toBe(false);
    if (!futureRes.promoted) expect(futureRes.reasonCode).toBe("FUTURE_APPROVAL_TIMESTAMP");

    const ok1 = promoteCanonChangeWithGate({
      graph: siblingCycleGraph, proposal: prop, approvalToken: token, signingKey: MASTER_KEY, nowMs: 10_500,
    });
    expect(ok1.promoted).toBe(true);
    // 동일 그래프(되돌림 상황 가정)에 소비된 토큰 재사용 -> TOKEN_REPLAYED 차단
    const replayRes = promoteCanonChangeWithGate({
      graph: siblingCycleGraph, proposal: prop, approvalToken: token, signingKey: MASTER_KEY, nowMs: 10_600,
      consumedTokenIds: ok1.consumedTokenIds,
    });
    expect(replayRes.promoted).toBe(false);
    if (!replayRes.promoted) expect(replayRes.reasonCode).toBe("TOKEN_REPLAYED");

    // P2 #12: 엄격 불리언 정책 검증 & 알 수 없는 act 안전 거부
    const malformedPolicy = {
      storageScope: "device-local-only", localOnlyNoTrain: "false", externalTrainingOptIn: undefined, telemetryPayloadExport: undefined,
    } as unknown as typeof sample.privacyPolicy;
    expect(validateLocalNoTrainPolicy(malformedPolicy).ok).toBe(false);
    const badActDiag = diagnoseEpisodeTensionAndCliche({
      episodeTitle: "test", privacyPolicy: sample.privacyPolicy,
      beats: [{ ...sample.beats[0], act: "epilogue" as StoryActId }],
    });
    expect(badActDiag.ok).toBe(false);
  });

  it("P1 #9 & P2 #10: 실결제 등록 증명 검증, 시뮬레이션/실결제 분리, 프로토타입 오염·오버플로·변조 탐지·중복 증빙 차단을 검증한다", () => {
    // 프로토타입 오염 키("__proto__") 즉시 거부
    expect(allocateKrwLargestRemainder(1_000, [
      { stakeholderId: "__proto__", displayName: "공격자", role: "original-creator", shareBps: 10_000 },
    ]).ok).toBe(false);

    const stakeholders = [
      { stakeholderId: " creator-a ", displayName: "작가 A", role: "original-creator" as const, shareBps: 7000 },
      { stakeholderId: "ops-b", displayName: "운영 B", role: "platform-ops" as const, shareBps: 3000 },
    ];
    // mode 불일치({ paymentsEnabled: true, mode: "simulation-ledger-contract" }) 우회 차단
    const mismatchedPolicyLedger = createPersonaRoyaltyLedger({
      workId: "IP-P9", stakeholders,
      policy: { paymentsEnabled: true, mode: "simulation-ledger-contract", registrationAttestation: null, adapterBoundaryNoticeKo: "blocked" },
    });
    const bypassAttempt = recordPersonaUsageSettlement({
      ledger: mismatchedPolicyLedger, requestedMode: "live-pg-adapter", attestationVerificationKey: ATTEST_KEY,
      event: { eventId: "E1", personaId: "P1", characterName: "A", usageType: "persona-chat", unitCount: 1, unitPriceKrw: 1000, timestampMs: 1_000 },
    });
    expect(bypassAttempt.ok).toBe(false);
    if (!bypassAttempt.ok) expect(bypassAttempt.reasonCode).toBe("LIVE_PAYMENT_DISABLED_PRE_REGISTRATION");

    // 유효 사업자 등록 증명 보유 시 live-pg-adapter 허용 + 시뮬레이션과 누적액 완전 분리 + 변조 탐지
    const attestation = createBusinessRegistrationAttestation({
      registrationNumber: "123-45-67890", pgMerchantId: "PG-MERCHANT-01", attestedAtMs: 1_000, signingKey: ATTEST_KEY,
    });
    const liveLedger = createPersonaRoyaltyLedger({
      workId: "IP-LIVE", stakeholders,
      policy: { paymentsEnabled: true, mode: "live-pg-adapter", registrationAttestation: attestation, adapterBoundaryNoticeKo: "live" },
    });
    const simEntry = recordPersonaUsageSettlement({
      ledger: liveLedger, requestedMode: "simulation-ledger-contract",
      event: { eventId: "E-SIM", personaId: "P1", characterName: "A", usageType: "persona-chat", unitCount: 1, unitPriceKrw: 1000, timestampMs: 2_000 },
    });
    expect(simEntry.ok).toBe(true);
    const liveEntry = recordPersonaUsageSettlement({
      ledger: simEntry.updatedLedger, requestedMode: "live-pg-adapter", attestationVerificationKey: ATTEST_KEY,
      event: { eventId: "E-LIVE", personaId: "P1", characterName: "A", usageType: "persona-chat", unitCount: 1, unitPriceKrw: 2000, timestampMs: 3_000 },
    });
    expect(liveEntry.ok).toBe(true);
    expect(liveEntry.updatedLedger.simulatedTotalGrossKrw).toBe(1000);
    expect(liveEntry.updatedLedger.liveTotalGrossKrw).toBe(2000);
    expect(verifyRoyaltyLedgerConservation(liveEntry.updatedLedger).conservedExact).toBe(true);

    // 엔트리 할당액 임의 변조 시 verifyRoyaltyLedgerConservation이 즉시 탐지
    const tamperedLedger = {
      ...liveEntry.updatedLedger,
      entries: liveEntry.updatedLedger.entries.map((e, idx) =>
        idx === 0 ? { ...e, allocations: e.allocations.map((a, ai) => (ai === 0 ? { ...a, amountKrw: a.amountKrw + 1 } : a)) } : e,
      ),
    };
    const tamperedAudit = verifyRoyaltyLedgerConservation(tamperedLedger);
    expect(tamperedAudit.conservedExact).toBe(false);
    expect(tamperedAudit.digestIntact).toBe(false);

    // 중복 milestoneId / pledgeId 거부 + 중복 proofHash 거부 + 환불 live 모드 게이트 차단
    expect(() => createSeasonEscrowCampaign({
      campaignId: "C1", workId: "W1", seasonTitleKo: "중복 테스트",
      milestones: [
        { milestoneId: "M1", episodeRangeLabel: "1~2화", requiredEpisodeCount: 2, releaseBps: 5000 },
        { milestoneId: " M1 ", episodeRangeLabel: "3~4화", requiredEpisodeCount: 4, releaseBps: 5000 },
      ],
      pledges: [{ pledgeId: "P1", backerId: "b1", backerDisplayName: "B", amountKrw: 10_000, tierLabel: "T", creditListed: true }],
    })).toThrow();

    const campaign = createSeasonEscrowCampaign({
      campaignId: "C2", workId: "W1", seasonTitleKo: "증빙 중복·환불 게이트 테스트",
      milestones: [
        { milestoneId: "M1", episodeRangeLabel: "1~2화", requiredEpisodeCount: 2, releaseBps: 5000 },
        { milestoneId: "M2", episodeRangeLabel: "3~4화", requiredEpisodeCount: 4, releaseBps: 5000 },
      ],
      pledges: [{ pledgeId: "P1", backerId: "b1", backerDisplayName: "B", amountKrw: 10_000, tierLabel: "T", creditListed: true }],
    });
    const m1 = releaseMilestoneEscrow({
      campaign, milestoneId: "M1",
      proof: { deliveredEpisodeCount: 2, rightsBomVerified: true, proofHash: "unique-proof-0001", verifiedAtMs: 1_000 },
    });
    expect(m1.ok).toBe(true);
    const dupProof = releaseMilestoneEscrow({
      campaign: m1.updatedCampaign, milestoneId: "M2",
      proof: { deliveredEpisodeCount: 4, rightsBomVerified: true, proofHash: "unique-proof-0001", verifiedAtMs: 2_000 },
    });
    expect(dupProof.ok).toBe(false);
    if (!dupProof.ok) expect(dupProof.reasonCode).toBe("DUPLICATE_PROOF_HASH");

    const liveRefundBlocked = refundUnspentEscrowOnCancellation(m1.updatedCampaign, { requestedMode: "live-pg-adapter" });
    expect(liveRefundBlocked.ok).toBe(false);
    if (!liveRefundBlocked.ok) expect(liveRefundBlocked.reasonCode).toBe("LIVE_PAYMENT_DISABLED_PRE_REGISTRATION");
  });

  it("SEC-009: allocateProportionalIntegerKrw는 비정수·음수·NaN·Infinity 총액 및 가중치를 Fail-Closed로 거부한다", () => {
    expect(() => allocateProportionalIntegerKrw(-100, [{ id: "a", weight: 10 }])).toThrow(RangeError);
    expect(() => allocateProportionalIntegerKrw(10.5, [{ id: "a", weight: 10 }])).toThrow(RangeError);
    expect(() => allocateProportionalIntegerKrw(Number.NaN, [])).toThrow(RangeError);
    expect(() => allocateProportionalIntegerKrw(Number.POSITIVE_INFINITY, [])).toThrow(RangeError);
    expect(() => allocateProportionalIntegerKrw(1_000, [{ id: "a", weight: -1 }])).toThrow(RangeError);
    expect(() => allocateProportionalIntegerKrw(1_000, [{ id: "a", weight: 0.5 }])).toThrow(RangeError);
    expect(() => allocateProportionalIntegerKrw(0, [{ id: "a", weight: Number.NaN }])).toThrow(RangeError);
    expect(() => allocateProportionalIntegerKrw(0, [{ id: "a", weight: Number.POSITIVE_INFINITY }])).toThrow(RangeError);
    expect(allocateProportionalIntegerKrw(100, [{ id: "a", weight: 1 }, { id: "b", weight: 2 }])).toEqual([33, 67]);
  });
});
