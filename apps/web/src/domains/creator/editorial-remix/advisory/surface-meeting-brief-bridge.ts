/**
 * studio-surface-meeting-brief-bridge.ts — Cross-surface v2.0 `prep-for-meetings` Bridge:
 * Synthesizes 30-Second Glance Cards + 4-Block Briefs ([01 Must Do], [02 Must Know],
 * [03 Watch Out], [04 Opening Move]) directly from:
 * 1) Story Living Spec (`StoryLivingSpecState`) -> Proposal Diff Gate & Fresh Ideas Seed
 * 2) Review / Proofing (`StudioReviewSession`, ko/en bilingual, "Latest reply wins")
 */

import type {
  MeetingDecisionItem,
  StoryLivingSpecState,
} from "../../planning/studio-story-living-spec-types";
import type { StudioReviewCollaboratorRole, StudioReviewSession } from "../../review/review-workflow";
import { deidentifyInternalDraftText } from "../channel-drafts/distribution-quality";
import type { PaceToFreshIdeasHandoffPacket } from "../pacing/spark-pace-motion-bridge";

export interface SurfaceGlanceCard {
  readonly contextAndGoal: string;
  readonly yourCoreMove: string;
  readonly topRisk: string;
}

export interface LivingSpecThirtySecBrief {
  readonly headerLineKo: string;
  readonly walkIn15m: boolean;
  readonly pendingProposalCount: number;
  readonly staleCutCount: number;
  readonly openFindingCount: number;
  readonly glanceCard: SurfaceGlanceCard;
  readonly mustDoItemsKo: readonly string[];
  readonly mustKnowItemsKo: readonly string[];
  readonly watchOutItemsKo: readonly string[];
  readonly openingMoveKo: string;
  readonly actionableNodeKeys: readonly string[];
  readonly confirmedDecisionItems: readonly MeetingDecisionItem[];
  readonly freshIdeasPaceSeed: PaceToFreshIdeasHandoffPacket;
  readonly clipboardTextKo: string;
}

export interface ReviewSessionThirtySecBrief {
  readonly headerLine: string;
  readonly walkIn15m: boolean;
  readonly openActionCount: number;
  readonly settledCount: number;
  readonly glanceCard: SurfaceGlanceCard;
  readonly mustDoItems: readonly string[];
  readonly mustKnowItems: readonly string[];
  readonly watchOutItems: readonly string[];
  readonly openingMove: string;
  readonly openTargetCutIds: readonly string[];
  readonly clipboardText: string;
}

