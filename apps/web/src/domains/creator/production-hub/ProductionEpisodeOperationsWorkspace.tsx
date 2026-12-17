import { workflowEpisodePipeline } from "./production-workflow-episode-plan";
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  ChevronRight,
  CirclePlus,
  Clock3,
  Disc3,
  Layers3,
  RefreshCw,
  ShieldAlert,
  Compass,
  TimerReset,
} from "lucide-react";
import { Suspense, useMemo, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";

import { lazyRetry } from "@/shared/lib/lazy-retry";
import type { CutSignalCutInput } from "./cut-signal-lights";

import type {
  EpisodeCollaboration,
  EpisodePlan,
  ProductionProjectAggregate,
} from "@toonstudio/contracts/production";

import {
  buildEpisodePipelinePlan,
  deriveProductionOperationsOverview,
  nextEpisodeNumber,
  suggestedReleaseAt,
  WEBTOON_EPISODE_PIPELINE,
  type EpisodeDeadlineHealth,
  type EpisodeOperationsRow,
} from "./production-episode-operations";
import type { ProductionClientCommand } from "./production-api";
import {
  episodeDeadlineHealthLabel,
  episodeStateLabel,
  type ProductionLocalize,
  taskStatusLabel,
} from "./production-labels";
import { CollabThreadDeepLinkCard } from "./CollabThreadDeepLinkCard";
import { EpisodeStageHandoffSection } from "./EpisodeStageHandoffSection";
import { ProductionDeadlineRiskForecast } from "./ProductionDeadlineRiskForecast";
import { ProductionJiraConfluenceWorkflowSuite } from "./ProductionJiraConfluenceWorkflowSuite";
import { ProductionNotionContentCalendarSuite } from "./ProductionLorebookContentCalendarSuite";
import { ProductionNotionLorebookWikiSuite } from "./ProductionLorebookWikiSuite";
import { ProductionStageDeadlinePlan } from "./ProductionStageDeadlinePlan";
import { ProductionWorkspaceSheetDriveSuite } from "./ProductionWorkspaceSheetDriveSuite";
import { deriveDashboardTodoQueue } from "./production-project-dashboard-model";
import type { ProductionSurfaceProps } from "./production-surface-props";
import { episodeDetailsId, episodeViews, taskBoardPath, type EpisodeView } from "./production-work-focus";
import { ProductionEpisodeNavigator } from "./ProductionEpisodeNavigator";
import { useProductionWorkFocus } from "./use-production-work-focus";

import { buttonClass } from "@/shared/components/ui/button-utils";
import { formatI18nTemplate, getCurrentUiLocale, useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";
import { hubText } from "./production-hub-text";

const LazyCutSignalLightsPanel = lazyRetry(
  () => import("./CutSignalLightsPanel").then((m) => ({ default: m.CutSignalLightsPanel })),
  "CutSignalLightsPanel",
);

interface ProductionEpisodeOperationsWorkspaceProps extends Pick<ProductionSurfaceProps, "roleLens" | "viewerAssignmentIds"> {
  readonly aggregate: ProductionProjectAggregate;
  readonly execute: (command: ProductionClientCommand, message: string) => Promise<void>;
  readonly canEdit: boolean;
}

const HEALTH_STYLES: Readonly<Record<EpisodeDeadlineHealth, string>> = {
  published: "border-good/35 bg-good/10 text-good",
  critical: "border-bad/40 bg-bad/10 text-bad",
  risk: "border-warn/40 bg-warn/10 text-warn",
  healthy: "border-cool/35 bg-cool/10 text-cool",
  unplanned: "border-line bg-raised text-fg-2",
};

const DATE_OPTIONS: Intl.DateTimeFormatOptions = { dateStyle: "medium", timeStyle: "short" };

function formatDateTime(value: string | null, bt: ProductionLocalize): string {
  const date = value ? new Date(value) : null;
  return date && Number.isFinite(date.getTime())
    ? new Intl.DateTimeFormat(getCurrentUiLocale(), DATE_OPTIONS).format(date)
    : bt("게시 마감 미정", "No publish deadline");
}

function toDateTimeLocal(value: string | null): string {
  if (!value) return "";
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "";
  const offset = date.getTimezoneOffset() * 60_000;
  return new Date(date.getTime() - offset).toISOString().slice(0, 16);
}

function dateTimeLocalToIso(value: string): string | null {
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date.toISOString() : null;
}

function relativeDeadline(days: number | null, bt: ProductionLocalize): string {
  if (days === null) return bt("일정 미정", "Unscheduled");
  if (days < 0) return formatI18nTemplate(bt("{v0}일 지남", "{v0}d overdue"), { v0: String(Math.abs(days)) });
  if (days === 0) return bt("오늘 게시", "Due today");
  return `D-${days}`;
}

function MetricCard({
  label,
  value,
  detail,
  icon: Icon,
  tone = "neutral",
}: {
  readonly label: string;
  readonly value: string;
  readonly detail: string;
  readonly icon: typeof CalendarClock;
  readonly tone?: "neutral" | "accent" | "warning" | "danger" | "success";
}) {
  const toneClass = {
    neutral: "border-line bg-card",
    accent: "border-accent/35 bg-accent-soft",
    warning: "border-warn/35 bg-warn/10",
    danger: "border-bad/35 bg-bad/10",
    success: "border-good/35 bg-good/10",
  }[tone];
  return (
    <div className={cn("rounded-2xl border p-4", toneClass)}>
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-bold uppercase tracking-[0.12em] text-fg-3">{label}</p>
        <Icon className="size-4 text-fg-3" aria-hidden="true" />
      </div>
      <p className="mt-2 text-2xl font-bold tracking-tight text-fg">{value}</p>
      <p className="mt-1 text-xs leading-5 text-fg-2">{detail}</p>
    </div>
  );
}

function HealthBadge({ health, bt }: { readonly health: EpisodeDeadlineHealth; readonly bt: ProductionLocalize }) {
  return (
    <span className={cn(
      "inline-flex min-h-6 items-center rounded-full border px-2 py-0.5 text-xs font-bold",
      HEALTH_STYLES[health],
    )}>
      {episodeDeadlineHealthLabel(health, bt)}
    </span>
  );
}

function ProgressBar({ value }: { readonly value: number }) {
  return (
    <div className="h-2 overflow-hidden rounded-full bg-raised" aria-label={formatI18nTemplate(hubText("공정 진행률 {v0}%"), { v0: value })}>
      <div
        className={cn("h-full rounded-full", value >= 100 ? "bg-good" : value >= 70 ? "bg-accent" : "bg-warn")}
        style={{ width: `${Math.max(0, Math.min(100, value))}%` }}
      />
    </div>
  );
}

function EpisodeOperationsCard({
  aggregate,
  row,
  execute,
  canEdit,
  visible,
  view,
}: {
  readonly aggregate: ProductionProjectAggregate;
  readonly row: EpisodeOperationsRow;
  readonly execute: ProductionEpisodeOperationsWorkspaceProps["execute"];
  readonly canEdit: boolean;
  readonly visible: boolean;
  readonly view: EpisodeView;
}) {
  const [draft, setReleaseDraft] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const bt = useBilingual("ProductionEpisodeOperationsWorkspace.labels");
  // 보기 전환 중에는 입력한 게시 마감을 유지하고 상세 계산만 건너뛴다.
  if (!visible) return null;
  const releaseDraft = draft ?? toDateTimeLocal(row.releaseAt);
  const releaseChanged = releaseDraft !== toDateTimeLocal(row.releaseAt);
  const attention = row.health === "critical" || row.health === "risk";
  const episodeLabel = row.episodeNumber ? formatI18nTemplate(bt("{v0}화", "Ep. {v0}"), { v0: row.episodeNumber }) : row.episode.episodeId;
  // 컷 진척 한 줄: 목표는 회차 기획의 targetCutCount, 현재는 폐기(superseded)·보관(archived)되지 않은 컷 기획 수.
  const targetCutCount = row.plan?.targetCutCount ?? null;
  const currentCutCount = aggregate.cutPlans.filter(
    (cut) => cut.episodeId === row.episode.episodeId && cut.status !== "superseded" && cut.status !== "archived",
  ).length;
  const cutSummary = targetCutCount !== null
    ? formatI18nTemplate(bt("목표 {v0}컷 · 현재 {v1}컷", "Target {v0} · current {v1}"), { v0: targetCutCount, v1: currentCutCount })
    : currentCutCount > 0
      ? formatI18nTemplate(bt("목표 미정 · 현재 {v0}컷", "No target · current {v0}"), { v0: currentCutCount })
      : null;

  const saveSchedule = async () => {
    const releaseAt = dateTimeLocalToIso(releaseDraft);
    if (!releaseAt || saving || !canEdit) return;
    const plan = buildEpisodePipelinePlan({
      aggregate,
      episode: row.episode,
      episodePlan: row.plan,
      releaseAt,
      rebaselineExisting: true,
    });
    setSaving(true);
    try {
      await execute({
        type: "upsert-episode-operations",
        episodeId: row.episode.episodeId,
        tasks: plan.tasks,
        expectedWorkflowRevision: plan.workflowRevision,
        ...(plan.plannedReleaseAt ? { episode: { ...row.episode, plannedReleaseAt: plan.plannedReleaseAt } } : {}),
      }, `${episodeLabel} 게시 마감과 미완료 공정을 다시 배치했어요.`);
    } finally {
      setSaving(false);
    }
  };

  const musicHref = `/studio/assets/audio?workId=${encodeURIComponent(aggregate.workId)}&episodeId=${encodeURIComponent(row.episode.episodeId)}`;
  const episodeHref = `/production/projects/${encodeURIComponent(aggregate.projectId)}/episodes/${encodeURIComponent(row.episode.episodeId)}`;

  return (
    <article
      id={episodeDetailsId(row.episode.episodeId)}
      tabIndex={-1}
      aria-label={formatI18nTemplate(bt("{v0} 연재 운영", "{v0} operation(s)"), { v0: episodeLabel })}
      className={cn(
        "scroll-mt-24 rounded-2xl border bg-card p-4 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent sm:p-5",
        row.health === "critical" ? "border-bad/45" : row.health === "risk" ? "border-warn/45" : "border-line",
      )}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-lg bg-raised px-2 py-1 text-xs font-bold text-accent">{episodeLabel}</span>
            <HealthBadge health={row.health} bt={bt} />
            <span className="text-xs text-fg-3">{episodeStateLabel(row.episode.state, bt)}</span>
          </div>
          <h3 className="mt-2 truncate text-lg font-bold text-fg">{row.title}</h3>
          <p className="mt-1 text-xs text-fg-2">
            {formatDateTime(row.releaseAt, bt)}
            {row.episode.state !== "published" && row.episode.state !== "cancelled" && row.releaseAt ? (
              <span className={attention ? "font-bold text-warn" : "font-semibold text-fg"}> · {relativeDeadline(row.daysUntilRelease, bt)}</span>
            ) : null}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11" })} to={musicHref}>
            <Disc3 className="size-3.5" aria-hidden="true" /> {bt("회차 음악", "Episode music")}
          </Link>
          <Link className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11" })} to={episodeHref} state={{ productionEpisodeView: view }}>
            {bt("공동 작업실", "Episode room")} <ChevronRight className="size-3.5" aria-hidden="true" />
          </Link>
        </div>
      </div>

      <div className="mt-4 grid gap-3 lg:grid-cols-[minmax(0,1.4fr)_minmax(16rem,0.6fr)]">
        <div className="rounded-xl border border-line bg-panel p-3">
          <div className="flex items-center justify-between gap-3 text-xs">
            <span className="font-bold text-fg">{bt("공정 진행률", "Progress")}</span>
            <span className="font-bold text-fg">{row.progressPercent}%</span>
          </div>
          <div className="mt-2"><ProgressBar value={row.progressPercent} /></div>
          <div className="mt-3 grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
            <div><p className="text-fg-3">{bt("완료 작업", "Completed")}</p><p className="mt-1 font-bold text-fg">{row.completedTasks}/{row.totalTasks}</p></div>
            <div><p className="text-fg-3">{bt("잔여 공수", "Work left")}</p><p className="mt-1 font-bold text-fg">{row.remainingHours}h</p></div>
            <div><p className="text-fg-3">{bt("지연 작업", "Overdue")}</p><p className={cn("mt-1 font-bold", row.overdueTasks.length ? "text-bad" : "text-fg")}>{formatI18nTemplate(bt("{v0}건", "{v0}"), { v0: row.overdueTasks.length })}</p></div>
            <div><p className="text-fg-3">{bt("가용량 대비", "Capacity used")}</p><p className={cn("mt-1 font-bold", (row.loadRatio ?? 0) > 1 ? "text-bad" : "text-fg")}>{row.loadRatio === null ? "—" : `${Math.round(row.loadRatio * 100)}%`}</p></div>
          </div>
          {cutSummary ? (
            <p className="mt-3 border-t border-line/60 pt-2 text-fg-2">
              {bt("컷 진척", "Panel progress")} <span className="font-bold text-fg">{cutSummary}</span>
            </p>
          ) : null}
        </div>

        <div className="rounded-xl border border-line bg-panel p-3">
          <p className="text-xs font-bold uppercase tracking-[0.12em] text-fg-3">{bt("PM 확인 사유", "Schedule checks")}</p>
          <ul className="mt-2 space-y-1.5 text-xs leading-5 text-fg-2">
            {row.healthReasons.map((reason) => (
              <li key={reason} className="flex gap-2">
                {attention ? <AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-warn" aria-hidden="true" /> : <CheckCircle2 className="mt-0.5 size-3.5 shrink-0 text-good" aria-hidden="true" />}
                <span>{reason}</span>
              </li>
            ))}
            {row.missingProcessKeys.length > 0 ? (
              <li className="flex gap-2">
                <Layers3 className="mt-0.5 size-3.5 shrink-0 text-accent" aria-hidden="true" />
                <span>{formatI18nTemplate(bt("표준 공정 {v0}개 미등록", "{v0} missing workflow steps"), { v0: row.missingProcessKeys.length })}</span>
              </li>
            ) : null}
          </ul>
        </div>
      </div>

      <ProductionStageDeadlinePlan aggregate={aggregate} episodeId={row.episode.episodeId} />

      <div className="mt-3">
        <ProductionDeadlineRiskForecast aggregate={aggregate} episodeId={row.episode.episodeId} />
      </div>

      {row.riskyTasks.length > 0 || row.overdueTasks.length > 0 ? (
        <div className="mt-3 flex flex-wrap gap-1.5">
          {[...new Map([...row.overdueTasks, ...row.riskyTasks].map((task) => [task.id, task])).values()].slice(0, 6).map((task) => (
            <Link
              key={task.id}
              to={taskBoardPath(aggregate.projectId, task.id)}
              className="inline-flex min-h-11 items-center gap-1 rounded-md px-2 text-xs font-semibold text-accent underline underline-offset-4 focus-visible:outline focus-visible:outline-2"
            >
              {task.title} · {taskStatusLabel(task.status, bt)}
            </Link>
          ))}
        </div>
      ) : null}

      {row.episode.state !== "published" ? (
        <div className="mt-4 rounded-xl border border-line bg-panel p-3">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-end">
            <label className="min-w-0 flex-1 text-xs font-semibold text-fg-2">
              {bt("게시 마감", "Publish deadline")}
              <input
                aria-label={formatI18nTemplate(bt("{v0} 게시 마감", "{v0} publish deadline"), { v0: episodeLabel })}
                className="mt-1.5 min-h-11 w-full rounded-lg border border-line bg-card px-3 text-sm text-fg outline-none focus:border-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                type="datetime-local"
                value={releaseDraft}
                onChange={(event) => setReleaseDraft(event.target.value)}
                disabled={!canEdit || saving}
              />
            </label>
            <button
              type="button"
              className={buttonClass({ size: "sm", className: "min-h-11" })}
              onClick={() => void saveSchedule()}
              disabled={!canEdit || saving || !releaseDraft || (!releaseChanged && row.missingProcessKeys.length === 0)}
            >
              <RefreshCw className={cn("size-3.5", saving && "motion-safe:animate-spin")} aria-hidden="true" />
              {saving ? bt("일정 재배치 중…", "Rescheduling…") : row.missingProcessKeys.length > 0 ? bt("표준 공정 구성", "Set up workflow") : bt("미완료 공정 재배치", "Reschedule open steps")}
            </button>
          </div>
          <p className="mt-2 text-xs leading-5 text-fg-3">
            {bt("게시일을 기준으로 대본, 콘티, 선화, 배경, 채색, 식자, 권리 검수, 공동 교정, 게시 준비를 역산해요. 완료된 작업의 마감은 바꾸지 않아요.", "Script, storyboard, line art, backgrounds, color, lettering, rights, proof and publishing are scheduled back from release. Deadlines for completed work stay unchanged.")}
          </p>
        </div>
      ) : null}
    </article>
  );
}

function NewEpisodeForm({
  aggregate,
  execute,
  canEdit,
  suggestedDate,
}: {
  readonly aggregate: ProductionProjectAggregate;
  readonly execute: ProductionEpisodeOperationsWorkspaceProps["execute"];
  readonly canEdit: boolean;
  readonly suggestedDate: Date;
}) {
  const episodeNumber = nextEpisodeNumber(aggregate);
  const bt = useBilingual("ProductionEpisodeOperationsWorkspace.labels");
  const [title, setTitle] = useState(`${episodeNumber}화 제목 미정`);
  const [releaseDraft, setReleaseDraft] = useState(toDateTimeLocal(suggestedDate.toISOString()));
  const [submitting, setSubmitting] = useState(false);
  const latestSeason = [...aggregate.seasonPlans].sort((left, right) => right.revision - left.revision)[0] ?? null;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!canEdit || submitting) return;
    const releaseAt = dateTimeLocalToIso(releaseDraft);
    const normalizedTitle = title.trim();
    if (!releaseAt || !normalizedTitle) return;
    const episodeId = `episode-${episodeNumber}`;
    const now = new Date().toISOString();
    const episode: EpisodeCollaboration = {
      id: `episode-collaboration-${episodeNumber}`,
      projectId: aggregate.projectId,
      episodeId,
      revision: 0,
      state: "episode-planning",
      narrativeRevisionRef: null,
      visualRevisionRef: null,
      integratedRevisionRef: null,
      activeHandoffId: null,
      openBlockerCount: 0,
      storyLockApproved: false,
      thumbnailLockApproved: false,
      jointProofApproved: false,
      creditPreflightPassed: false,
      publicationPreflightPassed: false,
      updatedAt: now,
    };
    const episodePlan: EpisodePlan = {
      id: `episode-plan-${episodeId}`,
      projectId: aggregate.projectId,
      seasonId: latestSeason?.seasonId ?? null,
      episodeId,
      episodeNumber,
      revision: 1,
      status: "draft",
      title: normalizedTitle,
      logline: "새 회차의 핵심 사건과 독자 경험을 정리해 주세요.",
      openingHook: "",
      coreConflict: "",
      turningPoints: [],
      cliffhanger: "",
      characterRefs: [],
      locationRefs: [],
      targetCutCount: 60,
      targetScrollHeightPx: 80_000,
      dialogueDensity: "medium",
      difficulty: 3,
      riskIds: [],
      narrativeRevisionRef: null,
      approvedByAssignmentIds: [],
      createdAt: now,
    };
    const pipeline = buildEpisodePipelinePlan({
      aggregate,
      episode,
      episodePlan,
      releaseAt,
      rebaselineExisting: true,
    });
    setSubmitting(true);
    try {
      await execute({
        type: "upsert-episode-operations",
        episodeId,
        episode: { ...episode, ...(pipeline.plannedReleaseAt ? { plannedReleaseAt: pipeline.plannedReleaseAt } : {}) },
        episodePlan,
        expectedWorkflowRevision: pipeline.workflowRevision,
        tasks: pipeline.tasks,
      }, `${episodeNumber}화와 표준 제작 일정을 만들었어요.`);
      setTitle(`${episodeNumber + 1}화 제목 미정`);
      const nextSuggested = new Date(releaseAt);
      nextSuggested.setDate(nextSuggested.getDate() + (latestSeason?.releaseCadenceDays ?? 7));
      setReleaseDraft(toDateTimeLocal(nextSuggested.toISOString()));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form className="border-y border-line bg-panel p-4 sm:p-5" onSubmit={(event) => void submit(event)} aria-label={bt("다음 회차 추가", "Add next episode")}>
      <div className="flex items-start gap-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-accent text-on-accent"><CirclePlus className="size-5" aria-hidden="true" /></span>
        <div>
          <h2 className="font-bold text-fg">{bt("다음 회차와 전체 공정을 한 번에 만들기", "Create the next episode and workflow")}</h2>
          <p className="mt-1 text-xs leading-5 text-fg-2">
            {bt("회차 기획 문서, 공정별 작업, 담당 역할, 의존성, 게시 마감을 한 번에 저장해요.", "Save the episode plan, tasks, roles, dependencies and publish deadline together.")}
          </p>
        </div>
      </div>
      <div className="mt-4 grid gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(15rem,0.55fr)_auto] lg:items-end">
        <label className="text-xs font-semibold text-fg-2">
          {bt("회차 제목", "Episode title")}
          <input
            aria-label={bt("새 회차 제목", "New episode title")}
            className="mt-1.5 min-h-11 w-full rounded-lg border border-line bg-card px-3 text-sm text-fg outline-none focus:border-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            maxLength={160}
            disabled={!canEdit || submitting}
          />
        </label>
        <label className="text-xs font-semibold text-fg-2">
          {bt("첫 게시 마감", "First publish deadline")}
          <input
            aria-label={bt("새 회차 게시 마감", "New episode publish deadline")}
            className="mt-1.5 min-h-11 w-full rounded-lg border border-line bg-card px-3 text-sm text-fg outline-none focus:border-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            type="datetime-local"
            value={releaseDraft}
            onChange={(event) => setReleaseDraft(event.target.value)}
            disabled={!canEdit || submitting}
          />
        </label>
        <button type="submit" className={buttonClass({ size: "sm", className: "min-h-11" })} disabled={!canEdit || submitting || !title.trim() || !releaseDraft}>
          <Compass className="size-3.5" aria-hidden="true" />{submitting ? bt("회차 생성 중…", "Creating episode…") : formatI18nTemplate(bt("{v0}화 생성", "Create episode {v0}"), { v0: episodeNumber })}
        </button>
      </div>
    </form>
  );
}

export function ProductionEpisodeOperationsWorkspace({
  aggregate,
  execute,
  canEdit,
  roleLens,
  viewerAssignmentIds,
}: ProductionEpisodeOperationsWorkspaceProps) {
  const { params, change } = useProductionWorkFocus();
  const [cutSignalsOpen, setCutSignalsOpen] = useState(false);
  const bt = useBilingual("ProductionEpisodeOperationsWorkspace.labels");
  const viewerKey = viewerAssignmentIds.join("\u0000");
  const { now, overview, queue } = useMemo(() => {
    const snapshot = new Date();
    return {
      now: snapshot,
      overview: deriveProductionOperationsOverview(aggregate, snapshot, bt),
      queue: deriveDashboardTodoQueue(aggregate, {
        now: snapshot, roleLens, viewerAssignmentIds: viewerKey ? viewerKey.split("\u0000") : [],
      }),
    };
  }, [aggregate, bt, roleLens, viewerKey]);
  const cutSignalInputs = useMemo<readonly CutSignalCutInput[]>(
    () =>
      aggregate.cutPlans.map((cut) => ({
        cutId: cut.cutId,
        label: `${cut.order}컷${cut.framing ? ` · ${cut.framing}` : ""}`,
        layers: cut.layerRequirements.map((name, idx) => ({
          id: `${cut.cutId}:layer:${idx}`,
          name,
          visible: true,
        })),
      })),
    [aggregate.cutPlans],
  );
  const nextRelease = overview.nextRelease;
  const focus = episodeViews(overview.rows, queue.todos, params.get("episodeView"), params.get("episodeFocus"), nextRelease);
  const visible = new Set(focus.visible);
  const operationsWarning = overview.criticalCount > 0
    ? formatI18nTemplate(bt("{v0}개 회차가 즉시 조치가 필요해요.", "Episodes needing immediate action: {v0}."), { v0: overview.criticalCount })
    : overview.readyBufferCount === 0
      ? bt("게시 준비 버퍼가 없어요. 다음 회차를 병행하거나 연재 주기를 조정하세요.", "There is no publish-ready buffer. Prepare the next episode in parallel or adjust the release cadence.")
      : formatI18nTemplate(bt("{v0}개 회차가 게시 버퍼로 준비되어 있어요.", "Episodes ready in reserve: {v0}."), { v0: overview.readyBufferCount });
  const warningTone = overview.criticalCount > 0 ? "danger" : overview.readyBufferCount === 0 ? "warning" : "success";

  return (
    <div className="space-y-4">
      <ProductionEpisodeNavigator
        projectId={aggregate.projectId}
        now={now.getTime()}
        account={queue.scope === "account"}
        focus={focus}
        onFilter={(key) => change({ episodeView: key === "active" ? null : key, episodeFocus: null })}
        onSelect={(episodeId) => change({ episodeFocus: episodeId })}
      />

      <CollabThreadDeepLinkCard workId={aggregate.workId} />

      {/* 단계 인계: 운영 시작 화면에서 다음 게시 회차의 앞 단계 산출(기획·검수 맥락)을 자동 인용한다. */}
      {nextRelease ? (
        <section className="space-y-2">
          <h2 className="text-sm font-bold text-fg">{bt("다음 게시 회차 인계", "Next release handoff")} · {nextRelease.title}</h2>
          <EpisodeStageHandoffSection aggregate={aggregate} episodeId={nextRelease.episode.episodeId} targetStage="operate" />
        </section>
      ) : null}

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
        <MetricCard
          label={bt("다음 게시", "Next release")}
          value={nextRelease ? relativeDeadline(nextRelease.daysUntilRelease, bt) : bt("미정", "Unscheduled")}
          detail={nextRelease
            ? `${nextRelease.episodeNumber ? formatI18nTemplate(bt("{v0}화", "Ep. {v0}"), { v0: nextRelease.episodeNumber }) : nextRelease.episode.episodeId} · ${formatDateTime(nextRelease.releaseAt, bt)}`
            : bt("게시 마감이 있는 회차가 없어요.", "No episode has a publish deadline.")}
          icon={CalendarClock}
          tone={nextRelease?.health === "critical" ? "danger" : "accent"}
        />
        <MetricCard label={bt("연재 주기", "Release cycle")}
          value={overview.cadenceDays ? formatI18nTemplate(bt("{v0}일", "{v0}d"), { v0: overview.cadenceDays }) : bt("미정", "Unknown")}
          detail={bt("시즌 계획 또는 게시 간격 기준", "From the season plan or release intervals")} icon={TimerReset} />
        <MetricCard label={bt("준비 버퍼", "In reserve")} value={formatI18nTemplate(bt("{v0}화", "{v0}"), { v0: overview.readyBufferCount })}
          detail={bt("다음 게시 외 공개 준비 완료 회차", "Ready beyond the next release")} icon={Layers3} tone={overview.readyBufferCount > 0 ? "success" : "warning"} />
        <MetricCard label={bt("주의 회차", "At risk")} value={formatI18nTemplate(bt("{v0}화", "{v0}"), { v0: overview.criticalCount + overview.riskCount })}
          detail={formatI18nTemplate(bt("즉시 조치 {v0} · 주의 {v1}", "Critical {v0} · at risk {v1}"), { v0: overview.criticalCount, v1: overview.riskCount })}
          icon={ShieldAlert} tone={overview.criticalCount > 0 ? "danger" : overview.riskCount > 0 ? "warning" : "success"} />
        <MetricCard label={bt("잔여 공수", "Work left")} value={`${overview.remainingHours}h`}
          detail={formatI18nTemplate(bt("지연 {v0}건 · 차단 질문 {v1}건", "{v0} overdue · {v1} blocking questions"), { v0: overview.overdueTaskCount, v1: overview.openBlockerCount })}
          icon={Clock3} tone={overview.overdueTaskCount > 0 ? "warning" : "neutral"} />
      </div>

      <div className={cn(
        "flex items-start gap-3 rounded-2xl border p-4",
        warningTone === "danger" ? "border-bad/35 bg-bad/10" : warningTone === "warning" ? "border-warn/35 bg-warn/10" : "border-good/35 bg-good/10",
      )} role="status">
        {warningTone === "success" ? <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-good" aria-hidden="true" /> : <AlertTriangle className={cn("mt-0.5 size-5 shrink-0", warningTone === "danger" ? "text-bad" : "text-warn")} aria-hidden="true" />}
        <div><p className="text-sm font-bold text-fg">{bt("오늘의 운영 판단", "Today’s priorities")}</p><p className="mt-1 text-xs leading-5 text-fg-2">{operationsWarning}</p></div>
      </div>

      <NewEpisodeForm aggregate={aggregate} execute={execute} canEdit={canEdit} suggestedDate={suggestedReleaseAt(overview)} />

      <section className="space-y-3" aria-label={bt("회차 운영 목록", "Episode schedules")}>
        {overview.rows.map((row) => (
          <EpisodeOperationsCard key={row.episode.id} aggregate={aggregate} row={row} visible={visible.has(row)}
            view={focus.view} execute={execute} canEdit={canEdit} />
        ))}
      </section>

      <details className="rounded-2xl border border-line bg-card p-4">
        <summary className="min-h-11 content-center cursor-pointer text-sm font-bold text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">{aggregate.workflowProfile ? hubText("저장된 팀 제작 공정 보기") : hubText("표준 웹툰 제작 공정 보기")}</summary>
        {aggregate.workflowProfile ? <p className="mt-3 text-xs leading-5 text-fg-2">{hubText("공정 간격은 의존 경로의 예상 공수를 하루 8시간으로 환산한 계획 초안이에요. 실제 근무일, 휴일, 개인별 가용량은 별도로 확인하세요.")}</p> : null}
        <div className="mt-4 grid gap-2 md:grid-cols-3">
          {(workflowEpisodePipeline(aggregate) ?? WEBTOON_EPISODE_PIPELINE).map((step, index) => (
            <div key={step.processKey} className="rounded-xl border border-line bg-panel p-3">
              <div className="flex items-center justify-between gap-2"><span className="text-xs font-bold text-accent">{String(index + 1).padStart(2, "0")}</span><span className="text-xs text-fg-3">{formatI18nTemplate(hubText("게시 {v0}"), { v0: step.daysBeforeRelease ? formatI18nTemplate(hubText("{v0}일 전"), { v0: step.daysBeforeRelease }) : hubText("당일") })}</span></div>
              <p className="mt-1 text-sm font-bold text-fg">{step.label}</p>
              <p className="mt-1 text-xs leading-5 text-fg-2">{formatI18nTemplate(hubText("기준 공수 {v0}h · 선행 {v1}"), { v0: step.likelyHours, v1: step.dependencyProcessKeys.length ? step.dependencyProcessKeys.join(", ") : hubText("없음") })}</p>
            </div>
          ))}
        </div>
      </details>

      <details
        data-testid="episode-operations-cut-signal-lights-disclosure"
        className="rounded-2xl border border-line bg-card p-4"
        onToggle={(event) => {
          if (event.currentTarget.open) setCutSignalsOpen(true);
        }}
      >
        <summary
          onClick={() => setCutSignalsOpen(true)}
          className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-lg px-2 text-sm font-bold text-fg transition-colors duration-150 hover:bg-raised motion-reduce:transition-none [word-break:keep-all] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        >
          <span>{bt("미완성 컷 신호등 규칙 점검", "Incomplete cut signal lights check")}</span>
          <span className="font-mono text-xs tabular-nums text-fg-3">
            {formatI18nTemplate(bt("{v0}컷 대상", "{v0} cut(s)"), { v0: cutSignalInputs.length })}
          </span>
        </summary>
        {cutSignalsOpen ? (
          <div className="mt-4 border-t border-line pt-4">
            <Suspense fallback={<p role="status" className="text-xs text-fg-2">{bt("컷 신호등 점검을 여는 중…", "Opening cut signal lights…")}</p>}>
              <LazyCutSignalLightsPanel cuts={cutSignalInputs} />
            </Suspense>
          </div>
        ) : null}
      </details>

      <ProductionJiraConfluenceWorkflowSuite />
      <ProductionNotionContentCalendarSuite />
      <ProductionNotionLorebookWikiSuite />
      <ProductionWorkspaceSheetDriveSuite />
    </div>
  );
}
