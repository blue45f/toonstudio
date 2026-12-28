import { AlertTriangle, ArrowRight, CalendarClock, CheckCircle2, ClipboardList, Kanban, MousePointerClick } from "lucide-react";
import { Link } from "react-router-dom";

import {
  ATELIER_WARM_STYLES,
  atelierEditorialAssetForStage,
  resolveAtelierStageFromProcessKey,
  summarizeAtelierStages,
} from "./production-atelier-visuals";
import { AtelierProcessRibbon, AtelierStageThumb } from "./ProductionAtelierVisuals";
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
import { useStudioUiExperienceLevel } from "@/shared/lib/studio-ui-experience-level";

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
 * 제작 랜딩 현황 요약: 따뜻한 종이 톤의 "지금 할 일" 카드 1개(공정 썸네일 + 공정 색띠) + 상태 카드 3개.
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
  const { level: experienceLevel, isExpert } = useStudioUiExperienceLevel();
  const locale = getCurrentUiLocale();
  const activeEpisodes = sum(projects, (project) => project.activeEpisodeCount);
  const reviewWaiting = sum(projects, (project) => project.reviewTaskCount);
  const readyBuffer = sum(projects, (project) => project.readyBufferCount);
  const blocked = sum(projects, (project) => project.blockedTaskCount);
  const overdue = sum(projects, (project) => project.overdueTaskCount);
  const critical = sum(projects, (project) => project.criticalRiskCount);
  const unassigned = sum(projects, (project) => project.unassignedTaskCount);
  const avgHealth = projects.length > 0 ? Math.round(sum(projects, (project) => project.healthScore) / projects.length) : null;
  const forecastCount = projects.filter((project) => project.forecastFinishAt !== null).length;
  const attention = projects.some(needsSeriesAttention);
  const lowestScore = projects.filter((project) => project.healthScore < 64)
    .sort((left, right) => left.healthScore - right.healthScore)[0];

  const nextRelease = useNextProductionRelease(projects, locale);
  const nextAction = inboxItems[0];
  const nextBucket = nextAction ? BUCKET_COPY[nextAction.bucket] : null;
  const activeStage = resolveAtelierStageFromProcessKey(nextAction?.processKey);
  const heroAsset = atelierEditorialAssetForStage(activeStage);
  const stageSummaries = summarizeAtelierStages(inboxItems.map((item) => item.processKey));
  const worstBlocked = projects.filter((project) => project.blockedTaskCount > 0)
    .sort((left, right) => right.blockedTaskCount - left.blockedTaskCount)[0];
  const mostCritical = projects.filter((project) => project.criticalRiskCount > 0)
    .sort((left, right) => right.criticalRiskCount - left.criticalRiskCount)[0];
  const mostOverdue = projects.filter((project) => project.overdueTaskCount > 0)
    .sort((left, right) => right.overdueTaskCount - left.overdueTaskCount)[0];

  return (
    <div className="mb-2 space-y-4" data-spectrum-domain="collab" data-ui-experience={experienceLevel}>
      <h3 className="text-sm font-semibold text-fg [word-break:keep-all]">{bt("오늘의 제작 현황", "Production at a glance")}</h3>

      <div
        data-spectrum-domain="draw"
        data-production-next-action="landing"
        className="overflow-hidden rounded-2xl"
        style={ATELIER_WARM_STYLES.heroPaper}
      >
        <div className="h-1 w-full" style={ATELIER_WARM_STYLES.hairlineRibbon} aria-hidden="true" />
        <div className="space-y-4 p-4 sm:p-5">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex min-w-0 flex-1 items-start gap-3.5 sm:items-center">
              <AtelierStageThumb
                src={heroAsset.src}
                alt={activeStage === "color" || activeStage === "finish"
                  ? bt("햇살 드는 창가 책상 위의 채색 원고와 수채 팔레트", "Colored manuscript and watercolor palette on a sunlit desk")
                  : bt("원목 책상 위 펜과 잉크로 다듬은 선화 원고", "Line-art manuscript with dip pen and ink on a wooden desk")}
                width={heroAsset.width}
                height={heroAsset.height}
                fallbackLabel={bt("작업실 원고", "Studio desk")}
                className="hidden aspect-[16/9] w-32 shrink-0 sm:block"
              />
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
                    <ProductionPill tone={nextBucket.tone} className="border-transparent">
                      {bt(nextBucket.label.ko, nextBucket.label.en)}
                    </ProductionPill>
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
                        : bt("새 작업이 들어오면 마감 가까운 순으로 놓아 드려요.", "New tasks will line up here by deadline.")}
                    </p>
                  </>
                )}
              </div>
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

          <div className="border-t border-line/40 pt-3">
            <AtelierProcessRibbon stages={stageSummaries} activeKey={activeStage} />
          </div>
        </div>
      </div>

      <div className="grid gap-3 md:grid-cols-3">
        <div
          data-production-status-card="progress"
          className="relative overflow-hidden rounded-2xl p-4 pt-5"
          style={ATELIER_WARM_STYLES.cardPaper}
        >
          <span className="absolute inset-x-0 top-0 h-1" style={ATELIER_WARM_STYLES.colorBand} aria-hidden="true" />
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

        <div
          data-production-status-card="release"
          className="relative overflow-hidden rounded-2xl p-4 pt-5"
          style={ATELIER_WARM_STYLES.cardPaper}
        >
          <span className="absolute inset-x-0 top-0 h-1" style={ATELIER_WARM_STYLES.storyBand} aria-hidden="true" />
          <p className="flex items-center gap-2 text-xs font-semibold text-fg-2 [word-break:keep-all]">
            <CalendarClock
              className="size-4"
              style={{ color: "var(--spectrum-pigment-character, var(--color-warn, var(--color-accent)))" }}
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

        <div
          data-production-status-card="attention"
          className="relative overflow-hidden rounded-2xl p-4 pt-5"
          style={ATELIER_WARM_STYLES.cardPaper}
        >
          <span
            className="absolute inset-x-0 top-0 h-1"
            style={attention ? ATELIER_WARM_STYLES.badBand : ATELIER_WARM_STYLES.finishBand}
            aria-hidden="true"
          />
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
                <ClipboardList className="size-4 text-fg-2" aria-hidden="true" />
                {bt("막힌 작업이 없어요", "Nothing is blocked")}
              </p>
              <p className="mt-1 line-clamp-2 text-xs leading-5 text-fg-2 [word-break:keep-all]">{bt("기한이 지난 일이나 중요한 경고가 없어요.", "No past deadlines or critical alerts.")}</p>
            </>
          )}
        </div>
      </div>

      {isExpert ? (
        <dl
          data-testid="production-expert-metrics-strip"
          aria-label={bt("보조 제작 지표", "Secondary production metrics")}
          className="m-0 grid grid-cols-2 gap-x-4 gap-y-2 border-t border-line/60 pt-3 text-xs tabular-nums sm:grid-cols-4 [word-break:keep-all]"
        >
          <div>
            <dt className="text-fg-2">{bt("평균 점수", "Avg. score")}</dt>
            <dd className="m-0 mt-0.5 text-sm font-bold text-fg">{avgHealth !== null ? avgHealth : "—"}</dd>
          </div>
          <div>
            <dt className="text-fg-2">{bt("미배정 작업", "Unassigned")}</dt>
            <dd className="m-0 mt-0.5 text-sm font-bold text-fg">{unassigned}</dd>
          </div>
          <div>
            <dt className="text-fg-2">{bt("위험 신호", "Critical risks")}</dt>
            <dd className="m-0 mt-0.5 text-sm font-bold text-fg">{critical}</dd>
          </div>
          <div>
            <dt className="text-fg-2">{bt("일정 예측", "Forecasted")}</dt>
            <dd className="m-0 mt-0.5 text-sm font-bold text-fg">
              {forecastCount}/{projects.length}
            </dd>
          </div>
        </dl>
      ) : null}

      {projects.length > 0 ? (
        <ProductionHubDisclosure
          key={experienceLevel}
          defaultOpen={isExpert}
          className="mt-2 border-0"
          label={bt("작품별 상세 지표", "Per-project metrics")}
          count={projects.length}
        >
          <div className="overflow-x-auto">
            <table className="w-full min-w-[26rem] border-collapse text-left text-xs tabular-nums">
              <thead>
                <tr className="border-b border-line/50 text-fg-2">
                  <th scope="col" className="py-2 pr-3 font-semibold [word-break:keep-all]">{bt("작품", "Series")}</th>
                  <th scope="col" className="px-2 py-2 font-semibold [word-break:keep-all]">{bt("진행 회차", "Active ep.")}</th>
                  <th scope="col" className="px-2 py-2 font-semibold [word-break:keep-all]">{bt("검수 대기", "In review")}</th>
                  <th scope="col" className="px-2 py-2 font-semibold [word-break:keep-all]">{bt("막힘 · 초과", "Blocked / late")}</th>
                  {isExpert ? (
                    <>
                      <th scope="col" className="px-2 py-2 font-semibold [word-break:keep-all]">{bt("미배정", "Unassigned")}</th>
                      <th scope="col" className="px-2 py-2 font-semibold [word-break:keep-all]">{bt("위험", "Risks")}</th>
                      <th scope="col" className="px-2 py-2 font-semibold [word-break:keep-all]">{bt("예상 마감", "Forecast")}</th>
                    </>
                  ) : null}
                  <th scope="col" className="py-2 pl-2 text-right font-semibold [word-break:keep-all]">{bt("점수", "Score")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line/40">
                {projects.map((project) => (
                  <tr key={project.projectId}>
                    <th scope="row" className="py-2 pr-3 font-semibold text-fg [word-break:keep-all]">{project.title}</th>
                    <td className="px-2 py-2 text-fg-2">{project.activeEpisodeCount}</td>
                    <td className="px-2 py-2 text-fg-2">{project.reviewTaskCount}</td>
                    <td className="px-2 py-2 text-fg-2">{project.blockedTaskCount} / {project.overdueTaskCount}</td>
                    {isExpert ? (
                      <>
                        <td className="px-2 py-2 text-fg-2">{project.unassignedTaskCount}</td>
                        <td className="px-2 py-2 text-fg-2">{project.criticalRiskCount}</td>
                        <td className="px-2 py-2 text-fg-2">{formatProductionDay(project.forecastFinishAt, "—", locale)}</td>
                      </>
                    ) : null}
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
