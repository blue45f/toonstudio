/**
 * studio-handoff-compare-energy-brief.ts — Cross-surface v2.0 `focus-my-energy` + `prep-for-meetings`
 * engine for Virtual Space Cut Handoff Board (`StudioVirtualSpaceCutHandoffBoard`) and
 * Production Hub Compare Review (`CompareReviewRoom`).
 */

import {
  commentsDocumentToComparePins,
  compareSourceKey,
  summarizeComparePinGate,
  type ComparePin,
  type CompareSession,
} from "../production-hub/compare-review-model";
import type { StudioCommentActor, StudioCommentsDocument, StudioCommentThread } from "../studio-comments";
import type { SpaceCutReviewPin } from "../virtual-space/crdt/studio-virtual-space-yjs-doc";
import {
  SPACE_CUT_BOTTLENECK_THRESHOLD,
  SPACE_CUT_STALE_THRESHOLD_MS,
  countStaleSpaceCutHandoffs,
  findBottleneckCutStage,
  isSpaceCutAssignedToMember,
  spaceCutHandoffRoomId,
  spaceCutHandoffStageLabel,
  summarizeSpaceCutStageCounts,
  type SpaceCutHandoffItem,
  type SpaceCutHandoffRoomId,
  type SpaceCutHandoffStage,
} from "../virtual-space/studio-virtual-space-cut-handoff";
import { deidentifyInternalDraftText } from "./fresh-ideas-quality-ecosystem";
import type { CognitiveDemandTier, EnergyBandwidthState } from "./fresh-ideas-skill-chaining-engine";
import type { PaceToFreshIdeasHandoffPacket } from "./fresh-ideas-spark-pace-bridge";
import type { PaceStageId } from "./serialization-pace-model";
import type { SurfaceGlanceCard } from "./studio-surface-meeting-brief-bridge";

export interface VirtualSpaceTriagedAction {
  readonly actionId: string;
  readonly kind: "accept-handoff" | "advance-handoff" | "resolve-pin" | "move-room";
  readonly targetId: string;
  readonly roomId?: SpaceCutHandoffRoomId;
  readonly cutLabel: string;
  readonly tier: CognitiveDemandTier;
  readonly title: string;
  readonly rationale: string;
  readonly microStarterStep: string;
  readonly estimatedMinutes: number;
  readonly urgent: boolean;
  readonly assignedToSelf: boolean;
}

export interface VirtualSpaceEnergyAndBriefReport {
  readonly lang: "ko" | "en";
  readonly energyState: EnergyBandwidthState;
  readonly hardDeadlineToday: boolean;
  readonly walkIn15m: boolean;
  readonly activeHandoffCount: number;
  readonly openPinCount: number;
  readonly staleCount: number;
  readonly bottleneckStage: SpaceCutHandoffStage | null;
  readonly doNowAction: VirtualSpaceTriagedAction | null;
  readonly doNextActions: readonly VirtualSpaceTriagedAction[];
  readonly deferLowEnergyActions: readonly VirtualSpaceTriagedAction[];
  readonly energyCoachingLine: string;
  readonly headerLine: string;
  readonly glanceCard: SurfaceGlanceCard;
  readonly mustDoItems: readonly string[];
  readonly mustKnowItems: readonly string[];
  readonly watchOutItems: readonly string[];
  readonly openingMove: string;
  readonly clipboardText: string;
  readonly freshIdeasPaceSeed: PaceToFreshIdeasHandoffPacket;
}

export interface CompareReviewTriagedAction {
  readonly actionId: string;
  readonly kind: "inspect-pin" | "align-panes" | "pin-snapshot";
  readonly threadId: string | null;
  readonly poolItemId: string | null;
  readonly poolLabel: string;
  readonly tier: CognitiveDemandTier;
  readonly title: string;
  readonly rationale: string;
  readonly microStarterStep: string;
  readonly estimatedMinutes: number;
  readonly urgent: boolean;
  readonly latestReplySummary: string | null;
}

export interface CompareReviewEnergyAndBriefReport {
  readonly lang: "ko" | "en";
  readonly energyState: EnergyBandwidthState;
  readonly hardDeadlineToday: boolean;
  readonly walkIn15m: boolean;
  readonly openPinCount: number;
  readonly urgentOpenCount: number;
  readonly resolvedPinCount: number;
  readonly approvalLocked: boolean;
  readonly doNowAction: CompareReviewTriagedAction | null;
  readonly doNextActions: readonly CompareReviewTriagedAction[];
  readonly deferLowEnergyActions: readonly CompareReviewTriagedAction[];
  readonly energyCoachingLine: string;
  readonly headerLine: string;
  readonly glanceCard: SurfaceGlanceCard;
  readonly mustDoItems: readonly string[];
  readonly mustKnowItems: readonly string[];
  readonly watchOutItems: readonly string[];
  readonly openingMove: string;
  readonly clipboardText: string;
  readonly freshIdeasPaceSeed: PaceToFreshIdeasHandoffPacket;
}

