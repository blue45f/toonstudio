/**
 * 창작자 친화 "이야기" 표면.
 *
 * 진입 원칙 (DESIGN.md §3):
 * - production 관리 프레임(production-hub 운영 워크스페이스)과 분리된 기획 전용 표면.
 * - 진입점: /create 의 "이야기부터 시작하기" 카드, 프로젝트 홈의 "이야기" 탭.
 * - 화면 언어는 작가 말로: 시놉시스 → "이번 화 줄거리", emotionalArc → "마음의 변화".
 * - 데이터는 props 로 받는다 (스토어·영속 연결은 후속 단계; 정본은 EpisodePlan/SeasonPlan).
 */
import { ArrowRight, Square, Volume2 } from "lucide-react";
import { Suspense, lazy, useEffect, useMemo, useState } from "react";
import { AudioSpectrumMeter } from "@/shared/components/AudioSpectrumMeter";
import { useI18n, useT } from "@/shared/lib/i18n";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import Link from "@/shared/navigation/router-link";
import { EpisodePacingVisualStrip } from "./StudioStoryPlanningVisuals";
import { StudioEpisodeOpeningHandoff } from "./StudioEpisodeOpeningHandoff";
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

import { episodeContinuationSource, episodeDisplayTitle, episodeSynopsisDraft } from "./studio-episode-continuation";
import type { StoryDraft } from "./story-continuation";

const LazyNextEpisodeDraft = lazy(() => import("./StudioNextEpisodeDraft").then(m => ({ default: m.StudioNextEpisodeDraft })));

const LazyPlotrStoryAtelierWorkbench = lazy(() =>
  import("./story-beats/StoryBeatStoryAtelierWorkbench").then((m) => ({
    default: m.PlotrStoryAtelierWorkbench,
  })),
);

const LazyStudioGenreSkeletonPanel = lazy(() =>
  import("./genre-beat-templates/StudioGenreSkeletonPanel").then((m) => ({
    default: m.StudioGenreSkeletonPanel,
  })),
);

const LazyEpisodeSceneReferenceSection = lazy(() =>
  import("./StudioEpisodeSceneReferenceSection").then((m) => ({
    default: m.StudioEpisodeSceneReferenceSection,
  })),
);

export interface StudioEpisodeStoryPageProps {
  readonly season: SeasonPlan;
  readonly plans: readonly EpisodePlanWithSynopsis[];
  readonly beatsByEpisodeId?: Readonly<Record<string, readonly StudioStoryBeat[]>>;
  readonly genre?: string;
  readonly selectedEpisodeId?: string | null;
  readonly onSelectEpisode?: (episodeId: string) => void;
  readonly onSavePlan: (plan: EpisodePlanWithSynopsis) => boolean | void;
  readonly onAppendEpisode?: (source: EpisodePlanWithSynopsis, next: StoryDraft) => boolean;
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
  const selectedId = selectedEpisodeId !== undefined ? selectedEpisodeId : internalSelectedId;
  const selectEpisode = (episodeId: string) => {
    setInternalSelectedId(episodeId);
    onSelectEpisode?.(episodeId);
  };
  const selected = scopedPlans.find((plan) => plan.episodeId === selectedId) ?? null;
  const filledCount = arc.episodes.filter((ep) => !ep.needsSynopsis).length;

  return (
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
  );
}

