/**
 * studio-division-consensus-perspectives-energy.ts — Cross-surface v2.0 `get-more-perspectives`
 * (5-Advisor Fault-Line Mediation) + `focus-my-energy` (DO NOW & 10m Starter) + `match-my-writing-style`
 * engine for:
 * 1) ProductionDivisionHandoffTriageSuite (Division Handoff Queue — zero lazy-preview side effects)
 * 2) ProductionCreativeReviewConsensusSuite (Draw-Over Pin & 5-Department Quorum Consensus)
 */

import type {
  CreativeReviewConsensusSummary,
  CutDrawOverAnnotationPin,
  DepartmentConsensusVote,
  ReviewerDepartment,
  VersionStackSnapshot,
} from "../production-hub/production-creative-review-consensus-model";
import type { DivisionHandoffQueueEntry } from "../production-hub/production-division-handoff-queue";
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

export interface DivisionTriagedTaskAction {
  readonly taskId: string;
  readonly taskTitle: string;
  readonly tier: CognitiveDemandTier;
  readonly estimatedMinutes: number;
  readonly urgent: boolean;
  readonly hasTransitionTarget: boolean;
  readonly rationale: string;
  readonly microStarterStep: string;
}

export interface DivisionEnergyAndPerspectivesReport {
  readonly lang: "ko" | "en";
  readonly energyState: EnergyBandwidthState;
  readonly hardDeadlineToday: boolean;
  readonly totalEntryCount: number;
  readonly blockedOrStaleCount: number;
  readonly unassignedCount: number;
  readonly doNowAction: DivisionTriagedTaskAction | null;
  readonly deferredCount: number;
  readonly energyCoachingLine: string;
  readonly voteSummary: string;
  readonly againstCount: number;
  readonly consensusVerdict: string;
  readonly faultLineRebuttal: string;
  readonly decisionFlipThreshold: string;
  readonly advisors: readonly SurfaceAdvisorVerdict[];
  readonly voiceCard: SurfaceVoiceCardSummary;
  readonly calibratedHandoffMemo: string;
  readonly freshIdeasPaceSeed: PaceToFreshIdeasHandoffPacket;
}

export interface ConsensusTriagedAction {
  readonly kind: "resolve-pin" | "approve-desk";
  readonly targetPinId: string | null;
  readonly targetDepartment: ReviewerDepartment | null;
  readonly title: string;
  readonly tier: CognitiveDemandTier;
  readonly estimatedMinutes: number;
  readonly urgent: boolean;
  readonly microStarterStep: string;
}

