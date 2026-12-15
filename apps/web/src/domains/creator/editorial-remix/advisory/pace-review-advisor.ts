/**
 * studio-pace-review-perspectives-voice.ts — Cross-surface v2.0 `get-more-perspectives` (5-Advisor Panel)
 * + `match-my-writing-style` (6-Dimension Voice Card) engine for:
 * 1) CreatorSerializationPaceBoard (Serialization Pace & Scope Trade-off + Status Notice)
 * 2) ProductionReviewRequestForm & ProductionExternalReviewWizard (Internal/External Review Handoff Memo)
 *
 * Also exports zero-allocation shared surface advisory, vote-counting, energy-scoring,
 * and bilingual PII-masking primitives reused across all sibling studio perspective engines.
 */

import { deidentifyInternalDraftText } from "../channel-drafts/distribution-quality";
import {
  calibratePersonalVoiceDraft,
  type AdvisorySpecialistSwapId,
  type AdvisoryStanceId,
  type CognitiveDemandTier,
  type EnergyBandwidthState,
  type VoicePresetId,
} from "./advisory-voice-chain";
import { diagnosePaceForFreshIdeasHandoff, type PaceToFreshIdeasHandoffPacket } from "../pacing/spark-pace-motion-bridge";
import { PACE_STAGES, type SerializationPaceState, type SerializationPaceSummary } from "../pacing/serialization-pace-model";

export const SURFACE_DETERMINISTIC_CREATED_AT_ISO = "2026-12-06T00:00:00.000Z" as const;

export const EN_SURFACE_CLICHES_RE =
  /in today's fast-paced world|game-changer|paradigm shift|unlock seamless synergy/gi;

const EN_REDACT_EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const EN_REDACT_PHONE_RE = /\b01[016789][-.\s]?\d{3,4}[-.\s]?\d{4}\b/g;
const EN_REDACT_ID_RE = /\b(?:PRJ|SEC|CONF|INT)-[A-Z0-9-]+\b/gi;
const SAMPLE_LEAD_SPLIT_RE = /[.?!\n]/;

export interface SurfaceAdvisorVerdict {
  readonly slotIndex: string;
  readonly roleId: string;
  readonly roleLabel: string;
  readonly stance: AdvisoryStanceId;
  readonly stanceLabel: string;
  readonly rationale: string;
}

export interface SurfaceVoiceCardSummary {
  readonly presetId: VoicePresetId;
  readonly sourceLabel: string;
  readonly registerLabel: string;
  readonly cadenceLabel: string;
  readonly openingHabit: string;
  readonly closingHabit: string;
}

export interface PaceRecommendedAdjustment {
  readonly nextTargetCuts: number;
  readonly nextDaysRemaining: number;
  readonly actionLabel: string;
}

export interface PaceAdvisoryAndVoiceReport {
  readonly lang: "ko" | "en";
  readonly decisionQuestion: string;
  readonly voteSummary: string;
  readonly forCount: number;
  readonly conditionalCount: number;
  readonly againstCount: number;
  readonly consensusVerdict: string;
  readonly faultLineRebuttal: string;
  readonly decisionFlipThreshold: string;
  readonly keyGuardrail: string;
  readonly advisors: readonly SurfaceAdvisorVerdict[];
  readonly recommendedAdjustment: PaceRecommendedAdjustment;
  readonly voiceCard: SurfaceVoiceCardSummary;
  readonly calibratedMemoText: string;
  readonly freshIdeasPaceSeed: PaceToFreshIdeasHandoffPacket;
}

export interface ReviewHandoffAdvisoryAndVoiceReport {
  readonly lang: "ko" | "en";
  readonly mode: "internal-request" | "external-share";
  readonly decisionQuestion: string;
  readonly voteSummary: string;
  readonly forCount: number;
  readonly conditionalCount: number;
  readonly againstCount: number;
  readonly consensusVerdict: string;
  readonly faultLineRebuttal: string;
  readonly decisionFlipThreshold: string;
  readonly keyGuardrail: string;
  readonly advisors: readonly SurfaceAdvisorVerdict[];
  readonly voiceCard: SurfaceVoiceCardSummary;
  readonly calibratedMemoText: string;
}

export function stripEnglishSurfaceCliches(text: string): string {
  EN_SURFACE_CLICHES_RE.lastIndex = 0;
  return text.replace(EN_SURFACE_CLICHES_RE, "").trim();
}

