import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { FileText, Plus, Trash2, Workflow } from "lucide-react";
import { useMemo, useState } from "react";

import { analyzeStudioProductionPipeline, type StudioProductionStage, type StudioProductionTaskStatus } from "../workspace/production-pipeline";
import { analyzeStudioStoryContinuity } from "../planning/story-bible";
import { planStudioStoryboard, type StudioStoryBeat, type StudioStoryBeatKind } from "../planning/storyboard-planner";
import type { StudioProjectSection } from "../studio-project-views";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { cn } from "@/shared/lib/utils";

import { FIELD_CLASS, safeResult, statusLabel, type ResultStatus } from "./studio-feature-suite-helpers";
import { FeatureCard, Metric } from "./StudioFeatureSuiteParts";
import { StudioProjectDesignTemplatePanel } from "./StudioProjectDesignTemplatePanel";
import { StudioStoryDevelopmentPanel, type ChapterPanelTarget } from "./StudioStoryDevelopmentPanel";
import { updateStudioStoryPlan } from "./studio-story-plan-update";
import { useStudioProjectFeatureSuite } from "./useStudioProjectFeatureSuite";
import { useStudioProjectWorkspace } from "./useStudioProjectWorkspace";
import { formatNumber } from "@/shared/lib/format";

type Locale = string;
type TaskLabel = { readonly ko: string; readonly en: string };
const PANEL_FIELD = cn(FIELD_CLASS, "min-h-11 min-w-0");

const TASK_STAGE_LABELS: Readonly<Record<StudioProductionStage, TaskLabel>> = {
  story: { ko: "대본", en: "Script" },
  storyboard: { ko: "콘티", en: "Storyboard" },
  lineart: { ko: "선화", en: "Line art" },
  color: { ko: "채색", en: "Color" },
  lettering: { ko: "식자", en: "Lettering" },
  review: { ko: "검토", en: "Review" },
  localization: { ko: "현지화", en: "Localization" },
  export: { ko: "내보내기", en: "Export" },
};

const NEXT_TASK_STATUS: Readonly<Record<StudioProductionTaskStatus, StudioProductionTaskStatus>> = {
  backlog: "ready",
  ready: "in-progress",
  "in-progress": "review",
  blocked: "ready",
  review: "done",
  done: "done",
};

const TASK_STATUS_LABELS: Readonly<Record<StudioProductionTaskStatus, TaskLabel>> = {
  backlog: { ko: "대기", en: "Waiting" },
  ready: { ko: "시작 가능", en: "Ready" },
  "in-progress": { ko: "진행 중", en: "In progress" },
  blocked: { ko: "막힘", en: "Blocked" },
  review: { ko: "검토 중", en: "In review" },
  done: { ko: "완료", en: "Done" },
};

function StatusBadge({ status, locale: _locale }: { readonly status: ResultStatus; readonly locale: Locale }) {
  const bt = useBilingual("StudioProjectFeatureSuitePanel.status");
  return (
    <span className={cn(
      "inline-flex min-h-8 items-center rounded-full border px-3 text-xs font-bold",
      status === "ready" || status === "pass"
        ? "border-success/30 bg-success-soft/20 text-success"
        : status === "blocked"
          ? "border-danger/30 bg-danger-soft/20 text-danger"
          : "border-warning/35 bg-warning-soft/20 text-warning",
    )}>
      {statusLabel(status, bt)}
    </span>
  );
}

const PAGE_SIZE = 100;

