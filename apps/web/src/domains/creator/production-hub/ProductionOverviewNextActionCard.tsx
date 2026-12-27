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

import {
  ATELIER_EDITORIAL_ASSETS,
  ATELIER_WARM_STYLES,
  type AtelierProcessStageKey,
  summarizeAtelierStages,
} from "./production-atelier-visuals";
import { AtelierProcessRibbon, AtelierStageThumb } from "./ProductionAtelierVisuals";
import { deriveEpisodeOperationsRow } from "./production-episode-operations";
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
  readonly activeStage: AtelierProcessStageKey | null;
  readonly useColorStage: boolean;
}

const ARCHIVED_STATUSES = new Set(["cancelled", "out-of-scope"]);

/**
 * 프로젝트 개요 첫 화면의 따뜻한 종이 톤 "지금 할 일" 카드 1개 + 공정 색띠 + 상태 카드 3개.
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
  const activeTaskProcessKeys = aggregate.tasks
    .filter((task) => !ARCHIVED_STATUSES.has(task.status))
    .map((task) => task.processKey);
  const stageSummaries = summarizeAtelierStages(activeTaskProcessKeys);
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
          detail: bt("첫 뼈대를 세우면 다음 작업이 가볍게 이어져요.", "A clear outline keeps every stage calm and steady."),
          ctaLabel: bt("기획부터 시작하기", "Start with planning"),
          href: productionSurfacePath(projectId, "planning"),
          activeStage: "storyboard",
          useColorStage: false,
        };
      case "answer-question": {
        const episode = aggregate.episodes.find((entry) => entry.episodeId === nextStep.episodeId);
        const blocker = episode ? deriveEpisodeOperationsRow(aggregate, episode, now, bt) : null;
        const blockerDday = blocker && blocker.daysUntilRelease !== null
          ? formatProductionDday(blocker.daysUntilRelease, bt)
          : null;
        return {
          badge: bt("진행 막힘", "Blocking"),
          tone: "danger",
          headline: nextStep.text,
          detail: blockerDday
            ? formatI18nTemplate(bt("{v0} 마감 전에 답이 필요해요.", "Needs an answer before {v0}."), { v0: blockerDday })
            : blocker
              ? formatI18nTemplate(bt("{v0} 회차에서 답변이 필요해요.", "Needs an answer for {v0}."), { v0: blocker.title })
              : bt("답변하면 다음 공정이 바로 이어져요.", "Answer to unblock the next stage."),
          ctaLabel: bt("막힌 질문에 답하기", "Answer the blocking question"),
          href: productionEpisodeRoomPath(projectId, nextStep.episodeId),
          activeStage: "line-art",
          useColorStage: false,
        };
      }
      case "overdue":
        return {
          badge: bt("기한 초과", "Overdue"),
          tone: "danger",
          headline: formatI18nTemplate(bt("기한이 지난 작업 {v0}건을 먼저 챙겨요", "Clear {v0} overdue task(s) first"), { v0: nextStep.count }),
          detail: bt("밀린 일부터 정리하면 연재 흐름이 편안해져요.", "Clearing late tasks keeps the release pace steady."),
          ctaLabel: formatI18nTemplate(bt("기한 지난 작업 {v0}건 보기", "See {v0} overdue tasks"), { v0: nextStep.count }),
          href: productionSurfacePath(projectId, "production", "boardFocus=overdue"),
          activeStage: "color",
          useColorStage: true,
        };
      case "review":
        return {
          badge: bt("검수 대기", "In review"),
          tone: "warning",
          headline: formatI18nTemplate(bt("검수를 기다리는 작업 {v0}건이 있어요", "{v0} item(s) waiting for review"), { v0: nextStep.count }),
          detail: bt("제출본을 보고 승인이나 수정 메모를 남겨요.", "Review submissions to approve or share edits."),
          ctaLabel: formatI18nTemplate(bt("검수 대기 {v0}건 확인", "Check {v0} review(s) waiting"), { v0: nextStep.count }),
          href: productionSurfacePath(projectId, "review"),
          activeStage: "finish",
          useColorStage: true,
        };
      case "board":
        return {
          badge: empty ? bt("시작 준비", "Ready to start") : bt("진행 중", "In progress"),
          tone: "accent",
          headline: empty
            ? bt("첫 제작 작업을 올려 시작해요", "Add your first task on the board")
            : urgentEpisode
              ? formatI18nTemplate(bt("{v0} 작업을 이어서 진행해요", "Continue work on {v0}"), { v0: urgentEpisode.title })
              : bt("제작 보드에서 다음 작업을 골라요", "Pick the next task on the board"),
          detail: dday
            ? formatI18nTemplate(bt("다음 마감까지 {v0} 남았어요.", "Next deadline: {v0}."), { v0: dday })
            : bt("지금 막힌 작업이나 급한 일정이 없어요.", "No blockers or urgent alerts right now."),
          ctaLabel: empty ? bt("제작 보드에서 시작하기", "Start on the board") : bt("제작 보드 열기", "Open the board"),
          href: productionSurfacePath(projectId, "production"),
          activeStage: empty ? "storyboard" : "line-art",
          useColorStage: false,
        };
    }
  })();

  const heroAsset = action.useColorStage
    ? ATELIER_EDITORIAL_ASSETS.colorStage
    : ATELIER_EDITORIAL_ASSETS.inkStage;
  const hasIssues = progress.blocked + overdueCount > 0;

  return (
    <section
      aria-label={bt("지금 할 일과 진행 요약", "Next action and status summary")}
      data-production-overview-focus=""
      className="space-y-4"
    >
      <div
        data-production-next-action="overview"
        className="overflow-hidden rounded-2xl"
        style={ATELIER_WARM_STYLES.heroPaper}
      >
        <div className="h-1 w-full" style={ATELIER_WARM_STYLES.hairlineRibbon} aria-hidden="true" />
        <div className="space-y-4 p-4 sm:p-5">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex min-w-0 flex-1 items-start gap-3.5 sm:items-center">
              <AtelierStageThumb
                src={heroAsset.src}
                alt={action.useColorStage
                  ? bt("햇살 드는 창가 책상 위의 채색 원고와 수채 팔레트", "Colored manuscript and watercolor palette on a sunlit desk")
                  : bt("원목 책상 위 펜과 잉크로 다듬은 선화 원고", "Line-art manuscript with dip pen and ink on a wooden desk")}
                width={heroAsset.width}
                height={heroAsset.height}
                fallbackLabel={bt("원고 책상", "Drafting desk")}
                className="hidden aspect-[16/9] w-32 shrink-0 sm:block"
              />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-fg-2 [word-break:keep-all]">
                    <MousePointerClick className="size-4 text-accent" aria-hidden="true" />
                    {bt("지금 할 일", "Do this next")}
                  </span>
                  <ProductionPill tone={action.tone} className="border-transparent">
                    {action.badge}
                  </ProductionPill>
                </div>
                <p className="mt-2 line-clamp-2 text-base font-bold leading-6 text-fg [word-break:keep-all]">
                  {action.headline}
                </p>
                <p className="mt-1 line-clamp-2 text-xs leading-5 text-fg-2 [word-break:keep-all]">
                  {action.detail}
                </p>
              </div>
            </div>
            <Link
              to={action.href}
              className={buttonClass({ className: "min-h-11 shrink-0 gap-1.5 [word-break:keep-all]" })}
            >
              {action.ctaLabel}
              <ArrowRight className="size-4" aria-hidden="true" />
            </Link>
          </div>

          <div className="border-t border-line/40 pt-3">
            <AtelierProcessRibbon
              stages={stageSummaries}
              activeKey={action.activeStage}
              showCounts={!empty}
            />
          </div>
        </div>
      </div>

      <dl className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div
          data-production-status-card="progress"
          className="relative overflow-hidden rounded-2xl p-4 pt-5"
          style={ATELIER_WARM_STYLES.cardPaper}
        >
          <span className="absolute inset-x-0 top-0 h-1" style={ATELIER_WARM_STYLES.colorBand} aria-hidden="true" />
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

        <div
          data-production-status-card="attention"
          className="relative overflow-hidden rounded-2xl p-4 pt-5"
          style={ATELIER_WARM_STYLES.cardPaper}
        >
          <span
            className="absolute inset-x-0 top-0 h-1"
            style={hasIssues ? ATELIER_WARM_STYLES.badBand : ATELIER_WARM_STYLES.finishBand}
            aria-hidden="true"
          />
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

        <div
          data-production-status-card="review"
          className="relative overflow-hidden rounded-2xl p-4 pt-5"
          style={ATELIER_WARM_STYLES.cardPaper}
        >
          <span className="absolute inset-x-0 top-0 h-1" style={ATELIER_WARM_STYLES.storyBand} aria-hidden="true" />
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
