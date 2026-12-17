/**
 * 댓글 트리아지 작업 공간 — 품질 도구 패널 안에서 실제로 쓰는 검수 흐름.
 *
 * 댓글을 심각도와 함께 등록하고, 수락·보류·반려, 해결 표시, 다른 사람의
 * 검증까지 한 화면에서 처리한다. 상태는 이 기기에 저장되며(베타 시범 서비스),
 * 서버 동기화는 후속 작업이다.
 */
import { useEffect, useMemo, useState } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import {
  COMMENT_SEVERITIES,
  COMMENT_SEVERITY_LABELS,
  COMMENT_TRIAGE_STATUS_LABELS,
  createCommentTriageItem,
  isCommentBlocking,
  isCommentClosed,
  markCommentResolved,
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
  createDefaultQualityToolsState,
  createLocalStorageQualityToolsStorage,
  loadQualityToolsState,
  replaceCommentTriageItem,
  saveQualityToolsState,
  type QualityToolsState,
} from "./quality-tools-state-model";

const ACTORS = [
  { id: "creator", ko: "제작자", en: "Creator" },
  { id: "reviewer", ko: "검수자", en: "Reviewer" },
] as const;

function nowIso(): string {
  return new Date().toISOString();
}

export function CommentTriageWorkspace() {
  const bt = useBilingual("CommentTriageWorkspace");
  const [state, setState] = useState<QualityToolsState>(() => createDefaultQualityToolsState());
  const [actorId, setActorId] = useState<string>("creator");
  const [severity, setSeverity] = useState<CommentSeverity>("fix-required");
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    const storage = createLocalStorageQualityToolsStorage();
    if (!storage) return;
    const loaded = loadQualityToolsState(storage);
    if (loaded) setState(loaded);
  }, []);

  const persist = (next: QualityToolsState) => {
    setState(next);
    const storage = createLocalStorageQualityToolsStorage();
    if (storage) saveQualityToolsState(storage, next);
  };

  const apply = (result: CommentTriageResult) => {
    if (!result.ok) {
      setNotice(bt(result.message.ko, result.message.en));
      return;
    }
    setNotice(null);
    persist(replaceCommentTriageItem(state, result.item));
  };

  const addComment = () => {
    const item = createCommentTriageItem({
      id: `comment-${Date.now().toString(36)}`,
      authorId: actorId,
      severity,
      createdAt: nowIso(),
    });
    setNotice(null);
    persist(addCommentTriageItem(state, item));
  };

  const items = useMemo(
    () => sortCommentTriageItems(state.commentTriageItems),
    [state.commentTriageItems],
  );
  const summary = useMemo(
    () => summarizeCommentTriage(state.commentTriageItems),
    [state.commentTriageItems],
  );

  const statusButton = (item: CommentTriageItem, status: CommentTriageStatus) => (
    <button
      key={status}
      type="button"
      className="min-h-11 rounded-lg border border-line px-3 text-xs font-medium text-fg"
      onClick={() => apply(triageComment(item, status, { actorId, at: nowIso() }))}
    >
      {bt(COMMENT_TRIAGE_STATUS_LABELS[status].ko, COMMENT_TRIAGE_STATUS_LABELS[status].en)}
    </button>
  );

  return (
    <div className="mt-4 rounded-xl border border-line bg-panel p-3">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-sm font-semibold text-fg">{bt("댓글 트리아지", "Comment triage")}</h3>
        <span className="text-xs text-fg-2">
          {bt(
            `전체 ${summary.total} · 차단 중 ${summary.blockingCount} · 검증 완료 ${summary.verifiedCount}`,
            `${summary.total} total · ${summary.blockingCount} blocking · ${summary.verifiedCount} verified`,
          )}
        </span>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <label className="text-xs text-fg-2">
          {bt("역할", "Role")}
          <select
            className="ml-2 min-h-11 rounded-lg border border-line bg-card px-2 text-sm text-fg"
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
            className="ml-2 min-h-11 rounded-lg border border-line bg-card px-2 text-sm text-fg"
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
        <button
          type="button"
          className="min-h-11 rounded-lg bg-accent px-4 text-sm font-semibold text-on-accent"
          onClick={addComment}
        >
          {bt("댓글 등록", "Add comment")}
        </button>
      </div>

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
        <ul className="mt-3 grid gap-2">
          {items.map((item) => (
            <li key={item.id} className="rounded-lg border border-line bg-card p-3">
              <div className="flex flex-wrap items-center gap-2 text-xs text-fg-2">
                <span className="font-semibold text-fg">
                  {bt(COMMENT_SEVERITY_LABELS[item.severity].ko, COMMENT_SEVERITY_LABELS[item.severity].en)}
                </span>
                <span>{bt(COMMENT_TRIAGE_STATUS_LABELS[item.status].ko, COMMENT_TRIAGE_STATUS_LABELS[item.status].en)}</span>
                {isCommentBlocking(item) ? <span>{bt("출고 차단", "Blocking")}</span> : null}
                {isCommentClosed(item) ? <span>{bt("검증 완료", "Verified")}</span> : null}
                {item.resolution && !item.verification ? (
                  <span>{bt("검증 대기", "Awaiting verification")}</span>
                ) : null}
              </div>
              <div className="mt-2 flex flex-wrap gap-2">
                {statusButton(item, "accepted")}
                {statusButton(item, "on-hold")}
                {statusButton(item, "rejected")}
                <button
                  type="button"
                  className="min-h-11 rounded-lg border border-line px-3 text-xs font-medium text-fg"
                  onClick={() => apply(markCommentResolved(item, { actorId, at: nowIso() }))}
                >
                  {bt("해결 표시", "Mark resolved")}
                </button>
                <button
                  type="button"
                  className="min-h-11 rounded-lg border border-line px-3 text-xs font-medium text-fg"
                  onClick={() => apply(verifyCommentResolution(item, { actorId, at: nowIso() }))}
                >
                  {bt("검증", "Verify")}
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
