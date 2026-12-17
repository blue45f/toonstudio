import { AlertTriangle, CalendarClock, CheckCircle2, ChevronDown, ChevronRight, Compass } from "lucide-react";
import { Suspense, useMemo, useState } from "react";
import { Link } from "react-router-dom";

import type { ProductionProjectAggregate } from "@toonstudio/contracts/production";

import {
  buildStageDeadlinePlan,
  type EpisodeReleaseSource,
  type StageDeadlineBufferLevel,
  type StageDeadlineStatus,
} from "./production-stage-deadline-plan";

import { buttonClass } from "@/shared/components/ui/button-utils";
import { lazyRetry } from "@/shared/lib/lazy-retry";
import { cn } from "@/shared/lib/utils";
import { hubText } from "./production-hub-text";
import { formatI18nTemplate, getCurrentUiLocale } from "@/shared/lib/i18n-bilingual-copy";

const LazyStudioRoleAiRescuePanel = lazyRetry(
  () =>
    import("../role-ai-rescue-kit/StudioRoleAiRescuePanel").then((module) => ({
      default: module.StudioRoleAiRescuePanel,
    })),
  "StudioRoleAiRescuePanel",
);

const RELEASE_SOURCE_LABELS: Readonly<Record<EpisodeReleaseSource, string>> = {
  "release-plan": "게시 캘린더 예약 기준",
  "episode-plan": "회차 게시 계획 기준",
  "publication-task": "게시 작업 마감 기준",
  none: "게시 일정 없음",
};

const STAGE_STATUS_LABELS: Readonly<Record<StageDeadlineStatus, string>> = {
  done: "완료",
  overdue: "권장 마감 지남",
  "due-soon": "권장 마감 임박",
  upcoming: "예정",
  unplanned: "일정 미정",
};

const STAGE_STATUS_STYLES: Readonly<Record<StageDeadlineStatus, string>> = {
  done: "border-good/35 bg-good/10 text-good",
  overdue: "border-bad/40 bg-bad/10 text-bad",
  "due-soon": "border-warn/40 bg-warn/10 text-warn",
  upcoming: "border-line bg-raised text-fg-2",
  unplanned: "border-line bg-raised text-fg-3",
};

const BUFFER_STYLES: Readonly<Record<StageDeadlineBufferLevel, string>> = {
  ready: "border-good/35 bg-good/10",
  safe: "border-cool/35 bg-cool/10",
  tight: "border-warn/40 bg-warn/10",
  exhausted: "border-bad/40 bg-bad/10",
  unplanned: "border-line bg-panel",
};

const DATE_LABEL_OPTIONS: Intl.DateTimeFormatOptions = { month: "numeric", day: "numeric", weekday: "short" };

function formatDate(value: string | null): string {
  if (!value) return hubText("미정");
  const date = new Date(value);
  return Number.isFinite(date.getTime())
    ? new Intl.DateTimeFormat(getCurrentUiLocale(), DATE_LABEL_OPTIONS).format(date)
    : hubText("미정");
}

function relativeDays(days: number | null): string {
  if (days === null) return "";
  if (days < 0) return `${Math.abs(days)}일 지남`;
  if (days === 0) return "오늘";
  return `D-${days}`;
}

/**
 * 회차 카드의 게시 역산 일정: 게시 캘린더에서 온 게시일을 기준으로 단계별
 * 권장 마감과 버퍼 경고를 보여 준다. 계획이 없으면(게시 완료·회차 없음)
 * 아무것도 그리지 않는다.
 */