export function maskSurfaceBilingualText(
  text: string,
  lang: "ko" | "en",
  enabled: boolean,
): string {
  if (!enabled || !text) return text;
  if (lang === "ko") return deidentifyInternalDraftText(text);
  return text
    .replace(EN_REDACT_EMAIL_RE, "[redacted-email]")
    .replace(EN_REDACT_PHONE_RE, "[redacted-phone]")
    .replace(EN_REDACT_ID_RE, "[redacted-id]");
}

export function surfaceStanceLabel(stance: AdvisoryStanceId, en: boolean): string {
  if (stance === "for") return en ? "For" : "찬성";
  if (stance === "against") return en ? "Against" : "반대";
  return en ? "Conditional" : "조건부 찬성";
}

export function makeSurfaceAdvisor(
  slotIndex: string,
  roleId: string,
  roleLabel: string,
  stance: AdvisoryStanceId,
  en: boolean,
  rationale: string,
): SurfaceAdvisorVerdict {
  return Object.freeze({
    slotIndex,
    roleId,
    roleLabel,
    stance,
    stanceLabel: surfaceStanceLabel(stance, en),
    rationale,
  });
}

export function summarizeSurfaceVotes(
  advisors: readonly SurfaceAdvisorVerdict[],
  en: boolean,
): {
  readonly forCount: number;
  readonly conditionalCount: number;
  readonly againstCount: number;
  readonly voteSummary: string;
} {
  let forCount = 0;
  let conditionalCount = 0;
  let againstCount = 0;
  for (let i = 0; i < advisors.length; i += 1) {
    const s = advisors[i]!.stance;
    if (s === "for") forCount += 1;
    else if (s === "against") againstCount += 1;
    else conditionalCount += 1;
  }
  return {
    forCount,
    conditionalCount,
    againstCount,
    voteSummary: en
      ? `For ${forCount} · Conditional ${conditionalCount} · Against ${againstCount}`
      : `찬성 ${forCount} · 조건부 ${conditionalCount} · 반대 ${againstCount}`,
  };
}