export interface ConsensusMediationAndEnergyReport {
  readonly lang: "ko" | "en";
  readonly energyState: EnergyBandwidthState;
  readonly hardDeadlineToday: boolean;
  readonly holdoutDeskCount: number;
  readonly mustFixOpenCount: number;
  readonly suggestionOpenCount: number;
  readonly doNowAction: ConsensusTriagedAction | null;
  readonly energyCoachingLine: string;
  readonly voteSummary: string;
  readonly againstCount: number;
  readonly consensusVerdict: string;
  readonly faultLineRebuttal: string;
  readonly decisionFlipThreshold: string;
  readonly advisors: readonly SurfaceAdvisorVerdict[];
  readonly voiceCard: SurfaceVoiceCardSummary;
  readonly calibratedConsensusMemo: string;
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
  if (lang === "ko") return deidentifyInternalDraftText(text);
  return text
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, "[redacted-email]")
    .replace(/\b01[016789][-.\s]?\d{3,4}[-.\s]?\d{4}\b/g, "[redacted-phone]")
    .replace(/\b(?:PRJ|SEC|CONF|INT)-[A-Z0-9-]+\b/gi, "[redacted-id]");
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
      baseHeadlineKo: headline,
      baseBodyKo: body,
      privacyMaskEnabled,
    });
    return {
      voiceCard: {
        presetId: ko.voiceCard.presetId,
        sourceLabel: ko.voiceCard.sourceLabelKo,
        registerLabel: ko.voiceCard.registerLabelKo,
        cadenceLabel: ko.voiceCard.cadenceLabelKo,
        openingHabit: ko.voiceCard.openingHabitKo,
        closingHabit: ko.voiceCard.closingHabitKo,
      },
      text: ko.rewrittenDraftKo,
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
      voiceCard: {
        presetId: "formal-partner",
        sourceLabel: "Formal Partner & Desk Preset",
        registerLabel: "Professional Formal",
        cadenceLabel: "Structured decision & SLA check",
        openingHabit: "Direct subject header",
        closingHabit: "Explicit sign-off request",
      },
      text: `Subject: ${safeHead}\n\nHello team, sharing the current mediation summary below. ${safeBody}\n\nPlease confirm sign-off within the current SLA window.`,
    };
  }
  if (effective === "warm-creator-note") {
    return {
      voiceCard: {
        presetId: "warm-creator-note",
        sourceLabel: "Warm Studio Peer Preset",
        registerLabel: "Warm Collaborative",
        cadenceLabel: "Supportive peer flow",
        openingHabit: "Studio desk check-in",
        closingHabit: "Low-friction sync prompt",
      },
      text: `${safeHead}\n\nQuick sync across desks: ${safeBody} Let's lock the priority step first and keep momentum smooth.`,
    };
  }
  if (effective === "custom-sample") {
    const samplePreview = maskValue(trimmed.split(/[.?!\n]/)[0]?.trim().slice(0, 30) || "Custom sample", "en", privacyMaskEnabled);
    return {
      voiceCard: {
        presetId: "custom-sample",
        sourceLabel: "Custom Writing Sample",
        registerLabel: "Sample-Matched Voice",
        cadenceLabel: `Mirrors sample (${samplePreview}...)`,
        openingHabit: "Sample-locked opener",
        closingHabit: "Direct next-step check",
      },
      text: `${safeHead}\n\n${safeBody}\n\nShare your call on the priority item today.`,
    };
  }
  return {
    voiceCard: {
      presetId: "concise-lead",
      sourceLabel: "Concise Studio Lead Preset",
      registerLabel: "Crisp Direct",
      cadenceLabel: "Short active lines",
      openingHabit: "Decision-first lead",
      closingHabit: "Single immediate action",
    },
    text: `[Mediation] ${safeHead}\n${safeBody}\nNext: Execute DO NOW item immediately.`,
  };
}

