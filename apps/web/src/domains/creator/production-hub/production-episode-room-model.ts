/**
 * 회차 룸(원고 뷰어 + 핀 코멘트 + 버전 비교 + 승인 게이트)의 순수 모델.
 *
 * 실제 프로젝트의 원고 이미지·댓글은 Studio 원고(ProjectGraph)와 고정 검수본이 권위다.
 * 이 모듈은 그 권위를 대신하지 않고, 샘플 프로젝트에서 같은 흐름을 체험할 수 있게
 * 예시 원고·핀·공정 버전을 만들며, 승인 게이트 계산만 공통으로 제공한다.
 */
import {
  evaluateReviewApproval,
  type ProductionProjectAggregate,
  type ProductionRoleType,
  type ReviewDecision,
  type ReviewLane,
} from "@toonstudio/contracts/production";

import {
  addStudioCommentReply,
  addStudioCommentThread,
  assignStudioCommentThread,
  createEmptyStudioCommentsDocument,
  resolveStudioCommentThread,
  setStudioCommentThreadDrawing,
  type StudioCommentActor,
  type StudioCommentsDocument,
  type StudioCommentThread,
} from "../review/comments";
import {
  commentsDocumentToManuscriptPins,
  countUnreadManuscriptPins,
  MANUSCRIPT_PIN_URGENT_PREFIX,
  manuscriptPinToCommentAnchor,
  type ManuscriptPinAssigneeOption,
} from "./manuscript-pin-feedback-model";
import { roleTypeLabel } from "./production-labels";
import { buildProcessCompareItems, type ProcessCompareItem } from "./process-compare-model";

import type { CreatorRoleLens } from "@/shared/lib/creator-role-contract";

/** 샘플 원고 페이지. 이미지는 브랜드 예시 아트이며 실제 작품 원고가 아니다. */
export const EPISODE_SAMPLE_PAGE = Object.freeze({
  pageId: "episode-12-page-03",
  imageSrc: "/brand/illustrated-20260928/canvas-noir.webp",
  alt: { ko: "12화 3페이지 흑백 원고 샘플: 비 오는 밤, 코트를 입은 해온", en: "Sample page 3 of episode 12 — Haeon in a coat on a rainy night" },
});

const SAMPLE_COMPARE_ART = Object.freeze({
  storyboard: "/brand/illustrated-20260928/storyboard.webp",
  lineArt: "/brand/illustrated-20260928/canvas-noir.webp",
  color: "/brand/illustrated-20260928/project-crimson.webp",
});

const HOUR_MS = 3_600_000;

const LENS_ROLE: Readonly<Record<CreatorRoleLens, ProductionRoleType>> = Object.freeze({
  story: "story-lead",
  art: "art-lead",
  producer: "producer",
});

/** 선택한 역할 관점에 해당하는 참여자. 샘플에서 "나"로 행동할 사람이다. */
export function episodeRoomActorForLens(
  aggregate: ProductionProjectAggregate,
  lens: CreatorRoleLens,
): { readonly assignmentId: string; readonly actor: StudioCommentActor } | null {
  const assignment = aggregate.assignments.find((entry) => entry.status === "active" && entry.roleType === LENS_ROLE[lens]);
  if (!assignment) return null;
  const party = aggregate.parties.find((entry) => entry.id === assignment.partyId);
  return {
    assignmentId: assignment.id,
    actor: { id: assignment.id, displayName: party?.publicDisplayName ?? assignment.id },
  };
}

const LENS_LANE: Readonly<Record<CreatorRoleLens, ReviewLane>> = Object.freeze({
  story: "narrative",
  art: "visual-direction",
  producer: "production",
});

export interface EpisodeApprover {
  readonly assignmentId: string;
  readonly actor: StudioCommentActor;
  readonly lane: ReviewLane;
}

/**
 * 이 회차에서 "내가" 승인할 검수 항목.
 * - 샘플: 선택한 역할 관점의 참여자로 행동한다.
 * - 실제 프로젝트: 로그인 사용자와 연결된 참여 배정만 사용하며, 그 배정이 승인 자격을 가진 항목을 고른다.
 *   다른 사람 이름으로 결정을 기록하지 않는다.
 */