export function scoreSurfaceEnergyTier(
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

function calibrateBilingualVoice(params: {
  readonly lang: "ko" | "en";
  readonly presetId: VoicePresetId;
  readonly customSample: string;
  readonly baseHeadline: string;
  readonly baseBody: string;
  readonly privacyMaskEnabled: boolean;
  readonly maxLength?: number;
}): { readonly voiceCard: SurfaceVoiceCardSummary; readonly calibratedText: string } {
  const {
    lang,
    presetId,
    customSample,
    baseHeadline,
    baseBody,
    privacyMaskEnabled,
    maxLength,
  } = params;

  if (lang === "ko") {
    const koResult = calibratePersonalVoiceDraft({
      presetId,
      customSampleKo: customSample,
      baseHeadlineKo: baseHeadline,
      baseBodyKo: baseBody,
      privacyMaskEnabled,
    });
    const text = maxLength ? koResult.rewrittenDraftKo.slice(0, maxLength) : koResult.rewrittenDraftKo;
    return {
      voiceCard: {
        presetId: koResult.voiceCard.presetId,
        sourceLabel: koResult.voiceCard.sourceLabelKo,
        registerLabel: koResult.voiceCard.registerLabelKo,
        cadenceLabel: koResult.voiceCard.cadenceLabelKo,
        openingHabit: koResult.voiceCard.openingHabitKo,
        closingHabit: koResult.voiceCard.closingHabitKo,
      },
      calibratedText: text,
    };
  }

  const trimmedSample = customSample.trim();
  const effectivePreset: VoicePresetId =
    trimmedSample.length >= 8 ? "custom-sample" : presetId === "custom-sample" ? "concise-lead" : presetId;

  const cleanedHeadline = maskSurfaceBilingualText(
    stripEnglishSurfaceCliches(baseHeadline),
    "en",
    privacyMaskEnabled,
  );
  const cleanedBody = maskSurfaceBilingualText(
    stripEnglishSurfaceCliches(baseBody),
    "en",
    privacyMaskEnabled,
  );

  if (effectivePreset === "formal-partner") {
    const raw = `Subject: ${cleanedHeadline}\n\nHello team, sharing the current checkpoint update below. ${cleanedBody}\n\nPlease confirm approval or share revision notes by the target date.`;
    return {
      voiceCard: {
        presetId: "formal-partner",
        sourceLabel: "Formal Partner & Editorial Preset",
        registerLabel: "Professional Formal",
        cadenceLabel: "Evidence-first · 2-sentence blocks",
        openingHabit: "Direct subject + scope summary",
        closingHabit: "Explicit turnaround confirmation",
      },
      calibratedText: maxLength ? raw.slice(0, maxLength) : raw,
    };
  }

  if (effectivePreset === "warm-creator-note") {
    const raw = `${cleanedHeadline}\n\nQuick studio update from the desk: ${cleanedBody} Let me know which detail stands out most to you.`;
    return {
      voiceCard: {
        presetId: "warm-creator-note",
        sourceLabel: "Warm Creator Note Preset",
        registerLabel: "Conversational Peer",
        cadenceLabel: "Warm rhythm · concrete craft detail",
        openingHabit: "Studio desk check-in",
        closingHabit: "Low-friction feedback prompt",
      },
      calibratedText: maxLength ? raw.slice(0, maxLength) : raw,
    };
  }

  if (effectivePreset === "custom-sample") {
    const leadClause = maskSurfaceBilingualText(
      trimmedSample.split(SAMPLE_LEAD_SPLIT_RE)[0]?.trim().slice(0, 36) || "Quick note",
      "en",
      privacyMaskEnabled,
    );
    const raw = `${cleanedHeadline}\n\n${cleanedBody}\n\nPlease share your call on the priority items.`;
    return {
      voiceCard: {
        presetId: "custom-sample",
        sourceLabel: "Custom Writing Sample",
        registerLabel: "Matched Sample Tone",
        cadenceLabel: `Sample-locked (${leadClause}...)`,
        openingHabit: "Mirrors sample lead rhythm",
        closingHabit: "Direct next-step check",
      },
      calibratedText: maxLength ? raw.slice(0, maxLength) : raw,
    };
  }

  const raw = `[Summary] ${cleanedHeadline}\n${cleanedBody}\nNext: Confirm priority scope today.`;
  return {
    voiceCard: {
      presetId: "concise-lead",
      sourceLabel: "Concise Studio Lead Preset",
      registerLabel: "Crisp Direct",
      cadenceLabel: "Short active lines · zero filler",
      openingHabit: "Conclusion-first header",
      closingHabit: "Single actionable next step",
    },
    calibratedText: maxLength ? raw.slice(0, maxLength) : raw,
  };
}

export function evaluatePaceBoardAdvisoryAndVoice(params: {
  readonly state: SerializationPaceState;
  readonly summary: SerializationPaceSummary;
  readonly lang: "ko" | "en";
  readonly specialistSwap?: AdvisorySpecialistSwapId;
  readonly voicePresetId?: VoicePresetId;
  readonly customVoiceSample?: string;
  readonly privacyMaskEnabled?: boolean;
}): PaceAdvisoryAndVoiceReport {
  const {
    state,
    summary,
    lang,
    specialistSwap = "none",
    voicePresetId = "concise-lead",
    customVoiceSample = "",
    privacyMaskEnabled = false,
  } = params;
  const en = lang === "en";
  const mask = (v: string) => maskSurfaceBilingualText(v, lang, privacyMaskEnabled);

  let bottleneck = PACE_STAGES[0]!;
  let lowestPct = summary.stagePercentages[bottleneck.id] ?? 0;
  for (let i = 1; i < PACE_STAGES.length; i += 1) {
    const stage = PACE_STAGES[i]!;
    const pct = summary.stagePercentages[stage.id] ?? 0;
    if (pct < lowestPct) {
      lowestPct = pct;
      bottleneck = stage;
    }
  }
  const bLabel = en ? bottleneck.labelEn : bottleneck.labelKo;
  const safeEp = mask(state.episodeLabel);
  const isTight = summary.status === "tight";
  const isAhead = summary.status === "ahead";

  const opStance: AdvisoryStanceId = isTight ? "against" : "for";
  const skStance: AdvisoryStanceId = isTight ? "against" : isAhead ? "for" : "conditional";
  const cuStance: AdvisoryStanceId = "for";
  const fiStance: AdvisoryStanceId = isTight ? "conditional" : "for";

  const specialistAdvisor: SurfaceAdvisorVerdict =
    specialistSwap === "editorial-pd"
      ? makeSurfaceAdvisor(
          "03",
          "editorial-pd",
          en ? "Serialization PD" : "연재 PD 자문",
          isTight ? "conditional" : "for",
          en,
          en
            ? `Protect the cliffhanger beat on ${safeEp}, but merge 15% of exposition panels if ${bLabel} (${lowestPct}%) lags.`
            : `${safeEp} 엔딩 클리프행어 컷만 지키고, ${bLabel}(${lowestPct}%) 병목 구간의 설명 컷 15%를 과감히 압축하세요.`,
        )
      : specialistSwap === "legal-ip"
        ? makeSurfaceAdvisor(
            "03",
            "legal-ip",
            en ? "Contract & IP Advisor" : "연재 계약·IP 자문",
            "conditional",
            en,
            en
              ? `Verify minimum panel count clause before trimming below ${Math.max(4, Math.round(state.targetCuts * 0.85))} cuts.`
              : `목표 컷 수를 ${Math.max(4, Math.round(state.targetCuts * 0.85))}컷 미만으로 줄일 때는 플랫폼 최소 컷 수 약정을 먼저 확인하세요.`,
          )
        : specialistSwap === "security"
          ? makeSurfaceAdvisor(
              "03",
              "security",
              en ? "Spoiler & Security Guard" : "원고 보안 자문",
              "conditional",
              en,
              en
                ? "Strip unreleased plot spoilers and internal episode codes before sharing pace notices externally."
                : "외부 근황 공유 시 미공개 스포일러 대사와 내부 관리 코드를 비식별 처리한 뒤 게시하세요.",
            )
          : makeSurfaceAdvisor(
              "03",
              "visionary",
              en ? "Art & Pacing Director" : "연출·작화 감독",
              isAhead ? "for" : "conditional",
              en,
              en
                ? `Reuse 3D camera presets on ${bLabel} (${lowestPct}%) so key emotional close-ups keep full detail.`
                : `${bLabel}(${lowestPct}%) 구간은 3D 카메라 프리셋을 재사용해 감정 클로즈업 컷의 작화 밀도를 방어하세요.`,
            );

  const advisors: readonly SurfaceAdvisorVerdict[] = Object.freeze([
    makeSurfaceAdvisor(
      "01",
      "operator",
      en ? "Production Ops" : "제작 공정 총괄",
      opStance,
      en,
      en
        ? `Requires ${summary.dailyRequiredUnits} cuts/day across D-${state.daysRemaining}; ${bLabel} is at ${lowestPct}%.`
        : `남은 D-${state.daysRemaining} 동안 하루 ${summary.dailyRequiredUnits}컷 소화가 필요하며 ${bLabel}(${lowestPct}%) 병목 해소가 선결 조건입니다.`,
    ),
    makeSurfaceAdvisor(
      "02",
      "skeptic",
      en ? "Burnout & QA Skeptic" : "번아웃·품질 리스크 감사",
      skStance,
      en,
      isTight
        ? en
          ? "Sustaining this daily load invites wrist fatigue and late lettering typos; cut non-essential panels now."
          : "현재 일일 작업량을 강행하면 후반부 작화 붕괴와 식자 오탈자 재작업 위험이 급증하므로 즉시 감축해야 합니다."
        : en
          ? `Watch ${bLabel} (${lowestPct}%) handoff queue so final review retains a 24h buffer.`
          : `최종 검수 24시간 버퍼가 무너지지 않도록 ${bLabel}(${lowestPct}%) 지연을 선제 차단하세요.`,
    ),
    specialistAdvisor,
    makeSurfaceAdvisor(
      "04",
      "customer",
      en ? "Reader Advocate" : "독자 몰입 대변인",
      cuStance,
      en,
      en
        ? "Readers reward sharp pacing and emotional payoff over padded transition panels."
        : "독자는 컷 수 자체보다 끊기지 않는 호흡과 엔딩 타격감을 훨씬 높게 평가합니다.",
    ),
    makeSurfaceAdvisor(
      "05",
      "finance",
      en ? "Episode Economics" : "정산·세이브 재무",
      fiStance,
      en,
      en
        ? "Avoiding unplanned hiatus preserves platform ranking momentum and assistant outsourcing budget."
        : "무리한 강행으로 인한 휴재 손실보다 세이브 버퍼 1일 확보가 연재 수익 방어에 유리합니다.",
    ),
  ]);

  const votes = summarizeSurfaceVotes(advisors, en);
  const safeTrimCuts = Math.max(4, Math.round(state.targetCuts * 0.85));
  const safeExtendDays = Math.min(30, state.daysRemaining + 1);
  const boostCuts = Math.min(200, state.targetCuts + (state.targetCuts <= 16 ? 2 : 4));

  const recommendedAdjustment: PaceRecommendedAdjustment = isTight
    ? {
        nextTargetCuts: safeTrimCuts,
        nextDaysRemaining: safeExtendDays,
        actionLabel: en
          ? `Apply Safe Scope (${safeTrimCuts} cuts · D-${safeExtendDays})`
          : `자문단 안전 감축안 적용 (${safeTrimCuts}컷 · D-${safeExtendDays})`,
      }
    : isAhead
      ? {
          nextTargetCuts: boostCuts,
          nextDaysRemaining: state.daysRemaining,
          actionLabel: en
            ? `Expand Craft Scope (${boostCuts} cuts)`
            : `여유 리듬 밀도 확장 (${boostCuts}컷)`,
        }
      : {
          nextTargetCuts: state.targetCuts,
          nextDaysRemaining: safeExtendDays,
          actionLabel: en
            ? `Lock +1 Buffer Day (D-${safeExtendDays})`
            : `검수 버퍼 +1일 확보 (D-${safeExtendDays})`,
        };

  const flipDailyThreshold = Math.max(4, Math.ceil(state.targetCuts / 6));
  const decisionQuestion = en
    ? `Hold ${state.targetCuts}-cut scope on ${safeEp} (D-${state.daysRemaining}) vs adjust scope/buffer?`
    : `${safeEp} 목표 ${state.targetCuts}컷(D-${state.daysRemaining}) 원안 유지 vs 안전 감축·버퍼 조정?`;

  const consensusVerdict = isTight
    ? en
      ? `Trim scope to ${safeTrimCuts} cuts and secure D-${safeExtendDays} buffer while protecting the climax beat.`
      : `클라이맥스 연출만 보존하고 목표 분량을 ${safeTrimCuts}컷(D-${safeExtendDays})으로 줄여 마감 사고를 차단하세요.`
    : en
      ? `Maintain ${state.targetCuts}-cut cadence (${summary.overallPct}% done) while clearing ${bLabel} (${lowestPct}%) first.`
      : `현재 ${state.targetCuts}컷(진행률 ${summary.overallPct}%) 원안을 유지하되 ${bLabel}(${lowestPct}%) 병목부터 우선 해소하세요.`;

  const faultLineRebuttal = en
    ? `Reader Advocate favors full emotional beats vs Ops/Skeptic warning against ${summary.dailyRequiredUnits} cuts/day overload.`
    : `독자 몰입 유지 찬성 측과 일일 ${summary.dailyRequiredUnits}컷 과부하·품질 저하를 경고하는 공정·리스크 감사 측이 대립합니다.`;

  const decisionFlipThreshold = en
    ? `Flip rule: If required pace exceeds ${flipDailyThreshold} cuts/day or ${bLabel} stays under 35% at D-2, switch immediately to ${safeTrimCuts} cuts.`
    : `반전 임계치: 일일 필요량이 ${flipDailyThreshold}컷을 넘거나 D-2 시점 ${bLabel} 진행률이 35% 미만이면 즉시 ${safeTrimCuts}컷 감축안으로 전환합니다.`;

  const keyGuardrail = specialistAdvisor.rationale;

  const baseHeadline = en
    ? `${safeEp} Serialization Pace & Scope Update (${summary.overallPct}% complete)`
    : `${safeEp} 연재 진행률 ${summary.overallPct}% 점검 및 분량·마감 운영 공유`;

  const baseBody = en
    ? `Current progress is ${summary.overallPct}% (${summary.dailyRequiredUnits} cuts/day needed across D-${state.daysRemaining}). ${consensusVerdict}`
    : `현재 전체 공정 ${summary.overallPct}% 진행 중이며 남은 D-${state.daysRemaining} 기준 하루 ${summary.dailyRequiredUnits}컷 페이스가 필요합니다. ${consensusVerdict}`;

  const voice = calibrateBilingualVoice({
    lang,
    presetId: voicePresetId,
    customSample: customVoiceSample,
    baseHeadline,
    baseBody,
    privacyMaskEnabled,
  });

  const baseSeed = diagnosePaceForFreshIdeasHandoff(state, summary, SURFACE_DETERMINISTIC_CREATED_AT_ISO);
  const freshIdeasPaceSeed: PaceToFreshIdeasHandoffPacket = Object.freeze({
    ...baseSeed,
    handoffId: `${baseSeed.handoffId}-adv-${specialistSwap}-${voice.voiceCard.presetId}`,
    sourceTitleKo: en
      ? `${safeEp} 5-Advisor Pace Verdict (${bLabel})`
      : `${safeEp} 5인 자문단 마감·분량 결정 (${bLabel})`,
    sourceContentKo: `${decisionQuestion}\n[${votes.voteSummary}] ${consensusVerdict}\n${decisionFlipThreshold}\n\n${voice.calibratedText}`,
  });

  return Object.freeze({
    lang,
    decisionQuestion,
    voteSummary: votes.voteSummary,
    forCount: votes.forCount,
    conditionalCount: votes.conditionalCount,
    againstCount: votes.againstCount,
    consensusVerdict,
    faultLineRebuttal,
    decisionFlipThreshold,
    keyGuardrail,
    advisors,
    recommendedAdjustment,
    voiceCard: voice.voiceCard,
    calibratedMemoText: voice.calibratedText,
    freshIdeasPaceSeed,
  });
}

export function evaluateReviewHandoffAdvisoryAndVoice(params: {
  readonly mode: "internal-request" | "external-share";
  readonly episodeOrSubmissionLabel: string;
  readonly reviewerLabel: string;
  readonly laneOrPermissionLabel: string;
  readonly checkpointLabels?: readonly string[];
  readonly dueOrExpiryDays: number;
  readonly allowDownload?: boolean;
  readonly shareUrl?: string | null;
  readonly rawMemo?: string;
  readonly lang: "ko" | "en";
  readonly specialistSwap?: AdvisorySpecialistSwapId;
  readonly voicePresetId?: VoicePresetId;
  readonly customVoiceSample?: string;
  readonly privacyMaskEnabled?: boolean;
}): ReviewHandoffAdvisoryAndVoiceReport {
  const {
    mode,
    episodeOrSubmissionLabel,
    reviewerLabel,
    laneOrPermissionLabel,
    checkpointLabels = [],
    dueOrExpiryDays,
    allowDownload = false,
    shareUrl = null,
    rawMemo = "",
    lang,
    specialistSwap = mode === "external-share" ? "security" : "editorial-pd",
    voicePresetId = mode === "external-share" ? "formal-partner" : "concise-lead",
    customVoiceSample = "",
    privacyMaskEnabled = false,
  } = params;
  const en = lang === "en";
  const mask = (v: string) => maskSurfaceBilingualText(v, lang, privacyMaskEnabled);

  const safeTarget = mask(episodeOrSubmissionLabel.trim() || (en ? "Current Manuscript" : "현재 제출본"));
  const safeReviewer = mask(reviewerLabel.trim() || (en ? "Reviewer" : "검수 담당자"));
  const safeLane = mask(laneOrPermissionLabel.trim() || (en ? "General Review" : "기본 검수"));
  const tightTurnaround = dueOrExpiryDays <= 1;
  const riskyDownload = mode === "external-share" && allowDownload;
  const missingCheckpoints = mode === "internal-request" && checkpointLabels.length === 0;

  const opStance: AdvisoryStanceId = tightTurnaround ? "conditional" : "for";
  const skStance: AdvisoryStanceId = riskyDownload || missingCheckpoints ? "against" : "conditional";
  const cuStance: AdvisoryStanceId = "for";
  const fiStance: AdvisoryStanceId = riskyDownload ? "conditional" : "for";

  const specialistAdvisor: SurfaceAdvisorVerdict =
    specialistSwap === "legal-ip"
      ? makeSurfaceAdvisor(
          "03",
          "legal-ip",
          en ? "IP & Rights Counsel" : "IP·저작권 자문",
          riskyDownload ? "against" : "conditional",
          en,
          riskyDownload
            ? en
              ? "Disable raw manuscript download on external links unless NDA & redistribution terms are signed."
              : "외부 링크에서 원본 다운로드 허용 시 미공개 원고 유출 위험이 크므로 워터마크 열람 전용으로 제한하세요."
            : en
              ? "Keep watermark enforcement active and state confidential review scope in the handoff note."
              : "워터마크 보호 고지와 외부 유출 금지 안내 문구를 전달 메모에 함께 명시하세요.",
        )
      : specialistSwap === "security"
        ? makeSurfaceAdvisor(
            "03",
            "security",
            en ? "Security & Leak Guard" : "보안·유출 방지 자문",
            riskyDownload ? "against" : "for",
            en,
            riskyDownload
              ? en
                ? "High leak exposure: turn off original file download and cap link expiry to <=7 days."
                : "원본 다운로드가 켜져 있습니다. 외부 공유 시 다운로드를 끄고 만료 기한을 7일 이하로 제한하세요."
              : en
                ? `Tokenized watermark link (${dueOrExpiryDays}d window) keeps external proofing contained.`
                : `워터마크 적용 및 ${dueOrExpiryDays}일 기한 설정으로 외부 검수 보안 기준을 충족합니다.`,
          )
        : makeSurfaceAdvisor(
            "03",
            "editorial-pd",
            en ? "Editorial PD" : "연재 PD 자문",
            missingCheckpoints ? "conditional" : "for",
            en,
            missingCheckpoints
              ? en
                ? "Select at least 1-2 concrete checkpoints so the reviewer focuses on high-impact fixes."
                : "검수 왕복을 줄이려면 체크포인트를 1~2개 이상 지정해 핵심 확인 포인트를 좁혀 주세요."
              : en
                ? `Clear scope (${safeLane}) keeps review feedback actionable on the first pass.`
                : `${safeLane} 중심의 명확한 검수 범위 지정으로 1차 피드백 정확도가 높아집니다.`,
          );

  const advisors: readonly SurfaceAdvisorVerdict[] = Object.freeze([
    makeSurfaceAdvisor(
      "01",
      "operator",
      en ? "Review Ops" : "검수 운영 총괄",
      opStance,
      en,
      tightTurnaround
        ? en
          ? `1-day window for ${safeReviewer} is tight; highlight the top 1 priority cut in your note.`
          : `${safeReviewer} 회신 기한이 촉박하므로 메모 첫 줄에 최우선 확인 컷 1건을 콕 집어 안내하세요.`
        : en
          ? `${dueOrExpiryDays}-day window gives ${safeReviewer} clear runway for ${safeLane}.`
          : `${dueOrExpiryDays}일 일정으로 ${safeReviewer}(${safeLane}) 검수 리드타임이 안정적입니다.`,
    ),
    makeSurfaceAdvisor(
      "02",
      "skeptic",
      en ? "Rework & Risk Auditor" : "재작업·리스크 감사",
      skStance,
      en,
      riskyDownload
        ? en
          ? "Original asset download enabled on external URL creates irreversible leak risk."
          : "외부 무로그인 링크에 원본 다운로드 허용이 포함되어 회수 불가능한 유출 위험이 있습니다."
        : missingCheckpoints
          ? en
            ? "Unscoped review requests trigger vague subjective comments and extra revision rounds."
            : "체크포인트 없는 검수 요청은 모호한 피드백과 재작업 루프를 유발할 수 있습니다."
          : en
            ? "Pin reference images on ambiguous color/pose notes to avoid 2nd-round rework."
            : "색감·연출 수정 요청 시 기준 레퍼런스를 함께 확인하도록 안내해 재작업을 막으세요.",
    ),
    specialistAdvisor,
    makeSurfaceAdvisor(
      "04",
      "customer",
      en ? "Reviewer UX Lens" : "검수자 경험 대변인",
      cuStance,
      en,
      en
        ? "A 3-line voice-matched note stating what changed and what to approve saves 50% review time."
        : "변경 핵심과 결정 요청 사항을 3문장 이내로 정리해 주면 검수자 피로도가 절반으로 줄어듭니다.",
    ),
    makeSurfaceAdvisor(
      "05",
      "finance",
      en ? "Schedule Cost Guard" : "일정·비용 자문",
      fiStance,
      en,
      en
        ? "Single-pass sign-off prevents late overtime redraws before episode lock."
        : "1회전 내 명확한 승인 확정이 마감 직전 야간 수정 비용을 가장 크게 아껴 줍니다.",
    ),
  ]);

  const votes = summarizeSurfaceVotes(advisors, en);
  const decisionQuestion =
    mode === "external-share"
      ? en
        ? `Dispatch external review link for "${safeTarget}" (${safeLane}, ${dueOrExpiryDays}d expiry)?`
        : `"${safeTarget}" 외부 검수 링크(${safeLane} · ${dueOrExpiryDays}일 만료) 전달 조건이 적절한가?`
      : en
        ? `Send internal review request on "${safeTarget}" to ${safeReviewer} (${safeLane})?`
        : `"${safeTarget}" 검수 요청을 ${safeReviewer}(${safeLane})에게 현재 조건으로 발송할까?`;

  const consensusVerdict = riskyDownload
    ? en
      ? "Hold external dispatch until raw download is disabled or explicit partner clearance is noted."
      : "원본 다운로드 옵션을 해제하거나 파트너 사전 합의 문구를 명시한 뒤 링크를 전달하세요."
    : en
      ? `Proceed with ${safeLane} handoff and attach a concise scope-locked memo.`
      : `${safeLane} 검수 범위와 회신 기준을 담은 윤문 메모와 함께 바로 전달하세요.`;

  const faultLineRebuttal = riskyDownload
    ? en
      ? "Fast partner convenience clashes with Security/IP audit blocking raw file downloads."
      : "외부 파트너 편의성(원본 전달)과 미공개 원고 유출을 경고하는 보안·IP 감사가 충돌합니다."
    : en
      ? "Fast dispatch speed vs adding explicit checkpoint guardrails to prevent vague feedback."
      : "빠른 즉시 발송 편의성과 모호한 피드백 방지를 위한 체크포인트 구체화 요구가 맞섭니다.";

  const decisionFlipThreshold =
    mode === "external-share"
      ? en
        ? "Flip rule: If external recipient is outside signed NDA roster or expiry >7 days, force viewer/commenter watermark-only mode."
        : "반전 임계치: NDA 미체결 외부 인원이거나 만료 기한이 7일을 초과하면 즉시 다운로드 차단·워터마크 전용으로 전환합니다."
      : en
        ? "Flip rule: If >3 checkpoints are selected with <=1 day left, split into a 2-stage urgent gate check first."
        : "반전 임계치: 마감 1일 이하에서 체크포인트가 3개를 넘으면 긴급 승인 항목 1~2건으로 먼저 분리 요청합니다.";

  const cpSummary =
    checkpointLabels.length > 0
      ? checkpointLabels.map((c) => mask(c)).join(", ")
      : en
        ? "overall flow and continuity"
        : "전체 연출 흐름 및 컷 연결";

  const trimmedRaw = mask(rawMemo.trim());
  const baseHeadline =
    mode === "external-share"
      ? en
        ? `[External Review] ${safeTarget} (${safeLane} · ${dueOrExpiryDays}d valid)`
        : `[외부 검수 요청] ${safeTarget} (${safeLane} · ${dueOrExpiryDays}일 유효)`
      : en
        ? `[Review Request] ${safeTarget} — ${safeLane}`
        : `[검수 요청] ${safeTarget} · ${safeLane} 확인 부탁드립니다`;

  const baseBody =
    mode === "external-share"
      ? en
        ? `${trimmedRaw ? `${trimmedRaw} ` : ""}Access link${shareUrl ? `: ${shareUrl}` : ""} (watermarked, expires in ${dueOrExpiryDays} days${allowDownload ? ", raw download enabled" : ", view/comment only"}).`
        : `${trimmedRaw ? `${trimmedRaw} ` : ""}전달 링크${shareUrl ? `: ${shareUrl}` : ""} (워터마크 자동 적용 · ${dueOrExpiryDays}일 후 만료${allowDownload ? " · 원본 다운로드 허용" : " · 다운로드 제한"}).`
      : en
        ? `${trimmedRaw ? `${trimmedRaw} ` : ""}Please focus on ${cpSummary} for ${safeReviewer} (${dueOrExpiryDays}d window).`
        : `${trimmedRaw ? `${trimmedRaw} ` : ""}${safeReviewer}님, 이번 회차는 [${cpSummary}] 항목 중심으로 확인 부탁드립니다.`;

  const voice = calibrateBilingualVoice({
    lang,
    presetId: voicePresetId,
    customSample: customVoiceSample,
    baseHeadline,
    baseBody,
    privacyMaskEnabled,
    maxLength: mode === "internal-request" ? 480 : undefined,
  });

  return Object.freeze({
    lang,
    mode,
    decisionQuestion,
    voteSummary: votes.voteSummary,
    forCount: votes.forCount,
    conditionalCount: votes.conditionalCount,
    againstCount: votes.againstCount,
    consensusVerdict,
    faultLineRebuttal,
    decisionFlipThreshold,
    keyGuardrail: specialistAdvisor.rationale,
    advisors,
    voiceCard: voice.voiceCard,
    calibratedMemoText: voice.calibratedText,
  });
}
