import { AlertTriangle, ArrowRight, CalendarClock, CheckCircle2, ClipboardList, Kanban, MousePointerClick } from "lucide-react";
import { Link } from "react-router-dom";

import type { ProductionPersonalInboxItem, ProductionProjectSummary } from "./production-dashboard-api";
import { formatProductionDay } from "./production-format";
import { useNextProductionRelease } from "./use-next-production-release";
import { productionSurfacePath } from "./production-project-surfaces";
import { ProductionHubDisclosure } from "./ProductionHubDisclosure";
import { ProductionPill } from "./production-ui";
import type { ProductionTone } from "./production-tone";
import { reviewInboxItemHref } from "./review-request-model";
import { needsSeriesAttention } from "./series-status";

import { buttonClass } from "@/shared/components/ui/button-utils";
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
 * 제작 랜딩 현황 요약: "지금 할 일" 다음 행동 카드 1개 + 상태 카드 3개(진행 현황·다음 공개·확인할 일).
 * 작품별 상세 지표 표는 닫힌 단일 깊이 <details>로 접어 첫 화면 밀도를 낮춘다.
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
    <div className="mb-2 space-y-3" data-spectrum-domain="collab">
      <h3 className="text-sm font-semibold text-fg [word-break:keep-all]">{bt("오늘의 제작 현황", "Production at a glance")}</h3>

      <div
        data-spectrum-domain="draw"
        data-production-next-action="landing"
        className="flex flex-col gap-3 rounded-2xl border border-line bg-card p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5"
      >
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-fg-2 [word-break:keep-all]">
              <MousePointerClick
                className="size-4"
                style={{ color: "var(--spectrum-pigment-draw, var(--color-accent))" }}
                aria-hidden="true"
              />
              {bt("지금 할 일", "Do this next")}
            </span>
            {nextAction && nextBucket ? (
              <ProductionPill tone={nextBucket.tone}>{bt(nextBucket.label.ko, nextBucket.label.en)}</ProductionPill>
            ) : null}
          </div>
          {nextAction && nextBucket ? (
            <>
              <p className="mt-2 line-clamp-2 text-base font-bold leading-6 text-fg [word-break:keep-all]">
                {nextAction.taskTitle}
              </p>
              <p className="mt-1 truncate text-xs tabular-nums text-fg-2 [word-break:keep-all]">
                {nextAction.projectTitle} · {bt("마감", "Due")} {formatProductionDay(nextAction.dueAt, bt("미정", "No date"), locale)}
              </p>
            </>
          ) : (
            <>
              <p className="mt-2 text-base font-bold text-fg [word-break:keep-all]">{bt("나에게 배정된 일이 없어요", "No tasks assigned to you")}</p>
              <p className="mt-1 line-clamp-2 text-xs leading-5 text-fg-2 [word-break:keep-all]">
                {attention
                  ? bt("팀에서 확인할 일이 남아 있어요.", "Your team still has items to check.")
                  : bt("작업이 배정되면 마감이 가까운 순서로 보여요.", "New tasks will appear here in deadline order.")}
              </p>
            </>
          )}
        </div>
        {nextAction && nextBucket ? (
          <Link
            to={reviewInboxItemHref(nextAction)}
            aria-label={`${nextAction.taskTitle} · ${bt("바로 열기", "Open now")}`}
            className={buttonClass({ className: "min-h-11 shrink-0 gap-1.5 [word-break:keep-all]" })}
          >
            {bt("바로 열기", "Open now")}
            <ArrowRight className="size-4" aria-hidden="true" />
          </Link>
        ) : null}
      </div>

      <div className="grid gap-3 md:grid-cols-3">
        <div data-production-status-card="progress" className="rounded-xl border border-line bg-card p-4">
          <p className="flex items-center gap-2 text-xs font-semibold text-fg-2 [word-break:keep-all]">
            <Kanban
              className="size-4"
              style={{ color: "var(--spectrum-pigment-collab, var(--color-cool, var(--color-accent)))" }}
              aria-hidden="true"
            />
            {bt("진행 현황", "Progress")}
          </p>
          <p className="mt-2 text-base font-bold tabular-nums text-fg [word-break:keep-all]">
            {formatI18nTemplate(bt("작품 {v0}개", "{v0} project(s)"), { v0: projects.length })}
          </p>
          <p className="mt-1 line-clamp-2 text-xs leading-5 tabular-nums text-fg-2 [word-break:keep-all]">
            {formatI18nTemplate(bt("만드는 중 {v0}개", "{v0} in progress"), { v0: String(activeEpisodes) })}
            <span>, </span>
            {formatI18nTemplate(bt("검수 대기 {v0}건", "{v0} waiting review"), { v0: String(reviewWaiting) })}
            <span>, </span>
            {formatI18nTemplate(bt("게시 준비 {v0}회", "{v0} ready to publish"), { v0: String(readyBuffer) })}
          </p>
        </div>

        <div data-production-status-card="release" className="rounded-xl border border-line bg-card p-4">
          <p className="flex items-center gap-2 text-xs font-semibold text-fg-2 [word-break:keep-all]">
            <CalendarClock
              className="size-4"
              style={{ color: "var(--spectrum-pigment-collab, var(--color-cool, var(--color-accent)))" }}
              aria-hidden="true"
            />
            {bt("다음 공개", "Next release")}
          </p>
          {nextRelease ? (
            <Link className="series-release !mt-2 min-h-11" to={productionSurfacePath(nextRelease.project.projectId, "schedule")}>
              <time dateTime={nextRelease.slot.iso}>
                {nextRelease.slot.day}
                <small>{nextRelease.slot.clock ? `${nextRelease.slot.clock} KST` : bt("시간 미정", "Time TBD")}</small>
              </time>
              <span className="[word-break:keep-all]">
                {bt("다음 공개", "Next release")}{" "}
                <strong>{nextRelease.project.title}</strong>
              </span>
              <ArrowRight size={17} aria-hidden="true" />
            </Link>
          ) : (
            <p className="mt-2 text-sm font-semibold text-fg-2 [word-break:keep-all]">{bt("다음 공개 일정이 없어요", "No release scheduled")}</p>
          )}
        </div>

        <div data-production-status-card="attention" className="rounded-xl border border-line bg-card p-4">
          <p className="flex items-center gap-2 text-xs font-semibold text-fg-2 [word-break:keep-all]">
            {attention
              ? <AlertTriangle className="size-4 text-bad" aria-hidden="true" />
              : <CheckCircle2 className="size-4 text-good" aria-hidden="true" />}
            {bt("확인할 일", "Needs attention")}
          </p>
          {blocked + overdue + critical > 0 ? (
            <>
              <p className="mt-2 text-sm font-bold tabular-nums text-fg [word-break:keep-all]">
                {formatI18nTemplate(bt("막힌 작업 {v0}건 · 기한 초과 {v1}건", "{v0} blocked · {v1} overdue"), { v0: blocked, v1: overdue })}
              </p>
              <p className="mt-1 line-clamp-2 text-xs leading-5 tabular-nums text-fg-2 [word-break:keep-all]">
                {critical > 0 ? formatI18nTemplate(bt("위험 신호 {v0}건이 함께 있어요.", "{v0} critical risks alongside."), { v0: String(critical) }) : bt("위험 신호는 없어요.", "No critical risks.")}
                {worstBlocked ? formatI18nTemplate(bt(" 막힌 작업은 {v0}에 가장 많아요.", " {v0} has the most blocked tasks."), { v0: worstBlocked.title }) : null}
              </p>
              <div className="mt-1 flex flex-wrap gap-x-3">
                {worstBlocked ? (
                  <Link
                    className="inline-flex min-h-11 items-center gap-1 text-sm font-semibold text-accent hover:underline [word-break:keep-all]"
                    to={productionSurfacePath(worstBlocked.projectId, "production", "boardFocus=blocked")}
                  >
                    {bt("막힌 작업 보기", "See blocked work")}
                    <ArrowRight className="size-3.5" aria-hidden="true" />
                  </Link>
                ) : null}
                {mostCritical ? (
                  <Link
                    className="inline-flex min-h-11 items-center gap-1 text-sm font-semibold text-accent hover:underline [word-break:keep-all]"
                    to={productionSurfacePath(mostCritical.projectId, mostCritical.access?.manage ? "control" : "overview")}
                  >
                    {formatI18nTemplate(bt("{v0} 위험 신호 보기", "See risks for {v0}"), { v0: mostCritical.title })}
                    <ArrowRight size={15} aria-hidden="true" />
                  </Link>
                ) : null}
                {mostOverdue ? (
                  <Link
                    className="inline-flex min-h-11 items-center gap-1 text-sm font-semibold text-accent hover:underline [word-break:keep-all]"
                    to={productionSurfacePath(mostOverdue.projectId, "production", "boardFocus=overdue")}
                  >
                    {formatI18nTemplate(bt("{v0} 기한 지난 작업 보기", "See overdue tasks for {v0}"), { v0: mostOverdue.title })}
                    <ArrowRight size={15} aria-hidden="true" />
                  </Link>
                ) : null}
              </div>
            </>
          ) : lowestScore ? (
            <Link
              className="mt-2 flex min-h-11 items-center gap-2 text-sm font-semibold text-accent hover:underline [word-break:keep-all]"
              to={productionSurfacePath(lowestScore.projectId, "overview")}
            >
              {formatI18nTemplate(bt("{v0} 진행 점수 {v1}점 · 일정 확인", "Check {v0} · health score {v1}"), { v0: lowestScore.title, v1: lowestScore.healthScore })}
              <ArrowRight size={15} aria-hidden="true" />
            </Link>
          ) : (
            <>
              <p className="mt-2 flex items-center gap-2 text-sm font-semibold text-fg [word-break:keep-all]">
                <ClipboardList className="size-4 text-fg-3" aria-hidden="true" />
                {bt("막힌 작업이 없어요", "Nothing is blocked")}
              </p>
              <p className="mt-1 line-clamp-2 text-xs leading-5 text-fg-2 [word-break:keep-all]">{bt("기한이 지난 일이나 중요한 경고가 없어요.", "No past deadlines or critical alerts.")}</p>
            </>
          )}
        </div>
      </div>

      {projects.length > 0 ? (
        <ProductionHubDisclosure
          className="mt-2"
          label={bt("작품별 상세 지표", "Per-project metrics")}
          count={projects.length}
        >
          <div className="overflow-x-auto">
            <table className="w-full min-w-[26rem] border-collapse text-left text-xs tabular-nums">
              <thead>
                <tr className="border-b border-line text-fg-3">
                  <th scope="col" className="py-2 pr-3 font-semibold [word-break:keep-all]">{bt("작품", "Series")}</th>
                  <th scope="col" className="px-2 py-2 font-semibold [word-break:keep-all]">{bt("진행 회차", "Active ep.")}</th>
                  <th scope="col" className="px-2 py-2 font-semibold [word-break:keep-all]">{bt("검수 대기", "In review")}</th>
                  <th scope="col" className="px-2 py-2 font-semibold [word-break:keep-all]">{bt("막힘 · 초과", "Blocked / late")}</th>
                  <th scope="col" className="py-2 pl-2 text-right font-semibold [word-break:keep-all]">{bt("점수", "Score")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line/60">
                {projects.map((project) => (
                  <tr key={project.projectId}>
                    <th scope="row" className="py-2 pr-3 font-semibold text-fg [word-break:keep-all]">{project.title}</th>
                    <td className="px-2 py-2 text-fg-2">{project.activeEpisodeCount}</td>
                    <td className="px-2 py-2 text-fg-2">{project.reviewTaskCount}</td>
                    <td className="px-2 py-2 text-fg-2">{project.blockedTaskCount} / {project.overdueTaskCount}</td>
                    <td className="py-2 pl-2 text-right font-semibold text-fg">{project.healthScore}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </ProductionHubDisclosure>
      ) : null}
    </div>
  );
}
