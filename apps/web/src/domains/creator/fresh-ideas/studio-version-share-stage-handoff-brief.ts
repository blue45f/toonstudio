/**
 * studio-version-share-stage-handoff-brief.ts — Cross-surface v2.0 `prep-for-meetings` (30s Brief)
 * + `match-my-writing-style` (6-Dimension Voice Card) + `get-more-perspectives` (5-Advisor Guardrail)
 * engine for EpisodeStageHandoffSection & VersionSharePage.
 */

import type { ProductionProjectAggregate } from "@toonstudio/core/production";

import type { EpisodeStageHandoffSource } from "../production-hub/episode-stage-handoff-source";
import type { ResolvedVersionShare } from "../production-hub/production-manuscript-version-share-api";
import { episodeStageDefinition, type EpisodeStageId } from "../production-hub/production-project-surfaces";
import { deidentifyInternalDraftText } from "./fresh-ideas-quality-ecosystem";
import {
  calibratePersonalVoiceDraft,
  type AdvisorySpecialistSwapId,
  type AdvisoryStanceId,
  type VoicePresetId,
} from "./fresh-ideas-skill-chaining-engine";
import type { PaceToFreshIdeasHandoffPacket } from "./fresh-ideas-spark-pace-bridge";
import type { PaceStageId } from "./serialization-pace-model";
import type { SurfaceAdvisorVerdict, SurfaceVoiceCardSummary } from "./studio-pace-review-perspectives-voice";
import type { SurfaceGlanceCard } from "./studio-surface-meeting-brief-bridge";

export interface EpisodeStageHandoffBriefReport {
  readonly lang: "ko" | "en";
  readonly targetStage: EpisodeStageId;
  readonly stageLabel: string;
  readonly walkIn15m: boolean;
  readonly hasPlan: boolean;
  readonly sceneCount: number;
  readonly openTaskCount: number;
  readonly blockedTaskCount: number;
  readonly voteSummary: string;
  readonly againstCount: number;
  readonly consensusVerdict: string;
  readonly decisionFlipThreshold: string;
  readonly advisors: readonly SurfaceAdvisorVerdict[];
  readonly headerLine: string;
  readonly glanceCard: SurfaceGlanceCard;
  readonly mustDoItems: readonly string[];
  readonly mustKnowItems: readonly string[];
  readonly watchOutItems: readonly string[];
  readonly openingMove: string;
  readonly briefClipboardText: string;
  readonly voiceCard: SurfaceVoiceCardSummary;
  readonly calibratedPartnerMemo: string;
  readonly freshIdeasPaceSeed: PaceToFreshIdeasHandoffPacket;
}

export interface VersionShareBriefAndVoiceReport {
  readonly lang: "ko" | "en";
  readonly walkIn15m: boolean;
  readonly watermarkActive: boolean;
  readonly permission: ResolvedVersionShare["permission"];
  readonly voteSummary: string;
  readonly againstCount: number;
  readonly consensusVerdict: string;
  readonly decisionFlipThreshold: string;
  readonly advisors: readonly SurfaceAdvisorVerdict[];
  readonly headerLine: string;
  readonly glanceCard: SurfaceGlanceCard;
  readonly mustDoItems: readonly string[];
  readonly mustKnowItems: readonly string[];
  readonly watchOutItems: readonly string[];
  readonly openingMove: string;
  readonly briefClipboardText: string;
  readonly voiceCard: SurfaceVoiceCardSummary;
  readonly calibratedPartnerMemo: string;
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
    stance === "for" ? (en ? "For" : "찬성") : stance === "against" ? (en ? "Against" : "반대") : en ? "Conditional" : "조건부 찬성";
  return { slotIndex, roleId, roleLabel, stance, stanceLabel, rationale };
}

function summarizeAdvisorVotes(advisors: readonly SurfaceAdvisorVerdict[], en: boolean) {
  const forCount = advisors.filter((a) => a.stance === "for").length;
  const conditionalCount = advisors.filter((a) => a.stance === "conditional").length;
  const againstCount = advisors.filter((a) => a.stance === "against").length;
  const voteSummary = en
    ? `For ${forCount} · Conditional ${conditionalCount} · Against ${againstCount}`
    : `찬성 ${forCount} · 조건부 ${conditionalCount} · 반대 ${againstCount}`;
  return { againstCount, voteSummary };
}

