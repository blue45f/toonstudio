/**
 * 5대 직군 특화 스튜디오 콕핏 배럴 진입점 및 통합 자가 점검기.
 */

import {
  DEFAULT_COCKPIT_AUTHORITATIVE_NOW_MS,
  DEMO_WATERMARK_SIGNING_SECRET,
  createDefaultRoleCockpitWorkspace,
} from "./cockpit-default-workspace";
import {
  compileProductionCreditsAndPayout,
  createWatermarkNonceReplayGuard,
  evaluateMultiTitlePdDashboard,
  issueWatermarkedReviewSession,
  verifyWatermarkedReviewSession,
} from "./pd-review-watermark-and-credits";
import {
  analyzeForeshadowCausalityGraph,
  auditLetteringAndBg3dHandoff,
  buildAssistantStyleAssistPlan,
  simulateScriptToBalloonSync,
} from "./writer-and-assistant-workflows";

export * from "./cockpit-crypto-hmac";
export * from "./cockpit-default-workspace";
export * from "./pd-review-watermark-and-credits";
export * from "./role-cockpit-types";
export {
  StudioRoleSpecializedCockpitPanel,
  type StudioRoleSpecializedCockpitPanelProps,
} from "./StudioRoleSpecializedCockpitPanel";
export * from "./writer-and-assistant-workflows";

export interface RoleCockpitSelfCheckItem {
  readonly id: string;
  readonly passed: boolean;
  readonly detailKo: string;
}

export interface RoleCockpitSelfCheckReport {
  readonly ok: boolean;
  readonly checkedAtIso: string;
  readonly passedCount: number;
  readonly totalCount: number;
  readonly checks: readonly RoleCockpitSelfCheckItem[];
}

