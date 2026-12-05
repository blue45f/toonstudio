/**
 * studio-layer-settlement-brief-perspectives.ts — Cross-surface v2.0 `prep-for-meetings` (30s Brief)
 * + `get-more-perspectives` (5-Advisor Risk Validation) + `focus-my-energy` (DO NOW & 10m Starter)
 * + `match-my-writing-style` (6-Dimension Voice Card) engine for:
 * 1) ProductionLayerOwnersMergeGateSuite (LAYEROWNERS Auto-Review & Protected Cut Merge Gate)
 * 2) ProductionOutsourcingSettlementGuardSuite (Escrow Settlement, Scope-Creep & 3.3% / 10% Tax Guard)
 */

import {
  isRuleMergeable,
  type LayerOwnerRule,
  type LayerOwnersMergeGateSummary,
} from "../production-hub/production-layer-owners-merge-gate-model";
import {
  calculateDivisionSettlementItem,
  type DivisionOutsourcingOrder,
  type DivisionSettlementLedgerSummary,
} from "../production-hub/production-outsourcing-settlement-guard-model";
import { deidentifyInternalDraftText } from "./fresh-ideas-quality-ecosystem";
import {
  calibratePersonalVoiceDraft,
  type AdvisorySpecialistSwapId,
  type AdvisoryStanceId,
  type CognitiveDemandTier,
  type EnergyBandwidthState,
  type VoicePresetId,
} from "./fresh-ideas-skill-chaining-engine";
import type { PaceToFreshIdeasHandoffPacket } from "./fresh-ideas-spark-pace-bridge";
import type { SurfaceAdvisorVerdict, SurfaceVoiceCardSummary } from "./studio-pace-review-perspectives-voice";
import type { SurfaceGlanceCard } from "./studio-surface-meeting-brief-bridge";

export interface LayerMergeTriagedAction {
  readonly ruleId: string;
  readonly stageLabel: string;
  readonly ownerGroup: string;
  readonly tier: CognitiveDemandTier;
  readonly estimatedMinutes: number;
  readonly urgent: boolean;
  readonly rationale: string;
  readonly microStarterStep: string;
}

export interface LayerMergeBriefAndPerspectivesReport {
  readonly lang: "ko" | "en";
  readonly energyState: EnergyBandwidthState;
  readonly hardDeadlineToday: boolean;
  readonly walkIn15m: boolean;
  readonly protectedBranchReady: boolean;
  readonly blockedRuleCount: number;
  readonly headerLine: string;
  readonly glanceCard: SurfaceGlanceCard;
  readonly mustDoItems: readonly string[];
  readonly mustKnowItems: readonly string[];
  readonly watchOutItems: readonly string[];
  readonly openingMove: string;
  readonly briefClipboardText: string;
  readonly doNowAction: LayerMergeTriagedAction | null;
  readonly energyCoachingLine: string;
  readonly voteSummary: string;
  readonly againstCount: number;
  readonly consensusVerdict: string;
  readonly faultLineRebuttal: string;
  readonly decisionFlipThreshold: string;
  readonly advisors: readonly SurfaceAdvisorVerdict[];
  readonly voiceCard: SurfaceVoiceCardSummary;
  readonly calibratedMergeMemo: string;
  readonly freshIdeasPaceSeed: PaceToFreshIdeasHandoffPacket;
}

export interface SettlementTriagedAction {
  readonly orderId: string;
  readonly orderCode: string;
  readonly stageLabel: string;
  readonly tier: CognitiveDemandTier;
  readonly estimatedMinutes: number;
  readonly urgent: boolean;
  readonly netPayoutKrw: number;
  readonly rationale: string;
  readonly microStarterStep: string;
}

export interface OutsourcingSettlementPerspectivesReport {
  readonly lang: "ko" | "en";
  readonly energyState: EnergyBandwidthState;
  readonly hardDeadlineToday: boolean;
  readonly walkIn15m: boolean;
  readonly unsettledOrderCount: number;
  readonly scopeCreepOrderCount: number;
  readonly headerLine: string;
  readonly glanceCard: SurfaceGlanceCard;
  readonly mustDoItems: readonly string[];
  readonly mustKnowItems: readonly string[];
  readonly watchOutItems: readonly string[];
  readonly openingMove: string;
  readonly briefClipboardText: string;
  readonly doNowAction: SettlementTriagedAction | null;
  readonly energyCoachingLine: string;
  readonly voteSummary: string;
  readonly againstCount: number;
  readonly consensusVerdict: string;
  readonly faultLineRebuttal: string;
  readonly decisionFlipThreshold: string;
  readonly advisors: readonly SurfaceAdvisorVerdict[];
  readonly voiceCard: SurfaceVoiceCardSummary;
  readonly calibratedSettlementMemo: string;
  readonly freshIdeasPaceSeed: PaceToFreshIdeasHandoffPacket;
}

const EN_CLICHES: readonly string[] = Object.freeze([
  "in today's fast-paced world",
  "game-changer",
  "paradigm shift",
  "unlock seamless synergy",
]);

function maskValue(text: string, lang: "ko" | "en", enabled: boolean): string {
  if (!enabled) return text;
  const maskedCodes = text.replace(/\b(?:KMG|ORD|PRJ|SEC|CONF|INT)-[A-Z0-9-]+\b/gi, lang === "en" ? "[redacted-order]" : "[주문코드-비식별]");
  if (lang === "ko") {
    return deidentifyInternalDraftText(maskedCodes).replace(/\([가-힣]{2,4}\)/g, "(담당자-비식별)");
  }
  return maskedCodes
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, "[redacted-email]")
    .replace(/\b01[016789][-.\s]?\d{3,4}[-.\s]?\d{4}\b/g, "[redacted-phone]");
}

function makeAdvisor(
  slotIndex: string,
  roleId: string,
  roleLabel: string,
  stance: AdvisoryStanceId,
  en: boolean,
  rationale: string,
): SurfaceAdvisorVerdict {
  const stanceLabel =
    stance === "for"
      ? en ? "For" : "찬성"
      : stance === "against"
        ? en ? "Against" : "반대"
        : en ? "Conditional" : "조건부 찬성";
  return { slotIndex, roleId, roleLabel, stance, stanceLabel, rationale };
}