function EpisodeSynopsisEditor({
  plan,
  season,
  plans,
  beats,
  genre,
  onSavePlan,
  onAppendEpisode,
  storyboardHref,
}: {
  readonly plan: EpisodePlanWithSynopsis;
  readonly season: SeasonPlan;
  readonly plans: readonly EpisodePlanWithSynopsis[];
  readonly beats?: readonly StudioStoryBeat[];
  readonly genre?: string;
  readonly onSavePlan: (plan: EpisodePlanWithSynopsis) => boolean | void;
  readonly onAppendEpisode?: StudioEpisodeStoryPageProps["onAppendEpisode"];
  readonly storyboardHref: string | null;
}) {
  const bt = useBilingual("StudioEpisodeStoryPage.handoff");
  const lang = useI18n((state) => state.lang);
  const [goal, setGoal] = useState(plan.goal ?? "");
  const [synopsis, setSynopsis] = useState(plan.synopsis ?? "");
  const [emotionFrom, setEmotionFrom] = useState(plan.emotionalArc?.from ?? "");
  const [emotionTo, setEmotionTo] = useState(plan.emotionalArc?.to ?? "");
  const [keyEvents, setKeyEvents] = useState(plan.turningPoints.join("\n"));
  const [cliffhanger, setCliffhanger] = useState(plan.cliffhanger);
  const [openingHook, setOpeningHook] = useState(plan.openingHook);
  const [saveResult, setSaveResult] = useState<"idle" | "saved" | "failed">("idle");
  const [dismissedIds, setDismissedIds] = useState<readonly string[]>([]);
  const [pendingSeed, setPendingSeed] = useState("");
  const [speaking, setSpeaking] = useState(false);
  const [continuing, setContinuing] = useState(false);

  useEffect(() => () => {
    if (canUseSpeechSynthesis()) {
      window.speechSynthesis.cancel();
    }
  }, []);

  const draft: EpisodePlanWithSynopsis = {
    ...plan,
    goal,
    synopsis,
    emotionalArc: { from: emotionFrom, to: emotionTo },
    turningPoints: keyEvents.split("\n").map((line) => line.trim()).filter(Boolean),
    cliffhanger,
    openingHook,
  };
  const hints = synopsisHints(draft);
  const card = episodeStoryCard(draft);
  const saveDraft = (): boolean => {
    try {
      const saved = onSavePlan(draft) !== false;
      setSaveResult(saved ? "saved" : "failed");
      return saved;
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

  const currentPoints = keyEvents.split("\n").map((line) => line.trim()).filter(Boolean);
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

  const dirty = goal !== (plan.goal ?? "") || synopsis !== (plan.synopsis ?? "")
    || emotionFrom !== (plan.emotionalArc?.from ?? "") || emotionTo !== (plan.emotionalArc?.to ?? "")
    || JSON.stringify(draft.turningPoints) !== JSON.stringify(plan.turningPoints)
    || openingHook !== plan.openingHook || cliffhanger !== plan.cliffhanger;
  const canExtend = season.status === "draft" && (!dirty || plan.status === "draft");
  return <>
    {onAppendEpisode && <div className="min-w-0">
      <button type="button" aria-expanded={continuing} disabled={!canExtend && !continuing}
        className="inline-flex min-h-11 items-center rounded-lg border border-line-strong bg-card px-3.5 text-sm font-semibold text-fg disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        onClick={() => setContinuing(open => !open)}>
        {bt("다음 화 초안 만들기", "Draft next episode")}
      </button>
      {!canExtend && <p className="mt-2 text-sm text-fg-2">{bt("시즌이 초안 상태여야 해요. 확정한 회차는 내용을 바꾸지 않고 이어 쓸 수 있어요.", "The season must be a draft. Leave finalized episodes unchanged to continue from them.")}</p>}
      {continuing && <Suspense fallback={<p role="status">{bt("초안 도구를 여는 중…", "Opening draft tools…")}</p>}>
        <LazyNextEpisodeDraft source={episodeContinuationSource(season, plans, draft)}
          synopsis={{ format: episodeSynopsisDraft, saveCurrent: dirty }}
          onCreate={next => canExtend && onAppendEpisode(dirty ? draft : plan, next)} onCancel={() => setContinuing(false)} />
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

      <StudioEpisodeOpeningHandoff
        season={season}
        plans={plans}
        draft={draft}
        onChange={(value) => { setOpeningHook(value); setSaveResult("idle"); }}
      />

      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block text-xs font-semibold text-fg-2">
          이번 화의 목표
          <input
            value={goal}
            onChange={(event) => setGoal(event.target.value)}
            placeholder="예: 주인공이 처음으로 거짓말을 들킨다"
            className={INPUT_CLASS}
          />
        </label>

        <label className="block text-xs font-semibold text-fg-2">
          마무리 훅
          <input
            value={cliffhanger}
            onChange={(event) => setCliffhanger(event.target.value)}
            placeholder="다음 화가 궁금해지는 한 장면"
            className={INPUT_CLASS}
          />
        </label>
      </div>

      <label className="block text-xs font-semibold text-fg-2">
        줄거리
        <textarea
          value={synopsis}
          onChange={(event) => setSynopsis(event.target.value)}
          rows={4}
          placeholder="처음 → 중간 → 끝, 세 문장이면 충분해요"
          className={TEXTAREA_CLASS}
        />
      </label>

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
            시작할 때
            <input
              value={emotionFrom}
              onChange={(event) => setEmotionFrom(event.target.value)}
              placeholder="예: 들뜬"
              className={INPUT_CLASS}
            />
          </label>
          <label className="block text-xs font-medium text-fg-2">
            끝날 때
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
              className="inline-flex min-h-11 items-center rounded-lg bg-accent px-5 text-sm font-semibold text-on-accent transition-opacity hover:opacity-90 [word-break:keep-all] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              저장
            </button>
            {storyboardHref ? (
              <Link
                href={storyboardHref}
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
