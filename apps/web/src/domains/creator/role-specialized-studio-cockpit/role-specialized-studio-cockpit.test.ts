// @vitest-environment jsdom
/**
 * 5대 직군별 특화 스튜디오 콕핏 · 워터마크 스트리밍 검수 · WAL 기여도 정산 · RTL UI 종합 테스트.
 */

import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  DEFAULT_COCKPIT_AUTHORITATIVE_NOW_MS,
  DEMO_WATERMARK_SIGNING_SECRET,
  RoleCockpitError,
  STUDIO_ROLE_PROFILES,
  STUDIO_SPECIALIZED_ROLE_IDS,
  StudioRoleSpecializedCockpitPanel,
  analyzeForeshadowCausalityGraph,
  auditLetteringAndBg3dHandoff,
  buildAssistantStyleAssistPlan,
  compileProductionCreditsAndPayout,
  computeCircularAngleDriftDeg,
  computeOklchDeltaE,
  createDefaultRoleCockpitWorkspace,
  evaluateMultiTitlePdDashboard,
  evaluateRoleCapabilityAccess,
  issueWatermarkedReviewSession,
  runRoleSpecializedCockpitSelfCheck,
  simulateScriptToBalloonSync,
  verifyWatermarkedReviewSession,
} from "./index";

afterEach(cleanup);

const MODULE_DIR = import.meta.dirname;
const NOW_MS = DEFAULT_COCKPIT_AUTHORITATIVE_NOW_MS;

describe("5대 직군 권한 매트릭스 및 Fail-Closed 가드", () => {
  it("1. 5대 비-메인작가 직군 프로필과 화이트리스트 권한을 정확히 강제한다", () => {
    expect(STUDIO_SPECIALIZED_ROLE_IDS).toHaveLength(5);
    expect(STUDIO_ROLE_PROFILES["script-writer"].allowedCapabilities).toContain("edit-script-dialogue");
    expect(STUDIO_ROLE_PROFILES["studio-pd"].allowedCapabilities).toContain("issue-watermark-review-token");

    const denied = evaluateRoleCapabilityAccess({
      actorId: "assist-minsu",
      roleId: "assistant-colorist",
      capability: "issue-watermark-review-token",
    });
    expect(denied.allowed).toBe(false);
    expect(denied.reasonCode).toBe("CAPABILITY_DENIED");
  });

  it("2. 미등록 직군·빈 작업자·프로토타입 오염 키를 Fail-Closed로 차단한다", () => {
    expect(
      evaluateRoleCapabilityAccess({
        actorId: "__proto__",
        roleId: "studio-pd",
        capability: "review-multi-title-dashboard",
      }).reasonCode,
    ).toBe("INVALID_ACTOR");

    expect(
      evaluateRoleCapabilityAccess({
        actorId: "pd-01",
        roleId: "unknown-hacker-role",
        capability: "review-multi-title-dashboard",
      }).reasonCode,
    ).toBe("ROLE_UNSUPPORTED");

    expect(
      evaluateRoleCapabilityAccess({
        actorId: "assist-01",
        roleId: "assistant-colorist",
        capability: "paint-assigned-panels",
        targetPanelId: "cut-99",
        assignedPanelIds: ["cut-01", "cut-02"],
      }).reasonCode,
    ).toBe("PANEL_SCOPE_DENIED");
  });
});

