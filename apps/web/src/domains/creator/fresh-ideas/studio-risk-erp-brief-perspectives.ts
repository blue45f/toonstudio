/**
 * studio-risk-erp-brief-perspectives.ts — Cross-surface v2.0 `prep-for-meetings` (30s Brief)
 * + `focus-my-energy` (DO NOW & 10m Starter) + `get-more-perspectives` (5-Advisor Scenario Check)
 * + `match-my-writing-style` (6-Dimension Voice Card) engine for:
 * 1) ProductionRiskIntelligencePanel (Predictive Deadline, Dependency, Capacity & Revision Risk Outlook)
 * 2) ProductionStudioErpBottleneckSuite (Multi-Series Coloring Delay Radar, Assistant Rebalance & MG/RS)
 */

import type {
  ProductionRiskIntelligence,
  ProductionRiskSignalKind,
} from "../production-hub/production-risk-intelligence";
import type {
  AssistantBottleneckDiagnosis,
  MultiSeriesFleetSummary,
  StudioMgRsSettlementResult,
} from "../production-hub/production-studio-erp-bottleneck-model";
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

export interface RiskTriagedSignalAction {
  readonly signalId: string;
  readonly kind: ProductionRiskSignalKind;
  readonly label: string;
  readonly tier: CognitiveDemandTier;
  readonly canRegister: boolean;
  readonly urgent: boolean;
  readonly rationale: string;
  readonly microStarterStep: string;
}

export interface RiskIntelligenceBriefPerspectivesReport {
  readonly lang: "ko" | "en";
  readonly energyState: EnergyBandwidthState;
  readonly hardDeadlineToday: boolean;
  readonly walkIn15m: boolean;
  readonly highOrCriticalCount: number;
  readonly predictedOverrunTaskCount: number;
  readonly headerLine: string;
  readonly glanceCard: SurfaceGlanceCard;
  readonly mustDoItems: readonly string[];
  readonly mustKnowItems: readonly string[];
  readonly watchOutItems: readonly string[];
  readonly openingMove: string;
  readonly briefClipboardText: string;
  readonly doNowSignal: RiskTriagedSignalAction | null;
  readonly energyCoachingLine: string;
  readonly voteSummary: string;
  readonly againstCount: number;
  readonly consensusVerdict: string;
  readonly faultLineRebuttal: string;
  readonly decisionFlipThreshold: string;
  readonly advisors: readonly SurfaceAdvisorVerdict[];
  readonly voiceCard: SurfaceVoiceCardSummary;
  readonly calibratedRiskMemo: string;
  readonly freshIdeasPaceSeed: PaceToFreshIdeasHandoffPacket;
}

export interface ErpBottleneckTriagedAction {
  readonly assistantId: string;
  readonly assistantLabel: string;
  readonly tier: CognitiveDemandTier;
  readonly utilizationPercent: number;
  readonly wipCutCount: number;
  readonly urgent: boolean;
  readonly rationale: string;
  readonly microStarterStep: string;
}

export interface StudioErpBottleneckPerspectivesReport {
  readonly lang: "ko" | "en";
  readonly energyState: EnergyBandwidthState;
  readonly hardDeadlineToday: boolean;
  readonly walkIn15m: boolean;
  readonly coloringDelayedCount: number;
  readonly criticalBottleneckCount: number;
  readonly headerLine: string;
  readonly glanceCard: SurfaceGlanceCard;
  readonly mustDoItems: readonly string[];
  readonly mustKnowItems: readonly string[];
  readonly watchOutItems: readonly string[];
  readonly openingMove: string;
  readonly briefClipboardText: string;
  readonly doNowAction: ErpBottleneckTriagedAction | null;
  readonly energyCoachingLine: string;
  readonly voteSummary: string;
  readonly againstCount: number;
  readonly consensusVerdict: string;
  readonly faultLineRebuttal: string;
  readonly decisionFlipThreshold: string;
  readonly advisors: readonly SurfaceAdvisorVerdict[];
  readonly voiceCard: SurfaceVoiceCardSummary;
  readonly calibratedErpMemo: string;
  readonly freshIdeasPaceSeed: PaceToFreshIdeasHandoffPacket;
}

const EN_CLICHES: readonly string[] = Object.freeze([
  "in today's fast-paced world",
  "game-changer",
  "paradigm shift",
  "unlock seamless synergy",
]);

const KIND_EN: Readonly<Record<ProductionRiskSignalKind, string>> = Object.freeze({
  blocker: "Blocker Gate",
  "deadline-overrun": "Projected Deadline Overrun",
  "dependency-chain": "Upstream Dependency Chain",
  capacity: "Assignee Capacity Overload",
  uncertainty: "Effort Variance",
  "review-bottleneck": "Review Queue Bottleneck",
  "revision-gap": "Revision Lineage Gap",
  "release-buffer": "Release Buffer Low",
  registered: "Registered Risk",
});

function stripHangulForEn(text: string, fallback: string): string {
  const cleaned = text.replace(/[\u3131-\u318E\uAC00-\uD7A3]+/g, "").replace(/\s{2,}/g, " ").trim();
  return cleaned.length >= 3 ? cleaned : fallback;
}

