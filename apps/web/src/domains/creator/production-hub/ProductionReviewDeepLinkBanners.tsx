import {
  AlertTriangle,
  Check,
  Columns2,
  Copy,
  History,
  Link2,
  MessageCirclePlus,
  MessagesSquare,
  RefreshCw,
  Send,
  ShieldAlert,
} from "lucide-react";
import { useState } from "react";

import type { ClarificationThread, CutPlan, Submission } from "@toonstudio/contracts/production";

import { buttonClass } from "@/shared/components/ui/button-utils";
import { copyText } from "@/shared/lib/copy-text";
import { formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

import type { StaleSubmissionDecisionNotice } from "./production-concurrent-review-guard";
import type { SubmissionRevisionFreshness } from "./production-review-deep-link-model";
import {
  formatPreservedDraftClipboardText,
  type PreservedDraftEntry,
  type RoleTransitionSummary,
} from "./production-role-transition-model";
import { hubText } from "./production-hub-text";

const FOCUS_OUTLINE =
  "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";
const BANNER_BTN_HEIGHT =
  "h-auto min-h-9 py-1.5 pointer-coarse:min-h-11 [word-break:keep-all]";

export function ProductionRoleTransitionBanner({
  transition,
  preservedEntries = [],
  onDismiss,
  testId = "production-role-transition-banner",
  copyTestId = "production-copy-preserved-draft",
  className = "mt-3",
}: {
  readonly transition: RoleTransitionSummary;
  readonly preservedEntries?: readonly PreservedDraftEntry[];
  readonly onDismiss?: () => void;
  readonly testId?: string;
  readonly copyTestId?: string;
  readonly className?: string;
}) {
  const bt = useBilingual("ProductionReviewDeepLinkBanners.roleTransition");
  const [copied, setCopied] = useState(false);
  const [copyFailed, setCopyFailed] = useState(false);
  const clipboardText = formatPreservedDraftClipboardText(preservedEntries);
  const nonEmptyCount = preservedEntries.filter((entry) => entry.value.trim().length > 0).length;

  const handleCopy = async () => {
    if (!clipboardText) return;
    const ok = await copyText(clipboardText);
    setCopied(ok);
    setCopyFailed(!ok);
  };

  return (
    <div
      role="status"
      data-testid={testId}
      data-role-direction={transition.direction}
      data-preserved-draft-copied={copied ? "true" : "false"}
      className={cn(
        "flex flex-wrap items-center justify-between gap-3 rounded-xl border p-3 text-xs text-fg",
        transition.direction === "downgraded"
          ? "border-warn/50 bg-warn/15"
          : "border-accent/45 bg-accent-soft/45",
        className,
      )}
    >
      <div className="min-w-0 flex-1 space-y-1">
        <p className="flex flex-wrap items-center gap-1.5 font-semibold text-fg [word-break:keep-all]">
          <ShieldAlert className="size-4 shrink-0 text-accent" aria-hidden="true" />
          <span>
            {formatI18nTemplate(bt("역할 변경 안내: {v0} → {v1}", "Role changed: {v0} → {v1}"), { v0: bt(transition.previousRoleKo, transition.previousRoleEn), v1: bt(transition.currentRoleKo, transition.currentRoleEn) })}
          </span>
        </p>
        <p className="leading-5 text-fg-2 [word-break:keep-all]">
          <strong className="text-fg">{bt("다음 가능한 행동:", "Next available actions:")}</strong>{" "}
          {bt(transition.nextActionsKo, transition.nextActionsEn)}
        </p>
        {nonEmptyCount > 0 ? (
          <p className="text-xs font-semibold tabular-nums text-fg-2 [word-break:keep-all]">
            {formatI18nTemplate(bt("적던 내용 {v0}건을 지우지 않고 그대로 남겨 두었어요.", "Preserved {v0} authored draft(s) in place."), { v0: nonEmptyCount })}
          </p>
        ) : null}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {clipboardText ? (<>
          <button
            type="button"
            data-testid={copyTestId}
            onClick={() => void handleCopy()}
            className={buttonClass({ variant: "outline", size: "sm", className: `${BANNER_BTN_HEIGHT} gap-1.5 text-xs` })}
          >
            {copied ? <Check className="size-3.5 text-good" aria-hidden="true" /> : <Copy className="size-3.5" aria-hidden="true" />}
            {copied
              ? bt("남은 작성 내용 복사됨", "Preserved draft copied")
              : bt("남은 작성 내용 복사", "Copy preserved draft")}
          </button>
          {copyFailed ? <span role="alert" className="text-xs font-semibold text-bad [word-break:keep-all]">{bt("복사하지 못했어요. 작성 내용을 직접 선택해 복사해 주세요.", "Could not copy. Select your draft text and copy it manually.")}</span> : null}
        </>) : null}
        {onDismiss ? (
          <button
            type="button"
            onClick={onDismiss}
            className={buttonClass({ variant: "ghost", size: "sm", className: `${BANNER_BTN_HEIGHT} text-xs` })}
          >
            {bt("확인", "Dismiss")}
          </button>
        ) : null}
      </div>
    </div>
  );
}

export function ProductionReviewCutCard({
  cut,
  selected,
  issues,
  revisionLabel,
  muted = false,
  onSelect,
}: {
  readonly cut: CutPlan;
  readonly selected: boolean;
  readonly issues: number;
  readonly revisionLabel: string;
  readonly muted?: boolean;
  readonly onSelect: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      aria-label={formatI18nTemplate(hubText("{v0} 검수 선택"), { v0: cut.cutId })}
      onClick={onSelect}
      className={cn(
        "relative min-h-48 w-full overflow-hidden rounded-xl border bg-gradient-to-br from-raised via-panel to-accent-soft text-left transition-colors",
        FOCUS_OUTLINE,
        selected ? "border-accent" : "border-line hover:border-accent/45",
        muted && "opacity-55 grayscale-[35%]",
      )}
    >
      <div className="absolute left-[8%] top-[10%] h-[34%] w-[44%] rounded-[55%_45%_48%_52%] border border-line-strong/50 bg-card/65" />
      <div className="absolute bottom-[18%] right-[10%] h-[42%] w-[35%] rounded-t-full border border-line-strong/45 bg-raised/75" />
      <div className="absolute inset-x-3 bottom-3 rounded-lg border border-line/70 bg-card/90 p-2">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-accent">{cut.cutId}</span>
          <span className="text-xs text-fg-3">{revisionLabel}</span>
        </div>
        <p className="mt-1 text-xs font-semibold text-fg">{cut.framing}</p>
        <p className="mt-1 line-clamp-1 text-xs text-fg-3">{cut.camera}</p>
      </div>
      {issues > 0 ? (
        <span
          className="absolute right-3 top-3 flex size-7 items-center justify-center rounded-full border-2 border-card bg-bad text-xs font-semibold text-on-accent"
          aria-label={formatI18nTemplate(hubText("{v0}개 검수 이슈"), { v0: String(issues) })}
        >
          {issues}
        </span>
      ) : null}
    </button>
  );
}

export function ProductionStaleDecisionBanner({
  notice,
  onOpenLatest,
  onDismiss,
}: {
  readonly notice: StaleSubmissionDecisionNotice;
  readonly onOpenLatest: (submissionId: string) => void;
  readonly onDismiss: () => void;
}) {
  const bt = useBilingual("ProductionReviewDeepLinkBanners.staleDecision");
  const latestRev = notice.latestSubmission?.revisionRef.revision ?? null;
  const actionKo = notice.value === "approve" || notice.value === "approve-with-conditions" ? "승인" : "수정 요청";
  const actionEn = notice.value === "approve" || notice.value === "approve-with-conditions" ? "approval" : "change request";

  return (
    <div
      role="alert"
      data-review-stale-decision-notice="true"
      className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-warn/50 bg-warn/15 p-3 text-xs text-fg"
    >
      <div className="min-w-0 flex-1 space-y-1">
        <p className="flex flex-wrap items-center gap-1.5 font-semibold text-warn [word-break:keep-all]">
          <ShieldAlert className="size-4 shrink-0" aria-hidden="true" />
          <span>
            {formatI18nTemplate(bt("구버전({v0}차 제출본) {v1}으로 기록됨 · {v2} 승인으로 반영되지 않음", "Recorded as older rev. {v0} {v1} · NOT counted as {v2} approval"), { v0: String(notice.staleRevisionNumber), v1: bt(actionKo, actionEn), v2: String(latestRev ? formatI18nTemplate(bt("최신본({v0}차)", "latest rev. {v0}"), { v0: String(latestRev) }) : bt("최신본", "latest")) })}
          </span>
        </p>
        <p className="leading-5 text-fg-2 [word-break:keep-all]">
          {formatI18nTemplate(bt("검수하는 사이 새 제출본{v0}이 올라왔어요. 최신본을 덮어쓰지 않고 {v1}차 이전 기록에만 남겼어요.", "A newer submission{v0} arrived while you were reviewing. Your response stayed on rev. {v1} and did not overwrite the latest state."), { v0: latestRev ? formatI18nTemplate(bt("({v0}차 · {v1})", " (rev. {v0} · {v1})"), { v0: latestRev, v1: String(notice.latestSubmission?.revisionRef.id ?? "") }) : "", v1: notice.staleRevisionNumber })}
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {notice.latestSubmission ? (
          <button
            type="button"
            data-review-open-latest-from-stale="true"
            onClick={() => onOpenLatest(notice.latestSubmission!.id)}
            className={buttonClass({ size: "sm", className: `${BANNER_BTN_HEIGHT} gap-1.5 text-xs` })}
          >
            {formatI18nTemplate(bt("최신본({v0}차) 열기", "Open latest (rev. {v0})"), { v0: notice.latestSubmission.revisionRef.revision })}
          </button>
        ) : null}
        <button
          type="button"
          onClick={onDismiss}
          className={buttonClass({ variant: "outline", size: "sm", className: `${BANNER_BTN_HEIGHT} text-xs` })}
        >
          {bt("확인", "Dismiss")}
        </button>
      </div>
    </div>
  );
}

export interface ProductionWorkspaceDeepLinkBannersProps {
  readonly episodeId: string;
  readonly cutId: string | null;
  readonly submission: Submission | null;
  readonly freshness: SubmissionRevisionFreshness;
  readonly linkMismatchMessages: readonly string[];
  readonly roleTransition?: RoleTransitionSummary | null;
  readonly preservedDraftEntries?: readonly PreservedDraftEntry[];
  readonly onDismissRoleTransition?: () => void;
  readonly onSwitchToLatest: (latestSubmissionId: string) => void;
  readonly onCompareMode: () => void;
}

export function ProductionWorkspaceDeepLinkBanners({
  episodeId,
  cutId,
  submission,
  freshness,
  linkMismatchMessages,
  roleTransition = null,
  preservedDraftEntries = [],
  onDismissRoleTransition,
  onSwitchToLatest,
  onCompareMode,
}: ProductionWorkspaceDeepLinkBannersProps) {
  const bt = useBilingual("ProductionReviewDeepLinkBanners.workspace");
  return (
    <>
      {roleTransition ? (
        <ProductionRoleTransitionBanner
          transition={roleTransition}
          preservedEntries={preservedDraftEntries}
          onDismiss={onDismissRoleTransition}
        />
      ) : null}
      {freshness.kind === "historical" && submission ? (
        <div
          role="region"
          aria-label={bt("이전 고정 리비전 열람 안내", "Historical pinned revision notice")}
          data-review-revision-freshness="historical"
          className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-warn/45 bg-warn/10 p-3 text-xs text-fg"
        >
          <div className="min-w-0 flex-1 space-y-1">
            <p className="flex flex-wrap items-center gap-1.5 font-semibold text-warn [word-break:keep-all]">
              <History className="size-4 shrink-0" aria-hidden="true" />
              <span>{bt("이전 버전 보는 중 · 최신본 아님", "Viewing older version · NOT the latest")}</span>
            </p>
            <p className="leading-5 text-fg-2 [word-break:keep-all]">
              {freshness.latestSubmission
                ? formatI18nTemplate(bt("지금 보는 버전은 {v0} · {v1} · {v2}차({v3})예요. 최신본은 {v4}차({v5})이며, 이전 버전에서는 승인할 수 없어요.", "Viewing {v0} · {v1} · rev {v2} ({v3}). The latest is rev {v4} ({v5}); approval is locked on older versions."), { v0: String(episodeId), v1: String((cutId ?? bt("컷 미선택", "no-cut"))), v2: String(submission.revisionRef.revision), v3: String(submission.revisionRef.id), v4: String(freshness.latestSubmission.revisionRef.revision), v5: String(freshness.latestSubmission.revisionRef.id) })
                : formatI18nTemplate(bt("최신본이 아닌 이전 버전({v0})을 보고 있어요. 이전 버전에서는 승인할 수 없어요.", "Viewing an older version ({v0}). Approval is locked on older versions."), { v0: submission.revisionRef.id })}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {freshness.latestSubmission ? (
              <button
                type="button"
                data-review-switch-to-latest="true"
                onClick={() => onSwitchToLatest(freshness.latestSubmission!.id)}
                className={buttonClass({ size: "sm", className: `${BANNER_BTN_HEIGHT} gap-1.5 text-xs` })}
              >
                {formatI18nTemplate(bt("최신본({v0}차) 열기", "Open latest (rev {v0})"), { v0: freshness.latestSubmission.revisionRef.revision })}
              </button>
            ) : null}
            <button
              type="button"
              onClick={onCompareMode}
              className={buttonClass({ variant: "outline", size: "sm", className: `${BANNER_BTN_HEIGHT} gap-1 text-xs` })}
            >
              <Columns2 className="size-3.5" aria-hidden="true" />
              {bt("기준·제출 나란히 보기", "Side-by-side compare")}
            </button>
          </div>
        </div>
      ) : freshness.kind === "latest" && submission ? (
        <div
          data-review-revision-freshness="latest"
          className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-good/30 bg-good/5 px-3 py-2 text-xs text-fg-2"
        >
          <span className="inline-flex flex-wrap items-center gap-1.5 font-semibold text-fg [word-break:keep-all]">
            <Link2 className="size-3.5 text-good" aria-hidden="true" />
            {formatI18nTemplate(bt("최신 제출본 · {v0} · {v1} · {v2}차({v3})", "Latest submission · {v0} · {v1} · rev {v2} ({v3})"), { v0: String(episodeId), v1: String((cutId ?? bt("컷 없음", "no-cut"))), v2: String(submission.revisionRef.revision), v3: String(submission.revisionRef.id) })}
          </span>
        </div>
      ) : null}
      {linkMismatchMessages.length > 0 ? (
        <div role="alert" data-review-link-mismatch="true" className="mt-3 rounded-xl border border-bad/35 bg-bad/10 p-3 text-xs text-fg">
          {linkMismatchMessages.map((msg) => (
            <p key={msg} className="font-semibold leading-5">{msg}</p>
          ))}
        </div>
      ) : null}
    </>
  );
}

export interface ProductionCollabHubDeepLinkBannerProps {
  readonly episodeId: string;
  readonly selectedCutId: string;
  readonly viewedRevisionId: string;
  readonly latestRevisionId: string;
  readonly isHistorical: boolean;
  readonly mismatchMessage: string | null;
  readonly reviewCopied: boolean;
  readonly onCopyReviewLink: () => void;
  readonly onSwitchToLatest: () => void;
}

export function ProductionCollabHubDeepLinkBanner({
  episodeId,
  selectedCutId,
  viewedRevisionId,
  latestRevisionId,
  isHistorical,
  mismatchMessage,
  reviewCopied,
  onCopyReviewLink,
  onSwitchToLatest,
}: ProductionCollabHubDeepLinkBannerProps) {
  const bt = useBilingual("ProductionReviewDeepLinkBanners.collabHub");
  return (
    <div className="mt-3 space-y-2">
      <div
        data-collab-review-freshness={isHistorical ? "historical" : "latest"}
        data-collab-episode-id={episodeId}
        data-collab-cut-id={selectedCutId}
        data-collab-revision-id={viewedRevisionId}
        className={
          isHistorical
            ? "flex flex-wrap items-center justify-between gap-2 rounded-xl border border-warn/45 bg-warn/10 px-3 py-2.5 text-xs text-fg"
            : "flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-panel px-3 py-2 text-xs text-fg-2"
        }
      >
        <div className="min-w-0 flex-1">
          {isHistorical ? (
            <p className="font-semibold text-warn [word-break:keep-all]">
              {formatI18nTemplate(bt("이전 버전 보는 중 ({v0} · {v1} · {v2}) · 최신본은 {v3} (승인 잠금)", "Viewing older version ({v0} · {v1} · {v2}) · latest is {v3} (approval locked)"), { v0: episodeId, v1: selectedCutId, v2: viewedRevisionId, v3: latestRevisionId })}
            </p>
          ) : (
            <p className="font-semibold text-fg [word-break:keep-all]">
              {formatI18nTemplate(bt("현재 보는 검수본: {v0} · {v1} · 최신 {v2}", "Current review copy: {v0} · {v1} · latest {v2}"), { v0: episodeId, v1: selectedCutId, v2: viewedRevisionId })}
            </p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {isHistorical ? (
            <button
              type="button"
              data-testid="collab-hub-switch-latest-revision"
              onClick={onSwitchToLatest}
              className={buttonClass({ size: "sm", className: `${BANNER_BTN_HEIGHT} px-2.5 text-xs` })}
            >
              {formatI18nTemplate(bt("최신본({v0})으로 전환", "Switch to latest ({v0})"), { v0: latestRevisionId })}
            </button>
          ) : null}
          <button
            type="button"
            data-testid="collab-hub-copy-review-link"
            onClick={onCopyReviewLink}
            className={buttonClass({ variant: "outline", size: "sm", className: `${BANNER_BTN_HEIGHT} gap-1 px-2.5 text-xs` })}
          >
            {reviewCopied ? <Check size={12} aria-hidden="true" /> : <Copy size={12} aria-hidden="true" />}
            {reviewCopied ? bt("검수 링크 복사됨", "Review link copied") : bt("검수 링크 복사", "Copy review link")}
          </button>
        </div>
      </div>
      {mismatchMessage ? (
        <p role="alert" data-collab-link-mismatch="true" className="rounded-xl border border-bad/35 bg-bad/10 px-3 py-2 text-xs font-bold text-fg">
          {mismatchMessage}
        </p>
      ) : null}
    </div>
  );
}

export function ProductionReviewClarificationCards({
  selectedCut,
  comment,
  blocking,
  pending,
  canEdit,
  canCompose,
  composeUnavailableText,
  retryAvailable,
  clarifications,
  emptyOpenQuestionsText,
  partyLabelForAssignment,
  onChangeComment,
  onChangeBlocking,
  onSubmitClarification,
}: {
  readonly selectedCut: CutPlan | null;
  readonly comment: string;
  readonly blocking: boolean;
  readonly pending: boolean;
  readonly canEdit: boolean;
  readonly canCompose: boolean;
  readonly composeUnavailableText?: string | null;
  readonly retryAvailable: boolean;
  readonly clarifications: readonly ClarificationThread[];
  readonly emptyOpenQuestionsText: string;
  readonly partyLabelForAssignment: (assignmentId: string) => string;
  readonly onChangeComment: (next: string) => void;
  readonly onChangeBlocking: (next: boolean) => void;
  readonly onSubmitClarification: () => void;
}) {
  const bt = useBilingual("ProductionReviewDeepLinkBanners.clarification");
  const openOrAnswered = clarifications.filter(
    (entry) => entry.status === "open" || entry.status === "answered",
  );
  return (
    <>
      <section className="rounded-2xl border border-line bg-card p-3">
        <div className="flex items-center gap-2">
          <MessageCirclePlus className="size-4 text-accent" aria-hidden="true" />
          <h3 className="text-xs font-semibold text-fg">{hubText("컷 위치 질문")}</h3>
        </div>
        <p className="mt-1 text-xs leading-5 text-fg-3">
          {composeUnavailableText ?? (selectedCut ? formatI18nTemplate(hubText("{v0}에 고정돼요."), { v0: selectedCut.cutId }) : hubText("먼저 컷을 선택하세요."))}
        </p>
        <textarea
          aria-label={hubText("검수 질문")}
          value={comment}
          onChange={(event) => onChangeComment(event.target.value)}
          rows={3}
          disabled={pending || !canEdit || !canCompose}
          placeholder={hubText("수정 이유나 확인할 의도를 입력하세요.")}
          className={cn("mt-3 w-full resize-y rounded-xl border border-line bg-panel p-3 text-xs leading-5 text-fg focus:border-accent/50 disabled:opacity-60", FOCUS_OUTLINE)}
        />
        <label className="min-h-11 mt-2 flex items-center gap-2 text-xs text-fg-2 [word-break:keep-all]">
          <input
            type="checkbox"
            checked={blocking}
            disabled={pending || !canEdit}
            onChange={(event) => onChangeBlocking(event.target.checked)}
            className={cn("size-4 rounded border-line accent-[rgb(var(--accent))]", FOCUS_OUTLINE)}
          />
          {hubText("답변 전 다음 공정 차단")}
        </label>
        <button
          type="button"
          className={cn(buttonClass({ size: "sm", className: BANNER_BTN_HEIGHT }), "mt-3 w-full")}
          disabled={pending || !canEdit || !comment.trim() || !canCompose}
          onClick={onSubmitClarification}
        >
          <Send className="size-4" aria-hidden="true" />
          {pending ? bt("전송 중…", "Sending…") : hubText("질문 추가")}
        </button>
        {retryAvailable && !pending && comment.trim() ? (
          <div className="mt-2 rounded-xl border border-warn/35 bg-warn/10 p-2.5 text-xs text-fg-2">
            <p className="leading-4 [word-break:keep-all]">
              {bt(
                "적던 내용을 그대로 남겨 두었어요. 다시 보내도 중복으로 쌓이지 않아요.",
                "Your input is preserved. Retrying will not create a duplicate comment.",
              )}
            </p>
            <button
              type="button"
              data-testid="review-retry-clarification-btn"
              disabled={!canEdit || !canCompose}
              onClick={onSubmitClarification}
              className={buttonClass({ variant: "outline", size: "sm", className: `mt-2 ${BANNER_BTN_HEIGHT} w-full gap-1 text-xs` })}
            >
              <RefreshCw className="size-3.5" aria-hidden="true" />
              {bt("같은 질문 다시 보내기", "Retry sending same question")}
            </button>
          </div>
        ) : null}
      </section>

      <section className="rounded-2xl border border-line bg-card p-3">
        <div className="flex items-center gap-2">
          <MessagesSquare className="size-4 text-accent" aria-hidden="true" />
          <h3 className="text-xs font-semibold text-fg">{hubText("열린 이슈")}</h3>
        </div>
        <div className="mt-3 space-y-2">
          {openOrAnswered.map((entry) => (
            <div
              key={entry.id}
              data-clarification-id={entry.id}
              className={cn("rounded-xl border p-2.5", entry.blocking ? "border-bad/30 bg-bad/10" : "border-line bg-panel")}
            >
              <div className="flex items-center gap-2">
                {entry.blocking ? <AlertTriangle className="size-3.5 text-bad" /> : <MessagesSquare className="size-3.5 text-fg-3" />}
                <span
                  className={cn(
                    "inline-flex min-h-6 items-center rounded-full border px-2 py-0.5 text-xs font-semibold",
                    entry.blocking ? "border-bad/35 bg-bad/10 text-bad" : "border-line bg-raised text-fg-2",
                  )}
                >
                  {entry.scope.id}
                </span>
              </div>
              <p className="mt-2 text-xs font-semibold leading-5 text-fg">{entry.question}</p>
              <p className="mt-1 text-xs text-fg-3">
                {partyLabelForAssignment(entry.askedByAssignmentId)} → {partyLabelForAssignment(entry.answerOwnerAssignmentId)}
              </p>
            </div>
          ))}
          {openOrAnswered.length === 0 ? (
            <div className="rounded-xl border border-dashed border-line p-3 text-center text-xs text-fg-3">
              {emptyOpenQuestionsText}
            </div>
          ) : null}
        </div>
      </section>
    </>
  );
}
