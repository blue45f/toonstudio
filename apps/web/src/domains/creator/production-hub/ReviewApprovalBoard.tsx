import { Check, MapPin, SquareDashed, TriangleAlert } from "lucide-react";

import {
  CUT_REVIEW_STATUS_LABELS,
  summarizeEpisodeApproval,
  summarizeReviewComments,
  type CutReviewStatus,
  type ReviewAnchoredComment,
  type ReviewDecisionRecord,
  type ReviewStagesEvaluation,
} from "./review-approval-surface-model";

import { hubLabelText } from "./production-hub-text";

import { formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

export interface ReviewApprovalCut {
  readonly id: string;
  readonly label: string;
  readonly status: CutReviewStatus;
}

const STATUS_CLASS: Readonly<Record<CutReviewStatus, string>> = Object.freeze({
  working: "border-line bg-panel text-fg-2",
  "review-requested": "border-warn/40 bg-warn/10 text-warn",
  "changes-requested": "border-bad/40 bg-bad/10 text-bad",
  approved: "border-good/40 bg-good/10 text-good",
});

const STATUS_DOT_CLASS: Readonly<Record<CutReviewStatus, string>> = Object.freeze({
  working: "bg-fg-3",
  "review-requested": "bg-warn",
  "changes-requested": "bg-bad",
  approved: "bg-good",
});

const STAGE_STATUS_CLASS: Readonly<Record<string, string>> = Object.freeze({
  approved: "border-good/40 bg-good/10 text-good",
  "changes-requested": "border-bad/40 bg-bad/10 text-bad",
  waiting: "border-warn/40 bg-warn/10 text-warn",
  blocked: "border-line bg-panel text-fg-3",
});

const MAX_VISIBLE_CUTS = 24;

/**
 * 회차 하나의 검토·승인 상태를 한눈에 보여 주는 보드.
 * 큰 숫자(승인 비율), 컷 배지, 단계 순서, 결정 기록, 핀·영역 댓글을
 * 글보다 색과 숫자로 먼저 읽게 한다. 결정 실행은 호출 쪽 화면이 맡는다.
 */
export function ReviewApprovalBoard({
  cuts,
  stages,
  decisions = [],
  comments = [],
  onSelectCut,
  onToggleCommentResolved,
}: {
  readonly cuts: readonly ReviewApprovalCut[];
  readonly stages?: ReviewStagesEvaluation;
  readonly decisions?: readonly ReviewDecisionRecord[];
  readonly comments?: readonly ReviewAnchoredComment[];
  readonly onSelectCut?: (cutId: string) => void;
  readonly onToggleCommentResolved?: (comment: ReviewAnchoredComment) => void;
}) {
  const bt = useBilingual("ReviewApprovalBoard");
  const summary = summarizeEpisodeApproval(cuts.map((cut) => cut.status));
  const commentSummary = summarizeReviewComments(comments);
  const visibleCuts = cuts.slice(0, MAX_VISIBLE_CUTS);
  const hiddenCutCount = cuts.length - visibleCuts.length;

  return (
    <section
      aria-label={bt("검토·승인 현황", "Review and approval status")}
      className="space-y-3 rounded-2xl border border-line bg-panel p-3 sm:p-4"
    >
      <div className="flex flex-wrap items-end gap-x-5 gap-y-2">
        <p className="flex items-baseline gap-1">
          <span className="text-3xl font-extrabold tabular-nums text-fg">
            {summary.counts.approved}
          </span>
          <span className="text-sm font-bold tabular-nums text-fg-3">
            / {summary.total} {bt("컷 승인", "cuts approved")}
          </span>
          <span className="ml-1 text-lg font-extrabold tabular-nums text-accent">
            {summary.approvedPercent}%
          </span>
        </p>
        <ul className="flex flex-wrap gap-1.5 text-xs font-bold">
          {(Object.keys(CUT_REVIEW_STATUS_LABELS) as CutReviewStatus[])
            .filter((status) => summary.counts[status] > 0)
            .map((status) => (
              <li
                key={status}
                className={cn(
                  "inline-flex min-h-6 items-center gap-1 rounded-full border px-2",
                  STATUS_CLASS[status],
                )}
              >
                <span
                  className={cn("size-2 rounded-full", STATUS_DOT_CLASS[status])}
                  aria-hidden="true"
                />
                {bt(CUT_REVIEW_STATUS_LABELS[status].ko, CUT_REVIEW_STATUS_LABELS[status].en)}{" "}
                <span className="tabular-nums">{summary.counts[status]}</span>
              </li>
            ))}
        </ul>
        {commentSummary.total > 0 ? (
          <p className="text-xs font-bold text-fg-2">
            {formatI18nTemplate(bt("댓글 {v0}개 열림 · {v1}개 해결", "{v0} comment(s) open · {v1} resolved"), { v0: commentSummary.open, v1: String(commentSummary.resolved) })}
          </p>
        ) : null}
      </div>

      <div
        className="h-2 overflow-hidden rounded-full bg-raised"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={summary.approvedPercent}
        aria-label={bt("승인 진행률", "Approval progress")}
      >
        <div
          className="h-full rounded-full bg-good transition-[width] duration-300 motion-reduce:transition-none"
          style={{ width: `${summary.approvedPercent}%` }}
        />
      </div>

      {visibleCuts.length > 0 ? (
        <ul className="flex flex-wrap gap-1.5">
          {visibleCuts.map((cut) => {
            const label = CUT_REVIEW_STATUS_LABELS[cut.status];
            const content = (
              <>
                <span
                  className={cn("size-2 shrink-0 rounded-full", STATUS_DOT_CLASS[cut.status])}
                  aria-hidden="true"
                />
                <span className="truncate">{cut.label}</span>
                <span className="shrink-0">{bt(label.ko, label.en)}</span>
              </>
            );
            const className = cn(
              "inline-flex min-h-11 max-w-full items-center gap-1.5 rounded-xl border px-2.5 text-xs font-bold [word-break:keep-all]",
              STATUS_CLASS[cut.status],
            );
            return (
              <li key={cut.id} className="min-w-0">
                {onSelectCut ? (
                  <button
                    type="button"
                    className={cn(
                      className,
                      "outline-none hover:brightness-105 focus-visible:ring-2 focus-visible:ring-accent",
                    )}
                    onClick={() => onSelectCut(cut.id)}
                  >
                    {content}
                  </button>
                ) : (
                  <span className={className}>{content}</span>
                )}
              </li>
            );
          })}
          {hiddenCutCount > 0 ? (
            <li className="inline-flex min-h-11 items-center px-1 text-xs font-bold text-fg-3">
              {formatI18nTemplate(bt("+{v0}컷", "+{v0} more"), { v0: hiddenCutCount })}
            </li>
          ) : null}
        </ul>
      ) : (
        <p className="text-xs text-fg-3">{bt("컷이 아직 없어요.", "No cuts yet.")}</p>
      )}

      {stages && stages.stages.length > 0 ? (
        <ol className="flex flex-wrap items-center gap-1.5" aria-label={bt("검토 단계", "Review stages")}>
          {stages.stages.map((stage, index) => (
            <li key={stage.id} className="flex items-center gap-1.5">
              {index > 0 ? (
                <span className="text-fg-3" aria-hidden="true">
                  {stages.mode === "sequential" ? "→" : "·"}
                </span>
              ) : null}
              <span
                className={cn(
                  "inline-flex min-h-11 items-center gap-1.5 rounded-xl border px-2.5 text-xs font-bold [word-break:keep-all]",
                  STAGE_STATUS_CLASS[stage.status],
                )}
              >
                {stage.status === "approved" ? (
                  <Check className="size-3.5 shrink-0" aria-hidden="true" />
                ) : stage.status === "changes-requested" ? (
                  <TriangleAlert className="size-3.5 shrink-0" aria-hidden="true" />
                ) : null}
                {stage.label}
                <span className="tabular-nums">
                  {stage.approvals}/{stage.requiredApprovals}
                </span>
                {stage.status === "blocked" ? (
                  <span>{bt("앞 단계 대기", "Waiting on earlier stage")}</span>
                ) : null}
              </span>
            </li>
          ))}
        </ol>
      ) : null}

      {comments.length > 0 ? (
        <ul className="space-y-1.5">
          {comments.map((comment) => (
            <li
              key={comment.id}
              className={cn(
                "flex flex-wrap items-center gap-2 rounded-xl border border-line bg-panel px-3 py-1.5 text-xs",
                comment.resolved && "opacity-60",
              )}
            >
              {comment.anchor.kind === "region" ? (
                <SquareDashed className="size-4 shrink-0 text-accent" aria-hidden="true" />
              ) : (
                <MapPin className="size-4 shrink-0 text-accent" aria-hidden="true" />
              )}
              <span className="font-bold text-fg">{comment.authorName}</span>
              <span className="min-w-0 flex-1 break-words text-fg-2">{comment.body}</span>
              {comment.mentions.map((name) => (
                <span
                  key={name}
                  className="rounded-full bg-accent/10 px-2 py-0.5 font-bold text-accent"
                >
                  @{name}
                </span>
              ))}
              {onToggleCommentResolved ? (
                <button
                  type="button"
                  className="inline-flex min-h-11 items-center rounded-lg px-3 font-bold text-accent outline-none hover:bg-accent/10 focus-visible:ring-2 focus-visible:ring-accent"
                  onClick={() => onToggleCommentResolved(comment)}
                >
                  {comment.resolved
                    ? bt("다시 열기", "Reopen")
                    : bt("해결로 표시", "Mark resolved")}
                </button>
              ) : comment.resolved ? (
                <span className="font-bold text-good">{bt("해결됨", "Resolved")}</span>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}

      {decisions.length > 0 ? (
        <ul className="space-y-1.5" aria-label={bt("결정 기록", "Decision log")}>
          {decisions.map((decision) => (
            <li
              key={decision.id}
              className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-fg-2"
            >
              <span className="font-bold text-fg">{decision.actorName}</span>
              <span
                className={cn(
                  "rounded-full border px-2 py-0.5 font-bold",
                  decision.isCurrent
                    ? decision.tone === "success"
                      ? STATUS_CLASS.approved
                      : decision.tone === "danger"
                        ? STATUS_CLASS["changes-requested"]
                        : STATUS_CLASS["review-requested"]
                    : STATUS_CLASS.working,
                )}
              >
                {bt(decision.label.ko, decision.label.en)}
              </span>
              <span className="tabular-nums">
                {hubLabelText(bt, decision.versionLabel)}
                {decision.isCurrent ? "" : bt(" · 구버전", " · older version")}
              </span>
              <time dateTime={decision.createdAt} className="tabular-nums text-fg-3">
                {decision.createdAt.slice(0, 10)}
              </time>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