function maskValue(text: string, lang: "ko" | "en", enabled: boolean): string {
  if (!enabled) return text;
  const codeMasked = text.replace(
    /\b(?:KNZ|JDM|SPN|PRJ|SEC|CONF|INT)-[A-Z0-9-]+\b/gi,
    lang === "en" ? "[redacted-code]" : "[파트너코드-비식별]",
  );
  if (lang === "ko") {
    return deidentifyInternalDraftText(codeMasked).replace(
      /[가-힣]{2,4}\s*(어시|작가|리드|팀장)/g,
      "[담당자-비식별]",
    );
  }
  return codeMasked
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, "[redacted-email]")
    .replace(/\b01[016789][-.\s]?\d{3,4}[-.\s]?\d{4}\b/g, "[redacted-phone]")
    .replace(/\bast-[a-z0-9-]+\b/gi, "[redacted-seat]");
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
    stance === "for" ? (en ? "For" : "찬성") : stance === "against" ? (en ? "Against" : "반대") : en ? "Conditional" : "조건부 찬성";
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
  if (energyState === "sharp") score += tier === "deep-work" ? 95 : tier === "steady-work" ? 60 : 25;
  else if (energyState === "steady") score += tier === "steady-work" ? 90 : tier === "deep-work" ? 65 : 40;
  else score += tier === "low-drain" ? 100 : tier === "steady-work" ? 50 : 10;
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
  const effective: VoicePresetId = trimmed.length >= 8 ? "custom-sample" : presetId === "custom-sample" ? "concise-lead" : presetId;
  let safeHead = stripHangulForEn(headline, "Studio Risk & Bottleneck Sync");
  let safeBody = stripHangulForEn(body, "Priority mitigation ready for execution.");
  for (const c of EN_CLICHES) {
    const rx = new RegExp(c, "gi");
    safeHead = safeHead.replace(rx, "").trim();
    safeBody = safeBody.replace(rx, "").trim();
  }
  safeHead = maskValue(safeHead, "en", privacyMaskEnabled);
  safeBody = maskValue(safeBody, "en", privacyMaskEnabled);

  if (effective === "formal-partner") {
    return {
      voiceCard: { presetId: "formal-partner", sourceLabel: "Formal Desk Escalation Preset", registerLabel: "Professional Formal", cadenceLabel: "Structured risk & SLA checkpoint", openingHabit: "Direct subject header", closingHabit: "Explicit response window" },
      text: `Subject: ${safeHead}\n\nHello desk leads, sharing our predictive risk and bottleneck check below. ${safeBody}\n\nPlease confirm mitigation ownership within today's review window.`,
    };
  }
  if (effective === "warm-creator-note") {
    return {
      voiceCard: { presetId: "warm-creator-note", sourceLabel: "Warm Studio Peer Preset", registerLabel: "Warm Collaborative", cadenceLabel: "Supportive peer flow", openingHabit: "Early heads-up check-in", closingHabit: "Low-friction sync prompt" },
      text: `${safeHead}\n\nEarly heads-up so nobody gets surprised near deadline: ${safeBody} Let's clear the top item first and keep our buffer healthy.`,
    };
  }
  if (effective === "custom-sample") {
    const samplePreview = maskValue(stripHangulForEn(trimmed.split(/[.?!\n]/)[0]?.trim().slice(0, 30) || "", "Custom sample"), "en", privacyMaskEnabled);
    return {
      voiceCard: { presetId: "custom-sample", sourceLabel: "Custom Writing Sample", registerLabel: "Sample-Matched Voice", cadenceLabel: `Mirrors sample (${samplePreview}...)`, openingHabit: "Sample-locked opener", closingHabit: "Direct next-step check" },
      text: `${safeHead}\n\n${safeBody}\n\nShare your call on the priority mitigation today.`,
    };
  }
  return {
    voiceCard: { presetId: "concise-lead", sourceLabel: "Concise Studio Lead Preset", registerLabel: "Crisp Direct", cadenceLabel: "Short active lines", openingHabit: "Decision-first lead", closingHabit: "Single immediate action" },
    text: `[Risk Sync] ${safeHead}\n${safeBody}\nNext: Execute DO NOW mitigation immediately.`,
  };
}