function mapEpisodeStageToPaceStage(stage: EpisodeStageId): PaceStageId {
  if (stage === "plan" || stage === "storyboard") return "storyboard";
  if (stage === "art") return "ink";
  if (stage === "review") return "color";
  return "lettering";
}

function buildVoiceMemo(params: {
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
  for (const cliche of EN_CLICHES) {
    const rx = new RegExp(cliche, "gi");
    safeHead = safeHead.replace(rx, "").trim();
    safeBody = safeBody.replace(rx, "").trim();
  }
  safeHead = maskValue(safeHead, "en", privacyMaskEnabled);
  safeBody = maskValue(safeBody, "en", privacyMaskEnabled);

  if (effective === "formal-partner") {
    return {
      voiceCard: {
        presetId: "formal-partner",
        sourceLabel: "Formal Partner & Editorial Preset",
        registerLabel: "Professional Formal",
        cadenceLabel: "Structured scope · turnaround check",
        openingHabit: "Direct subject lead",
        closingHabit: "Explicit sign-off request",
      },
      text: `Subject: ${safeHead}\n\nHello team, sharing the current handoff summary below. ${safeBody}\n\nPlease confirm receipt or note any blockers before proceeding.`,
    };
  }
  if (effective === "warm-creator-note") {
    return {
      voiceCard: {
        presetId: "warm-creator-note",
        sourceLabel: "Warm Studio Peer Preset",
        registerLabel: "Warm Collaborative",
        cadenceLabel: "Natural peer flow · zero filler",
        openingHabit: "Friendly studio check-in",
        closingHabit: "Open collaboration prompt",
      },
      text: `${safeHead}\n\nPassing the baton on this stage: ${safeBody} Ping anytime if a beat or layer needs a quick sync.`,
    };
  }
  if (effective === "custom-sample") {
    const samplePreview = maskValue(trimmed.split(/[.?!\n]/)[0]?.trim().slice(0, 32) || "Custom tone", "en", privacyMaskEnabled);
    return {
      voiceCard: {
        presetId: "custom-sample",
        sourceLabel: "Custom Writing Sample",
        registerLabel: "Sample-Matched Voice",
        cadenceLabel: `Mirrors sample (${samplePreview}...)`,
        openingHabit: "Sample-locked opener",
        closingHabit: "Direct next-step check",
      },
      text: `${safeHead}\n\n${safeBody}\n\nLet me know your call on the priority items.`,
    };
  }
  return {
    voiceCard: {
      presetId: "concise-lead",
      sourceLabel: "Concise Studio Lead Preset",
      registerLabel: "Crisp Direct",
      cadenceLabel: "Short active lines",
      openingHabit: "Conclusion-first header",
      closingHabit: "Single next action",
    },
    text: `[Handoff] ${safeHead}\n${safeBody}\nNext: Confirm scope and proceed.`,
  };
}

export function buildEpisodeStageHandoffBriefAndVoice(params: {
  readonly aggregate: ProductionProjectAggregate;
  readonly episodeId: string;
  readonly targetStage: EpisodeStageId;
  readonly source: EpisodeStageHandoffSource;
  readonly lang: "ko" | "en";
  readonly walkIn15m?: boolean;
  readonly customCommitment?: string;
  readonly specialistSwap?: AdvisorySpecialistSwapId;
  readonly voicePresetId?: VoicePresetId;
  readonly customVoiceSample?: string;
  readonly privacyMaskEnabled?: boolean;
}): EpisodeStageHandoffBriefReport {
  const {
    aggregate,
    episodeId,
    targetStage,
    source,
    lang,
    walkIn15m = false,
    customCommitment = "",
    specialistSwap = "editorial-pd",
    voicePresetId = "concise-lead",
    customVoiceSample = "",
    privacyMaskEnabled = false,
  } = params;
  const en = lang === "en";
  const mask = (v: string) => maskValue(v, lang, privacyMaskEnabled);

  const stageDef = episodeStageDefinition(targetStage);
  const stageLabel = en ? stageDef.label.en : stageDef.label.ko;
  const episodeRecord = aggregate.episodes.find((ep) => ep.episodeId === episodeId);
  const epTitle = mask(source.plan?.title?.trim() || episodeRecord?.episodeId || episodeId);

  const epTasks = aggregate.tasks.filter(
    (t) =>
      (t.scope.kind === "episode" && t.scope.id === episodeId) ||
      t.scope.ancestors.some((a) => a.kind === "episode" && a.id === episodeId),
  );
  const openTasks = epTasks.filter((t) => t.status !== "done" && t.status !== "approved");
  const blockedTasks = openTasks.filter((t) => t.status === "blocked");

  const hasPlan = source.plan !== null;
  const sceneCount = source.scenePlans.length;
  const missingUpstream = !hasPlan || (targetStage !== "plan" && sceneCount === 0);

  const specialist =
    specialistSwap === "legal-ip"
      ? makeAdvisor("03", "legal-ip", en ? "Rights & Credit Guard" : "권리·크레딧 자문", "conditional", en, en ? `Confirm contributor credit & asset rights before locking ${stageLabel} deliverables.` : `${stageLabel} 산출물 확정 전 참여 크레딧 및 외부 에셋 사용 권리를 함께 확인하세요.`)
      : specialistSwap === "security"
        ? makeAdvisor("03", "security", en ? "Spoiler & Leak Guard" : "스포일러·보안 자문", privacyMaskEnabled ? "for" : "conditional", en, en ? "Keep unreleased cliffhangers masked when forwarding stage memos to external contractors." : "외부 파트너에게 공정 인계 메모 전달 시 미공개 반전 대사와 내부 코드를 마스킹하세요.")
        : makeAdvisor("03", "editorial-pd", en ? "Editorial PD" : "연재 PD 자문", missingUpstream ? "conditional" : "for", en, hasPlan ? (en ? `Anchor ${stageLabel} execution to the locked episode goal and ${sceneCount} scene beat(s).` : `확정된 회차 목표와 장면 계획 ${sceneCount}건을 기준으로 ${stageLabel} 톤이 흔들리지 않게 유지하세요.`) : en ? `Upstream episode plan is missing — align a 1-line logline before ${stageLabel} diverges.` : `앞 단계 회차 기획이 비어 있습니다. ${stageLabel} 재작업을 막으려면 한 줄 목표부터 합의하세요.`);

  const advisors: readonly SurfaceAdvisorVerdict[] = Object.freeze([
    makeAdvisor("01", "operator", en ? "Stage Ops Lead" : "공정 운영 총괄", blockedTasks.length > 0 ? "against" : openTasks.length > 4 ? "conditional" : "for", en, blockedTasks.length > 0 ? (en ? `${blockedTasks.length} blocked task(s) on ${epTitle} must be cleared first.` : `${epTitle}에 막힌 작업 ${blockedTasks.length}건이 있어 선행 해소가 필요합니다.`) : en ? `${openTasks.length} active task(s) queued for ${stageLabel} stage.` : `${stageLabel} 단계 연계 활성 작업 ${openTasks.length}건이 진행 중입니다.`),
    makeAdvisor("02", "skeptic", en ? "Drift & Rework Auditor" : "기획 이탈·재작업 감사", missingUpstream ? "against" : "for", en, missingUpstream ? (en ? `Starting ${stageLabel} without upstream plan/scenes risks full-cut redraws.` : `앞 단계 기획·장면 산출 없이 ${stageLabel}에 진입하면 컷 전면 재작업 위험이 큽니다.`) : en ? `Upstream plan (rev ${source.plan?.revision ?? 1}) and ${sceneCount} scene(s) are locked.` : `앞 단계 기획(rev ${source.plan?.revision ?? 1})과 장면 ${sceneCount}건이 정상 연결되었습니다.`),
    specialist,
    makeAdvisor("04", "customer", en ? "Reader Immersion Lens" : "독자 몰입 대변인", source.plan?.cliffhanger?.trim() ? "for" : "conditional", en, source.plan?.cliffhanger?.trim() ? (en ? "Preserve visual contrast on the closing cliffhanger beat." : "회차 마무리 클리프행어 구간의 연출 밀도를 최우선으로 살려 주세요.") : en ? "Define the episode's closing hook so pacing builds toward a clear payoff." : "마무리 훅 문장을 보강하면 후반부 스크롤 흡입력이 높아집니다."),
    makeAdvisor("05", "finance", en ? "Turnaround Budget Guard" : "일정·예산 방어", blockedTasks.length > 0 || missingUpstream ? "conditional" : "for", en, en ? "Pulling upstream scene beats directly saves setup hours across art and review." : "앞 단계 인용 카드를 그대로 끌어오면 공정 간 재설명 비용을 크게 줄일 수 있습니다."),
  ]);

  const { againstCount, voteSummary } = summarizeAdvisorVotes(advisors, en);
  const consensusVerdict = missingUpstream
    ? en
      ? `Fill upstream episode goal or scene beats first, or explicitly note fresh-start scope for ${stageLabel}.`
      : `앞 단계 기획·장면 빈칸을 먼저 채우거나, 새로 쓰기 기준을 인계 메모에 명확히 남기세요.`
    : en
      ? `Adopt the locked ${sceneCount}-scene handoff into ${stageLabel} and clear ${openTasks.length} active task(s).`
      : `확정된 장면 ${sceneCount}건 인용본으로 ${stageLabel} 공정을 시작하고 활성 작업 ${openTasks.length}건을 처리하세요.`;

  const decisionFlipThreshold = en
    ? `Flip rule: If >1 task becomes blocked or upstream plan revision increments mid-stage, pause ${stageLabel} and re-sync.`
    : `반전 임계치: 막힌 작업이 2건 이상이거나 진행 중 앞 단계 기획 리비전이 갱신되면 즉시 ${stageLabel} 인용 기준을 재동기화합니다.`;

  const cap = walkIn15m ? 2 : 4;
  const trimmedCommit = mask(customCommitment.trim());
  const primaryActLabel = en ? stageDef.primaryAction.label.en : stageDef.primaryAction.label.ko;
  const mustDoRaw: string[] = [];
  if (trimmedCommit) mustDoRaw.push(en ? `[Commitment] ${trimmedCommit}` : `[사전 약속] ${trimmedCommit}`);
  mustDoRaw.push(en ? `Execute "${primaryActLabel}" for ${epTitle} (${stageLabel} stage)` : `${epTitle} [${stageLabel}] 핵심 행동: ${primaryActLabel}`);
  if (openTasks[0]) mustDoRaw.push(en ? `Top episode task: ${mask(openTasks[0].title)}` : `최우선 연결 작업: ${mask(openTasks[0].title)}`);

  const goalOrLogline = mask(source.plan?.goal?.trim() || source.plan?.logline?.trim() || (en ? "No upstream logline recorded yet" : "등록된 앞 단계 한 줄 목표 없음"));
  const mustKnowItems = Object.freeze([en ? `Upstream anchor: "${goalOrLogline}" · ${sceneCount} active scene beat(s).` : `앞 단계 기준(재논의 방지): "${goalOrLogline}" · 최신 장면 계획 ${sceneCount}건.`].slice(0, cap));

  const watchOutRaw: string[] = [];
  if (blockedTasks.length > 0) watchOutRaw.push(en ? `${blockedTasks.length} task(s) currently blocked in ${epTitle}.` : `${epTitle} 내 막힌(blocked) 작업 ${blockedTasks.length}건 주의.`);
  if (missingUpstream) watchOutRaw.push(en ? `Missing upstream ${!hasPlan ? "episode plan" : "scene plans"} before ${stageLabel}.` : `${stageLabel} 진입 전 ${!hasPlan ? "회차 기획" : "장면 계획"} 산출물 미비.`);
  if (watchOutRaw.length === 0) watchOutRaw.push(en ? "Upstream plan & scene beats are aligned with zero blocked tasks." : "앞 단계 기획·장면 인계 누락이나 막힌 작업이 없습니다.");

  const mustDoItems = Object.freeze(mustDoRaw.slice(0, cap));
  const watchOutItems = Object.freeze(watchOutRaw.slice(0, cap));

  const glanceCard: SurfaceGlanceCard = Object.freeze({
    contextAndGoal: en ? `${epTitle} → ${stageLabel} Handoff (${sceneCount} scenes)` : `${epTitle} → ${stageLabel} 공정 인계 (장면 ${sceneCount}건)`,
    yourCoreMove: mustDoItems[0] ?? primaryActLabel,
    topRisk: watchOutItems[0] ?? "",
  });

  const openingMove = en
    ? `"Kicking off ${stageLabel} on ${epTitle}: keeping the ${sceneCount} locked scene beat(s) intact and focusing on ${primaryActLabel}."`
    : `"${epTitle} ${stageLabel} 공정 인계합니다. 확정된 장면 ${sceneCount}건의 흐름은 그대로 유지하고, ${primaryActLabel}부터 바로 진행하겠습니다."`;

  const headerLine = en
    ? `[30s Stage Handoff Brief${walkIn15m ? " · <15m Walk-In" : ""}] ${epTitle} · ${stageLabel}`
    : `[30초 공정 인계 브리프${walkIn15m ? " · <15분 압축" : ""}] ${epTitle} · ${stageLabel}`;

  const briefClipboardText = [
    headerLine,
    `- ${glanceCard.contextAndGoal} | ${glanceCard.yourCoreMove}`,
    `[01 Must Do] ${mustDoItems.join(" / ")}`,
    `[02 Must Know] ${mustKnowItems.join(" / ")}`,
    `[03 Watch Out] ${watchOutItems.join(" / ")}`,
    `[04 Opening Move] ${openingMove}`,
  ].join("\n");

  const voice = buildVoiceMemo({
    lang,
    presetId: voicePresetId,
    customSample: customVoiceSample,
    headline: en ? `[${stageLabel} Handoff] ${epTitle} (${sceneCount} scenes · ${openTasks.length} tasks)` : `[${stageLabel} 공정 인계] ${epTitle} (장면 ${sceneCount}건 · 활성 작업 ${openTasks.length}건)`,
    body: en ? `Core episode anchor: "${goalOrLogline}". ${consensusVerdict}` : `회차 핵심 목표는 "${goalOrLogline}"입니다. ${consensusVerdict}`,
    privacyMaskEnabled,
  });

  const paceStageId = mapEpisodeStageToPaceStage(targetStage);
  const freshIdeasPaceSeed: PaceToFreshIdeasHandoffPacket = Object.freeze({
    handoffId: `stage-handoff-${episodeId}-${targetStage}-${sceneCount}`,
    presetId: "weekly-60",
    episodeLabel: epTitle,
    targetCuts: Math.max(8, source.plan?.targetCutCount ?? sceneCount * 8),
    daysRemaining: blockedTasks.length > 0 ? 1 : 4,
    dailyRequiredUnits: Math.max(1, openTasks.length + 2),
    overallPct: hasPlan ? 55 : 20,
    paceStatus: blockedTasks.length > 0 || missingUpstream ? "tight" : "steady",
    bottleneckStageId: paceStageId,
    bottleneckStageLabelKo: stageDef.label.ko,
    bottleneckStageLabelEn: stageDef.label.en,
    bottleneckPct: hasPlan ? 55 : 20,
    recommendedCoreLensId: missingUpstream ? "practical-playbook" : "personal-story-hook",
    recommendedLensIndex: missingUpstream ? 3 : 1,
    recommendedCutCount: 3,
    prescriptionKo: `${epTitle} ${stageDef.label.ko} 인계 맥락(장면 ${sceneCount}건)을 3컷 연출·비하인드 시드로 확장합니다.`,
    prescriptionEn: `Expand ${epTitle} ${stageDef.label.en} handoff (${sceneCount} scenes) into a 3-cut storyboard seed.`,
    sourceTitleKo: en ? `${epTitle} ${stageDef.label.en} Stage Handoff` : `${epTitle} ${stageDef.label.ko} 공정 인계 브리프`,
    sourceContentKo: `${briefClipboardText}\n\n${voice.text}`,
    createdAtIso: new Date().toISOString(),
  });

  return Object.freeze({
    lang,
    targetStage,
    stageLabel,
    walkIn15m,
    hasPlan,
    sceneCount,
    openTaskCount: openTasks.length,
    blockedTaskCount: blockedTasks.length,
    voteSummary,
    againstCount,
    consensusVerdict,
    decisionFlipThreshold,
    advisors,
    headerLine,
    glanceCard,
    mustDoItems,
    mustKnowItems,
    watchOutItems,
    openingMove,
    briefClipboardText,
    voiceCard: voice.voiceCard,
    calibratedPartnerMemo: voice.text,
    freshIdeasPaceSeed,
  });
}

export function buildVersionShareBriefAndVoice(params: {
  readonly share: ResolvedVersionShare;
  readonly lang: "ko" | "en";
  readonly walkIn15m?: boolean;
  readonly customCommitment?: string;
  readonly specialistSwap?: AdvisorySpecialistSwapId;
  readonly voicePresetId?: VoicePresetId;
  readonly customVoiceSample?: string;
  readonly privacyMaskEnabled?: boolean;
}): VersionShareBriefAndVoiceReport {
  const {
    share,
    lang,
    walkIn15m = false,
    customCommitment = "",
    specialistSwap = "security",
    voicePresetId = "formal-partner",
    customVoiceSample = "",
    privacyMaskEnabled = false,
  } = params;
  const en = lang === "en";
  const mask = (v: string) => maskValue(v, lang, privacyMaskEnabled);

  const safeWork = mask(share.workTitle.trim() || "Work");
  const safeArtifact = mask(share.artifactTitle.trim() || "Manuscript");
  const safeSnapName = mask(share.snapshot.name.trim());
  const safeMemo = mask(share.snapshot.memo.trim());
  const safeRevMsg = mask((share.revision.message ?? "").trim());
  const shortGraphHash =
    share.revision.rootGraphHash.length > 12
      ? `${share.revision.rootGraphHash.slice(0, 8)}...${share.revision.rootGraphHash.slice(-4)}`
      : share.revision.rootGraphHash;

  const permLabel =
    share.permission === "edit"
      ? en ? "View · Comment · Edit" : "보기·댓글·편집"
      : share.permission === "comment"
        ? en ? "View · Comment" : "보기·댓글"
        : en ? "View only" : "보기 전용";

  const missingWatermark = !share.watermark;
  const liveEditGranted = share.permission === "edit";

  const specialist =
    specialistSwap === "legal-ip"
      ? makeAdvisor("03", "legal-ip", en ? "IP & Attribution Counsel" : "IP·저작권 자문", missingWatermark ? "against" : "for", en, missingWatermark ? (en ? "Watermark is OFF on this shared snapshot — restrict external forwarding immediately." : "워터마크 보호가 꺼져 있습니다. 외부 제3자 재전달을 금지하고 열람 후 링크를 회수하세요.") : en ? `Watermarked snapshot (${shortGraphHash}) preserves authorship provenance.` : `워터마크 보호 및 그래프 해시(${shortGraphHash})로 원본 시점 증빙이 유지됩니다.`)
      : specialistSwap === "editorial-pd"
        ? makeAdvisor("03", "editorial-pd", en ? "Editorial PD" : "연재 PD 자문", "for", en, en ? `Focus review feedback on "${safeSnapName}" changes (${safeMemo || safeRevMsg || "latest snapshot"}).` : `"${safeSnapName}" 스냅샷 메모(${safeMemo || safeRevMsg || "최신 공유본"}) 범위에 맞춰 피드백을 남기세요.`)
        : makeAdvisor("03", "security", en ? "Share Security Guard" : "공유 보안 자문", missingWatermark || liveEditGranted ? "against" : "for", en, liveEditGranted ? (en ? "Edit permission is granted — create a backup checkpoint in Studio before applying changes." : "편집 권한이 열린 링크입니다. 스튜디오 본문 수정 전 스냅샷 분기 기준을 먼저 확인하세요.") : missingWatermark ? (en ? "Unwatermarked share link detected — verify recipient identity before studio handoff." : "워터마크 미적용 상태이므로 열람 대상자 신원을 확인한 뒤 회신하세요.") : en ? "Watermarked read/comment scope keeps the manuscript snapshot safe." : "워터마크가 적용된 안전한 열람·댓글 권한 범위입니다.");

  const advisors: readonly SurfaceAdvisorVerdict[] = Object.freeze([
    makeAdvisor("01", "operator", en ? "Version Ops" : "버전 운영 총괄", safeMemo || safeRevMsg ? "for" : "conditional", en, en ? `Snapshot "${safeSnapName}" (${permLabel}) is linked to Studio work ${mask(share.workId)}.` : `"${safeSnapName}"(${permLabel}) 스냅샷이 스튜디오 작업본과 정합하게 연결되어 있습니다.`),
    makeAdvisor("02", "skeptic", en ? "Access & Leak Auditor" : "권한·유출 감사", missingWatermark || liveEditGranted ? "against" : "for", en, missingWatermark || liveEditGranted ? (en ? `Elevated risk: ${missingWatermark ? "no watermark" : ""}${missingWatermark && liveEditGranted ? " + " : ""}${liveEditGranted ? "write access enabled" : ""}.` : `주의 필요: ${missingWatermark ? "워터마크 해제" : ""}${missingWatermark && liveEditGranted ? " · " : ""}${liveEditGranted ? "직접 편집 권한 허용" : ""}.`) : en ? "Read/comment boundary and watermark guard are both active." : "워터마크 및 권한 경계가 안전하게 설정되어 있습니다."),
    specialist,
    makeAdvisor("04", "customer", en ? "Reviewer Clarity Lens" : "검수자 소통 대변인", "for", en, en ? "Replying with concrete cut numbers and snapshot hash avoids version confusion." : "회신 메모에 스냅샷 이름과 확인한 컷 번호를 적으면 버전 혼선을 막을 수 있습니다."),
    makeAdvisor("05", "finance", en ? "Turnaround Guard" : "리드타임 방어", liveEditGranted ? "conditional" : "for", en, en ? "Clear single-round confirmation on this snapshot prevents duplicate branch merges." : "단일 스냅샷 기준 명확한 회신이 중복 브랜치 병합 비용을 줄여 줍니다."),
  ]);

  const { againstCount, voteSummary } = summarizeAdvisorVotes(advisors, en);
  const consensusVerdict =
    missingWatermark || liveEditGranted
      ? en
        ? `Verify ${liveEditGranted ? "edit scope" : "watermark absence"} before modifying or forwarding "${safeSnapName}".`
        : `"${safeSnapName}" 작업 전 ${liveEditGranted ? "편집 반영 범위" : "워터마크 미적용 유의사항"}를 회신 메모에 먼저 확약하세요.`
      : en
        ? `Open "${safeWork}" in Studio (${permLabel}) and send a concise confirmation note.`
        : `스튜디오에서 "${safeWork}"(${permLabel}) 본문을 확인하고 윤문 회신 메모로 결과를 전달하세요.`;

  const decisionFlipThreshold = en
    ? "Flip rule: If revision feedback affects >3 cuts on a view/comment link, request a dedicated comparison session instead of chat edits."
    : "반전 임계치: 수정 의견이 3컷 이상 발생하면 메신저 구두 전달 대신 비교 검수 핀 세션으로 전환을 요청하세요.";

  const cap = walkIn15m ? 2 : 4;
  const trimmedCommit = mask(customCommitment.trim());
  const mustDoRaw: string[] = [];
  if (trimmedCommit) mustDoRaw.push(en ? `[Note] ${trimmedCommit}` : `[확인 메모] ${trimmedCommit}`);
  mustDoRaw.push(
    share.permission === "edit"
      ? en ? `Open Studio to review & apply edits on "${safeSnapName}"` : `스튜디오를 열어 "${safeSnapName}" 검토 및 편집 반영`
      : share.permission === "comment"
        ? en ? `Open Studio and leave pinned comment feedback on "${safeSnapName}"` : `스튜디오에서 "${safeSnapName}" 원고 확인 후 댓글 피드백 등록`
        : en ? `Review read-only snapshot "${safeSnapName}" and confirm sign-off` : `"${safeSnapName}" 읽기 전용 본문 확인 및 열람 회신 전달`,
  );

  const mustKnowItems = Object.freeze([en ? `Snapshot "${safeSnapName}" (${shortGraphHash}) · Memo: ${safeMemo || safeRevMsg || "none"}.` : `스냅샷 "${safeSnapName}" (${shortGraphHash}) · 메모: ${safeMemo || safeRevMsg || "없음"}.`].slice(0, cap));

  const watchOutRaw: string[] = [];
  if (missingWatermark) watchOutRaw.push(en ? "Watermark protection is disabled on this share link — do not redistribute." : "워터마크 보호가 꺼진 공유본입니다 — 외부 재유포를 엄격히 제한하세요.");
  if (liveEditGranted) watchOutRaw.push(en ? "Live Edit permission is active — coordinate before overwriting shared layers." : "직접 편집 권한이 포함되어 있습니다 — 레이어 덮어쓰기 전 담당자와 합의하세요.");
  if (watchOutRaw.length === 0) watchOutRaw.push(en ? `Watermark active · ${permLabel} permission boundary verified.` : `워터마크 보호 적용됨 · ${permLabel} 권한 경계 정상.`);

  const mustDoItems = Object.freeze(mustDoRaw.slice(0, cap));
  const watchOutItems = Object.freeze(watchOutRaw.slice(0, cap));

  const glanceCard: SurfaceGlanceCard = Object.freeze({
    contextAndGoal: `${safeWork} · ${safeArtifact} (${safeSnapName})`,
    yourCoreMove: mustDoItems[0] ?? permLabel,
    topRisk: watchOutItems[0] ?? "",
  });

  const openingMove = en
    ? `"Reviewed shared version '${safeSnapName}' (${shortGraphHash}) on ${safeWork}; sharing our confirmation below."`
    : `"${safeWork} 공유 버전 '${safeSnapName}'(${shortGraphHash}) 확인했습니다. 검토 결과를 아래와 같이 전달드립니다."`;

  const headerLine = en
    ? `[30s Shared Version Brief${walkIn15m ? " · <15m Walk-In" : ""}] ${safeSnapName} (${permLabel})`
    : `[30초 공유 버전 브리프${walkIn15m ? " · <15분 압축" : ""}] ${safeSnapName} (${permLabel})`;

  const briefClipboardText = [
    headerLine,
    `- ${glanceCard.contextAndGoal} | ${glanceCard.yourCoreMove}`,
    `[01 Must Do] ${mustDoItems.join(" / ")}`,
    `[02 Must Know] ${mustKnowItems.join(" / ")}`,
    `[03 Watch Out] ${watchOutItems.join(" / ")}`,
    `[04 Opening Move] ${openingMove}`,
  ].join("\n");

  const voice = buildVoiceMemo({
    lang,
    presetId: voicePresetId,
    customSample: customVoiceSample,
    headline: en ? `[Version Review] ${safeWork} — ${safeSnapName} (${shortGraphHash})` : `[버전 확인 회신] ${safeWork} · ${safeSnapName} (${shortGraphHash})`,
    body: en
      ? `Checked "${safeArtifact}" (${permLabel}${share.watermark ? ", watermarked" : ""}). ${trimmedCommit || safeMemo || "Scope looks aligned for the next step."}`
      : `"${safeArtifact}" 공유본(${permLabel}${share.watermark ? " · 워터마크 보호" : ""}) 확인 완료했습니다. ${trimmedCommit || safeMemo || "전달해 주신 변경 범위 기준으로 다음 단계 진행 가능합니다."}`,
    privacyMaskEnabled,
  });

  const freshIdeasPaceSeed: PaceToFreshIdeasHandoffPacket = Object.freeze({
    handoffId: `version-share-${share.snapshot.id}-${share.permission}`,
    presetId: "weekly-60",
    episodeLabel: safeArtifact,
    targetCuts: 12,
    daysRemaining: 3,
    dailyRequiredUnits: 4,
    overallPct: 75,
    paceStatus: missingWatermark || liveEditGranted ? "tight" : "steady",
    bottleneckStageId: "color",
    bottleneckStageLabelKo: "버전 공유 검수",
    bottleneckStageLabelEn: "Version Share",
    bottleneckPct: 75,
    recommendedCoreLensId: "what-they-missed",
    recommendedLensIndex: 4,
    recommendedCutCount: 3,
    prescriptionKo: `공유 스냅샷 "${safeSnapName}" 변경 포인트를 3컷 제작 노트·독자 프리뷰 시드로 전환합니다.`,
    prescriptionEn: `Turn shared snapshot "${safeSnapName}" highlights into a 3-cut behind-the-scenes seed.`,
    sourceTitleKo: en ? `${safeWork} Shared Snapshot (${safeSnapName})` : `${safeWork} 공유 스냅샷 브리프 (${safeSnapName})`,
    sourceContentKo: `${briefClipboardText}\n\n${voice.text}`,
    createdAtIso: new Date().toISOString(),
  });

  return Object.freeze({
    lang,
    walkIn15m,
    watermarkActive: share.watermark,
    permission: share.permission,
    voteSummary,
    againstCount,
    consensusVerdict,
    decisionFlipThreshold,
    advisors,
    headerLine,
    glanceCard,
    mustDoItems,
    mustKnowItems,
    watchOutItems,
    openingMove,
    briefClipboardText,
    voiceCard: voice.voiceCard,
    calibratedPartnerMemo: voice.text,
    freshIdeasPaceSeed,
  });
}
