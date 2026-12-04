import { useCallback, useMemo } from "react";

import {
  addStudioCommentReply,
  addStudioCommentThread,
  assignStudioCommentThread,
  createStudioCommentMessageId,
  removeStudioCommentThread,
  reopenStudioCommentThread,
  resolveStudioCommentThread,
  type StudioCommentActor,
  type StudioCommentsDocument,
} from "../studio-comments";

import { ManuscriptPinFeedback } from "./ManuscriptPinFeedback";
import {
  commentsDocumentToManuscriptPins,
  findThreadIdForPin,
  MANUSCRIPT_PIN_URGENT_PREFIX,
  manuscriptPinToCommentAnchor,
  stripManuscriptPinUrgentPrefix,
  type ManuscriptPinAssigneeOption,
  type ManuscriptPinFeedbackPin,
} from "./manuscript-pin-feedback-model";
import { resolveMentionActors } from "./manuscript-pin-mention-autocomplete";
import type { EpisodeStageId } from "./production-project-surfaces";

export interface ManuscriptPinFeedbackBridgeProps {
  readonly imageSrc?: string | null;
  readonly imageAlt?: string;
  readonly pageId: string;
  readonly document: StudioCommentsDocument;
  readonly onChange: (document: StudioCommentsDocument) => void;
  readonly currentActor: StudioCommentActor;
  /** 핀 담당자로 고를 수 있는 사람(예: 프로젝트 참여자). */
  readonly assigneeOptions?: readonly ManuscriptPinAssigneeOption[];
  /** 피드백이 속한 회차 단계. 패킷 평가의 채널 정책을 정한다 (기본 pin-first). */
  readonly stageId?: EpisodeStageId;
}

/**
 * StudioCommentsDocument ↔ 핀 피드백 브리지.
 * 기존 StudioCommentsPanel과 같은 문서를 공유하므로 핀↔댓글 스레드가 양방향 연결된다.
 */
export function ManuscriptPinFeedbackBridge({
  imageSrc,
  imageAlt,
  pageId,
  document,
  onChange,
  currentActor,
  assigneeOptions = [],
  stageId,
}: ManuscriptPinFeedbackBridgeProps) {
  const pins = useMemo<ManuscriptPinFeedbackPin[]>(() => {
    const base = commentsDocumentToManuscriptPins(document, pageId);
    const byThreadId = new Map(document.threads.map((thread) => [thread.id, thread]));
    return base.map((pin) => {
      const thread = pin.threadId ? byThreadId.get(pin.threadId) : undefined;
      return {
        ...pin,
        body: stripManuscriptPinUrgentPrefix(thread?.body ?? ""),
        mentions: (thread?.mentions ?? []).map((mention) => mention.displayName),
        drawing: thread?.drawing ?? null,
        replies: (thread?.replies ?? []).map((reply) => ({
          authorName: reply.author.displayName,
          body: reply.body,
          createdAt: reply.updatedAt,
        })),
      };
    });
  }, [document, pageId]);

  const handleAddPin = useCallback(
    (input: { x: number; y: number; body: string; urgent: boolean }) => {
      const now = new Date();
      const threadId = createStudioCommentMessageId("comment");
      const mentions = resolveMentionActors(input.body, assigneeOptions);
      const next = addStudioCommentThread(
        document,
        {
          id: threadId,
          anchor: manuscriptPinToCommentAnchor(input, pageId),
          author: currentActor,
          body: input.urgent ? `${MANUSCRIPT_PIN_URGENT_PREFIX}${input.body}` : input.body,
          mentions,
        },
        now,
      );
      onChange(next);
    },
    [document, pageId, currentActor, onChange, assigneeOptions],
  );

  const handleAddReply = useCallback(
    (pinId: string, body: string) => {
      const threadId = findThreadIdForPin(document, pageId, pinId);
      if (!threadId) return;
      const mentions = resolveMentionActors(body, assigneeOptions);
      const next = addStudioCommentReply(
        document,
        threadId,
        {
          id: createStudioCommentMessageId("reply"),
          author: currentActor,
          body,
          mentions,
        },
        new Date(),
      );
      onChange(next);
    },
    [document, pageId, currentActor, onChange, assigneeOptions],
  );

  const handleToggleResolve = useCallback(
    (pinId: string) => {
      const threadId = findThreadIdForPin(document, pageId, pinId);
      if (!threadId) return;
      const thread = document.threads.find((candidate) => candidate.id === threadId);
      if (!thread) return;
      const next = thread.resolved
        ? reopenStudioCommentThread(document, thread.id, new Date())
        : resolveStudioCommentThread(document, thread.id, currentActor, new Date());
      onChange(next);
    },
    [document, pageId, currentActor, onChange],
  );

  /** 담당 지정·해제. 목록에 없는 사람으로는 지정하지 않는다. */
  const handleAssign = useCallback(
    (pinId: string, assigneeId: string | null) => {
      const threadId = findThreadIdForPin(document, pageId, pinId);
      if (!threadId) return;
      const option = assigneeId ? assigneeOptions.find((candidate) => candidate.id === assigneeId) : undefined;
      if (assigneeId && !option) return;
      const assignee = option ? { id: option.id, displayName: option.displayName } : null;
      onChange(assignStudioCommentThread(document, threadId, assignee, new Date()));
    },
    [document, pageId, assigneeOptions, onChange],
  );

  /** 핀 삭제 (작성자 본인만 — UI에서 canDelete로 제한) */
  const handleDeletePin = useCallback(
    (pinId: string) => {
      const threadId = findThreadIdForPin(document, pageId, pinId);
      if (!threadId) return;
      onChange(removeStudioCommentThread(document, threadId));
    },
    [document, pageId, onChange],
  );

  return (
    <ManuscriptPinFeedback
      imageSrc={imageSrc}
      imageAlt={imageAlt}
      pageId={pageId}
      pins={pins}
      currentActorId={currentActor.id ?? null}
      currentActorName={currentActor.displayName}
      onAddPin={handleAddPin}
      onAddReply={handleAddReply}
      onToggleResolve={handleToggleResolve}
      onDeletePin={handleDeletePin}
      assigneeOptions={assigneeOptions}
      onAssign={assigneeOptions.length ? handleAssign : undefined}
      stageId={stageId}
    />
  );
}