function summarizeVotes(advisors: readonly SurfaceAdvisorVerdict[], en: boolean) {
  const forCount = advisors.filter((a) => a.stance === "for").length;
  const conditionalCount = advisors.filter((a) => a.stance === "conditional").length;
  const againstCount = advisors.filter((a) => a.stance === "against").length;
  const voteSummary = en
    ? `For ${forCount} · Conditional ${conditionalCount} · Against ${againstCount}`
    : `찬성 ${forCount} · 조건부 ${conditionalCount} · 반대 ${againstCount}`;
  return { againstCount, voteSummary };
}

function scoreEnergyTier(
  tier: CognitiveDemandTier,
  urgent: boolean,
  energyState: EnergyBandwidthState,
  hardDeadlineToday: boolean,
): number {
  let score = 0;
  if (hardDeadlineToday && urgent) {
    score += 220;
    if (tier === "deep-work") score += 90;
  }
  if (energyState === "sharp") {
    score += tier === "deep-work" ? 95 : tier === "steady-work" ? 60 : 25;
  } else if (energyState === "steady") {
    score += tier === "steady-work" ? 90 : tier === "deep-work" ? 65 : 40;
  } else {
    score += tier === "low-drain" ? 100 : tier === "steady-work" ? 50 : 10;
  }
  if (urgent) score += 30;
  return score;
}

function calibrateMemo(params: {
  readonly lang: "ko" | "en";
  readonly presetId: VoicePresetId;
  readonly customSample: string;
  readonly headline: string;
  readonly body: string;
  readonly privacyMaskEnabled: boolean;
}): { readonly voiceCard: SurfaceVoiceCardSummary; readonly text: string } {
  const { lang, presetId, customSample, headline, body, privacyMaskEnabled } = params;
  if (lang === "ko") {
    const ko = calibratePersonalVoiceDraft({
      presetId,
      customSampleKo: customSample,
      baseHeadlineKo: maskValue(headline, "ko", privacyMaskEnabled),
      baseBodyKo: maskValue(body, "ko", privacyMaskEnabled),
      privacyMaskEnabled,
    });
    return {
      voiceCard: { presetId: ko.voiceCard.presetId, sourceLabel: ko.voiceCard.sourceLabelKo, registerLabel: ko.voiceCard.registerLabelKo, cadenceLabel: ko.voiceCard.cadenceLabelKo, openingHabit: ko.voiceCard.openingHabitKo, closingHabit: ko.voiceCard.closingHabitKo },
      text: maskValue(ko.rewrittenDraftKo, "ko", privacyMaskEnabled),
    };
  }

  const trimmed = customSample.trim();
  const effective: VoicePresetId =
    trimmed.length >= 8 ? "custom-sample" : presetId === "custom-sample" ? "concise-lead" : presetId;
  let safeHead = headline.trim();
  let safeBody = body.trim();
  for (const c of EN_CLICHES) {
    const rx = new RegExp(c, "gi");
    safeHead = safeHead.replace(rx, "").trim();
    safeBody = safeBody.replace(rx, "").trim();
  }
  safeHead = maskValue(safeHead, "en", privacyMaskEnabled);
  safeBody = maskValue(safeBody, "en", privacyMaskEnabled);

  if (effective === "formal-partner") {
    return {
      voiceCard: { presetId: "formal-partner", sourceLabel: "Formal Partner & Finance Preset", registerLabel: "Professional Formal", cadenceLabel: "Structured SLA & ledger verification", openingHabit: "Direct subject header", closingHabit: "Explicit confirmation request" },
      text: `Subject: ${safeHead}\n\nHello partner team, sharing our verification note below. ${safeBody}\n\nPlease confirm sign-off within the current settlement window.`,
    };
  }
  if (effective === "warm-creator-note") {
    return {
      voiceCard: { presetId: "warm-creator-note", sourceLabel: "Warm Studio Peer Preset", registerLabel: "Warm Collaborative", cadenceLabel: "Supportive peer flow", openingHabit: "Thank-you & desk check-in", closingHabit: "Low-friction sync prompt" },
      text: `${safeHead}\n\nThanks for pushing this stage forward: ${safeBody} Let's lock the priority check first so everyone wraps smoothly.`,
    };
  }
  if (effective === "custom-sample") {
    const samplePreview = maskValue(
      trimmed.split(/[.?!\n]/)[0]?.trim().slice(0, 30) || "Custom sample",
      "en",
      privacyMaskEnabled,
    );
    return {
      voiceCard: { presetId: "custom-sample", sourceLabel: "Custom Writing Sample", registerLabel: "Sample-Matched Voice", cadenceLabel: `Mirrors sample (${samplePreview}...)`, openingHabit: "Sample-locked opener", closingHabit: "Direct next-step check" },
      text: `${safeHead}\n\n${safeBody}\n\nShare your confirmation on the priority item today.`,
    };
  }
  return {
    voiceCard: { presetId: "concise-lead", sourceLabel: "Concise Studio Lead Preset", registerLabel: "Crisp Direct", cadenceLabel: "Short active lines", openingHabit: "Decision-first lead", closingHabit: "Single immediate action" },
    text: `[Action] ${safeHead}\n${safeBody}\nNext: Clear DO NOW gate item immediately.`,
  };
}