export function buildRiskIntelligenceBriefAndPerspectives(params: {
  readonly intelligence: ProductionRiskIntelligence;
  readonly canEdit: boolean;
  readonly energyState: EnergyBandwidthState;
  readonly hardDeadlineToday: boolean;
  readonly walkIn15m?: boolean;
  readonly specialistSwap: AdvisorySpecialistSwapId;
  readonly voicePresetId: VoicePresetId;
  readonly customVoiceSample?: string;
  readonly privacyMaskEnabled?: boolean;
  readonly lang: "ko" | "en";
}): RiskIntelligenceBriefPerspectivesReport {
  const { intelligence, canEdit, energyState, hardDeadlineToday, walkIn15m = false, specialistSwap, voicePresetId, customVoiceSample = "", privacyMaskEnabled = false, lang } = params;
  const en = lang === "en";

  const highOrCriticalCount = intelligence.criticalCount + intelligence.highCount;
  const candidates: Array<{ readonly action: RiskTriagedSignalAction; readonly score: number }> = [];

  for (const sig of intelligence.signals.slice(0, 12)) {
    const tier: CognitiveDemandTier =
      sig.kind === "deadline-overrun" || sig.kind === "dependency-chain" || sig.kind === "blocker"
        ? "deep-work"
        : sig.kind === "capacity" || sig.kind === "review-bottleneck"
          ? "steady-work"
          : "low-drain";
    const urgent = sig.severity === "critical" || sig.severity === "high";
    const canRegister = canEdit && sig.source === "derived" && !sig.existingRiskId;
    const label = en ? `${KIND_EN[sig.kind]} (${sig.severity.toUpperCase()})` : maskValue(sig.title, "ko", privacyMaskEnabled);
    const delayNote =
      sig.projectedDelayDays !== null && sig.projectedDelayDays > 0
        ? en ? ` (+${sig.projectedDelayDays}d projected overrun)` : ` (+${sig.projectedDelayDays}일 지연 예측)`
        : "";
    const rationale = en
      ? `${label}${delayNote} · Score ${sig.score}/100 · ${canRegister ? "Ready to register into planning risk log" : "Tracked in risk outlook"}`
      : `${label}${delayNote} · 위험 점수 ${sig.score}/100 · ${canRegister ? "공식 제작 위험 즉시 등록 가능" : "추적 중인 신호"}`;
    const microStarterStep =
      hardDeadlineToday || energyState === "fried"
        ? en
          ? `10m Starter: Register ${KIND_EN[sig.kind]} (${sig.id}) and assign 1 owner response before touching downstream tasks.`
          : `10분 착수: '${label}' 신호를 공식 위험으로 먼저 등록하고 담당자 대응 1건만 지정합니다.`
        : en
          ? `Inspect upstream dependency/capacity on ${sig.id} and lock mitigation response.`
          : `'${label}'의 선행 작업·가용량을 점검하고 작업 분할 또는 일정 조정을 확정합니다.`;

    const action: RiskTriagedSignalAction = { signalId: sig.id, kind: sig.kind, label, tier, canRegister, urgent, rationale, microStarterStep };
    candidates.push({ action, score: scoreEnergyTier(tier, urgent, energyState, hardDeadlineToday) + (canRegister ? 20 : 0) + Math.round(sig.score / 5) });
  }

  candidates.sort((a, b) => b.score - a.score);
  const doNowSignal = candidates[0]?.action ?? null;

  const mustDoBase =
    doNowSignal
      ? [
          doNowSignal.rationale,
          en
            ? `Clear ${intelligence.predictedOverrunTaskCount} projected overrun task(s) and ${intelligence.dependencyBottleneckCount} dependency bottleneck(s)`
            : `예측 마감 초과 ${intelligence.predictedOverrunTaskCount}건 및 의존성 병목 ${intelligence.dependencyBottleneckCount}건 우선 완화`,
        ]
      : [
          en
            ? "Zero active risk signals — maintain current release buffer and revision lineage"
            : "활성 예측 위험 0건 — 현재 연재 버퍼와 리비전 추적 기준 유지",
        ];

  const mustKnowBase = [
    en
      ? `Critical/High signals: ${highOrCriticalCount} (Critical ${intelligence.criticalCount} · High ${intelligence.highCount}) · Capacity risks: ${intelligence.capacityRiskCount}`
      : `긴급·높음 신호 ${highOrCriticalCount}건 (긴급 ${intelligence.criticalCount} · 높음 ${intelligence.highCount}) · 배정·용량 위험 ${intelligence.capacityRiskCount}건`,
    en
      ? `Revision lineage gaps: ${intelligence.revisionGapCount} · Ready to register: ${intelligence.registrationReadyCount}`
      : `리비전 연결 누락 ${intelligence.revisionGapCount}건 · 공식 위험 등록 대기 ${intelligence.registrationReadyCount}건`,
  ];

  const watchOutBase =
    highOrCriticalCount > 0
      ? [
          en
            ? "Unregistered derived signals stay invisible on the shared risk response ledger until registered."
            : "파생 예측 신호는 공식 위험으로 등록하기 전까지 팀 대응 원장에 기록되지 않으므로 긴급 신호부터 등록하세요.",
          en
            ? "Fixing a downstream task without clearing its upstream dependency bottleneck will slip again."
            : "선행 의존성 병목을 풀지 않고 후행 작업 일정만 당기면 마감이 다시 밀립니다.",
        ]
      : [
          en
            ? "Re-evaluate outlook whenever episode cut count or assignee availability changes."
            : "회차 목표 컷 수나 작업자 가용 시간이 바뀌면 예측 신호를 다시 점검하세요.",
        ];

  const cap = walkIn15m ? 1 : 2;
  const mustDoItems = mustDoBase.slice(0, cap);
  const mustKnowItems = mustKnowBase.slice(0, cap);
  const watchOutItems = watchOutBase.slice(0, cap);

  const glanceCard: SurfaceGlanceCard = Object.freeze({
    contextAndGoal: en
      ? `Predictive Risk Outlook (${highOrCriticalCount} critical/high · ${intelligence.predictedOverrunTaskCount} overrun)`
      : `예측 마감 리스크 인텔리전스 (긴급·높음 ${highOrCriticalCount}건 · 초과 예측 ${intelligence.predictedOverrunTaskCount}건)`,
    yourCoreMove: mustDoItems[0] ?? "",
    topRisk: watchOutItems[0] ?? "",
  });

  const openingMove = en
    ? highOrCriticalCount === 0
      ? `"Risk outlook is clear across dependencies, capacity, and revision lineage — keeping current sprint cadence."`
      : `"Risk outlook flags ${highOrCriticalCount} critical/high signal(s) and ${intelligence.predictedOverrunTaskCount} overrun task(s); let's lock ${doNowSignal?.label ?? "the top signal"} first."`
    : highOrCriticalCount === 0
      ? `"의존성·용량·리비전 연결 전 구간에서 긴급 위험 없이 안정권입니다."`
      : `"현재 긴급·높음 예측 신호 ${highOrCriticalCount}건(마감 초과 예측 ${intelligence.predictedOverrunTaskCount}건)이 감지되어 '${doNowSignal?.label ?? "최우선 신호"}' 대응부터 잠그겠습니다."`;

  const headerLine = en
    ? `[30s Risk Outlook Brief${walkIn15m ? " · <15m Walk-In" : ""}] ${highOrCriticalCount} High/Critical Signals`
    : `[30초 마감 리스크 브리프${walkIn15m ? " · <15분 압축" : ""}] 긴급·높음 ${highOrCriticalCount}건`;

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
      ? en ? "Platform SLA Counsel" : "플랫폼 납기·SLA 자문"
      : specialistSwap === "security"
        ? en ? "Revision Lineage Auditor" : "리비전 계보 감사"
        : en ? "Episode Recovery PD" : "회차 복구 총괄 PD";

  const isHealthy = highOrCriticalCount === 0 && intelligence.predictedOverrunTaskCount === 0;
  const advisors: readonly SurfaceAdvisorVerdict[] = Object.freeze([
    makeAdvisor("01", "operator", en ? "Operations Lead" : "공정 운영 리드", isHealthy ? "for" : "conditional", en,
      en ? (isHealthy ? "No dependency or capacity blockers detected." : `Clear ${intelligence.dependencyBottleneckCount} dependency bottleneck(s) and split overrun work.`) : (isHealthy ? "선행 의존성과 담당자 가용량이 모두 안정권입니다." : `의존성 병목 ${intelligence.dependencyBottleneckCount}건 해소 및 작업 분할이 선행되어야 합니다.`)),
    makeAdvisor("02", "skeptic", en ? "Overrun Skeptic" : "지연 리스크 검증", intelligence.criticalCount > 0 ? "against" : isHealthy ? "for" : "conditional", en,
      en ? (intelligence.criticalCount > 0 ? `${intelligence.criticalCount} critical signal(s) will breach episode deadline without immediate scope/crew action.` : "No critical deadline breach projected.") : (intelligence.criticalCount > 0 ? `긴급 위험 ${intelligence.criticalCount}건 방치 시 연재 마감 초과가 확실시되어 현 상태 유지에 반대합니다.` : "치명적 마감 붕괴 신호는 없습니다.")),
    makeAdvisor("03", specialistSwap, specialistRoleLabel, isHealthy ? "for" : "conditional", en,
      specialistSwap === "legal-ip"
        ? en ? "Registering risks early creates an auditable SLA mitigation trail." : "예측 신호를 조기에 공식 위험으로 등록해야 플랫폼 납기 협의 근거가 남습니다."
        : specialistSwap === "security"
          ? en ? `Close ${intelligence.revisionGapCount} revision lineage gap(s) so final cuts match approved inputs.` : `리비전 연결 누락 ${intelligence.revisionGapCount}건을 연결해야 구버전 원고 혼입을 막을 수 있습니다.`
          : en ? "Split high-density cuts early rather than compressing final QC hours." : "최종 검수 시간을 깎지 말고 고밀도 작화 컷을 초기에 분할하는 편이 안전합니다."),
    makeAdvisor("04", "customer", en ? "Reader Quality Lens" : "독자 완성도 관점", "for", en,
      en ? "Rule-based early warnings protect highlight art quality before crunch hits." : "사전 예측 경보로 마감 직전 작화 붕괴를 미리 예방할 수 있습니다."),
    makeAdvisor("05", "finance", en ? "Emergency Cost Guard" : "긴급할증 방어", isHealthy ? "for" : "conditional", en,
      en ? "Acting 3+ days before deadline avoids 1.5x overnight rush outsourcing fees." : "마감 3일 전에 선제 분할하면 심야 긴급 외주 할증 비용을 아낄 수 있습니다."),
  ]);

  const { againstCount, voteSummary } = summarizeVotes(advisors, en);
  const consensusVerdict = en
    ? isHealthy ? `Risk outlook clear (${voteSummary}) — hold steady.` : `Mitigation required (${voteSummary}) — register & act on ${doNowSignal?.label ?? "top signal"}.`
    : isHealthy ? `리스크 전망 안정 (${voteSummary}) — 현 체제 유지.` : `선제 완화 권고 (${voteSummary}) — '${doNowSignal?.label ?? "최우선 신호"}' 즉시 대응.`;

  const faultLineRebuttal = en
    ? "Wait-and-See Optimism vs. Early Task Split: Waiting to see if an artist catches up feels polite, but splitting 1 overrun task today saves downstream coloring and lettering from weekend crunch."
    : "관망 대 조기 작업 분할 쟁점: 하루 이틀 지켜보다 늦어지면 채색·식자까지 연쇄 철야가 발생하므로 예측 시점에 컷을 나누는 편이 훨씬 가볍습니다.";

  const decisionFlipThreshold = en
    ? `Flips to Green Outlook when critical/high signals (${highOrCriticalCount}) and projected overruns (${intelligence.predictedOverrunTaskCount}) both drop to 0.`
    : `긴급·높음 신호(${highOrCriticalCount}건)와 마감 초과 예측 작업(${intelligence.predictedOverrunTaskCount}건)이 모두 0건으로 내려가면 즉시 안정 등급으로 전환됩니다.`;

  const energyCoachingLine =
    energyState === "fried"
      ? en ? "Low bandwidth mode: register the single top derived risk in 10 minutes and pause full matrix triage." : "방전 보호 모드: 전체 매트릭스를 다 보지 말고 최상위 예측 신호 1건 공식 등록만 10분 안에 끝내세요."
      : energyState === "sharp"
        ? en ? "Peak focus mode: register top derived risks and break dependency bottlenecks right now." : "몰입 여유 모드: 미등록 긴급 신호 등록과 의존성 병목 분할을 지금 단번에 처리하세요."
        : en ? "Steady rhythm mode: clear the top DO NOW signal and share the 30s brief with leads." : "안정 리듬 모드: DO NOW 신호 1건을 처리하고 파트 리드에게 30초 브리프를 공유하세요.";

  const memoHeadline = en
    ? `Predictive Risk Outlook Sync (${highOrCriticalCount} High/Critical)`
    : `회차 마감 예측 리스크 점검 공유 (긴급·높음 ${highOrCriticalCount}건)`;
  const memoBody = en
    ? doNowSignal ? `${doNowSignal.rationale}. ${doNowSignal.microStarterStep}` : "Zero high/critical predictive risks active across schedule, capacity, and revision lineage."
    : doNowSignal ? `${doNowSignal.rationale}. ${doNowSignal.microStarterStep}` : "일정·용량·리비전 연결 전 구간에서 긴급 예측 위험 없이 정상 가동 중입니다.";

  const voice = calibrateMemo({ lang, presetId: voicePresetId, customSample: customVoiceSample, headline: memoHeadline, body: memoBody, privacyMaskEnabled });

  const freshIdeasPaceSeed: PaceToFreshIdeasHandoffPacket = Object.freeze({
    handoffId: `risk-outlook-${highOrCriticalCount}-${intelligence.predictedOverrunTaskCount}`,
    presetId: "weekly-60",
    episodeLabel: en ? "Predictive Risk Outlook" : "예측 마감 리스크 브리프",
    targetCuts: 60,
    daysRemaining: isHealthy ? 5 : 2,
    dailyRequiredUnits: Math.max(2, highOrCriticalCount + 2),
    overallPct: isHealthy ? 85 : 45,
    paceStatus: isHealthy ? "steady" : "tight",
    bottleneckStageId: "ink",
    bottleneckStageLabelKo: "예측 리스크 관제",
    bottleneckStageLabelEn: "Predictive Risk Outlook",
    bottleneckPct: isHealthy ? 85 : 45,
    recommendedCoreLensId: "practical-playbook",
    recommendedLensIndex: 3,
    recommendedCutCount: 3,
    prescriptionKo: `마감 예측 리스크(${highOrCriticalCount}건) 선제 방어 노하우를 3컷 스튜디오 운영 시드로 전환합니다.`,
    prescriptionEn: `Turn predictive risk mitigation (${highOrCriticalCount} signals) into a 3-cut studio ops seed.`,
    sourceTitleKo: en ? "Predictive Risk Outlook Brief" : "회차 예측 리스크 브리프",
    sourceContentKo: `${briefClipboardText}\n\n${voice.text}`,
    createdAtIso: "2026-12-06T00:00:00.000Z",
  });

  return Object.freeze({ lang, energyState, hardDeadlineToday, walkIn15m, highOrCriticalCount, predictedOverrunTaskCount: intelligence.predictedOverrunTaskCount, headerLine, glanceCard, mustDoItems, mustKnowItems, watchOutItems, openingMove, briefClipboardText, doNowSignal, energyCoachingLine, voteSummary, againstCount, consensusVerdict, faultLineRebuttal, decisionFlipThreshold, advisors, voiceCard: voice.voiceCard, calibratedRiskMemo: voice.text, freshIdeasPaceSeed });
}