export function buildDivisionQueueEnergyAndPerspectives(params: {
  readonly entries: readonly DivisionHandoffQueueEntry[];
  readonly episodeLabel: string;
  readonly lang: "ko" | "en";
  readonly energyState?: EnergyBandwidthState;
  readonly hardDeadlineToday?: boolean;
  readonly specialistSwap?: AdvisorySpecialistSwapId;
  readonly voicePresetId?: VoicePresetId;
  readonly customVoiceSample?: string;
  readonly privacyMaskEnabled?: boolean;
}): DivisionEnergyAndPerspectivesReport {
  const {
    entries,
    episodeLabel,
    lang,
    energyState = "steady",
    hardDeadlineToday = false,
    specialistSwap = "editorial-pd",
    voicePresetId = "concise-lead",
    customVoiceSample = "",
    privacyMaskEnabled = false,
  } = params;
  const en = lang === "en";
  const mask = (v: string) => maskValue(v, lang, privacyMaskEnabled);
  const safeEp = mask(episodeLabel.trim() || "EP.01");

  // Inspect only O(1) fields without ever reading `entry.action.preview` (preserves scale laziness).
  const windowEntries = entries.slice(0, 20);
  let blockedOrStaleCount = 0;
  let unassignedCount = 0;
  for (const entry of windowEntries) {
    const hasIncompleteDep = entry.dependencies.some((d) => !d.complete);
    if (
      entry.task.status === "blocked" ||
      hasIncompleteDep ||
      !entry.inputVersionsCurrent ||
      entry.uncheckedCount > 0
    ) {
      blockedOrStaleCount += 1;
    }
    if (entry.activeAssignmentIds.length === 0) {
      unassignedCount += 1;
    }
  }

  const actions: DivisionTriagedTaskAction[] = windowEntries.map((entry) => {
    const safeTitle = mask(entry.task.title);
    const hasIncompleteDep = entry.dependencies.some((d) => !d.complete);
    const isBlockedOrStale =
      entry.task.status === "blocked" || hasIncompleteDep || !entry.inputVersionsCurrent;
    const isReviewOrDone =
      entry.task.status === "internal-review" || entry.task.status === "approved";
    const tier: CognitiveDemandTier = isBlockedOrStale
      ? "deep-work"
      : isReviewOrDone
        ? "low-drain"
        : "steady-work";
    const baseMins = tier === "deep-work" ? 20 : tier === "steady-work" ? 14 : 6;
    const force10m = hardDeadlineToday && (isBlockedOrStale || entry.uncheckedCount > 0);

    return {
      taskId: entry.task.id,
      taskTitle: safeTitle,
      tier,
      estimatedMinutes: force10m ? 10 : baseMins,
      urgent: isBlockedOrStale || entry.uncheckedCount > 0,
      hasTransitionTarget: entry.action !== null,
      rationale: !entry.inputVersionsCurrent
        ? en ? "Pinned input drift" : "고정 입력 버전 불일치"
        : hasIncompleteDep
          ? en ? "Upstream dependency open" : "선행 공정 미완료"
          : isReviewOrDone
            ? en ? "Quick review/handoff check" : "빠른 검수·인계 확인"
            : en ? "Ready for stage transition" : "다음 공정 전환 가능",
      microStarterStep: force10m
        ? en
          ? `10m starter: Open "${safeTitle}" details and pin the latest upstream approved revision first.`
          : `10분 첫 단계: "${safeTitle}" 상세를 열어 선행 승인 입력 버전 1개만 먼저 재고정하세요.`
        : en
          ? `Verify "${safeTitle}" inputs and advance handoff status.`
          : `"${safeTitle}" 고정 입력과 담당 배정을 확인한 뒤 다음 단계로 넘기세요.`,
    };
  });

  const sorted = [...actions].sort(
    (a, b) =>
      scoreEnergyTier(b.tier, b.urgent, energyState, hardDeadlineToday) -
      scoreEnergyTier(a.tier, a.urgent, energyState, hardDeadlineToday),
  );
  const deferredCount =
    energyState === "fried" && !hardDeadlineToday
      ? sorted.filter((a) => a.tier === "deep-work").length
      : 0;
  const eligible =
    energyState === "fried" && !hardDeadlineToday
      ? sorted.filter((a) => a.tier !== "deep-work")
      : sorted;
  const doNowAction = eligible[0] ?? sorted[0] ?? null;

  const energyCoachingLine =
    energyState === "fried" && hardDeadlineToday
      ? en
        ? "Fried + Deadline Today: Slicing top dependency/input blocker into a 10-minute pin-fix starter."
        : "방전 직전 + 오늘 마감: 막힌 입력·선행 의존성 작업을 10분 버전 고정 첫 단계로 쪼개 바로 풉니다."
      : energyState === "fried"
        ? en
          ? "Low bandwidth: Clearing quick review/approved handoffs first and deferring complex dependency knots."
          : "저에너지 보호 모드: 복잡한 선행 의존성 해소는 잠시 미루고 빠른 검수·승인 인계 확인부터 정리합니다."
        : energyState === "sharp"
          ? en
            ? "Peak focus window: Unblocking stale pinned inputs and upstream dependencies first."
            : "고집중 골든타임: 선행 공정 병목과 고정 입력 버전 불일치 항목부터 최우선 해소합니다."
          : en
            ? "Steady cadence: Advancing ready division tasks in clean 14-minute handoff blocks."
            : "안정 리듬 모드: 준비 완료된 분업 작업을 순서대로 막힘없이 다음 공정으로 넘깁니다.";

  const specialist =
    specialistSwap === "legal-ip"
      ? makeAdvisor("03", "legal-ip", en ? "Rights & Attribution Guard" : "권리·귀속 자문", unassignedCount > 0 ? "conditional" : "for", en, en ? "Ensure every division task has an eligible assigned owner for contributor credit tracking." : "참여 크레딧 누락을 막기 위해 담당자 미배정 분업 작업부터 배정을 확정하세요.")
      : specialistSwap === "security"
        ? makeAdvisor("03", "security", en ? "Revision Integrity Guard" : "버전 무결성 자문", blockedOrStaleCount > 0 ? "against" : "for", en, en ? "Block downstream handoffs whenever pinned input digests diverge from approved upstream outputs." : "고정 입력 해시가 최신 승인본과 다를 때는 하위 공정 전달을 멈추고 입력 버전을 먼저 갱신하세요.")
        : makeAdvisor("03", "editorial-pd", en ? "Editorial PD" : "연재 PD 자문", blockedOrStaleCount > 2 ? "conditional" : "for", en, en ? `Prioritize story-to-line continuity on ${safeEp} before batch-advancing downstream color tasks.` : `${safeEp} 선화·연출 연결성을 먼저 잠근 뒤 하위 채색·식자 인계를 일괄 진행하세요.`);

  const advisors: readonly SurfaceAdvisorVerdict[] = Object.freeze([
    makeAdvisor("01", "operator", en ? "Division Ops Lead" : "분업 운영 총괄", blockedOrStaleCount > 0 ? "conditional" : "for", en, en ? `Sampled ${windowEntries.length} queue item(s): ${blockedOrStaleCount} with input/dependency flags, ${unassignedCount} unassigned.` : `상위 ${windowEntries.length}개 인계 작업 중 차단·입력 점검 ${blockedOrStaleCount}건 · 담당 미배정 ${unassignedCount}건입니다.`),
    makeAdvisor("02", "skeptic", en ? "Dependency Risk Auditor" : "의존성·누락 감사", blockedOrStaleCount > 0 ? "against" : "for", en, blockedOrStaleCount > 0 ? (en ? "Advancing tasks with stale upstream revisions causes full-layer rework downstream." : "선행 승인본과 어긋난 입력 버전으로 후속 공정을 진행하면 레이어 전면 재작업이 발생합니다.") : en ? "All sampled upstream dependencies and pinned inputs are aligned." : "선행 의존성과 고정 입력 버전이 모두 정합합니다."),
    specialist,
    makeAdvisor("04", "customer", en ? "Next-Artist UX Lens" : "후속 작업자 대변인", "for", en, en ? "Receiving clean pinned inputs + completed brief checklists cuts handoff friction in half." : "고정 입력 버전과 체크 항목이 정리된 상태로 인계받으면 다음 공정 착수 시간이 절반으로 줄어듭니다."),
    makeAdvisor("05", "finance", en ? "Overtime Cost Guard" : "재작업 비용 방어", unassignedCount > 0 ? "conditional" : "for", en, en ? "Locking owner & reviewer assignments early prevents late bottleneck rush fees." : "담당자와 검수자를 조기 확정하면 마감 직전 긴급 외주 비용을 예방할 수 있습니다."),
  ]);

  const { againstCount, voteSummary } = summarizeVotes(advisors, en);
  const consensusVerdict =
    blockedOrStaleCount > 0
      ? en
        ? `Clear ${blockedOrStaleCount} input/dependency blocker(s) on ${safeEp} starting with "${doNowAction?.taskTitle ?? "top task"}".`
        : `${safeEp}의 입력·선행 점검 ${blockedOrStaleCount}건 중 "${doNowAction?.taskTitle ?? "최우선 작업"}"부터 해소하세요.`
      : en
        ? `Queue is healthy (${entries.length} task(s)) — execute "${doNowAction?.taskTitle ?? "next handoff"}" smoothly.`
        : `분업 큐(${entries.length}건)가 안정적입니다. "${doNowAction?.taskTitle ?? "다음 인계 작업"}"을 바로 진행하세요.`;

  const faultLineRebuttal = en
    ? "Fast parallel handoff speed clashes with Dependency Auditor insisting on strict upstream revision parity."
    : "병렬 공정 조기 착수 속도론과 선행 승인본 해시 일치를 요구하는 무결성 감사 관점이 대립합니다.";

  const decisionFlipThreshold = en
    ? "Flip rule: If >=2 upstream tasks have mismatched input digests, freeze downstream color/QC transitions and re-pin inputs."
    : "반전 임계치: 고정 입력 불일치 작업이 2건 이상이면 하위 채색·식자 전환을 멈추고 입력 버전 재고정부터 수행합니다.";

  const voice = calibrateMemo({
    lang,
    presetId: voicePresetId,
    customSample: customVoiceSample,
    headline: en ? `[Division Handoff] ${safeEp} (${entries.length} tasks)` : `[분업 인계 공유] ${safeEp} (총 ${entries.length}건)`,
    body: `${consensusVerdict} ${doNowAction ? doNowAction.microStarterStep : ""}`.trim(),
    privacyMaskEnabled,
  });

  const freshIdeasPaceSeed: PaceToFreshIdeasHandoffPacket = Object.freeze({
    handoffId: `division-queue-${safeEp}-${entries.length}-${blockedOrStaleCount}`,
    presetId: "weekly-60",
    episodeLabel: safeEp,
    targetCuts: Math.max(12, windowEntries.length * 4),
    daysRemaining: blockedOrStaleCount > 0 || hardDeadlineToday ? 1 : 3,
    dailyRequiredUnits: Math.max(1, windowEntries.length),
    overallPct: windowEntries.length > 0 ? Math.round(((windowEntries.length - blockedOrStaleCount) / windowEntries.length) * 100) : 100,
    paceStatus: blockedOrStaleCount > 0 || hardDeadlineToday ? "tight" : "steady",
    bottleneckStageId: "ink",
    bottleneckStageLabelKo: "분업 인계 큐",
    bottleneckStageLabelEn: "Division Queue",
    bottleneckPct: 60,
    recommendedCoreLensId: blockedOrStaleCount > 0 ? "practical-playbook" : "data-evidence-angle",
    recommendedLensIndex: blockedOrStaleCount > 0 ? 3 : 2,
    recommendedCutCount: 3,
    prescriptionKo: `${safeEp} 분업 인계 병목(${blockedOrStaleCount}건)을 3컷 레이어 인계 표준 플레이북 시드로 전환합니다.`,
    prescriptionEn: `Turn ${safeEp} division handoff blockers (${blockedOrStaleCount}) into a 3-cut pipeline playbook seed.`,
    sourceTitleKo: en ? `${safeEp} Division Handoff Mediation` : `${safeEp} 분업 인계 5인 중재 브리프`,
    sourceContentKo: voice.text,
    createdAtIso: new Date().toISOString(),
  });

  return Object.freeze({
    lang,
    energyState,
    hardDeadlineToday,
    totalEntryCount: entries.length,
    blockedOrStaleCount,
    unassignedCount,
    doNowAction,
    deferredCount,
    energyCoachingLine,
    voteSummary,
    againstCount,
    consensusVerdict,
    faultLineRebuttal,
    decisionFlipThreshold,
    advisors,
    voiceCard: voice.voiceCard,
    calibratedHandoffMemo: voice.text,
    freshIdeasPaceSeed,
  });
}