/** 5대 직군 워크플로우·워터마크 Fail-Closed·기여도 100% 정산 계약을 일괄 자체 검증한다. */
export function runRoleSpecializedCockpitSelfCheck(
  authoritativeNowMs: number = DEFAULT_COCKPIT_AUTHORITATIVE_NOW_MS,
): RoleCockpitSelfCheckReport {
  const seed = createDefaultRoleCockpitWorkspace(authoritativeNowMs);
  const script = simulateScriptToBalloonSync(seed.scriptSync);
  const foreshadow = analyzeForeshadowCausalityGraph(seed.foreshadow);
  const assistantBlocked = buildAssistantStyleAssistPlan({
    ...seed.assistantStyle,
    submissions: [
      ...seed.assistantStyle.submissions,
      {
        panelId: "cut-99-unassigned",
        roleSlot: "skin",
        appliedBaseColor: seed.assistantStyle.mainArtistAnchor.skinBase,
        appliedShadowColor: { l: 0.7, c: 0.05, h: 58 },
        observedCelStops: 2,
        observedLineWidthPx: 2.4,
      },
    ],
  });
  const handoff = auditLetteringAndBg3dHandoff(seed.handoff);
  const pdDashboard = evaluateMultiTitlePdDashboard(seed.pdDashboard);

  const token = issueWatermarkedReviewSession({
    issuerId: "pd-soojin",
    issuerRole: "studio-pd",
    sessionId: "selfcheck-sess-01",
    titleId: "title-clockwork",
    episodeId: "ep-014",
    recipientId: "ext-reviewer-01",
    recipientLabel: "플랫폼 담당자",
    nonce: "selfcheck-nonce-01",
    authoritativeIssuedAtMs: authoritativeNowMs,
    ttlSeconds: 1800,
    signingSecret: DEMO_WATERMARK_SIGNING_SECRET,
  });
  const replayGuard = createWatermarkNonceReplayGuard();
  const verifyValid = verifyWatermarkedReviewSession({
    token,
    signingSecret: DEMO_WATERMARK_SIGNING_SECRET,
    authoritativeNowMs: authoritativeNowMs + 60_000,
    expectedTitleId: "title-clockwork",
    expectedEpisodeId: "ep-014",
    expectedRecipientId: "ext-reviewer-01",
    revokedSessionIds: [],
    consumeNonce: replayGuard.consumeNonce,
  });
  const verifyReplayed = verifyWatermarkedReviewSession({
    token,
    signingSecret: DEMO_WATERMARK_SIGNING_SECRET,
    authoritativeNowMs: authoritativeNowMs + 61_000,
    expectedTitleId: "title-clockwork",
    expectedEpisodeId: "ep-014",
    expectedRecipientId: "ext-reviewer-01",
    revokedSessionIds: [],
    consumeNonce: replayGuard.consumeNonce,
  });
  const verifyTampered = verifyWatermarkedReviewSession({
    token: { ...token, signature: `ffff${token.signature.slice(4)}` },
    signingSecret: DEMO_WATERMARK_SIGNING_SECRET,
    authoritativeNowMs: authoritativeNowMs + 60_000,
    expectedTitleId: "title-clockwork",
    expectedEpisodeId: "ep-014",
    expectedRecipientId: "ext-reviewer-01",
    revokedSessionIds: [],
  });
  const verifyExpired = verifyWatermarkedReviewSession({
    token,
    signingSecret: DEMO_WATERMARK_SIGNING_SECRET,
    authoritativeNowMs: authoritativeNowMs + 1900_000,
    expectedTitleId: "title-clockwork",
    expectedEpisodeId: "ep-014",
    expectedRecipientId: "ext-reviewer-01",
    revokedSessionIds: [],
  });
  const credits = compileProductionCreditsAndPayout(seed.productionCredits);

  const checks: readonly RoleCockpitSelfCheckItem[] = [
    {
      id: "writer-balloon-pacing",
      passed: script.totalBalloons === 3 && Number.isFinite(script.pacing.overallPacingScore),
      detailKo: `글 작가 말풍선 ${script.totalBalloons}개·호흡 점수 ${script.pacing.overallPacingScore}점 산출`,
    },
    {
      id: "writer-foreshadow-graph",
      passed: foreshadow.resolvedPlants === 1 && foreshadow.danglingPlantIds.includes("fs-red-umbrella"),
      detailKo: `복선 회수 ${foreshadow.resolvedPlants}/${foreshadow.totalPlants} · 미회수 ${foreshadow.danglingPlantIds.length}건 탐지`,
    },
    {
      id: "assistant-style-and-scope-guard",
      passed:
        assistantBlocked.hasUnauthorizedPanelAttempt &&
        !assistantBlocked.canApplyBatch &&
        assistantBlocked.blockedPanelIds.includes("cut-99-unassigned") &&
        assistantBlocked.totalCorrectionCommands > 0,
      detailKo: `보조 작가 ΔE 보정 ${assistantBlocked.totalCorrectionCommands}건 생성 및 미배정 컷 차단 확인`,
    },
    {
      id: "lettering-and-bg3d-handoff",
      passed:
        handoff.letteringAudits.length === 2 &&
        handoff.bg3dAudits[0].status === "aligned" &&
        handoff.bg3dAudits[1].status === "mismatch",
      detailKo: `다국어 안전 박스 ${handoff.letteringAudits.length}건 · BG3D 원형 광원각 일관성 검수 완료`,
    },
    {
      id: "pd-multi-title-reassignment",
      passed:
        pdDashboard.totalTitles === 2 &&
        pdDashboard.bottleneckAlerts.length > 0 &&
        pdDashboard.reassignmentSuggestions.length > 0,
      detailKo: `멀티-타이틀 ${pdDashboard.totalTitles}편 · 병목 재할당 ${pdDashboard.reassignmentSuggestions.length}건 산출`,
    },
    {
      id: "watermark-fail-closed-gate",
      passed:
        token.allowSourceDownload === false &&
        verifyValid.valid &&
        verifyValid.allowSourceDownload === false &&
        !verifyReplayed.valid &&
        verifyReplayed.reasonCode === "SESSION_REPLAYED" &&
        !verifyTampered.valid &&
        verifyTampered.reasonCode === "SIGNATURE_INVALID" &&
        !verifyExpired.valid &&
        verifyExpired.reasonCode === "TOKEN_EXPIRED",
      detailKo: "워터마크 스트리밍 토큰 정상·리플레이·서명위변조·만료 Fail-Closed 검증 완료",
    },
    {
      id: "wal-credits-100-percent",
      passed:
        credits.totalShareBasisPoints === 10_000 &&
        credits.totalSharePercent === 100 &&
        credits.totalAllocatedPayoutKrw === seed.productionCredits.totalPayoutPoolKrw &&
        credits.localIntegrityDigestAlgorithm === "HMAC-SHA256" &&
        credits.localIntegrityDigestSha256.length === 64,
      detailKo: `기여도 합계 ${credits.totalSharePercent.toFixed(2)}% · 정산액 일치 및 HMAC-SHA256 서명 완료`,
    },
  ];

  const passedCount = checks.filter((item) => item.passed).length;
  return {
    ok: passedCount === checks.length,
    checkedAtIso: new Date(authoritativeNowMs).toISOString(),
    passedCount,
    totalCount: checks.length,
    checks,
  };
}
