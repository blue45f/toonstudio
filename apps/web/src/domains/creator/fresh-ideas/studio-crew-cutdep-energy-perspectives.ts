/**
 * studio-crew-cutdep-energy-perspectives.ts — Cross-surface v2.0 `focus-my-energy` (DO NOW & 10m Starter)
 * + `get-more-perspectives` (5-Advisor Schedule & Unit-Rate Validation) + `prep-for-meetings` (30s Brief)
 * + `match-my-writing-style` (6-Dimension Voice Card) engine for:
 * 1) ProductionCrewWorkloadContractMatrixSuite (Burnout Guard & Standard Contract/Credit Matrix)
 * 2) ProductionCutDependencyTimeEstimatorSuite (6-Stage DAG Critical Path & Slack Estimator)
 */

import type {
  CrewSeatContractRecord,
  CrewWorkloadContractSummary,
} from "../production-hub/production-crew-workload-contract-matrix-model";
import {
  evaluateEpisodeCutDependencyCriticalPath,
  type CutDependencyCriticalPathReport,
  type CutDependencyEstimatorInput,
} from "../production-hub/production-cut-dependency-time-estimator-model";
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

export interface CrewTriagedAction {
  readonly kind: "rebalance-cuts" | "sign-contract";
  readonly targetSeatId: string;
  readonly roleTitle: string;
  readonly tier: CognitiveDemandTier;
  readonly estimatedMinutes: number;
  readonly urgent: boolean;
  readonly rationale: string;
  readonly microStarterStep: string;
}

export interface CrewWorkloadEnergyPerspectivesReport {
  readonly lang: "ko" | "en";
  readonly energyState: EnergyBandwidthState;
  readonly hardDeadlineToday: boolean;
  readonly walkIn15m: boolean;
  readonly overloadedSeatCount: number;
  readonly unsignedContractCount: number;
  readonly readinessScore: number;
  readonly headerLine: string;
  readonly glanceCard: SurfaceGlanceCard;
  readonly mustDoItems: readonly string[];
  readonly mustKnowItems: readonly string[];
  readonly watchOutItems: readonly string[];
  readonly openingMove: string;
  readonly briefClipboardText: string;
  readonly doNowAction: CrewTriagedAction | null;
  readonly energyCoachingLine: string;
  readonly voteSummary: string;
  readonly againstCount: number;
  readonly consensusVerdict: string;
  readonly faultLineRebuttal: string;
  readonly decisionFlipThreshold: string;
  readonly advisors: readonly SurfaceAdvisorVerdict[];
  readonly voiceCard: SurfaceVoiceCardSummary;
  readonly calibratedCrewMemo: string;
  readonly freshIdeasPaceSeed: PaceToFreshIdeasHandoffPacket;
}

export interface CutDepScheduleAdjustment {
  readonly kind: "scale-inking-crew" | "trim-target-cuts" | "trim-action-density";
  readonly nextParallelInkingAssistants: 1 | 2 | 3;
  readonly nextTargetCutCount: number;
  readonly nextActionCutRatioPercent: number;
  readonly projectedCriticalPathHours: number;
  readonly projectedSlackHours: number;
  readonly savedHours: number;
  readonly tier: CognitiveDemandTier;
  readonly rationale: string;
  readonly microStarterStep: string;
}

export interface CutDependencyPerspectivesReport {
  readonly lang: "ko" | "en";
  readonly energyState: EnergyBandwidthState;
  readonly hardDeadlineToday: boolean;
  readonly walkIn15m: boolean;
  readonly deadlineRiskLevel: "safe" | "tight" | "overrun";
  readonly slackHours: number;
  readonly criticalPathHours: number;
  readonly headerLine: string;
  readonly glanceCard: SurfaceGlanceCard;
  readonly mustDoItems: readonly string[];
  readonly mustKnowItems: readonly string[];
  readonly watchOutItems: readonly string[];
  readonly openingMove: string;
  readonly briefClipboardText: string;
  readonly doNowAction: CutDepScheduleAdjustment | null;
  readonly energyCoachingLine: string;
  readonly voteSummary: string;
  readonly againstCount: number;
  readonly consensusVerdict: string;
  readonly faultLineRebuttal: string;
  readonly decisionFlipThreshold: string;
  readonly advisors: readonly SurfaceAdvisorVerdict[];
  readonly voiceCard: SurfaceVoiceCardSummary;
  readonly calibratedScheduleMemo: string;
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
  if (lang === "ko") {
    return deidentifyInternalDraftText(text)
      .replace(/[가-힣]{2,4}\s*(작가|어시|컬러팀)/g, "[담당자-비식별]");
  }
  return text
    .replace(/\b(?:Seoyeon Kim|Doyoon Park|Chaewon Lee|Haneul Jung)\b/g, "[redacted-member]")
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
      voiceCard: { presetId: "formal-partner", sourceLabel: "Formal Partner & Crew Preset", registerLabel: "Professional Formal", cadenceLabel: "Structured capacity & contract SLA", openingHabit: "Direct subject header", closingHabit: "Explicit sign-off request" },
      text: `Subject: ${safeHead}\n\nHello crew, sharing our capacity and schedule alignment note below. ${safeBody}\n\nPlease confirm sign-off before the episode handoff window.`,
    };
  }
  if (effective === "warm-creator-note") {
    return {
      voiceCard: { presetId: "warm-creator-note", sourceLabel: "Warm Studio Peer Preset", registerLabel: "Warm Collaborative", cadenceLabel: "Supportive peer flow", openingHabit: "Crew care check-in", closingHabit: "Sustainable pace prompt" },
      text: `${safeHead}\n\nChecking in so nobody burns out this week: ${safeBody} Let's lock the priority adjustment first and protect everyone's rest buffer.`,
    };
  }
  if (effective === "custom-sample") {
    const samplePreview = maskValue(trimmed.split(/[.?!\n]/)[0]?.trim().slice(0, 30) || "Custom sample", "en", privacyMaskEnabled);
    return {
      voiceCard: { presetId: "custom-sample", sourceLabel: "Custom Writing Sample", registerLabel: "Sample-Matched Voice", cadenceLabel: `Mirrors sample (${samplePreview}...)`, openingHabit: "Sample-locked opener", closingHabit: "Direct next-step check" },
      text: `${safeHead}\n\n${safeBody}\n\nShare your confirmation on this adjustment today.`,
    };
  }
  return {
    voiceCard: { presetId: "concise-lead", sourceLabel: "Concise Studio Lead Preset", registerLabel: "Crisp Direct", cadenceLabel: "Short active lines", openingHabit: "Decision-first lead", closingHabit: "Single immediate action" },
    text: `[Crew Sync] ${safeHead}\n${safeBody}\nNext: Execute DO NOW adjustment immediately.`,
  };
}