function maskSurfaceText(text: string, lang: "ko" | "en", enabled: boolean): string {
  if (!enabled) return text;
  if (lang === "ko") return deidentifyInternalDraftText(text);
  return text
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, "[redacted-email]")
    .replace(/\b01[016789][-.\s]?\d{3,4}[-.\s]?\d{4}\b/g, "[redacted-phone]")
    .replace(/\b(?:PRJ|SEC|CONF|INT)-[A-Z0-9-]+\b/gi, "[redacted-id]");
}

function mapHandoffStageToPaceStage(stage: SpaceCutHandoffStage | null): PaceStageId {
  if (stage === "storyboard") return "storyboard";
  if (stage === "bg3d") return "bg3d";
  if (stage === "line") return "ink";
  if (stage === "color") return "color";
  return "lettering";
}

function scoreActionForEnergy<T extends { readonly tier: CognitiveDemandTier; readonly urgent: boolean }>(
  item: T,
  energyState: EnergyBandwidthState,
  hardDeadlineToday: boolean,
  extraBoost = 0,
): number {
  let score = extraBoost;
  if (hardDeadlineToday && item.urgent) score += 200;
  if (energyState === "sharp") {
    score += item.tier === "deep-work" ? 90 : item.tier === "steady-work" ? 55 : 25;
  } else if (energyState === "steady") {
    score += item.tier === "steady-work" ? 85 : item.tier === "deep-work" ? 65 : 40;
  } else {
    score += item.tier === "low-drain" ? 95 : item.tier === "steady-work" ? 45 : 10;
  }
  if (item.urgent) score += 30;
  return score;
}

