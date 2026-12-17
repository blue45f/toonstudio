/**
 * StudioCommentsPanel 표시 헬퍼 — 날짜·우선순위·행위자 관계 라벨,
 * 앵커 라벨처럼 패널 본문과 분리 가능한 순수 표시 로직만 모은다.
 * (2026-10-03 파일 크기 래칫 해소로 StudioCommentsPanel에서 추출 — 동작 변경 없음.)
 */

import {
  studioCommentActorsRepresentSamePerson,
  studioCommentThreadAssignedToActor,
  studioCommentThreadMentionsActor,
} from "./comment-inbox-filter";
import {
  canonicalStudioCommentAnchorKey,
  studioCommentAnchorsEqual,
  type StudioCommentActor,
  type StudioCommentAnchor,
  type StudioCommentThread,
} from "./comments";
import type { StudioReviewTaskPriority } from "./review-task-compiler";

export interface StudioCommentAnchorOption {
  anchor: StudioCommentAnchor;
  label: string;
}

export type CurrentActorRelation = "mentioned" | "assigned" | "authored" | "participated" | null;

export interface CommentMessageTarget {
  threadId: string;
  replyId?: string;
}

const DATE_FORMATTER = new Intl.DateTimeFormat("ko-KR", {
  year: "numeric",
  month: "short",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

export function formatDate(value: string): string {
  const time = Date.parse(value);
  return Number.isFinite(time) ? DATE_FORMATTER.format(time) : value;
}

export function reviewTaskPriorityClass(priority: StudioReviewTaskPriority): string {
  if (priority === "urgent") return "border-bad/40 bg-bad/10 text-bad";
  if (priority === "high") return "border-warn/40 bg-warn/10 text-warn";
  if (priority === "low") return "border-line bg-raised text-fg-3";
  return "border-cool/35 bg-cool/10 text-cool";
}

export function actorInitial(actor: StudioCommentActor): string {
  return Array.from(actor.displayName.trim())[0] ?? "?";
}

export function studioCommentCurrentActorRelationLabel(
  relation: CurrentActorRelation
): string | null {
  if (relation === "mentioned") return "나를 멘션";
  if (relation === "assigned") return "내 담당";
  if (relation === "authored") return "내 댓글";
  if (relation === "participated") return "내가 참여";
  return null;
}

export function isStudioCommentTextEntryTarget(target: EventTarget | null): boolean {
  return target instanceof HTMLElement
    && (target.matches("input, textarea, select") || target.isContentEditable);
}

export function messageTargetsEqual(
  left: CommentMessageTarget | null,
  right: CommentMessageTarget
): boolean {
  return left?.threadId === right.threadId && left.replyId === right.replyId;
}

export function shortId(value: string): string {
  return value.length <= 12 ? value : `${value.slice(0, 5)}…${value.slice(-4)}`;
}

export function fallbackAnchorLabel(anchor: StudioCommentAnchor): string {
  if (anchor.type === "page") return `페이지 · ${shortId(anchor.pageId)}`;
  if (anchor.type === "frame") return `컷 · ${shortId(anchor.frameId)}`;
  if (anchor.type === "point") return `위치 · ${Math.round(anchor.x * 100)}%, ${Math.round(anchor.y * 100)}%`;
  if (anchor.type === "region") return `영역 · ${Math.round(anchor.x * 100)}%, ${Math.round(anchor.y * 100)}%`;
  if (anchor.type === "pdf-page") {
    return anchor.x !== undefined && anchor.y !== undefined
      ? `PDF 위치 · 원본 ${anchor.sourcePageIndex + 1}페이지 ${Math.round(anchor.x * 100)}%, ${Math.round(anchor.y * 100)}%`
      : `PDF 페이지 · 원본 ${anchor.sourcePageIndex + 1}페이지`;
  }
  if (anchor.type === "compare-image") return "비교 이미지";
  return `요소 · ${shortId(anchor.elementId)}`;
}

export function getAnchorLabel(
  anchor: StudioCommentAnchor,
  options: readonly StudioCommentAnchorOption[]
): string {
  return options.find((option) => studioCommentAnchorsEqual(option.anchor, anchor))?.label
    ?? fallbackAnchorLabel(anchor);
}

export type CommentFilter = "current" | "all" | "mine" | "unread" | "assigned" | "mentioned" | "open" | "resolved" | "internal" | "external";
export type CommentSort = "recent" | "oldest" | "location";


export const COMMENT_FILTERS: readonly { value: CommentFilter; label: string }[] = [
  { value: "current", label: "현재 위치" },
  { value: "all", label: "전체" },
  { value: "mine", label: "나와 관련" },
  { value: "unread", label: "읽지 않음" },
  { value: "assigned", label: "내 담당" },
  { value: "mentioned", label: "나를 멘션" },
  { value: "open", label: "열림" },
  { value: "resolved", label: "해결됨" },
  { value: "internal", label: "내부" },
  { value: "external", label: "외부" },
];

export const COMMENT_SORTS: readonly { value: CommentSort; label: string }[] = [
  { value: "recent", label: "최근 활동순" },
  { value: "oldest", label: "오래된 활동순" },
  { value: "location", label: "위치순" },
];

export function uniqueStudioCommentAnchorOptions(
  options: readonly StudioCommentAnchorOption[]
): StudioCommentAnchorOption[] {
  const seenAnchorKeys = new Set<string>();
  const uniqueOptions: StudioCommentAnchorOption[] = [];
  for (const option of options) {
    const anchorKey = canonicalStudioCommentAnchorKey(option.anchor);
    if (seenAnchorKeys.has(anchorKey)) continue;
    seenAnchorKeys.add(anchorKey);
    uniqueOptions.push(option);
  }
  return uniqueOptions;
}

export function studioCommentThreadCurrentActorRelation(
  thread: StudioCommentThread,
  currentActor: StudioCommentActor
): CurrentActorRelation {
  if (studioCommentThreadMentionsActor(thread, currentActor)) return "mentioned";
  if (studioCommentThreadAssignedToActor(thread, currentActor)) return "assigned";
  if (studioCommentActorsRepresentSamePerson(thread.author, currentActor)) return "authored";
  if (
    thread.replies.some((reply) =>
      studioCommentActorsRepresentSamePerson(reply.author, currentActor)
    )
  ) {
    return "participated";
  }
  return null;
}