describe("글 작가 워크플로우: 말풍선 수용량·모바일 호흡·복선 인과 그래프", () => {
  it("3. 한·영·일 글자 폭 가중치로 말풍선 오버플로와 축약 권장 글자 수를 계산한다", () => {
    const result = simulateScriptToBalloonSync({
      episodeId: "ep-101",
      actorId: "writer-01",
      actorRole: "script-writer",
      cuts: [
        {
          cutId: "cut-01",
          sequenceIndex: 1,
          panelHeightPx: 600,
          gutterAfterPx: 120,
          beatMood: "dialogue",
          balloons: [
            {
              balloonId: "b-ko",
              speaker: "서연",
              text: "지금 지하 수장고에 있는 모든 금고 도면과 시계 각인 기록을 전부 대조하지 않으면 오늘 밤 안에 범인을 놓치고 말 거야!",
              locale: "ko",
              boxWidthPx: 160,
              boxHeightPx: 88,
              fontSizePx: 18,
              lineHeightRatio: 1.4,
              paddingPx: 12,
            },
            {
              balloonId: "b-en",
              speaker: "Liam",
              text: "Move now!",
              locale: "en",
              boxWidthPx: 180,
              boxHeightPx: 92,
              fontSizePx: 16,
              lineHeightRatio: 1.35,
              paddingPx: 12,
            },
            {
              balloonId: "b-ja",
              speaker: "ユナ",
              text: "時計の裏を確認して。",
              locale: "ja",
              boxWidthPx: 180,
              boxHeightPx: 96,
              fontSizePx: 16,
              lineHeightRatio: 1.4,
              paddingPx: 12,
            },
          ],
        },
      ],
    });

    const koBalloon = result.cuts[0].balloons[0];
    const enBalloon = result.cuts[0].balloons[1];
    expect(koBalloon.severity).toBe("overflow");
    expect(koBalloon.overflowPx).toBeGreaterThan(0);
    expect(koBalloon.suggestedTrimChars).toBeGreaterThan(0);
    expect(enBalloon.severity).toBe("safe");
    expect(result.overflowBalloonCount).toBe(1);
    expect(result.warningsKo.length).toBeGreaterThan(0);
  });

  it("4. 긴박한 액션 연출과 여운 중심 연출의 모바일 스크롤 호흡 점수를 구분한다", () => {
    const actionRes = simulateScriptToBalloonSync({
      episodeId: "ep-action",
      actorId: "writer-01",
      actorRole: "script-writer",
      cuts: [
        { cutId: "c1", sequenceIndex: 1, panelHeightPx: 480, gutterAfterPx: 40, beatMood: "action", balloons: [] },
        { cutId: "c2", sequenceIndex: 2, panelHeightPx: 500, gutterAfterPx: 50, beatMood: "reveal", balloons: [] },
      ],
    });
    const lingerRes = simulateScriptToBalloonSync({
      episodeId: "ep-linger",
      actorId: "writer-01",
      actorRole: "script-writer",
      cuts: [
        { cutId: "c1", sequenceIndex: 1, panelHeightPx: 900, gutterAfterPx: 360, beatMood: "silence", balloons: [] },
        { cutId: "c2", sequenceIndex: 2, panelHeightPx: 940, gutterAfterPx: 400, beatMood: "silence", balloons: [] },
      ],
    });

    expect(actionRes.pacing.urgencyScore).toBeGreaterThan(lingerRes.pacing.urgencyScore);
    expect(lingerRes.pacing.lingerScore).toBeGreaterThan(actionRes.pacing.lingerScore);
    expect(actionRes.pacing.rhythmProfileKo).toBe("긴박한 액션 리듬");
    expect(lingerRes.pacing.rhythmProfileKo).toBe("여운 중심 연출");
  });

  it("5. 비유한 수치(NaN/Infinity) 및 권한 없는 직군의 대사 편집 시뮬레이션을 차단한다", () => {
    const seed = createDefaultRoleCockpitWorkspace(NOW_MS);
    expect(() =>
      simulateScriptToBalloonSync({ ...seed.scriptSync, actorRole: "bg3d-artist" }),
    ).toThrow(RoleCockpitError);

    expect(() =>
      simulateScriptToBalloonSync({ ...seed.scriptSync, scrollViewportHeightPx: Number.NaN }),
    ).toThrow(RoleCockpitError);
  });

  it("6. 에피소드 간 복선 회수 성공과 미회수 복선(dangling)을 정확히 분류한다", () => {
    const seed = createDefaultRoleCockpitWorkspace(NOW_MS);
    const graph = analyzeForeshadowCausalityGraph(seed.foreshadow);
    expect(graph.totalPlants).toBe(2);
    expect(graph.resolvedPlants).toBe(1);
    expect(graph.resolutionRatePct).toBe(50);
    expect(graph.danglingPlantIds).toEqual(["fs-red-umbrella"]);
    expect(graph.paradoxNodeIds).toEqual([]);
    expect(graph.integrityStatus).toBe("attention");
  });

  it("7. 시간 역전 모순(paradox)·자기 순환·누락 참조를 contradiction으로 탐지한다", () => {
    const graph = analyzeForeshadowCausalityGraph({
      seriesId: "series-paradox",
      currentEpisodeNumber: 12,
      nodes: [
        { id: "p1", title: "검은 열쇠 등장", episodeNumber: 5, cutIndex: 10, kind: "plant", summary: "최초 제시" },
        {
          id: "pay-early",
          title: "열쇠 조기 회수",
          episodeNumber: 3,
          cutIndex: 4,
          kind: "payoff",
          targetPlantId: "p1",
          summary: "제시 전 회수 오류",
        },
        {
          id: "pay-missing",
          title: "없는 복선 회수",
          episodeNumber: 8,
          cutIndex: 2,
          kind: "payoff",
          targetPlantId: "p-ghost",
          summary: "참조 누락",
        },
        {
          id: "clue-self",
          title: "자기 순환 단서",
          episodeNumber: 9,
          cutIndex: 1,
          kind: "clue",
          targetPlantId: "clue-self",
          summary: "순환 오류",
        },
      ],
    });

    expect(graph.integrityStatus).toBe("contradiction");
    expect(graph.paradoxNodeIds).toEqual(["pay-early", "clue-self"]);
    expect(graph.brokenReferenceNodeIds).toEqual(["pay-missing"]);
    expect(graph.danglingPlantIds).toEqual(["p1"]);
  });
});

