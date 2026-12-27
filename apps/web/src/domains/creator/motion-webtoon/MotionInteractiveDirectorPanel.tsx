/**
 * 모션 웹툰 인터랙티브 연출 패널 (오디오 무드·SFX / 다국어 더빙 / 독자 분기 플롯).
 *
 * Calm Atelier 점진적 공개(<details>)로 접혀 있으며, 모든 계산과 내보내기는
 * 브라우저 로컬에서만 실행되고 유료 API 호출이나 localStorage 쓰기를 하지 않는다.
 */

import { AudioLines, Copy, Download, GitBranch, Globe, ShieldCheck } from "lucide-react";
import type { JSX } from "react";
import { useEffect, useMemo, useRef, useState } from "react";

import { copyText } from "@/shared/lib/copy-text";
import { useI18n } from "@/shared/lib/i18n";

import { MotionBranchingPlotTab } from "./MotionBranchingPlotTab";
import { MotionDubbingCueSheetTab } from "./MotionDubbingCueSheetTab";
import type { DubbingTranslations } from "./motion-dubbing-translation";
import {
  createDubbingVoicePreviewController,
  type DubbingPreviewControllerSnapshot,
} from "./motion-dubbing-voice-preview";
import {
  bindCliffhangerCut,
  buildMultilingualDubbingPack,
  createDefaultBranchingPlot,
  createInteractivePreviewEpisode,
  matchEpisodeAudioMoods,
  serializeAudioMoodCuesVtt,
  validateBranchingPlotGraph,
  type BranchingPlotGraph,
  type DubbingCueEntry,
  type DubbingLocale,
  type DubbingVoiceToneId,
} from "./motion-interactive-director";
import type { MotionEpisode } from "./motion-webtoon-model";

export interface MotionInteractiveDirectorPanelProps {
  readonly episode: MotionEpisode;
  readonly defaultOpen?: boolean;
}

type DirectorTabId = "audio" | "dubbing" | "branching";

const INTERACTIVE_BTN_BASE =
  "inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold "
  + "transition-[background-color,border-color,color,transform] duration-150 enabled:active:scale-[0.98] "
  + "motion-reduce:transition-none motion-reduce:transform-none "
  + "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";