export function buildLivingSpecThirtySecBrief(params: {
  readonly state: StoryLivingSpecState;
  readonly seasonTitleKo?: string;
  readonly walkIn15m?: boolean;
  readonly customCommitmentKo?: string;
  readonly privacyMaskEnabled?: boolean;
}): LivingSpecThirtySecBrief {
  const {
    state,
    seasonTitleKo = "",
    walkIn15m = false,
    customCommitmentKo = "",
    privacyMaskEnabled = false,
  } = params;

  const mask = (text: string) => (privacyMaskEnabled ? deidentifyInternalDraftText(text) : text);
  const arcNode = state.nodes.find((n) => n.id.prefix === "ARC");
  const cutNodes = state.nodes.filter((n) => n.id.prefix === "CUT");
  const projectTitle = mask((seasonTitleKo || arcNode?.title || state.projectId || "리빙 스펙").trim());

  const pendingProposals = state.proposals.filter((p) => p.status === "pending");
  const approvedProposals = state.proposals.filter((p) => p.status === "approved");
  const staleCutKeys = Object.entries(state.driftBadges)
    .filter(([, badge]) => badge.isStale)
    .map(([key]) => key);
  const openFindings = state.reviewFindings.filter((f) => f.status === "open" && !f.isStale);
  const resolvedFindings = state.reviewFindings.filter((f) => f.status === "resolved");
  const criticalOrWarnFindings = openFindings.filter(
    (f) => f.severity === "critical" || f.severity === "warning",
  );

  const actionableSet = new Set<string>([
    ...staleCutKeys,
    ...criticalOrWarnFindings.map((f) => f.targetNodeKey),
    ...pendingProposals.map((p) => p.targetEntityId),
  ]);
  const actionableNodeKeys = Object.freeze(
    [...actionableSet].filter((k) => state.nodes.some((n) => n.key === k)).slice(0, 6),
  );

  const trimmedCommit = customCommitmentKo.trim();
  const safeCommit = trimmedCommit ? mask(trimmedCommit) : "";

  const headerLineKo = `${projectTitle} · 리빙 스펙 기획·검수 싱크 · ${
    walkIn15m ? "15분 직전 입실 긴급" : "표준 브리프"
  } · 전체 ${cutNodes.length}컷`;

  const contextAndGoal = mask(
    `미승인 제안 ${pendingProposals.length}건, 원고-스펙 드리프트 ${staleCutKeys.length}건, 미해결 검수 ${openFindings.length}건 중 이번 회차 확정 기준선을 잠그는 회의예요.`,
  );

  const yourCoreMove = safeCommit
    ? `본인 약속 확인됨: "${safeCommit}" 진행 결과를 먼저 공유하고 승인 대기 안건과 함께 잠그세요.`
    : pendingProposals.length > 0
      ? `승인 대기 중인 AI 제안 ${pendingProposals.length}건(${mask(pendingProposals[0]!.title)})의 채택 여부를 최우선으로 결정하세요.`
      : staleCutKeys.length > 0
        ? `원고 컷 변경이 감지된 ${staleCutKeys.join(", ")} 구간의 대본 동기화 기준을 먼저 확정하세요.`
        : `전 구간 동기화 완료 상태예요. 다음 회차 핵심 감정 비트와 대사 밀도 상한만 빠르게 확정하세요.`;

  const topRisk =
    criticalOrWarnFindings.length > 0
      ? mask(
          `6관점 검수 주의 항목(${criticalOrWarnFindings[0]!.targetNodeKey}: ${criticalOrWarnFindings[0]!.title})을 미해결로 넘기면 후반 컷 재작업이 번질 수 있어요.`,
        )
      : staleCutKeys.length > 0
        ? `드리프트 컷(${staleCutKeys.length}건)을 동기화하지 않은 채 식자·배경 공정으로 넘기면 구버전 대사로 작업될 위험이 있어요.`
        : "신규 설정 추가 요구가 나오면 즉시 본문에 섞지 말고 AI 제안 Diff 게이트를 거치도록 경계를 유지하세요.";

  const fullMustDo: string[] = [];
  if (safeCommit) {
    fullMustDo.push(`[본인 약속 확인됨] ${safeCommit}`);
  }
  if (pendingProposals.length > 0) {
    fullMustDo.push(
      `AI 제안 Diff 게이트 대기 ${pendingProposals.length}건 검토 (${pendingProposals
        .slice(0, 2)
        .map((p) => mask(p.title))
        .join(", ")})`,
    );
  }
  if (staleCutKeys.length > 0) {
    fullMustDo.push(`드리프트 감지 컷 ${staleCutKeys.length}건(${staleCutKeys.slice(0, 3).join(", ")}) 대본 정합성 확인`);
  }
  if (fullMustDo.length === 0) {
    fullMustDo.push("미결 차단 항목 없음 — 대표 하이라이트 컷 1개의 대사 호흡만 최종 점검하세요.");
  }

  const mustDoItemsKo = Object.freeze(
    walkIn15m
      ? [`[입실 직전 구두 핵심 1건] ${fullMustDo[0]!}`]
      : fullMustDo.slice(0, 3),
  );

  const mustKnowItemsKo = Object.freeze([
    `총 ${cutNodes.length}컷 리빙 스펙 등록 · 승인 반영된 제안 ${approvedProposals.length}건`,
    ...(resolvedFindings.length > 0
      ? [`해결 완료된 검수 이슈 ${resolvedFindings.length}건은 종결 처리됨 (재논의 불필요)`]
      : ["현재까지 기각·충돌 없이 기준선 유지 중"]),
  ]);

  const watchOutItemsKo = Object.freeze([
    topRisk,
    ...(safeCommit
      ? [`약속 항목("${safeCommit}")의 담당 노드와 완료 시점을 회의 종료 전 스펙 큐에 기록하세요.`]
      : ["구두 합의사항이 누락되지 않도록 회의 직후 [AI 제안 Diff 게이트로 전송]으로 이력을 남기세요."]),
  ]);

  const primaryCutKey = actionableNodeKeys[0] ?? cutNodes[0]?.key ?? arcNode?.key ?? null;
  const openingMoveKo =
    pendingProposals.length > 0 || staleCutKeys.length > 0
      ? `"오늘 싱크에서는 미승인 제안 ${pendingProposals.length}건과 드리프트 컷 ${staleCutKeys.length}건의 기준선부터 5분 안에 먼저 잠그고 세부 연출로 넘어가시죠."`
      : `"원고와 리빙 스펙 동기화는 모두 마쳤으니, 오늘은 핵심 전환 컷의 대사 밀도와 권리 체크만 확정하고 바로 마감 공정으로 넘기시죠."`;

  const confirmedDecisionItems: readonly MeetingDecisionItem[] = Object.freeze([
    {
      id: `meet-dec-${state.sequence + 1}`,
      status: "confirmed",
      summary: safeCommit || `${projectTitle} 핵심 컷 대사·연출 기준선 확정`,
      targetEntityId: primaryCutKey,
      speaker: "리빙 스펙 회의 브리프",
      quote: openingMoveKo.replace(/^"|"$/gu, ""),
      sourceDocId: `living-spec-brief:${state.projectId}`,
    },
  ]);

  const freshIdeasPaceSeed: PaceToFreshIdeasHandoffPacket = Object.freeze({
    handoffId: `ls-brief-${state.projectId}-${state.sequence}`,
    presetId: "weekly-60",
    episodeLabel: projectTitle,
    targetCuts: Math.max(1, cutNodes.length),
    daysRemaining: 3,
    dailyRequiredUnits: Math.max(1, staleCutKeys.length + pendingProposals.length),
    overallPct: cutNodes.length > 0 ? Math.max(10, Math.round(((cutNodes.length - staleCutKeys.length) / cutNodes.length) * 100)) : 80,
    paceStatus: staleCutKeys.length > 0 || criticalOrWarnFindings.length > 0 ? "tight" : "steady",
    bottleneckStageId: "storyboard",
    bottleneckStageLabelKo: criticalOrWarnFindings.length > 0 ? "6관점 검수·리빙스펙" : "콘티·대본 정합화",
    bottleneckStageLabelEn: criticalOrWarnFindings.length > 0 ? "Living Spec Review" : "Storyboard Sync",
    bottleneckPct: 50,
    recommendedCoreLensId: criticalOrWarnFindings.length > 0 ? "practical-playbook" : "contrarian-take",
    recommendedLensIndex: criticalOrWarnFindings.length > 0 ? 3 : 0,
    recommendedCutCount: 3,
    prescriptionKo: yourCoreMove,
    prescriptionEn: "Lock living spec baseline before downstream cut work.",
    sourceTitleKo: `[회의 브리프 리믹스] ${projectTitle}`,
    sourceContentKo: `${contextAndGoal} ${yourCoreMove}`,
    createdAtIso: "2026-12-05T09:00:00.000Z",
  });

  const clipboardTextKo = [
    `[30초 리빙 스펙 회의 브리프] ${headerLineKo}`,
    "",
    "30-Second Glance Card",
    `- Context & Goal: ${contextAndGoal}`,
    `- Your Core Move: ${yourCoreMove}`,
    `- Top Risk: ${topRisk}`,
    "",
    "[01 Must Do]",
    ...mustDoItemsKo.map((item) => `- [ ] ${item}`),
    "",
    "[02 Must Know]",
    ...mustKnowItemsKo.map((item) => `- ${item}`),
    "",
    "[03 Watch Out]",
    ...watchOutItemsKo.map((item) => `- ${item}`),
    "",
    "[04 Opening Move]",
    openingMoveKo,
  ].join("\n");

  return Object.freeze({
    headerLineKo,
    walkIn15m,
    pendingProposalCount: pendingProposals.length,
    staleCutCount: staleCutKeys.length,
    openFindingCount: openFindings.length,
    glanceCard: Object.freeze({ contextAndGoal, yourCoreMove, topRisk }),
    mustDoItemsKo,
    mustKnowItemsKo,
    watchOutItemsKo,
    openingMoveKo,
    actionableNodeKeys,
    confirmedDecisionItems,
    freshIdeasPaceSeed,
    clipboardTextKo,
  });
}