describe("보조 작가 · 식자/현지화 · 배경/3D 핸드오프 워크플로우", () => {
  it("8. 메인 작가 OKLCH·셀 명암·선화 굵기 앵커 기준 이탈 ΔE와 보정 명령을 생성한다", () => {
    const seed = createDefaultRoleCockpitWorkspace(NOW_MS);
    const plan = buildAssistantStyleAssistPlan(seed.assistantStyle);
    expect(plan.canApplyBatch).toBe(true);
    expect(plan.hasUnauthorizedPanelAttempt).toBe(false);
    expect(plan.panelAudits[0].status).toBe("matched");
    expect(plan.panelAudits[1].status).toBe("needs-correction");
    expect(plan.panelAudits[1].deltaEOk).toBeGreaterThan(0.045);
    expect(plan.panelAudits[1].correctionCommands.map((cmd) => cmd.kind)).toEqual([
      "shift-base-oklch",
      "rebalance-cel-shadow",
      "normalize-cel-stops",
      "rescale-line-weight",
    ]);
    expect(computeOklchDeltaE({ l: 0.5, c: 0.1, h: 150 }, { l: 0.5, c: 0.1, h: 150 })).toBe(0);
  });

  it("9. 배정되지 않은 컷 편집 시도를 Fail-Closed로 차단하고 배치 적용을 막는다", () => {
    const seed = createDefaultRoleCockpitWorkspace(NOW_MS);
    const plan = buildAssistantStyleAssistPlan({
      ...seed.assistantStyle,
      submissions: [
        ...seed.assistantStyle.submissions,
        {
          panelId: "cut-77-secret-ending",
          roleSlot: "skin",
          appliedBaseColor: { l: 0.85, c: 0.04, h: 55 },
          appliedShadowColor: { l: 0.67, c: 0.05, h: 55 },
          observedCelStops: 2,
          observedLineWidthPx: 2.4,
        },
      ],
    });

    expect(plan.hasUnauthorizedPanelAttempt).toBe(true);
    expect(plan.canApplyBatch).toBe(false);
    expect(plan.blockedPanelIds).toEqual(["cut-77-secret-ending"]);
    const blocked = plan.panelAudits.find((item) => item.panelId === "cut-77-secret-ending");
    expect(blocked?.status).toBe("blocked");
    expect(blocked?.correctionCommands).toHaveLength(0);
  });

  it("10. 식자·현지화 다국어(영·독·태) 팽창률과 안전 박스 오버플로 권고치를 계산한다", () => {
    const seed = createDefaultRoleCockpitWorkspace(NOW_MS);
    const audit = auditLetteringAndBg3dHandoff({
      ...seed.handoff,
      actorId: "letter-01",
      actorRole: "letterer-localizer",
    });

    const first = audit.letteringAudits[0];
    const enProj = first.projections.find((item) => item.locale === "en");
    const deProj = first.projections.find((item) => item.locale === "de");
    const thProj = first.projections.find((item) => item.locale === "th");

    expect(deProj?.expansionRatio).toBe(1.44);
    expect(enProj && deProj && deProj.requiredHeightPx >= enProj.requiredHeightPx).toBe(true);
    expect(thProj?.requiredHeightPx).toBeGreaterThan(0);
    expect(first.hasLocaleOverflow).toBe(true);
  });

  it("11. 배경·3D 광원 방위각 355°↔4° 원형 경계 일관성과 화각·지평선 이탈을 탐지한다", () => {
    expect(computeCircularAngleDriftDeg(355, 4)).toBe(9);
    expect(computeCircularAngleDriftDeg(10, 350)).toBe(20);

    const seed = createDefaultRoleCockpitWorkspace(NOW_MS);
    const audit = auditLetteringAndBg3dHandoff({
      ...seed.handoff,
      actorId: "bg3d-01",
      actorRole: "bg3d-artist",
    });

    expect(audit.bg3dAudits[0].lightAzimuthDriftDeg).toBe(9);
    expect(audit.bg3dAudits[0].status).toBe("aligned");
    expect(audit.bg3dAudits[1].status).toBe("mismatch");
    expect(audit.bg3dAudits[1].issuesKo).toHaveLength(3);
    expect(audit.bg3dAudits[1].snapCorrection.targetFovDeg).toBe(38);
  });

  it("12. 권한 없는 직군(글 작가·보조 작가)의 식자/BG3D 핸드오프 검수 호출을 차단한다", () => {
    const seed = createDefaultRoleCockpitWorkspace(NOW_MS);
    expect(() =>
      auditLetteringAndBg3dHandoff({ ...seed.handoff, actorRole: "assistant-colorist" }),
    ).toThrow(RoleCockpitError);
  });
});

