/** 시즌의 회차를 고르고 줄거리와 이어지는 회차 초안을 편집한다. */
import { ArrowRight, Square, Volume2 } from "lucide-react";
import { Suspense, useEffect, useMemo, useState, type ReactNode } from "react";
import { AudioSpectrumMeter } from "@/shared/components/AudioSpectrumMeter";
import { useI18n, useT } from "@/shared/lib/i18n";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { lazyRetry } from "@/shared/lib/lazy-retry";
import Link from "@/shared/navigation/router-link";
import { EpisodePacingVisualStrip } from "./StudioStoryPlanningVisuals";
import { StudioEpisodeOpeningHandoff } from "./StudioEpisodeOpeningHandoff";
import { StudioScriptPlanLink } from "./StudioSeasonScriptHandoff";
import { r3c04StatusText } from "../studio-creator-workflow-status-i18n";
import type { SeasonPlan } from "@toonstudio/contracts/production";
import {
  deriveSynopsisDraftFromBeats,
  episodeStoryCard,
  seasonArcView,
  synopsisHints,
  type EpisodePlanWithSynopsis,
} from "./studio-episode-synopsis";
import type { StudioStoryBeat } from "./storyboard-planner";
import type { StudioStoryBible } from "./story-bible";
import type { StudioWorldLore } from "./studio-world-lore";
import {
  applyDevelopmentSuggestion,
  nextEpisodeSeedFromSuggestion,
  suggestNextDevelopments,
  type PlotDevelopmentSuggestion,
} from "./studio-plot-development";

import { episodeContinuationSource, episodeSynopsisDraft } from "./studio-episode-continuation";
import { episodeDisplayTitle, type EpisodeSequenceDraft, type StoryDraft } from "./story-continuation";
import { MAX_STORY_CHAPTERS } from "./story-adaptation";
import { MAX_STORY_PANELS } from "./story-panel-count";
import { useEpisodeTarget, useSynopsisFields } from "./use-synopsis-fields";

const LazyNextEpisodeDraft = lazyRetry(() => import("./StudioNextEpisodeDraft").then(m => ({ default: m.StudioNextEpisodeDraft })), "StudioNextEpisodeDraft");
const LazyEpisodeSequence = lazyRetry(() => import("./StudioEpisodeSequence").then(m => ({ default: m.StudioEpisodeSequence })), "StudioEpisodeSequence");
const LazyPlotrStoryAtelierWorkbench = lazyRetry(() => import("./story-beats/StoryBeatStoryAtelierWorkbench").then((m) => ({ default: m.PlotrStoryAtelierWorkbench })), "PlotrStoryAtelierWorkbench");
const LazyStudioGenreSkeletonPanel = lazyRetry(() => import("./genre-beat-templates/StudioGenreSkeletonPanel").then((m) => ({ default: m.StudioGenreSkeletonPanel })), "StudioGenreSkeletonPanel");
const LazyEpisodeSceneReferenceSection = lazyRetry(() => import("./StudioEpisodeSceneReferenceSection").then((m) => ({ default: m.StudioEpisodeSceneReferenceSection })), "StudioEpisodeSceneReferenceSection");

type DraftMode = "single" | "sequence";

export interface StudioEpisodeStoryPageProps {
  readonly season: SeasonPlan;
  readonly plans: readonly EpisodePlanWithSynopsis[];
  readonly beatsByEpisodeId?: Readonly<Record<string, readonly StudioStoryBeat[]>>;
  readonly genre?: string;
  readonly selectedEpisodeId?: string | null;
  readonly onSelectEpisode?: (episodeId: string) => void;
  readonly renderEpisodeBoards?: (select?: (episodeId: string) => void) => ReactNode;
  readonly onSavePlan: (plan: EpisodePlanWithSynopsis) => boolean | void;
  readonly onAppendEpisode?: (source: EpisodePlanWithSynopsis, next: StoryDraft | readonly EpisodeSequenceDraft[]) => boolean;
  readonly storyboardHrefForEpisode?: (episodeId: string) => string | null;
  readonly bible?: StudioStoryBible | null;
  readonly lore?: StudioWorldLore | null;
  readonly loreHubHref?: string;
  readonly atelierOpenSignal?: number;
  readonly showVisualHeaderStrip?: boolean;
}

const INPUT_CLASS =
  "mt-1.5 min-h-11 w-full rounded-lg border border-line bg-card px-3 py-2 text-sm text-fg outline-none placeholder:text-fg-3 focus:border-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";
const TEXTAREA_CLASS =
  "mt-1.5 w-full resize-y rounded-lg border border-line bg-card px-3 py-2.5 text-sm leading-relaxed text-fg outline-none placeholder:text-fg-3 focus:border-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";