export function buildVirtualSpaceHandoffEnergyAndBrief(params: {
  readonly cutHandoffs: readonly SpaceCutHandoffItem[];
  readonly reviewPins: readonly SpaceCutReviewPin[];
  readonly selfDisplayName: string;
  readonly lang: "ko" | "en";
  readonly nowMs: number;
  readonly energyState?: EnergyBandwidthState;
  readonly hardDeadlineToday?: boolean;
  readonly walkIn15m?: boolean;
  readonly customCommitment?: string;
  readonly privacyMaskEnabled?: boolean;
}): VirtualSpaceEnergyAndBriefReport {
  const {
    cutHandoffs,
    reviewPins,
    selfDisplayName,
    lang,
    nowMs,
    energyState = "steady",
    hardDeadlineToday = false,
    walkIn15m = false,
    customCommitment = "",
    privacyMaskEnabled = false,
  } = params;
  const en = lang === "en";
  const mask = (v: string) => maskSurfaceText(v, lang, privacyMaskEnabled);

  const stageCounts = summarizeSpaceCutStageCounts(cutHandoffs);
  const bottleneckStage = findBottleneckCutStage(stageCounts);
  const activeHandoffs = cutHandoffs.filter((item) => item.status !== "done");
  const doneHandoffs = cutHandoffs.filter((item) => item.status === "done");
  const openPins = reviewPins.filter((pin) => pin.status === "open");
  const resolvedPins = reviewPins.filter((pin) => pin.status === "resolved");
  const staleCount = countStaleSpaceCutHandoffs(cutHandoffs, nowMs);

  const rawActions: VirtualSpaceTriagedAction[] = [];

  for (const item of activeHandoffs) {
    const assignedToSelf = isSpaceCutAssignedToMember(item, selfDisplayName);
    const isBottleneck = bottleneckStage !== null && item.toStage === bottleneckStage;
    const isStale = nowMs - item.updatedAt >= SPACE_CUT_STALE_THRESHOLD_MS;
    const isHeavyStage =
      item.toStage === "storyboard" || item.toStage === "line" || item.toStage === "bg3d";
    const tier: CognitiveDemandTier =
      item.urgent || isBottleneck || (isHeavyStage && item.status === "in-progress")
        ? "deep-work"
        : item.status === "waiting" && !item.urgent
          ? "low-drain"
          : "steady-work";

    const toLabel = spaceCutHandoffStageLabel(item.toStage, lang);
    const safeCut = mask(`${item.episodeLabel} · ${item.cutLabel}`);
    const kind = item.status === "waiting" ? "accept-handoff" : "advance-handoff";
    const baseMins = tier === "deep-work" ? 25 : tier === "steady-work" ? 15 : 8;
    const force10m = hardDeadlineToday && (item.urgent || isBottleneck || assignedToSelf);

    rawActions.push({
      actionId: `handoff-${item.id}`,
      kind,
      targetId: item.id,
      roomId: spaceCutHandoffRoomId(item.toStage),
      cutLabel: safeCut,
      tier,
      title: en
        ? `${kind === "accept-handoff" ? "Accept" : "Advance"} ${safeCut} (${toLabel})`
        : `${safeCut} ${toLabel} ${kind === "accept-handoff" ? "수락" : "다음 공정 인계"}`,
      rationale: en
        ? `${item.urgent ? "Urgent cut" : isBottleneck ? "Bottleneck relief" : isStale ? "Stale >2h" : "Active stage"}`
        : `${item.urgent ? "긴급 컷" : isBottleneck ? "병목 공정 해소" : isStale ? "2시간 이상 지연" : "진행 공정"}`,
      microStarterStep: force10m
        ? en
          ? `10m starter: Open ${safeCut} in ${toLabel} room and lock only the primary layer boundary.`
          : `10분 첫 단계: ${safeCut}의 ${toLabel} 레이어 경계 1곳만 먼저 열고 인계 체크를 잠그세요.`
        : en
          ? `Open ${safeCut} note and confirm ${toLabel} handoff checklist.`
          : `${safeCut} 메모를 확인하고 ${toLabel} 체크 항목 1개부터 시작하세요.`,
      estimatedMinutes: force10m ? 10 : baseMins,
      urgent: item.urgent || isBottleneck,
      assignedToSelf,
    });
  }

  for (const pin of openPins.slice(0, 4)) {
    const safeCutId = mask(pin.cutId);
    const safeComment = mask(pin.comment);
    rawActions.push({
      actionId: `pin-${pin.id}`,
      kind: "resolve-pin",
      targetId: pin.id,
      cutLabel: safeCutId,
      tier: "low-drain",
      title: en ? `Verify pin on ${safeCutId}` : `${safeCutId} 검수 핀 확인`,
      rationale: en ? "Quick spatial coordinate check" : "짧은 좌표 핀 단건 점검",
      microStarterStep: en
        ? `Check (${pin.x}%, ${pin.y}%): "${safeComment}" and mark resolved if applied.`
        : `(${pin.x}%, ${pin.y}%) "${safeComment}" 반영 여부만 확인 후 해결 체크하세요.`,
      estimatedMinutes: 6,
      urgent: false,
      assignedToSelf: false,
    });
  }

  const sorted = [...rawActions].sort((a, b) => {
    const scoreA = scoreActionForEnergy(a, energyState, hardDeadlineToday, a.assignedToSelf ? 25 : 0);
    const scoreB = scoreActionForEnergy(b, energyState, hardDeadlineToday, b.assignedToSelf ? 25 : 0);
    return scoreB - scoreA;
  });

  const deferLowEnergyActions =
    energyState === "fried" && !hardDeadlineToday
      ? sorted.filter((a) => a.tier === "deep-work")
      : [];
  const eligible =
    energyState === "fried" && !hardDeadlineToday
      ? sorted.filter((a) => a.tier !== "deep-work")
      : sorted;

  const doNowAction = eligible[0] ?? sorted[0] ?? null;
  const doNextActions = Object.freeze(
    eligible.filter((a) => a.actionId !== doNowAction?.actionId).slice(0, 2),
  );

  const energyCoachingLine =
    energyState === "fried" && hardDeadlineToday
      ? en
        ? "Fried + Deadline Today: Overriding deferral with a strict 10-minute micro-starter on the top urgent cut."
        : "방전 직전 + 오늘 마감: 무거운 전체 작업 대신 최우선 긴급 컷을 10분 첫 단계로 쪼개 바로 착수합니다."
      : energyState === "fried"
        ? en
          ? "Low bandwidth: Prioritizing quick handoff accepts and coordinate pin checks; deferring heavy stage transitions."
          : "저에너지 보호 모드: 고밀도 작화 전환은 잠시 미루고 빠른 인계 수락·좌표 핀 확인부터 처리합니다."
        : energyState === "sharp"
          ? en
            ? "Peak focus window: Attacking bottleneck or urgent stage handoffs first while cognitive stamina is high."
            : "고집중 골든타임: 인지 여유가 높을 때 병목 공정 및 긴급 컷 인계를 최우선 돌파합니다."
          : en
            ? "Steady cadence: Clearing assigned stage handoffs in balanced 15-minute blocks."
            : "안정 리듬 모드: 내 담당 인계 컷과 검수 핀을 15분 단위 호흡으로 막힘없이 정리합니다.";

  const cap = walkIn15m ? 2 : 4;
  const trimmedCommit = mask(customCommitment.trim());
  const mustDoRaw: string[] = [];
  if (trimmedCommit) {
    mustDoRaw.push(en ? `[Commitment] ${trimmedCommit}` : `[사전 약속] ${trimmedCommit}`);
  }
  if (doNowAction) {
    mustDoRaw.push(`${doNowAction.title} — ${doNowAction.microStarterStep}`);
  }
  for (const next of doNextActions) {
    mustDoRaw.push(`${next.title} (${next.rationale})`);
  }
  if (mustDoRaw.length === 0) {
    mustDoRaw.push(
      en
        ? "All active cut handoffs and review pins are clear — ready for next episode batch."
        : "열린 컷 인계와 검수 핀이 모두 정리되었습니다. 다음 회차 배치를 준비하세요.",
    );
  }

  const mustKnowRaw: string[] = [];
  if (doneHandoffs.length > 0 || resolvedPins.length > 0) {
    mustKnowRaw.push(
      en
        ? `Settled (do not re-open): ${doneHandoffs.length} completed handoff(s), ${resolvedPins.length} resolved pin(s) (Latest reply wins).`
        : `확정 완료(재논의 방지): 완료 인계 ${doneHandoffs.length}건 · 해결된 검수 핀 ${resolvedPins.length}건 (최신 합의 우선).`,
    );
  } else {
    mustKnowRaw.push(
      en
        ? "No completed handoffs locked yet in this session."
        : "이번 세션에서 아직 완료 잠금된 인계 컷이 없습니다.",
    );
  }

  const watchOutRaw: string[] = [];
  if (bottleneckStage) {
    const bLabel = spaceCutHandoffStageLabel(bottleneckStage, lang);
    watchOutRaw.push(
      en
        ? `Stage bottleneck at ${bLabel} (${stageCounts[bottleneckStage]} cuts >= ${SPACE_CUT_BOTTLENECK_THRESHOLD}).`
        : `${bLabel} 공정 병목 주의 (대기 ${stageCounts[bottleneckStage]}건, 임계치 ${SPACE_CUT_BOTTLENECK_THRESHOLD}건 이상).`,
    );
  }
  if (staleCount > 0) {
    watchOutRaw.push(
      en
        ? `${staleCount} active cut handoff(s) stalled over 2 hours without stage transition.`
        : `2시간 이상 공정 전환이 멈춘 지연 인계 ${staleCount}건 존재.`,
    );
  }
  if (watchOutRaw.length === 0) {
    watchOutRaw.push(
      en
        ? "No stage bottlenecks or >2h stalled handoffs detected."
        : "현재 임계치 초과 공정 병목이나 2시간 이상 지연된 인계가 없습니다.",
    );
  }

  const mustDoItems = Object.freeze(mustDoRaw.slice(0, cap));
  const mustKnowItems = Object.freeze(mustKnowRaw.slice(0, cap));
  const watchOutItems = Object.freeze(watchOutRaw.slice(0, cap));

  const selfLabel = mask(selfDisplayName.trim() || (en ? "Creator" : "담당자"));
  const glanceCard: SurfaceGlanceCard = Object.freeze({
    contextAndGoal: en
      ? `${activeHandoffs.length} active handoff(s) · ${openPins.length} open pin(s) sync`
      : `진행 인계 ${activeHandoffs.length}건 · 열린 검수 핀 ${openPins.length}건 동기화`,
    yourCoreMove: doNowAction
      ? doNowAction.title
      : en
        ? "Confirm clean handoff queue"
        : "인계 큐 완료 상태 확정",
    topRisk: watchOutItems[0] ?? "",
  });

  const openingMove = bottleneckStage
    ? en
      ? `"${selfLabel} checking in: let's unblock ${spaceCutHandoffStageLabel(bottleneckStage, "en")} (${stageCounts[bottleneckStage]} cuts) first and keep ${doneHandoffs.length} finished cuts locked."`
      : `"${selfLabel} 공유드립니다. 완료된 ${doneHandoffs.length}건은 그대로 잠그고, 대기 ${stageCounts[bottleneckStage]}건이 몰린 ${spaceCutHandoffStageLabel(bottleneckStage, "ko")} 병목부터 먼저 풀겠습니다."`
    : en
      ? `"${selfLabel} checking in: ${activeHandoffs.length} active handoff(s) and ${openPins.length} open pin(s) are queued; starting with ${doNowAction?.cutLabel ?? "top cut"}."`
      : `"${selfLabel} 공유드립니다. 현재 진행 인계 ${activeHandoffs.length}건·열린 핀 ${openPins.length}건 중 ${doNowAction?.cutLabel ?? "최우선 컷"}부터 바로 정리하겠습니다."`;

  const headerLine = en
    ? `[30s Space Handoff Brief${walkIn15m ? " · <15m Walk-In" : ""}] Active ${activeHandoffs.length} · Open Pins ${openPins.length}`
    : `[30초 버추얼 스페이스 인계 브리프${walkIn15m ? " · <15분 압축" : ""}] 진행 ${activeHandoffs.length}건 · 열린 핀 ${openPins.length}건`;

  const clipboardText = [
    headerLine,
    `- ${glanceCard.contextAndGoal} | ${glanceCard.yourCoreMove}`,
    `[01 Must Do] ${mustDoItems.join(" / ")}`,
    `[02 Must Know] ${mustKnowItems.join(" / ")}`,
    `[03 Watch Out] ${watchOutItems.join(" / ")}`,
    `[04 Opening Move] ${openingMove}`,
  ].join("\n");

  const paceStageId = mapHandoffStageToPaceStage(bottleneckStage);
  const bKo = bottleneckStage ? spaceCutHandoffStageLabel(bottleneckStage, "ko") : "검수";
  const bEn = bottleneckStage ? spaceCutHandoffStageLabel(bottleneckStage, "en") : "Review";
  const totalCount = Math.max(1, cutHandoffs.length);
  const overallPct = Math.round((doneHandoffs.length / totalCount) * 100);

  const freshIdeasPaceSeed: PaceToFreshIdeasHandoffPacket = Object.freeze({
    handoffId: `space-handoff-${activeHandoffs.length}-${openPins.length}-${paceStageId}`,
    presetId: "weekly-60",
    episodeLabel: cutHandoffs[0]?.episodeLabel ?? "EP.01",
    targetCuts: Math.max(8, totalCount),
    daysRemaining: hardDeadlineToday ? 1 : 3,
    dailyRequiredUnits: Math.max(1, activeHandoffs.length + openPins.length),
    overallPct,
    paceStatus: bottleneckStage || hardDeadlineToday ? "tight" : "steady",
    bottleneckStageId: paceStageId,
    bottleneckStageLabelKo: bKo,
    bottleneckStageLabelEn: bEn,
    bottleneckPct: overallPct,
    recommendedCoreLensId: bottleneckStage ? "practical-playbook" : "what-they-missed",
    recommendedLensIndex: bottleneckStage ? 3 : 4,
    recommendedCutCount: 3,
    prescriptionKo: `${bKo} 인계 병목·검수 핀(${openPins.length}건)을 3컷 재작업 방지 체크리스트 시드로 전환합니다.`,
    prescriptionEn: `Convert ${bEn} handoff bottleneck & ${openPins.length} open pin(s) into a 3-cut rework-prevention seed.`,
    sourceTitleKo: en
      ? `Virtual Space Handoff Sync (${bEn})`
      : `버추얼 스페이스 컷 인계 브리프 (${bKo} 공정)`,
    sourceContentKo: clipboardText,
    createdAtIso: new Date(nowMs).toISOString(),
  });

  return Object.freeze({
    lang,
    energyState,
    hardDeadlineToday,
    walkIn15m,
    activeHandoffCount: activeHandoffs.length,
    openPinCount: openPins.length,
    staleCount,
    bottleneckStage,
    doNowAction,
    doNextActions,
    deferLowEnergyActions: Object.freeze(deferLowEnergyActions),
    energyCoachingLine,
    headerLine,
    glanceCard,
    mustDoItems,
    mustKnowItems,
    watchOutItems,
    openingMove,
    clipboardText,
    freshIdeasPaceSeed,
  });
}

