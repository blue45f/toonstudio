import { Lock } from "lucide-react";
import type { ReactElement } from "react";

import { PAGE_REVIEW_STATUS_LABELS, type PageReviewStatus } from "../studio-page-review";
import {
  STORYBOARD_PRIORITY_LABELS,
  STORYBOARD_READINESS_ISSUE_LABELS,
  type StoryboardControlRoomRow,
  type StoryboardPriority,
} from "../planning/storyboard-control-room";
import type { StoryboardGridPage } from "./studio-storyboard-control-room-constants";

import { cn } from "@/shared/lib/utils";

const REVIEW_TONE: Record<PageReviewStatus, string> = {
  draft: "border-line bg-panel/90 text-fg",
  "needs-review": "border-cool/40 bg-cool/15 text-cool",
  "changes-requested": "border-bad/40 bg-bad/15 text-bad",
  approved: "border-good/40 bg-good/15 text-good",
};

const PRIORITY_TONE: Record<StoryboardPriority, string> = {
  blocker: "border-bad/40 bg-bad/15 text-bad",
  attention: "border-warn/40 bg-warn/15 text-warn",
  ready: "border-good/40 bg-good/15 text-good",
};

export function MetricButton({
  label,
  value,
  active = false,
  onClick,
  title,
}: {
  label: string;
  value: string | number;
  active?: boolean;
  onClick?: () => void;
  title?: string;
}): ReactElement {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      title={title}
      className={cn(
        "min-w-[6.75rem] rounded-xl border px-3 py-2 text-left transition-colors",
        active ? "border-accent bg-accent-soft text-accent" : "border-line bg-card/70 text-fg-2 hover:border-accent/50 hover:bg-raised/70",
      )}
    >
      <span className="block text-xs font-semibold text-fg-3">{label}</span>
      <strong className="mt-0.5 block text-sm tabular-nums text-fg">{value}</strong>
    </button>
  );
}

export function ReviewBadge({ status, locked }: { status: PageReviewStatus; locked: boolean }): ReactElement {
  return (
    <span className={cn("inline-flex max-w-full items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-semibold", REVIEW_TONE[status])}>
      {locked ? <Lock size={10} aria-hidden /> : null}
      <span className="truncate">{PAGE_REVIEW_STATUS_LABELS[status]}</span>
    </span>
  );
}

export function PriorityBadge({ priority, issues }: Pick<StoryboardControlRoomRow<StoryboardGridPage>, "priority" | "issues">): ReactElement {
  const issueLabel = issues.map((issue) => STORYBOARD_READINESS_ISSUE_LABELS[issue]).join(" · ");
  return (
    <span className={cn("inline-flex max-w-full items-center rounded-full border px-2 py-0.5 text-xs font-semibold", PRIORITY_TONE[priority])} title={issueLabel || "진단 이슈 없음"}>
      {STORYBOARD_PRIORITY_LABELS[priority]}
    </span>
  );
}
