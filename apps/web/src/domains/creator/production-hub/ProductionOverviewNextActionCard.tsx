import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  CircleDashed,
  ClipboardCheck,
  MousePointerClick,
} from "lucide-react";
import { Link } from "react-router-dom";

import type { ProductionProjectAggregate } from "@toonstudio/contracts/production";

import { formatProductionDday } from "./production-format";
import {
  deriveDashboardEpisodes,
  deriveDashboardNextStep,
  deriveDashboardProgress,
} from "./production-project-dashboard-model";
import { productionEpisodeRoomPath, productionSurfacePath } from "./production-project-surfaces";
import type { ProductionTone } from "./production-tone";
import { ProductionPill } from "./production-ui";
import { productionTaskIsOverdue } from "./production-workboard-model";

import { buttonClass } from "@/shared/components/ui/button-utils";
import { formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";

interface NextActionCardModel {
  readonly badge: string;
  readonly tone: ProductionTone;
  readonly headline: string;
  readonly detail: string;
  readonly ctaLabel: string;
  readonly href: string;
}

/**
 * 프로젝트 개요 첫 화면의 "지금 할 일" 다음 행동 카드 1개 + 상태 카드 3개.
 * 모든 값은 기존 aggregate 파생 모델에서만 계산하며 새 서버 요청을 만들지 않는다.
 */
export function ProductionOverviewNextActionCard({
  aggregate,
  now: nowProp,
}: {
  readonly aggregate: ProductionProjectAggregate;
  readonly now?: Date;
}) {
  const bt = useBilingual("ProductionOverviewNextActionCard");
  const now = nowProp ?? new Date();
  const progress = deriveDashboardProgress(aggregate);
  const urgentEpisode = deriveDashboardEpisodes(aggregate, now)[0] ?? null;
  const nextStep = deriveDashboardNextStep(aggregate, progress, now);
  const overdueCount = aggregate.tasks.filter((task) => productionTaskIsOverdue(task, now.getTime())).length;
  const projectId = aggregate.projectId;
  const empty = progress.total === 0;
  const dday = urgentEpisode && urgentEpisode.daysUntilRelease !== null
    ? formatProductionDday(urgentEpisode.daysUntilRelease, bt)
    : null;

  const action: NextActionCardModel = (() => {
    switch (nextStep.kind) {
      case "planning":
        return {
          badge: bt("기획 시작", "Start planning"),
          tone: "accent",
          headline: bt("작품 개요와 회차 계획을 먼저 정해요", "Set the brief and episode plan first"),
          detail: bt("기획 기준이 잡히면 다음 공정이 매끄럽게 이어져요.", "Clear planning keeps later stages aligned."),
          ctaLabel: bt("기획부터 시작하기", "Start with planning"),
          href: productionSurfacePath(projectId, "planning"),
        };
      case "answer-question":
        return {
          badge: bt("진행 막힘", "Blocking"),
          tone: "danger",
          headline: nextStep.text,
          detail: urgentEpisode
            ? formatI18nTemplate(bt("{v0} 마감 전에 답이 필요해요.", "Needs an answer before {v0}."), { v0: dday ?? urgentEpisode.title })
            : bt("답변하면 다음 공정이 바로 이어져요.", "Answer to unblock the next stage."),
          ctaLabel: bt("막힌 질문에 답하기", "Answer the blocking question"),
          href: productionEpisodeRoomPath(projectId, nextStep.episodeId),
        };
      case "overdue":
        return {
          badge: bt("기한 초과", "Overdue"),
          tone: "danger",
          headline: formatI18nTemplate(bt("기한이 지난 작업 {v0}건을 먼저 정리해요", "Clear {v0} overdue task(s) first"), { v0: nextStep.count }),
          detail: bt("지연된 작업을 정리하면 연재 일정이 안정돼요.", "Clearing late tasks keeps the release schedule steady."),
          ctaLabel: formatI18nTemplate(bt("기한 지난 작업 {v0}건 보기", "See {v0} overdue tasks"), { v0: nextStep.count }),
          href: productionSurfacePath(projectId, "production", "boardFocus=overdue"),
        };
      case "review":
        return {
          badge: bt("검수 대기", "In review"),
          tone: "warning",
          headline: formatI18nTemplate(bt("검수를 기다리는 작업 {v0}건이 있어요", "{v0} item(s) waiting for review"), { v0: nextStep.count }),
          detail: bt("제출본을 확인해 승인하거나 수정 요청을 남겨 주세요.", "Approve submissions or leave change requests."),
          ctaLabel: formatI18nTemplate(bt("검수 대기 {v0}건 확인", "Check {v0} review(s) waiting"), { v0: nextStep.count }),
          href: productionSurfacePath(projectId, "review"),
        };
      case "board":
        return {
          badge: empty ? bt("시작 준비", "Ready to start") : bt("진행 중", "In progress"),
          tone: "accent",
          headline: empty
            ? bt("첫 제작 작업을 등록해 시작해요", "Add your first task on the board")
            : urgentEpisode
              ? formatI18nTemplate(bt("{v0} 작업을 이어서 진행해요", "Continue work on {v0}"), { v0: urgentEpisode.title })
              : bt("제작 보드에서 다음 작업을 고르세요", "Pick the next task on the board"),
          detail: dday
            ? formatI18nTemplate(bt("다음 마감까지 {v0} 남았어요.", "Next deadline: {v0}."), { v0: dday })
            : bt("막힌 작업이나 긴급 경고가 없어요.", "No blockers or urgent alerts right now."),
          ctaLabel: empty ? bt("제작 보드에서 시작하기", "Start on the board") : bt("제작 보드 열기", "Open the board"),
          href: productionSurfacePath(projectId, "production"),
        };
    }
  })();

  const hasIssues = progress.blocked + overdueCount > 0;

  return (
    <section
      aria-label={bt("지금 할 일과 진행 요약", "Next action and status summary")}
      data-production-overview-focus=""
      className="space-y-3"
    >
      <div
        data-production-next-action="overview"
        className="flex flex-col gap-3 rounded-2xl border border-line bg-card p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5"
      >
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-fg-2 [word-break:keep-all]">
              <MousePointerClick className="size-4 text-accent" aria-hidden="true" />
              {bt("지금 할 일", "Do this next")}
            </span>
            <ProductionPill tone={action.tone}>{action.badge}</ProductionPill>
          </div>
          <p className="mt-2 line-clamp-2 text-base font-bold leading-6 text-fg [word-break:keep-all]">
            {action.headline}
          </p>
          <p className="mt-1 line-clamp-2 text-xs leading-5 text-fg-2 [word-break:keep-all]">
            {action.detail}
          </p>
        </div>
        <Link
          to={action.href}
          className={buttonClass({ className: "min-h-11 shrink-0 gap-1.5 [word-break:keep-all]" })}
        >
          {action.ctaLabel}
          <ArrowRight className="size-4" aria-hidden="true" />
        </Link>
      </div>

      <dl className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div data-production-status-card="progress" className="rounded-xl border border-line bg-card p-3.5">
          <dt className="flex items-center gap-1.5 text-xs font-semibold text-fg-2 [word-break:keep-all]">
            <CircleDashed className="size-4 text-accent" aria-hidden="true" />
            {bt("진행률", "Progress")}
          </dt>
          <dd className="mt-1.5 text-lg font-bold tabular-nums text-fg">
            {empty ? bt("시작 전", "Not started") : `${progress.percent}%`}
          </dd>
          <dd className="mt-0.5 truncate text-xs tabular-nums text-fg-2">
            {empty
              ? bt("등록된 작업 없음", "No tasks yet")
              : formatI18nTemplate(bt("{v0}/{v1} 완료", "{v0}/{v1} done"), { v0: progress.completed, v1: progress.total })}
          </dd>
        </div>

        <div data-production-status-card="attention" className="rounded-xl border border-line bg-card p-3.5">
          <dt className="flex items-center gap-1.5 text-xs font-semibold text-fg-2 [word-break:keep-all]">
            {hasIssues
              ? <AlertTriangle className="size-4 text-bad" aria-hidden="true" />
              : <CheckCircle2 className="size-4 text-good" aria-hidden="true" />}
            {bt("확인할 일", "Needs attention")}
          </dt>
          <dd className="mt-1.5 text-base font-bold tabular-nums text-fg [word-break:keep-all]">
            {hasIssues
              ? formatI18nTemplate(bt("막힘 {v0} · 지연 {v1}", "{v0} blocked · {v1} overdue"), { v0: progress.blocked, v1: overdueCount })
              : bt("막힘 없음", "All clear")}
          </dd>
          <dd className="mt-0.5 truncate text-xs text-fg-2 [word-break:keep-all]">
            {hasIssues
              ? bt("우선 해결이 필요해요", "Resolve before handoff")
              : bt("기한 지난 작업 없음", "No overdue tasks")}
          </dd>
        </div>

        <div data-production-status-card="review" className="rounded-xl border border-line bg-card p-3.5">
          <dt className="flex items-center gap-1.5 text-xs font-semibold text-fg-2 [word-break:keep-all]">
            <ClipboardCheck className="size-4 text-fg-2" aria-hidden="true" />
            {bt("검수 · 다음 마감", "Reviews & deadline")}
          </dt>
          <dd className="mt-1.5 text-base font-bold tabular-nums text-fg [word-break:keep-all]">
            {formatI18nTemplate(bt("검수 대기 {v0}건", "{v0} in review"), { v0: progress.inReview })}
          </dd>
          <dd className="mt-0.5 truncate text-xs tabular-nums text-fg-2">
            {urgentEpisode
              ? `${urgentEpisode.title} · ${dday ?? bt("마감 미정", "No deadline")}`
              : bt("예정 마감 없음", "No upcoming deadline")}
          </dd>
        </div>
      </dl>
    </section>
  );
}