export function resolveEpisodeApprover(
  aggregate: ProductionProjectAggregate,
  episodeId: string,
  options: { readonly isDemo: boolean; readonly roleLens: CreatorRoleLens; readonly viewerAssignmentId: string | null },
): EpisodeApprover | null {
  if (options.isDemo) {
    const actor = episodeRoomActorForLens(aggregate, options.roleLens);
    return actor ? { ...actor, lane: LENS_LANE[options.roleLens] } : null;
  }
  const viewerAssignmentId = options.viewerAssignmentId;
  if (!viewerAssignmentId) return null;
  const policy = aggregate.reviewPolicies.find((entry) => entry.scope.id === episodeId);
  const lane = policy?.lanes.find((entry) => entry.eligibleAssignmentIds.includes(viewerAssignmentId))?.lane;
  if (!lane) return null;
  const assignment = aggregate.assignments.find((entry) => entry.id === viewerAssignmentId);
  const party = assignment ? aggregate.parties.find((entry) => entry.id === assignment.partyId) : undefined;
  return { assignmentId: viewerAssignmentId, actor: { id: viewerAssignmentId, displayName: party?.publicDisplayName ?? viewerAssignmentId }, lane };
}

function actorByRole(aggregate: ProductionProjectAggregate, role: ProductionRoleType, fallback: string): StudioCommentActor {
  const assignment = aggregate.assignments.find((entry) => entry.roleType === role);
  const party = assignment ? aggregate.parties.find((entry) => entry.id === assignment.partyId) : undefined;
  return { id: assignment?.id ?? `sample-${role}`, displayName: party?.publicDisplayName ?? fallback };
}

/**
 * 샘플 원고의 핀 코멘트. Studio 댓글 문서와 같은 형식으로 만들어
 * 해결·다시 열기·답글이 실제 댓글 모델 규칙을 그대로 따른다.
 */
export function createEpisodeSampleComments(aggregate: ProductionProjectAggregate, now: Date): StudioCommentsDocument {
  const story = actorByRole(aggregate, "story-lead", "스토리 작가");
  const storyboard = actorByRole(aggregate, "storyboard-artist", "콘티 작가");
  const art = actorByRole(aggregate, "art-lead", "그림 작가");
  const at = (hoursAgo: number) => new Date(now.getTime() - hoursAgo * HOUR_MS);
  const pageId = EPISODE_SAMPLE_PAGE.pageId;
  let document = createEmptyStudioCommentsDocument();
  document = addStudioCommentThread(document, {
    id: "comment_sample-envelope",
    anchor: manuscriptPinToCommentAnchor({ x: 0.64, y: 0.72 }, pageId),
    author: story,
    body: `${MANUSCRIPT_PIN_URGENT_PREFIX}코트 안쪽 봉투 문양이 이 컷에서 읽혀요. 마지막 컷 전까지는 문양이 보이지 않게 가려 주세요.`,
  }, at(5));
  document = addStudioCommentReply(document, "comment_sample-envelope", {
    id: "reply_sample-envelope",
    author: art,
    body: "코트 깃 그림자를 늘려서 가리는 방향으로 수정할게요.",
  }, at(4));
  document = assignStudioCommentThread(document, "comment_sample-envelope", art, at(4));
  // 봉투 문양 위치를 말 대신 그림으로 표시한 예시 (핀 그리기 주석).
  document = setStudioCommentThreadDrawing(document, "comment_sample-envelope", {
    strokes: [{
      points: [
        { x: 0.52, y: 0.6 },
        { x: 0.76, y: 0.6 },
        { x: 0.76, y: 0.84 },
        { x: 0.52, y: 0.84 },
        { x: 0.52, y: 0.6 },
      ],
      color: "#e5484d",
      width: 0.005,
    }],
  }, at(4));
  document = addStudioCommentThread(document, {
    id: "comment_sample-rain",
    anchor: manuscriptPinToCommentAnchor({ x: 0.2, y: 0.28 }, pageId),
    author: storyboard,
    body: "빗줄기 방향이 앞 컷과 반대예요. 왼쪽 위에서 오른쪽 아래로 맞춰 주세요.",
  }, at(3));
  document = addStudioCommentThread(document, {
    id: "comment_sample-eyes",
    anchor: manuscriptPinToCommentAnchor({ x: 0.55, y: 0.4 }, pageId),
    author: story,
    body: "눈빛이 조금 더 지쳐 보이면 좋겠어요. 12화 감정선은 경계 → 안도 → 의심이에요.",
  }, at(8));
  document = resolveStudioCommentThread(document, "comment_sample-eyes", art, at(2));
  return document;
}

