import { describe, expect, it } from "vitest";

import {
  GLOBAL_DEFAULT_TRUST_BADGES,
  GLOBAL_PLAZA_GEO_META,
  GLOBAL_PLAZA_SAMPLE_AVATARS,
  PLAZA_FLOOR_ZONES,
  THREE_CUT_TRIAL_CHECKLIST,
  calculateTimezoneOverlap,
  evaluateGlobalMatchBreakdown,
  evaluateObjectiveTrustAndBonusTier,
  evaluateThreeCutTrialReadiness,
  formatMultiCurrencyCutRate,
  generateMilestoneVerificationReceipt,
  translatePlazaChatSnippet,
  translateWebtoonWorkOrder,
} from "./plaza-global-sourcing-bridge";
import type { PlazaRecruitmentParty } from "./mmorpg-plaza-matching";

describe("plaza-global-sourcing-bridge", () => {
  it("기존 국내 시드(av-1~av-3)를 보존하면서 동남아·글로벌 예시 부스 5인과 6개 광장 구역을 제공한다", () => {
    expect(GLOBAL_PLAZA_SAMPLE_AVATARS.slice(0, 3).map((a) => a.id)).toEqual([
      "av-1",
      "av-2",
      "av-3",
    ]);
    expect(GLOBAL_PLAZA_SAMPLE_AVATARS.length).toBe(8);
    expect(PLAZA_FLOOR_ZONES.length).toBe(6);

    for (const avatar of GLOBAL_PLAZA_SAMPLE_AVATARS) {
      const geo = GLOBAL_PLAZA_GEO_META[avatar.id];
      expect(geo).toBeTruthy();
      expect(geo?.isSeedShowcase).toBe(true);
      expect(GLOBAL_DEFAULT_TRUST_BADGES[avatar.id]).toBeTruthy();
    }
  });

  it("서울(KST UTC+9) 대비 동남아(UTC+7/+8), 도쿄(UTC+9), LA(UTC-8) 시차 겹침을 정확히 계산한다", () => {
    const hanoi = calculateTimezoneOverlap(7);
    expect(hanoi.absDiffHours).toBe(2);
    expect(hanoi.overlapHours).toBe(7);
    expect(hanoi.syncTier).toBe("realtime");
    expect(hanoi.summaryKo).toContain("실시간 동시 협업 적합");

    const manila = calculateTimezoneOverlap(8);
    expect(manila.absDiffHours).toBe(1);
    expect(manila.overlapHours).toBe(8);
    expect(manila.syncTier).toBe("realtime");

    const tokyo = calculateTimezoneOverlap(9);
    expect(tokyo.absDiffHours).toBe(0);
    expect(tokyo.overlapHours).toBe(9);
    expect(tokyo.syncTier).toBe("realtime");

    const la = calculateTimezoneOverlap(-8);
    expect(la.absDiffHours).toBe(17);
    expect(la.syncTier).toBe("async-handoff");
    expect(la.summaryKo).toContain("비동기 순차 인계 권장");
  });

  it("원화 단가와 대상 언어권 참고 화폐(USD/VND/IDR/THB/PHP/JPY)를 정직하게 함께 표시한다", () => {
    expect(formatMultiCurrencyCutRate(12000, "vi").fullLabel).toContain("VND");
    expect(formatMultiCurrencyCutRate(13000, "id").fullLabel).toContain("IDR");
    expect(formatMultiCurrencyCutRate(14000, "ph").fullLabel).toContain("PHP");
    expect(formatMultiCurrencyCutRate(15500, "ja").fullLabel).toContain("JPY");
    expect(formatMultiCurrencyCutRate(17500, "th").fullLabel).toContain("THB");
    expect(formatMultiCurrencyCutRate(17000, "en").fullLabel).toContain("USD");
  });

  it("웹툰 공정 용어집 기반으로 다국어 작업 지시서와 실시간 채팅 공정 미리보기를 결정론적으로 변환한다", () => {
    const order = translateWebtoonWorkOrder({
      termIds: ["base-color", "source-layer-lock", "rights-bom-check"],
      cutCount: 20,
      deadlineKstLabel: "내일 22:00 KST",
      ratePerCutKrw: 12000,
      targetLang: "vi",
      targetUtcOffsetHours: 7,
      customNoteKo: "sRGB 300dpi 유지",
    });

    expect(order.koBrief).toContain("밑색 분리");
    expect(order.koBrief).toContain("20컷");
    expect(order.translatedBrief).toContain("[Phiếu Giao Việc Webtoon]");
    expect(order.translatedBrief).toContain("Tách lớp màu nền");
    expect(order.translatedBrief).toContain("Rights BOM");
    expect(order.translatedBrief).toContain("0% broker fee");

    const chatPreview = translatePlazaChatSnippet(
      "오늘 밤까지 12컷 펜선 정리 긴급 대타 가능하신가요?",
      "en",
    );
    expect(chatPreview.detectedCuts).toBe(12);
    expect(chatPreview.detectedCount).toBeGreaterThanOrEqual(2);
    expect(chatPreview.translatedSummary).toContain("12 cuts");
    expect(chatPreview.translatedSummary).toContain("Clean ink lineart pass");
    expect(chatPreview.translatedSummary).toContain("Urgent deadline fill-in support");
  });

  it("객관적 기여도·신뢰도 점수(0~100)와 티어별 당사자 직접 정산 권장 보너스(+5%/+10%) 및 무료 크레딧을 정확히 산출한다", () => {
    const anchor = evaluateObjectiveTrustAndBonusTier({
      onTimeDeliveryRatePct: 98,
      cleanPassRatePct: 91,
      verifiedHandoffCount: 112,
      medianResponseMinutes: 6,
      threeCutTrialPassed: true,
    });
    const anchorSum =
      anchor.breakdown.onTimePoints +
      anchor.breakdown.cleanPassPoints +
      anchor.breakdown.handoffPoints +
      anchor.breakdown.responsePoints +
      anchor.breakdown.trialPoints;
    expect(anchor.trustScore).toBe(anchorSum);
    expect(anchor.trustScore).toBeGreaterThanOrEqual(90);
    expect(anchor.tierId).toBe("anchor-master");
    expect(anchor.recommendedDirectBonusPct).toBe(10);
    expect(anchor.platformActivityCredits).toBe(50);
    expect(anchor.legalNoticeKo).toContain("에스크로 예치·결제 대행 없이");

    const verifiedPro = evaluateObjectiveTrustAndBonusTier({
      onTimeDeliveryRatePct: 93,
      cleanPassRatePct: 83,
      verifiedHandoffCount: 54,
      medianResponseMinutes: 10,
      threeCutTrialPassed: true,
    });
    expect(verifiedPro.trustScore).toBeGreaterThanOrEqual(78);
    expect(verifiedPro.trustScore).toBeLessThan(90);
    expect(verifiedPro.tierId).toBe("verified-pro");
    expect(verifiedPro.recommendedDirectBonusPct).toBe(5);
    expect(verifiedPro.platformActivityCredits).toBe(35);

    const rising = evaluateObjectiveTrustAndBonusTier({
      onTimeDeliveryRatePct: 86,
      cleanPassRatePct: 76,
      verifiedHandoffCount: 25,
      medianResponseMinutes: 25,
      threeCutTrialPassed: true,
    });
    expect(rising.tierId).toBe("rising-verified");
    expect(rising.recommendedDirectBonusPct).toBe(0);
    expect(rising.platformActivityCredits).toBe(25);

    const trialPending = evaluateObjectiveTrustAndBonusTier({
      onTimeDeliveryRatePct: 89,
      cleanPassRatePct: 80,
      verifiedHandoffCount: 29,
      medianResponseMinutes: 15,
      threeCutTrialPassed: false,
    });
    expect(trialPending.tierId).toBe("trial-onboarding");
    expect(trialPending.breakdown.trialPoints).toBe(0);
    expect(trialPending.recommendedDirectBonusPct).toBe(0);
    expect(trialPending.platformActivityCredits).toBe(20);
  });

  it("글로벌 매칭 분해 평가, 3컷 트라이얼 체크리스트, SHA-256 검수 영수증을 일관되게 생성한다", async () => {
    const party: PlazaRecruitmentParty = {
      partyId: "party-sea-01",
      title: "액션 선화·밑색 글로벌 협업",
      studioName: "스튜디오 A",
      genre: "modern-fantasy",
      zone: "urgent-sub-gate",
      createdAt: "2026-12-02T00:00:00.000Z",
      slots: [
        {
          slotId: "s-1",
          roleCode: "001.003",
          requiredCount: 1,
          filledAvatarIds: [],
          budgetPerCutKrw: 18000,
          urgent: true,
        },
      ],
    };

    const manila = GLOBAL_PLAZA_SAMPLE_AVATARS.find((a) => a.id === "av-sea-ph");
    expect(manila).toBeTruthy();
    if (!manila) return;

    const breakdown = evaluateGlobalMatchBreakdown(
      party,
      party.slots[0],
      manila,
      GLOBAL_DEFAULT_TRUST_BADGES[manila.id],
    );
    expect(breakdown.roleScore).toBe(35);
    expect(breakdown.timezoneScore).toBe(15);
    expect(breakdown.totalScore).toBeGreaterThanOrEqual(90);

    expect(evaluateThreeCutTrialReadiness(["resolution", "flat-layers"]).ready).toBe(false);
    expect(
      evaluateThreeCutTrialReadiness(THREE_CUT_TRIAL_CHECKLIST.map((item) => item.id)).ready,
    ).toBe(true);

    const receiptA = await generateMilestoneVerificationReceipt({
      partyId: party.partyId,
      avatarId: manila.id,
      avatarNickname: manila.nickname,
      roleCode: "001.003",
      cutCount: 15,
      unitRateKrw: 14000,
      recommendedDirectBonusPct: 10,
      rightsBomVerified: true,
      trialPassed: true,
      approvedAtIso: "2026-12-02T04:00:00.000Z",
    });
    const receiptB = await generateMilestoneVerificationReceipt({
      partyId: party.partyId,
      avatarId: manila.id,
      avatarNickname: manila.nickname,
      roleCode: "001.003",
      cutCount: 15,
      unitRateKrw: 14000,
      recommendedDirectBonusPct: 10,
      rightsBomVerified: true,
      trialPassed: true,
      approvedAtIso: "2026-12-02T04:00:00.000Z",
    });

    expect(receiptA.feePct).toBe(0);
    expect(receiptA.settlementMode).toBe("direct-peer-settlement-no-escrow");
    expect(receiptA.baseDirectAmountKrw).toBe(210000);
    expect(receiptA.recommendedBonusAmountKrw).toBe(21000);
    expect(receiptA.referenceDirectTotalKrw).toBe(231000);
    expect(receiptA.sha256Proof).toMatch(/^[a-f0-9]{64}$/u);
    expect(receiptA.sha256Proof).toBe(receiptB.sha256Proof);
    expect(receiptA.legalGuardKo).toContain("전자금융거래법");
  });
});