export function buildCrewWorkloadEnergyAndPerspectives(params: {
  readonly records: readonly CrewSeatContractRecord[];
  readonly summary: CrewWorkloadContractSummary;
  readonly energyState: EnergyBandwidthState;
  readonly hardDeadlineToday: boolean;
  readonly walkIn15m?: boolean;
  readonly specialistSwap: AdvisorySpecialistSwapId;
  readonly voicePresetId: VoicePresetId;
  readonly customVoiceSample?: string;
  readonly privacyMaskEnabled?: boolean;
  readonly lang: "ko" | "en";
}): CrewWorkloadEnergyPerspectivesReport {
  const { records, summary, energyState, hardDeadlineToday, walkIn15m = false, specialistSwap, voicePresetId, customVoiceSample = "", privacyMaskEnabled = false, lang } = params;
  const en = lang === "en";

  const overloadedSeats = summary.seats.filter((s) => s.loadState === "overloaded");
  const unsignedSeats = summary.seats.filter((s) => !s.standardContractSigned);
  const candidates: Array<{ readonly action: CrewTriagedAction; readonly score: number }> = [];

  for (const seat of overloadedSeats) {
    const excess = Math.max(1, seat.assignedEpisodeCuts - seat.weeklyMaxCutCapacity);
    const roleTitle = en ? seat.roleTitleEn : seat.roleTitleKo;
    const safeName = maskValue(en ? seat.assigneeNameEn : seat.assigneeNameKo, lang, privacyMaskEnabled);
    const action: CrewTriagedAction = {
      kind: "rebalance-cuts",
      targetSeatId: seat.seatId,
      roleTitle,
      tier: "steady-work",
      estimatedMinutes: 10,
      urgent: true,
      rationale: en
        ? `${roleTitle} (${safeName}) is at ${seat.utilizationPercent}% (${seat.assignedEpisodeCuts}/${seat.weeklyMaxCutCapacity} cuts, +${excess} over cap).`
        : `${roleTitle}(${safeName}) 주간 배정 ${seat.utilizationPercent}%(${seat.assignedEpisodeCuts}/${seat.weeklyMaxCutCapacity}컷, +${excess}컷 초과)`,
      microStarterStep:
        hardDeadlineToday || energyState === "fried"
          ? en
            ? "10m Starter: Move 8 dialogue/medium-shot cuts from Lead Art to Inking Assistant right now."
            : "10분 착수: 대화·미디엄샷 위주 8컷을 선화 어시 좌석으로 즉시 이관해 주간 상한 이내로 낮춥니다."
          : en
            ? "Rebalance 8 cuts to Inking Assistant and preserve mandatory weekly rest hours."
            : "초과 물량 8컷을 선화 어시 좌석으로 분담 이관하고 주간 최소 휴식 시간을 확보합니다.",
    };
    candidates.push({ action, score: scoreEnergyTier("steady-work", true, energyState, hardDeadlineToday) + 15 });
  }

  for (const seat of unsignedSeats) {
    const roleTitle = en ? seat.roleTitleEn : seat.roleTitleKo;
    const safeName = maskValue(en ? seat.assigneeNameEn : seat.assigneeNameKo, lang, privacyMaskEnabled);
    const tier: CognitiveDemandTier = energyState === "fried" ? "low-drain" : "deep-work";
    const action: CrewTriagedAction = {
      kind: "sign-contract",
      targetSeatId: seat.seatId,
      roleTitle,
      tier,
      estimatedMinutes: 12,
      urgent: true,
      rationale: en
        ? `${roleTitle} (${safeName}) is missing standard contract signature (unit rate, credit role, 2nd IP separation).`
        : `${roleTitle}(${safeName}) 착수 전 표준계약서(컷 단가·크레딧 표기·2차적저작물권 분리) 서명 미완료`,
      microStarterStep: en
        ? `10m Starter: Confirm per-cut rate, credit line (${seat.creditAttributionRoleEn}), and record standard contract sign-off.`
        : `10분 착수: 컷당 단가와 크레딧 표기(${seat.creditAttributionRoleKo}) 조항만 먼저 확인하고 서명을 완료합니다.`,
    };
    candidates.push({ action, score: scoreEnergyTier(tier, true, energyState, hardDeadlineToday) });
  }

  candidates.sort((a, b) => b.score - a.score);
  const doNowAction = candidates[0]?.action ?? null;

  const mustDoBase: string[] = [];
  if (overloadedSeats.length > 0) {
    mustDoBase.push(
      en
        ? `Rebalance ${overloadedSeats.length} overloaded seat(s) back under 100% weekly cut cap`
        : `주간 용량 초과 좌석 ${overloadedSeats.length}건의 초과 컷을 보조 좌석으로 분담 이관`,
    );
  }
  if (unsignedSeats.length > 0) {
    mustDoBase.push(
      en
        ? `Complete standard contract & credit sign-off on ${unsignedSeats.length} seat(s)`
        : `미서명 좌석 ${unsignedSeats.length}건의 표준계약·크레딧 합의 서명 완료`,
    );
  }
  if (mustDoBase.length === 0) {
    mustDoBase.push(
      en
        ? "All 5 crew seats balanced and contract-compliant — lock weekly episode kickoff"
        : "전 좌석(5/5) 주간 용량 균형 및 표준계약 서명 완료 — 회차 제작 착수 확정",
    );
  }

  const mustKnowBase = [
    en
      ? `Protection score ${summary.readinessScore}/100 · Contract-compliant seats ${summary.compliantSeatCount}/${records.length}`
      : `보호 지수 ${summary.readinessScore}/100 · 표준계약·크레딧 준수 ${summary.compliantSeatCount}/${records.length}좌석`,
    en
      ? "All 5 seats maintain separated secondary IP rights and >=18h mandatory weekly rest."
      : "5개 역할 좌석 전체 2차적저작물권 별도 협의 분리 및 주 18~24시간 의무 휴식 기준 반영됨",
  ];

  const watchOutBase =
    overloadedSeats.length > 0 || unsignedSeats.length > 0
      ? [
          en
            ? "Starting color/inking work before signing the standard contract risks credit and unit-rate disputes."
            : "표준계약 서명 전 채색·선화 원고를 투입하면 정산 단가 및 크레딧 표기 분쟁 위험이 발생합니다.",
          en
            ? "Sustained >100% cut load degrades line quality and triggers mid-season hiatus risk."
            : "주간 상한 100% 초과 배정이 누적되면 작화 품질 저하와 시즌 중 휴재 리스크가 급증합니다.",
        ]
      : [
          en
            ? "Keep near-limit seats (90-99%) monitored if extra action cuts are added mid-week."
            : "회차 중 액션 컷이 추가될 경우 상한 근접 좌석(90% 이상)의 버퍼를 먼저 점검하세요.",
        ];

  const cap = walkIn15m ? 1 : 2;
  const mustDoItems = mustDoBase.slice(0, cap);
  const mustKnowItems = mustKnowBase.slice(0, cap);
  const watchOutItems = watchOutBase.slice(0, cap);

  const glanceCard: SurfaceGlanceCard = Object.freeze({
    contextAndGoal: en
      ? `Crew Capacity & Contract Matrix (Score ${summary.readinessScore}/100)`
      : `제작진 주간 용량·표준계약 매트릭스 (보호 지수 ${summary.readinessScore}/100)`,
    yourCoreMove: mustDoItems[0] ?? "",
    topRisk: watchOutItems[0] ?? "",
  });

  const allHealthy = overloadedSeats.length === 0 && unsignedSeats.length === 0;
  const openingMove = en
    ? allHealthy
      ? `"All ${records.length} crew seats are within safe weekly cut caps with signed standard contracts and separated secondary rights."`
      : `"Before locking this week's episode board, let's resolve ${doNowAction?.roleTitle ?? "our priority crew item"} so capacity and contracts stay protected."`
    : allHealthy
      ? `"${records.length}개 역할 좌석 모두 주간 안전 컷 상한과 표준계약·2차권 분리 서명이 완료되어 이번 화 제작을 시작하겠습니다."`
      : `"이번 화 착수 전에 ${doNowAction?.roleTitle ?? "우선 조정 좌석"}의 용량·표준계약 보호 조치부터 먼저 확정하겠습니다."`;

  const headerLine = en
    ? `[30s Crew & Contract Brief${walkIn15m ? " · <15m Walk-In" : ""}] Protection ${summary.readinessScore}/100`
    : `[30초 크루 용량·계약 브리프${walkIn15m ? " · <15분 압축" : ""}] 보호 지수 ${summary.readinessScore}/100`;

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
      ? en ? "Standard Contract Counsel" : "표준계약·저작권 자문"
      : specialistSwap === "security"
        ? en ? "Rights & Credit Auditor" : "크레딧·권리 감사"
        : en ? "Series Managing PD" : "연재 총괄 PD";

  const advisors: readonly SurfaceAdvisorVerdict[] = Object.freeze([
    makeAdvisor("01", "operator", en ? "Studio Operator" : "제작 운영 리드", overloadedSeats.length === 0 ? "for" : "conditional", en,
      en
        ? overloadedSeats.length === 0 ? "Lead Art and Inking Assistant loads sit safely below weekly burnout thresholds." : "Transfer 8 cuts from Lead Art (111%) to Inking Assistant (51%) immediately."
        : overloadedSeats.length === 0 ? "메인 작화와 선화 어시 좌석 배정이 주간 번아웃 상한 이내로 안정화되었습니다." : "메인 작화(111%) 초과 8컷을 여유가 있는 선화 어시(51%) 좌석으로 즉시 이관해야 합니다."),
    makeAdvisor("02", "skeptic", en ? "Burnout & Risk Skeptic" : "과부하·분쟁 검증", allHealthy ? "for" : "against", en,
      en
        ? allHealthy ? "Zero overloaded seats and 100% signed contracts verified." : `${overloadedSeats.length} overloaded seat(s) and ${unsignedSeats.length} unsigned contract(s) block safe kickoff.`
        : allHealthy ? "과부하 좌석 0건 및 전 좌석 표준계약 서명이 확인되었습니다." : `과부하 ${overloadedSeats.length}건·미서명 계약 ${unsignedSeats.length}건 해소 전 원고 강행에 반대합니다.`),
    makeAdvisor("03", specialistSwap, specialistRoleLabel, unsignedSeats.length === 0 ? "for" : "against", en,
      specialistSwap === "legal-ip"
        ? en
          ? unsignedSeats.length === 0 ? "Standard contracts and secondary IP separation clauses are complete across all 5 seats." : "Sign the pending per-cut standard contract before handing off flat/FX files."
          : unsignedSeats.length === 0 ? "5개 좌석 전원 표준계약 서명과 2차적저작물권 분리 합의가 완비되었습니다." : "채색·후보정 파일 인계 전 컷당 단가 표준계약 서명을 반드시 먼저 마쳐야 합니다."
        : specialistSwap === "security"
          ? en ? "Public credit roles and secondary rights separation remain explicitly recorded per seat." : "좌석별 공식 크레딧 표기와 2차권 분리 여부가 누락 없이 기록되어 있습니다."
          : en ? "Keeping every artist under 100% weekly capacity sustains 50-episode serialization quality." : "주간 용량 100% 이하 유지는 장기 연재 작화 퀄리티를 지키는 핵심 안전장치입니다."),
    makeAdvisor("04", "customer", en ? "Crew Wellbeing Lens" : "작화팀·동료 관점", overloadedSeats.length === 0 ? "for" : "conditional", en,
      en ? "No surveillance leaderboard metrics used — capacity view protects rest hours with dignity." : "감시·순위 지표 없이 주간 휴식 시간과 적정 컷 분담만 투명하게 보호합니다."),
    makeAdvisor("05", "finance", en ? "Episode Budget Lens" : "회차 단가·예산", "for", en,
      en ? "Shifting 8 cuts within contracted assistant capacity avoids emergency rush-fee surcharges." : "선화 어시 여유 용량(35컷 상한) 안으로 8컷을 재배치해 긴급 외주 할증 비용을 예방합니다."),
  ]);

  const { againstCount, voteSummary } = summarizeVotes(advisors, en);
  const consensusVerdict = en
    ? allHealthy
      ? `Crew matrix approved (${voteSummary}) — Protection Score 100/100.`
      : `Action required before kickoff (${voteSummary}) — resolve ${doNowAction?.roleTitle ?? "pending seat"} first.`
    : allHealthy
      ? `크루 용량·계약 매트릭스 가결 (${voteSummary}) — 보호 지수 100/100 달성.`
      : `착수 전 보완 권고 (${voteSummary}) — ${doNowAction?.roleTitle ?? "미충족 좌석"} 우선 조치.`;

  const faultLineRebuttal = en
    ? "Hero Artist Overload vs. Assistant Delegation: Absorbing +5 extra cuts on Lead Art feels faster on day 1 but compounds fatigue and ink bottlenecks by mid-season."
    : "메인 작가 단독 소화 대 어시 분담 쟁점: 당장 5~8컷을 메인 작화가 떠안으면 소통은 빠르지만 중반부 피로 누적과 선화 병목으로 직결됩니다.";

  const decisionFlipThreshold = en
    ? `Flips to 100/100 Protection Ready when overloadedSeatCount (${overloadedSeats.length}) = 0 and compliantSeatCount (${summary.compliantSeatCount}/${records.length}) reaches ${records.length}/${records.length}.`
    : `과부하 좌석(${overloadedSeats.length}건)이 0건이 되고 표준계약 준수 좌석(${summary.compliantSeatCount}/${records.length})이 전원 충족되면 즉시 100/100 승인으로 전환됩니다.`;

  const energyCoachingLine =
    energyState === "fried"
      ? en ? "Low bandwidth mode: click 1-step cut rebalance now and save long contract appendices for tomorrow morning." : "방전 보호 모드: 지금 원클릭 8컷 분담 이관만 먼저 실행하고 세부 특약 검토는 내일 오전 골든타임에 진행하세요."
      : energyState === "sharp"
        ? en ? "Peak focus mode: lock both the 8-cut rebalance and pending standard contract signature right now." : "몰입 여유 모드: 초과 8컷 분담 이관과 미서명 표준계약 서명을 지금 한 번에 마무리하세요."
        : en ? "Steady rhythm mode: clear the top DO NOW seat protection action and share the crew memo." : "안정 리듬 모드: 최우선 DO NOW 좌석 보호 조치를 실행하고 크루 안내 메모를 공유하세요.";

  const memoHeadline = en
    ? `Weekly Crew Capacity & Contract Sync (Score ${summary.readinessScore}/100)`
    : `이번 화 제작진 컷 분담 및 표준계약 점검 공유 (보호 지수 ${summary.readinessScore}/100)`;
  const memoBody = en
    ? doNowAction ? `${doNowAction.rationale} ${doNowAction.microStarterStep}` : `All ${records.length} seats sit within safe weekly cut capacity with signed contracts and credit roles locked.`
    : doNowAction ? `${doNowAction.rationale}. ${doNowAction.microStarterStep}` : `${records.length}개 좌석 전원 주간 적정 컷 상한 및 표준계약·크레딧 서명 확인이 완료되었습니다.`;

  const voice = calibrateMemo({ lang, presetId: voicePresetId, customSample: customVoiceSample, headline: memoHeadline, body: memoBody, privacyMaskEnabled });

  const freshIdeasPaceSeed: PaceToFreshIdeasHandoffPacket = Object.freeze({
    handoffId: `crew-matrix-${summary.readinessScore}-${summary.overloadedSeatCount}`,
    presetId: "weekly-60",
    episodeLabel: en ? "Crew Burnout & Contract Guard" : "제작진 번아웃·계약 보호",
    targetCuts: 65,
    daysRemaining: allHealthy ? 5 : 2,
    dailyRequiredUnits: Math.max(2, overloadedSeats.length + unsignedSeats.length + 2),
    overallPct: summary.readinessScore,
    paceStatus: allHealthy ? "steady" : "tight",
    bottleneckStageId: "lineart",
    bottleneckStageLabelKo: "크루 컷 분담·계약",
    bottleneckStageLabelEn: "Crew Capacity & Contract",
    bottleneckPct: summary.readinessScore,
    recommendedCoreLensId: "practical-playbook",
    recommendedLensIndex: 3,
    recommendedCutCount: 3,
    prescriptionKo: `웹툰 팀 주간 컷 용량 상한·표준계약 보호(${summary.readinessScore}/100) 사례를 3컷 스튜디오 협업 시드로 확장합니다.`,
    prescriptionEn: `Turn sustainable crew cut capacity & contract guard (${summary.readinessScore}/100) into a 3-cut studio ops seed.`,
    sourceTitleKo: en ? "Crew Burnout Guard & Contract Brief" : "제작진 번아웃 가드·표준계약 브리프",
    sourceContentKo: `${briefClipboardText}\n\n${voice.text}`,
    createdAtIso: "2026-12-06T00:00:00.000Z",
  });

  return Object.freeze({ lang, energyState, hardDeadlineToday, walkIn15m, overloadedSeatCount: overloadedSeats.length, unsignedContractCount: unsignedSeats.length, readinessScore: summary.readinessScore, headerLine, glanceCard, mustDoItems, mustKnowItems, watchOutItems, openingMove, briefClipboardText, doNowAction, energyCoachingLine, voteSummary, againstCount, consensusVerdict, faultLineRebuttal, decisionFlipThreshold, advisors, voiceCard: voice.voiceCard, calibratedCrewMemo: voice.text, freshIdeasPaceSeed });
}