/**
 * 핀 반영 담당으로 고를 수 있는 사람: 이 프로젝트의 활성 참여 배정.
 * 댓글 작성자·해결자와 같은 식별자(배정 ID)를 써서 "내 담당" 필터가 맞게 동작한다.
 */
export function episodeRoomAssigneeOptions(
  aggregate: ProductionProjectAggregate,
  localize: (ko: string, en: string) => string,
): ManuscriptPinAssigneeOption[] {
  return aggregate.assignments
    .filter((assignment) => assignment.status === "active")
    .map((assignment) => ({
      id: assignment.id,
      displayName: aggregate.parties.find((party) => party.id === assignment.partyId)?.publicDisplayName ?? assignment.id,
      detail: roleTypeLabel(assignment.roleType, localize),
    }));
}

/** 필수 수정(긴급 표시)으로 남은 미해결 핀 수. 승인 게이트의 잠금 조건이다. */
export function countOpenUrgentPins(document: StudioCommentsDocument, pageId: string): number {
  return commentsDocumentToManuscriptPins(document, pageId).filter((pin) => pin.status === "urgent").length;
}

export function countOpenPins(document: StudioCommentsDocument, pageId: string): number {
  return commentsDocumentToManuscriptPins(document, pageId).filter((pin) => pin.status !== "resolved").length;
}

/** 현재 사용자 기준 미읽음 핀 수. 사용자 ID가 없으면 0이다. */
export function countUnreadPins(document: StudioCommentsDocument, pageId: string, currentActorId: string | null): number {
  return countUnreadManuscriptPins(commentsDocumentToManuscriptPins(document, pageId), currentActorId);
}

function isOpenCompareThread(thread: StudioCommentThread): boolean {
  return thread.anchor.type === "compare-image" && !thread.resolved;
}

function isUrgentThread(thread: StudioCommentThread): boolean {
  return !thread.resolved && thread.body.startsWith(MANUSCRIPT_PIN_URGENT_PREFIX);
}

/**
 * 비교 검수 집계 — 원고 페이지 핀 집계와 분리한다.
 * 원고 집계(commentsDocumentToManuscriptPins)는 point 앵커만 세므로
 * 비교 핀을 세지 않고, 비교 집계는 소스 쌍을 유지한다.
 */
export function countOpenComparePins(document: StudioCommentsDocument): number {
  return document.threads.filter(isOpenCompareThread).length;
}

export function countOpenUrgentComparePins(document: StudioCommentsDocument): number {
  return document.threads.filter((thread) => isOpenCompareThread(thread) && isUrgentThread(thread)).length;
}

/** 미해결 긴급 비교 핀이 걸린 소스 풀 항목 id — 첫 등장 순서, 중복 제거. */
export function urgentComparePinPoolItemIds(document: StudioCommentsDocument): readonly string[] {
  const ids: string[] = [];
  const seen = new Set<string>();
  for (const thread of document.threads) {
    if (!isOpenCompareThread(thread) || !isUrgentThread(thread)) continue;
    if (thread.anchor.type !== "compare-image") continue;
    if (seen.has(thread.anchor.poolItemId)) continue;
    seen.add(thread.anchor.poolItemId);
    ids.push(thread.anchor.poolItemId);
  }
  return Object.freeze(ids);
}

