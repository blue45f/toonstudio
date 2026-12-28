import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Info,
  PenTool,
} from "lucide-react";

import { cn } from "../../../shared/lib/utils";
import type { PanelLayoutPreset } from "../canvas/panel-layouts";
import { frozenStatus5Text } from "../status-i18n/studio-viewport-chrome-status-i18n";
import type {
  QuickComicPreflightIssue,
  QuickComicPreflightReport,
  QuickComicPreflightSeverity,
} from "./studio-quick-comic-preflight";

export function QuickComicLayoutThumbnail({
  layout,
  className,
}: {
  layout: PanelLayoutPreset;
  className?: string;
}) {
  return (
    <svg
      viewBox={`0 0 720 ${Math.max(1, layout.canvasH)}`}
      preserveAspectRatio="xMidYMid meet"
      className={cn("h-20 w-16 shrink-0 rounded-md bg-canvas p-1", className)}
      aria-hidden="true"
      focusable="false"
    >
      {layout.frames.map((frame, index) => (
        <rect
          key={`${frame.x}-${frame.y}-${index}`}
          x={frame.x}
          y={frame.y}
          width={frame.width}
          height={frame.height}
          rx="8"
          className="fill-panel stroke-fg-3"
          strokeWidth="8"
        />
      ))}
    </svg>
  );
}

function severityLabel(severity: QuickComicPreflightSeverity): string {
  if (severity === "blocker") return "수정 필요";
  if (severity === "warning") return "검토";
  return "참고";
}

function PreflightIssueIcon({ issue }: { issue: QuickComicPreflightIssue }) {
  if (issue.severity === "blocker" || issue.severity === "warning") {
    return <AlertTriangle size={16} aria-hidden="true" />;
  }
  return <Info size={16} aria-hidden="true" />;
}