export function ProductionStageDeadlinePlan({
  aggregate,
  episodeId,
}: {
  readonly aggregate: ProductionProjectAggregate;
  readonly episodeId: string;
}) {
  const [roleAiPanelOpen, setRoleAiPanelOpen] = useState(false);
  const plan = useMemo(
    () => buildStageDeadlinePlan(aggregate, episodeId),
    [aggregate, episodeId],
  );
  if (!plan) return null;
  const warning = plan.bufferLevel === "exhausted" || plan.bufferLevel === "tight";
  const scheduleHref = `/production/projects/${encodeURIComponent(aggregate.projectId)}/schedule`;

  return (
    <section aria-label={hubText("게시 역산 일정")} className={cn("mt-3 rounded-xl border p-3", BUFFER_STYLES[plan.bufferLevel])}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="flex items-center gap-1.5 text-xs font-bold text-fg">
          <CalendarClock className="size-3.5 text-fg-3" aria-hidden="true" />
          {hubText("게시 역산 일정")}
          <span className="rounded-full border border-line bg-card px-2 py-0.5 text-xs font-bold text-fg-2">
            {RELEASE_SOURCE_LABELS[plan.releaseSource]}
          </span>
        </p>
        <div className="flex items-center gap-2">
          {plan.bufferDays !== null ? (
            <span className={cn("text-xs font-bold", warning ? "text-warn" : "text-fg")}>
              {formatI18nTemplate(hubText("버퍼 {v0}일"), { v0: plan.bufferDays })}
            </span>
          ) : null}
          <Link className={buttonClass({ variant: "outline", size: "sm" })} to={scheduleHref}>
            {hubText("제작 캘린더에서 보기")}{" "}<ChevronRight className="size-3.5" aria-hidden="true" />
          </Link>
        </div>
      </div>

      {plan.warnings.length > 0 ? (
        <ul className="mt-2 space-y-1 text-xs leading-5 text-fg-2" role={warning ? "alert" : undefined}>
          {plan.warnings.map((message) => (
            <li key={message} className="flex gap-2">
              {warning
                ? <AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-warn" aria-hidden="true" />
                : <CheckCircle2 className="mt-0.5 size-3.5 shrink-0 text-good" aria-hidden="true" />}
              <span>{message}</span>
            </li>
          ))}
        </ul>
      ) : null}

      <ol className="mt-3 grid gap-1.5 sm:grid-cols-2 xl:grid-cols-3">
        {plan.stages.map((stage) => (
          <li
            key={stage.processKey}
            className={cn(
              "flex items-center justify-between gap-2 rounded-lg border border-line/70 bg-card/70 px-2.5 py-2",
              stage.status === "overdue" && "border-bad/40",
            )}
          >
            <div className="min-w-0">
              <p className="truncate text-xs font-bold text-fg">{stage.label}</p>
              <p className="mt-0.5 text-xs text-fg-3">
                {formatI18nTemplate(hubText("권장 {v0}{v1}{v2}"), { v0: formatDate(stage.recommendedDueAt), v1: stage.daysUntilRecommended !== null && !stage.done ? ` · ${relativeDays(stage.daysUntilRecommended)}` : "", v2: stage.driftDays !== null && stage.driftDays !== 0
                  ? formatI18nTemplate(hubText(" · 계획 {v0}"), { v0: formatDate(stage.plannedDueAt) })
                  : "" })}
              </p>
            </div>
            <span className={cn(
              "shrink-0 rounded-full border px-1.5 py-0.5 text-xs font-bold",
              STAGE_STATUS_STYLES[stage.status],
            )}>
              {STAGE_STATUS_LABELS[stage.status]}
            </span>
          </li>
        ))}
      </ol>

      <details
        data-testid="studio-role-ai-rescue-disclosure"
        className="group/role-ai-rescue mt-3 rounded-xl border border-line bg-panel"
        aria-label={hubText("7대 직군별 AI 특화 자동화 · 6대 작가 노가다 박멸 보정 스위트")}
        onToggle={(event) => setRoleAiPanelOpen(event.currentTarget.open)}
      >
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-xl px-3.5 py-2.5 text-xs font-bold text-fg outline-none focus-visible:ring-2 focus-visible:ring-accent [&::-webkit-details-marker]:hidden">
          <span className="flex min-w-0 items-center gap-2">
            <Compass className="size-4 shrink-0 text-accent" aria-hidden="true" />
            <span className="min-w-0 [word-break:keep-all]">
              {hubText("7대 직군별 AI 특화 자동화 · 6대 작가 노가다 박멸 보정 스위트")}
            </span>
          </span>
          <ChevronDown
            className="size-4 shrink-0 text-fg-3 transition-transform group-open/role-ai-rescue:rotate-180 motion-reduce:transition-none"
            aria-hidden="true"
          />
        </summary>
        {roleAiPanelOpen ? (
          <div className="border-t border-line p-3">
            <Suspense
              fallback={
                <div role="status" className="rounded-lg border border-line bg-card p-3 text-xs text-fg-2">
                  {hubText("7대 직군별 AI 자동화 · 6대 노가다 박멸 보정 스위트를 불러오는 중이에요.")}
                </div>
              }
            >
              <LazyStudioRoleAiRescuePanel />
            </Suspense>
          </div>
        ) : null}
      </details>
    </section>
  );
}