/** 샘플 공정 버전: 같은 컷을 콘티 → 선화·명암 → 채색 순서로 비교한다(예시 아트). */
export function createEpisodeSampleCompareItems(now: Date, labels: {
  readonly storyboard: string;
  readonly lineArt: string;
  readonly color: string;
}): ProcessCompareItem[] {
  const iso = (hoursAgo: number) => new Date(now.getTime() - hoursAgo * HOUR_MS).toISOString();
  const images: Readonly<Record<string, string>> = {
    "storyboard::storyboard-v1": SAMPLE_COMPARE_ART.storyboard,
    "line-art::line-art-v1": SAMPLE_COMPARE_ART.storyboard,
    "line-art::line-art-v2": SAMPLE_COMPARE_ART.lineArt,
    "color::color-v1": SAMPLE_COMPARE_ART.color,
  };
  return buildProcessCompareItems(
    [
      { id: "storyboard", label: labels.storyboard, kind: "image", revisions: [{ id: "storyboard-v1", createdAt: iso(72) }] },
      { id: "line-art", label: labels.lineArt, kind: "image", revisions: [{ id: "line-art-v1", createdAt: iso(40) }, { id: "line-art-v2", createdAt: iso(20) }] },
      { id: "color", label: labels.color, kind: "image", revisions: [{ id: "color-v1", createdAt: iso(6) }] },
    ],
    (processId, revisionId) => images[`${processId}::${revisionId}`] ?? null,
  );
}

export interface EpisodeApprovalLane {
  readonly lane: ReviewLane;
  readonly approved: boolean;
  readonly approvals: number;
  readonly requiredApprovals: number;
  readonly blocksPublication: boolean;
  readonly changeRequested: boolean;
}

export interface EpisodeApprovalGate {
  readonly policyId: string | null;
  readonly lanes: readonly EpisodeApprovalLane[];
  readonly approved: boolean;
  readonly blockingLaneCount: number;
}

/** 회차 내 명시적 재제출(resubmit-prev:)이 일어난 최신 현재 제출본을 찾는다. */
function findLatestResubmittedSubmissionInEpisode(aggregate: ProductionProjectAggregate, episodeId: string) {
  const submissionById = new Map(
    aggregate.submissions.map((entry, index) => [entry.id, { entry, index }] as const),
  );
  let latest: (typeof aggregate.submissions)[number] | null = null;
  let latestMs = -Infinity;
  for (const deliverable of aggregate.deliverables) {
    const inEpisode = deliverable.scope.id === episodeId
      || deliverable.scope.ancestors.some((ancestor) => ancestor.id === episodeId);
    if (!inEpisode || !deliverable.currentSubmissionId) continue;
    const found = submissionById.get(deliverable.currentSubmissionId);
    if (!found || found.entry.status === "superseded") continue;
    const currentSub = found.entry;
    if (!currentSub.evidenceRefs.some((ref) => ref.startsWith("resubmit-prev:"))) continue;
    const submittedMs = Date.parse(currentSub.submittedAt);
    const rank = Number.isFinite(submittedMs) ? submittedMs : found.index;
    if (!latest || rank >= latestMs) {
      latest = currentSub;
      latestMs = rank;
    }
  }
  return latest;
}

/** 회차 룸에서 새 레인 승인을 기록할 때 사용할 현재 활성 검수 라운드 ID. */
export function resolveEpisodeActiveReviewRoundId(aggregate: ProductionProjectAggregate, episodeId: string): string {
  const latestResubmitted = findLatestResubmittedSubmissionInEpisode(aggregate, episodeId);
  if (latestResubmitted) return latestResubmitted.id;
  const policy = aggregate.reviewPolicies.find((entry) => entry.scope.id === episodeId) ?? null;
  if (policy) {
    const existing = aggregate.reviewDecisions.find((entry) => policy.lanes.some((candidate) => candidate.lane === entry.lane));
    if (existing) return existing.reviewRoundId;
  }
  return `${episodeId}-round-1`;
}

export interface DecisionRevisionContext {
  readonly isSuperseded: boolean;
  readonly revisionNumber: number | null;
  readonly currentRevisionNumber: number | null;
}