export function buildStudioErpBottleneckBriefAndPerspectives(params: {
  readonly fleetSummary: MultiSeriesFleetSummary;
  readonly bottleneckDiagnoses: readonly AssistantBottleneckDiagnosis[];
  readonly settlement: StudioMgRsSettlementResult;
  readonly energyState: EnergyBandwidthState;
  readonly hardDeadlineToday: boolean;
  readonly walkIn15m?: boolean;
  readonly specialistSwap: AdvisorySpecialistSwapId;
  readonly voicePresetId: VoicePresetId;
  readonly customVoiceSample?: string;
  readonly privacyMaskEnabled?: boolean;
  readonly lang: "ko" | "en";
}): StudioErpBottleneckPerspectivesReport {
  const { fleetSummary, bottleneckDiagnoses, settlement, energyState, hardDeadlineToday, walkIn15m = false, specialistSwap, voicePresetId, customVoiceSample = "", privacyMaskEnabled = false, lang } = params;
  const en = lang === "en";

  const activeBottlenecks = bottleneckDiagnoses.filter(
    (b) => b.bottleneckLevel === "critical" || b.bottleneckLevel === "warning",
  );
  const criticalBottleneckCount = bottleneckDiagnoses.filter((b) => b.bottleneckLevel === "critical").length;
  const candidates: Array<{ readonly action: ErpBottleneckTriagedAction; readonly score: number }> = [];

  for (const diag of activeBottlenecks) {
    const tier: CognitiveDemandTier = diag.bottleneckLevel === "critical" ? "steady-work" : "low-drain";
    const urgent = diag.bottleneckLevel === "critical";
    const assistantLabel = en
      ? `${maskValue(diag.assistantId, "en", privacyMaskEnabled)} (${diag.primaryPart.toUpperCase()} · ${diag.dccTool})`
      : `${maskValue(diag.assistantName, "ko", privacyMaskEnabled)} (${diag.primaryPart})`;
    const rationale = en
      ? `${assistantLabel}: ${diag.utilizationPercent}% load (${diag.wipCutCount} WIP cuts across ${diag.assignedSeriesCount} series, ~${diag.estimatedClearDays}d clear time)`
      : `${assistantLabel}: 가동률 ${diag.utilizationPercent}% (담당 ${diag.assignedSeriesCount}개 작품 · 적체 ${diag.wipCutCount}컷 · 해소 약 ${diag.estimatedClearDays}일)`;
    const microStarterStep =
      hardDeadlineToday || energyState === "fried"
        ? en
          ? `10m Starter: Click 1-step load rebalance on ${maskValue(diag.assistantId, "en", privacyMaskEnabled)} to shift delayed cuts to an available ${diag.primaryPart} seat.`
          : `10분 착수: ${assistantLabel} 1클릭 부하 분산을 실행해 지연 컷을 동일 파트 여유 어시스턴트로 즉시 이관합니다.`
        : en
          ? `Rebalance ${diag.wipCutCount} WIP cuts on ${maskValue(diag.assistantId, "en", privacyMaskEnabled)} and verify 03-Color buffer recovery.`
          : `${assistantLabel} 적체 물량(${diag.wipCutCount}컷)을 분산 재배치하고 03 컬러 공정 지연을 복구합니다.`;

    const action: ErpBottleneckTriagedAction = {
      assistantId: diag.assistantId,
      assistantLabel,
      tier,
      utilizationPercent: diag.utilizationPercent,
      wipCutCount: diag.wipCutCount,
      urgent,
      rationale,
      microStarterStep,
    };
    candidates.push({ action, score: scoreEnergyTier(tier, urgent, energyState, hardDeadlineToday) + diag.bottleneckScore });
  }

  candidates.sort((a, b) => b.score - a.score);
  const doNowAction = candidates[0]?.action ?? null;

  const mustDoBase =
    doNowAction
      ? [
          doNowAction.rationale,
          en
            ? `Recover ${fleetSummary.coloringDelayedCount} coloring-delayed series and rebuild >=3-episode pre-production buffer (${fleetSummary.lowBufferSeriesCount} low-buffer series)`
            : `채색 지연 ${fleetSummary.coloringDelayedCount}편 복구 및 사전제작 세이브 부족(${fleetSummary.lowBufferSeriesCount}편) 최소 3화 이상 확보`,
        ]
      : [
          en
            ? `All ${fleetSummary.totalSeriesCount} serialized titles balanced — lock MG/RS monthly settlement ledger`
            : `동시 연재 ${fleetSummary.totalSeriesCount}편 병목 해소 완료 — 월간 MG/RS 정산 원장 확정`,
        ];

  const mustKnowBase = [
    en
      ? `Active fleet: ${fleetSummary.totalSeriesCount} series · Avg pre-production buffer: ${fleetSummary.averageBufferEpisodes} ep · Critical series: ${fleetSummary.criticalSeriesCount}`
      : `동시 연재 ${fleetSummary.totalSeriesCount}편 · 평균 사전제작 세이브 ${fleetSummary.averageBufferEpisodes}화 · 긴급 지연 ${fleetSummary.criticalSeriesCount}편`,
    en
      ? `Creator net after assistant cost: ${settlement.creatorNetAfterAssistantKrw.toLocaleString("en-US")} KRW (Studio net ${settlement.studioNetShareKrw.toLocaleString("en-US")} KRW)`
      : `어시비 차감 후 작가 실수령 ${settlement.creatorNetAfterAssistantKrw.toLocaleString("ko-KR")}원 (스튜디오 순수익 ${settlement.studioNetShareKrw.toLocaleString("ko-KR")}원)`,
  ];

  const watchOutBase =
    fleetSummary.coloringDelayedCount > 0 || criticalBottleneckCount > 0
      ? [
          en
            ? "Leaving 2+ concurrent series stacked on 1 coloring assistant cascades into 06-Editing and 07-Localization."
            : "동일 채색 어시스턴트에게 지연 연재작 2편 이상이 겹치면 06 편집·식자와 07 현지화 납기까지 연쇄 지연됩니다.",
          en
            ? "Verify DCC tool compatibility (Clip Studio vs. Photoshop) when rebalancing WIP cuts across seats."
            : "부하 분산 재배치 시 어시스턴트 주력 DCC 툴(클립스튜디오·포토샵) 호환성을 함께 확인하세요.",
        ]
      : [
          en
            ? "Keep pre-production save buffer >=3 episodes before launching global simulpub localization."
            : "글로벌 동시 연재 트랙 투입 전 사전제작 세이브 원고를 최소 3화 이상 유지하세요.",
        ];

  const cap = walkIn15m ? 1 : 2;
  const mustDoItems = mustDoBase.slice(0, cap);
  const mustKnowItems = mustKnowBase.slice(0, cap);
  const watchOutItems = watchOutBase.slice(0, cap);

  const glanceCard: SurfaceGlanceCard = Object.freeze({
    contextAndGoal: en
      ? `Multi-Series Studio ERP (${fleetSummary.totalSeriesCount} titles · ${fleetSummary.coloringDelayedCount} color delayed)`
      : `멀티 연재 스튜디오 ERP (${fleetSummary.totalSeriesCount}편 가동 · 채색 지연 ${fleetSummary.coloringDelayedCount}편)`,
    yourCoreMove: mustDoItems[0] ?? "",
    topRisk: watchOutItems[0] ?? "",
  });

  const isHealthy = fleetSummary.coloringDelayedCount === 0 && criticalBottleneckCount === 0;
  const openingMove = en
    ? isHealthy
      ? `"All ${fleetSummary.totalSeriesCount} titles sit on healthy pre-production buffers (${fleetSummary.averageBufferEpisodes} ep avg) with zero critical assistant bottlenecks."`
      : `"Across our ${fleetSummary.totalSeriesCount} active titles, ${fleetSummary.coloringDelayedCount} show 03-Color delay; let's rebalance ${doNowAction?.assistantLabel ?? "the bottleneck seat"} first."`
    : isHealthy
      ? `"동시 연재 ${fleetSummary.totalSeriesCount}편 모두 치명적 어시 병목 없이 평균 세이브 ${fleetSummary.averageBufferEpisodes}화로 안정 운영 중입니다."`
      : `"동시 연재 ${fleetSummary.totalSeriesCount}편 중 채색 지연 ${fleetSummary.coloringDelayedCount}편이 감지되어 ${doNowAction?.assistantLabel ?? "병목 좌석"} 부하 분산부터 즉시 실행하겠습니다."`;

  const headerLine = en
    ? `[30s Studio ERP Brief${walkIn15m ? " · <15m Walk-In" : ""}] ${fleetSummary.totalSeriesCount} Series · ${criticalBottleneckCount} Critical Bottlenecks`
    : `[30초 스튜디오 ERP 병목 브리프${walkIn15m ? " · <15분 압축" : ""}] 연재 ${fleetSummary.totalSeriesCount}편 · 긴급 병목 ${criticalBottleneckCount}건`;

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
      ? en ? "MG/RS Settlement Counsel" : "MG/RS 정산·계약 자문"
      : specialistSwap === "security"
        ? en ? "Global Simulpub Gate" : "글로벌 세이브·반출 감사"
        : en ? "Multi-Track Line PD" : "멀티트랙 총괄 PD";

  const advisors: readonly SurfaceAdvisorVerdict[] = Object.freeze([
    makeAdvisor("01", "operator", en ? "Fleet Operations Lead" : "스튜디오 공정 관제", isHealthy ? "for" : "conditional", en,
      en ? (isHealthy ? "Assistant WIP utilization is balanced across all parts." : `Shift delayed series off ${doNowAction?.assistantLabel ?? "overloaded seat"} immediately.`) : (isHealthy ? "전 파트 어시스턴트 가동률이 균형 상태입니다." : `${doNowAction?.assistantLabel ?? "과부하 어시"}에 집중된 지연 작품을 여유 좌석으로 즉시 분산해야 합니다.`)),
    makeAdvisor("02", "skeptic", en ? "Buffer & Delay Skeptic" : "세이브·지연 검증", criticalBottleneckCount > 0 ? "against" : isHealthy ? "for" : "conditional", en,
      en ? (criticalBottleneckCount > 0 ? `${criticalBottleneckCount} critical assistant bottleneck(s) and ${fleetSummary.lowBufferSeriesCount} low-buffer title(s) risk missed serial day.` : "No critical assistant bottleneck active.") : (criticalBottleneckCount > 0 ? `긴급 어시 병목 ${criticalBottleneckCount}건과 세이브 부족 ${fleetSummary.lowBufferSeriesCount}편 해소 전 신규 배정에 반대합니다.` : "치명적 병목 좌석이 해소되었습니다.")),
    makeAdvisor("03", specialistSwap, specialistRoleLabel, isHealthy ? "for" : "conditional", en,
      specialistSwap === "legal-ip"
        ? en ? `MG + excess RS payout (${settlement.creatorGrossPayoutKrw.toLocaleString("en-US")} KRW gross) and assistant labor deduction are transparent.` : `작가 총배분(${settlement.creatorGrossPayoutKrw.toLocaleString("ko-KR")}원) 및 어시 공정비 차감 구조가 명확히 검증됩니다.`
        : specialistSwap === "security"
          ? en ? "Protect >=3 pre-production buffer episodes for JP/EN localization QA." : "한·일·북미 동시 유통 작품은 최소 3화 이상의 사전제작 세이브가 필수입니다."
          : en ? "03-Color is the #1 multi-series choke point — rebalance before red-pen loops compound." : "03 컬러 공정이 멀티 연재 최대 병목이므로 빨간펜 재수정이 겹치기 전에 분산해야 합니다."),
    makeAdvisor("04", "customer", en ? "Platform & Reader Lens" : "플랫폼·독자 신뢰", "for", en,
      en ? "Zero late uploads across weekly serial days preserves platform top-slot ranking." : "요일별 정기 업로드 무결성을 지켜야 플랫폼 상위 노출과 독자 리텐션이 유지됩니다."),
    makeAdvisor("05", "finance", en ? "Studio Margin & MG/RS" : "MG/RS 수지 관리", "for", en,
      en ? `Rebalancing to internal/standby immediate seats saves rush fees and protects ${settlement.studioNetShareKrw.toLocaleString("en-US")} KRW studio margin.` : `대기 중인 내부·즉시투입 어시로 분산해 긴급 외주비를 막고 스튜디오 순수익(${settlement.studioNetShareKrw.toLocaleString("ko-KR")}원)을 방어합니다.`),
  ]);

  const { againstCount, voteSummary } = summarizeVotes(advisors, en);
  const consensusVerdict = en
    ? isHealthy ? `Fleet ERP balanced (${voteSummary}) — ready for weekly serial lock.` : `Rebalance advised (${voteSummary}) — clear ${doNowAction?.assistantLabel ?? "coloring bottleneck"} now.`
    : isHealthy ? `스튜디오 ERP 균형 가결 (${voteSummary}) — 주간 연재 안정 가동.` : `병목 분산 권고 (${voteSummary}) — ${doNowAction?.assistantLabel ?? "채색 병목"} 즉시 재배치.`;

  const faultLineRebuttal = en
    ? "Keeping Same Colorist vs. Immediate Seat Rebalance: Keeping the original colorist preserves palette familiarity, but 28h delay on 1episode buffer risks missing upload day; LUT-guided rebalance protects deadline."
    : "기존 담당자 고수 대 즉시 부하 분산 쟁점: 한 어시에게 계속 맡기면 톤은 익숙하지만 세이브 1화 상태에서 28시간 지연은 휴재 직결이므로 표준 팔레트·LUT 기반 분산이 필수입니다.";

  const decisionFlipThreshold = en
    ? `Flips to Fleet Healthy when critical bottlenecks (${criticalBottleneckCount}) drop to 0 and coloring-delayed titles (${fleetSummary.coloringDelayedCount}) clear.`
    : `긴급 어시 병목(${criticalBottleneckCount}건)이 0건이 되고 채색 지연 작품(${fleetSummary.coloringDelayedCount}편)이 해소되면 즉시 정상 가동으로 전환됩니다.`;

  const energyCoachingLine =
    energyState === "fried"
      ? en ? "Low bandwidth mode: run the 1-click DO NOW assistant rebalance first and defer MG/RS scenario tuning." : "방전 보호 모드: 복잡한 MG/RS 시뮬레이션은 미루고 원클릭 어시 부하 분산 1건만 먼저 실행하세요."
      : energyState === "sharp"
        ? en ? "Peak focus mode: clear critical 03-Color bottlenecks and audit low-buffer global titles right now." : "몰입 여유 모드: 03 컬러 긴급 병목 재배치와 세이브 부족 작품 점검을 지금 단번에 끝내세요."
        : en ? "Steady rhythm mode: execute DO NOW load rebalance and circulate the ERP desk memo." : "안정 리듬 모드: DO NOW 부하 분산을 실행하고 파트별 관제 메모를 공유하세요.";

  const memoHeadline = en
    ? `Multi-Series ERP Bottleneck Sync (${fleetSummary.totalSeriesCount} Titles · ${criticalBottleneckCount} Critical)`
    : `동시 연재 스튜디오 ERP 병목 조율 안내 (${fleetSummary.totalSeriesCount}편 · 긴급 병목 ${criticalBottleneckCount}건)`;
  const memoBody = en
    ? doNowAction ? `${doNowAction.rationale}. ${doNowAction.microStarterStep}` : `All ${fleetSummary.totalSeriesCount} series maintain balanced assistant utilization with avg ${fleetSummary.averageBufferEpisodes} buffer episodes.`
    : doNowAction ? `${doNowAction.rationale}. ${doNowAction.microStarterStep}` : `동시 연재 ${fleetSummary.totalSeriesCount}편 모두 어시 병목 없이 평균 세이브 ${fleetSummary.averageBufferEpisodes}화를 유지하고 있습니다.`;

  const voice = calibrateMemo({ lang, presetId: voicePresetId, customSample: customVoiceSample, headline: memoHeadline, body: memoBody, privacyMaskEnabled });

  const freshIdeasPaceSeed: PaceToFreshIdeasHandoffPacket = Object.freeze({
    handoffId: `studio-erp-${fleetSummary.totalSeriesCount}-${criticalBottleneckCount}`,
    presetId: "weekly-60",
    episodeLabel: en ? "Multi-Series ERP Fleet" : "멀티 연재 스튜디오 ERP",
    targetCuts: 65,
    daysRemaining: isHealthy ? 5 : 2,
    dailyRequiredUnits: Math.max(3, fleetSummary.coloringDelayedCount * 3),
    overallPct: isHealthy ? 88 : 50,
    paceStatus: isHealthy ? "steady" : "tight",
    bottleneckStageId: "color",
    bottleneckStageLabelKo: "03 컬러 병목 관제",
    bottleneckStageLabelEn: "03-Color Fleet Radar",
    bottleneckPct: isHealthy ? 88 : 50,
    recommendedCoreLensId: "what-they-missed",
    recommendedLensIndex: 4,
    recommendedCutCount: 3,
    prescriptionKo: `다작 동시 연재 채색 병목 분산·사전제작 세이브 운영법을 3컷 스튜디오 인사이트 시드로 확장합니다.`,
    prescriptionEn: `Turn multi-series 03-Color bottleneck rebalancing into a 3-cut studio production seed.`,
    sourceTitleKo: en ? "Multi-Series ERP Bottleneck Brief" : "멀티 연재 스튜디오 ERP 병목 브리프",
    sourceContentKo: `${briefClipboardText}\n\n${voice.text}`,
    createdAtIso: "2026-12-06T00:00:00.000Z",
  });

  return Object.freeze({ lang, energyState, hardDeadlineToday, walkIn15m, coloringDelayedCount: fleetSummary.coloringDelayedCount, criticalBottleneckCount, headerLine, glanceCard, mustDoItems, mustKnowItems, watchOutItems, openingMove, briefClipboardText, doNowAction, energyCoachingLine, voteSummary, againstCount, consensusVerdict, faultLineRebuttal, decisionFlipThreshold, advisors, voiceCard: voice.voiceCard, calibratedErpMemo: voice.text, freshIdeasPaceSeed });
}