function canUseSpeechSynthesis(): boolean {
  return typeof window !== "undefined"
    && "speechSynthesis" in window
    && typeof SpeechSynthesisUtterance !== "undefined";
}

export function StudioEpisodeStoryPage({
  season,
  plans,
  beatsByEpisodeId,
  genre,
  selectedEpisodeId,
  onSelectEpisode,
  renderEpisodeBoards,
  onSavePlan,
  onAppendEpisode,
  storyboardHrefForEpisode,
  bible,
  lore,
  loreHubHref,
  atelierOpenSignal = 0,
  showVisualHeaderStrip = true,
}: StudioEpisodeStoryPageProps) {
  const t = useT();
  const bt = useBilingual("StudioEpisodeStoryPage");
  const scopedPlans = useMemo(() => plans.filter((plan) =>
    plan.projectId === season.projectId && plan.seasonId === season.seasonId,
  ), [plans, season.projectId, season.seasonId]);
  const arc = useMemo(() => seasonArcView(season, scopedPlans), [season, scopedPlans]);
  const [internalSelectedId, setInternalSelectedId] = useState<string | null>(
    arc.episodes[0]?.episodeId ?? null,
  );
  const [atelierOpen, setAtelierOpen] = useState(false);
  useEffect(() => {
    if (atelierOpenSignal > 0) setAtelierOpen(true);
  }, [atelierOpenSignal]);
  const [genreSkeletonOpen, setGenreSkeletonOpen] = useState(false);
  const [sceneSettingRefMounted, setSceneSettingRefMounted] = useState(false);
  const [continuation, setContinuation] = useState<{ source: EpisodePlanWithSynopsis; mode: DraftMode } | null>(null);
  const pinned = continuation?.source.projectId === season.projectId && continuation.source.seasonId === season.seasonId ? continuation : null;
  const selectedId = pinned?.source.episodeId ?? (selectedEpisodeId !== undefined ? selectedEpisodeId : internalSelectedId);
  const selectEpisode = (episodeId: string) => {
    setInternalSelectedId(episodeId);
    onSelectEpisode?.(episodeId);
  };
  const selected = scopedPlans.find((plan) => plan.episodeId === selectedId) ?? pinned?.source;
  const filledCount = arc.episodes.filter((ep) => !ep.needsSynopsis).length;

  return <>
    <section aria-label="이야기 짜기" className="space-y-4 text-fg [word-break:keep-all]">
      <header className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-panel px-4 py-3.5 sm:px-5">
        <div className="flex flex-wrap items-center gap-3">
          <h2 className="text-lg font-semibold tracking-tight text-fg">이야기 짜기</h2>
          <span className="rounded-md bg-card px-2 py-0.5 text-xs font-semibold tabular-nums text-fg-2">
            {filledCount}/{arc.episodes.length}화 작성
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            data-testid="episode-story-genre-skeleton-toggle"
            aria-expanded={genreSkeletonOpen}
            onClick={() => setGenreSkeletonOpen((prev) => !prev)}
            className="inline-flex min-h-11 items-center rounded-lg border border-line bg-card px-3.5 text-xs font-semibold text-fg transition-colors duration-150 hover:border-line-strong hover:bg-raised motion-reduce:transition-none [word-break:keep-all] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            {genreSkeletonOpen ? "60컷 장르 골격 접기" : "60컷 장르 골격 열기"}
          </button>
          <button
            type="button"
            data-testid="episode-story-plotr-atelier-toggle"
            aria-expanded={atelierOpen}
            onClick={() => setAtelierOpen((prev) => !prev)}
            className="inline-flex min-h-11 items-center rounded-lg border border-accent/45 bg-accent-soft px-3.5 text-xs font-semibold text-accent transition-colors duration-150 hover:border-accent motion-reduce:transition-none [word-break:keep-all] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            {atelierOpen ? "대본·컷 아틀리에 접기" : "대본·컷 아틀리에 열기"}
          </button>
        </div>
      </header>

      {showVisualHeaderStrip ? (
        <EpisodePacingVisualStrip episodes={scopedPlans} selectedEpisodeId={selectedId} title={`${arc.title} · 회차 호흡 리듬`} />
      ) : null}

      {genreSkeletonOpen ? (
        <Suspense
          fallback={
            <p role="status" className="rounded-xl border border-line bg-panel p-4 text-xs text-fg-2">
              {t("studio.canvas.shell.loadingPanel", "패널을 여는 중...")}
            </p>
          }
        >
          <LazyStudioGenreSkeletonPanel
            projectId={season.projectId}
            initialGenre={genre}
            activeEpisodePlan={selected}
            onApplyToEpisodePlan={onSavePlan}
          />
        </Suspense>
      ) : null}

      {atelierOpen ? (
        <Suspense
          fallback={
            <p role="status" className="rounded-xl border border-line bg-panel p-4 text-xs text-fg-2">
              대본·컷 아틀리에를 여는 중…
            </p>
          }
        >
          <LazyPlotrStoryAtelierWorkbench
            projectId={season.projectId}
            activeEpisodePlan={selected}
            onApplyToEpisodePlan={onSavePlan}
            storyboardHref={selected ? (storyboardHrefForEpisode?.(selected.episodeId) ?? null) : null}
          />
        </Suspense>
      ) : null}

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(16rem,20rem)_minmax(0,1fr)]">
        <section
          aria-label="시즌 흐름"
          className="space-y-3 rounded-xl border border-line bg-panel p-4"
        >
          <div className="space-y-1 border-b border-line pb-2.5">
            <h3 className="text-sm font-semibold text-fg">{arc.title} — 시즌 흐름</h3>
            {arc.goal ? (
              <p className="text-xs leading-relaxed text-fg-2 [word-break:keep-all]">{arc.goal}</p>
            ) : null}
          </div>
          {arc.plotArc.length > 0 && (
            <ol className="flex flex-wrap gap-1.5">
              {arc.plotArc.map((step, index) => (
                <li
                  key={index}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-card px-2.5 py-1 text-xs text-fg-2"
                >
                  <span className="font-semibold tabular-nums text-accent">{index + 1}</span>
                  <span>{step}</span>
                </li>
              ))}
            </ol>
          )}
          {pinned && <p role="status" className="text-sm text-fg-2">{bt("초안을 저장하거나 닫으면 다른 회차로 이동할 수 있어요.", "Save or close the draft to switch episodes.")}</p>}
          <ol aria-label="회차 목록" className="space-y-1.5">
            {arc.episodes.map((card) => {
              const isSelected = card.episodeId === selectedId;
              return (
                <li
                  key={card.episodeId}
                  className={`rounded-xl border px-3 py-2.5 transition-colors ${
                    isSelected
                      ? "border-accent/55 bg-accent-soft shadow-[inset_2px_0_0_var(--color-accent)]"
                      : "border-transparent bg-card hover:border-line hover:bg-raised"
                  }`}
                >
                  <button
                    type="button"
                    aria-current={isSelected ? "true" : undefined}
                    disabled={Boolean(pinned)}
                    onClick={() => selectEpisode(card.episodeId)}
                    className="flex min-h-11 w-full items-center justify-between gap-2 rounded-lg text-left text-sm font-semibold text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                  >
                    <span className="min-w-0 truncate tabular-nums">
                      {episodeDisplayTitle(card, true, " ")}
                    </span>
                    <span
                      aria-hidden="true"
                      className={`size-2 shrink-0 rounded-full ${card.needsSynopsis ? "bg-line-strong" : "bg-accent"}`}
                    />
                  </button>
                  <p className="line-clamp-1 text-xs text-fg-2 [word-break:keep-all]">
                    {card.goalLine}
                  </p>
                  {card.emotionLine ? (
                    <span className="mt-1.5 inline-flex items-center rounded-md bg-panel px-2 py-0.5 text-xs text-fg-2">
                      {card.emotionLine}
                    </span>
                  ) : null}
                </li>
              );
            })}
          </ol>
        </section>

        {selected && (
          <div className="space-y-3">
            <EpisodeSynopsisEditor
              key={JSON.stringify([selected.projectId, selected.seasonId, selected.episodeId])}
              plan={selected}
              season={season}
              plans={scopedPlans}
              beats={beatsByEpisodeId?.[selected.episodeId]}
              genre={genre}
              onSavePlan={onSavePlan}
              onAppendEpisode={onAppendEpisode}
              continuing={pinned?.mode ?? null}
              setContinuing={mode => setContinuation(mode ? { source: selected, mode } : null)}
              storyboardHref={storyboardHrefForEpisode?.(selected.episodeId) ?? null}
            />
            <details
              data-testid="episode-story-scene-setting-reference-disclosure"
              onToggle={(event) => {
                if (event.currentTarget.open) setSceneSettingRefMounted(true);
              }}
              className="rounded-xl border border-line bg-panel p-3"
            >
              <summary
                onClick={() => setSceneSettingRefMounted(true)}
                className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-lg px-2 text-sm font-semibold text-fg transition-colors duration-150 hover:bg-raised motion-reduce:transition-none [word-break:keep-all] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              >
                <span>세계관 설정 참조</span>
                <span className="font-mono text-xs tabular-nums text-fg-3">
                  {selected.episodeNumber}화
                </span>
              </summary>
              {sceneSettingRefMounted ? (
                <div className="mt-3 border-t border-line pt-3">
                  <Suspense
                    fallback={
                      <p role="status" className="text-xs text-fg-2">
                        {t("studio.canvas.shell.loadingPanel", "패널을 여는 중...")}
                      </p>
                    }
                  >
                    <LazyEpisodeSceneReferenceSection
                      projectId={season.projectId}
                      plan={selected}
                      beats={beatsByEpisodeId?.[selected.episodeId]}
                      bible={bible}
                      lore={lore}
                      loreHubHref={loreHubHref}
                    />
                  </Suspense>
                </div>
              ) : null}
            </details>
          </div>
        )}
      </div>
    </section>
    {renderEpisodeBoards?.(pinned ? undefined : selectEpisode)}
  </>;
}