function StoryPlanRows({ beats, target, removeBeat }: {
  readonly beats: readonly StudioStoryBeat[];
  readonly target: ChapterPanelTarget;
  readonly removeBeat: (id: string) => void;
}) {
  const bt = useBilingual("studioFeatureSuite.story");
  const first = beats.findIndex(beat => beat.sourceChapterId === target.chapter.id);
  const chapterPage = Math.floor(Math.max(0, first) / PAGE_SIZE);
  const [selectedPage, setSelectedPage] = useState<number | null>(null);
  const paged = beats.length > 180;
  const page = Math.min(selectedPage ?? chapterPage, Math.max(0, Math.ceil(beats.length / PAGE_SIZE) - 1));
  const start = page * PAGE_SIZE;
  const visible = paged ? beats.slice(start, start + PAGE_SIZE) : beats;
  const control = buttonClass({ variant: "outline", className: "min-h-11 h-auto whitespace-normal" });
  return <>
    {paged && <div className="mt-4 flex flex-wrap items-center gap-2 text-sm text-fg">
      <p aria-live="polite">{bt(`전체 ${beats.length}컷 중 ${start + 1}~${start + visible.length}컷`,
        `Panels ${start + 1}–${start + visible.length} of ${beats.length}`)}</p>
      <button type="button" className={control} disabled={!page} onClick={() => setSelectedPage(page - 1)}>
        {bt("이전 컷 보기", "Previous panels")}
      </button>
      <button type="button" className={control} disabled={start + visible.length >= beats.length} onClick={() => setSelectedPage(page + 1)}>
        {bt("다음 컷 보기", "Next panels")}
      </button>
      {first >= 0 && chapterPage !== page && <button type="button" className={control} onClick={() => setSelectedPage(null)}>
        {bt("이 회차 첫 컷으로", "First panel of this episode")}
      </button>}
    </div>}
    <div className="mt-4 space-y-2">
      {visible.map((beat, index) => (
        <div key={beat.id}>
          {(index === 0 || beat.sourceChapterId !== visible[index - 1]?.sourceChapterId) && (
            <h3 className="mb-2 mt-4 text-sm font-bold text-fg-2 [overflow-wrap:anywhere] [word-break:keep-all]" data-studio-plan-chapter>
              {target.titles.get(beat.sourceChapterId ?? "") ?? bt("회차 미지정", "Unassigned panels")}
            </h3>
          )}
          <div className="flex items-start gap-3 rounded-xl border border-line bg-panel p-3">
            <span className="mt-0.5 rounded-full bg-accent-soft px-2 py-1 text-xs font-bold text-accent">{beat.order + 1}</span>
            <div className="min-w-0 flex-1 [overflow-wrap:anywhere] [word-break:keep-all]">
              <p className="text-sm font-bold text-fg">{beat.summary}</p>
              {beat.dialogue ? <p className="mt-1 whitespace-pre-line text-sm text-fg-2">“{beat.dialogue}”</p> : null}
            </div>
            <button type="button" onClick={() => removeBeat(beat.id)} disabled={beats.length <= 1} aria-label={bt(`${beat.order + 1}컷 삭제`, `Remove panel ${beat.order + 1}`)}
              className={buttonClass({ variant: "quiet", size: "icon", className: "size-11 shrink-0" })}>
              <Trash2 size={15} aria-hidden="true" />
            </button>
          </div>
        </div>
      ))}
    </div>
  </>;
}

