import { Compass, ShieldAlert } from "lucide-react";
import { memo } from "react";

import type { FreshIdeasReviewFeedbackSignal } from "./lenses/orthogonal-lenses";

const MOTION_BTN =
  "transition-[background-color,border-color,color,opacity,transform] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none";

export const FreshIdeasReviewFeedbackBanner = memo(function FreshIdeasReviewFeedbackBanner({
  disabled = false,
  reviewFeedback,
  onApplyReviewFocus,
}: {
  readonly disabled?: boolean;
  readonly reviewFeedback: FreshIdeasReviewFeedbackSignal | null | undefined;
  readonly onApplyReviewFocus: (signal: FreshIdeasReviewFeedbackSignal) => void;
}) {
  if (!reviewFeedback || reviewFeedback.openFindingCount <= 0) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      data-testid="fresh-ideas-review-feedback-banner"
      data-recommended-axis={reviewFeedback.recommendedBlindSpotAxis}
      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-accent/45 bg-raised px-3 py-2.5 text-xs text-fg [word-break:keep-all]"
    >
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex flex-wrap items-center gap-1.5">
          <ShieldAlert
            size={14}
            strokeWidth={1.5}
            className={reviewFeedback.criticalCount > 0 ? "shrink-0 text-warn" : "shrink-0 text-accent"}
            aria-hidden
          />
          <span
            data-testid="fresh-ideas-review-feedback-summary"
            className="font-semibold text-fg"
          >
            {reviewFeedback.summaryBadgeKo}
          </span>
          <span className="rounded border border-line bg-card px-1.5 py-0.5 font-mono text-xs tabular-nums text-fg-2">
            열린 검수 {reviewFeedback.openFindingCount}건
          </span>
        </div>
        {reviewFeedback.findingDigestLinesKo.length > 0 ? (
          <p className="line-clamp-2 text-xs leading-4 text-fg-2">
            {reviewFeedback.findingDigestLinesKo.join(" · ")}
          </p>
        ) : null}
      </div>

      <button
        type="button"
        disabled={disabled}
        data-testid="fresh-ideas-apply-review-focus-btn"
        onClick={() => onApplyReviewFocus(reviewFeedback)}
        className={`inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-lg border border-accent bg-card px-3 py-1.5 text-xs font-semibold text-fg hover:bg-panel ${MOTION_BTN}`}
      >
        <Compass size={13} strokeWidth={1.5} className="shrink-0 text-accent" aria-hidden />
        <span>검수 보완 렌즈로 즉시 전환</span>
      </button>
    </div>
  );
});
