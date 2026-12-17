/**
 * 댓글 공개 범위(내부/외부)와 대상 버전·컷 고정 헬퍼.
 *
 * 공개 범위가 없는 기존 댓글은 내부로 본다. 게스트 검토자에게는 외부
 * 댓글만 보여 주고, 내부 댓글은 목록에서 아예 빼서 존재도 드러내지 않는다.
 */
import {
  StudioCommentThreadSchema,
  type StudioCommentTarget,
  type StudioCommentThread,
  type StudioCommentsDocument,
  type StudioCommentVisibility,
} from "./comments";

export type CommentViewerLane = "team" | "guest";

export function studioCommentThreadVisibility(
  thread: Pick<StudioCommentThread, "visibility">,
): StudioCommentVisibility {
  return thread.visibility ?? "internal";
}

export function visibleStudioCommentThreads(
  threads: readonly StudioCommentThread[],
  lane: CommentViewerLane,
): readonly StudioCommentThread[] {
  if (lane === "team") return threads;
  return threads.filter(
    (thread) => studioCommentThreadVisibility(thread) === "external",
  );
}

export function studioCommentTargetLabel(
  target: StudioCommentTarget | undefined,
): string | null {
  if (!target) return null;
  const parts: string[] = [];
  if (target.versionId) parts.push(`버전 ${target.versionId}`);
  if (target.episodeId) parts.push(`회차 ${target.episodeId}`);
  if (target.cutId) parts.push(`컷 ${target.cutId}`);
  return parts.length > 0 ? parts.join(" · ") : null;
}

export interface StudioCommentTargetGroup {
  readonly key: string;
  readonly label: string;
  readonly threads: readonly StudioCommentThread[];
}

/** 대상 버전·컷별로 묶는다. 대상이 없는 댓글은 마지막 묶음으로 간다. */
export function groupStudioCommentThreadsByTarget(
  threads: readonly StudioCommentThread[],
): readonly StudioCommentTargetGroup[] {
  const groups = new Map<string, StudioCommentThread[]>();
  for (const thread of threads) {
    const label = studioCommentTargetLabel(thread.target) ?? "대상 미지정";
    const list = groups.get(label) ?? [];
    list.push(thread);
    groups.set(label, list);
  }
  return [...groups.entries()]
    .sort(([a], [b]) =>
      a === "대상 미지정" ? 1 : b === "대상 미지정" ? -1 : a.localeCompare(b),
    )
    .map(([label, list]) =>
      Object.freeze({ key: label, label, threads: Object.freeze(list) }),
    );
}

function replaceThread(
  document: StudioCommentsDocument,
  threadId: string,
  patch: Partial<StudioCommentThread>,
  now: Date,
): StudioCommentsDocument {
  const index = document.threads.findIndex((thread) => thread.id === threadId);
  if (index < 0) return document;
  const current = document.threads[index];
  if (!current) return document;
  const threads = document.threads.slice();
  threads[index] = StudioCommentThreadSchema.parse({
    ...current,
    ...patch,
    updatedAt: now.toISOString(),
  });
  return { ...document, threads };
}

export function setStudioCommentThreadVisibility(
  document: StudioCommentsDocument,
  threadId: string,
  visibility: StudioCommentVisibility,
  now = new Date(),
): StudioCommentsDocument {
  const current = document.threads.find((thread) => thread.id === threadId);
  if (!current || studioCommentThreadVisibility(current) === visibility) {
    return document;
  }
  return replaceThread(document, threadId, { visibility }, now);
}

export function setStudioCommentThreadTarget(
  document: StudioCommentsDocument,
  threadId: string,
  target: StudioCommentTarget | null,
  now = new Date(),
): StudioCommentsDocument {
  const current = document.threads.find((thread) => thread.id === threadId);
  if (!current) return document;
  if (target === null) {
    const { target: _target, ...rest } = current;
    const threads = document.threads.map((thread) =>
      thread.id === threadId
        ? StudioCommentThreadSchema.parse({
            ...rest,
            updatedAt: now.toISOString(),
          })
        : thread,
    );
    return { ...document, threads };
  }
  return replaceThread(document, threadId, { target }, now);
}
