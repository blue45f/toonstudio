/**
 * 댓글 트리아지 작업 공간 — 품질 도구 패널 안에서 실제로 쓰는 검수 흐름.
 *
 * 댓글을 심각도와 함께 등록하고, 수락·보류·반려, 해결 표시, 다른 사람의
 * 검증까지 한 화면에서 처리한다. 상태는 이 기기에만 저장되며 팀원에게는
 * 보이지 않는다. 그 범위를 헤더 아래에 상시 표기한다. 다른 탭 교체·충돌
 * 신호가 오면 열어 둔 삭제 확인만 닫고, 입력 중인 제목과 역할은 그대로 둔다.
 */
import { useEffect, useMemo, useRef, useState } from "react";

import { formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";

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

/** 렌더 뒤에 옮길 포커스. 삭제·더보기·상태 전이로 지금 포커스한 요소가 사라지거나 비활성화될 때 쓴다. */
type PendingFocus =
  | { readonly kind: "item-delete"; readonly itemId: string }
  | { readonly kind: "after-delete"; readonly deletedId: string; readonly targetId: string | null }
  | { readonly kind: "control"; readonly itemId: string; readonly control: string };

export interface CommentTriageWorkspaceProps {
  readonly state: QualityToolsState;
  /** 화면 반영 뒤 저장까지 됐으면 true, 저장하지 못했으면 false를 돌려준다. */
  readonly onStateChange: (next: QualityToolsState) => boolean;
  /**
   * 다른 탭 값으로 교체되거나 충돌해 확인을 무효화할 때마다 늘어나는 신호.
   * 열어 둔 삭제 확인만 닫는다. 입력·역할·포커스는 건드리지 않는다.
   */
  readonly externalReplacementSignal?: number;
}

export function CommentTriageWorkspace({
  state,
  onStateChange,
  externalReplacementSignal = 0,
}: CommentTriageWorkspaceProps) {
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
  const confirmDeleteBoxRef = useRef<HTMLDivElement | null>(null);
  const seenExternalReplacementSignalRef = useRef(externalReplacementSignal);
  const deleteButtonRefs = useRef(new Map<string, HTMLButtonElement>());
  const actionButtonRefs = useRef(new Map<string, HTMLButtonElement>());

  const actionRef = (itemId: string, control: string) => (node: HTMLButtonElement | null) => {
    const key = `${itemId}:${control}`;
    if (node) actionButtonRefs.current.set(key, node);
    else actionButtonRefs.current.delete(key);
  };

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
  // 같은 제목이 여럿이면 접근성 이름에 순번을 붙여 서로 구분한다.
  // 아직 펼치지 않은 댓글까지 세어, 더보기를 눌러도 이름이 바뀌지 않게 한다.
  const titleCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const item of items) {
      const itemTitle = item.title?.trim();
      if (itemTitle) counts.set(itemTitle, (counts.get(itemTitle) ?? 0) + 1);
    }
    return counts;
  }, [items]);

  // 삭제 확인이 열리면 확인 버튼으로 포커스를 옮긴다.
  useEffect(() => {
    if (confirmDeleteId !== null) confirmDeleteRef.current?.focus();
  }, [confirmDeleteId]);

  // 다른 탭 교체·충돌 신호가 오면 삭제 확인만 닫는다. 제목 입력과 역할은
  // 그대로 두고, 포커스가 확인 박스 안에 있었을 때만 삭제 버튼으로 돌린다.
  // 교체로 댓글 자체가 사라졌으면 등록 버튼으로 돌려 포커스를 잃지 않는다.
  useEffect(() => {
    if (seenExternalReplacementSignalRef.current === externalReplacementSignal) return;
    seenExternalReplacementSignalRef.current = externalReplacementSignal;
    if (confirmDeleteId === null) return;
    const focusInsideConfirm =
      confirmDeleteBoxRef.current?.contains(document.activeElement) ?? false;
    const focusLost = document.activeElement === document.body;
    const targetId = confirmDeleteId;
    setConfirmDeleteId(null);
    if (focusInsideConfirm || focusLost) {
      const target = deleteButtonRefs.current.get(targetId) ?? addButtonRef.current;
      target?.focus();
    }
  }, [externalReplacementSignal, confirmDeleteId]);

  // 삭제·더보기·전이 뒤 포커스 복귀. 삭제는 목록에서 실제로 빠진 뒤에 옮긴다.
  useEffect(() => {
    if (!pendingFocus) return;
    if (
      pendingFocus.kind === "after-delete" &&
      items.some((item) => item.id === pendingFocus.deletedId)
    ) {
      return;
    }
    if (pendingFocus.kind === "control") {
      // 전이 뒤 다음 행동 버튼으로 옮긴다. 정렬로 화면 밖으로 밀렸거나
      // 대상이 비활성이면 같은 댓글의 삭제 버튼, 그것도 없으면 등록 버튼으로 간다.
      const visible = visibleItems.some((item) => item.id === pendingFocus.itemId);
      const control = visible
        ? actionButtonRefs.current.get(`${pendingFocus.itemId}:${pendingFocus.control}`)
        : undefined;
      const target =
        control && !control.disabled
          ? control
          : visible
            ? deleteButtonRefs.current.get(pendingFocus.itemId)
            : addButtonRef.current;
      if (!target) return;
      target.focus();
      setPendingFocus(null);
      return;
    }
    const targetId =
      pendingFocus.kind === "item-delete" ? pendingFocus.itemId : pendingFocus.targetId;
    const target =
      targetId === null ? addButtonRef.current : deleteButtonRefs.current.get(targetId);
    if (!target) return;
    target.focus();
    setPendingFocus(null);
  }, [pendingFocus, items, visibleCount, visibleItems]);

  /** 저장까지 됐을 때와 화면에만 반영됐을 때의 성공 문구를 나눈다. */
  const showSuccess = (
    saved: boolean,
    successKo: string,
    successEn: string,
    values?: Readonly<Record<string, string | number>>,
  ) => {
    const message = formatI18nTemplate(bt(successKo, successEn), values ?? {});
    setSuccess(
      saved
        ? message
        : `${message} ${bt(
            "화면에는 반영했지만 저장하지 못했어요.",
            "It is shown on screen, but it could not be saved.",
          )}`,
    );
  };

  /**
   * 전이 결과를 반영한다. 성공 문구는 자리표시 템플릿으로 받아 값과 분리하고,
   * 클릭한 버튼이 비활성화·제거되는 전이는 다음 행동 버튼으로 포커스를 넘긴다.
   */
  const apply = (
    result: CommentTriageResult,
    successKo: string,
    successEn: string,
    options?: {
      readonly values?: Readonly<Record<string, string | number>>;
      readonly focusControl?: string;
    },
  ) => {
    if (!result.ok) {
      setSuccess(null);
      setNotice(bt(result.message.ko, result.message.en));
      return;
    }
    const saved = onStateChange(replaceCommentTriageItem(state, result.item));
    setNotice(null);
    showSuccess(saved, successKo, successEn, options?.values);
    if (options?.focusControl) {
      setPendingFocus({ kind: "control", itemId: result.item.id, control: options.focusControl });
    }
  };

  const addComment = () => {
    const item = createCommentTriageItem({
      id: createCommentId(),
      title,
      authorId: actorId,
      severity,
      createdAt: nowIso(),
    });
    const saved = onStateChange(addCommentTriageItem(state, item));
    setTitle("");
    setNotice(null);
    showSuccess(saved, "댓글을 등록했어요.", "Comment added.");
  };

  const cancelDelete = (item: CommentTriageItem) => {
    setConfirmDeleteId(null);
    deleteButtonRefs.current.get(item.id)?.focus();
  };

  const deleteComment = (item: CommentTriageItem, index: number) => {
    // 삭제 뒤에는 다음 댓글(없으면 이전 댓글, 그것도 없으면 등록 버튼)으로 복귀한다.
    const target = visibleItems[index + 1] ?? visibleItems[index - 1] ?? null;
    const saved = onStateChange(removeCommentTriageItem(state, item.id));
    setConfirmDeleteId(null);
    setNotice(null);
    showSuccess(saved, "댓글을 삭제했어요.", "Comment deleted.");
    setPendingFocus({
      kind: "after-delete",
      deletedId: item.id,
      targetId: target?.id ?? null,
    });
  };

  const showMore = () => {
    const firstNew = items[visibleCount];
    setVisibleCount((count) => count + PAGE_SIZE);
    if (firstNew) setPendingFocus({ kind: "item-delete", itemId: firstNew.id });
  };

  /** 버튼 이름표에 쓸 댓글 식별 문구. 제목이 겹치거나 없으면 순번으로 구분한다. */
  const itemIdentity = (item: CommentTriageItem, index: number): string => {
    const itemTitle = item.title?.trim();
    // 제목은 사용자 입력이라 번역 문구에 섞지 않고 자리표시로 채운다.
    if (itemTitle && (titleCounts.get(itemTitle) ?? 0) > 1) {
      return formatI18nTemplate(
        bt('"{title}" {index}번째 댓글', 'comment {index} "{title}"'),
        { title: itemTitle, index: index + 1 },
      );
    }
    if (itemTitle) {
      return formatI18nTemplate(bt('"{title}" 댓글', 'comment "{title}"'), { title: itemTitle });
    }
    return formatI18nTemplate(
      bt("{index}번째 {severity} 댓글", "comment {index} ({severity})"),
      {
        index: index + 1,
        severity: bt(
          COMMENT_SEVERITY_LABELS[item.severity].ko,
          COMMENT_SEVERITY_LABELS[item.severity].en,
        ),
      },
    );
  };

  const statusButton = (item: CommentTriageItem, index: number, status: CommentTriageStatus) => {
    const isCurrent = item.status === status;
    const clearsResolution = status !== "accepted" && item.resolution !== undefined;
    return (
      <button
        key={status}
        ref={actionRef(item.id, `status-${status}`)}
        type="button"
        aria-label={formatI18nTemplate(bt("{identity} {status}", "{status} {identity}"), {
          identity: itemIdentity(item, index),
          status: bt(
            COMMENT_TRIAGE_STATUS_LABELS[status].ko,
            COMMENT_TRIAGE_STATUS_LABELS[status].en,
          ),
        })}
        aria-pressed={isCurrent}
        disabled={isCurrent || item.verification !== undefined}
        className={`${buttonClass}${isCurrent ? " border-accent bg-raised font-semibold" : ""}`}
        onClick={() =>
          apply(
            triageComment(item, status, { actorId, at: nowIso() }),
            clearsResolution
              ? "{status} 상태로 바꿨어요. 해결 표시가 지워졌어요. 다시 수락하면 해결 표시부터 다시 해 주세요."
              : "{status} 상태로 바꿨어요.",
            clearsResolution
              ? "Moved to {status}. The resolution mark was cleared. Accept again and mark it resolved from the start."
              : "Moved to {status}.",
            {
              values: {
                status: bt(
                  COMMENT_TRIAGE_STATUS_LABELS[status].ko,
                  COMMENT_TRIAGE_STATUS_LABELS[status].en,
                ),
              },
              // 지금 버튼은 현재 상태가 되어 비활성화되므로 다음 행동으로 넘긴다.
              focusControl: status === "accepted" ? "resolve" : "status-accepted",
            },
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
          {formatI18nTemplate(
            bt(
              "전체 {total} · 차단 중 {blocking} · 검증 대기 {awaiting} · 검증 완료 {verified}",
              "{total} total · {blocking} blocking · {awaiting} awaiting verification · {verified} verified",
            ),
            {
              total: summary.total,
              blocking: summary.blockingCount,
              awaiting: summary.awaitingVerificationCount,
              verified: summary.verifiedCount,
            },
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
                      : formatI18nTemplate(bt("{severity} · {date}", "{severity} · {date}"), {
                          severity: bt(
                            COMMENT_SEVERITY_LABELS[item.severity].ko,
                            COMMENT_SEVERITY_LABELS[item.severity].en,
                          ),
                          date: createdAt,
                        })}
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
                        aria-label={formatI18nTemplate(bt("{identity} 심각도 변경", "Change severity of {identity}"), { identity })}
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
                      ref={actionRef(item.id, "resolve")}
                      type="button"
                      aria-label={formatI18nTemplate(
                        bt("{identity} 해결 표시", "Mark {identity} resolved"),
                        { identity },
                      )}
                      disabled={item.status !== "accepted" || item.resolution !== undefined}
                      className={buttonClass}
                      onClick={() =>
                        apply(
                          markCommentResolved(item, { actorId, at: nowIso() }),
                          "해결 표시했어요. 다른 역할의 검증을 기다려요.",
                          "Marked resolved. Waiting for verification from another role.",
                          { focusControl: "verify" },
                        )
                      }
                    >
                      {bt("해결 표시", "Mark resolved")}
                    </button>
                    <button
                      ref={actionRef(item.id, "verify")}
                      type="button"
                      aria-label={formatI18nTemplate(bt("{identity} 검증", "Verify {identity}"), {
                        identity,
                      })}
                      disabled={!awaitingVerification}
                      className={buttonClass}
                      onClick={() =>
                        apply(
                          verifyCommentResolution(item, { actorId, at: nowIso() }),
                          "검증을 마쳤어요.",
                          "Verification complete.",
                          { focusControl: "send-back" },
                        )
                      }
                    >
                      {bt("검증", "Verify")}
                    </button>
                    {item.resolution !== undefined ? (
                      <button
                        ref={actionRef(item.id, "send-back")}
                        type="button"
                        aria-label={formatI18nTemplate(
                          bt("{identity} {action}", "{action} for {identity}"),
                          { identity, action: sendBackLabel },
                        )}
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
                            // 이 버튼은 사라지므로 다시 열린 해결 표시로 넘긴다.
                            { focusControl: "resolve" },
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
                      aria-label={formatI18nTemplate(bt("{identity} 삭제", "Delete {identity}"), { identity })}
                      aria-expanded={confirmDeleteId === item.id}
                      className={buttonClass}
                      onClick={() => setConfirmDeleteId(item.id)}
                    >
                      {bt("삭제", "Delete")}
                    </button>
                  </div>
                  {confirmDeleteId === item.id ? (
                    <div
                      ref={confirmDeleteBoxRef}
                      className="mt-2 flex flex-wrap items-center gap-2 rounded-lg border border-line p-2"
                    >
                      <p className="min-w-0 flex-1 basis-48 text-xs text-fg [word-break:keep-all]">
                        {bt(
                          "이 댓글을 삭제할까요? 되돌릴 수 없어요.",
                          "Delete this comment? This cannot be undone.",
                        )}
                      </p>
                      <button
                        ref={confirmDeleteRef}
                        type="button"
                        aria-label={formatI18nTemplate(bt("{identity} 삭제 확인", "Confirm deleting {identity}"), { identity })}
                        className={`${buttonClass} font-semibold`}
                        onClick={() => deleteComment(item, index)}
                      >
                        {bt("삭제 확인", "Confirm delete")}
                      </button>
                      <button
                        type="button"
                        aria-label={formatI18nTemplate(bt("{identity} 삭제 취소", "Cancel deleting {identity}"), { identity })}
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
              {formatI18nTemplate(bt("더보기 ({count}건 남음)", "Show more ({count} left)"), { count: remainingCount })}
            </button>
          ) : null}
        </>
      )}
    </div>
  );
}
