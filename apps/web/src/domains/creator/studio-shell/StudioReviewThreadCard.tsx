import { CheckCircle2, RefreshCcw } from "lucide-react";

import { buttonClass } from "@/shared/components/ui/button-utils";
import {
  useBilingualI18nRevision,
  useBilingualLocalizer,
} from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

import type { StudioReviewThread } from "../studio-review-workflow";

export function ReviewStat({
  label,
  value,
}: {
  readonly label: string;
  readonly value: string | number;
}) {
  useBilingualI18nRevision();
  return (
    <div className="rounded-xl border border-line bg-panel p-3">
      <p className="text-[0.65rem] text-fg-3">{label}</p>
      <b className="mt-1 block truncate text-lg text-fg">{value}</b>
    </div>
  );
}

export function ReviewThreadCard({
  thread,
  locale: _locale,
  highlighted,
  canResolve,
  onFocusPin,
  onResolve,
  onReopen,
}: {
  readonly thread: StudioReviewThread;
  readonly locale: "ko" | "en";
  readonly highlighted: boolean;
  readonly canResolve: boolean;
  readonly onFocusPin: () => void;
  readonly onResolve: () => void;
  readonly onReopen: () => void;
}) {
  const bt = useBilingualLocalizer("studioReview.thread");
  return (
    <article
      data-testid={`review-thread-card-${thread.id}`}
      className={cn(
        "rounded-xl border p-3 transition-colors",
        thread.status === "resolved"
          ? "border-success/25 bg-success-soft/10"
          : thread.kind === "change-request"
            ? "border-danger/30 bg-danger-soft/10"
            : "border-line bg-card",
        highlighted && "ring-2 ring-accent",
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[0.62rem] font-black uppercase tracking-wide text-accent">
            {thread.kind}
          </span>
          <b className="ml-1 text-xs text-fg">{thread.targetId}</b>
          {thread.pinCoordinate ? (
            <button
              type="button"
              onClick={onFocusPin}
              className="rounded-full border border-line bg-panel px-2 py-0.5 text-[0.62rem] font-semibold text-fg-3 hover:border-accent/45 hover:text-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              {`${thread.pinCoordinate.cutId} (${Math.round(thread.pinCoordinate.xPercent)}%, ${Math.round(thread.pinCoordinate.yPercent)}%)`}
            </button>
          ) : null}
        </div>
        <span className="text-[0.65rem] font-bold text-fg-3">
          {thread.status === "resolved"
            ? (bt("해결됨", "Resolved"))
            : (bt("열림", "Open"))}
        </span>
      </div>
      <p className="mt-2 text-sm leading-6 text-fg-2">{thread.messages.at(-1)?.body}</p>
      {thread.status === "open" && canResolve ? (
        <button
          type="button"
          data-testid={`review-resolve-btn-${thread.id}`}
          onClick={(event) => {
            event.stopPropagation();
            onResolve();
          }}
          className={buttonClass({ variant: "quiet", size: "sm", className: "mt-2 gap-1.5" })}
        >
          <CheckCircle2 size={14} aria-hidden="true" />
          {bt("해결 완료", "Resolve")}
        </button>
      ) : thread.status === "resolved" && canResolve ? (
        <button
          type="button"
          data-testid={`review-reopen-btn-${thread.id}`}
          onClick={(event) => {
            event.stopPropagation();
            onReopen();
          }}
          className={buttonClass({ variant: "quiet", size: "sm", className: "mt-2 gap-1.5" })}
        >
          <RefreshCcw size={14} aria-hidden="true" />
          {bt("다시 열기", "Reopen")}
        </button>
      ) : null}
    </article>
  );
}
