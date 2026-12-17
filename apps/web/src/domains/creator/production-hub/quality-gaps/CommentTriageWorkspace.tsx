/**
 * 댓글 트리아지 작업 공간 — 품질 도구 패널 안에서 실제로 쓰는 검수 흐름.
 *
 * 댓글을 심각도와 함께 등록하고, 수락·보류·반려, 해결 표시, 다른 사람의
 * 검증까지 한 화면에서 처리한다. 상태는 이 기기에만 저장되며 팀원에게는
 * 보이지 않는다. 그 범위를 헤더 아래에 상시 표기한다.
 */
import { useEffect, useMemo, useRef, useState } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import {
  COMMENT_SEVERITIES,
  COMMENT_SEVERITY_LABELS,
  COMMENT_TRIAGE_STATUS_LABELS,
  createCommentTriageItem,
  isCommentBlocking,
  isCommentClosed,
  markCommentResolved,
  rejectCommentVerification,
  setCommentSeverity,
  sortCommentTriageItems,
  summarizeCommentTriage,
  triageComment,
  verifyCommentResolution,
  type CommentSeverity,
  type CommentTriageItem,
  type CommentTriageResult,
  type CommentTriageStatus,
} from "./comment-triage-model";
import {
  addCommentTriageItem,
  removeCommentTriageItem,
  replaceCommentTriageItem,
  type QualityToolsState,
} from "./quality-tools-state-model";

const ACTORS = [
  { id: "creator", ko: "제작자", en: "Creator" },
  { id: "reviewer", ko: "검수자", en: "Reviewer" },
] as const;

/** 한 번에 그리는 댓글 수. 나머지는 더보기로 펼친다. */
const PAGE_SIZE = 50;

const buttonClass =
  "min-h-11 rounded-lg border border-line px-3 text-xs font-medium text-fg [word-break:keep-all] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-50";
const selectClass =
  "min-h-11 rounded-lg border border-line bg-card px-2 text-sm text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-50";

function nowIso(): string {
  return new Date().toISOString();
}

/**
 * 댓글 id. 같은 밀리초에 여러 건을 등록해도 겹치지 않게 randomUUID를 쓰고,
 * 쓸 수 없는 환경(비보안 컨텍스트 등)에서는 시각+난수로 폴백한다.
 */