/** 결정 기록(Decision Log)에서 구버전 제출본 결정과 현재 최신본 결정을 구분한다. */
export function describeDecisionRevisionContext(
  aggregate: ProductionProjectAggregate,
  decision: ReviewDecision,
): DecisionRevisionContext {
  const submissionById = new Map(aggregate.submissions.map((entry) => [entry.id, entry]));
  const matchedSub = submissionById.get(decision.reviewRoundId);
  if (matchedSub) {
    const deliverable = aggregate.deliverables.find((entry) => entry.id === matchedSub.deliverableId);
    const currentSub = deliverable?.currentSubmissionId ? submissionById.get(deliverable.currentSubmissionId) ?? null : null;
    const isCurrent = matchedSub.status !== "superseded" && deliverable?.currentSubmissionId === matchedSub.id;
    return {
      isSuperseded: !isCurrent,
      revisionNumber: matchedSub.revisionRef.revision,
      currentRevisionNumber: currentSub?.revisionRef.revision ?? null,
    };
  }
  for (const scope of decision.evidenceScopeRefs) {
    const epId = scope.kind === "episode" ? scope.id : scope.ancestors.find((a) => a.kind === "episode")?.id ?? null;
    if (!epId) continue;
    const latestResubmitted = findLatestResubmittedSubmissionInEpisode(aggregate, epId);
    if (!latestResubmitted) continue;
    const createdMs = Date.parse(decision.createdAt);
    const resubmittedMs = Date.parse(latestResubmitted.submittedAt);
    if (
      decision.reviewRoundId === "thumbnail-round-1"
      || decision.reviewRoundId === `${epId}-round-1`
      || (Number.isFinite(createdMs) && Number.isFinite(resubmittedMs) && createdMs < resubmittedMs)
    ) {
      return {
        isSuperseded: true,
        revisionNumber: 1,
        currentRevisionNumber: latestResubmitted.revisionRef.revision,
      };
    }
  }
  return { isSuperseded: false, revisionNumber: null, currentRevisionNumber: null };
}

/** 이 회차 검수 정책의 역할별 승인 상태. 정책이 없으면 빈 게이트를 돌려준다. */
export function deriveEpisodeApprovalGate(aggregate: ProductionProjectAggregate, episodeId: string): EpisodeApprovalGate {
  const policy = aggregate.reviewPolicies.find((entry) => entry.scope.id === episodeId) ?? null;
  if (!policy) return { policyId: null, lanes: [], approved: false, blockingLaneCount: 0 };
  const laneIds = new Set(policy.lanes.map((lane) => lane.lane));
  const deliverableById = new Map(aggregate.deliverables.map((entry) => [entry.id, entry]));
  const submissionById = new Map(aggregate.submissions.map((entry) => [entry.id, entry]));
  const latestResubmitted = findLatestResubmittedSubmissionInEpisode(aggregate, episodeId);
  const latestResubmittedAtMs = latestResubmitted ? Date.parse(latestResubmitted.submittedAt) : -Infinity;
  const decisions = aggregate.reviewDecisions.filter((decision) => {
    if (!laneIds.has(decision.lane)) return false;
    const inEpisode = decision.evidenceScopeRefs.some(
      (scope) => scope.id === episodeId || scope.ancestors.some((ancestor) => ancestor.id === episodeId),
    );
    if (!inEpisode) return false;
    const matchedSub = submissionById.get(decision.reviewRoundId);
    if (matchedSub) {
      const deliverable = deliverableById.get(matchedSub.deliverableId);
      return matchedSub.status !== "superseded" && deliverable?.currentSubmissionId === matchedSub.id;
    }
    if (latestResubmitted) {
      if (decision.reviewRoundId === "thumbnail-round-1" || decision.reviewRoundId === `${episodeId}-round-1`) {
        return false;
      }
      const createdMs = Date.parse(decision.createdAt);
      if (Number.isFinite(latestResubmittedAtMs) && Number.isFinite(createdMs) && createdMs < latestResubmittedAtMs) {
        return false;
      }
    }
    return true;
  });
  const evaluation = evaluateReviewApproval(policy, decisions);
  const lanes = evaluation.laneResults.map((result) => ({
    lane: result.lane,
    approved: result.approved,
    approvals: result.approvals,
    requiredApprovals: result.requiredApprovals,
    blocksPublication: policy.lanes.find((lane) => lane.lane === result.lane)?.blocksPublication ?? false,
    changeRequested: result.changeRequestedByAssignmentIds.length > 0 || result.vetoedByAssignmentIds.length > 0,
  }));
  return {
    policyId: policy.id,
    lanes,
    approved: evaluation.approved,
    blockingLaneCount: evaluation.blockingLanes.length,
  };
}