describe("PD 멀티-타이틀 콕핏 · 동적 워터마크 스트리밍 · WAL 기여도 정산", () => {
  it("13. 멀티-타이틀 번다운·설정 충돌·플랫폼(네이버/카카오/글로벌) 규격 위반을 집계한다", () => {
    const seed = createDefaultRoleCockpitWorkspace(NOW_MS);
    const dash = evaluateMultiTitlePdDashboard({
      ...seed.pdDashboard,
      titles: [
        ...seed.pdDashboard.titles,
        {
          titleId: "title-global-bad",
          titleName: "규격 위반 테스트작",
          episodeNumber: 3,
          targetPlatform: "global-scroll",
          deadlineMs: NOW_MS + 48 * 3_600_000,
          totalPanels: 30,
          completedPanels: 12,
          idealRemainingPanelsByDay: [30, 22, 14, 6],
          actualRemainingPanelsByDay: [30, 26, 22, 18],
          canvasWidthPx: 600,
          panelCount: 30,
          colorSpace: "CMYK",
          unresolvedLoreConflicts: ["화폐 단위 충돌"],
          assignments: [],
        },
      ],
    });

    expect(dash.totalTitles).toBe(3);
    expect(dash.totalPlatformViolations).toBe(3);
    expect(dash.totalLoreConflicts).toBe(2);
    const badCard = dash.titleCards.find((card) => card.titleId === "title-global-bad");
    expect(badCard?.platformCompliance.passed).toBe(false);
    expect(badCard?.platformCompliance.violationsKo).toHaveLength(3);
  });

  it("14. 병목 작업자를 감지하고 동일 직군 유휴 협업자에게 90% 부하 상한 내 재할당을 제안한다", () => {
    const seed = createDefaultRoleCockpitWorkspace(NOW_MS);
    const dash = evaluateMultiTitlePdDashboard(seed.pdDashboard);

    expect(dash.bottleneckAlerts.some((alert) => alert.memberId === "assist-minsu")).toBe(true);
    expect(dash.reassignmentSuggestions).toHaveLength(1);
    const suggestion = dash.reassignmentSuggestions[0];
    expect(suggestion.fromMemberId).toBe("assist-minsu");
    expect(suggestion.toMemberId).toBe("assist-yuna");
    expect(suggestion.roleId).toBe("assistant-colorist");
    expect(suggestion.targetUtilizationAfterRatio).toBeLessThanOrEqual(0.9);
  });

  it("15. 워터마크 스트리밍 토큰은 원본 다운로드를 강제 차단하고 비-PD 발급·약한 키를 거부한다", () => {
    const token = issueWatermarkedReviewSession({
      issuerId: "pd-soojin",
      issuerRole: "studio-pd",
      sessionId: "sess-001",
      titleId: "title-clockwork",
      episodeId: "ep-14",
      recipientId: "ext-partner-7",
      recipientLabel: "네이버 편집부",
      nonce: "n-1001",
      authoritativeIssuedAtMs: NOW_MS,
      ttlSeconds: 1800,
      signingSecret: DEMO_WATERMARK_SIGNING_SECRET,
    });
    expect(token.allowSourceDownload).toBe(false);
    expect(token.deliveryMode).toBe("watermarked-tile-stream");
    expect(token.watermarkOverlay.lines[0]).toContain("ext-partner-7");
    expect(token.watermarkOverlay.lines[2]).toContain(token.sessionFingerprint);

    expect(() =>
      issueWatermarkedReviewSession({
        issuerId: "pd-soojin",
        issuerRole: "studio-pd",
        sessionId: "sess-bad",
        titleId: "title-clockwork",
        episodeId: "ep-14",
        recipientId: "ext-partner-7",
        recipientLabel: "외부",
        nonce: "n-1002",
        authoritativeIssuedAtMs: NOW_MS,
        ttlSeconds: 1800,
        signingSecret: DEMO_WATERMARK_SIGNING_SECRET,
        requestedAllowSourceDownload: true,
      }),
    ).toThrow(RoleCockpitError);

    expect(() =>
      issueWatermarkedReviewSession({
        issuerId: "writer-01",
        issuerRole: "script-writer",
        sessionId: "sess-unauth",
        titleId: "title-clockwork",
        episodeId: "ep-14",
        recipientId: "ext-partner-7",
        recipientLabel: "외부",
        nonce: "n-1003",
        authoritativeIssuedAtMs: NOW_MS,
        ttlSeconds: 1800,
        signingSecret: DEMO_WATERMARK_SIGNING_SECRET,
      }),
    ).toThrow(RoleCockpitError);
  });

  it("16. 서버 권위 시각 기준으로 정상 열람·만료·미래 발급 토큰을 Fail-Closed 검증한다", () => {
    const token = issueWatermarkedReviewSession({
      issuerId: "pd-soojin",
      issuerRole: "studio-pd",
      sessionId: "sess-time",
      titleId: "title-clockwork",
      episodeId: "ep-14",
      recipientId: "ext-partner-9",
      recipientLabel: "글로벌 검수자",
      nonce: "n-2001",
      authoritativeIssuedAtMs: NOW_MS,
      ttlSeconds: 600,
      signingSecret: DEMO_WATERMARK_SIGNING_SECRET,
    });

    const ok = verifyWatermarkedReviewSession({
      token,
      signingSecret: DEMO_WATERMARK_SIGNING_SECRET,
      authoritativeNowMs: NOW_MS + 120_000,
      expectedTitleId: "title-clockwork",
      expectedRecipientId: "ext-partner-9",
    });
    expect(ok.valid).toBe(true);
    expect(ok.allowStreamPlayback).toBe(true);
    expect(ok.allowSourceDownload).toBe(false);
    expect(ok.remainingSeconds).toBe(480);
    expect(ok.dynamicOverlayForViewer?.viewedAtIso).toBe(new Date(NOW_MS + 120_000).toISOString());

    const expired = verifyWatermarkedReviewSession({
      token,
      signingSecret: DEMO_WATERMARK_SIGNING_SECRET,
      authoritativeNowMs: NOW_MS + 600_000,
    });
    expect(expired.valid).toBe(false);
    expect(expired.reasonCode).toBe("TOKEN_EXPIRED");
    expect(expired.allowStreamPlayback).toBe(false);

    const notYet = verifyWatermarkedReviewSession({
      token,
      signingSecret: DEMO_WATERMARK_SIGNING_SECRET,
      authoritativeNowMs: NOW_MS - 30_000,
    });
    expect(notYet.valid).toBe(false);
    expect(notYet.reasonCode).toBe("TOKEN_NOT_YET_VALID");
  });

  it("17. HMAC 서명 위변조·다운로드 정책 변조·회수 세션·수신자 불일치를 즉시 차단한다", () => {
    const token = issueWatermarkedReviewSession({
      issuerId: "pd-soojin",
      issuerRole: "studio-pd",
      sessionId: "sess-tamper",
      titleId: "title-clockwork",
      episodeId: "ep-14",
      recipientId: "ext-partner-11",
      recipientLabel: "투자사",
      nonce: "n-3001",
      authoritativeIssuedAtMs: NOW_MS,
      ttlSeconds: 1800,
      signingSecret: DEMO_WATERMARK_SIGNING_SECRET,
    });

    expect(
      verifyWatermarkedReviewSession({
        token: { ...token, signature: `aaaa${token.signature.slice(4)}` },
        signingSecret: DEMO_WATERMARK_SIGNING_SECRET,
        authoritativeNowMs: NOW_MS + 10_000,
      }).reasonCode,
    ).toBe("SIGNATURE_INVALID");

    expect(
      verifyWatermarkedReviewSession({
        token: { ...token, allowSourceDownload: true as unknown as false },
        signingSecret: DEMO_WATERMARK_SIGNING_SECRET,
        authoritativeNowMs: NOW_MS + 10_000,
      }).reasonCode,
    ).toBe("POLICY_TAMPERED");

    expect(
      verifyWatermarkedReviewSession({
        token,
        signingSecret: DEMO_WATERMARK_SIGNING_SECRET,
        authoritativeNowMs: NOW_MS + 10_000,
        revokedSessionIds: ["sess-tamper"],
      }).reasonCode,
    ).toBe("SESSION_REVOKED");

    expect(
      verifyWatermarkedReviewSession({
        token,
        signingSecret: DEMO_WATERMARK_SIGNING_SECRET,
        authoritativeNowMs: NOW_MS + 10_000,
        expectedRecipientId: "ext-other-user",
      }).reasonCode,
    ).toBe("SCOPE_MISMATCH");
  });

  it("18. WAL 7개 직군 기여도를 정확히 100.00%(10,000bp)로 정규화하고 총 정산액 오차 0원을 보장한다", () => {
    const seed = createDefaultRoleCockpitWorkspace(NOW_MS);
    const compiled = compileProductionCreditsAndPayout({
      ...seed.productionCredits,
      totalPayoutPoolKrw: 4_500_007,
    });

    expect(compiled.totalShareBasisPoints).toBe(10_000);
    expect(compiled.totalSharePercent).toBe(100);
    expect(compiled.totalAllocatedPayoutKrw).toBe(4_500_007);
    expect(compiled.roleSummary).toHaveLength(7);
    expect(compiled.roleSummary.reduce((sum, row) => sum + row.shareBasisPoints, 0)).toBe(10_000);
    expect(compiled.endingCreditsText).toContain("[엔딩 크레딧] 시계태엽 수장고 14화");
    expect(compiled.endingCreditsText).toContain("기획 · 이지윤");
    expect(compiled.localIntegrityDigestSha256).toMatch(/^[0-9a-f]{64}$/u);

    const repeated = compileProductionCreditsAndPayout({
      ...seed.productionCredits,
      totalPayoutPoolKrw: 4_500_007,
    });
    expect(repeated.localIntegrityDigestSha256).toBe(compiled.localIntegrityDigestSha256);
  });

  it("19. PD 미승인 WAL 이력·중복 ID·비-PD 정산 승인 시도를 Fail-Closed로 거부한다", () => {
    const seed = createDefaultRoleCockpitWorkspace(NOW_MS);
    expect(() =>
      compileProductionCreditsAndPayout({
        ...seed.productionCredits,
        walEntries: seed.productionCredits.walEntries.map((item, idx) =>
          idx === 0 ? { ...item, approvedByPd: false } : item,
        ),
      }),
    ).toThrow(RoleCockpitError);

    expect(() =>
      compileProductionCreditsAndPayout({
        ...seed.productionCredits,
        actorRole: "script-writer",
      }),
    ).toThrow(RoleCockpitError);
  });

  it("20. 통합 자가 점검기 runRoleSpecializedCockpitSelfCheck가 7개 항목을 모두 통과한다", () => {
    const report = runRoleSpecializedCockpitSelfCheck(NOW_MS);
    expect(report.ok).toBe(true);
    expect(report.passedCount).toBe(report.totalCount);
    expect(report.totalCount).toBe(7);
  });
});