export function QuickComicPreflightPanel({
  report,
  currentLayoutId,
  compact = false,
  onApplyRecommendation,
  onNormalizeDialogue,
  onSplitDialogue,
}: {
  report: QuickComicPreflightReport;
  currentLayoutId: string;
  compact?: boolean;
  onApplyRecommendation: () => void;
  onNormalizeDialogue: () => void;
  onSplitDialogue: () => void;
}) {
  const recommendationDiffers = report.recommendation.layoutId !== currentLayoutId;
  const visibleIssues = compact ? report.issues.slice(0, 3) : report.issues;
  const hiddenIssueCount = report.issues.length - visibleIssues.length;
  const statusIcon = report.status === "ready"
    ? <CheckCircle2 size={19} aria-hidden="true" />
    : <AlertTriangle size={19} aria-hidden="true" />;

  return (
    <section
      aria-labelledby={compact ? "quick-comic-live-preflight" : "quick-comic-review-preflight"}
      data-studio-comic-preflight="true"
      className={cn(
        "rounded-2xl border p-3.5",
        report.status === "blocked"
          ? "border-danger/45 bg-danger/10"
          : report.status === "review"
            ? "border-warning/45 bg-warning/10"
            : "border-accent/40 bg-accent-soft"
      )}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-2.5">
          <span
            className={cn(
              "mt-0.5 grid size-9 shrink-0 place-items-center rounded-xl",
              report.status === "blocked"
                ? "bg-danger/15 text-danger"
                : report.status === "review"
                  ? "bg-warning/15 text-fg"
                  : "bg-panel text-accent"
            )}
          >
            {statusIcon}
          </span>
          <div className="min-w-0">
            <h4
              id={compact ? "quick-comic-live-preflight" : "quick-comic-review-preflight"}
              className="text-sm font-bold text-fg"
            >
              제작 프리플라이트 · {report.statusLabel}
            </h4>
            <p className="mt-0.5 text-xs leading-relaxed text-fg-2">{report.summary}</p>
          </div>
        </div>
        <div className="rounded-xl border border-line bg-panel px-3 py-2 text-right shadow-sm">
          <p className="text-xs font-semibold uppercase tracking-wide text-fg-3">
            가독성
          </p>
          <p className="text-lg font-bold tabular-nums text-fg">
            {report.score}<span className="text-xs font-semibold text-fg-3">/100</span>
          </p>
        </div>
      </div>

      <dl className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
        <div className="rounded-xl border border-line bg-panel px-2.5 py-2">
          <dt className="text-xs text-fg-3">컷</dt>
          <dd className="mt-0.5 text-sm font-bold tabular-nums text-fg">
            {report.metrics.panelCount}개
          </dd>
        </div>
        <div className="rounded-xl border border-line bg-panel px-2.5 py-2">
          <dt className="text-xs text-fg-3">대사</dt>
          <dd className="mt-0.5 text-sm font-bold tabular-nums text-fg">
            {report.metrics.total}개
          </dd>
        </div>
        <div className="rounded-xl border border-line bg-panel px-2.5 py-2">
          <dt className="text-xs text-fg-3">컷당 최대</dt>
          <dd className="mt-0.5 text-sm font-bold tabular-nums text-fg">
            {report.metrics.maxDialogueInPanel}개
          </dd>
        </div>
        <div className="rounded-xl border border-line bg-panel px-2.5 py-2">
          <dt className="text-xs text-fg-3">가장 긴 대사</dt>
          <dd className="mt-0.5 text-sm font-bold tabular-nums text-fg">
            {report.metrics.maxCharacters}자
          </dd>
        </div>
      </dl>

      <div className="mt-3 rounded-xl border border-line bg-panel p-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <p className="text-xs font-bold text-fg">
              추천 · {report.recommendation.label} ({report.recommendation.frameCount}컷)
            </p>
            <p className="mt-1 text-xs leading-relaxed text-fg-3">
              {report.recommendation.reason}
            </p>
          </div>
          {recommendationDiffers ? (
            <button
              type="button"
              onClick={onApplyRecommendation}
              className="inline-flex min-h-11 shrink-0 items-center justify-center gap-1.5 rounded-xl bg-accent px-3 text-xs font-bold text-on-accent transition-colors hover:bg-accent-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              <PenTool size={15} aria-hidden="true" />
              추천 레이아웃 적용
            </button>
          ) : (
            <span className="inline-flex min-h-8 shrink-0 items-center gap-1 rounded-full bg-accent-soft px-2.5 text-xs font-bold text-accent">
              <Check size={14} aria-hidden="true" />
              추천 구성 사용 중
            </span>
          )}
        </div>
      </div>

      {visibleIssues.length > 0 ? (
        <ul className="mt-3 grid gap-2" aria-label="만화 제작 검수 결과">
          {visibleIssues.map((issue) => (
            <li
              key={issue.id}
              className="flex items-start gap-2.5 rounded-xl border border-line bg-panel px-3 py-2.5"
            >
              <span
                className={cn(
                  "mt-0.5 shrink-0",
                  issue.severity === "blocker"
                    ? "text-danger"
                    : issue.severity === "warning"
                      ? "text-warning"
                      : "text-accent"
                )}
              >
                <PreflightIssueIcon issue={issue} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex flex-wrap items-center gap-1.5">
                  <span className="text-xs font-bold text-fg">{issue.title}</span>
                  <span className="rounded-full border border-line px-1.5 py-0.5 text-xs font-semibold text-fg-3">
                    {severityLabel(issue.severity)}
                  </span>
                </span>
                <span className="mt-0.5 block text-xs leading-relaxed text-fg-3">
                  {issue.detail}
                </span>
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-3 flex items-center gap-2 rounded-xl border border-line bg-panel px-3 py-2.5 text-xs font-semibold text-fg-2">
          <CheckCircle2 size={16} className="text-accent" aria-hidden="true" />
          {frozenStatus5Text("studio.frozenStatus5.quickComic.readabilityOk", "추가로 확인할 가독성 문제가 없어요.")}
        </p>
      )}
      {hiddenIssueCount > 0 ? (
        <p className="mt-2 text-right text-xs text-fg-3">
          미리보기 단계에서 검수 항목 {hiddenIssueCount}개를 더 보여 줘요.
        </p>
      ) : null}

      {report.metrics.total > 0 ? (
        <div className="mt-3 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={onNormalizeDialogue}
            className="inline-flex min-h-11 items-center justify-center rounded-xl border border-line bg-panel px-3 text-xs font-bold text-fg-2 transition-colors hover:bg-raised hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            대사 형식 정리
          </button>
          {report.metrics.longDialogueCount > 0 ? (
            <button
              type="button"
              onClick={onSplitDialogue}
              className="inline-flex min-h-11 items-center justify-center rounded-xl border border-line bg-panel px-3 text-xs font-bold text-fg-2 transition-colors hover:bg-raised hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              긴 대사 자동 나누기
            </button>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
