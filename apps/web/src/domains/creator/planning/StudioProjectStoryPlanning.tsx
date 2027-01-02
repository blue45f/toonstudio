/**
 * 프로젝트 story 뷰에 기획 9대 표면을 실제로 장착하는 연결 컴포넌트.
 *
 * - episodes: StudioEpisodeStoryPage + 시즌 비트 보드 + 캐릭터 커버리지 맵 + 씨앗 빌더 + 독자 반응 카드
 * - characters: StudioCharacterSheetPanel (서술형 캐릭터 시트 + 등장 회차 추적)
 * - world: StudioWorldLoreHub (세계관 설정 허브 + 고유명사 일관성 검사, lazy)
 * - timeline: StudioPlotlineTimeline + StudioLoreTimeline + StudioEpisodeContinuitySurface (플롯라인·연표·연속성 타임라인)
 * - relations: StudioLoreGraph + 캐릭터 관계 요약 (설정·캐릭터 관계도, lazy)
 * - foreshadow: StudioForeshadowLedgerPanel (복선 장부, lazy)
 * - concordance: StudioFactConcordancePanel (사실 색인, lazy)
 */
import { Suspense, useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { useApiResource } from "@/platform/use-api-resource";
import { useT } from "@/shared/lib/i18n";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { lazyRetry } from "@/shared/lib/lazy-retry";
import type { CreatorAnalyticsResponse } from "../analytics/types";
import { STUDIO_PROJECT_DIAGNOSTIC_SOURCE_UPDATED_EVENT, parseStudioProjectDiagnosticSource } from "../project/project-diagnostic-source-store";
import type { StudioProjectDiagnosticSource } from "../project/project-diagnostics";
import { updateStudioProjectStory } from "../project/project-feature-adapters";
import { studioProjectSectionHref } from "../studio-project-views";
import { ensureStudioProjectWorkspaceState } from "../project/project-workspace-store";
import { r3c04StatusText } from "../studio-creator-workflow-status-i18n";
import { StudioCharacterCoverageMap } from "./StudioCharacterCoverageMap";
import { StudioCharacterSheetPanel } from "./StudioCharacterSheetPanel";
import { episodeDisplayTitle } from "./story-continuation";
import { appendStudioEpisodeDraft } from "./studio-episode-continuation";
import { StudioEpisodeStoryPage } from "./StudioEpisodeStoryPage";
import type { ForeshadowSeedDraft } from "./StudioForeshadowLedgerPanel";
import { StudioReaderReactionQuoteCard } from "./StudioReaderReactionQuoteCard";
import { StudioSeasonBeatBoard } from "./StudioSeasonBeatBoard";
import { StudioStorySeedBuilder } from "./StudioStorySeedBuilder";
import { upsertStoryCharacterProfile, upsertStoryCharacterRelation, type StudioStoryCharacterProfile, type StudioStoryCharacterRelation } from "./studio-character-profile";
import { studioEpisodeDocumentHref } from "./studio-episode-document-handoff";
import { resolveEpisodeMetricsLoad } from "./studio-episode-metrics-overlay";
import type { EpisodePlanWithSynopsis } from "./studio-episode-synopsis";
import { buildFactConcordance, loadFactConcordanceSideData, saveFactConcordanceSideData, type FactCheckVerdict, type FactConcordanceSideData } from "./studio-fact-concordance";
import { STUDIO_FORESHADOW_UPDATED_EVENT, deriveForeshadowDigest, ensureStudioForeshadowLedger, readStudioForeshadowLedger, saveStudioForeshadowSeed, saveStudioForeshadowStatus, type ForeshadowSeed, type ForeshadowStatus, type StudioForeshadowLedgerState } from "./studio-foreshadow-ledger";
import { currentPlanningEpisodeId } from "./studio-planning-current-episode";
import { useProjectPlanning } from "./use-project-planning";
import { readStudioProjectPlanning, saveStudioEpisodePlan, writeStudioProjectPlanning, type StudioProjectPlanningState } from "./studio-planning-store";
import { defaultPlotlineTracks, type PlotlineCard } from "./studio-plotline-timeline";
import { buildReaderReactionQuoteCard, pickReaderReactionMemoTarget } from "./studio-reader-reaction-quote";
import {
  DEFAULT_CONCORDANCE_CHECKER_ID, STUDIO_STORY_PLANNING_VIEW_ITEMS, STUDIO_STORY_PLANNING_VIEWS,
  appendConcordanceCheck, appendConcordanceManuscriptFix, applyPlotlineCardsToPlanningState,
  buildFactConcordanceTerms, buildForeshadowEpisodeOptions, buildForeshadowFactOptions,
  buildPublishedEpisodesFromPlanning, createForeshadowSeedFromDraft, deriveCharacterAppearancesFromPlans,
  nextStoryPlanningTabView, normalizeStudioStoryPlanningView, reconcilePlotlineCardsWithPlans,
  studioStoryPlanningViewItem, type StudioProjectStoryPlanningView,
} from "./studio-story-planning-views";
import { buildStorySeedEpisodeUpdate, hasStorySeedEpisodeContent, restoreStorySeedEpisodeUpdate, type StorySeedDraft, type StorySeedEpisodeUpdate, type StorySeedPlanPatch, type StorySeedSettingRef } from "./studio-story-seed";
import { buildStorySeedSettingRefs, resolveStorySeedReferencedSettings } from "./studio-story-seed-settings";
import { createWorldLoreExamples } from "./studio-world-lore";
import { STUDIO_WORLD_LORE_UPDATED_EVENT, ensureStudioWorldLore, readStudioWorldLore, saveStudioWorldLoreEntries, type StudioWorldLoreState } from "./studio-world-lore-store";
import { useStudioEpisodeDocumentTargets } from "./useStudioEpisodeDocumentTargets";
import { storyStructureMapStorageKey } from "./story-structure-map-storage";
import type { SerializedArcBiblePack } from "../editorial-remix/pacing/season-arc-bible";
import type { FreshIdeasStorySeedPayload } from "../editorial-remix/storyboard/story-seed-bridge";
import type { FreshIdeasThreeCutStoryboardPacket } from "../editorial-remix/storyboard/cut-seed-packet";
import { StudioStorySeedPlanningHandoffBar } from "./StudioStorySeedPlanningHandoffBar";
import { EpisodePacingVisualStrip } from "./StudioStoryPlanningVisuals";
import { useStoryPlanningDocument } from "./use-story-planning-document";
import { LIVING_SPEC_UPDATED_EVENT } from "./studio-story-living-spec-types";
import type { PersistedStoryLivingSpecRecord } from "./StudioStoryLivingSpecWorkbench";
import type { StoryLivingSpecState } from "./studio-story-living-spec-store";
import { deriveEpisodeTelemetryFromPlanningSurfaces, type FreshIdeasLivingSpecProposalBatch } from "./studio-story-seed-living-spec-bridge";

export { STUDIO_STORY_PLANNING_VIEWS };
export type { StudioProjectStoryPlanningView };
const FACT_CONCORDANCE_UPDATED_EVENT = "toonstudio:fact-concordance-updated";

const LazyWorldLoreSurface = lazyRetry(() => import("./StudioWorldLoreSurface").then((m) => ({ default: m.StudioWorldLoreSurface })), "StudioWorldLoreSurface");
const LazyEpisodeContinuitySurface = lazyRetry(() => import("./StudioEpisodeContinuitySurface").then((m) => ({ default: m.StudioEpisodeContinuitySurface })), "StudioEpisodeContinuitySurface");
const LazyPlotlineTimeline = lazyRetry(() => import("./StudioPlotlineTimeline").then((m) => ({ default: m.StudioPlotlineTimeline })), "StudioPlotlineTimeline");
const LazyPlotlineMatrixPanel = lazyRetry(() => import("./StudioPlotlineMatrixPanel").then((m) => ({ default: m.StudioPlotlineMatrixPanel })), "StudioPlotlineMatrixPanel");
const LazyLoreTimeline = lazyRetry(() => import("./StudioLoreTimeline").then((m) => ({ default: m.StudioLoreTimeline })), "StudioLoreTimeline");
const LazyLoreGraph = lazyRetry(() => import("./StudioLoreGraph").then((m) => ({ default: m.StudioLoreGraph })), "StudioLoreGraph");
const LazyForeshadowLedgerPanel = lazyRetry(() => import("./StudioForeshadowLedgerPanel").then((m) => ({ default: m.StudioForeshadowLedgerPanel })), "StudioForeshadowLedgerPanel");
const LazyFactConcordancePanel = lazyRetry(() => import("./StudioFactConcordancePanel").then((m) => ({ default: m.StudioFactConcordancePanel })), "StudioFactConcordancePanel");
const LazyStoryStructureMap = lazyRetry(() => import("./StudioStoryStructureMap").then((m) => ({ default: m.StudioStoryStructureMap })), "StudioStoryStructureMap");
const LazyStructureMapServerSync = lazyRetry(() => import("./StudioStructureMapServerSync").then((m) => ({ default: m.StudioStructureMapServerSync })), "StudioStructureMapServerSync");
const LazyPlanningDetailPanel = lazyRetry(() => import("./StudioPlanningDetailPanel").then((m) => ({ default: m.StudioPlanningDetailPanel })), "StudioPlanningDetailPanel");
const LazyProjectMembersPanel = lazyRetry(() => import("../project/StudioProjectMembersPanel").then((m) => ({ default: m.StudioProjectMembersPanel })), "StudioProjectMembersPanel");
const LazyStudioFreshIdeasWorkbenchCard = lazyRetry(() => import("../public/editorial-remix-workbench").then((m) => ({ default: m.StudioFreshIdeasV2WorkbenchCard })), "StudioFreshIdeasV2WorkbenchCard");
const LazyStudioStoryLivingSpecWorkbench = lazyRetry(() => import("./StudioStoryLivingSpecWorkbench").then((m) => ({ default: m.StudioStoryLivingSpecWorkbench })), "StudioStoryLivingSpecWorkbench");

export interface StudioProjectStoryPlanningProps {
  readonly projectId: string;
  readonly view: StudioProjectStoryPlanningView;
  readonly onViewChange?: (view: StudioProjectStoryPlanningView) => void;
  readonly currentUserId?: string;
  /** 문서 이름공간 소유자. 공유 프로젝트를 열 때만 현재 사용자와 다르다. */
  readonly projectOwnerId?: string;
}

function safeLoad<T>(reader: () => T): T | null {
  if (typeof window === "undefined") return null;
  try {
    return reader();
  } catch {
    return null;
  }
}

function useProjectStorySource(projectId: string) {
  const [source, setSource] = useState<StudioProjectDiagnosticSource | null>(() =>
    safeLoad(() => ensureStudioProjectWorkspaceState(window.localStorage, projectId)),
  );
  useEffect(() => {
    setSource(safeLoad(() => ensureStudioProjectWorkspaceState(window.localStorage, projectId)));
    const onUpdated = (event: Event) => {
      if (!(event instanceof CustomEvent)) return;
      const next = parseStudioProjectDiagnosticSource(event.detail, projectId);
      if (next) setSource(next);
    };
    window.addEventListener(STUDIO_PROJECT_DIAGNOSTIC_SOURCE_UPDATED_EVENT, onUpdated);
    return () => window.removeEventListener(STUDIO_PROJECT_DIAGNOSTIC_SOURCE_UPDATED_EVENT, onUpdated);
  }, [projectId]);
  return [source, setSource] as const;
}

function useProjectWorldLore(projectId: string) {
  const [lore, setLore] = useState<StudioWorldLoreState | null>(() =>
    safeLoad(() => ensureStudioWorldLore(window.localStorage, projectId)),
  );
  useEffect(() => {
    setLore(safeLoad(() => ensureStudioWorldLore(window.localStorage, projectId)));
    const onUpdated = (event: Event) => {
      if (!(event instanceof CustomEvent)) return;
      const next = readStudioWorldLore(window.localStorage, projectId);
      if (next) setLore(next);
    };
    window.addEventListener(STUDIO_WORLD_LORE_UPDATED_EVENT, onUpdated);
    return () => window.removeEventListener(STUDIO_WORLD_LORE_UPDATED_EVENT, onUpdated);
  }, [projectId]);
  return [lore, setLore] as const;
}

function PlanningBoardSkeleton() {
  const t = useT();
  const label = t("studio.canvas.shell.loadingPanel", "패널을 여는 중...");
  return (
    <div className="skeleton-group space-y-4 rounded-xl border border-line bg-panel p-4" role="status" aria-live="polite" aria-atomic="true" aria-busy="true" data-story-planning-skeleton="true">
      <span className="sr-only">{label}</span>
      <div className="space-y-2" aria-hidden="true">
        <div className="skeleton h-4 w-44 rounded-md" />
        <div className="skeleton h-3 w-72 max-w-full rounded-md" />
      </div>
      <div className="grid gap-3 sm:grid-cols-3" aria-hidden="true">
        <div className="skeleton h-24 rounded-lg" />
        <div className="skeleton h-24 rounded-lg" />
        <div className="skeleton h-24 rounded-lg" />
      </div>
    </div>
  );
}

function StoryPlanningViewSwitcher({
  activeView,
  onSelectView,
}: {
  readonly activeView: StudioProjectStoryPlanningView;
  readonly onSelectView: (nextView: StudioProjectStoryPlanningView) => void;
}) {
  const t = useBilingual("StudioProjectStoryPlanning.views");
  const tabRefs = useRef<Partial<Record<StudioProjectStoryPlanningView, HTMLButtonElement | null>>>({});
  const currentItem = studioStoryPlanningViewItem(activeView);

  const handleKeyDown = (event: KeyboardEvent<HTMLButtonElement>, viewId: StudioProjectStoryPlanningView) => {
    const next = nextStoryPlanningTabView(viewId, event.key);
    if (!next) return;
    event.preventDefault();
    onSelectView(next);
    tabRefs.current[next]?.focus();
  };

  return (
    <header className="rounded-2xl border border-line bg-panel p-2" data-story-planning-switcher="true">
      <div role="tablist" aria-label={t("스토리 기획 보드 전환", "Switch story planning board")} className="flex items-center gap-1 overflow-x-auto overscroll-contain sm:flex-wrap">
        {STUDIO_STORY_PLANNING_VIEW_ITEMS.map((item) => {
          const active = item.id === activeView;
          return (
            <button
              key={item.id}
              ref={(element) => { tabRefs.current[item.id] = element; }}
              type="button"
              role="tab"
              id={`story-planning-tab-${item.id}`}
              aria-selected={active}
              aria-controls={`story-planning-panel-${item.id}`}
              tabIndex={active ? 0 : -1}
              data-story-planning-tab={item.id}
              data-active={active ? "true" : "false"}
              onClick={() => onSelectView(item.id)}
              onKeyDown={(event) => handleKeyDown(event, item.id)}
              className={
                active
                  ? "relative inline-flex min-h-11 shrink-0 items-center gap-2 rounded-lg bg-raised px-3 text-sm font-semibold text-fg transition-colors duration-150 motion-reduce:transition-none [word-break:keep-all] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                  : "relative inline-flex min-h-11 shrink-0 items-center gap-2 rounded-lg px-3 text-sm font-medium text-fg-2 transition-colors duration-150 hover:bg-raised/60 hover:text-fg motion-reduce:transition-none [word-break:keep-all] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              }
            >
              <span aria-hidden="true" className={active ? "font-mono text-xs tabular-nums text-accent" : "font-mono text-xs tabular-nums text-fg-3"}>{item.indexLabel}</span>
              <span className="whitespace-nowrap">{t(item.labelKo, item.labelEn)}</span>
              <span aria-hidden="true" data-story-planning-active-rail={active ? "true" : "false"} className={active ? "pointer-events-none absolute inset-x-2 bottom-0 h-[2px] rounded-full bg-accent" : "pointer-events-none absolute inset-x-2 bottom-0 h-[2px] rounded-full bg-transparent"} />
            </button>
          );
        })}
      </div>
      <p className="mt-2 border-t border-line px-2 pt-2 text-xs leading-5 text-fg-2 [word-break:keep-all]">{t(currentItem.summaryKo, currentItem.summaryEn)}</p>
    </header>
  );
}

function PlanningPacingOverview({ projectId, pickedEpisodeId }: { readonly projectId: string; readonly pickedEpisodeId: string | null }) {
  const [planning] = useProjectPlanning(projectId);
  if (!planning) return null;
  return (
    <EpisodePacingVisualStrip
      episodes={planning.plans}
      selectedEpisodeId={pickedEpisodeId ?? planning.plans[0]?.episodeId ?? null}
      title={planning.season.title}
    />
  );
}

export function StudioProjectStoryPlanning({ projectId, view, onViewChange, currentUserId, projectOwnerId }: StudioProjectStoryPlanningProps) {
  const [activeView, setActiveView] = useState<StudioProjectStoryPlanningView>(() => normalizeStudioStoryPlanningView(view));
  const [pickedEpisodeId, setPickedEpisodeId] = useState<string | null>(null);
  const [timelineCards, setTimelineCards] = useState<readonly PlotlineCard[]>([]);

  useEffect(() => { setActiveView(normalizeStudioStoryPlanningView(view)); }, [view]);
  useEffect(() => { setPickedEpisodeId(null); setTimelineCards([]); }, [projectId]);

  const selectView = useCallback((nextView: StudioProjectStoryPlanningView) => {
    setActiveView(nextView);
    onViewChange?.(nextView);
  }, [onViewChange]);

  const openEpisodeInSynopsis = useCallback((episodeId: string) => {
    setPickedEpisodeId(episodeId);
    selectView("episodes");
  }, [selectView]);

  return (
    <div className="space-y-4" data-story-planning-root={activeView}>
      <StoryPlanningViewSwitcher activeView={activeView} onSelectView={selectView} />
      {currentUserId && projectOwnerId && (activeView === "structure" || activeView === "planning-detail") ? (
        <Suspense fallback={null}>
          <LazyProjectMembersPanel ownerId={projectOwnerId} projectId={projectId} currentUserId={currentUserId} />
        </Suspense>
      ) : null}
      <PlanningPacingOverview projectId={projectId} pickedEpisodeId={pickedEpisodeId} />
      <div role="tabpanel" id={`story-planning-panel-${activeView}`} aria-labelledby={`story-planning-tab-${activeView}`} data-story-planning-panel={activeView}>
        {activeView === "episodes" ? (
          <EpisodeSynopsisSurface key={projectId} projectId={projectId} currentUserId={currentUserId} pickedEpisodeId={pickedEpisodeId} onPickEpisode={setPickedEpisodeId} />
        ) : activeView === "characters" ? (
          <CharacterSheetSurface projectId={projectId} ownerId={projectOwnerId} onOpenEpisode={openEpisodeInSynopsis} />
        ) : (
          <Suspense fallback={<PlanningBoardSkeleton />}>
            {activeView === "structure" ? (
              currentUserId && projectOwnerId ? (
                <LazyStructureMapServerSync key={projectId} ownerId={projectOwnerId} projectId={projectId} />
              ) : (
                <LazyStoryStructureMap key={projectId} storageKey={storyStructureMapStorageKey(projectId)} />
              )
            ) : activeView === "planning-detail" ? (
              <LazyPlanningDetailPanel key={projectId} workId={projectId} ownerId={projectOwnerId} />
            ) : activeView === "world" ? (
              <WorldLoreSurface projectId={projectId} />
            ) : activeView === "timeline" ? (
              <TimelineSurface projectId={projectId} cards={timelineCards} onCardsStateChange={setTimelineCards} onOpenEpisode={openEpisodeInSynopsis} />
            ) : activeView === "relations" ? (
              <RelationsSurface projectId={projectId} onOpenWorld={() => selectView("world")} onOpenCharacters={() => selectView("characters")} />
            ) : activeView === "foreshadow" ? (
              <ForeshadowSurface projectId={projectId} />
            ) : (
              <ConcordanceSurface projectId={projectId} currentUserId={currentUserId} />
            )}
          </Suspense>
        )}
      </div>
    </div>
  );
}

function EpisodeSynopsisSurface({
  projectId,
  currentUserId,
  pickedEpisodeId,
  onPickEpisode,
}: {
  readonly projectId: string;
  readonly currentUserId?: string;
  readonly pickedEpisodeId: string | null;
  readonly onPickEpisode: (episodeId: string | null) => void;
}) {
  const t = useBilingual("StudioProjectStoryPlanning.handoff");
  const targets = useStudioEpisodeDocumentTargets(projectId);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [freshIdeasMounted, setFreshIdeasMounted] = useState(false);
  const [livingSpecMounted, setLivingSpecMounted] = useState(false);
  const [livingSpecOpen, setLivingSpecOpen] = useState(false);
  const [atelierOpenSignal, setAtelierOpenSignal] = useState(0);
  const [incomingProposalBatch, setIncomingProposalBatch] = useState<FreshIdeasLivingSpecProposalBatch | null>(null);
  const plotr = useStoryPlanningDocument(projectId);
  const plotrDoc = plotr.ready ? plotr.document : null;
  const [livingSpecState, setLivingSpecState] = useState<StoryLivingSpecState | null>(null);
  const [storySeedNotice, setStorySeedNotice] = useState<FreshIdeasStorySeedPayload | null>(null);
  const [storyboardPacketNotice, setStoryboardPacketNotice] = useState<FreshIdeasThreeCutStoryboardPacket | null>(null);
  const [seriesArcNotice, setSeriesArcNotice] = useState<SerializedArcBiblePack | null>(null);
  const [seedAppliedBannerKo, setSeedAppliedBannerKo] = useState<string | null>(null);
  const [planning, setPlanning] = useProjectPlanning(projectId);
  const [source] = useProjectStorySource(projectId);
  const [lore] = useProjectWorldLore(projectId);
  const lastSeedUndoRef = useRef<StorySeedEpisodeUpdate | null>(null);

  useEffect(() => {
    let alive = true;
    const onLivingSpecUpdated = (event: Event) => {
      if (!(event instanceof CustomEvent) || !event.detail) return;
      const detail = event.detail as Partial<PersistedStoryLivingSpecRecord>;
      if (detail.projectId === projectId && detail.state?.projectId === projectId) {
        const nextState = detail.state;
        queueMicrotask(() => { if (alive) setLivingSpecState(nextState); });
      }
    };
    window.addEventListener(LIVING_SPEC_UPDATED_EVENT, onLivingSpecUpdated);
    return () => { alive = false; window.removeEventListener(LIVING_SPEC_UPDATED_EVENT, onLivingSpecUpdated); };
  }, [projectId]);

  const bibleCharacters = useMemo(() => source?.story.bible.characters ?? [], [source]);
  const bibleLocations = useMemo(() => source?.story.bible.locations ?? [], [source]);
  const settingRefs = useMemo<readonly StorySeedSettingRef[]>(
    () => buildStorySeedSettingRefs({ bible: source?.story.bible ?? null, profiles: source?.story.narrative.profiles ?? [], lore }),
    [source, lore],
  );
  const metricsResource = useApiResource<CreatorAnalyticsResponse>(
    currentUserId ? "/api/creator/analytics?period=30d" : null,
    r3c04StatusText("studio.r3c04Status.planning.storyPlanning.metricsLoadFailed", "회차 성과를 불러오지 못했어요."),
    currentUserId ?? "",
  );
  const episodeMetrics = resolveEpisodeMetricsLoad(metricsResource);
  const appearances = useMemo(() => deriveCharacterAppearancesFromPlans(planning?.plans ?? []), [planning]);
  const activePlan = useMemo(() => planning?.plans.find((plan) => plan.episodeId === pickedEpisodeId) ?? planning?.plans[0] ?? null, [planning, pickedEpisodeId]);
  const liveTelemetry = useMemo(() => deriveEpisodeTelemetryFromPlanningSurfaces({
    episodeTitleKo: activePlan ? episodeDisplayTitle(activePlan) : planning?.season.title.trim() || "연재 기획",
    episodeNumber: activePlan?.episodeNumber ?? 1, plotrDocument: plotrDoc, livingSpecState,
  }), [activePlan, planning, plotrDoc, livingSpecState]);
  const freshIdeasContext = useMemo(() => {
    const sourceTitle = activePlan ? episodeDisplayTitle(activePlan) : planning?.season.title.trim() || "연재 기획";
    const summaryParts = [activePlan?.logline.trim(), activePlan?.goal?.trim(), activePlan?.coreConflict?.trim(), activePlan?.synopsis?.trim(), activePlan?.turningPoints.length ? `전환점: ${activePlan.turningPoints.join(", ")}` : "", liveTelemetry.cutSummaryLinesKo.length > 0 ? `실측 대본 컷: ${liveTelemetry.cutSummaryLinesKo.join(" / ")}` : ""].filter((part): part is string => Boolean(part));
    const metricParts = [`기획 회차 ${planning?.plans.length ?? 0}화`, ...(bibleCharacters.length > 0 ? [`등장인물 ${bibleCharacters.length}명`] : []), ...(lore && lore.entries.length > 0 ? [`세계관 설정 ${lore.entries.length}건`] : [])];
    return {
      sourceTitle,
      sourceSummaryKo: summaryParts.join(" ") || "현재 회차의 로그라인과 전환점을 바탕으로 5대 각도 장면 아이디어를 탐색해요.",
      sourceMetricsSummaryKo: metricParts.join(" · "),
    };
  }, [activePlan, planning, bibleCharacters.length, lore, liveTelemetry.cutSummaryLinesKo]);

  if (!planning) return <p role="alert" className="text-sm text-bad [word-break:keep-all]">
    {t("회차 기획을 열지 못했어요. 기존 내용을 보호하기 위해 새 기획을 저장하지 않았어요.", "Could not open the episode plan. No new plan was saved, so existing data is preserved.")}
  </p>;

  const handleSavePlan = (plan: EpisodePlanWithSynopsis, failureMessage?: string, expected?: StudioProjectPlanningState) => {
    try {
      setPlanning(saveStudioEpisodePlan(window.localStorage, projectId, plan, window, expected));
      setSaveError(null);
      return true;
    } catch {
      setSaveError(failureMessage ?? t("회차 기획을 저장하지 못해 원고를 열지 않았어요. 입력은 유지돼요. 다른 탭의 변경이나 저장 공간을 확인해 주세요.", "Could not save the plan or open the manuscript. Your edits are still here. Check for changes in other tabs or limited storage."));
      return false;
    }
  };

  const targetPlan = planning.plans.find((plan) => plan.episodeId === pickedEpisodeId) ?? planning.plans[0];
  const readSeedTarget = (episodeId: string | undefined) =>
    safeLoad(() => readStudioProjectPlanning(window.localStorage, projectId)?.plans.find((plan) => plan.episodeId === episodeId));
  const refuseSeedChange = (): false => {
    setSaveError(t("초안을 만든 회차가 바뀌었거나 사라졌어요. 회차를 확인해 주세요.", "The episode for this draft changed or is unavailable. Check the episode."));
    return false;
  };
  const saveSeedPlan = (plan: EpisodePlanWithSynopsis) => handleSavePlan(plan, t(
    "씨앗 변경을 저장하지 못했어요. 저장 공간을 확인한 뒤 다시 시도해 주세요.",
    "Story seed changes could not be saved. Check device storage and try again.",
  ));
  const handleApplySeed = (patch: StorySeedPlanPatch, draft: StorySeedDraft, episodeId?: string, revision?: number) => {
    const target = readSeedTarget(episodeId ?? targetPlan?.episodeId);
    if (!target || (revision !== undefined && target.revision !== revision)) return refuseSeedChange();
    const seedSettingRefs = resolveStorySeedReferencedSettings(settingRefs, draft.referencedSettingIds).map(({ id, kind, name }) => ({ id, kind, name }));
    const update = buildStorySeedEpisodeUpdate(target, { ...patch, seedSettingRefs });
    if (!saveSeedPlan(update.after)) return false;
    lastSeedUndoRef.current = update;
    return true;
  };
  const handleUndoSeed = (episodeId: string) => {
    const update = lastSeedUndoRef.current;
    const target = readSeedTarget(episodeId);
    if (!target || update?.before.episodeId !== episodeId) return refuseSeedChange();
    const restored = restoreStorySeedEpisodeUpdate(target, update);
    const changed = restored !== target;
    if (changed && !saveSeedPlan(restored)) return false;
    setSaveError(null);
    lastSeedUndoRef.current = null;
    const { revision, logline, goal, synopsis } = restored;
    return { snapshot: { revision: revision + Number(changed), logline, goal, synopsis }, hasContent: hasStorySeedEpisodeContent(restored), changed };
  };

  const reactionCard = buildReaderReactionQuoteCard(episodeMetrics);
  const reactionTarget = pickReaderReactionMemoTarget(planning.plans, reactionCard.sourceEpisode?.episodeNumber ?? null);

  return (
    <div>
      <div className="mb-4">
        <StudioReaderReactionQuoteCard
          episodeMetrics={episodeMetrics}
          memoTargetLabel={reactionTarget ? `${reactionTarget.episodeNumber}화` : null}
          savedMemo={reactionTarget?.readerReactionMemo ?? null}
          onSaveMemo={reactionTarget ? (memo) => handleSavePlan({ ...reactionTarget, readerReactionMemo: memo }, undefined, planning) : undefined}
        />
      </div>
      {targetPlan && (
        <div className="mb-4">
          <StudioStorySeedBuilder
            settingRefs={settingRefs}
            targetHasContent={hasStorySeedEpisodeContent(targetPlan)}
            targetEpisodeId={targetPlan.episodeId}
            targetEpisodeLabel={episodeDisplayTitle(targetPlan)}
            targetCurrentSnapshot={{ revision: targetPlan.revision, logline: targetPlan.logline, goal: targetPlan.goal, synopsis: targetPlan.synopsis }}
            onApplySeed={handleApplySeed}
            onUndoAppliedSeed={handleUndoSeed}
          />
        </div>
      )}
      <label className="mb-3 block text-sm font-semibold text-fg [word-break:keep-all]">
        {t("콘티·작화 대상 원고", "Storyboard and artwork manuscript")}
        <select className="mt-1 block min-h-11 w-full rounded-xl border border-line bg-panel px-3 text-sm text-fg" value={targets.selected?.id ?? ""} onChange={(event) => targets.select(event.target.value)}>
          <option value="">{t("기존 원고 선택", "Select an existing manuscript")}</option>
          {targets.documents.map((document) => <option key={document.id} value={document.id}>{document.title}</option>)}
        </select>
      </label>
      {saveError ? <p role="alert" className="mb-3 text-sm text-bad">{saveError}</p> : null}
      <StudioEpisodeStoryPage
        season={planning.season}
        plans={planning.plans}
        bible={source?.story.bible ?? null}
        lore={lore}
        loreHubHref={studioProjectSectionHref(projectId, "story", "world")}
        onSavePlan={plan => handleSavePlan(plan, undefined, planning)}
        onAppendEpisode={(source, draft) => {
          const saved = safeLoad(() => appendStudioEpisodeDraft(window.localStorage, planning, source, draft, window));
          if (!saved) return false;
          setPlanning(saved.planning);
          setSaveError(null);
          onPickEpisode(saved.episodeId);
          return true;
        }}
        selectedEpisodeId={pickedEpisodeId ?? undefined}
        onSelectEpisode={onPickEpisode}
        atelierOpenSignal={atelierOpenSignal}
        showVisualHeaderStrip={false}
        storyboardHrefForEpisode={(episodeId) => targets.selected ? studioEpisodeDocumentHref(targets.selected, episodeId, "storyboard") : null}
        renderEpisodeBoards={pick => <>
          <div className="mt-4">
            <StudioSeasonBeatBoard season={planning.season} plans={planning.plans} characters={bibleCharacters} episodeMetrics={episodeMetrics} onSelectEpisode={pick} />
          </div>
          <div className="mt-4">
            <StudioCharacterCoverageMap characters={bibleCharacters} episodes={planning.plans} appearances={appearances} episodeMetrics={episodeMetrics} onOpenEpisode={pick} />
          </div>
        </>}
      />
      {!plotr.ready ? <section role="status" aria-live="polite" aria-label={t("대본·컷 원고 불러오기", "Load the script and panel document")} className="mt-4 space-y-2 rounded-xl border border-line bg-panel p-3 text-sm text-fg [overflow-wrap:anywhere] [word-break:keep-all]">
        <p>{plotr.error ?? t("현재 프로젝트의 컷 원고를 불러오는 중이에요.", "Loading the current project's panel document.")}</p>
        <p>{t("원고 연동 생성·인계는 읽기 전용이며 기존 원본은 유지돼요.", "Generation and handoff that use this document are read-only. Existing originals are retained.")}</p>
        {plotr.error ? <button type="button" className="min-h-11 min-w-11 rounded-lg border border-line bg-card px-3 py-2 text-sm font-semibold text-fg focus-visible:outline-2 focus-visible:outline-accent" onClick={() => void plotr.reload()}>{t("컷 원고 다시 불러오기", "Reload the panel document")}</button> : null}
      </section> : null}
      <fieldset disabled={!plotr.ready} inert={!plotr.ready} aria-label={t("컷 원고 연동 생성·인계", "Generation and handoff from the panel document")} className="min-w-0 border-0 p-0">
      <StudioStorySeedPlanningHandoffBar
        projectId={projectId}
        captureSourceAuthority={plotr.captureAuthority}
        targetPlan={targetPlan}
        bibleCharacters={bibleCharacters}
        bibleLocations={bibleLocations}
        storySeedNotice={storySeedNotice}
        storyboardPacketNotice={storyboardPacketNotice}
        seriesArcNotice={seriesArcNotice}
        seedAppliedBannerKo={seedAppliedBannerKo}
        activeBindingSource={liveTelemetry.activeBindingSource}
        activeCutCount={liveTelemetry.activeCutCount}
        reviewFeedback={liveTelemetry.reviewFeedback}
        onSavePlan={handleSavePlan}
        onReplacePlanningState={setPlanning}
        onSetBannerMessage={setSeedAppliedBannerKo}
        onEnqueueLivingSpecBatch={(batch) => { if (!plotr.isReady()) return; setIncomingProposalBatch(batch); setLivingSpecMounted(true); setLivingSpecOpen(true); }}
        onPlotrAtelierSynced={(doc) => { if (plotr.acceptDocument(doc)) setAtelierOpenSignal((prev) => prev + 1); }}
      />
      <details data-testid="story-planning-fresh-ideas-disclosure" onToggle={(event) => { if (event.currentTarget.open) setFreshIdeasMounted(true); }} className="mt-4 rounded-xl border border-line bg-panel p-3">
        <summary onClick={() => setFreshIdeasMounted(true)} className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-lg px-2 text-sm font-semibold text-fg transition-[background-color,color] duration-150 hover:bg-raised motion-reduce:transition-none [word-break:keep-all] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent">
          <span>{t("아이디어 리믹스 · 스토리 컷 시드 작업대", "Idea remix · Story cut seed workbench")}</span>
          <span className="font-mono text-xs text-fg-3">{t("다양한 시점과 갈등 비율로 3·4컷 콘티 자동 생성", "Story perspectives & conflict mix → 3/4-cut script & spec")}</span>
        </summary>
        {freshIdeasMounted ? (
          <div className="mt-3 border-t border-line pt-3">
            <Suspense fallback={<PlanningBoardSkeleton />}>
              <LazyStudioFreshIdeasWorkbenchCard targetWorkId={projectId} disabled={!plotr.ready} captureSourceAuthority={plotr.captureAuthority} sourceTitle={freshIdeasContext.sourceTitle} sourceSummaryKo={freshIdeasContext.sourceSummaryKo} sourceMetricsSummaryKo={freshIdeasContext.sourceMetricsSummaryKo} episodeTelemetrySource={liveTelemetry.telemetrySource} reviewFeedback={liveTelemetry.reviewFeedback} onExportStorySeed={(payload) => { if (!plotr.isReady()) return; setSeedAppliedBannerKo(null); setStorySeedNotice(payload); }} onCreateStoryboardSeedPacket={(packet) => { if (!plotr.isReady()) return; setSeedAppliedBannerKo(null); setStoryboardPacketNotice(packet); }} onExportSeriesArcBible={(arc) => { if (!plotr.isReady()) return; setSeedAppliedBannerKo(null); setSeriesArcNotice(arc); }} />
            </Suspense>
          </div>
        ) : null}
      </details>
      </fieldset>
      <details open={livingSpecOpen} data-testid="story-planning-living-spec-disclosure" onToggle={(event) => { const nextOpen = event.currentTarget.open; setLivingSpecOpen(nextOpen); if (nextOpen) setLivingSpecMounted(true); }} className="mt-4 rounded-xl border border-line bg-panel p-3">
        <summary onClick={() => setLivingSpecMounted(true)} className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-lg px-2 text-sm font-semibold text-fg transition-[background-color,color] duration-150 hover:bg-raised motion-reduce:transition-none [word-break:keep-all] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent">
          <span>{t("글·표·컷 동시 기획 보드 · 3-뷰 동기화 기획실", "Synced story, table & cut planning board")}</span>
          <span className="font-mono text-xs text-fg-3">{t("줄거리 ↔ 표 ↔ 컷 · 바뀐 글자 비교 · 6관점 검수", "Text ↔ Table ↔ Cut · Change compare · 6-view review")}</span>
        </summary>
        {livingSpecMounted ? (
          <div className="mt-3 border-t border-line pt-3">
            <Suspense fallback={<PlanningBoardSkeleton />}>
              <LazyStudioStoryLivingSpecWorkbench projectId={projectId} planning={planning} characters={bibleCharacters} locations={bibleLocations} selectedEpisodeId={pickedEpisodeId} incomingProposalBatch={incomingProposalBatch} onLivingSpecStateChange={setLivingSpecState} />
            </Suspense>
          </div>
        ) : null}
      </details>
    </div>
  );
}

function CharacterSheetSurface({ projectId, ownerId, onOpenEpisode }: { readonly projectId: string; readonly ownerId?: string; readonly onOpenEpisode: (episodeId: string) => void }) {
  const [source, setSource] = useProjectStorySource(projectId);
  const [planning] = useProjectPlanning(projectId);
  const appearances = useMemo(() => deriveCharacterAppearancesFromPlans(planning?.plans ?? []), [planning]);
  if (!source) return null;

  const saveNarrative = (narrative: StudioProjectDiagnosticSource["story"]["narrative"]) => {
    try {
      setSource(updateStudioProjectStory(window.localStorage, projectId, { bible: source.story.bible, states: source.story.states, transitions: source.story.transitions, narrative }, { target: window }));
    } catch {
      // 저장 실패 시 시트 입력은 그대로 남는다. 다음 저장에서 다시 시도할 수 있다.
    }
  };

  return (
    <div>
      <StudioCharacterSheetPanel
        ownerId={ownerId}
        bible={source.story.bible}
        narrative={source.story.narrative}
        onSaveProfile={(profile: StudioStoryCharacterProfile) => saveNarrative(upsertStoryCharacterProfile(source.story.narrative, profile))}
        onSaveRelation={(relation: StudioStoryCharacterRelation) => saveNarrative(upsertStoryCharacterRelation(source.story.narrative, relation))}
        episodes={planning?.plans ?? []}
        appearances={appearances}
        onOpenEpisode={onOpenEpisode}
      />
      {source.story.bible.characters.length === 0 && (
        <p className="mt-3 text-sm text-fg-2 [word-break:keep-all]">
          {r3c04StatusText("studio.r3c04Status.planning.storyPlanning.emptyCharacters", "아직 등록된 캐릭터가 없어요. 원고나 스토리월드에서 캐릭터가 생기면, 여기서 성격·말투·관계를 시트로 적을 수 있어요.")}
        </p>
      )}
    </div>
  );
}

function WorldLoreSurface({ projectId }: { readonly projectId: string }) {
  const [lore, setLore] = useProjectWorldLore(projectId);
  const [source] = useProjectStorySource(projectId);
  const [planning] = useProjectPlanning(projectId);
  return <LazyWorldLoreSurface projectId={projectId} lore={lore} source={source} planning={planning} onLoreSaved={setLore} />;
}

function TimelineSurface({
  projectId,
  cards,
  onCardsStateChange,
  onOpenEpisode,
}: {
  readonly projectId: string;
  readonly cards: readonly PlotlineCard[];
  readonly onCardsStateChange: (next: readonly PlotlineCard[]) => void;
  readonly onOpenEpisode: (episodeId: string) => void;
}) {
  const t = useBilingual("StudioProjectStoryPlanning.timeline");
  const [saveError, setSaveError] = useState("");
  const [planning, setPlanning] = useProjectPlanning(projectId);
  const [source] = useProjectStorySource(projectId);
  const [lore] = useProjectWorldLore(projectId);
  const characters = useMemo(() => source?.story.bible.characters ?? [], [source]);
  const locations = useMemo(() => source?.story.bible.locations ?? [], [source]);
  const tracks = useMemo(() => defaultPlotlineTracks(characters), [characters]);
  const reconciledCards = useMemo(() => (planning ? reconcilePlotlineCardsWithPlans(cards, planning.plans) : cards), [cards, planning]);

  if (!planning) return null;

  const handleCardsChange = (nextCards: readonly PlotlineCard[]) => {
    const nextPlanning = applyPlotlineCardsToPlanningState(planning, nextCards);
    if (!nextPlanning) { onCardsStateChange(nextCards); return; }
    try {
      const latest = readStudioProjectPlanning(window.localStorage, projectId);
      if (!latest || JSON.stringify(latest) !== JSON.stringify(planning)) {
        if (latest) setPlanning(latest);
        setSaveError(t("다른 곳에서 회차 기획이 바뀌었어요. 최신 내용을 확인하고 다시 옮겨 주세요.", "Episode plans changed elsewhere. Review them and try again."));
        return;
      }
      setPlanning(writeStudioProjectPlanning(window.localStorage, nextPlanning, window));
      setSaveError("");
      onCardsStateChange(nextCards);
    } catch {
      onCardsStateChange(nextCards);
      setSaveError(t("카드 배치를 저장하지 못했어요. 이 화면에만 남아 있어요.", "Card positions were not saved. They remain on this screen."));
    }
  };

  return (
    <div className="space-y-6">
      {saveError && <p role="alert" className="text-sm text-bad">{saveError}</p>}
      <LazyPlotlineTimeline season={planning.season} plans={planning.plans} tracks={tracks} cards={reconciledCards} characters={characters} locations={locations} onCardsChange={handleCardsChange} onSelectEpisode={onOpenEpisode} />
      <LazyPlotlineMatrixPanel projectId={projectId} season={planning.season} plans={planning.plans} tracks={tracks} cards={reconciledCards} characters={characters} onOpenEpisode={onOpenEpisode} />
      {lore ? (
        <div className="border-t border-line pt-5">
          <LazyLoreTimeline lore={lore} characters={characters} worldHref={studioProjectSectionHref(projectId, "story", "world")} />
        </div>
      ) : null}
      <div className="border-t border-line pt-5">
        <LazyEpisodeContinuitySurface projectId={projectId} episodes={planning.plans} locations={locations} onOpenEpisode={onOpenEpisode} />
      </div>
    </div>
  );
}

function RelationsSurface({
  projectId,
  onOpenWorld,
  onOpenCharacters,
}: {
  readonly projectId: string;
  readonly onOpenWorld: () => void;
  readonly onOpenCharacters: () => void;
}) {
  const t = useBilingual("StudioProjectStoryPlanning.relations");
  const [lore, setLore] = useProjectWorldLore(projectId);
  const [source] = useProjectStorySource(projectId);
  const characters = useMemo(() => source?.story.bible.characters ?? [], [source]);
  const characterRelations = source?.story.narrative.relations ?? [];
  const characterNameById = useMemo(() => new Map(characters.map((c) => [c.id, c.name])), [characters]);

  if (!lore) return null;

  const handleSeedExampleLore = () => {
    try {
      const examples = createWorldLoreExamples(projectId);
      setLore(saveStudioWorldLoreEntries(window.localStorage, projectId, examples.entries, window));
    } catch {
      // 저장 실패 시 현재 상태를 유지한다.
    }
  };

  return (
    <div className="space-y-5">
      {lore.entries.length === 0 ? (
        <section aria-label={t("설정 관계도 시작 안내", "Start lore relationship graph")} className="rounded-xl border border-line bg-panel p-5">
          <h2 className="text-base font-semibold text-fg [word-break:keep-all]">{t("설정 관계도", "Lore relationship graph")}</h2>
          <p className="mt-2 text-sm leading-6 text-fg-2 [word-break:keep-all]">
            {t("세계관 설정을 추가하고 이어지는 설정·캐릭터를 연결하면 이곳에 관계도가 자동으로 그려져요.", "Add world lore entries and link related settings or characters to render the relationship graph here.")}
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            <button type="button" onClick={handleSeedExampleLore} className="inline-flex min-h-11 items-center rounded-lg bg-accent px-4 text-sm font-semibold text-on-accent transition-colors duration-150 hover:bg-accent/90 motion-reduce:transition-none [word-break:keep-all] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent">
              {t("예시 세계관으로 관계도 채우기", "Fill graph with example world")}
            </button>
            <button type="button" onClick={onOpenWorld} className="inline-flex min-h-11 items-center rounded-lg border border-line bg-card px-4 text-sm font-semibold text-fg transition-colors duration-150 hover:bg-raised motion-reduce:transition-none [word-break:keep-all] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent">
              {t("세계관 설정에서 직접 추가", "Add entries in World")}
            </button>
          </div>
        </section>
      ) : (
        <LazyLoreGraph lore={lore} characters={characters} />
      )}
      {characterRelations.length > 0 ? (
        <section aria-label={t("캐릭터 관계 요약", "Character relationship summary")} className="rounded-xl border border-line bg-panel p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-fg [word-break:keep-all]">
              {t("캐릭터 관계 요약", "Character relationships")} (<span className="tabular-nums">{characterRelations.length}</span>)
            </h3>
            <button type="button" onClick={onOpenCharacters} className="inline-flex min-h-11 items-center rounded-lg border border-line bg-card px-3 text-xs font-semibold text-fg transition-colors duration-150 hover:bg-raised motion-reduce:transition-none [word-break:keep-all] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent">
              {t("캐릭터 시트에서 편집", "Edit in Characters")}
            </button>
          </div>
          <ul className="mt-3 space-y-1.5 text-sm text-fg-2">
            {characterRelations.map((relation) => (
              <li key={relation.id} className="flex flex-wrap items-center gap-2 border-t border-line pt-1.5 first:border-t-0 first:pt-0">
                <strong className="font-semibold text-fg">{characterNameById.get(relation.fromCharacterId) ?? relation.fromCharacterId}</strong>
                <span aria-hidden="true" className="text-fg-3">→</span>
                <strong className="font-semibold text-fg">{characterNameById.get(relation.toCharacterId) ?? relation.toCharacterId}</strong>
                <span className="rounded-md border border-line bg-card px-2 py-0.5 text-xs text-fg-2">{relation.label}</span>
                {relation.note ? <span className="text-xs text-fg-3">{relation.note}</span> : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}

function ForeshadowSurface({ projectId }: { readonly projectId: string }) {
  const [ledger, setLedger] = useState<StudioForeshadowLedgerState | null>(() =>
    safeLoad(() => ensureStudioForeshadowLedger(window.localStorage, projectId)),
  );
  const [planning] = useProjectPlanning(projectId);
  const [source] = useProjectStorySource(projectId);
  const [lore] = useProjectWorldLore(projectId);

  useEffect(() => {
    setLedger(safeLoad(() => ensureStudioForeshadowLedger(window.localStorage, projectId)));
    const onUpdated = (event: Event) => {
      if (!(event instanceof CustomEvent)) return;
      const next = readStudioForeshadowLedger(window.localStorage, projectId);
      if (next) setLedger(next);
    };
    window.addEventListener(STUDIO_FORESHADOW_UPDATED_EVENT, onUpdated);
    return () => window.removeEventListener(STUDIO_FORESHADOW_UPDATED_EVENT, onUpdated);
  }, [projectId]);

  const episodes = useMemo(() => (planning ? buildForeshadowEpisodeOptions(planning.season, planning.plans) : []), [planning]);
  const episodeOrder = useMemo(() => (!planning ? [] : planning.season.episodeOrder.length > 0 ? planning.season.episodeOrder : episodes.map((e) => e.episodeId)), [planning, episodes]);
  const currentEpisodeId = useMemo(() => (planning ? (currentPlanningEpisodeId(planning) ?? episodes[0]?.episodeId ?? "") : ""), [planning, episodes]);
  const digest = useMemo(() => deriveForeshadowDigest({ seeds: ledger?.seeds ?? [], episodeOrder, currentEpisodeId }), [ledger, episodeOrder, currentEpisodeId]);
  const facts = useMemo(() => buildForeshadowFactOptions(source?.story.bible ?? null, lore), [source, lore]);
  const characters = useMemo(() => (source?.story.bible.characters ?? []).map((c) => ({ id: c.id, name: c.name })), [source]);

  if (!ledger) return null;

  const handleCreateSeed = (draft: ForeshadowSeedDraft) => {
    try {
      const created = createForeshadowSeedFromDraft(projectId, ledger.seeds, draft);
      setLedger(saveStudioForeshadowSeed(window.localStorage, projectId, created, window));
    } catch {
      // 입력 검증 실패나 저장 불가 시 기존 장부 상태를 보존한다.
    }
  };
  const handleUpdateSeed = (seed: ForeshadowSeed) => {
    try {
      setLedger(saveStudioForeshadowSeed(window.localStorage, projectId, seed, window));
    } catch {
      // 저장 실패 시 기존 장부 상태를 보존한다.
    }
  };
  const handleChangeStatus = (seedId: string, status: ForeshadowStatus) => {
    try {
      setLedger(saveStudioForeshadowStatus(window.localStorage, projectId, seedId, status, window));
    } catch {
      // 저장 실패 시 기존 장부 상태를 보존한다.
    }
  };

  return <LazyForeshadowLedgerPanel seeds={ledger.seeds} digest={digest} episodes={episodes} facts={facts} characters={characters} onCreateSeed={handleCreateSeed} onUpdateSeed={handleUpdateSeed} onChangeStatus={handleChangeStatus} />;
}

function ConcordanceSurface({ projectId, currentUserId }: { readonly projectId: string; readonly currentUserId?: string }) {
  const [planning] = useProjectPlanning(projectId);
  const [source] = useProjectStorySource(projectId);
  const [lore] = useProjectWorldLore(projectId);
  const [sideData, setSideData] = useState<FactConcordanceSideData>(() => loadFactConcordanceSideData(projectId));

  useEffect(() => {
    setSideData(loadFactConcordanceSideData(projectId));
    const onUpdated = (event: Event) => {
      if (!(event instanceof CustomEvent)) return;
      if (event.detail && typeof event.detail === "object" && "projectId" in event.detail && event.detail.projectId !== projectId) return;
      setSideData(loadFactConcordanceSideData(projectId));
    };
    window.addEventListener(FACT_CONCORDANCE_UPDATED_EVENT, onUpdated);
    return () => window.removeEventListener(FACT_CONCORDANCE_UPDATED_EVENT, onUpdated);
  }, [projectId]);

  const publishedEpisodes = useMemo(() => (planning ? buildPublishedEpisodesFromPlanning(planning.season, planning.plans) : []), [planning]);
  const terms = useMemo(() => buildFactConcordanceTerms(source?.story.bible ?? null, lore), [source, lore]);
  const concordance = useMemo(() => buildFactConcordance(publishedEpisodes, terms), [publishedEpisodes, terms]);
  const episodeOptions = useMemo(() => publishedEpisodes.map((ep) => ({ episodeId: ep.id, label: ep.label })), [publishedEpisodes]);
  const checkerId = currentUserId !== undefined ? currentUserId : DEFAULT_CONCORDANCE_CHECKER_ID;

  const handleRecordCheck = (entryKey: string, verdict: FactCheckVerdict, note: string): string | null => {
    const result = appendConcordanceCheck(sideData, concordance, publishedEpisodes, { entryKey, checkerId, verdict, note });
    if (result.error) return result.error;
    setSideData(result.next);
    saveFactConcordanceSideData(projectId, result.next);
    return null;
  };

  const handleProposeManuscriptFix = (input: { readonly entryKey: string; readonly episodeId: string; readonly segmentId: string; readonly before: string; readonly after: string; readonly reason: string }): string | null => {
    const result = appendConcordanceManuscriptFix(sideData, { ...input, actorId: checkerId });
    if (result.error) return result.error;
    setSideData(result.next);
    saveFactConcordanceSideData(projectId, result.next);
    return null;
  };

  return <LazyFactConcordancePanel concordance={concordance} episodes={episodeOptions} checks={sideData.checks} fixes={sideData.fixes} loreRevisions={sideData.loreRevisions} currentUserId={checkerId} onRecordCheck={handleRecordCheck} onProposeManuscriptFix={handleProposeManuscriptFix} />;
}