export function buildLayerMergeGateBriefAndPerspectives(params: {
  readonly rules: readonly LayerOwnerRule[];
  readonly summary: LayerOwnersMergeGateSummary;
  readonly energyState: EnergyBandwidthState;
  readonly hardDeadlineToday: boolean;
  readonly walkIn15m?: boolean;
  readonly specialistSwap: AdvisorySpecialistSwapId;
  readonly voicePresetId: VoicePresetId;
  readonly customVoiceSample?: string;
  readonly privacyMaskEnabled?: boolean;
  readonly lang: "ko" | "en";
}): LayerMergeBriefAndPerspectivesReport {
  const { rules, summary, energyState, hardDeadlineToday, walkIn15m = false, specialistSwap, voicePresetId, customVoiceSample = "", privacyMaskEnabled = false, lang, } = params;
  const en = lang === "en";

  const blockedRules = rules.filter((r) => !isRuleMergeable(r));
  const candidates: Array<{ readonly action: LayerMergeTriagedAction; readonly score: number }> = [];

  for (const rule of blockedRules) {
    const checksFailing =
      rule.statusChecks.dpi600Verified !== "passed" ||
      rule.statusChecks.srgbProfileVerified !== "passed" ||
      rule.statusChecks.layerNamingVerified !== "passed";
    const missingApprovals = Math.max(0, rule.requiredApprovals - rule.currentApprovals);
    const tier: CognitiveDemandTier =
      checksFailing && missingApprovals > 0
        ? "deep-work"
        : checksFailing || missingApprovals > 0
          ? "steady-work"
          : "low-drain";
    const urgent = checksFailing || missingApprovals > 0;
    const stageLabel = en ? rule.stageLabelEn : rule.stageLabelKo;
    const rationale = en
      ? `${stageLabel} (${rule.ownerGroup}) needs ${missingApprovals} owner approval(s)${checksFailing ? " and spec check pass (600dpi/sRGB/naming)" : ""}.`
      : `${stageLabel}(${rule.ownerGroup}): 오너 승인 ${missingApprovals}건 미충족${checksFailing ? " 및 자동 규격 체크(600dpi·sRGB·레이어 명명) 대기" : ""}`;
    const microStarterStep =
      hardDeadlineToday || energyState === "fried"
        ? en
          ? `10m Starter: Verify layer naming & 600dpi/sRGB on ${rule.pattern}, then record ${rule.ownerGroup} sign-off.`
          : `10분 착수: ${rule.pattern} 레이어 명명·600dpi/sRGB 체크 통과 여부를 먼저 확인하고 ${rule.ownerGroup} 승인을 확정합니다.`
        : en
          ? `Inspect linked assets (${rule.linkedAssetIds.length}) and complete ${rule.ownerGroup} merge quorum.`
          : `연결 표준 소재(${rule.linkedAssetIds.length}건) 정합성을 점검한 뒤 ${rule.ownerGroup} 병합 승인을 잠급니다.`;
    const action: LayerMergeTriagedAction = {
      ruleId: rule.id,
      stageLabel,
      ownerGroup: rule.ownerGroup,
      tier,
      estimatedMinutes: tier === "deep-work" ? 20 : 12,
      urgent,
      rationale,
      microStarterStep,
    };
    candidates.push({ action, score: scoreEnergyTier(tier, urgent, energyState, hardDeadlineToday) });
  }

  candidates.sort((a, b) => b.score - a.score);
  const doNowAction = candidates[0]?.action ?? null;

  const mustDoBase =
    blockedRules.length > 0
      ? blockedRules.map((r) =>
          en
            ? `Unblock ${r.stageLabelEn} (${r.ownerGroup}: ${r.currentApprovals}/${r.requiredApprovals} approvals, rev ${r.latestRevisionHash})`
            : `${r.stageLabelKo}(${r.ownerGroup}) 병합 차단 해제 (승인 ${r.currentApprovals}/${r.requiredApprovals}, ${r.latestRevisionHash})`,
        )
      : [
          en
            ? "All LAYEROWNERS gates passed — proceed with protected master cut merge"
            : "전 공정 LAYEROWNERS 게이트 통과 완료 — 보호 마스터 원고 병합 실행",
        ];

  const mustKnowBase = [
    en
      ? `${summary.mergeableRuleCount}/${summary.totalRules} owner rules satisfied · ${summary.totalLinkedAssets} Airtable linked assets rolled up`
      : `오너 규칙 ${summary.mergeableRuleCount}/${summary.totalRules}건 충족 · Airtable 표준 소재 ${summary.totalLinkedAssets}개 롤업 연결`,
    en
      ? `Stale approvals auto-dismissed on revision push: ${summary.staleDismissedTotal} total`
      : `신규 리비전 업로드 시 Stale 승인 자동 무효화 누적 ${summary.staleDismissedTotal}건`,
  ];

  const watchOutBase =
    blockedRules.length > 0
      ? [
          en
            ? "Pushing a new layer revision resets existing owner approvals and unlocks field lock until re-verified."
            : "신규 레이어 리비전 푸시 시 기존 오너 승인이 즉시 무효화되며 재검증 전까지 필드 잠금이 해제됩니다.",
          en
            ? "Never bypass pending layer-naming or sRGB checks before master cut merge."
            : "레이어 명명 규칙·sRGB 프로파일 미통과 상태에서 마스터 병합을 강행하면 식자·후보정 스크립트가 깨집니다.",
        ]
      : [
          en
            ? "Field locks are active across all 4 layer groups; any post-lock hotfix requires fresh owner re-approval."
            : "4개 레이어 그룹 전체 필드 잠금 활성화됨 — 잠금 이후 핫픽스 업로드 시 오너 재승인이 필요합니다.",
        ];

  const cap = walkIn15m ? 1 : 2;
  const mustDoItems = mustDoBase.slice(0, cap);
  const mustKnowItems = mustKnowBase.slice(0, cap);
  const watchOutItems = watchOutBase.slice(0, cap);

  const glanceCard: SurfaceGlanceCard = Object.freeze({
    contextAndGoal: en
      ? `LAYEROWNERS Protected Merge Gate (${summary.mergeableRuleCount}/${summary.totalRules} ready)`
      : `LAYEROWNERS 보호 병합 게이트 (${summary.mergeableRuleCount}/${summary.totalRules} 충족)`,
    yourCoreMove: mustDoItems[0] ?? "",
    topRisk: watchOutItems[0] ?? "",
  });

  const openingMove = en
    ? summary.protectedBranchReady
      ? `"All ${summary.totalRules} LAYEROWNERS rules and 600dpi/sRGB checks are green with field locks engaged — ready to merge master cuts."`
      : `"Master merge holds on ${summary.blockedRuleCount} layer gate(s); let's clear ${doNowAction?.stageLabel ?? "the pending rule"} first."`
    : summary.protectedBranchReady
      ? `"${summary.totalRules}개 LAYEROWNERS 서명과 600dpi·sRGB 자동 체크, 필드 잠금이 모두 완료되어 마스터 원고 병합을 진행하겠습니다."`
      : `"현재 ${summary.blockedRuleCount}개 레이어 게이트가 미충족 상태라 ${doNowAction?.stageLabel ?? "차단 공정"} 승인·규격 통과부터 먼저 잠그겠습니다."`;

  const headerLine = en
    ? `[30s Merge Gate Brief${walkIn15m ? " · <15m Walk-In" : ""}] ${summary.mergeableRuleCount}/${summary.totalRules} Rules Ready`
    : `[30초 병합 게이트 브리프${walkIn15m ? " · <15분 압축" : ""}] 오너 규칙 ${summary.mergeableRuleCount}/${summary.totalRules} 충족`;

  const briefClipboardText = [
    headerLine,
    `- ${glanceCard.contextAndGoal} | ${glanceCard.yourCoreMove}`,
    `[01 Must Do] ${mustDoItems.join(" / ")}`,
    `[02 Must Know] ${mustKnowItems.join(" / ")}`,
    `[03 Watch Out] ${watchOutItems.join(" / ")}`,
    `[04 Opening Move] ${openingMove}`,
  ].join("\n");

  const specialistRoleLabel =
    specialistSwap === "legal-ip"
      ? en ? "Asset Rights Counsel" : "소재 라이선스 자문"
      : specialistSwap === "security"
        ? en ? "Release Gate Security" : "보호 브랜치 보안"
        : en ? "Chief Editorial PD" : "총괄 편집 PD";

  const advisors: readonly SurfaceAdvisorVerdict[] = Object.freeze([
    makeAdvisor("01", "operator", en ? "Pipeline Operator" : "공정 오퍼레이터", summary.protectedBranchReady ? "for" : "conditional", en, en
        ? summary.protectedBranchReady
          ? "All layer owners signed off and field locks prevent accidental overwrite."
          : `Clear ${doNowAction?.ownerGroup ?? "pending owner"} quorum before unlocking master merge.`
        : summary.protectedBranchReady
          ? "전 오너 그룹 서명과 필드 잠금이 일치해 병합 후 덮어쓰기 위험이 없습니다."
          : `${doNowAction?.ownerGroup ?? "미승인 오너"} 쿼럼과 규격 체크를 먼저 통과시켜야 합니다.`,
    ),
    makeAdvisor("02", "skeptic", en ? "QA Skeptic" : "품질 리스크 검증", summary.protectedBranchReady ? "for" : "against", en, en
        ? summary.protectedBranchReady
          ? "600dpi, sRGB, and layer naming checks are verified across every glob pattern."
          : `${summary.blockedRuleCount} rule(s) still fail fail-closed status checks or approval quorum.`
        : summary.protectedBranchReady
          ? "전 글롭 패턴에서 600dpi·sRGB·명명 규칙이 통과되었습니다."
          : `${summary.blockedRuleCount}개 레이어 규칙이 Fail-Closed 조건을 충족하지 못해 병합에 반대합니다.`,
    ),
    makeAdvisor(
      "03",
      specialistSwap,
      specialistRoleLabel,
      summary.protectedBranchReady ? "for" : specialistSwap === "security" ? "against" : "conditional",
      en,
      specialistSwap === "legal-ip"
        ? en
          ? `${summary.totalLinkedAssets} linked 3D/brush/font assets are rolled up cleanly in Airtable.`
          : `연결된 3D·브러시·폰트 표준 소재 ${summary.totalLinkedAssets}건의 롤업 이력이 확인됩니다.`
        : specialistSwap === "security"
          ? en
            ? summary.protectedBranchReady
              ? "Stale dismissal and field lock invariants hold on latest revision hashes."
              : "Fail-closed branch lock must stay active until unverified revision hashes are signed."
            : summary.protectedBranchReady
              ? "최신 리비전 해시 기준 Stale 무효화 및 필드 잠금 무결성이 유지됩니다."
              : "미검증 리비전 해시가 서명되기 전까지 Fail-Closed 병합 차단을 유지해야 합니다."
          : en
            ? "Color-FX lighting LUT and balloon layers stay aligned once naming check passes."
            : "후보정 조명 LUT와 말풍선 레이어 명명 체크만 통과하면 회차 연출 톤이 안정됩니다.",
    ),
    makeAdvisor("04", "customer", en ? "Downstream Desk" : "후속 공정 데스크", summary.protectedBranchReady ? "for" : "conditional", en, en
        ? "Clean layer naming prevents downstream slice and localization script failures."
        : "레이어 명명 규칙과 sRGB 통일이 보장되어야 식자·슬라이스 반출 오류가 발생하지 않습니다.",
    ),
    makeAdvisor("05", "finance", en ? "Schedule & Cost Guard" : "일정·재작업 관리", "for", en, en
        ? `Catching ${summary.staleDismissedTotal} stale approval(s) before merge saves costly post-merge rework.`
        : `병합 전 Stale 승인 ${summary.staleDismissedTotal}건을 자동 감지해 마스터 병합 후 재작업 비용을 차단합니다.`,
    ),
  ]);

  const { againstCount, voteSummary } = summarizeVotes(advisors, en);
  const consensusVerdict = en
    ? summary.protectedBranchReady
      ? `Protected merge approved (${voteSummary}) — all ${summary.totalRules} LAYEROWNERS gates locked.`
      : `Hold master merge (${voteSummary}) — resolve ${doNowAction?.stageLabel ?? "pending layer gate"} first.`
    : summary.protectedBranchReady
      ? `보호 브랜치 병합 가결 (${voteSummary}) — ${summary.totalRules}개 LAYEROWNERS 게이트 잠금 완료.`
      : `마스터 병합 보류 (${voteSummary}) — ${doNowAction?.stageLabel ?? "미충족 레이어 게이트"} 선결 필요.`;

  const faultLineRebuttal = en
    ? "Speed vs. Fail-Closed Integrity: Merging with pending layer naming saves 5 minutes now but breaks automated lettering/slice scripts downstream."
    : "속도 대 Fail-Closed 무결성 쟁점: 명명·승인 미비 상태로 조기 병합하면 당장 5분은 아끼지만 후속 식자·슬라이스 자동화에서 재작업이 발생합니다.";

  const decisionFlipThreshold = en
    ? `Flips to Merge Ready immediately when blockedRuleCount drops from ${summary.blockedRuleCount} to 0 and all 3 status checks pass.`
    : `미충족 레이어 규칙(${summary.blockedRuleCount}건)이 0건이 되고 600dpi·sRGB·명명 체크 3종이 모두 통과되면 즉시 병합 가능으로 전환됩니다.`;

  const energyCoachingLine =
    energyState === "fried"
      ? en
        ? "Low bandwidth mode: verify 1 blocked layer rule with the 10-minute starter step instead of auditing all assets at once."
        : "방전 보호 모드: 전체 소재를 한꺼번에 대조하지 말고 미충족 레이어 1건의 10분 착수 점검만 먼저 끝내세요."
      : energyState === "sharp"
        ? en
          ? "Peak focus mode: clear technical spec checks and lock multi-approver LAYEROWNERS quorum now."
          : "몰입 여유 모드: 자동 규격 체크 미통과 레이어와 다중 오너 서명 쿼럼을 지금 단번에 잠그세요."
        : en
          ? "Steady rhythm mode: close the single blocked owner rule and confirm Airtable field lock."
          : "안정 리듬 모드: 차단된 오너 규칙을 순서대로 승인·잠금 처리해 병합 게이트를 여세요.";

  const memoHeadline = en
    ? `LAYEROWNERS Merge Gate Sync (${summary.mergeableRuleCount}/${summary.totalRules} Ready)`
    : `LAYEROWNERS 보호 병합 게이트 점검 안내 (${summary.mergeableRuleCount}/${summary.totalRules} 충족)`;
  const memoBody = en
    ? doNowAction
      ? `${doNowAction.rationale} ${doNowAction.microStarterStep}`
      : `All ${summary.totalRules} layer groups passed 600dpi/sRGB/naming checks with ${summary.totalLinkedAssets} linked assets locked.`
    : doNowAction
      ? `${doNowAction.rationale}. ${doNowAction.microStarterStep}`
      : `${summary.totalRules}개 레이어 그룹 전원 600dpi·sRGB·명명 통과 및 표준 소재 ${summary.totalLinkedAssets}건 필드 잠금이 완료되었습니다.`;

  const voice = calibrateMemo({ lang, presetId: voicePresetId, customSample: customVoiceSample, headline: memoHeadline, body: memoBody, privacyMaskEnabled, });

  const freshIdeasPaceSeed: PaceToFreshIdeasHandoffPacket = Object.freeze({
    handoffId: `layer-merge-gate-${summary.mergeableRuleCount}-${summary.totalRules}`,
    presetId: "weekly-60",
    episodeLabel: en ? "Protected Cut Merge Gate" : "보호 회차 레이어 병합",
    targetCuts: 60,
    daysRemaining: summary.protectedBranchReady ? 4 : 2,
    dailyRequiredUnits: Math.max(2, summary.blockedRuleCount * 3),
    overallPct: Math.round((summary.mergeableRuleCount / Math.max(1, summary.totalRules)) * 100),
    paceStatus: summary.protectedBranchReady ? "steady" : "tight",
    bottleneckStageId: "color",
    bottleneckStageLabelKo: "레이어 병합 게이트",
    bottleneckStageLabelEn: "Layer Merge Gate",
    bottleneckPct: Math.round((summary.mergeableRuleCount / Math.max(1, summary.totalRules)) * 100),
    recommendedCoreLensId: "practical-playbook",
    recommendedLensIndex: 3,
    recommendedCutCount: 3,
    prescriptionKo: `LAYEROWNERS 병합 게이트(${summary.mergeableRuleCount}/${summary.totalRules}) 운영 노하우를 3컷 스튜디오 파이프라인 시드로 확장합니다.`,
    prescriptionEn: `Turn LAYEROWNERS merge gate (${summary.mergeableRuleCount}/${summary.totalRules}) workflow into a 3-cut studio playbook seed.`,
    sourceTitleKo: en ? "LAYEROWNERS Merge Gate Playbook" : "LAYEROWNERS 보호 병합 게이트 브리프",
    sourceContentKo: `${briefClipboardText}\n\n${voice.text}`,
    createdAtIso: "2026-12-06T00:00:00.000Z",
  });

  return Object.freeze({ lang, energyState, hardDeadlineToday, walkIn15m, protectedBranchReady: summary.protectedBranchReady, blockedRuleCount: summary.blockedRuleCount, headerLine, glanceCard, mustDoItems, mustKnowItems, watchOutItems, openingMove, briefClipboardText, doNowAction, energyCoachingLine, voteSummary, againstCount, consensusVerdict, faultLineRebuttal, decisionFlipThreshold, advisors, voiceCard: voice.voiceCard, calibratedMergeMemo: voice.text, freshIdeasPaceSeed, });
}