function extractCutIdFromTarget(targetId: string): string {
  return targetId.split("@")[0]?.trim() || targetId.trim();
}

export function buildReviewSessionThirtySecBrief(params: {
  readonly session: StudioReviewSession;
  readonly activeRole?: StudioReviewCollaboratorRole;
  readonly locale?: "ko" | "en";
  readonly walkIn15m?: boolean;
  readonly customCommitment?: string;
}): ReviewSessionThirtySecBrief {
  const {
    session,
    activeRole = "editor",
    locale = "ko",
    walkIn15m = false,
    customCommitment = "",
  } = params;
  const isKo = locale === "ko";
  const tr = (ko: string, en: string) => (isKo ? ko : en);

  const openThreads = session.threads.filter((t) => t.status === "open");
  const resolvedThreads = session.threads.filter((t) => t.status === "resolved");
  const openChangeRequests = openThreads.filter((t) => t.kind === "change-request" || t.kind === "paint-over");
  const multiReplyOpenThreads = openThreads.filter((t) => t.messages.length >= 2);
  const approvedDecisions = session.decisions.filter((d) => d.decision === "approved");
  const missingReviewers = session.requiredReviewerIds.filter(
    (id) => !approvedDecisions.some((d) => d.reviewerId === id),
  );

  const openTargetCutIds = Object.freeze(
    [...new Set(openThreads.map((t) => t.pinCoordinate?.cutId ?? extractCutIdFromTarget(t.targetId)))].filter(Boolean),
  );

  const trimmedCommit = customCommitment.trim();
  const roleLabel =
    activeRole === "reviewer"
      ? tr("검수자 관점", "Reviewer view")
      : activeRole === "viewer"
        ? tr("열람자 관점", "Viewer view")
        : tr("메인작가·편집 관점", "Lead editor view");

  const headerLine = tr(
    `${session.versionId} · 검수·협업 30초 브리프 (${roleLabel}) · ${walkIn15m ? "15분 입실 긴급" : "표준 준비"}`,
    `${session.versionId} · 30s Review Sync Brief (${roleLabel}) · ${walkIn15m ? "15m Walk-In Mode" : "Standard Prep"}`,
  );

  const contextAndGoal = tr(
    `열린 피드백 ${openThreads.length}건(수정 요청 ${openChangeRequests.length}건)과 승인 대기 ${missingReviewers.length}명을 점검해 이번 리비전 승인 기준을 확정해요.`,
    `Align on ${openThreads.length} open threads (${openChangeRequests.length} change requests) and ${missingReviewers.length} pending reviewer sign-offs for ${session.versionId}.`,
  );

  const latestOpenBody = openThreads[0]?.messages[openThreads[0].messages.length - 1]?.body ?? "";
  const yourCoreMove = trimmedCommit
    ? tr(
        `본인 약속 확인됨: "${trimmedCommit}" 반영 여부를 먼저 브리핑하고 재검수 범위를 잠그세요.`,
        `Confirmed obligation: share status on "${trimmedCommit}" first and lock the re-review scope.`,
      )
    : openChangeRequests.length > 0
      ? tr(
          `열린 수정 요청(${openTargetCutIds.slice(0, 2).join(", ")})에 대한 반영 범위와 완료 시점을 먼저 제안하세요.`,
          `Lead with the fix scope and ETA for open change requests (${openTargetCutIds.slice(0, 2).join(", ")}).`,
        )
      : tr(
          `열린 수정 요청이 없어요. 남은 필수 검수자(${missingReviewers.length}명) 최종 승인만 요청하세요.`,
          `Zero open change requests — ask the remaining ${missingReviewers.length} required reviewer(s) for final sign-off.`,
        );

  const topRisk =
    multiReplyOpenThreads.length > 0
      ? tr(
          `왕복 댓글이 누적된 스레드(${multiReplyOpenThreads.length}건)가 있어요 — 구두 합의 없이 재작업하면 반려가 반복될 수 있어요.`,
          `${multiReplyOpenThreads.length} thread(s) have multiple back-and-forth replies — lock exact acceptance criteria to avoid rework.`,
        )
      : missingReviewers.length > 0
        ? tr(
            `미승인 필수 검수자(${missingReviewers.join(", ")}) 기준이 빠지면 배포 승인이 보류돼요.`,
            `Missing sign-off from required reviewer(s) (${missingReviewers.join(", ")}) will block release approval.`,
          )
        : tr(
            "승인 후 원고를 수정하면 새 리비전으로 승인이 초기화되니 확정 여부를 먼저 확인하세요.",
            "Editing after approval resets sign-offs on a new revision — confirm lock status before touching cuts.",
          );

  const fullMustDo: string[] = [];
  if (trimmedCommit) {
    fullMustDo.push(tr(`[본인 약속] ${trimmedCommit}`, `[Your commitment] ${trimmedCommit}`));
  }
  if (openThreads.length > 0) {
    fullMustDo.push(
      tr(
        `미해결 스레드 ${openThreads.length}건 점검 — 최신 코멘트: "${latestOpenBody.slice(0, 48)}"`,
        `Address ${openThreads.length} open thread(s) — latest note: "${latestOpenBody.slice(0, 48)}"`,
      ),
    );
  }
  if (missingReviewers.length > 0) {
    fullMustDo.push(
      tr(
        `필수 검수자 확인 요청: ${missingReviewers.join(", ")}`,
        `Confirm sign-off from: ${missingReviewers.join(", ")}`,
      ),
    );
  }
  if (fullMustDo.length === 0) {
    fullMustDo.push(
      tr("미결 작업 없음 — 체크포인트 저장 및 최종 배포만 확정하세요.", "No open blockers — confirm checkpoint and final handoff."),
    );
  }

  const mustDoItems = Object.freeze(
    walkIn15m
      ? [tr(`[입실 직전 구두 핵심 1건] ${fullMustDo[0]!}`, `[Walk-in spoken priority] ${fullMustDo[0]!}`)]
      : fullMustDo.slice(0, 3),
  );

  // Latest reply wins: resolved threads are strictly reported under [02 Must Know] as settled context!
  const mustKnowItems = Object.freeze([
    tr(
      `종결된 스레드 ${resolvedThreads.length}건은 해결 완료됨 (최신 상태 기준 재오픈 불필요)`,
      `${resolvedThreads.length} resolved thread(s) are settled (latest thread state — no need to reopen)`,
    ),
    tr(
      `현재 승인 ${approvedDecisions.length}/${session.requiredReviewerIds.length || 1}명 완료 · 상태: ${session.status}`,
      `Approvals ${approvedDecisions.length}/${session.requiredReviewerIds.length || 1} complete · status: ${session.status}`,
    ),
  ]);

  const watchOutItems = Object.freeze([topRisk]);

  const openingMove =
    openThreads.length > 0
      ? tr(
          `"오늘 검수 싱크에서는 미해결 컷(${openTargetCutIds.slice(0, 2).join(", ")}) 통과 조건부터 3분 안에 먼저 확정하고 나머지 컷을 마감할게요."`,
          `"Let's lock the exact pass criteria for open cut(s) (${openTargetCutIds.slice(0, 2).join(", ")}) in the first 3 minutes, then close out the revision."`,
        )
      : tr(
          `"미해결 수정 요청은 모두 정리됐으니, 오늘 최종 승인 여부만 확정하고 체크포인트를 잠그시죠."`,
          `"All change requests are settled — let's confirm final sign-off and lock the release checkpoint."`,
        );

  const clipboardText = [
    `[30s Review Brief] ${headerLine}`,
    `- Context & Goal: ${contextAndGoal}`,
    `- Your Core Move: ${yourCoreMove}`,
    `- Top Risk: ${topRisk}`,
    "",
    "[01 Must Do]",
    ...mustDoItems.map((i) => `- [ ] ${i}`),
    "",
    "[02 Must Know]",
    ...mustKnowItems.map((i) => `- ${i}`),
    "",
    "[03 Watch Out]",
    ...watchOutItems.map((i) => `- ${i}`),
    "",
    "[04 Opening Move]",
    openingMove,
  ].join("\n");

  return Object.freeze({
    headerLine,
    walkIn15m,
    openActionCount: openThreads.length,
    settledCount: resolvedThreads.length,
    glanceCard: Object.freeze({ contextAndGoal, yourCoreMove, topRisk }),
    mustDoItems,
    mustKnowItems,
    watchOutItems,
    openingMove,
    openTargetCutIds,
    clipboardText,
  });
}