export function buildCutDependencyPerspectivesAndBrief(params: {
  readonly input: CutDependencyEstimatorInput;
  readonly report: CutDependencyCriticalPathReport;
  readonly energyState: EnergyBandwidthState;
  readonly hardDeadlineToday: boolean;
  readonly walkIn15m?: boolean;
  readonly specialistSwap: AdvisorySpecialistSwapId;
  readonly voicePresetId: VoicePresetId;
  readonly customVoiceSample?: string;
  readonly privacyMaskEnabled?: boolean;
  readonly lang: "ko" | "en";
}): CutDependencyPerspectivesReport {
  const { input, report, energyState, hardDeadlineToday, walkIn15m = false, specialistSwap, voicePresetId, customVoiceSample = "", privacyMaskEnabled = false, lang } = params;
  const en = lang === "en";

  let doNowAction: CutDepScheduleAdjustment | null = null;
  if (report.deadlineRiskLevel !== "safe") {
    if (input.parallelInkingAssistants < 3 && (report.bottleneckNodeId === "main-inking" || input.parallelInkingAssistants === 1)) {
      const nextCrew = (input.parallelInkingAssistants + 1) as 2 | 3;
      const sim = evaluateEpisodeCutDependencyCriticalPath({ ...input, parallelInkingAssistants: nextCrew });
      const saved = Math.max(1, report.criticalPathHours - sim.criticalPathHours);
      doNowAction = {
        kind: "scale-inking-crew",
        nextParallelInkingAssistants: nextCrew,
        nextTargetCutCount: input.targetCutCount,
        nextActionCutRatioPercent: input.actionCutRatioPercent,
        projectedCriticalPathHours: sim.criticalPathHours,
        projectedSlackHours: sim.slackHours,
        savedHours: saved,
        tier: "steady-work",
        rationale: en
          ? `Scaling parallel inking crew (${input.parallelInkingAssistants} → ${nextCrew}) cuts critical path by ${saved}h (${report.criticalPathHours}h → ${sim.criticalPathHours}h, slack ${sim.slackHours >= 0 ? `+${sim.slackHours}h` : `${sim.slackHours}h`}).`
          : `선화 동시 투입 인원 증원(${input.parallelInkingAssistants}명 → ${nextCrew}명) 시 임계 경로 ${saved}h 단축(${report.criticalPathHours}h → ${sim.criticalPathHours}h, 여유 ${sim.slackHours >= 0 ? `+${sim.slackHours}h` : `${sim.slackHours}h`})`,
        microStarterStep: en
          ? `10m Starter: Lock storyboard cut split for ${nextCrew}-person parallel inking and assign dialogue cuts.`
          : `10분 착수: 콘티 컷 번호를 ${nextCrew}인 병렬 선화 구간으로 분할하고 대화 컷부터 배정합니다.`,
      };
    } else if (input.targetCutCount > 48) {
      const nextCuts = Math.max(40, input.targetCutCount - 8);
      const sim = evaluateEpisodeCutDependencyCriticalPath({ ...input, targetCutCount: nextCuts });
      const saved = Math.max(1, report.criticalPathHours - sim.criticalPathHours);
      doNowAction = {
        kind: "trim-target-cuts",
        nextParallelInkingAssistants: input.parallelInkingAssistants,
        nextTargetCutCount: nextCuts,
        nextActionCutRatioPercent: input.actionCutRatioPercent,
        projectedCriticalPathHours: sim.criticalPathHours,
        projectedSlackHours: sim.slackHours,
        savedHours: saved,
        tier: energyState === "sharp" ? "deep-work" : "steady-work",
        rationale: en
          ? `Trimming 8 transition cuts (${input.targetCutCount} → ${nextCuts}) recovers ${saved}h (${report.criticalPathHours}h → ${sim.criticalPathHours}h, slack ${sim.slackHours >= 0 ? `+${sim.slackHours}h` : `${sim.slackHours}h`}).`
          : `전환 컷 8컷 축소(${input.targetCutCount}컷 → ${nextCuts}컷) 시 임계 경로 ${saved}h 회복(${report.criticalPathHours}h → ${sim.criticalPathHours}h, 여유 ${sim.slackHours >= 0 ? `+${sim.slackHours}h` : `${sim.slackHours}h`})`,
        microStarterStep: en
          ? "10m Starter: Defer 8 non-cliffhanger transition cuts to next episode's opening hook."
          : "10분 착수: 클리프행어에 영향 없는 전환 8컷을 다음 화 오프닝 훅으로 이관합니다.",
      };
    } else {
      const nextAction = Math.max(10, input.actionCutRatioPercent - 15);
      const sim = evaluateEpisodeCutDependencyCriticalPath({ ...input, actionCutRatioPercent: nextAction });
      const saved = Math.max(1, report.criticalPathHours - sim.criticalPathHours);
      doNowAction = {
        kind: "trim-action-density",
        nextParallelInkingAssistants: input.parallelInkingAssistants,
        nextTargetCutCount: input.targetCutCount,
        nextActionCutRatioPercent: nextAction,
        projectedCriticalPathHours: sim.criticalPathHours,
        projectedSlackHours: sim.slackHours,
        savedHours: saved,
        tier: "low-drain",
        rationale: en
          ? `Lowering crowd/action density (${input.actionCutRatioPercent}% → ${nextAction}%) saves ${saved}h on critical path.`
          : `고밀도 액션·군중 비중 조정(${input.actionCutRatioPercent}% → ${nextAction}%)으로 임계 경로 ${saved}h 절감`,
        microStarterStep: en
          ? "10m Starter: Convert 3 wide crowd shots into close-up reaction + speedline panels."
          : "10분 착수: 원경 군중 3컷을 클로즈업 리액션·집중선 연출로 경량화합니다.",
      };
    }
  }

  const mustDoBase = doNowAction
    ? [
        doNowAction.rationale,
        en
          ? `Start 3D BG layout and Main Inking concurrently right after Storyboard Lock (saves ${report.parallelSavedHours}h)`
          : `콘티 확정 직후 3D 배경 배치와 인물 선화를 동시 착수해 직렬 대비 ${report.parallelSavedHours}h 단축 유지`,
      ]
    : [
        en
          ? `Maintain +${report.slackHours}h safe buffer with 3D BG + Inking concurrency (${report.parallelSavedHours}h saved)`
          : `3D 배경·인물 선화 병렬 진행(${report.parallelSavedHours}h 단축)으로 마감 여유 +${report.slackHours}h 유지`,
      ];

  const mustKnowBase = [
    en
      ? `Critical path ${report.criticalPathHours}h vs. sequential ${report.sequentialTotalHours}h (weekly budget ${input.weeklyDeadlineBudgetHours}h)`
      : `병렬 임계 경로 ${report.criticalPathHours}h / 직렬 총공수 ${report.sequentialTotalHours}h (주간 예산 ${input.weeklyDeadlineBudgetHours}h)`,
    en
      ? `Primary bottleneck stage: ${report.bottleneckNodeId} · Target ${report.clampedCutCount} cuts`
      : `현재 최대 병목 공정: ${report.bottleneckNodeId} · 목표 ${report.clampedCutCount}컷`,
  ];

  const watchOutBase =
    report.deadlineRiskLevel === "overrun"
      ? [
          en
            ? `Critical path exceeds weekly budget by ${Math.abs(report.slackHours)}h — late storyboard edits will cascade across flatting and lettering.`
            : `임계 경로가 주간 가용 예산을 ${Math.abs(report.slackHours)}h 초과했습니다. 콘티 지연 시 채색·식자 마감이 연쇄 붕괴됩니다.`,
          en
            ? "Lock dialogue script before parallel branch kickoff so 3D camera angles are not re-rendered."
            : "3D 카메라 앵글 재렌더링이 발생하지 않도록 병렬 분기 전에 대사·콘티 락을 확정하세요.",
        ]
      : [
          en
            ? "Keep >=10h slack buffer before lettering & final QC to absorb unexpected revision pins."
            : "식자·최종 검수 전 최소 +10h 여유 버퍼를 유지해야 돌발 수정 핀을 안전하게 흡수할 수 있습니다.",
        ];

  const cap = walkIn15m ? 1 : 2;
  const mustDoItems = mustDoBase.slice(0, cap);
  const mustKnowItems = mustKnowBase.slice(0, cap);
  const watchOutItems = watchOutBase.slice(0, cap);

  const glanceCard: SurfaceGlanceCard = Object.freeze({
    contextAndGoal: en
      ? `6-Stage Cut DAG (${report.criticalPathHours}h critical path · ${report.slackHours >= 0 ? `+${report.slackHours}h` : `${report.slackHours}h`} slack)`
      : `6공정 컷 의존성 DAG (임계 ${report.criticalPathHours}h · 여유 ${report.slackHours >= 0 ? `+${report.slackHours}h` : `${report.slackHours}h`})`,
    yourCoreMove: mustDoItems[0] ?? "",
    topRisk: watchOutItems[0] ?? "",
  });

  const openingMove = en
    ? report.deadlineRiskLevel === "safe"
      ? `"6-stage DAG sits safely at ${report.criticalPathHours}h (+${report.slackHours}h buffer) thanks to ${report.parallelSavedHours}h saved on 3D BG + Inking concurrency."`
      : `"Current ${report.clampedCutCount}-cut DAG leaves ${report.slackHours}h slack; applying our DO NOW adjustment recovers ${doNowAction?.savedHours ?? 0}h immediately."`
    : report.deadlineRiskLevel === "safe"
      ? `"3D 배경·인물 선화 병렬 진행으로 ${report.parallelSavedHours}h를 단축해 임계 경로 ${report.criticalPathHours}h(여유 +${report.slackHours}h) 안전권입니다."`
      : `"현재 ${report.clampedCutCount}컷 기준 마감 여유가 ${report.slackHours}h라, DO NOW 조정으로 ${doNowAction?.savedHours ?? 0}h 버퍼부터 즉시 확보하겠습니다."`;

  const headerLine = en
    ? `[30s DAG Critical-Path Brief${walkIn15m ? " · <15m Walk-In" : ""}] ${report.criticalPathHours}h / ${input.weeklyDeadlineBudgetHours}h Budget`
    : `[30초 컷 의존성 임계경로 브리프${walkIn15m ? " · <15분 압축" : ""}] 임계 ${report.criticalPathHours}h / 예산 ${input.weeklyDeadlineBudgetHours}h`;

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
      ? en ? "Turnkey & Overtime Guard" : "외주 납기·야근 보호 자문"
      : specialistSwap === "security"
        ? en ? "Pipeline Buffer Auditor" : "파이프라인 버퍼 감사"
        : en ? "Storyboard Pacing PD" : "콘티·연출 총괄 PD";

  const isSafe = report.deadlineRiskLevel === "safe";
  const advisors: readonly SurfaceAdvisorVerdict[] = Object.freeze([
    makeAdvisor("01", "operator", en ? "DAG Pipeline Lead" : "공정 스케줄 리드", isSafe ? "for" : "conditional", en,
      en
        ? isSafe ? `3D BG and Main Inking join cleanly with +${report.slackHours}h slack.` : `Bottleneck sits on ${report.bottleneckNodeId}; apply DO NOW (${doNowAction?.savedHours ?? 0}h saved).`
        : isSafe ? `3D 배경과 선화 병렬 합류 지점이 안정적이며 +${report.slackHours}h 버퍼가 확보되었습니다.` : `${report.bottleneckNodeId} 병목 해소를 위해 DO NOW 조정(${doNowAction?.savedHours ?? 0}h 단축)이 필요합니다.`),
    makeAdvisor("02", "skeptic", en ? "Deadline Risk Skeptic" : "마감 리스크 검증", report.deadlineRiskLevel === "overrun" ? "against" : isSafe ? "for" : "conditional", en,
      en
        ? report.deadlineRiskLevel === "overrun" ? `Overrun of ${Math.abs(report.slackHours)}h leaves zero room for QC pin fixes.` : `Slack buffer (${report.slackHours}h) absorbs final QC checks.`
        : report.deadlineRiskLevel === "overrun" ? `주간 예산 대비 ${Math.abs(report.slackHours)}h 초과 상태라 검수 수정 대응이 불가능합니다.` : `마감 여유(${report.slackHours}h) 안에서 최종 식자·검수 대응이 가능합니다.`),
    makeAdvisor("03", specialistSwap, specialistRoleLabel, isSafe ? "for" : "conditional", en,
      specialistSwap === "legal-ip"
        ? en ? "Preventing negative slack avoids last-minute rush surcharges and overnight labor." : "마감 초과를 사전에 차단해야 심야 긴급 외주 할증과 무리한 철야 작업을 막을 수 있습니다."
        : specialistSwap === "security"
          ? en ? "Keep >=10h buffer before final C2PA/slice export preflight." : "최종 슬라이스·반출 프리플라이트 전에 최소 10시간 버퍼를 확보하는 것이 안전합니다."
          : en ? "Trimming non-essential transition panels sharpens scroll pacing while saving hours." : "불필요한 전환 컷을 덜어내면 세로 스크롤 몰입감도 살아나고 임계 시간도 단축됩니다."),
    makeAdvisor("04", "customer", en ? "Reader Pacing Lens" : "독자 몰입 관점", "for", en,
      en ? "Protecting coloring and lighting hours preserves highlight scene quality for readers." : "채색·조명 후보정 시간을 지켜야 하이라이트 장면의 독자 체감 작화 완성도가 유지됩니다."),
    makeAdvisor("05", "finance", en ? "Unit-Cost & ROI Lens" : "공수·단가 효율", isSafe ? "for" : "conditional", en,
      en ? `Parallel branch saves ${report.parallelSavedHours}h over single-thread baseline (${report.sequentialTotalHours}h).` : `직렬 대비 ${report.parallelSavedHours}h를 병렬 분업으로 절감해 주간 단가 효율을 방어합니다.`),
  ]);

  const { againstCount, voteSummary } = summarizeVotes(advisors, en);
  const consensusVerdict = en
    ? isSafe
      ? `DAG schedule approved (${voteSummary}) — +${report.slackHours}h safe slack locked.`
      : `Schedule adjustment advised (${voteSummary}) — recover ${doNowAction?.savedHours ?? 0}h on ${report.bottleneckNodeId}.`
    : isSafe
      ? `6공정 DAG 일정 가결 (${voteSummary}) — 마감 여유 +${report.slackHours}h 확보.`
      : `임계 경로 조정 권고 (${voteSummary}) — ${report.bottleneckNodeId} 중심 ${doNowAction?.savedHours ?? 0}h 회복 필요.`;

  const faultLineRebuttal = en
    ? "Adding Parallel Inking Crew vs. Trimming Cut Scope: Adding an assistant preserves all cuts at higher unit cost, whereas trimming 8 transition cuts saves hours across every downstream stage for free."
    : "선화 인원 증원 대 목표 컷 축소 쟁점: 어시 증원은 컷 수를 유지하지만 외주 단가가 늘고, 전환 8컷 축소는 추가 비용 없이 채색·식자까지 전 공정 시간을 동시에 줄입니다.";

  const decisionFlipThreshold = en
    ? `Flips to Safe Schedule (>= +10h slack) once criticalPathHours drops from ${report.criticalPathHours}h to <= ${input.weeklyDeadlineBudgetHours - 10}h.`
    : `임계 경로 시간(${report.criticalPathHours}h)이 ${input.weeklyDeadlineBudgetHours - 10}h 이하로 내려가 마감 여유 +10h 이상을 확보하면 즉시 안전 등급으로 전환됩니다.`;

  const energyCoachingLine =
    energyState === "fried"
      ? en ? "Low bandwidth mode: apply the 1-click DO NOW buffer preset now rather than re-planning all 6 stages." : "방전 보호 모드: 6개 공정을 전부 다시 짜지 말고 원클릭 DO NOW 버퍼 회복안만 먼저 적용하세요."
      : energyState === "sharp"
        ? en ? "Peak focus mode: lock Storyboard & 3D BG split early to maximize parallel branch savings." : "몰입 여유 모드: 콘티 확정과 3D 배경 분기 구성을 지금 잠가 병렬 단축 효과를 극대화하세요."
        : en ? "Steady rhythm mode: keep slack >= +10h and share the DAG schedule note with crew." : "안정 리듬 모드: 마감 여유 +10h 이상을 유지하고 공정별 합류 시각 메모를 공유하세요.";

  const memoHeadline = en
    ? `Episode ${report.clampedCutCount}-Cut DAG Schedule (${report.criticalPathHours}h Critical Path)`
    : `이번 화 ${report.clampedCutCount}컷 DAG 일정 및 병렬 합류 공유 (임계 ${report.criticalPathHours}h)`;
  const memoBody = en
    ? doNowAction ? `${doNowAction.rationale} ${doNowAction.microStarterStep}` : `Parallel 3D BG + Inking saves ${report.parallelSavedHours}h, keeping +${report.slackHours}h slack within our ${input.weeklyDeadlineBudgetHours}h budget.`
    : doNowAction ? `${doNowAction.rationale}. ${doNowAction.microStarterStep}` : `3D 배경·선화 병렬 진행으로 ${report.parallelSavedHours}h를 단축해 주간 예산(${input.weeklyDeadlineBudgetHours}h) 내 여유 +${report.slackHours}h를 확보했습니다.`;

  const voice = calibrateMemo({ lang, presetId: voicePresetId, customSample: customVoiceSample, headline: memoHeadline, body: memoBody, privacyMaskEnabled });

  const freshIdeasPaceSeed: PaceToFreshIdeasHandoffPacket = Object.freeze({
    handoffId: `cut-dag-${report.clampedCutCount}-${report.criticalPathHours}`,
    presetId: "weekly-60",
    episodeLabel: en ? `${report.clampedCutCount}-Cut Critical Path` : `${report.clampedCutCount}컷 임계 경로`,
    targetCuts: report.clampedCutCount,
    daysRemaining: isSafe ? 5 : 2,
    dailyRequiredUnits: Math.max(4, Math.round(report.clampedCutCount / 5)),
    overallPct: isSafe ? 80 : 45,
    paceStatus: isSafe ? "steady" : "tight",
    bottleneckStageId: report.bottleneckNodeId === "bg-3d-layout" ? "bg3d" : "lineart",
    bottleneckStageLabelKo: "6공정 임계 경로",
    bottleneckStageLabelEn: "6-Stage Critical Path",
    bottleneckPct: isSafe ? 80 : 45,
    recommendedCoreLensId: "what-they-missed",
    recommendedLensIndex: 4,
    recommendedCutCount: 3,
    prescriptionKo: `3D 배경·인물 선화 병렬 분업(${report.parallelSavedHours}h 단축) 설계를 3컷 웹툰 제작 비하인드 시드로 전환합니다.`,
    prescriptionEn: `Turn parallel 3D BG + Inking DAG savings (${report.parallelSavedHours}h saved) into a 3-cut making-of seed.`,
    sourceTitleKo: en ? "6-Stage Cut DAG Critical-Path Brief" : "6공정 컷 의존성 임계경로 브리프",
    sourceContentKo: `${briefClipboardText}\n\n${voice.text}`,
    createdAtIso: "2026-12-06T00:00:00.000Z",
  });

  return Object.freeze({ lang, energyState, hardDeadlineToday, walkIn15m, deadlineRiskLevel: report.deadlineRiskLevel, slackHours: report.slackHours, criticalPathHours: report.criticalPathHours, headerLine, glanceCard, mustDoItems, mustKnowItems, watchOutItems, openingMove, briefClipboardText, doNowAction, energyCoachingLine, voteSummary, againstCount, consensusVerdict, faultLineRebuttal, decisionFlipThreshold, advisors, voiceCard: voice.voiceCard, calibratedScheduleMemo: voice.text, freshIdeasPaceSeed });
}
