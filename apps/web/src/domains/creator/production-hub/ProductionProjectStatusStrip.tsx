import { ArrowRight, CalendarClock, CircleDashed, ClipboardCheck, OctagonAlert, type LucideIcon } from "lucide-react";
import { Fragment, useMemo } from "react";
import { Link } from "react-router-dom";

import type { ProductionProjectAggregate } from "@toonstudio/contracts/production";

import { ProductionPickerSheet } from "./ProductionPickerSheet";
import { ProductionRing } from "./ProductionRing";
import { formatProductionDday } from "./production-format";
import { deriveProductionOperationsOverview } from "./production-episode-operations";
import { deriveDashboardEpisodes, deriveDashboardNextStep, deriveDashboardProgress } from "./production-project-dashboard-model";
import { productionEpisodeRoomPath, productionSurfacePath } from "./production-project-surfaces";

import { buttonClass } from "@/shared/components/ui/button-utils";
import { formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";

/** 길에는 가장 급한 회차를 가운데 두고 이만큼만 세운다. 나머지는 회차 화면에 있다. */
const ROAD_STOPS = 3;

function StatusLink({ icon: Icon, label, value, to }: {
  readonly icon: LucideIcon;
  readonly label: string;
  readonly value: string;
  readonly to: string;
}) {
  return (
    <Link to={to} className="production-route__link w-full justify-between">
      <span className="inline-flex min-w-0 items-center gap-2"><Icon className="size-5 shrink-0 text-fg-2" aria-hidden="true" /><span className="truncate">{label}</span></span>
      <span className="shrink-0 tabular-nums text-fg-2">{value}</span>
    </Link>
  );
}

/**
 * 어느 화면에서나 보이는 도식 한 줄: 회차 길(진행만큼 채워진 고리, 막힌 회차 표시, 가장 급한 회차)과
 * 다음 할 일 하나. 길을 누르면 진행·막힘·검수 대기·마감으로 가는 판이 열린다.
 * 새 상태를 만들지 않고 aggregate 파생만 쓴다. 작업이 없으면 없다고 적는다.
 */
export function ProductionProjectStatusStrip({
  aggregate,
  showNextAction = true,
}: {
  readonly aggregate: ProductionProjectAggregate;
  /** 개요 화면처럼 본문 상단 "지금 할 일" 카드가 주 CTA를 맡을 때는 중복 버튼을 숨긴다. */
  readonly showNextAction?: boolean;
}) {
  const bt = useBilingual("ProductionProjectStatusStrip");
  const { progress, urgent, nextStep, stops } = useMemo(() => {
    const now = new Date();
    const progressNow = deriveDashboardProgress(aggregate);
    const urgentEpisode = deriveDashboardEpisodes(aggregate, now)[0] ?? null;
    const rows = [...deriveProductionOperationsOverview(aggregate, now).rows]
      .filter((row) => row.episode.state !== "cancelled")
      .sort((left, right) => (left.episodeNumber ?? Number.MAX_SAFE_INTEGER) - (right.episodeNumber ?? Number.MAX_SAFE_INTEGER));
    const at = rows.findIndex((row) => row.episode.episodeId === urgentEpisode?.episodeId);
    const from = Math.min(Math.max(0, at - 1), Math.max(0, rows.length - ROAD_STOPS));
    return {
      progress: progressNow,
      urgent: urgentEpisode,
      nextStep: deriveDashboardNextStep(aggregate, progressNow, now),
      stops: rows.slice(from, from + ROAD_STOPS),
    };
  }, [aggregate]);
  const projectId = aggregate.projectId;
  const empty = progress.total === 0;
  const dday = urgent && urgent.daysUntilRelease !== null ? formatProductionDday(urgent.daysUntilRelease, bt) : null;

  const nextAction = (() => {
    switch (nextStep.kind) {
      case "planning":
        return { label: bt("기획부터 시작하기", "Start with planning"), href: productionSurfacePath(projectId, "planning") };
      case "answer-question":
        return { label: bt("막힌 질문에 답하기", "Answer the blocking question"), href: productionEpisodeRoomPath(projectId, nextStep.episodeId) };
      case "overdue":
        return { label: formatI18nTemplate(bt("기한 지난 작업 {v0}건 보기", "See {v0} overdue tasks"), { v0: nextStep.count }), href: productionSurfacePath(projectId, "production", "boardFocus=overdue") };
      case "review":
        return { label: formatI18nTemplate(bt("검수 대기 {v0}건 확인", "Check {v0} review(s) waiting"), { v0: nextStep.count }), href: productionSurfacePath(projectId, "review") };
      case "board":
        return { label: empty ? bt("제작 보드에서 시작하기", "Start on the board") : bt("제작 보드 열기", "Open the board"), href: productionSurfacePath(projectId, "production") };
    }
  })();

  const doneText = formatI18nTemplate(bt("{v0}/{v1} 완료", "{v0}/{v1} done"), { v0: progress.completed, v1: progress.total });
  const summary = [
    doneText,
    progress.blocked > 0 ? formatI18nTemplate(bt("막힌 작업 {v0}", "{v0} blocked"), { v0: progress.blocked }) : null,
    progress.inReview > 0 ? formatI18nTemplate(bt("검수 대기 {v0}", "{v0} in review"), { v0: progress.inReview }) : null,
    dday,
  ].filter(Boolean).join(", ");

  return (
    <section aria-label={bt("프로젝트 현황", "Project status")} data-production-status-strip="" className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5">
      {empty ? (
        <span className="text-sm font-semibold text-fg-2">{bt("아직 등록된 작업이 없어요", "No tasks yet")}</span>
      ) : (
        <ProductionPickerSheet
          title={bt("지금 상황", "Where things stand")}
          triggerLabel={formatI18nTemplate(bt("지금 상황: {v0}", "Where things stand: {v0}"), { v0: summary })}
          triggerClassName="flex min-h-12 flex-wrap items-center gap-2 rounded-lg text-fg outline-none focus-visible:ring-2 focus-visible:ring-accent"
          trigger={(
            <>
              <span className="production-road" aria-hidden="true">
                {stops.map((row, index) => (
                  <Fragment key={row.episode.episodeId}>
                    {index > 0 ? <span className="production-road__link" /> : null}
                    <ProductionRing
                      percent={row.episode.state === "published" ? 100 : row.progressPercent}
                      now={row.episode.episodeId === urgent?.episodeId}
                      blocked={row.episode.openBlockerCount > 0}
                    >
                      {row.episodeNumber ?? index + 1}
                    </ProductionRing>
                  </Fragment>
                ))}
              </span>
              {dday ? <span className="whitespace-nowrap text-sm font-bold tabular-nums">{dday}</span> : null}
            </>
          )}
        >
          <div
            role="progressbar"
            aria-label={bt("전체 작업 진행률", "Overall task progress")}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={progress.percent}
            className="mx-2.5 mb-2 h-2 overflow-hidden rounded-full bg-raised"
          >
            <span className="block h-full rounded-full bg-accent" style={{ width: `${progress.percent}%` }} />
          </div>
          <StatusLink icon={CircleDashed} label={bt("진행", "Progress")} value={doneText} to={productionSurfacePath(projectId, "production")} />
          {progress.blocked > 0 ? <StatusLink icon={OctagonAlert} label={bt("막힌 작업", "Blocked")} value={String(progress.blocked)} to={productionSurfacePath(projectId, "production", "boardFocus=blocked")} /> : null}
          {progress.inReview > 0 ? <StatusLink icon={ClipboardCheck} label={bt("검수 대기", "In review")} value={String(progress.inReview)} to={productionSurfacePath(projectId, "review")} /> : null}
          {urgent ? <StatusLink icon={CalendarClock} label={urgent.title} value={dday ?? bt("마감 없음", "No deadline")} to={productionEpisodeRoomPath(projectId, urgent.episodeId)} /> : null}
        </ProductionPickerSheet>
      )}
      {showNextAction ? (
        <Link className={buttonClass({ size: "sm", className: "min-h-11 max-w-full gap-1.5 whitespace-normal text-center [word-break:keep-all]" })} to={nextAction.href}>
          {nextAction.label}
          <ArrowRight className="size-4" aria-hidden="true" />
        </Link>
      ) : null}
    </section>
  );
}