function triggerBrowserDownload(content: string, fileName: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = fileName;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function formatSec(seconds: number): string {
  const safe = Number.isFinite(seconds) && seconds > 0 ? seconds : 0;
  const mins = Math.floor(safe / 60);
  const rem = (safe - mins * 60).toFixed(1).padStart(4, "0");
  return `${mins}:${rem}`;
}

function resolveBranchingPlotGraph(
  state: {
    readonly episodeId: string;
    readonly isPreviewSeed: boolean;
    readonly graph: BranchingPlotGraph;
  },
  episode: MotionEpisode,
  isPreviewSeed: boolean,
): BranchingPlotGraph {
  if (state.episodeId !== episode.id || state.isPreviewSeed !== isPreviewSeed) {
    return createDefaultBranchingPlot(episode);
  }
  const cliffNode = state.graph.nodes.find((node) => node.id === state.graph.cliffhangerNodeId);
  if (cliffNode && cliffNode.cutId !== null && !episode.cuts.some((cut) => cut.id === cliffNode.cutId)) {
    return bindCliffhangerCut(state.graph, episode.cuts.at(-1)?.id ?? null);
  }
  return state.graph;
}

export function MotionInteractiveDirectorPanel(
  props: MotionInteractiveDirectorPanelProps,
): JSX.Element {
  const lang = useI18n((state) => state.lang);
  const isKo = lang.startsWith("ko");
  const pick = (ko: string, en: string) => (isKo ? ko : en);

  const [activeTab, setActiveTab] = useState<DirectorTabId>("audio");
  const [selectedCutIndex, setSelectedCutIndex] = useState(0);
  const [dubbingLocale, setDubbingLocale] = useState<DubbingLocale>("ko");
  const [voiceToneOverride, setVoiceToneOverride] = useState<DubbingVoiceToneId | "auto">("auto");
  const [rateMultiplier, setRateMultiplier] = useState(1.0);
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const noticeTimerRef = useRef<number | null>(null);
  const [previewController] = useState(() => createDubbingVoicePreviewController());
  const [previewSnapshot, setPreviewSnapshot] = useState<DubbingPreviewControllerSnapshot>(() =>
    previewController.getSnapshot(),
  );

  useEffect(() => {
    return () => {
      if (noticeTimerRef.current !== null) window.clearTimeout(noticeTimerRef.current);
    };
  }, []);

  useEffect(() => {
    const unsubscribe = previewController.subscribe(setPreviewSnapshot);
    return () => {
      unsubscribe();
      previewController.dispose();
    };
  }, [previewController]);

  const isPreviewSeed = props.episode.cuts.length === 0;
  const effectiveEpisode = useMemo(
    () => createInteractivePreviewEpisode(props.episode),
    [props.episode],
  );

  const audioPlan = useMemo(() => matchEpisodeAudioMoods(effectiveEpisode), [effectiveEpisode]);
  const [localized, setLocalized] = useState<{
    readonly episode: MotionEpisode;
    readonly translations: DubbingTranslations;
  } | null>(null);
  const translations = localized?.episode === effectiveEpisode ? localized.translations : undefined;
  if (localized && !translations) setLocalized(null);
  useEffect(() => () => {
    if (previewController.getSnapshot().status === "playing") previewController.stop();
  }, [effectiveEpisode, previewController]);
  const dubbingPack = useMemo(
    () =>
      buildMultilingualDubbingPack(effectiveEpisode, {
        voiceToneOverride: voiceToneOverride === "auto" ? null : voiceToneOverride,
        rateMultiplier,
        translations,
      }),
    [effectiveEpisode, voiceToneOverride, rateMultiplier, translations],
  );

  const [graphState, setGraphState] = useState<{
    readonly episodeId: string;
    readonly isPreviewSeed: boolean;
    readonly graph: BranchingPlotGraph;
  }>(() => ({
    episodeId: effectiveEpisode.id,
    isPreviewSeed,
    graph: createDefaultBranchingPlot(effectiveEpisode),
  }));

  const branchingGraph = useMemo(
    () => resolveBranchingPlotGraph(graphState, effectiveEpisode, isPreviewSeed),
    [graphState, effectiveEpisode, isPreviewSeed],
  );

  const updateBranchingGraph = (updater: (prev: BranchingPlotGraph) => BranchingPlotGraph): void => {
    setGraphState((prev) => {
      const base = resolveBranchingPlotGraph(prev, effectiveEpisode, isPreviewSeed);
      return { episodeId: effectiveEpisode.id, isPreviewSeed, graph: updater(base) };
    });
  };

  const validCutIds = useMemo(
    () => effectiveEpisode.cuts.map((cut) => cut.id),
    [effectiveEpisode.cuts],
  );
  const dagValidation = useMemo(
    () => validateBranchingPlotGraph(branchingGraph, { validCutIds }),
    [branchingGraph, validCutIds],
  );
  const [simPath, setSimPath] = useState<readonly string[]>(() => [branchingGraph.rootNodeId]);

  const safeCutIdx = Math.min(selectedCutIndex, Math.max(0, audioPlan.cuts.length - 1));
  const activeCutMatch = audioPlan.cuts[safeCutIdx] ?? audioPlan.cuts[0];

  const notify = (ko: string, en: string): void => {
    setActionNotice(pick(ko, en));
    if (noticeTimerRef.current !== null) window.clearTimeout(noticeTimerRef.current);
    noticeTimerRef.current = window.setTimeout(() => setActionNotice(null), 2600);
  };

  const handleCopyJson = async (payload: unknown, ko: string, en: string): Promise<void> => {
    const ok = await copyText(JSON.stringify(payload, null, 2));
    if (ok) notify(ko, en);
  };

  const handleDownloadFile = (
    content: string,
    fileName: string,
    mimeType: string,
    ko: string,
    en: string,
  ): void => {
    triggerBrowserDownload(content, fileName, mimeType);
    notify(ko, en);
  };

  const handlePreviewCue = (cue: DubbingCueEntry): void => {
    previewController.playCue({
      cue,
      locale: dubbingLocale,
      providerHandoffs: dubbingPack.providerHandoffs[dubbingLocale],
      isKo,
    });
  };

  const handleStopPreview = (): void => {
    previewController.stop();
  };

  const tabItems: readonly {
    readonly id: DirectorTabId;
    readonly labelKo: string;
    readonly labelEn: string;
    readonly icon: JSX.Element;
  }[] = [
    { id: "audio", labelKo: "오디오 무드 · SFX", labelEn: "Audio Mood & SFX", icon: <AudioLines size={15} aria-hidden="true" /> },
    { id: "dubbing", labelKo: "다국어 더빙 큐시트", labelEn: "Multilingual Dubbing", icon: <Globe size={15} aria-hidden="true" /> },
    { id: "branching", labelKo: "독자 분기 플롯", labelEn: "Branching Plot", icon: <GitBranch size={15} aria-hidden="true" /> },
  ];

  return (
    <details
      open={props.defaultOpen}
      data-testid="motion-interactive-director-details"
      data-spectrum-domain="market"
      data-ink="panel"
      onToggle={(event) => {
        if (!event.currentTarget.open) previewController.stop();
      }}
      className="atelier-surface-card ink-frame mx-auto mb-8 mt-4 min-w-0 max-w-[80rem] shrink-0 rounded-2xl border border-line bg-card px-4"
    >
      <summary className="flex min-h-12 cursor-pointer flex-wrap items-center justify-between gap-2 py-3 text-sm font-semibold text-fg [word-break:keep-all]">
        <span>{pick("오디오 연출 · 다국어 더빙 · 독자 분기 워크벤치", "Audio Mood · Multilingual Dubbing · Branching Plot Workbench")}</span>
        <span className="flex flex-wrap items-center gap-1.5 font-mono text-xs font-medium text-fg-2 tabular-nums">
          {activeCutMatch && (
            <span className="rounded-lg bg-raised/70 px-2.5 py-1">{activeCutMatch.tempoBpm} BPM</span>
          )}
          <span className="rounded-lg bg-raised/70 px-2.5 py-1">KO · EN · JA</span>
          <span
            className={
              dagValidation.valid
                ? "rounded-lg bg-good-soft px-2.5 py-1 text-good"
                : "rounded-lg bg-warning-soft px-2.5 py-1 text-warn"
            }
          >
            {dagValidation.valid
              ? pick("순환·끊김 없음", "No cycles or dead ends")
              : pick(`분기 점검 ${dagValidation.issues.length}건`, `${dagValidation.issues.length} graph issue(s)`)}
          </span>
        </span>
      </summary>

      <section
        data-testid="motion-interactive-director-panel"
        data-own-control-size=""
        aria-label={pick("모션 웹툰 인터랙티브 연출 워크벤치", "Motion Webtoon Interactive Director Workbench")}
        className="min-w-0 space-y-4 pb-5 pt-2"
      >
        <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
          <div className="flex min-w-0 flex-1 items-start gap-3.5">
            <div
              aria-hidden="true"
              className="ink-cover ink-frame ink-sheen hidden aspect-[16/9] w-40 shrink-0 overflow-hidden rounded-xl border border-line bg-panel sm:block"
            >
              <img
                src="/images/onboarding-character-stage.webp"
                alt=""
                width={160}
                height={90}
                decoding="async"
                onError={(e) => {
                  e.currentTarget.style.display = "none";
                }}
                className="h-full w-full object-cover"
              />
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-semibold text-fg [text-wrap:balance] [word-break:keep-all]">
                {pick("씬 감정 오디오 · 다국어 더빙 · 분기 엔딩 설계", "Scene Audio Matching · Multilingual Dubbing · Branching Endings")}
              </h2>
              <p className="mt-1 text-xs text-fg-2 [word-break:keep-all]">
                {isPreviewSeed
                  ? pick(
                      "현재 회차에 컷이 없어 예시 대사 2컷으로 미리 분석해 보여드려요. 컷을 추가하면 즉시 실제 회차로 전환돼요.",
                      "Showing 2 preview beats until you add cuts to this episode. Real cuts sync automatically.",
                    )
                  : pick(
                      "현재 회차의 컷 대사와 전환 리듬을 기준으로 오디오·더빙·독자 선택 루트를 즉시 계산해요.",
                      "Audio moods, multilingual dubbing sheets, and reader routes update live from your cuts.",
                    )}
              </p>
            </div>
          </div>
          <span
            data-testid="interactive-director-overage-badge"
            className="inline-flex items-center gap-1.5 rounded-lg border border-good/30 bg-good-soft px-2.5 py-1.5 text-xs font-semibold text-good [word-break:keep-all]"
          >
            <ShieldCheck size={14} aria-hidden="true" />
            {pick("유료 초과 과금 차단 · 로컬 큐시트 전용", "Paid Overage Blocked · Offline Cue Sheet")}
          </span>
        </div>

        <div
          role="tablist"
          aria-label={pick("인터랙티브 연출 기능 선택", "Interactive director modes")}
          className="fx-swipe-snap-rail max-w-full items-center gap-2 rounded-xl border border-line bg-panel p-1.5 pr-6"
        >
          {tabItems.map((tab) => {
            const selected = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                id={`director-tab-${tab.id}`}
                data-testid={`director-tab-${tab.id}`}
                aria-selected={selected}
                aria-controls={`director-tabpanel-${tab.id}`}
                onClick={() => {
                  if (tab.id !== "dubbing") previewController.stop();
                  setActiveTab(tab.id);
                }}
                className={
                  selected
                    ? `${INTERACTIVE_BTN_BASE} ink-domain-underline bg-card text-fg shadow-xs ring-1 ring-inset ring-line`
                    : `${INTERACTIVE_BTN_BASE} ink-domain-underline bg-transparent text-fg-2 hover:bg-raised hover:text-fg`
                }
              >
                {tab.icon}
                <span>{pick(tab.labelKo, tab.labelEn)}</span>
              </button>
            );
          })}
        </div>

        {actionNotice && (
          <p role="status" className="rounded-xl border border-good/30 bg-good-soft px-3 py-2 text-xs font-semibold text-good [word-break:keep-all]">
            {actionNotice}
          </p>
        )}

        {activeTab === "audio" && activeCutMatch && (
          <div
            role="tabpanel"
            id="director-tabpanel-audio"
            aria-labelledby="director-tab-audio"
            data-testid="director-tabpanel-audio"
            className="space-y-3"
          >
            <div
              className="fx-swipe-snap-rail max-w-full items-center gap-2 pr-6"
              role="group"
              aria-label={pick("분석할 컷 선택", "Select cut to inspect")}
            >
              {audioPlan.cuts.map((cutMatch, idx) => (
                <button
                  key={cutMatch.cutId}
                  type="button"
                  data-testid={`audio-cut-select-${idx}`}
                  aria-pressed={safeCutIdx === idx}
                  onClick={() => setSelectedCutIndex(idx)}
                  className={
                    safeCutIdx === idx
                      ? `${INTERACTIVE_BTN_BASE} border border-accent bg-accent-soft text-fg`
                      : `${INTERACTIVE_BTN_BASE} border border-line bg-panel text-fg-2 hover:text-fg`
                  }
                >
                  <span className="tabular-nums">{pick(`컷 ${idx + 1}`, `Cut ${idx + 1}`)}</span>
                  <span className="rounded bg-raised px-1.5 py-0.5 text-[11px] tabular-nums">
                    {pick(cutMatch.moodLabelKo, cutMatch.moodLabelEn)}
                  </span>
                </button>
              ))}
            </div>

            <div className="grid gap-3 md:grid-cols-2" data-ink-stagger="panel">
              <div className="atelier-surface-card ink-frame rounded-xl border border-line bg-card p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold text-fg [word-break:keep-all]">
                    {pick("매칭된 BGM 무드", "Matched BGM Mood")}
                  </h3>
                  <span data-testid="audio-matched-mood-pill" className="rounded-lg bg-accent px-2.5 py-1 text-xs font-semibold text-on-accent">
                    {pick(activeCutMatch.moodLabelKo, activeCutMatch.moodLabelEn)}
                  </span>
                </div>
                <dl className="mt-3 grid grid-cols-2 gap-2 text-xs tabular-nums">
                  <div className="rounded-lg border border-line/70 bg-panel p-2.5">
                    <dt className="text-fg-2">{pick("템포", "Tempo")}</dt>
                    <dd data-testid="audio-matched-bpm" className="mt-0.5 font-mono text-sm font-semibold text-fg">
                      {activeCutMatch.tempoBpm} BPM
                    </dd>
                  </div>
                  <div className="rounded-lg border border-line/70 bg-panel p-2.5">
                    <dt className="text-fg-2">{pick("조성", "Key")}</dt>
                    <dd className="mt-0.5 font-mono text-sm font-semibold text-fg">{activeCutMatch.musicalKey}</dd>
                  </div>
                  <div className="rounded-lg border border-line/70 bg-panel p-2.5">
                    <dt className="text-fg-2">{pick("크로스페이드", "Crossfade")}</dt>
                    <dd className="mt-0.5 font-mono text-sm font-semibold text-fg">{activeCutMatch.crossfadeSeconds}s</dd>
                  </div>
                  <div className="rounded-lg border border-line/70 bg-panel p-2.5">
                    <dt className="text-fg-2">{pick("대사 덕킹", "Dialogue Ducking")}</dt>
                    <dd className="mt-0.5 font-mono text-sm font-semibold text-fg">{activeCutMatch.duckingDb} dB</dd>
                  </div>
                </dl>
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {(isKo ? activeCutMatch.instrumentPaletteKo : activeCutMatch.instrumentPaletteEn).map((inst) => (
                    <span key={inst} className="rounded-lg border border-line bg-panel px-2.5 py-1 text-xs text-fg-2">
                      {inst}
                    </span>
                  ))}
                </div>
              </div>

              <div className="atelier-surface-card ink-frame rounded-xl border border-line bg-card p-3.5">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold text-fg [word-break:keep-all]">
                    {pick("타이밍 SFX 큐", "Timed SFX Cues")}
                  </h3>
                  <span className="font-mono text-xs text-fg-2 tabular-nums">
                    {pick(`${activeCutMatch.sfxCues.length}개 감지`, `${activeCutMatch.sfxCues.length} matched`)}
                  </span>
                </div>
                {activeCutMatch.sfxCues.length === 0 ? (
                  <p className="mt-3 text-xs text-fg-2 [word-break:keep-all]">
                    {pick(
                      "대사에 '두근', '콰앙!', '빗소리', '심장박동', '종소리' 같은 표현을 넣으면 타이밍 큐가 자동 배치돼요.",
                      "Add beat cues like heartbeat, crash, rain, or bell in dialogue to auto-schedule SFX triggers.",
                    )}
                  </p>
                ) : (
                  <ul className="mt-3 space-y-2">
                    {activeCutMatch.sfxCues.map((cue) => (
                      <li
                        key={cue.id}
                        data-testid={`audio-sfx-cue-${cue.kind}`}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-panel px-3 py-2 text-xs"
                      >
                        <span className="font-semibold text-fg">
                          {pick(cue.labelKo, cue.labelEn)}
                          <span className="ml-1.5 font-normal text-fg-2">({cue.triggerToken})</span>
                        </span>
                        <span className="font-mono text-fg-2 tabular-nums">
                          {formatSec(cue.atSeconds)} · {cue.durationSeconds}s · {cue.gainDb}dB
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                data-testid="audio-export-json"
                onClick={() =>
                  handleDownloadFile(
                    JSON.stringify(audioPlan, null, 2),
                    `motion-audio-mood-${effectiveEpisode.id}.json`,
                    "application/json;charset=utf-8",
                    "오디오 무드 JSON을 내려받았어요.",
                    "Downloaded audio mood JSON.",
                  )
                }
                className={`${INTERACTIVE_BTN_BASE} border border-line bg-panel text-fg hover:border-accent/50`}
              >
                <Download size={14} aria-hidden="true" />
                {pick("오디오 플랜 JSON", "Export Audio JSON")}
              </button>
              <button
                type="button"
                data-testid="audio-export-vtt"
                onClick={() =>
                  handleDownloadFile(
                    serializeAudioMoodCuesVtt(effectiveEpisode, audioPlan, isKo ? "ko" : "en"),
                    `motion-audio-cues-${effectiveEpisode.id}.vtt`,
                    "text/vtt;charset=utf-8",
                    "오디오 큐 WebVTT를 내려받았어요.",
                    "Downloaded audio cues WebVTT.",
                  )
                }
                className={`${INTERACTIVE_BTN_BASE} border border-line bg-panel text-fg hover:border-accent/50`}
              >
                <Download size={14} aria-hidden="true" />
                {pick("오디오 큐 WebVTT", "Export Audio WebVTT")}
              </button>
              <button
                type="button"
                data-testid="audio-copy-json"
                onClick={() => { void handleCopyJson(audioPlan, "오디오 플랜 JSON을 복사했어요.", "Copied audio plan JSON."); }}
                className={`${INTERACTIVE_BTN_BASE} border border-line bg-panel text-fg-2 hover:text-fg`}
              >
                <Copy size={14} aria-hidden="true" />
                {pick("JSON 복사", "Copy JSON")}
              </button>
            </div>
          </div>
        )}

        {activeTab === "dubbing" && (
          <MotionDubbingCueSheetTab
            isKo={isKo}
            episodeId={effectiveEpisode.id}
            dubbingLocale={dubbingLocale}
            voiceToneOverride={voiceToneOverride}
            rateMultiplier={rateMultiplier}
            dubbingPack={dubbingPack}
            previewSnapshot={previewSnapshot}
            btnClass={INTERACTIVE_BTN_BASE}
            onTranslate={(locale, lines) => {
              previewController.stop();
              const next = { ...translations };
              if (lines) next[locale] = lines;
              else delete next[locale];
              setLocalized({ episode: effectiveEpisode, translations: next });
            }}
            onChangeLocale={(nextLocale) => {
              previewController.stop();
              setDubbingLocale(nextLocale);
            }}
            onChangeVoiceTone={(nextTone) => {
              previewController.stop();
              setVoiceToneOverride(nextTone);
            }}
            onChangeRate={(nextRate) => {
              previewController.stop();
              setRateMultiplier(nextRate);
            }}
            onPreviewCue={handlePreviewCue}
            onStopPreview={handleStopPreview}
            onCopyJson={handleCopyJson}
            onDownloadFile={handleDownloadFile}
          />
        )}

        {activeTab === "branching" && (
          <MotionBranchingPlotTab
            isKo={isKo}
            episode={effectiveEpisode}
            branchingGraph={branchingGraph}
            dagValidation={dagValidation}
            simPath={simPath}
            btnClass={INTERACTIVE_BTN_BASE}
            onUpdateGraph={updateBranchingGraph}
            onResetGraph={() => {
              const fresh = createDefaultBranchingPlot(effectiveEpisode);
              updateBranchingGraph(() => fresh);
              setSimPath([fresh.rootNodeId]);
            }}
            onSelectSimTarget={(targetNodeId) => setSimPath((prev) => [...prev, targetNodeId])}
            onRestartSim={() => setSimPath([branchingGraph.rootNodeId])}
            onDownloadFile={handleDownloadFile}
          />
        )}
      </section>
    </details>
  );
}