function createCommentId(): string {
  try {
    const cryptoApi = globalThis.crypto;
    if (cryptoApi && typeof cryptoApi.randomUUID === "function") {
      return `comment-${cryptoApi.randomUUID()}`;
    }
  } catch {
    // 폴백으로 내려간다.
  }
  return `comment-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

function formatCreatedAt(value: string, locale: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat(locale, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
}

/** 렌더 뒤에 옮길 포커스. 삭제·더보기로 지금 포커스한 요소가 사라질 때 쓴다. */
type PendingFocus =
  | { readonly kind: "item-delete"; readonly itemId: string }
  | { readonly kind: "after-delete"; readonly deletedId: string; readonly targetId: string | null };

export interface CommentTriageWorkspaceProps {
  readonly state: QualityToolsState;
  readonly onStateChange: (next: QualityToolsState) => void;
}

export function CommentTriageWorkspace({ state, onStateChange }: CommentTriageWorkspaceProps) {
  const bt = useBilingual("CommentTriageWorkspace");
  const [actorId, setActorId] = useState<string>("creator");
  const [severity, setSeverity] = useState<CommentSeverity>("fix-required");
  const [title, setTitle] = useState("");
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const [pendingFocus, setPendingFocus] = useState<PendingFocus | null>(null);

  const addButtonRef = useRef<HTMLButtonElement | null>(null);
  const confirmDeleteRef = useRef<HTMLButtonElement | null>(null);
  const deleteButtonRefs = useRef(new Map<string, HTMLButtonElement>());

  const items = useMemo(
    () => sortCommentTriageItems(state.commentTriageItems),
    [state.commentTriageItems],
  );
  const summary = useMemo(
    () => summarizeCommentTriage(state.commentTriageItems),
    [state.commentTriageItems],
  );
  const visibleItems = items.slice(0, visibleCount);
  const remainingCount = items.length - visibleItems.length;

  // 삭제 확인이 열리면 확인 버튼으로 포커스를 옮긴다.
  useEffect(() => {
    if (confirmDeleteId !== null) confirmDeleteRef.current?.focus();
  }, [confirmDeleteId]);

  // 삭제·더보기 뒤 포커스 복귀. 삭제는 목록에서 실제로 빠진 뒤에 옮긴다.
  useEffect(() => {
    if (!pendingFocus) return;
    if (
      pendingFocus.kind === "after-delete" &&
      items.some((item) => item.id === pendingFocus.deletedId)
    ) {
      return;
    }
    const targetId =
      pendingFocus.kind === "item-delete" ? pendingFocus.itemId : pendingFocus.targetId;
    const target =
      targetId === null ? addButtonRef.current : deleteButtonRefs.current.get(targetId);
    if (!target) return;
    target.focus();
    setPendingFocus(null);
  }, [pendingFocus, items, visibleCount]);

  const apply = (result: CommentTriageResult, successKo: string, successEn: string) => {
    if (!result.ok) {
      setSuccess(null);
      setNotice(bt(result.message.ko, result.message.en));
      return;
    }
    setNotice(null);
    setSuccess(bt(successKo, successEn));
    onStateChange(replaceCommentTriageItem(state, result.item));
  };

  const addComment = () => {
    const item = createCommentTriageItem({
      id: createCommentId(),
      title,
      authorId: actorId,
      severity,
      createdAt: nowIso(),
    });
    setTitle("");
    setNotice(null);
    setSuccess(bt("댓글을 등록했어요.", "Comment added."));
    onStateChange(addCommentTriageItem(state, item));
  };

  const cancelDelete = (item: CommentTriageItem) => {
    setConfirmDeleteId(null);
    deleteButtonRefs.current.get(item.id)?.focus();
  };

  const deleteComment = (item: CommentTriageItem, index: number) => {
    // 삭제 뒤에는 다음 댓글(없으면 이전 댓글, 그것도 없으면 등록 버튼)으로 복귀한다.
    const target = visibleItems[index + 1] ?? visibleItems[index - 1] ?? null;
    setConfirmDeleteId(null);
    setNotice(null);
    setSuccess(bt("댓글을 삭제했어요.", "Comment deleted."));
    setPendingFocus({
      kind: "after-delete",
      deletedId: item.id,
      targetId: target?.id ?? null,
    });
    onStateChange(removeCommentTriageItem(state, item.id));
  };

  const showMore = () => {
    const firstNew = items[visibleCount];
    setVisibleCount((count) => count + PAGE_SIZE);
    if (firstNew) setPendingFocus({ kind: "item-delete", itemId: firstNew.id });
  };

  /** 버튼 이름표에 쓸 댓글 식별 문구. 제목이 없으면 순번과 심각도로 구분한다. */
  const itemIdentity = (item: CommentTriageItem, index: number): string => {
    const itemTitle = item.title?.trim();
    if (itemTitle) return bt(`"${itemTitle}" 댓글`, `comment "${itemTitle}"`);
    return bt(
      `${index + 1}번째 ${COMMENT_SEVERITY_LABELS[item.severity].ko} 댓글`,
      `comment ${index + 1} (${COMMENT_SEVERITY_LABELS[item.severity].en})`,
    );
  };

  const statusButton = (item: CommentTriageItem, index: number, status: CommentTriageStatus) => {
    const isCurrent = item.status === status;
    return (
      <button
        key={status}
        type="button"
        aria-label={bt(
          `${itemIdentity(item, index)} ${COMMENT_TRIAGE_STATUS_LABELS[status].ko}`,
          `${COMMENT_TRIAGE_STATUS_LABELS[status].en} ${itemIdentity(item, index)}`,
        )}
        aria-pressed={isCurrent}
        disabled={isCurrent || item.verification !== undefined}
        className={`${buttonClass}${isCurrent ? " border-accent bg-raised font-semibold" : ""}`}
        onClick={() =>
          apply(
            triageComment(item, status, { actorId, at: nowIso() }),
            `${COMMENT_TRIAGE_STATUS_LABELS[status].ko} 상태로 바꿨어요.`,
            `Moved to ${COMMENT_TRIAGE_STATUS_LABELS[status].en}.`,
          )
        }
      >
        {bt(COMMENT_TRIAGE_STATUS_LABELS[status].ko, COMMENT_TRIAGE_STATUS_LABELS[status].en)}
      </button>
    );
  };

  return (
    <div className="mt-4 rounded-xl border border-line bg-panel p-3">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-sm font-semibold text-fg">{bt("댓글 트리아지", "Comment triage")}</h3>
        <span className="text-xs text-fg-2">
          {bt(
            `전체 ${summary.total} · 차단 중 ${summary.blockingCount} · 검증 대기 ${summary.awaitingVerificationCount} · 검증 완료 ${summary.verifiedCount}`,
            `${summary.total} total · ${summary.blockingCount} blocking · ${summary.awaitingVerificationCount} awaiting verification · ${summary.verifiedCount} verified`,
          )}
        </span>
      </div>
      <p className="mt-1 text-xs leading-5 text-fg-2 [word-break:keep-all]">
        {bt(
          "이 기기에만 저장돼요. 팀원에게는 보이지 않아요.",
          "Saved only on this device. Your team cannot see these comments.",
        )}
      </p>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <label className="text-xs text-fg-2">
          {bt("역할", "Role")}
          <select
            className={`ml-2 ${selectClass}`}
            value={actorId}
            onChange={(event) => setActorId(event.target.value)}
          >
            {ACTORS.map((actor) => (
              <option key={actor.id} value={actor.id}>
                {bt(actor.ko, actor.en)}
              </option>
            ))}
          </select>
        </label>
        <label className="text-xs text-fg-2">
          {bt("심각도", "Severity")}
          <select
            className={`ml-2 ${selectClass}`}
            value={severity}
            onChange={(event) => setSeverity(event.target.value as CommentSeverity)}
          >
            {COMMENT_SEVERITIES.map((value) => (
              <option key={value} value={value}>
                {bt(COMMENT_SEVERITY_LABELS[value].ko, COMMENT_SEVERITY_LABELS[value].en)}
              </option>
            ))}
          </select>
        </label>
        <label className="flex min-w-0 flex-1 basis-56 items-center gap-2 text-xs text-fg-2">
          {bt("제목 (선택)", "Title (optional)")}
          <input
            type="text"
            className="min-h-11 min-w-0 flex-1 rounded-lg border border-line bg-card px-3 text-sm text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            value={title}
            placeholder={bt("예: 말풍선 위치", "e.g. Balloon position")}
            onChange={(event) => setTitle(event.target.value)}
          />
        </label>
        <button
          ref={addButtonRef}
          type="button"
          className="min-h-11 rounded-lg bg-accent px-4 text-sm font-semibold text-on-accent [word-break:keep-all] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          onClick={addComment}
        >
          {bt("댓글 등록", "Add comment")}
        </button>
      </div>

      {/* 성공 피드백 라이브 리전. 비어 있어도 자리는 늘 둔다. */}
      <p
        role="status"
        aria-live="polite"
        aria-atomic="true"
        className={success ? "mt-2 text-xs text-fg-2 [word-break:keep-all]" : "sr-only"}
      >
        {success ?? ""}
      </p>
      {notice ? (
        <p role="alert" className="mt-2 text-xs text-fg-2 [word-break:keep-all]">
          {notice}
        </p>
      ) : null}

      {items.length === 0 ? (
        <p className="mt-3 text-xs leading-6 text-fg-2 [word-break:keep-all]">
          {bt("등록된 댓글이 없어요. 심각도를 골라 등록해 보세요.", "No comments yet. Pick a severity and add one.")}
        </p>
      ) : (
        <>
          <ul className="mt-3 grid gap-2">
            {visibleItems.map((item, index) => {
              const itemTitle = item.title?.trim();
              const createdAt = formatCreatedAt(item.createdAt, bt("ko-KR", "en-US"));
              const identity = itemIdentity(item, index);
              const verified = item.verification !== undefined;
              const awaitingVerification = item.resolution !== undefined && !verified;
              const sendBackLabel = verified
                ? bt("검증 되돌리기", "Send verification back")
                : bt("해결 되돌리기", "Send resolution back");
              return (
                <li key={item.id} className="rounded-lg border border-line bg-card p-3">
                  <p className="text-sm font-semibold text-fg [overflow-wrap:anywhere] [word-break:keep-all]">
                    {itemTitle
                      ? itemTitle
                      : bt(
                          `${COMMENT_SEVERITY_LABELS[item.severity].ko} · ${createdAt}`,
                          `${COMMENT_SEVERITY_LABELS[item.severity].en} · ${createdAt}`,
                        )}
                  </p>
                  <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-fg-2">
                    {itemTitle ? (
                      <span className="font-semibold text-fg">
                        {bt(
                          COMMENT_SEVERITY_LABELS[item.severity].ko,
                          COMMENT_SEVERITY_LABELS[item.severity].en,
                        )}
                      </span>
                    ) : null}
                    <span>
                      {bt(
                        COMMENT_TRIAGE_STATUS_LABELS[item.status].ko,
                        COMMENT_TRIAGE_STATUS_LABELS[item.status].en,
                      )}
                    </span>
                    {itemTitle ? <time dateTime={item.createdAt}>{createdAt}</time> : null}
                    {isCommentBlocking(item) ? <span>{bt("출고 차단", "Blocking")}</span> : null}
                    {isCommentClosed(item) && verified ? (
                      <span>{bt("검증 완료", "Verified")}</span>
                    ) : null}
                    {awaitingVerification ? (
                      <span>{bt("검증 대기", "Awaiting verification")}</span>
                    ) : null}
                  </div>
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    {statusButton(item, index, "accepted")}
                    {statusButton(item, index, "on-hold")}
                    {statusButton(item, index, "rejected")}
                    <label className="flex items-center gap-2 text-xs text-fg-2">
                      {bt("심각도 변경", "Change severity")}
                      <select
                        aria-label={bt(`${identity} 심각도 변경`, `Change severity of ${identity}`)}
                        className={selectClass}
                        value={item.severity}
                        disabled={verified}
                        onChange={(event) =>
                          apply(
                            setCommentSeverity(item, event.target.value as CommentSeverity),
                            "심각도를 바꿨어요.",
                            "Severity changed.",
                          )
                        }
                      >
                        {COMMENT_SEVERITIES.map((value) => (
                          <option key={value} value={value}>
                            {bt(COMMENT_SEVERITY_LABELS[value].ko, COMMENT_SEVERITY_LABELS[value].en)}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                  <div className="mt-2 flex flex-wrap gap-2">
                    <button
                      type="button"
                      aria-label={bt(`${identity} 해결 표시`, `Mark ${identity} resolved`)}
                      disabled={item.status !== "accepted" || item.resolution !== undefined}
                      className={buttonClass}
                      onClick={() =>
                        apply(
                          markCommentResolved(item, { actorId, at: nowIso() }),
                          "해결 표시했어요. 다른 역할의 검증을 기다려요.",
                          "Marked resolved. Waiting for verification from another role.",
                        )
                      }
                    >
                      {bt("해결 표시", "Mark resolved")}
                    </button>
                    <button
                      type="button"
                      aria-label={bt(`${identity} 검증`, `Verify ${identity}`)}
                      disabled={!awaitingVerification}
                      className={buttonClass}
                      onClick={() =>
                        apply(
                          verifyCommentResolution(item, { actorId, at: nowIso() }),
                          "검증을 마쳤어요.",
                          "Verification complete.",
                        )
                      }
                    >
                      {bt("검증", "Verify")}
                    </button>
                    {item.resolution !== undefined ? (
                      <button
                        type="button"
                        aria-label={bt(`${identity} ${sendBackLabel}`, `${sendBackLabel} for ${identity}`)}
                        className={buttonClass}
                        onClick={() =>
                          apply(
                            rejectCommentVerification(item),
                            verified
                              ? "검증을 되돌렸어요. 다시 해결 표시부터 해 주세요."
                              : "해결 표시를 되돌렸어요.",
                            verified
                              ? "Verification sent back. Mark it resolved again to restart."
                              : "Resolution sent back.",
                          )
                        }
                      >
                        {sendBackLabel}
                      </button>
                    ) : null}
                    <button
                      ref={(node) => {
                        if (node) deleteButtonRefs.current.set(item.id, node);
                        else deleteButtonRefs.current.delete(item.id);
                      }}
                      type="button"
                      aria-label={bt(`${identity} 삭제`, `Delete ${identity}`)}
                      aria-expanded={confirmDeleteId === item.id}
                      className={buttonClass}
                      onClick={() => setConfirmDeleteId(item.id)}
                    >
                      {bt("삭제", "Delete")}
                    </button>
                  </div>
                  {confirmDeleteId === item.id ? (
                    <div className="mt-2 flex flex-wrap items-center gap-2 rounded-lg border border-line p-2">
                      <p className="min-w-0 flex-1 basis-48 text-xs text-fg [word-break:keep-all]">
                        {bt(
                          "이 댓글을 삭제할까요? 되돌릴 수 없어요.",
                          "Delete this comment? This cannot be undone.",
                        )}
                      </p>
                      <button
                        ref={confirmDeleteRef}
                        type="button"
                        aria-label={bt(`${identity} 삭제 확인`, `Confirm deleting ${identity}`)}
                        className={`${buttonClass} font-semibold`}
                        onClick={() => deleteComment(item, index)}
                      >
                        {bt("삭제 확인", "Confirm delete")}
                      </button>
                      <button
                        type="button"
                        aria-label={bt(`${identity} 삭제 취소`, `Cancel deleting ${identity}`)}
                        className={buttonClass}
                        onClick={() => cancelDelete(item)}
                      >
                        {bt("취소", "Cancel")}
                      </button>
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
          {remainingCount > 0 ? (
            <button
              type="button"
              className={`${buttonClass} mt-2 w-full`}
              onClick={showMore}
            >
              {bt(`더보기 (${remainingCount}건 남음)`, `Show more (${remainingCount} left)`)}
            </button>
          ) : null}
        </>
      )}
    </div>
  );
}