function StorySuite({
  projectId,
  locale,
  view,
  focused = false,
  throughEpisode,
}: {
  readonly projectId: string;
  readonly locale: "ko" | "en";
  readonly view: string;
  readonly focused?: boolean;
  readonly throughEpisode?: number;
}) {
  const bt = useBilingual("studioFeatureSuite.story");
  const suite = useStudioProjectFeatureSuite(projectId, locale);
  const workspace = useStudioProjectWorkspace(projectId, locale);
  const state = suite.state;
  const workspaceState = workspace.state;
  const [kind, setKind] = useState<StudioStoryBeatKind>("dialogue");
  const [summary, setSummary] = useState("");
  const [dialogue, setDialogue] = useState("");

  const storyboard = useMemo(
    () => state ? safeResult(() => planStudioStoryboard(state.storyBeats)) : null,
    [state],
  );
  const continuity = useMemo(() => workspaceState
    ? safeResult(() => analyzeStudioStoryContinuity(
      workspaceState.story.bible,
      workspaceState.story.states,
      workspaceState.story.transitions,
    ))
    : null, [workspaceState]);

  const addBeat = (target: ChapterPanelTarget) => {
    if (!summary.trim()) return;
    const saved = target.addPanel({
      id: `beat:${crypto.randomUUID()}`,
      sceneId: `scene:${crypto.randomUUID()}`,
      kind, summary: summary.trim(), dialogue: dialogue.trim(),
      characterIds: kind === "transition" ? [] : ["character:lead"],
      locationId: "location:opening",
    });
    if (!saved) return;
    setSummary("");
    setDialogue("");
  };

  const showPlanner = ["overview", "episodes", "script"].includes(view);
  const fromSeason = view === "episodes" || throughEpisode !== undefined
    ? { throughEpisode, editingPanel: Boolean(summary || dialogue) } : undefined;
  const showContinuity = ["overview", "characters", "world", "timeline", "relations", "references"].includes(view);

  if (!state) return suite.error ? <div className="space-y-5">
    <p role="alert" className="text-sm text-bad">{bt("기존 컷 계획을 읽지 못했어요. 저장된 컷을 보호하려고 컷 편집을 잠시 멈췄어요.", "Could not read the panel plan. Panel edits are paused to protect your work.")}</p>
    {showPlanner && <StudioStoryDevelopmentPanel projectId={projectId} focused={focused} fromSeason={fromSeason} onApplyBeats={() => false} />}
  </div> : null;

  const applyAdaptationBeats = (beats: readonly StudioStoryBeat[], mode: "replace" | "append") => {
    return suite.update((current) => {
      if (current.projectId !== state.projectId || JSON.stringify(current.storyBeats) !== JSON.stringify(state.storyBeats)) {
        throw new Error("Panel plan changed before applying the preview.");
      }
      return { ...current, storyBeats: updateStudioStoryPlan(current.storyBeats, beats, mode, crypto.randomUUID()) };
    }) !== null;
  };

  const removeBeat = (id: string) => {
    if (state.storyBeats.length <= 1) return;
    applyAdaptationBeats(state.storyBeats.filter(beat => beat.id !== id), "replace");
  };

  const planningCards = (target?: ChapterPanelTarget) => (
    <div className={cn("grid gap-5", target && showContinuity && "xl:grid-cols-2")}>
      {target ? (
        <FeatureCard
          icon={FileText}
          title={bt("컷 계획", "Panel plan")}
          description={bt("장면의 목적과 대사를 입력하면 샷 크기·카메라·말풍선 여백·스크롤 간격을 제안해요. 원고는 자동으로 변경하지 않아요.", "Story beats produce shot, camera, dialogue-space and scroll-gap suggestions without changing the manuscript.")}
        >
          <p className="mb-2 text-sm text-fg-2 [overflow-wrap:anywhere] [word-break:keep-all]">
            {bt(`‘${target.chapter.title || "현재 회차"}’ 마지막에 컷을 넣어요.`, `Add a panel at the end of “${target.chapter.title || "this chapter"}”.`)}
          </p>
          <div className="grid gap-2 sm:grid-cols-[9rem_1fr]">
            <select value={kind} onChange={(event) => setKind(event.target.value as StudioStoryBeatKind)} className={PANEL_FIELD} aria-label={bt("장면 종류", "Beat kind")}>
              <option value="setup">{bt("도입", "Setup")}</option>
              <option value="dialogue">{bt("대화", "Dialogue")}</option>
              <option value="action">{bt("행동", "Action")}</option>
              <option value="reaction">{bt("반응", "Reaction")}</option>
              <option value="reveal">{bt("반전·공개", "Reveal")}</option>
              <option value="transition">{bt("전환", "Transition")}</option>
            </select>
            <input value={summary} onChange={(event) => setSummary(event.target.value)} aria-label={bt("컷에 담을 사건", "Panel action")}
              placeholder={bt("장면에서 일어나는 핵심 사건", "What happens in this beat")} className={PANEL_FIELD} />
          </div>
          <div className="mt-2 flex gap-2">
            <input value={dialogue} onChange={(event) => setDialogue(event.target.value)} aria-label={bt("컷에 넣을 대사", "Panel dialogue")}
              placeholder={bt("선택 사항: 주요 대사", "Optional dialogue")} className={PANEL_FIELD} />
            <button type="button" onClick={() => addBeat(target)} disabled={!summary.trim()} className={buttonClass({ className: "min-h-11 shrink-0 gap-1.5" })}>
              <Plus size={15} aria-hidden="true" />
              {bt("추가", "Add")}
            </button>
          </div>
          <StoryPlanRows key={target.chapter.id} beats={state.storyBeats} target={target} removeBeat={removeBeat} />
          {storyboard ? (
            <div className="mt-4 grid grid-cols-[1fr_auto_1fr] gap-2 sm:grid-cols-3 sm:gap-3" data-studio-plan-metrics>
              <Metric label={bt("예상 컷", "Planned shots")} value={storyboard.shots.length} />
              <Metric label={bt("예상 원고 높이", "Estimated height")} value={`${formatNumber(storyboard.estimatedCanvasHeightPx)}px`} />
              <Metric label={bt("확인할 항목", "Warnings")} value={storyboard.warnings.length} />
            </div>
          ) : null}
        </FeatureCard>
      ) : null}

      {showContinuity ? (
        <FeatureCard
          icon={Workflow}
          title={bt("앞뒤 맞추기", "Continuity")}
          description={bt("캐릭터 의상·외형·부상·소품·알고 있는 정보·장소가 장면 사이에서 설명 없이 바뀌는지 검사해요.", "Detect unexplained changes in costume, appearance, injuries, props, knowledge and location.")}
        >
          <div className="grid grid-cols-3 gap-3">
            <Metric label={bt("캐릭터", "Characters")} value={workspaceState?.story.bible.characters.length ?? 0} />
            <Metric label={bt("장소", "Locations")} value={workspaceState?.story.bible.locations.length ?? 0} />
            <Metric label={bt("설정 사실", "Facts")} value={workspaceState?.story.bible.facts.length ?? 0} />
          </div>
          <div className="mt-4 flex items-center justify-between rounded-xl border border-line bg-panel p-3">
            <div>
              <b className="text-sm text-fg">{bt("연속성 검사 결과", "Continuity result")}</b>
              <p className="mt-1 text-xs text-fg-3">
                {continuity
                  ? (bt(`오류 ${continuity.blockingCount}개 · 확인 ${continuity.warningCount}개`, `${continuity.blockingCount} blocking · ${continuity.warningCount} warnings`))
                  : (bt("스토리 데이터를 준비하고 있어요.", "Preparing story data."))}
              </p>
            </div>
            {continuity ? <StatusBadge status={continuity.status} locale={locale} /> : null}
          </div>
          {continuity?.issues.slice(0, 4).map((issue) => (
            <p key={`${issue.code}:${issue.toSceneId}`} className="mt-2 rounded-xl border border-warning/25 bg-warning-soft/10 px-3 py-2 text-xs leading-5 text-fg-2">
              {bt(issue.messageKo, issue.messageEn)}
            </p>
          ))}
        </FeatureCard>
      ) : null}
    </div>
  );
  return (
    <div className="space-y-5">
      {suite.error && <p role="alert" className="text-sm text-bad">{suite.error}</p>}
      {showPlanner ? state.projectId === projectId && (
        <StudioStoryDevelopmentPanel projectId={projectId} focused={focused} fromSeason={fromSeason} currentBeats={state.storyBeats} onApplyBeats={applyAdaptationBeats}>
          {target => (
            <details className="rounded-2xl border border-line bg-card" data-studio-current-panel-plan="true">
              <summary className="min-h-12 cursor-pointer px-4 py-3 text-sm font-bold text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent">
                {bt(`현재 컷 계획 ${state.storyBeats.length}컷 · 내용 확인과 수정`, `Current ${state.storyBeats.length}-panel plan · View and edit`)}
              </summary>
              <div className="border-t border-line p-3">{planningCards(target)}</div>
            </details>
          )}
        </StudioStoryDevelopmentPanel>
      ) : planningCards()}
    </div>
  );
}