function extractLatestThreadReply(
  thread: StudioCommentThread | undefined,
  pin: ComparePin,
): { readonly effectiveBody: string; readonly hasLatestReplyOverride: boolean } {
  if (!thread || thread.replies.length === 0) {
    return { effectiveBody: pin.body, hasLatestReplyOverride: false };
  }
  const latest = [...thread.replies].sort(
    (a, b) => Date.parse(a.updatedAt) - Date.parse(b.updatedAt),
  ).at(-1);
  if (!latest || !latest.body.trim()) {
    return { effectiveBody: pin.body, hasLatestReplyOverride: false };
  }
  return { effectiveBody: latest.body.trim(), hasLatestReplyOverride: true };
}

export function buildCompareReviewEnergyAndBrief(params: {
  readonly episodeId: string;
  readonly session: CompareSession;
  readonly comments: StudioCommentsDocument;
  readonly currentActor: StudioCommentActor;
  readonly lang: "ko" | "en";
  readonly energyState?: EnergyBandwidthState;
  readonly hardDeadlineToday?: boolean;
  readonly walkIn15m?: boolean;
  readonly customCommitment?: string;
  readonly privacyMaskEnabled?: boolean;
}): CompareReviewEnergyAndBriefReport {
  const {
    episodeId,
    session,
    comments,
    currentActor,
    lang,
    energyState = "steady",
    hardDeadlineToday = false,
    walkIn15m = false,
    customCommitment = "",
    privacyMaskEnabled = false,
  } = params;
  const en = lang === "en";
  const mask = (v: string) => maskSurfaceText(v, lang, privacyMaskEnabled);

  const pins = commentsDocumentToComparePins(comments, session.pool);
  const gate = summarizeComparePinGate(comments, session.pool);
  const threadById = new Map(comments.threads.map((t) => [t.id, t]));

  const openPins = pins.filter((p) => p.status !== "resolved");
  const resolvedPins = pins.filter((p) => p.status === "resolved");
  const approvalLocked = gate.urgentOpenCount > 0;

  const rawActions: CompareReviewTriagedAction[] = [];

  for (const pin of openPins) {
    const thread = threadById.get(pin.threadId);
    const { effectiveBody, hasLatestReplyOverride } = extractLatestThreadReply(thread, pin);
    const safePool = mask(pin.poolLabel);
    const safeBody = mask(effectiveBody);
    const isUrgent = pin.status === "urgent";
    const tier: CognitiveDemandTier = isUrgent
      ? "deep-work"
      : pin.replyCount >= 2 || pin.pairedLabel !== null
        ? "steady-work"
        : "low-drain";
    const force10m = hardDeadlineToday && isUrgent;
    const baseMins = tier === "deep-work" ? 20 : tier === "steady-work" ? 12 : 6;

    rawActions.push({
      actionId: `crv-pin-${pin.threadId}`,
      kind: "inspect-pin",
      threadId: pin.threadId,
      poolItemId: pin.poolItemId,
      poolLabel: safePool,
      tier,
      title: en
        ? `Pin #${pin.number} on ${safePool}${isUrgent ? " [Gate Lock]" : ""}`
        : `${safePool} 핀 #${pin.number}${isUrgent ? " [승인 잠금]" : ""}`,
      rationale: hasLatestReplyOverride
        ? en
          ? `Latest reply wins (${pin.replyCount} replies)`
          : `최신 답글 기준 반영 (${pin.replyCount}개 답글)`
        : isUrgent
          ? en
            ? "Urgent pin blocking episode approval"
            : "회차 승인 게이트 잠금 필수 수정"
          : en
            ? "Open visual diff check"
            : "열린 비교 핀 점검",
      microStarterStep: force10m
        ? en
          ? `10m starter: Inspect (${Math.round(pin.x * 100)}%, ${Math.round(pin.y * 100)}%) on ${safePool} — "${safeBody}" and verify crop diff only.`
          : `10분 첫 단계: ${safePool} (${Math.round(pin.x * 100)}%, ${Math.round(pin.y * 100)}%) 영역만 확대해 "${safeBody}" 수정 범위만 먼저 확정하세요.`
        : en
          ? `Review "${safeBody}"${hasLatestReplyOverride ? " (latest reply)" : ""} on ${safePool}.`
          : `${safePool}에서 "${safeBody}"${hasLatestReplyOverride ? " (최신 답글 기준)" : ""} 항목을 확인하세요.`,
      estimatedMinutes: force10m ? 10 : baseMins,
      urgent: isUrgent,
      latestReplySummary: hasLatestReplyOverride ? safeBody : null,
    });
  }

  if (session.pool.length >= 2 && session.panes.length < 2) {
    rawActions.push({
      actionId: "crv-align-panes",
      kind: "align-panes",
      threadId: null,
      poolItemId: session.pool[0]?.id ?? null,
      poolLabel: mask(session.pool[0]?.label ?? "Pool"),
      tier: "low-drain",
      title: en ? "Load 2 sources into side-by-side panes" : "비교 바구니 소스 2개를 나란히 배치",
      rationale: en ? "Quick setup before pin inspection" : "비교 뷰어 2단 구성 즉시 정렬",
      microStarterStep: en
        ? "Place the first two pool versions into left/right comparison panes."
        : "비교 바구니 상위 2개 소스를 좌우 비교 창에 바로 올리세요.",
      estimatedMinutes: 3,
      urgent: false,
      latestReplySummary: null,
    });
  } else if (openPins.length === 0 && session.pool.length > 0) {
    rawActions.push({
      actionId: "crv-pin-snapshot",
      kind: "pin-snapshot",
      threadId: null,
      poolItemId: session.pool[0]?.id ?? null,
      poolLabel: mask(session.pool[0]?.label ?? "Snapshot"),
      tier: "low-drain",
      title: en ? "Lock external review snapshot" : "외부 검수용 비교 고정본 잠금",
      rationale: en ? "Zero open pins — ready to share" : "미해결 핀 0건 — 검수 공유 준비 완료",
      microStarterStep: en
        ? "Capture current pane layout as a pinned review snapshot."
        : "현재 비교 창 구성을 고정본 스냅샷으로 저장하세요.",
      estimatedMinutes: 4,
      urgent: false,
      latestReplySummary: null,
    });
  }

  const sorted = [...rawActions].sort(
    (a, b) =>
      scoreActionForEnergy(b, energyState, hardDeadlineToday) -
      scoreActionForEnergy(a, energyState, hardDeadlineToday),
  );

  const deferLowEnergyActions =
    energyState === "fried" && !hardDeadlineToday
      ? sorted.filter((a) => a.tier === "deep-work")
      : [];
  const eligible =
    energyState === "fried" && !hardDeadlineToday
      ? sorted.filter((a) => a.tier !== "deep-work")
      : sorted;

  const doNowAction = eligible[0] ?? sorted[0] ?? null;
  const doNextActions = Object.freeze(
    eligible.filter((a) => a.actionId !== doNowAction?.actionId).slice(0, 2),
  );

  const energyCoachingLine =
    energyState === "fried" && hardDeadlineToday
      ? en
        ? "Fried + Approval Gate Deadline: Slicing the gate-locking urgent pin into a 10-minute crop verification step."
        : "방전 직전 + 승인 마감: 승인 잠금 긴급 핀을 10분 영역 확인 단계로 쪼개 부담 없이 먼저 풉니다."
      : energyState === "fried"
        ? en
          ? "Low bandwidth: Deferring heavy urgent redraws and clearing quick single-point checks or pane setup first."
          : "저에너지 보호 모드: 무거운 재작화 핀은 잠시 미루고 가벼운 단건 확인·비교 창 정렬부터 처리합니다."
        : energyState === "sharp"
          ? en
            ? "Peak focus window: Resolving gate-locking urgent comparison pins first."
            : "고집중 골든타임: 승인을 잠그고 있는 긴급 비교 핀부터 최우선 해결합니다."
          : en
            ? "Steady cadence: Stepping through open comparison threads in Latest-Reply-Wins order."
            : "안정 리듬 모드: 최신 답글 합의 기준으로 열린 비교 핀을 순서대로 소화합니다.";

  const cap = walkIn15m ? 2 : 4;
  const trimmedCommit = mask(customCommitment.trim());
  const mustDoRaw: string[] = [];
  if (trimmedCommit) {
    mustDoRaw.push(en ? `[Commitment] ${trimmedCommit}` : `[사전 약속] ${trimmedCommit}`);
  }
  if (doNowAction) {
    mustDoRaw.push(`${doNowAction.title} — ${doNowAction.microStarterStep}`);
  }
  for (const next of doNextActions) {
    mustDoRaw.push(`${next.title} (${next.rationale})`);
  }
  if (mustDoRaw.length === 0) {
    mustDoRaw.push(
      en
        ? "Add at least two manuscript or brief sources to start side-by-side proofing."
        : "비교 바구니에 원고 버전이나 시안 소스를 추가해 비교 검수를 시작하세요.",
    );
  }

  const paneLabels = session.panes
    .map((src) => {
      const key = compareSourceKey(src);
      const found = session.pool.find((item) => item.id === key);
      return mask(found?.label ?? key);
    })
    .filter(Boolean);

  const mustKnowRaw: string[] = [
    en
      ? `Settled: ${resolvedPins.length} resolved comparison pin(s); active panes: ${paneLabels.length > 0 ? paneLabels.join(" vs ") : "none"}.`
      : `확정 완료(재논의 방지): 해결된 비교 핀 ${resolvedPins.length}건 · 현재 비교 창: ${paneLabels.length > 0 ? paneLabels.join(" vs ") : "미배치"}.`,
  ];

  const multiReplyCount = openPins.filter((p) => p.replyCount >= 2).length;
  const watchOutRaw: string[] = [];
  if (approvalLocked) {
    const urgentSources = gate.urgentSourceLabels.map((l) => mask(l)).join(", ");
    watchOutRaw.push(
      en
        ? `Approval Gate LOCKED by ${gate.urgentOpenCount} urgent pin(s) on: ${urgentSources}.`
        : `승인 게이트 잠금 중: 긴급 미해결 핀 ${gate.urgentOpenCount}건 (${urgentSources}).`,
    );
  }
  if (multiReplyCount > 0) {
    watchOutRaw.push(
      en
        ? `${multiReplyCount} thread(s) have 2+ back-and-forth replies — honor Latest Reply Wins and attach visual references.`
        : `답글 왕복 2회 이상 스레드 ${multiReplyCount}건 — 최신 답글 합의를 우선 적용하고 기준 레퍼런스를 확인하세요.`,
    );
  }
  if (watchOutRaw.length === 0) {
    watchOutRaw.push(
      en
        ? "Approval gate is unlocked with zero urgent blockers."
        : "긴급 잠금 핀 없이 승인 게이트가 열려 있습니다.",
    );
  }

  const mustDoItems = Object.freeze(mustDoRaw.slice(0, cap));
  const mustKnowItems = Object.freeze(mustKnowRaw.slice(0, cap));
  const watchOutItems = Object.freeze(watchOutRaw.slice(0, cap));

  const actorLabel = mask(currentActor.displayName.trim() || (en ? "Reviewer" : "검수자"));
  const glanceCard: SurfaceGlanceCard = Object.freeze({
    contextAndGoal: en
      ? `${mask(episodeId)} Compare Review (${openPins.length} open · ${gate.urgentOpenCount} urgent)`
      : `${mask(episodeId)} 비교 검수 (열림 ${openPins.length}건 · 긴급 ${gate.urgentOpenCount}건)`,
    yourCoreMove: doNowAction
      ? doNowAction.title
      : en
        ? "Verify side-by-side visual parity"
        : "버전 간 시각 차이 점검",
    topRisk: watchOutItems[0] ?? "",
  });

  const openingMove = approvalLocked
    ? en
      ? `"${actorLabel} starting review: ${resolvedPins.length} resolved pins stay closed; let's clear the ${gate.urgentOpenCount} gate-locking urgent pin(s) using the latest thread replies first."`
      : `"${actorLabel} 비교 검수 시작합니다. 해결된 핀 ${resolvedPins.length}건은 그대로 확정하고, 승인을 잠그고 있는 긴급 핀 ${gate.urgentOpenCount}건부터 최신 답글 기준으로 정리하겠습니다."`
    : en
      ? `"${actorLabel} starting review: approval gate is clear (${openPins.length} open note(s)); let's align final visual details on ${paneLabels[0] ?? mask(episodeId)}."`
      : `"${actorLabel} 비교 검수 시작합니다. 현재 긴급 잠금 핀은 없으며, 남은 일반 핀 ${openPins.length}건만 최신 답글 기준으로 빠르게 맞추겠습니다."`;

  const headerLine = en
    ? `[30s Compare Review Brief${walkIn15m ? " · <15m Walk-In" : ""}] Open ${openPins.length} · Urgent ${gate.urgentOpenCount}`
    : `[30초 비교 검수 브리프${walkIn15m ? " · <15분 압축" : ""}] 열림 ${openPins.length}건 · 긴급 ${gate.urgentOpenCount}건`;

  const clipboardText = [
    headerLine,
    `- ${glanceCard.contextAndGoal} | ${glanceCard.yourCoreMove}`,
    `[01 Must Do] ${mustDoItems.join(" / ")}`,
    `[02 Must Know] ${mustKnowItems.join(" / ")}`,
    `[03 Watch Out] ${watchOutItems.join(" / ")}`,
    `[04 Opening Move] ${openingMove}`,
  ].join("\n");

  const totalPins = Math.max(1, pins.length);
  const overallPct = Math.round((resolvedPins.length / totalPins) * 100);

  const freshIdeasPaceSeed: PaceToFreshIdeasHandoffPacket = Object.freeze({
    handoffId: `compare-review-${episodeId}-${openPins.length}-${gate.urgentOpenCount}`,
    presetId: "weekly-60",
    episodeLabel: mask(episodeId),
    targetCuts: Math.max(8, session.pool.length * 4),
    daysRemaining: approvalLocked || hardDeadlineToday ? 1 : 3,
    dailyRequiredUnits: Math.max(1, openPins.length),
    overallPct,
    paceStatus: approvalLocked || hardDeadlineToday ? "tight" : "steady",
    bottleneckStageId: "color",
    bottleneckStageLabelKo: "비교 검수",
    bottleneckStageLabelEn: "Compare QA",
    bottleneckPct: overallPct,
    recommendedCoreLensId: approvalLocked ? "practical-playbook" : "what-they-missed",
    recommendedLensIndex: approvalLocked ? 3 : 4,
    recommendedCutCount: 3,
    prescriptionKo: `비교 검수 미해결 핀(${openPins.length}건, 긴급 ${gate.urgentOpenCount}건)을 3컷 수정 가이드·비하인드 시드로 전환합니다.`,
    prescriptionEn: `Turn ${openPins.length} open comparison pin(s) (${gate.urgentOpenCount} urgent) into a 3-cut revision playbook seed.`,
    sourceTitleKo: en
      ? `${mask(episodeId)} Compare Review Sync`
      : `${mask(episodeId)} 비교 검수 30초 브리프`,
    sourceContentKo: clipboardText,
    createdAtIso: new Date().toISOString(),
  });

  return Object.freeze({
    lang,
    energyState,
    hardDeadlineToday,
    walkIn15m,
    openPinCount: openPins.length,
    urgentOpenCount: gate.urgentOpenCount,
    resolvedPinCount: resolvedPins.length,
    approvalLocked,
    doNowAction,
    doNextActions,
    deferLowEnergyActions: Object.freeze(deferLowEnergyActions),
    energyCoachingLine,
    headerLine,
    glanceCard,
    mustDoItems,
    mustKnowItems,
    watchOutItems,
    openingMove,
    clipboardText,
    freshIdeasPaceSeed,
  });
}