export function buildCreativeConsensusPerspectivesAndEnergy(params: {
  readonly pins: readonly CutDrawOverAnnotationPin[];
  readonly votes: readonly DepartmentConsensusVote[];
  readonly selectedVersion: VersionStackSnapshot;
  readonly summary: CreativeReviewConsensusSummary;
  readonly lang: "ko" | "en";
  readonly energyState?: EnergyBandwidthState;
  readonly hardDeadlineToday?: boolean;
  readonly specialistSwap?: AdvisorySpecialistSwapId;
  readonly voicePresetId?: VoicePresetId;
  readonly customVoiceSample?: string;
  readonly privacyMaskEnabled?: boolean;
}): ConsensusMediationAndEnergyReport {
  const {
    pins,
    votes,
    selectedVersion,
    summary,
    lang,
    energyState = "steady",
    hardDeadlineToday = false,
    specialistSwap = "editorial-pd",
    voicePresetId = "formal-partner",
    customVoiceSample = "",
    privacyMaskEnabled = false,
  } = params;
  const en = lang === "en";
  const mask = (v: string) => maskValue(v, lang, privacyMaskEnabled);

  const openMustFix = pins.filter((p) => !p.resolved && p.severity === "must-fix");
  const openSuggestions = pins.filter((p) => !p.resolved && p.severity === "suggestion");
  const holdoutDesks = votes.filter((v) => v.requiredForPublish && v.status !== "approved");

  const candidates: ConsensusTriagedAction[] = [];
  for (const pin of openMustFix) {
    const comment = mask(en ? pin.commentEn : pin.commentKo);
    const force10m = hardDeadlineToday;
    candidates.push({
      kind: "resolve-pin",
      targetPinId: pin.id,
      targetDepartment: null,
      title: en ? `Must-Fix C${String(pin.cutNumber).padStart(3, "0")} (${pin.tool})` : `필수 핀 C${String(pin.cutNumber).padStart(3, "0")} (${pin.tool})`,
      tier: "deep-work",
      estimatedMinutes: force10m ? 10 : 18,
      urgent: true,
      microStarterStep: force10m
        ? en
          ? `10m starter: Adjust C${String(pin.cutNumber).padStart(3, "0")} (${pin.xPct}%, ${pin.yPct}%) — "${comment}" and mark resolved.`
          : `10분 첫 단계: C${String(pin.cutNumber).padStart(3, "0")} (${pin.xPct}%, ${pin.yPct}%) "${comment}" 단일 레이어 수치만 즉시 보정하세요.`
        : comment,
    });
  }
  for (const desk of holdoutDesks) {
    const dLabel = mask(en ? desk.departmentLabelEn : desk.departmentLabelKo);
    const dNote = mask(en ? desk.noteEn : desk.noteKo);
    candidates.push({
      kind: "approve-desk",
      targetPinId: null,
      targetDepartment: desk.department,
      title: en ? `Sign off ${dLabel} (SLA ${desk.slaHoursRemaining}h)` : `${dLabel} 결재 확정 (SLA ${desk.slaHoursRemaining}h)`,
      tier: "steady-work",
      estimatedMinutes: 12,
      urgent: desk.slaHoursRemaining <= 3,
      microStarterStep: dNote,
    });
  }
  for (const sug of openSuggestions) {
    const comment = mask(en ? sug.commentEn : sug.commentKo);
    candidates.push({
      kind: "resolve-pin",
      targetPinId: sug.id,
      targetDepartment: null,
      title: en ? `Suggestion C${String(sug.cutNumber).padStart(3, "0")}` : `권장 제안 핀 C${String(sug.cutNumber).padStart(3, "0")}`,
      tier: "low-drain",
      estimatedMinutes: 5,
      urgent: false,
      microStarterStep: comment,
    });
  }

  const sorted = [...candidates].sort(
    (a, b) =>
      scoreEnergyTier(b.tier, b.urgent, energyState, hardDeadlineToday) -
      scoreEnergyTier(a.tier, a.urgent, energyState, hardDeadlineToday),
  );
  const eligible =
    energyState === "fried" && !hardDeadlineToday
      ? sorted.filter((c) => c.tier !== "deep-work")
      : sorted;
  const doNowAction = eligible[0] ?? sorted[0] ?? null;

  const energyCoachingLine =
    energyState === "fried" && hardDeadlineToday
      ? en
        ? "Fried + Master Lock Today: Slicing top must-fix draw-over pin into a 10-minute numeric layer tweak."
        : "방전 직전 + 마스터 반출 마감: 필수 드로오버 핀 1건을 10분 레이어 수치 보정 단계로 쪼개 바로 잠금 해제합니다."
      : energyState === "fried"
        ? en
          ? "Low bandwidth: Clearing quick suggestion pins or desk checks before heavy redraws."
          : "저에너지 보호 모드: 가벼운 권장 핀 점검부터 처리해 리듬을 회복합니다."
        : energyState === "sharp"
          ? en
            ? "Peak focus: Resolving release-blocking Must-Fix draw-over pins first."
            : "고집중 골든타임: 마스터 반출을 막고 있는 필수 수정 드로오버 핀부터 해결합니다."
          : en
            ? "Steady cadence: Closing department sign-off quorum step by step."
            : "안정 리듬 모드: 보류 중인 분업 데스크 결재 조건을 순서대로 맞춥니다.";

  const highColorShift = selectedVersion.avgDeltaEColorShift > 2.5;
  const specialist =
    specialistSwap === "legal-ip"
      ? makeAdvisor("03", "legal-ip", en ? "C2PA & Provenance Counsel" : "C2PA·원본 증빙 자문", summary.c2paAllVerified ? "for" : "against", en, summary.c2paAllVerified ? (en ? `C2PA watermark verified on ${selectedVersion.versionTag} for safe external distribution.` : `${selectedVersion.versionTag} C2PA 워터마크 증빙이 완료되어 외부 반출 기준을 충족합니다.`) : en ? "Missing C2PA signature on version stack — block master export." : "C2PA 서명 미검증 버전이 포함되어 마스터 반출을 보류해야 합니다.")
      : specialistSwap === "security"
        ? makeAdvisor("03", "security", en ? "Release Gate Security" : "반출 보안 자문", summary.quorumReached ? "for" : "conditional", en, en ? `Readiness ${summary.publishReadinessScore}% — keep master export locked until 5/5 desks sign off.` : `반출 준비도 ${summary.publishReadinessScore}% — 5대 데스크 전원 승인 전 외부 마스터 반출을 잠그세요.`)
        : makeAdvisor("03", "editorial-pd", en ? "Chief Editorial PD" : "총괄 연재 PD", openMustFix.length === 0 ? "for" : "against", en, openMustFix.length > 0 ? (en ? `Resolve ${openMustFix.length} must-fix pin(s) first; defer minor saturation suggestions to post-lock if SLA <=2h.` : `필수 수정 핀 ${openMustFix.length}건만 즉시 반영하고, SLA 2시간 이하일 때는 권장 채도 제안은 차주 보정으로 넘기세요.`) : en ? "All must-fix pins cleared — ready for final 5-desk quorum lock." : "필수 수정 핀이 모두 해결되었습니다. 5대 데스크 최종 결재를 잠그세요.");

  const advisors: readonly SurfaceAdvisorVerdict[] = Object.freeze([
    makeAdvisor("01", "operator", en ? "Quorum Ops" : "합평 쿼럼 운영", summary.quorumReached ? "for" : "conditional", en, en ? `${summary.approvedRequiredCount}/${summary.totalRequiredCount} required desks approved on ${selectedVersion.versionTag}.` : `${selectedVersion.versionTag} 기준 필수 데스크 ${summary.approvedRequiredCount}/${summary.totalRequiredCount}곳 승인 완료.`),
    makeAdvisor("02", "skeptic", en ? "Color & Viewport Auditor" : "색차·가독성 감사", openMustFix.length > 0 || highColorShift ? "against" : "for", en, highColorShift ? (en ? `Delta-E ${selectedVersion.avgDeltaEColorShift} exceeds 2.5 threshold on ${selectedVersion.versionTag}.` : `${selectedVersion.versionTag} 평균 색차(ΔE ${selectedVersion.avgDeltaEColorShift})가 기준치(2.5)를 초과합니다.`) : openMustFix.length > 0 ? (en ? `${openMustFix.length} unresolved must-fix pin(s) block master sign-off.` : `미해결 필수 수정 핀 ${openMustFix.length}건이 반출을 차단 중입니다.`) : en ? `Delta-E ${selectedVersion.avgDeltaEColorShift} and pin checks pass.` : `색차(ΔE ${selectedVersion.avgDeltaEColorShift}) 및 필수 핀 검증을 통과했습니다.`),
    specialist,
    makeAdvisor("04", "customer", en ? "Mobile Scroll Reader Lens" : "모바일 독자 대변인", "for", en, en ? "Eye-highlight focus and speech-balloon tail alignment directly govern mobile reading flow." : "눈동자 하이라이트 시선 유도와 모바일 말풍선 꼬리 정렬이 독자 가독성을 좌우합니다."),
    makeAdvisor("05", "finance", en ? "Release SLA Guard" : "마감 SLA 방어", holdoutDesks.some((d) => d.slaHoursRemaining <= 2) ? "conditional" : "for", en, en ? "Separate must-fix blockers from optional suggestions to hit platform upload SLA." : "필수 수정과 권장 제안을 명확히 분리해야 플랫폼 업로드 SLA 지연을 막을 수 있습니다."),
  ]);

  const { againstCount, voteSummary } = summarizeVotes(advisors, en);
  const holdoutNames = holdoutDesks
    .map((d) => mask(en ? d.departmentLabelEn : d.departmentLabelKo))
    .join(", ");

  const consensusVerdict = summary.quorumReached
    ? en
      ? `5/5 Quorum & 0 must-fix pins verified (${summary.publishReadinessScore}%) — proceed to master release.`
      : `5대 데스크 전원 승인 및 필수 핀 0건(${summary.publishReadinessScore}%) — 연재 마스터 반출을 확정하세요.`
    : en
      ? `Mediation call: Clear ${openMustFix.length} must-fix pin(s) to unlock ${holdoutNames || "remaining desks"} (${summary.publishReadinessScore}%).`
      : `중재 결론: 필수 수정 핀 ${openMustFix.length}건을 우선 반영해 보류 데스크(${holdoutNames || "미결 데스크"}) 승인을 여세요 (준비도 ${summary.publishReadinessScore}%).`;

  const faultLineRebuttal =
    holdoutDesks.length > 0
      ? en
        ? `Approved art/3D/color desks want immediate lock vs ${holdoutNames} holding sign-off on ${openMustFix.length} cut pin(s).`
        : `승인 완료 데스크의 즉시 반출 입장과 필수 컷 수정을 요구하는 보류 데스크(${holdoutNames})가 맞섭니다.`
      : en
        ? "All 5 department desks are aligned with zero active sign-off conflicts."
        : "5대 분업 데스크 간 이견이 모두 해소되었습니다.";

  const decisionFlipThreshold = en
    ? "Flip rule: If any desk SLA drops <=2h, lock must-fix pins only and defer suggestion-grade color tweaks to compilation."
    : "반전 임계치: 데스크 SLA가 2시간 이하로 남으면 필수 수정 핀만 반영 후 즉시 승인하고, 권장 제안 핀은 단행본 보정으로 이관합니다.";

  const voice = calibrateMemo({
    lang,
    presetId: voicePresetId,
    customSample: customVoiceSample,
    headline: en
      ? `[5-Desk Quorum Mediation] ${selectedVersion.versionTag} · Readiness ${summary.publishReadinessScore}%`
      : `[5대 데스크 합평 중재] ${selectedVersion.versionTag} · 반출 준비도 ${summary.publishReadinessScore}%`,
    body: `${consensusVerdict} ${doNowAction ? doNowAction.microStarterStep : ""}`.trim(),
    privacyMaskEnabled,
  });

  const freshIdeasPaceSeed: PaceToFreshIdeasHandoffPacket = Object.freeze({
    handoffId: `consensus-quorum-${selectedVersion.versionTag}-${openMustFix.length}-${holdoutDesks.length}`,
    presetId: "weekly-60",
    episodeLabel: selectedVersion.versionTag.toUpperCase(),
    targetCuts: 72,
    daysRemaining: openMustFix.length > 0 ? 1 : 3,
    dailyRequiredUnits: Math.max(1, openMustFix.length + holdoutDesks.length),
    overallPct: summary.publishReadinessScore,
    paceStatus: summary.quorumReached ? "ahead" : "tight",
    bottleneckStageId: "lettering",
    bottleneckStageLabelKo: "5대 데스크 합평",
    bottleneckStageLabelEn: "5-Desk Quorum",
    bottleneckPct: summary.publishReadinessScore,
    recommendedCoreLensId: summary.quorumReached ? "personal-story-hook" : "practical-playbook",
    recommendedLensIndex: summary.quorumReached ? 1 : 3,
    recommendedCutCount: 3,
    prescriptionKo: `${selectedVersion.versionTag} 합평 중재 포인트(준비도 ${summary.publishReadinessScore}%)를 3컷 작화·검수 비하인드 시드로 전환합니다.`,
    prescriptionEn: `Turn ${selectedVersion.versionTag} quorum mediation (${summary.publishReadinessScore}% ready) into a 3-cut making-of seed.`,
    sourceTitleKo: en ? `${selectedVersion.versionTag} 5-Desk Consensus Brief` : `${selectedVersion.versionTag} 5대 데스크 합평 중재 브리프`,
    sourceContentKo: voice.text,
    createdAtIso: new Date().toISOString(),
  });

  return Object.freeze({
    lang,
    energyState,
    hardDeadlineToday,
    holdoutDeskCount: holdoutDesks.length,
    mustFixOpenCount: openMustFix.length,
    suggestionOpenCount: openSuggestions.length,
    doNowAction,
    energyCoachingLine,
    voteSummary,
    againstCount,
    consensusVerdict,
    faultLineRebuttal,
    decisionFlipThreshold,
    advisors,
    voiceCard: voice.voiceCard,
    calibratedConsensusMemo: voice.text,
    freshIdeasPaceSeed,
  });
}