function ProductionPipeline({ projectId, locale }: { readonly projectId: string; readonly locale: string }) {
  const bt = useBilingual("studioFeatureSuite.production");
  const workspace = useStudioProjectWorkspace(projectId, locale);
  const workspaceState = workspace.state;
  const report = useMemo(
    () => workspaceState ? safeResult(() => analyzeStudioProductionPipeline(workspaceState.productionTasks)) : null,
    [workspaceState],
  );

  const advance = (taskId: string) => {
    workspace.update((current) => ({
      ...current,
      productionTasks: current.productionTasks.map((task) => task.id === taskId
        ? {
          ...task,
          status: NEXT_TASK_STATUS[task.status],
          blockedReason: task.status === "blocked" ? null : task.blockedReason,
        }
        : task),
    }));
  };

  if (!workspaceState || !report) return null;
  return (
    <FeatureCard
      icon={Workflow}
      title={bt("제작 단계", "Stages")}
      description={bt("대본부터 출력까지 의존 관계와 담당 작업량을 계산하고, 다음으로 진행 가능한 작업을 바로 표시해요.", "Calculate dependencies and workload from story through export, then surface tasks that can move next.")}
    >
      <div className="grid grid-cols-3 gap-3">
        <Metric label={bt("전체 진행", "Overall progress")} value={`${Math.round(report.progress * 100)}%`} />
        <Metric label={bt("바로 시작 가능", "Ready now")} value={report.readyTaskIds.length} />
        <Metric label={bt("막힌 작업", "Blocked")} value={report.dependencyBlockedTaskIds.length} />
      </div>
      <div
        role="progressbar"
        aria-label={bt("전체 진행", "Overall progress")}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(report.progress * 100)}
        className="mt-3 h-2 overflow-hidden rounded-full bg-raised"
      >
        <div className="h-full bg-accent" style={{ width: `${Math.round(report.progress * 100)}%` }} />
      </div>
      <div className="mt-4 space-y-2">
        {workspaceState.productionTasks.map((task) => (
          <div key={task.id} className="flex flex-col gap-3 rounded-xl border border-line bg-panel p-3 sm:flex-row sm:items-center">
            <div className="min-w-0 flex-1">
              <p className="text-xs font-bold text-accent">{bt(TASK_STAGE_LABELS[task.stage].ko, TASK_STAGE_LABELS[task.stage].en)}</p>
              <b className="mt-1 block truncate text-sm text-fg">{task.title}</b>
              <p className="mt-1 text-xs text-fg-3">{bt(TASK_STATUS_LABELS[task.status].ko, TASK_STATUS_LABELS[task.status].en)} · {bt(`${task.estimateHours}시간`, `${task.estimateHours}h`)}</p>
            </div>
            <button type="button" onClick={() => advance(task.id)} disabled={task.status === "done"} className={buttonClass({ variant: "outline", size: "sm" })}>
              {task.status === "done"
                ? (bt("완료", "Done"))
                : (bt("다음 단계", "Advance"))}
            </button>
          </div>
        ))}
      </div>
    </FeatureCard>
  );
}

/** 작품에 저장한 자료를 읽는 기능만 모은다. 앱이 넣어 둔 예시로 점수나 결과를 만들지 않는다. */
export function StudioProjectFeatureSuitePanel({
  projectId,
  section,
  view,
  locale,
  focusedStory = false,
  throughEpisode,
}: {
  readonly projectId: string;
  readonly section: StudioProjectSection;
  readonly view: string;
  readonly locale: "ko" | "en";
  readonly focusedStory?: boolean;
  readonly throughEpisode?: number;
}) {
  if (section === "story" && view !== "localization") {
    return <StorySuite projectId={projectId} locale={locale} view={view} focused={focusedStory} throughEpisode={throughEpisode} />;
  }
  if (section === "production" && ["board", "pipeline", "calendar", "workload"].includes(view)) {
    return <ProductionPipeline projectId={projectId} locale={locale} />;
  }
  if (section === "production" && view === "documents") {
    return <StudioProjectDesignTemplatePanel projectId={projectId} locale={locale} />;
  }
  if (section === "assets" && ["project", "installed", "rights"].includes(view)) {
    return <StudioProjectDesignTemplatePanel projectId={projectId} locale={locale} folded />;
  }
  return null;
}