export function buildOutsourcingSettlementPerspectivesAndVoice(params: {
  readonly orders: readonly DivisionOutsourcingOrder[];
  readonly summary: DivisionSettlementLedgerSummary;
  readonly energyState: EnergyBandwidthState;
  readonly hardDeadlineToday: boolean;
  readonly walkIn15m?: boolean;
  readonly specialistSwap: AdvisorySpecialistSwapId;
  readonly voicePresetId: VoicePresetId;
  readonly customVoiceSample?: string;
  readonly privacyMaskEnabled?: boolean;
  readonly lang: "ko" | "en";
}): OutsourcingSettlementPerspectivesReport {
  const { orders, summary, energyState, hardDeadlineToday, walkIn15m = false, specialistSwap, voicePresetId, customVoiceSample = "", privacyMaskEnabled = false, lang, } = params;
  const en = lang === "en";

  const unsettledOrders = orders.filter((o) => o.escrowState !== "released-settled");
  const candidates: Array<{ readonly action: SettlementTriagedAction; readonly score: number }> = [];

  for (const order of unsettledOrders) {
    const calc = calculateDivisionSettlementItem(order);
    const tier: CognitiveDemandTier =
      calc.scopeCreepDetected && order.escrowState === "escrow-funded"
        ? "deep-work"
        : order.escrowState === "inspection-gate"
          ? "steady-work"
          : "low-drain";
    const urgent = order.escrowState === "inspection-gate" || calc.scopeCreepDetected;
    const stageLabel = en ? order.stageLabelEn : order.stageLabelKo;
    const safeOrderCode = maskValue(order.orderCode, lang, privacyMaskEnabled);
    const taxDesc =
      order.taxMode === "freelancer-withholding-3.3"
        ? en ? "3.3% withholding deducted" : "3.3% 원천징수 공제"
        : en ? "10% corporate VAT invoice" : "법인 10% 세금계산서";
    const rationale = en
      ? `${stageLabel} (${safeOrderCode}): ${order.escrowState === "inspection-gate" ? "Inspection gate ready" : "Escrow funded"}${calc.scopeCreepDetected ? ` · +${calc.excessRevisionRounds} excess rev (${calc.revisionSurchargeKrw.toLocaleString("en-US")} KRW)` : ""} · ${taxDesc}.`
      : `${stageLabel}(${safeOrderCode}): ${order.escrowState === "inspection-gate" ? "검수 게이트 승인 대기" : "에스크로 예치 중"}${calc.scopeCreepDetected ? ` · 초과 수정 +${calc.excessRevisionRounds}회(${calc.revisionSurchargeKrw.toLocaleString("ko-KR")}원)` : ""} · ${taxDesc}`;
    const microStarterStep =
      hardDeadlineToday || energyState === "fried"
        ? en
          ? `10m Starter: Verify ${order.contractedCuts} cuts & revision round count (${order.requestedRevisionRounds}/${order.freeRevisionRoundsIncluded}) on ${safeOrderCode}, then approve settlement.`
          : `10분 착수: ${safeOrderCode} 납품 컷수(${order.contractedCuts}컷)와 수정 횟수(${order.requestedRevisionRounds}/${order.freeRevisionRoundsIncluded}회)만 먼저 대조하고 정산 승인으로 넘깁니다.`
        : en
          ? `Confirm ${taxDesc} receipt and release ${calc.netPayoutOrInvoiceKrw.toLocaleString("en-US")} KRW escrow.`
          : `${taxDesc} 증빙을 확인하고 실지급·청구액 ${calc.netPayoutOrInvoiceKrw.toLocaleString("ko-KR")}원 에스크로를 확정합니다.`;

    const action: SettlementTriagedAction = {
      orderId: order.id,
      orderCode: safeOrderCode,
      stageLabel,
      tier,
      estimatedMinutes: tier === "deep-work" ? 20 : 10,
      urgent,
      netPayoutKrw: calc.netPayoutOrInvoiceKrw,
      rationale,
      microStarterStep,
    };
    candidates.push({ action, score: scoreEnergyTier(tier, urgent, energyState, hardDeadlineToday) });
  }

  candidates.sort((a, b) => b.score - a.score);
  const doNowAction = candidates[0]?.action ?? null;

  const mustDoBase =
    unsettledOrders.length > 0
      ? unsettledOrders.map((o) => {
          const calc = calculateDivisionSettlementItem(o);
          const safeCode = maskValue(o.orderCode, lang, privacyMaskEnabled);
          return en
            ? `Review & settle ${o.stageLabelEn} (${safeCode}, net ${calc.netPayoutOrInvoiceKrw.toLocaleString("en-US")} KRW)`
            : `${o.stageLabelKo}(${safeCode}) 검수·에스크로 정산 확정 (실지급·청구 ${calc.netPayoutOrInvoiceKrw.toLocaleString("ko-KR")}원)`;
        })
      : [
          en
            ? "All 4 outsourcing escrow orders settled — archive withholding & VAT receipts"
            : "전 공정 외주 에스크로 4건 정산 완료 — 원천징수 영수증·세금계산서 원장 보관",
        ];

  const mustKnowBase = [
    en
      ? `Net disbursement ${summary.totalNetDisbursementKrw.toLocaleString("en-US")} KRW (3.3% withholding -${summary.totalWithholdingTaxKrw.toLocaleString("en-US")} KRW · 10% VAT +${summary.totalVatKrw.toLocaleString("en-US")} KRW)`
      : `실지급·청구 총액 ${summary.totalNetDisbursementKrw.toLocaleString("ko-KR")}원 (3.3% 원천징수 -${summary.totalWithholdingTaxKrw.toLocaleString("ko-KR")}원 · 법인 부가세 +${summary.totalVatKrw.toLocaleString("ko-KR")}원)`,
    en
      ? `Scope-creep surcharge orders: ${summary.scopeCreepOrderCount} (${summary.totalRevisionSurchargeKrw.toLocaleString("en-US")} KRW included)`
      : `무료 수정 초과 할증 ${summary.scopeCreepOrderCount}건 (${summary.totalRevisionSurchargeKrw.toLocaleString("ko-KR")}원 반영됨)`,
  ];

  const watchOutBase =
    summary.scopeCreepOrderCount > 0
      ? [
          en
            ? "Obtain written partner agreement on excess revision surcharges before releasing escrow."
            : "무료 수정 횟수 초과 할증액은 에스크로 지급 확정 전 파트너와 서면 합의를 먼저 남겨야 분쟁을 예방합니다.",
          en
            ? "Do not mix 3.3% freelancer withholding receipts with 10% corporate postpaid tax invoices."
            : "프리랜서 3.3% 원천징수 영수증과 법인 10% 전자세금계산서 증빙 항목이 혼입되지 않도록 분리 정산하세요.",
        ]
      : [
          en
            ? "Zero excess revision surcharges active — verify final C2PA/PSD deliverables before closing ledger."
            : "초과 수정 할증 0건 — 원장 마감 전 최종 원본 레이어·납품 규격만 확인하세요.",
        ];

  const cap = walkIn15m ? 1 : 2;
  const mustDoItems = mustDoBase.slice(0, cap);
  const mustKnowItems = mustKnowBase.slice(0, cap);
  const watchOutItems = watchOutBase.slice(0, cap);

  const glanceCard: SurfaceGlanceCard = Object.freeze({
    contextAndGoal: en
      ? `Outsourcing Escrow Ledger (${summary.settledOrderCount}/${summary.totalOrders} settled)`
      : `외주 에스크로 정산 원장 (${summary.settledOrderCount}/${summary.totalOrders} 정산 완료)`,
    yourCoreMove: mustDoItems[0] ?? "",
    topRisk: watchOutItems[0] ?? "",
  });

  const openingMove = en
    ? unsettledOrders.length === 0
      ? `"All ${summary.totalOrders} outsourcing orders are settled cleanly with withholding and VAT split verified."`
      : `"Sharing settlement check: ${unsettledOrders.length} order(s) pending release, including ${summary.scopeCreepOrderCount} revision surcharge item(s) to confirm first."`
    : unsettledOrders.length === 0
      ? `"외주 ${summary.totalOrders}건 모두 원천징수·부가세 증빙 분리가 완료되어 정산 원장을 마감하겠습니다."`
      : `"현재 미정산 에스크로 ${unsettledOrders.length}건(수정 초과 할증 ${summary.scopeCreepOrderCount}건 포함) 검수 및 지급 확정을 순서대로 진행하겠습니다."`;

  const headerLine = en
    ? `[30s Settlement Guard Brief${walkIn15m ? " · <15m Walk-In" : ""}] ${summary.settledOrderCount}/${summary.totalOrders} Settled`
    : `[30초 외주 정산 가드 브리프${walkIn15m ? " · <15분 압축" : ""}] 정산 ${summary.settledOrderCount}/${summary.totalOrders} 완료`;

  const briefClipboardText = [
    headerLine,
    `- ${glanceCard.contextAndGoal} | ${glanceCard.yourCoreMove}`,
    `[01 Must Do] ${mustDoItems.join(" / ")}`,
    `[02 Must Know] ${mustKnowItems.join(" / ")}`,
    `[03 Watch Out] ${watchOutItems.join(" / ")}`,
    `[04 Opening Move] ${openingMove}`,
  ].join("\n");

  const specialistRoleLabel =
    specialistSwap === "legal-ip"
      ? en ? "Contract & Tax Counsel" : "표준계약·세무 자문"
      : specialistSwap === "security"
        ? en ? "Escrow Compliance" : "에스크로 내부통제"
        : en ? "Production Line PD" : "제작 총괄 PD";

  const allSettled = unsettledOrders.length === 0;
  const advisors: readonly SurfaceAdvisorVerdict[] = Object.freeze([
    makeAdvisor("01", "operator", en ? "Production Operator" : "제작 운영 리드", allSettled ? "for" : "conditional", en, en
        ? allSettled
          ? "All stage deliverables passed inspection and escrow gates are closed."
          : `Complete inspection sign-off on ${doNowAction?.stageLabel ?? "pending order"} before payout.`
        : allSettled
          ? "전 공정 납품 검수와 에스크로 지급 처리가 일치합니다."
          : `${doNowAction?.stageLabel ?? "미정산 발주건"} 납품 검수 승인을 먼저 완료한 뒤 지급하세요.`,
    ),
    makeAdvisor("02", "skeptic", en ? "Scope-Creep Auditor" : "수정 할증 감사", summary.scopeCreepOrderCount > 0 && !allSettled ? "against" : "for", en, en
        ? summary.scopeCreepOrderCount > 0 && !allSettled
          ? `${summary.scopeCreepOrderCount} order(s) exceed free revision rounds (${summary.totalRevisionSurchargeKrw.toLocaleString("en-US")} KRW surcharge); lock partner confirmation before payout.`
          : "Revision round counts and surcharge calculations are reconciled."
        : summary.scopeCreepOrderCount > 0 && !allSettled
          ? `무료 수정 초과 ${summary.scopeCreepOrderCount}건(${summary.totalRevisionSurchargeKrw.toLocaleString("ko-KR")}원)의 차수 확인 전 일괄 정산에 반대합니다.`
          : "무료 수정 차수와 초과 할증 정산 내역이 정확히 대조되었습니다.",
    ),
    makeAdvisor(
      "03",
      specialistSwap,
      specialistRoleLabel,
      allSettled ? "for" : "conditional",
      en,
      specialistSwap === "legal-ip"
        ? en
          ? "3.3% withholding vs. 10% corporate VAT tax modes match statutory artist contract rules."
          : "프리랜서 3.3% 원천징수와 법인 10% 세금계산서 분리가 표준 외주 계약 요건에 부합합니다."
        : specialistSwap === "security"
          ? en
            ? "Escrow state transitions preserve an auditable funded → inspection → settled trail."
            : "예치 → 검수 게이트 → 정산 완료 3단계 전이로 자금 집행 감사 추적이 보장됩니다."
          : en
            ? "Paying excess revision surcharges fairly keeps action & VFX specialists retained for peak episodes."
            : "전투·각성 VFX 공정의 초과 수정 할증을 투명하게 정산해야 핵심 파트너 이탈을 막을 수 있습니다.",
    ),
    makeAdvisor("04", "customer", en ? "Partner Artist Lens" : "외주 파트너 관점", "for", en, en
        ? "Transparent cut-rate × difficulty × revision surcharge breakdown builds high partner trust."
        : "컷 단가·난이도 할증·수정 할증 산식이 투명하게 공개되어 파트너 신뢰도가 높습니다.",
    ),
    makeAdvisor("05", "finance", en ? "Studio Finance" : "스튜디오 재무", allSettled || summary.scopeCreepOrderCount === 0 ? "for" : "conditional", en, en
        ? `Total net disbursement ${summary.totalNetDisbursementKrw.toLocaleString("en-US")} KRW fits episode budget with tax split separated.`
        : `실지급·청구 총액 ${summary.totalNetDisbursementKrw.toLocaleString("ko-KR")}원 기준 원천세·부가세 분개 검증이 완료되었습니다.`,
    ),
  ]);

  const { againstCount, voteSummary } = summarizeVotes(advisors, en);
  const consensusVerdict = en
    ? allSettled
      ? `Escrow ledger closed (${voteSummary}) — all ${summary.totalOrders} orders settled.`
      : `Staged release recommended (${voteSummary}) — clear ${doNowAction?.orderCode ?? "inspection order"} first.`
    : allSettled
      ? `정산 원장 마감 가결 (${voteSummary}) — 전 공정 ${summary.totalOrders}건 정산 완료.`
      : `단계별 정산 권고 (${voteSummary}) — ${doNowAction?.orderCode ?? "검수 대기건"} 우선 확정.`,

  faultLineRebuttal = en
    ? "One-Click Bulk Release vs. Surcharge Audit: Releasing escrow before confirming excess revision rounds risks post-payout invoice disputes."
    : "일괄 즉시 정산 대 초과 수정 대조 쟁점: 수정 차수 합의 없이 일괄 지급하면 정산 후 추가 세금계산서·원천세 정정 분쟁이 발생할 수 있습니다.",

  decisionFlipThreshold = en
    ? `Flips to Unconditional Ledger Close when unsettled orders drop from ${unsettledOrders.length} to 0 with revision surcharges (${summary.totalRevisionSurchargeKrw.toLocaleString("en-US")} KRW) signed off.`
    : `미정산 발주(${unsettledOrders.length}건)가 0건이 되고 초과 수정 할증(${summary.totalRevisionSurchargeKrw.toLocaleString("ko-KR")}원) 검수 확인이 완료되면 즉시 마감 승인으로 전환됩니다.`;

  const energyCoachingLine =
    energyState === "fried"
      ? en
        ? "Low bandwidth mode: verify 1 unsettled order's cut & revision count in 10 minutes before touching tax exports."
        : "방전 보호 모드: 전체 세무 원장을 한 번에 보지 말고 미정산 1건의 컷수·수정 차수만 10분 안에 대조하세요."
      : energyState === "sharp"
        ? en
          ? "Peak focus mode: reconcile scope-creep revision surcharges and lock corporate VAT / 3.3% withholding splits now."
          : "몰입 여유 모드: 초과 수정 할증 발주건과 법인 부가세·3.3% 원천세 대조를 지금 깔끔하게 마무리하세요."
        : en
          ? "Steady rhythm mode: release inspection-ready escrow orders first and send partner settlement notes."
          : "안정 리듬 모드: 검수 게이트 대기 건부터 정산 확정하고 파트너 정산 안내 메모를 발송하세요.";

  const memoHeadline = en
    ? `Outsourcing Settlement & Tax Breakdown (${summary.settledOrderCount}/${summary.totalOrders} Settled)`
    : `분업 외주 검수 및 에스크로 정산 안내 (${summary.settledOrderCount}/${summary.totalOrders} 완료)`;
  const memoBody = en
    ? doNowAction
      ? `${doNowAction.rationale} Net amount: ${doNowAction.netPayoutKrw.toLocaleString("en-US")} KRW.`
      : `All ${summary.totalOrders} orders are settled (total net ${summary.totalNetDisbursementKrw.toLocaleString("en-US")} KRW) with withholding and VAT statements ready.`
    : doNowAction
      ? `${doNowAction.rationale}. 확정 실지급·청구 예정액은 ${doNowAction.netPayoutKrw.toLocaleString("ko-KR")}원입니다.`
      : `총 ${summary.totalOrders}건 정산 확정(실지급·청구 총액 ${summary.totalNetDisbursementKrw.toLocaleString("ko-KR")}원) 및 원천징수·세금계산서 증빙 정리가 완료되었습니다.`;

  const voice = calibrateMemo({ lang, presetId: voicePresetId, customSample: customVoiceSample, headline: memoHeadline, body: memoBody, privacyMaskEnabled, });

  const freshIdeasPaceSeed: PaceToFreshIdeasHandoffPacket = Object.freeze({
    handoffId: `outsourcing-settlement-${summary.settledOrderCount}-${summary.scopeCreepOrderCount}`,
    presetId: "weekly-60",
    episodeLabel: en ? "Division Outsourcing Ledger" : "분업 외주 정산 원장",
    targetCuts: 60,
    daysRemaining: allSettled ? 5 : 2,
    dailyRequiredUnits: Math.max(2, unsettledOrders.length * 2),
    overallPct: Math.round((summary.settledOrderCount / Math.max(1, summary.totalOrders)) * 100),
    paceStatus: summary.scopeCreepOrderCount > 0 && !allSettled ? "tight" : "steady",
    bottleneckStageId: "lineart",
    bottleneckStageLabelKo: "외주 검수·정산",
    bottleneckStageLabelEn: "Outsourcing Settlement",
    bottleneckPct: Math.round((summary.settledOrderCount / Math.max(1, summary.totalOrders)) * 100),
    recommendedCoreLensId: "counter-consensus",
    recommendedLensIndex: 2,
    recommendedCutCount: 3,
    prescriptionKo: `웹툰 분업 외주 수정 횟수 가드·투명 정산(${summary.settledOrderCount}/${summary.totalOrders}) 사례를 3컷 스튜디오 운영 인사이트 시드로 전환합니다.`,
    prescriptionEn: `Turn webtoon division scope-guard & escrow settlement (${summary.settledOrderCount}/${summary.totalOrders}) into a 3-cut studio ops seed.`,
    sourceTitleKo: en ? "Outsourcing Scope Guard & Settlement Brief" : "분업 외주 수정 가드·정산 브리프",
    sourceContentKo: `${briefClipboardText}\n\n${voice.text}`,
    createdAtIso: "2026-12-06T00:00:00.000Z",
  });

  return Object.freeze({ lang, energyState, hardDeadlineToday, walkIn15m, unsettledOrderCount: unsettledOrders.length, scopeCreepOrderCount: summary.scopeCreepOrderCount, headerLine, glanceCard, mustDoItems, mustKnowItems, watchOutItems, openingMove, briefClipboardText, doNowAction, energyCoachingLine, voteSummary, againstCount, consensusVerdict, faultLineRebuttal, decisionFlipThreshold, advisors, voiceCard: voice.voiceCard, calibratedSettlementMemo: voice.text, freshIdeasPaceSeed, });
}
