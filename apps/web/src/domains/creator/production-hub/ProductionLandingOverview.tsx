import { AlertTriangle, ArrowRight, CheckCircle2, ClipboardList, Kanban, MousePointerClick } from "lucide-react";
import { Link } from "react-router-dom";

import type { ProductionPersonalInboxItem, ProductionProjectSummary } from "./production-dashboard-api";
import { formatProductionDay } from "./production-format";
import { useNextProductionRelease } from "./use-next-production-release";
import { productionSurfacePath } from "./production-project-surfaces";
import { ProductionPill } from "./production-ui";
import type { ProductionTone } from "./production-tone";
import { reviewInboxItemHref } from "./review-request-model";
import { needsSeriesAttention } from "./series-status";

import { getCurrentUiLocale, formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";

interface Copy {
  readonly ko: string;
  readonly en: string;
}

/** 작업함 버킷 이름·색 — 랜딩의 내 통합 작업함과 같은 말을 쓴다. */
const BUCKET_COPY: Readonly<Record<ProductionPersonalInboxItem["bucket"], { readonly label: Copy; readonly tone: ProductionTone }>> = {
  dueToday: { label: { ko: "오늘 제출", en: "Due today" }, tone: "danger" },
  inProgress: { label: { ko: "진행 중", en: "In progress" }, tone: "accent" },
  review: { label: { ko: "내 검수", en: "To review" }, tone: "warning" },
  ready: { label: { ko: "시작 가능", en: "Ready" }, tone: "success" },
  waitingInput: { label: { ko: "입력 대기", en: "Waiting for input" }, tone: "warning" },
  blockingOthers: { label: { ko: "다른 작업 차단", en: "Blocking others" }, tone: "danger" },
};

function sum(projects: readonly ProductionProjectSummary[], pick: (project: ProductionProjectSummary) => number): number {
  return projects.reduce((total, project) => total + pick(project), 0);
}

/**
 * 제작 랜딩 첫 화면의 3종 개요: 진행 현황(단계별), 다음 행동 한 가지, 막힌 지점.
 * 전부 포트폴리오 목록·개인 작업함이라는 기존 데이터에서만 계산한다.
 */
export function ProductionLandingOverview({
  projects,
  inboxItems,
}: {
  readonly projects: readonly ProductionProjectSummary[];
  readonly inboxItems: readonly ProductionPersonalInboxItem[];
}) {
  const bt = useBilingual("ProductionLandingOverview");
  const locale = getCurrentUiLocale();
  const activeEpisodes = sum(projects, (project) => project.activeEpisodeCount);
  const reviewWaiting = sum(projects, (project) => project.reviewTaskCount);
  const readyBuffer = sum(projects, (project) => project.readyBufferCount);
  const blocked = sum(projects, (project) => project.blockedTaskCount);
  const overdue = sum(projects, (project) => project.overdueTaskCount);
  const critical = sum(projects, (project) => project.criticalRiskCount);
  const attention = projects.some(needsSeriesAttention);
  const lowestScore = projects.filter((project) => project.healthScore < 64)
    .sort((left, right) => left.healthScore - right.healthScore)[0];

  const nextRelease = useNextProductionRelease(projects, locale);
  const nextAction = inboxItems[0];
  const nextBucket = nextAction ? BUCKET_COPY[nextAction.bucket] : null;
  const worstBlocked = projects.filter((project) => project.blockedTaskCount > 0)
    .sort((left, right) => right.blockedTaskCount - left.blockedTaskCount)[0];
  const mostCritical = projects.filter((project) => project.criticalRiskCount > 0)
    .sort((left, right) => right.criticalRiskCount - left.criticalRiskCount)[0];
  const mostOverdue = projects.filter((project) => project.overdueTaskCount > 0)
    .sort((left, right) => right.overdueTaskCount - left.overdueTaskCount)[0];

  return (
    <div className="mb-2" data-spectrum-domain="collab">
      <h3 className="text-sm font-semibold text-fg">{bt("오늘의 제작 현황", "Production at a glance")}</h3>
      <div className="mt-3 grid gap-4 divide-y divide-line md:grid-cols-3 md:divide-x md:divide-y-0">
        <div className="pt-1 md:pr-4">
          <p className="flex items-center gap-2 text-xs font-semibold text-fg-2">
            <Kanban
              className="size-4"
              style={{ color: "var(--spectrum-pigment-collab, var(--color-cool, var(--color-accent)))" }}
              aria-hidden="true"
            />
            {bt("진행 현황", "Progress")}
          </p>
          <p className="mt-2 text-sm font-semibold tabular-nums text-fg">
            {formatI18nTemplate(bt("작품 {v0}개", "{v0} project(s)"), { v0: projects.length })}
          </p>
          <p className="mt-1 text-xs leading-5 tabular-nums text-fg-2">
            {formatI18nTemplate(bt("만드는 중 {v0}개", "{v0} in progress"), { v0: String(activeEpisodes) })}
            <span>, </span>
            {formatI18nTemplate(bt("검수 대기 {v0}건", "{v0} waiting review"), { v0: String(reviewWaiting) })}
            <span>, </span>
            {formatI18nTemplate(bt("게시 준비 {v0}회", "{v0} ready to publish"), { v0: String(readyBuffer) })}
          </p>
          {nextRelease ? (
            <Link className="series-release" to={productionSurfacePath(nextRelease.project.projectId, "schedule")}>
              <time dateTime={nextRelease.slot.iso}>
                {nextRelease.slot.day}
                <small>{nextRelease.slot.clock ? `${nextRelease.slot.clock} KST` : bt("시간 미정", "Time TBD")}</small>
              </time>
              <span>
                {bt("다음 공개", "Next release")}{" "}
                <strong>{nextRelease.project.title}</strong>
              </span>
              <ArrowRight size={17} aria-hidden="true" />
            </Link>
          ) : <p className="mt-2 text-sm text-fg-2">{bt("다음 공개 일정이 없어요", "No release scheduled")}</p>}
        </div>

        {nextAction && nextBucket ? (
          <Link
            to={reviewInboxItemHref(nextAction)}
            data-spectrum-domain="draw"
            className="group block rounded-xl pt-3 outline-none transition-colors hover:bg-raised/60 focus-visible:ring-2 focus-visible:ring-accent motion-reduce:transition-none md:px-4 md:py-1"
          >
            <p className="flex items-center gap-2 text-xs font-semibold text-fg-2">
              <MousePointerClick
                className="size-4"
                style={{ color: "var(--spectrum-pigment-draw, var(--color-accent))" }}
                aria-hidden="true"
              />
              {bt("먼저 할 일", "Up next")}
            </p>
            <p className="mt-2">
              <ProductionPill tone={nextBucket.tone}>{bt(nextBucket.label.ko, nextBucket.label.en)}</ProductionPill>
            </p>
            <p className="mt-2 line-clamp-2 text-sm font-semibold leading-5 text-fg group-hover:text-accent">{nextAction.taskTitle}</p>
            <p className="mt-1 flex items-center justify-between gap-2 text-xs tabular-nums text-fg-3">
              <span className="truncate">{nextAction.projectTitle} · {bt("마감", "Due")} {formatProductionDay(nextAction.dueAt, bt("미정", "No date"), locale)}</span>
              <ArrowRight className="size-3.5 shrink-0 text-accent transition-transform group-hover:translate-x-0.5 motion-reduce:transition-none" aria-hidden="true" />
            </p>
          </Link>
        ) : (
          <div className="pt-3 md:px-4 md:pt-1">
            <p className="flex items-center gap-2 text-xs font-semibold text-fg-2">
              <MousePointerClick
                className="size-4"
                style={{ color: "var(--spectrum-pigment-draw, var(--color-accent))" }}
                aria-hidden="true"
              />
              {bt("먼저 할 일", "Up next")}
            </p>
            <p className="mt-2 text-sm font-semibold text-fg">{bt("나에게 배정된 일이 없어요", "No tasks assigned to you")}</p>
            <p className="mt-1 text-xs leading-5 text-fg-2">{attention
              ? bt("팀에서 확인할 일이 남아 있어요.", "Your team still has items to check.")
              : bt("작업이 배정되면 마감이 가까운 순서로 보여요.", "New tasks will appear here in deadline order.")}</p>
          </div>
        )}

        <div className="pt-3 md:pl-4 md:pt-1">
          <p className="flex items-center gap-2 text-xs font-semibold text-fg-2">
            {attention
              ? <AlertTriangle className="size-4 text-bad" aria-hidden="true" />
              : <CheckCircle2 className="size-4 text-good" aria-hidden="true" />}
            {bt("확인할 일", "Needs attention")}
          </p>
          {blocked + overdue + critical > 0 ? (
            <>
              <p className="mt-2 text-sm font-semibold tabular-nums text-fg">
                {formatI18nTemplate(bt("막힌 작업 {v0}건 · 기한 초과 {v1}건", "{v0} blocked · {v1} overdue"), { v0: blocked, v1: overdue })}
              </p>
              <p className="mt-1 text-xs leading-5 tabular-nums text-fg-2">
                {critical > 0 ? formatI18nTemplate(bt("위험 신호 {v0}건이 함께 있어요.", "{v0} critical risks alongside."), { v0: String(critical) }) : bt("위험 신호는 없어요.", "No critical risks.")}
                {worstBlocked ? formatI18nTemplate(bt(" 막힌 작업은 {v0}에 가장 많아요.", " {v0} has the most blocked tasks."), { v0: worstBlocked.title }) : null}
              </p>
              {worstBlocked ? (
                <Link
                  className="mr-4 inline-flex min-h-11 items-center gap-1 text-sm font-semibold text-accent hover:underline"
                  to={productionSurfacePath(worstBlocked.projectId, "production", "boardFocus=blocked")}
                >
                  {bt("막힌 작업 보기", "See blocked work")}
                  <ArrowRight className="size-3.5" aria-hidden="true" />
                </Link>
              ) : null}
              {mostCritical ? (
                <Link
                  className="mr-2 inline-flex min-h-11 items-center gap-1 text-sm font-semibold text-accent hover:underline"
                  to={productionSurfacePath(mostCritical.projectId, mostCritical.access?.manage ? "control" : "overview")}
                >
                  {formatI18nTemplate(bt("{v0} 위험 신호 보기", "See risks for {v0}"), { v0: mostCritical.title })}
                  <ArrowRight size={15} aria-hidden="true" />
                </Link>
              ) : null}
              {mostOverdue ? (
                <Link
                  className="mr-2 inline-flex min-h-11 items-center gap-1 text-sm font-semibold text-accent hover:underline"
                  to={productionSurfacePath(mostOverdue.projectId, "production", "boardFocus=overdue")}
                >
                  {formatI18nTemplate(bt("{v0} 기한 지난 작업 보기", "See overdue tasks for {v0}"), { v0: mostOverdue.title })}
                  <ArrowRight size={15} aria-hidden="true" />
                </Link>
              ) : null}
            </>
          ) : lowestScore ? (
            <Link
              className="mt-2 flex min-h-11 items-center gap-2 text-sm font-semibold text-accent hover:underline"
              to={productionSurfacePath(lowestScore.projectId, "overview")}
            >
              {formatI18nTemplate(bt("{v0} 진행 점수 {v1}점 · 일정 확인", "Check {v0} · health score {v1}"), { v0: lowestScore.title, v1: lowestScore.healthScore })}
              <ArrowRight size={15} aria-hidden="true" />
            </Link>
          ) : (
            <>
              <p className="mt-2 flex items-center gap-2 text-sm font-semibold text-fg">
                <ClipboardList className="size-4 text-fg-3" aria-hidden="true" />
                {bt("막힌 작업이 없어요", "Nothing is blocked")}
              </p>
              <p className="mt-1 text-xs leading-5 text-fg-2">{bt("기한이 지난 일이나 중요한 경고가 없어요.", "No past deadlines or critical alerts.")}</p>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