function EpisodeSynopsisEditor({
  plan,
  season,
  plans,
  beats,
  genre,
  onSavePlan,
  onAppendEpisode, continuing, setContinuing,
  storyboardHref,
}: {
  readonly plan: EpisodePlanWithSynopsis;
  readonly season: SeasonPlan;
  readonly plans: readonly EpisodePlanWithSynopsis[];
  readonly beats?: readonly StudioStoryBeat[];
  readonly genre?: string;
  readonly onSavePlan: (plan: EpisodePlanWithSynopsis) => boolean | void;
  readonly onAppendEpisode?: StudioEpisodeStoryPageProps["onAppendEpisode"];
  readonly continuing: DraftMode | null;
  readonly setContinuing: (mode: DraftMode | null) => void;
  readonly storyboardHref: string | null;
}) {
  const bt = useBilingual("StudioEpisodeStoryPage.handoff");
  const lang = useI18n((state) => state.lang);
  const { field, saved, conflicts, acknowledgeChanges } = useSynopsisFields(plan);
  const [title, setTitle] = field("title");
  const [target, setTarget] = field("targetCutCount");
  const [goal, setGoal] = field("goal");
  const [synopsis, setSynopsis] = field("synopsis");
  const [emotionFrom, setEmotionFrom] = field("emotionFrom");
  const [emotionTo, setEmotionTo] = field("emotionTo");
  const [keyEvents, setKeyEvents] = field("keyEvents");
  const [cliffhanger, setCliffhanger] = field("cliffhanger");
  const [openingHook, setOpeningHook] = field("openingHook");
  const [saveResult, setSaveResult] = useState<"idle" | "saved" | "failed">("idle");
  const [dismissedIds, setDismissedIds] = useState<readonly string[]>([]);
  const [pendingSeed, setPendingSeed] = useState("");
  const [speaking, setSpeaking] = useState(false);

  useEffect(() => () => {
    if (canUseSpeechSynthesis()) {
      window.speechSynthesis.cancel();
    }
  }, []);

  // 입력란에 표시한 값만 비교한다. 손대지 않은 사건의 줄바꿈과 선택 항목은 원본에 남긴다.
  const currentPoints = keyEvents.split("\n").map((line) => line.trim()).filter(Boolean);
  const pointsChanged = keyEvents !== saved.keyEvents
    && (currentPoints.length !== plan.turningPoints.length || currentPoints.some((point, index) => point !== plan.turningPoints[index]));
  const emotionChanged = emotionFrom !== saved.emotionFrom || emotionTo !== saved.emotionTo;
  const { targetChange, scriptTooLong } = useEpisodeTarget(synopsis, target, saved.targetCutCount);
  const cannotSave = conflicts.length > 0 || !targetChange;
  const edits = {
    ...targetChange,
    ...(title !== saved.title && { title }),
    ...(goal !== saved.goal && { goal }),
    ...(synopsis !== saved.synopsis && { synopsis }),
    ...(emotionChanged && { emotionalArc: { ...plan.emotionalArc, from: emotionFrom, to: emotionTo } }),
    ...(pointsChanged && { turningPoints: currentPoints }),
    ...(cliffhanger !== plan.cliffhanger && { cliffhanger }),
    ...(openingHook !== plan.openingHook && { openingHook }),
  };
  const dirty = Object.keys(edits).length > 0;
  const draft: EpisodePlanWithSynopsis = dirty ? { ...plan, ...edits } : plan;
  const hints = synopsisHints(draft);
  const card = episodeStoryCard(draft);
  const saveDraft = (): boolean => {
    if (cannotSave) return false;
    try {
      const success = onSavePlan(draft) !== false;
      if (success && keyEvents !== saved.keyEvents) setKeyEvents(draft.turningPoints.join("\n"));
      setSaveResult(success ? "saved" : "failed");
      return success;
    } catch {
      setSaveResult("failed");
      return false;
    }
  };

  const fillFromBeats = () => {
    if (!beats || beats.length === 0) return;
    setSaveResult("idle");
    const fromBeats = deriveSynopsisDraftFromBeats(beats);
    if (!synopsis.trim() && fromBeats.synopsisDraft) setSynopsis(fromBeats.synopsisDraft);
    if (!keyEvents.trim() && fromBeats.keyEvents.length > 0) setKeyEvents(fromBeats.keyEvents.join("\n"));
    if (!cliffhanger.trim() && fromBeats.cliffhangerCandidate) setCliffhanger(fromBeats.cliffhangerCandidate);
  };

  const toggleTableRead = () => {
    if (!canUseSpeechSynthesis()) return;
    if (speaking) {
      window.speechSynthesis.cancel();
      setSpeaking(false);
      return;
    }
    const scriptText = [openingHook, goal, synopsis, keyEvents.replace(/\n+/gu, ". "), cliffhanger]
      .map((part) => part.trim())
      .filter(Boolean)
      .join(". ");
    if (!scriptText) return;
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(scriptText);
    utterance.lang = lang.startsWith("ko") ? "ko-KR" : "en-US";
    utterance.onend = () => setSpeaking(false);
    utterance.onerror = () => setSpeaking(false);
    setSpeaking(true);
    window.speechSynthesis.speak(utterance);
  };

  const suggestions = suggestNextDevelopments(
    {
      genre,
      turningPoints: currentPoints,
      coreConflict: plan.coreConflict,
      logline: plan.logline,
      cliffhanger,
    },
    { dismissedIds },
  );

  const applySuggestion = (suggestion: PlotDevelopmentSuggestion) => {
    const result = applyDevelopmentSuggestion(currentPoints, suggestion);
    if (!result.applied) return;
    setSaveResult("idle");
    setKeyEvents(result.turningPoints.join("\n"));
    setPendingSeed(nextEpisodeSeedFromSuggestion(suggestion));
  };

  const dismissSuggestion = (suggestion: PlotDevelopmentSuggestion) => {
    setDismissedIds((previous) => [...previous, suggestion.id]);
  };

  const hasSpokenMaterial = Boolean(
    openingHook.trim() || goal.trim() || synopsis.trim() || keyEvents.trim() || cliffhanger.trim(),
  );

  const canExtend = plans.includes(plan) && !cannotSave && season.status === "draft" && (!dirty || plan.status === "draft");
  const append = (next: StoryDraft | readonly EpisodeSequenceDraft[]) => {
    if (!canExtend || !onAppendEpisode?.(draft, next)) return false;
    setContinuing(null);
    return true;
  };
  // 기획을 다시 고치는 동안에는 대본으로 이동해 입력을 잃지 않게 한다.
  const canChoosePlans = !continuing && !dirty && !cannotSave && !scriptTooLong && !pendingSeed
    && plans.includes(plan) && plan.episodeNumber > 1 && plan.synopsis?.trim()
    && plan.status !== "archived" && plan.status !== "superseded";
  const labels = {
    title: bt("기획 제목", "Plan title"), targetCutCount: bt("이번 화 목표 컷 수", "Target panels for this episode"),
    goal: bt("이번 화의 목표", "Episode goal"), synopsis: bt("줄거리", "Synopsis"),
    emotionFrom: bt("시작할 때", "Initial feeling"), emotionTo: bt("끝날 때", "Final feeling"),
    keyEvents: bt("핵심 사건", "Key events"), cliffhanger: bt("마무리 훅", "Cliffhanger"), openingHook: bt("도입부 훅", "Opening hook"),
  };
  return <>
    {conflicts.length > 0 && <div role="alert" className="min-w-0 space-y-2 rounded-lg border border-line bg-panel p-3 text-sm text-fg [word-break:keep-all]">
      <p>{bt("같은 항목이 다른 곳에서 바뀌었어요. 아래 저장본과 입력란을 비교해 주세요. 확인 후 저장하면 입력란의 내용이 반영돼요.", "Another tool changed the same fields. Compare the saved text below with your edits. Saving after review will use the text in the form.")}</p>
      {conflicts.map(([key]) => <div key={key}>
        <strong>{labels[key]}</strong>
        <p className="max-h-40 overflow-y-auto whitespace-pre-wrap [overflow-wrap:anywhere]">{saved[key] || bt("비어 있음", "Empty")}</p>
      </div>)}
      <button type="button" onClick={acknowledgeChanges} className="min-h-11 rounded-lg border border-line-strong px-3 font-semibold focus-visible:outline-2 focus-visible:outline-accent">
        {bt("저장본 확인 후 계속 편집", "Review complete, keep editing")}
      </button>
    </div>}
    {onAppendEpisode && <div className="min-w-0">
      <div className="flex flex-wrap gap-2">
      <button type="button" aria-expanded={continuing === "single"} disabled={continuing === "sequence" || (!canExtend && !continuing)}
        className="inline-flex min-h-11 items-center rounded-lg border border-line-strong bg-card px-3.5 text-sm font-semibold text-fg disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        onClick={() => setContinuing(continuing ? null : "single")}>
        {bt("다음 화 초안 만들기", "Draft next episode")}
      </button>
      {!continuing && <button type="button" disabled={!canExtend} onClick={() => setContinuing("sequence")}
        className="inline-flex min-h-11 items-center rounded-lg border border-line-strong bg-card px-3.5 text-sm font-semibold text-fg disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-accent">
        {bt("여러 화 미리 짜기", "Plan several episodes")}
      </button>}
      {canChoosePlans && <StudioScriptPlanLink projectId={plan.projectId} through={plan.episodeNumber} />}
      </div>
      {!canExtend && !cannotSave && <p className="mt-2 text-sm text-fg-2">{bt("시즌이 초안 상태여야 해요. 확정한 회차는 내용을 바꾸지 않고 이어 쓸 수 있어요.", "The season must be a draft. Leave finalized episodes unchanged to continue from them.")}</p>}
      {continuing === "sequence" && <Suspense fallback={<p role="status">{bt("전개 도구를 여는 중…", "Opening the episode planner…")}</p>}>
        <LazyEpisodeSequence key={JSON.stringify([season.projectId, plan.episodeId])} projectId={season.projectId} sourceId={plan.episodeId} available={MAX_STORY_CHAPTERS}
          source={episodeContinuationSource(season, plans, draft)} season={{ saveCurrent: dirty, original: plan, season, plans }}
          canAppend={canExtend} onCancel={() => setContinuing(null)} onCreate={append} />
      </Suspense>}
      {continuing === "single" && <Suspense fallback={<p role="status">{bt("초안 도구를 여는 중…", "Opening draft tools…")}</p>}>
        <LazyNextEpisodeDraft source={episodeContinuationSource(season, plans, draft)}
          synopsis={{ format: episodeSynopsisDraft, saveCurrent: dirty, canAppend: canExtend }}
          onCreate={append} onCancel={() => setContinuing(null)} />
      </Suspense>}
    </div>}
    <form
      aria-label={`${plan.episodeNumber}화 줄거리`}
      className="space-y-4 rounded-xl border border-line bg-panel p-4 sm:p-5"
      onChange={() => setSaveResult("idle")}
      onSubmit={(event) => {
        event.preventDefault();
        saveDraft();
      }}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-3">
        <div className="flex items-center gap-2.5">
          <h3 className="text-base font-semibold tabular-nums text-fg">{plan.episodeNumber}화 줄거리</h3>
          {speaking ? <AudioSpectrumMeter active bars={5} size="compact" mode="speech" /> : null}
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {canUseSpeechSynthesis() ? (
            <button
              type="button"
              disabled={!hasSpokenMaterial && !speaking}
              aria-pressed={speaking}
              onClick={toggleTableRead}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-card px-3 text-xs font-semibold text-fg transition-colors hover:border-accent hover:bg-raised disabled:opacity-45 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              {speaking ? <Square size={13} className="text-accent" aria-hidden="true" /> : <Volume2 size={14} className="text-accent" aria-hidden="true" />}
              <span>{bt(speaking ? "낭독 멈춤" : "줄거리 듣기", speaking ? "Stop reading" : "Listen")}</span>
            </button>
          ) : null}
          {beats && beats.length > 0 && (
            <button
              type="button"
              onClick={fillFromBeats}
              className="inline-flex min-h-11 items-center rounded-lg border border-line bg-card px-3.5 text-xs font-semibold text-fg transition-colors hover:border-line-strong hover:bg-raised [word-break:keep-all] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              콘티 장면에서 초안 가져오기
            </button>
          )}
        </div>
      </div>

      {plan.readerReactionMemo ? (
        <section
          aria-label="독자 반응 기획 메모"
          className="rounded-xl bg-card p-3.5 shadow-[inset_2px_0_0_var(--color-accent)]"
        >
          <h4 className="text-xs font-semibold text-accent">이전 회차 독자 반응 메모</h4>
          <p className="mt-1 whitespace-pre-line text-xs leading-relaxed text-fg-2">
            {plan.readerReactionMemo}
          </p>
        </section>
      ) : null}

      <div className="grid min-w-0 gap-3 sm:grid-cols-[minmax(0,1fr)_10rem]">
        <label className="min-w-0 text-xs font-semibold text-fg-2">{labels.title}
          <input maxLength={240} value={title} readOnly={plan.status !== "draft"} className={INPUT_CLASS}
            onChange={event => setTitle(event.target.value)} />
        </label>
        <label className="min-w-0 text-xs font-semibold text-fg-2">{labels.targetCutCount}
          <input type="number" inputMode="numeric" min={1} step={1} max={MAX_STORY_PANELS} className={INPUT_CLASS}
            value={target} readOnly={plan.status !== "draft"} aria-invalid={!targetChange}
            placeholder={bt("미정", "Not set")} onChange={event => setTarget(event.target.value)} />
        </label>
        {!targetChange && <p role="alert" className="text-sm text-fg sm:col-span-2">
          {bt(`장면마다 한 컷 이상 남겨야 해요. 장면 수와 대본 길이를 확인하고 1~${MAX_STORY_PANELS}컷을 입력하세요.`,
            `Keep at least one panel per scene. Check the script and enter 1–${MAX_STORY_PANELS} panels.`)}
        </p>}
      </div>
      <StudioEpisodeOpeningHandoff
        season={season}
        plans={plans}
        draft={draft}
        onChange={(value) => { setOpeningHook(value); setSaveResult("idle"); }}
      />

      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block text-xs font-semibold text-fg-2">
          {labels.goal}
          <input
            value={goal}
            onChange={(event) => setGoal(event.target.value)}
            placeholder="예: 주인공이 처음으로 거짓말을 들킨다"
            className={INPUT_CLASS}
          />
        </label>

        <label className="block text-xs font-semibold text-fg-2">
          {labels.cliffhanger}
          <input
            value={cliffhanger}
            onChange={(event) => setCliffhanger(event.target.value)}
            placeholder="다음 화가 궁금해지는 한 장면"
            className={INPUT_CLASS}
          />
        </label>
      </div>

      <label className="block text-xs font-semibold text-fg-2">
        {labels.synopsis}
        <textarea
          value={synopsis}
          onChange={(event) => setSynopsis(event.target.value)}
          rows={4}
          placeholder="처음 → 중간 → 끝, 세 문장이면 충분해요"
          className={TEXTAREA_CLASS}
        />
      </label>
      {scriptTooLong && <p role="status" className="text-sm leading-6 text-fg">
        {bt("‘내 대본’에서 한 화로 작업하려면 12만 자, 64장면, 원본 180컷 이내로 나눠 주세요. 기획의 줄거리는 자르지 않아요.",
          "For My script, split this into episodes of up to 120,000 characters, 64 scenes and 180 source panels. The synopsis stays intact.")}
      </p>}

      <fieldset className="border-t border-line pt-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <legend className="text-xs font-semibold text-fg-2">마음의 변화</legend>
          {(emotionFrom.trim() || emotionTo.trim()) ? (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-card px-2.5 py-0.5 text-xs font-semibold text-fg" aria-hidden="true">
              <span className="text-fg-2">{emotionFrom.trim() || "시작"}</span>
              <ArrowRight size={12} className="text-accent" />
              <span className="text-accent">{emotionTo.trim() || "끝"}</span>
            </span>
          ) : null}
        </div>
        <div className="mt-1.5 grid gap-3 sm:grid-cols-2">
          <label className="block text-xs font-medium text-fg-2">
            {labels.emotionFrom}
            <input
              value={emotionFrom}
              onChange={(event) => setEmotionFrom(event.target.value)}
              placeholder="예: 들뜬"
              className={INPUT_CLASS}
            />
          </label>
          <label className="block text-xs font-medium text-fg-2">
            {labels.emotionTo}
            <input
              value={emotionTo}
              onChange={(event) => setEmotionTo(event.target.value)}
              placeholder="예: 불안한"
              className={INPUT_CLASS}
            />
          </label>
        </div>
      </fieldset>

      <label className="block text-xs font-semibold text-fg-2">
        핵심 사건 (한 줄에 하나씩)
        <textarea
          value={keyEvents}
          onChange={(event) => setKeyEvents(event.target.value)}
          rows={3}
          className={TEXTAREA_CLASS}
        />
      </label>

      {hints.length > 0 && (
        <ul
          aria-label="쓰기 힌트"
          className="flex flex-wrap gap-1.5 text-xs text-fg-2"
        >
          {hints.map((hint) => (
            <li key={hint} className="rounded-lg bg-card px-2.5 py-1 [word-break:keep-all]">· {hint}</li>
          ))}
        </ul>
      )}

      <div className="space-y-2.5 border-t border-line pt-3.5">
        {saveResult !== "idle" ? (
          <p role="status" data-testid="episode-story-save-status" className={`text-xs leading-relaxed [word-break:keep-all] ${saveResult === "failed" ? "text-bad" : "text-fg-2"}`}>
            {saveResult === "failed"
              ? bt("회차 기획을 저장하지 못했어요. 입력은 유지돼요. 저장 공간을 확인하고 다시 저장해 주세요.", "The episode plan could not be saved. Your input is kept. Check device storage and save again.")
              : bt("도입부와 회차 기획을 저장했어요.", "The opening and episode plan have been saved.")}
          </p>
        ) : null}
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="submit"
              disabled={cannotSave}
              className="inline-flex min-h-11 items-center rounded-lg bg-accent px-5 text-sm font-semibold text-on-accent transition-opacity hover:opacity-90 [word-break:keep-all] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              저장
            </button>
            {storyboardHref ? (
              <Link
                href={storyboardHref}
                aria-disabled={cannotSave}
                onClick={(event) => {
                  if (!saveDraft()) event.preventDefault();
                }}
                className="inline-flex min-h-11 items-center rounded-lg border border-accent/45 bg-accent-soft px-4 text-sm font-semibold text-accent transition-colors hover:border-accent [word-break:keep-all] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              >
                {bt("이 회차 콘티 시작하기", "Open this episode storyboard")}
              </Link>
            ) : (
              <span
                role="status"
                className="inline-flex min-h-11 items-center rounded-lg bg-card px-3.5 text-xs text-fg-3 [word-break:keep-all]"
              >
                {bt("콘티를 이어갈 기존 원고를 선택해 주세요.", "Select the existing manuscript for this storyboard.")}
              </span>
            )}
          </div>
          <p aria-live="polite" className="text-xs font-medium text-fg-2 [word-break:keep-all]">
            {card.needsSynopsis
              ? r3c04StatusText("studio.r3c04Status.planning.storyPage.synopsisEmpty", "아직 줄거리 칸이 비어 있어요.")
              : r3c04StatusText("studio.r3c04Status.planning.storyPage.synopsisFilled", "줄거리 칸이 채워졌어요.")}
          </p>
        </div>
      </div>

      <section
        aria-label="다음 전개 제안"
        className="space-y-2.5 border-t border-line pt-4 [word-break:keep-all]"
      >
        <div className="flex items-center justify-between gap-2">
          <h4 className="text-sm font-semibold text-fg">다음 전개 제안</h4>
          <span className="text-xs text-fg-3 tabular-nums">{currentPoints.length}개 사건 연결됨</span>
        </div>
        {suggestions.length > 0 ? (
          <ul className="grid gap-2 sm:grid-cols-2">
            {suggestions.map((suggestion) => (
              <li
                key={suggestion.id}
                className="flex flex-col justify-between gap-2 rounded-lg bg-card p-3"
              >
                <div className="space-y-1">
                  <p className="text-xs font-semibold text-accent">
                    <strong>{suggestion.stageLabel} · {suggestion.title}</strong>
                  </p>
                  <p className="text-xs leading-relaxed text-fg">{suggestion.text}</p>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => applySuggestion(suggestion)}
                    className="min-h-11 rounded-lg border border-accent/40 bg-accent-soft px-3 text-xs font-semibold text-accent transition-colors hover:border-accent [word-break:keep-all] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                  >
                    이 전개로 넣기
                  </button>
                  <button
                    type="button"
                    onClick={() => dismissSuggestion(suggestion)}
                    className="min-h-11 rounded-lg border border-line bg-panel px-2.5 text-xs font-medium text-fg-2 transition-colors hover:bg-raised hover:text-fg [word-break:keep-all] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                  >
                    무시
                  </button>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-dashed border-line bg-card/50 px-3 py-2">
            <p className="text-xs text-fg-2">지금 단계의 제안을 모두 봤어요.</p>
            <button
              type="button"
              onClick={() => setDismissedIds([])}
              className="min-h-11 rounded-lg border border-line bg-card px-3 text-xs font-semibold text-fg transition-colors hover:bg-raised [word-break:keep-all]"
            >
              제안 다시 보기
            </button>
          </div>
        )}
        {pendingSeed && (
          <div
            aria-live="polite"
            className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-accent/35 bg-accent-soft/60 p-2.5 text-xs"
          >
            <p className="font-semibold text-fg">다음 회차 씨앗: {pendingSeed}</p>
            {!cliffhanger.trim() && (
              <button
                type="button"
                onClick={() => { setCliffhanger(pendingSeed); setSaveResult("idle"); }}
                className="min-h-11 rounded-lg bg-accent px-3.5 text-xs font-semibold text-on-accent [word-break:keep-all]"
              >
                마무리 훅에 씨앗 넣기
              </button>
            )}
          </div>
        )}
      </section>
    </form>
  </>;
}