describe("StudioRoleSpecializedCockpitPanel RTL UI 및 정적 디자인·보안 규칙", () => {
  it("21. 5대 직군 탭 전환이 정상 동작하고 각 직군별 핵심 액션 예산(5~7개)을 유지한다", () => {
    const onRoleChange = vi.fn();
    render(createElement(StudioRoleSpecializedCockpitPanel, { onRoleChange }));

    for (const roleId of STUDIO_SPECIALIZED_ROLE_IDS) {
      const tab = screen.getByTestId(`role-tab-${roleId}`);
      fireEvent.click(tab);
      const panel = screen.getByTestId(`role-panel-${roleId}`);
      expect(tab.getAttribute("aria-selected")).toBe("true");
      const roleActions = panel.querySelectorAll('[data-role-action="true"]');
      expect(roleActions.length).toBeGreaterThanOrEqual(5);
      expect(roleActions.length).toBeLessThanOrEqual(7);
    }
    expect(onRoleChange).toHaveBeenCalledTimes(5);
  });

  it("22. 글 작가 탭에서 대사를 길게 수정하면 오버플로 수치가 실시간 갱신되고 복선 SVG가 렌더링된다", () => {
    render(createElement(StudioRoleSpecializedCockpitPanel));
    expect(screen.getByTestId("foreshadow-causality-svg")).toBeTruthy();
    expect(screen.getByTestId("writer-overflow-count").textContent).toBe("0건");

    const textarea = screen.getByTestId("writer-dialogue-input");
    fireEvent.change(textarea, {
      target: {
        value:
          "이 문장은 말풍선 수용량을 훨씬 초과하도록 아주 길게 늘려 적은 테스트 대사입니다. 지금 당장 지하 수장고 경보를 끄고 모든 문서를 확보해야 합니다.",
      },
    });
    expect(screen.getByTestId("writer-overflow-count").textContent).toBe("1건");
  });

  it("23. PD 탭에서 순수 OKLCH 번다운 SVG와 워터마크 위변조·만료 Fail-Closed 전환을 확인한다", () => {
    render(createElement(StudioRoleSpecializedCockpitPanel, { initialRole: "studio-pd" }));
    expect(screen.getByTestId("pd-burndown-svg")).toBeTruthy();
    expect(screen.getByTestId("pd-watermark-status").textContent).toBe("VALID");

    fireEvent.click(screen.getByRole("button", { name: "서명 위변조 차단 검증" }));
    expect(screen.getByTestId("pd-watermark-status").textContent).toBe("SIGNATURE_INVALID");

    fireEvent.click(screen.getByRole("button", { name: "만료 시각 차단 검증" }));
    expect(screen.getByTestId("pd-watermark-status").textContent).toBe("TOKEN_EXPIRED");
  });

  it("24. 모듈 내 모든 파일이 680줄 이하이며 원시 색표기·transition-all·Web Storage가 0건이다", () => {
    const files = readdirSync(MODULE_DIR).filter(
      (name) => (name.endsWith(".ts") || name.endsWith(".tsx")) && !name.endsWith(".test.ts"),
    );
    expect(files.length).toBeGreaterThanOrEqual(6);

    for (const file of files) {
      const content = readFileSync(path.join(MODULE_DIR, file), "utf8");
      const lines = content.split("\n").length;
      expect(lines, `${file} 줄 수 상한(680줄) 초과`).toBeLessThanOrEqual(680);
      expect(content, `${file} 원시 #hex 금지`).not.toMatch(/#[0-9a-fA-F]{3,8}\b/u);
      expect(content, `${file} 원시 rgb() 금지`).not.toMatch(/\brgba?\s*\(/iu);
      expect(content, `${file} 원시 hsl() 금지`).not.toMatch(/\bhsla?\s*\(/iu);
      expect(content, `${file} transition-all 금지`).not.toContain("transition-all");
      expect(content, `${file} Web Storage 금지`).not.toMatch(/\b(localStorage|sessionStorage)\b/u);

      for (const match of content.matchAll(/oklch\(\s*[\d.]+\s+[\d.]+\s+(\d+(?:\.\d+)?)/gu)) {
        const hue = Number(match[1]);
        expect(hue >= 265 && hue <= 325, `${file} 바이올렛 색상(${hue}°) 금지`).toBe(false);
      }
    }
  });
});
