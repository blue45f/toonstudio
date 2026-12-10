/**
 * StudioWebtoonProductionAssistPanel.tsx
 *
 * 국내외 8대 웹툰 AI 제작 소프트웨어 벤치마크 스코어보드 및
 * 신규 4대 웹툰 프로덕션 AI 보조 기능(스크롤 시선 유도 닥터 · 컬러 스크립트 디렉터 ·
 * 설정 연속성/복선 감수기 · 다각도 연기/SFX 오케스트레이터) 통합 워크벤치 패널.
 */
import {
  CheckCircle2,
  Eye,
  Film,
  GitCompare,
  Palette,
  Volume2,
  Wand2,
  X,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState, type ReactElement } from "react";

import { STUDIO_EASE, STUDIO_FOCUS_RING } from "../studio-panel-ui";

import {
  buildLocalCollarTieLapelNecklineLockReport,
  buildLocalCompanionFamiliarScaleLockReport,
  buildLocalInteriorRoomGeographyLockReport,
  buildLocalScrollPaceSilentBeatRhythmReport,
  buildLocalSubsurfaceScatteringTearSpecularLockReport,
  buildLocalTattooStigmaUvTopologyLockReport,
  runAssistCollarTieLapelNecklineLockDirector,
  runAssistCompanionFamiliarScaleLockDirector,
  runAssistInteriorRoomGeographyLockDirector,
  runAssistScrollPaceSilentBeatRhythmDirector,
  runAssistSubsurfaceScatteringTearSpecularLockDirector,
  runAssistTattooStigmaUvTopologyLockDirector,
} from "./assist/assist-ecosystem-suite";
import {
  appendStageDirectionToCut,
  buildDeterministicActingSfxReport,
  buildDeterministicColorScriptReport,
  buildDeterministicContinuityForeshadowReport,
  buildDeterministicMultiCharacterWardrobeReport,
  buildDeterministicScrollEyePathReport,
  buildDeterministicWeatherTimeProgressionReport,
  runAssistActingSfxChoreographer,
  runAssistColorScriptDirector,
  runAssistContinuityForeshadowAuditor,
  runAssistMultiCharacterWardrobeUniformDirector,
  runAssistScrollEyePathDoctor,
  runAssistWeatherTimeProgressionContinuityDirector,
  type AssistActingSfxChoreographyView,
  type AssistColorScriptView,
  type AssistContinuityForeshadowView,
  type AssistMultiCharacterWardrobeView,
  type AssistScrollEyePathView,
  type AssistWeatherTimeProgressionView,
  type WebtoonProductionAssistInput,
  type WebtoonProductionAssistMode,
} from "./assist/ai-webtoon-production-assist";
import {
  evaluateWebtoonAiCompetitorParity,
  WEBTOON_AI_SERVICE_BENCHMARK_MATRIX,
} from "./studio-webtoon-industry-benchmarks";
import type {
  CharacterRelationshipDynamicId,
  GenvasPosePresetId,
} from "./studio-webtoon-storyboard-pipeline";
import { StudioCompetitorFullSuitePanel } from "./StudioCompetitorFullSuitePanel";
import { ProductionAssistWardrobeTab, ProductionAssistWeatherTab } from "./StudioProductionAssistWardrobeWeatherTabs";
import { StudioWebtoonEpisodicDoctorPanel } from "./StudioWebtoonEpisodicDoctorPanel";

import { useT } from "@/shared/lib/i18n";
import { cn } from "@/shared/lib/utils";

import "./studio-production-assist-i18n";

const PRODUCTION_ASSIST_TABS: readonly {
  readonly id: WebtoonProductionAssistMode;
  readonly labelKo: string;
  readonly benchmarkBadgeKo: string;
}[] = [
  {
    id: "scroll-eyepath",
    labelKo: "모바일 스크롤 시선·데드존 닥터",
    benchmarkBadgeKo: "모바일 세로 스크롤 기준",
  },
  {
    id: "color-script",
    labelKo: "컬러 스크립트 · 4레이어 조명",
    benchmarkBadgeKo: "시간대·조명 연출 기준",
  },
  {
    id: "continuity-foreshadow",
    labelKo: "설정 연속성 · 복선 회수 감수",
    benchmarkBadgeKo: "설정·복선 연속성 기준",
  },
  {
    id: "acting-sfx",
    labelKo: "다각도 연기 · SFX 오케스트레이터",
    benchmarkBadgeKo: "다각도 연기·SFX 기준",
  },
  {
    id: "multi-character-wardrobe-lock",
    labelKo: "다중 인물·군중 제복/문장 락",
    benchmarkBadgeKo: "Faction Crest & Uniform Lock",
  },
  {
    id: "weather-time-progression-lock",
    labelKo: "날씨·젖은 모발/의상·그림자 연속성",
    benchmarkBadgeKo: "Wetness & Shadow Physics Lock",
  },
];

interface LiveAssistResult<View> {
  readonly view: View;
  readonly inputId: string;
}

export interface StudioWebtoonProductionAssistPanelProps {
  readonly scriptInput: string;
  readonly storyGenre: string;
  readonly coreConflict: string;
  readonly relationshipDynamic: CharacterRelationshipDynamicId;
  readonly posePresetId: GenvasPosePresetId;
  readonly targetLocale: "ko" | "en" | "ja" | "es";
  readonly artistLabel?: string;
  readonly triggerWord?: string;
  readonly onApplyScript: (nextScript: string) => void;
}

export function StudioWebtoonProductionAssistPanel({
  scriptInput,
  storyGenre,
  coreConflict,
  relationshipDynamic,
  posePresetId,
  targetLocale,
  artistLabel,
  triggerWord,
  onApplyScript,
}: StudioWebtoonProductionAssistPanelProps): ReactElement {
  const [activeMode, setActiveMode] = useState<WebtoonProductionAssistMode>("scroll-eyepath");
  const [isRunningClaude, setIsRunningClaude] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  useEffect(() => () => { abortRef.current?.abort(); abortRef.current = null; }, []);

  const [liveScroll, setLiveScroll] = useState<LiveAssistResult<AssistScrollEyePathView> | null>(null);
  const [liveColor, setLiveColor] = useState<LiveAssistResult<AssistColorScriptView> | null>(null);
  const [liveContinuity, setLiveContinuity] = useState<LiveAssistResult<AssistContinuityForeshadowView> | null>(null);
  const [liveActing, setLiveActing] = useState<LiveAssistResult<AssistActingSfxChoreographyView> | null>(null);
  const [liveWardrobe, setLiveWardrobe] = useState<LiveAssistResult<AssistMultiCharacterWardrobeView> | null>(null);
  const [liveWeather, setLiveWeather] = useState<LiveAssistResult<AssistWeatherTimeProgressionView> | null>(null);
  // 탭마다 마지막 실시간 감수가 AI 결과 대신 기본 템플릿을 돌려준 입력(그 입력일 때만 알림을 보이고, AI 결과를 받으면 null).
  const [liveFailedInputIds, setLiveFailedInputIds] = useState<Partial<Record<WebtoonProductionAssistMode, string | null>>>({});
  const t = useT();

  const assistInput: WebtoonProductionAssistInput = useMemo(
    () => ({
      scriptText: scriptInput,
      genre: storyGenre,
      coreConflict,
      relationshipDynamic,
      posePresetId,
      targetLocale,
      artistLabel,
      triggerWord,
    }),
    [
      scriptInput,
      storyGenre,
      coreConflict,
      relationshipDynamic,
      posePresetId,
      targetLocale,
      artistLabel,
      triggerWord,
    ],
  );

  const assistInputId = useMemo(() => JSON.stringify(assistInput), [assistInput]);
  const liveScrollView = liveScroll?.inputId === assistInputId ? liveScroll.view : null;
  const liveColorView = liveColor?.inputId === assistInputId ? liveColor.view : null;
  const liveContinuityView = liveContinuity?.inputId === assistInputId ? liveContinuity.view : null;
  const liveActingView = liveActing?.inputId === assistInputId ? liveActing.view : null;
  const liveWardrobeView = liveWardrobe?.inputId === assistInputId ? liveWardrobe.view : null;
  const liveWeatherView = liveWeather?.inputId === assistInputId ? liveWeather.view : null;

  const parityReport = useMemo(() => evaluateWebtoonAiCompetitorParity(), []);

  const fallbackScrollView = useMemo(
    () => buildDeterministicScrollEyePathReport(assistInput),
    [assistInput],
  );
  const fallbackColorView = useMemo(
    () => buildDeterministicColorScriptReport(assistInput),
    [assistInput],
  );
  const fallbackContinuityView = useMemo(
    () => buildDeterministicContinuityForeshadowReport(assistInput),
    [assistInput],
  );
  const fallbackActingView = useMemo(
    () => buildDeterministicActingSfxReport(assistInput),
    [assistInput],
  );
  const fallbackWardrobeView = useMemo(
    () => buildDeterministicMultiCharacterWardrobeReport(assistInput),
    [assistInput],
  );
  const fallbackWeatherView = useMemo(
    () => buildDeterministicWeatherTimeProgressionReport(assistInput),
    [assistInput],
  );

  const currentScrollView = liveScrollView ?? fallbackScrollView;
  const currentColorView = liveColorView ?? fallbackColorView;
  const currentContinuityView = liveContinuityView ?? fallbackContinuityView;
  const currentActingView = liveActingView ?? fallbackActingView;
  const currentWardrobeView = liveWardrobeView ?? fallbackWardrobeView;
  const currentWeatherView = liveWeatherView ?? fallbackWeatherView;

  const currentActiveSource =
    activeMode === "scroll-eyepath"
      ? currentScrollView.source
      : activeMode === "color-script"
        ? currentColorView.source
        : activeMode === "continuity-foreshadow"
          ? currentContinuityView.source
          : activeMode === "acting-sfx"
            ? currentActingView.source
            : activeMode === "multi-character-wardrobe-lock"
              ? currentWardrobeView.source
              : currentWeatherView.source;

  const currentActiveModel =
    activeMode === "scroll-eyepath"
      ? currentScrollView.model
      : activeMode === "color-script"
        ? currentColorView.model
        : activeMode === "continuity-foreshadow"
          ? currentContinuityView.model
          : activeMode === "acting-sfx"
            ? currentActingView.model
            : activeMode === "multi-character-wardrobe-lock"
              ? currentWardrobeView.model
              : currentWeatherView.model;
  const liveFailureShown = liveFailedInputIds[activeMode] === assistInputId;

  const handleRunActiveClaudeEngine = async (): Promise<void> => {
    if (isRunningClaude) return;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const requestedInputId = assistInputId;
    const mode = activeMode;
    const opts = { signal: controller.signal };
    // 연결이 없거나 호출이 실패하면 러너가 기본 템플릿을 돌려준다. 그 결과를 보이면서 실시간 감수를 받지 못했다고 알린다.
    const commit = <View extends { readonly source: string }>(view: View, setLive: (next: LiveAssistResult<View>) => void): void => {
      if (controller.signal.aborted || abortRef.current !== controller) return;
      setLive({ view, inputId: requestedInputId });
      setLiveFailedInputIds((prev) => {
        const next = { ...prev };
        next[mode] = view.source === "claude-live" ? null : requestedInputId;
        return next;
      });
    };
    setIsRunningClaude(true);
    try {
      if (mode === "scroll-eyepath") {
        commit(await runAssistScrollEyePathDoctor(assistInput, opts), setLiveScroll);
      } else if (mode === "color-script") {
        commit(await runAssistColorScriptDirector(assistInput, opts), setLiveColor);
      } else if (mode === "continuity-foreshadow") {
        commit(await runAssistContinuityForeshadowAuditor(assistInput, opts), setLiveContinuity);
      } else if (mode === "acting-sfx") {
        commit(await runAssistActingSfxChoreographer(assistInput, opts), setLiveActing);
      } else if (mode === "multi-character-wardrobe-lock") {
        commit(await runAssistMultiCharacterWardrobeUniformDirector(assistInput, opts), setLiveWardrobe);
      } else {
        commit(await runAssistWeatherTimeProgressionContinuityDirector(assistInput, opts), setLiveWeather);
      }
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null;
        setIsRunningClaude(false);
      }
    }
  };

  const handleCancelClaudeEngine = (): void => {
    abortRef.current?.abort();
    abortRef.current = null;
    setIsRunningClaude(false);
  };

  const handleApplyActiveStageLine = (): void => {
    let stageLine: string;
    const firstScrollCut = currentScrollView.cutDiagnostics[0];
    if (activeMode === "scroll-eyepath" && firstScrollCut?.readyStageDirectionLine) {
      // 컷 지문은 대본 끝의 새 컷이 아니라 그 컷의 연출 지시로 붙인다.
      const nextScript = appendStageDirectionToCut(
        scriptInput,
        firstScrollCut.cutNumber,
        firstScrollCut.readyStageDirectionLine,
      );
      // [ ]만 붙이면 기존 컷 번호가 그대로라, 반영한 대본에서도 실시간 결과를 계속 쓴다.
      if (liveScrollView) {
        setLiveScroll({
          view: liveScrollView,
          inputId: JSON.stringify({ ...assistInput, scriptText: nextScript }),
        });
      }
      onApplyScript(nextScript);
      return;
    }
    if (activeMode === "scroll-eyepath") {
      stageLine = currentScrollView.cliffhangerScrollHookKo;
    } else if (activeMode === "color-script") {
      stageLine =
        currentColorView.cutDirectives[0]?.readyColorStageLine ??
        currentColorView.episodeArcColorSummaryKo;
    } else if (activeMode === "continuity-foreshadow") {
      stageLine =
        currentContinuityView.foreshadowPayoffs[0]?.suggestedSubtextLineKo ??
        currentContinuityView.executiveSummaryKo;
    } else if (activeMode === "acting-sfx") {
      stageLine =
        currentActingView.cutChoreographies[0]?.readyActingScriptLine ??
        currentActingView.genvasConsistencySummaryKo;
    } else if (activeMode === "multi-character-wardrobe-lock") {
      stageLine =
        currentWardrobeView.castUniformSpecs[0]?.readyWardrobeStageLine ??
        currentWardrobeView.factionUniformSummaryKo;
    } else {
      stageLine =
        currentWeatherView.cutWeatherLocks[0]?.readyWeatherStageLine ??
        currentWeatherView.atmosphericArcSummaryKo;
    }
    const nextScript = scriptInput.trim() ? `${scriptInput.trim()}\n${stageLine}` : stageLine;
    onApplyScript(nextScript);
  };

  return (
    <div
      data-testid="studio-webtoon-production-assist-panel"
      className="flex flex-col gap-2 rounded-lg border border-accent bg-card p-2.5 text-xs"
    >
      {/* 상단 헤더 & 8대 경쟁사 벤치마크 우위 배지 */}
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <span className="inline-flex items-center gap-1.5 font-bold text-fg">
          <Film size={13} className="text-accent" aria-hidden="true" />
          웹툰 AI 8대 경쟁사 벤치마크 & 4대 프로덕션 AI 감수 워크벤치
        </span>
        <span
          data-testid="competitor-parity-badge"
          className="inline-flex items-center gap-1 rounded-full bg-accent-soft px-2 py-0.5 text-xs font-bold text-accent"
        >
          <CheckCircle2 size={11} aria-hidden="true" />
          {parityReport.benchmarkedServiceCount}개 글로벌·국내 웹툰 AI 대비 달성도{" "}
          {parityReport.overallParityScore}%
        </span>
      </div>

      {/* 8대 웹툰 AI 경쟁사 벤치마크 매트릭스 접이식 요약 */}
      <details className="rounded border border-line bg-raised px-2 py-1.5 text-xs">
        <summary className="cursor-pointer font-semibold text-fg-2">
          국내외 8대 웹툰 AI 솔루션 벤치마크 매트릭스 (젠버스 · 페뷸레이터 · 리얼드로우 · 클립스튜디오 · 투닝 · 다쉬툰 · 라마젠 · 쾌간/네이버)
        </summary>
        <div className="mt-1.5 grid grid-cols-1 gap-1 sm:grid-cols-2">
          {WEBTOON_AI_SERVICE_BENCHMARK_MATRIX.map((item) => (
            <div
              key={item.serviceId}
              data-testid={`benchmark-service-${item.serviceId}`}
              className="rounded border border-line bg-card px-2 py-1 text-xs"
            >
              <div className="font-bold text-accent">{item.serviceNameKo}</div>
              <div className="text-fg-3">핵심 강점: {item.coreStrengthKo}</div>
              <div className="text-fg-2">ToonStudio 고도화: {item.toonStudioIntegrationKo}</div>
            </div>
          ))}
        </div>
      </details>

      {/* 4대 신규 AI 보조 기능 탭 스위처 */}
      <div
        role="tablist"
        aria-label="신규 웹툰 프로덕션 AI 보조 기능 선택"
        className="grid grid-cols-2 gap-1 sm:grid-cols-4"
      >
        {PRODUCTION_ASSIST_TABS.map((tab) => {
          const selected = activeMode === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={selected}
              data-testid={`production-assist-tab-${tab.id}`}
              onClick={() => setActiveMode(tab.id)}
              className={cn(
                "flex flex-col items-start gap-0.5 rounded border px-2 py-1 text-left",
                STUDIO_EASE,
                STUDIO_FOCUS_RING,
                selected
                  ? "border-accent bg-accent-soft text-accent"
                  : "border-line bg-raised text-fg-2 hover:bg-card",
              )}
            >
              <span className="text-xs font-bold">{tab.labelKo}</span>
              <span className="text-xs text-fg-3">{tab.benchmarkBadgeKo}</span>
            </button>
          );
        })}
      </div>

      {/* 실행 컨트롤 바 */}
      <div className="flex flex-wrap items-center justify-between gap-1.5 rounded bg-raised px-2 py-1.5">
        <span
          data-testid="production-assist-engine-status"
          className="text-xs font-semibold text-fg-2"
        >
          엔진 상태:{" "}
          <strong className="text-accent">
            {currentActiveSource === "claude-live" ? `AI 실시간 (${currentActiveModel})` : "기본 템플릿 (AI 결과 아님)"}
          </strong>
        </span>
        <div className="flex flex-wrap items-center gap-1">
          <button
            type="button"
            data-testid="run-claude-production-assist-btn"
            disabled={isRunningClaude}
            onClick={() => void handleRunActiveClaudeEngine()}
            className={cn(
              "inline-flex items-center gap-1 rounded border border-accent bg-accent-soft px-2 py-0.5 text-xs font-bold text-accent hover:bg-card disabled:opacity-50",
              STUDIO_EASE,
              STUDIO_FOCUS_RING,
            )}
          >
            <Wand2 size={10} aria-hidden="true" />
            {isRunningClaude ? "AI 감수 중..." : "AI 실시간 감수 실행"}
          </button>
          {isRunningClaude ? (
            <button
              type="button"
              data-testid="cancel-claude-production-assist-btn"
              onClick={handleCancelClaudeEngine}
              className={cn(
                "inline-flex items-center gap-1 rounded border border-line bg-card px-2 py-0.5 text-xs font-semibold text-fg hover:bg-raised",
                STUDIO_EASE,
                STUDIO_FOCUS_RING,
              )}
            >
              <X size={10} aria-hidden="true" />
              취소
            </button>
          ) : null}
          <button
            type="button"
            data-testid="apply-production-assist-script-btn"
            onClick={handleApplyActiveStageLine}
            className={cn(
              "inline-flex items-center gap-1 rounded border border-line bg-card px-2 py-0.5 text-xs font-semibold text-fg-2 hover:bg-raised",
              STUDIO_EASE,
              STUDIO_FOCUS_RING,
            )}
          >
            <CheckCircle2 size={10} aria-hidden="true" />
            연출 지문 대본에 반영
          </button>
        </div>
      </div>

      {/* 실시간 감수 실패 알림. 스크린 리더가 바뀐 내용을 읽도록 상태 영역은 늘 두고(비어 있으면 화면에서 감춘다),
          이 탭의 실행이 지금 입력에서 기본 템플릿을 돌려줬을 때만 문구를 채운다. */}
      <p
        role="status"
        data-testid="production-assist-live-status"
        className={liveFailureShown ? "rounded border border-warning/40 bg-warning/10 px-2 py-1 text-xs font-semibold text-fg-2" : "sr-only"}
      >
        {liveFailureShown ? (
          <span data-testid="production-assist-live-failed-notice">
            {t("studio.productionAssist.liveFailed", "AI 실시간 감수를 받지 못해 기본 템플릿을 보여 드려요. AI 연결을 확인해 보고 실시간 감수를 다시 실행해 보세요.")}
          </span>
        ) : null}
      </p>

      {/* 탭 1: 모바일 스크롤 시선 유도(S-curve) · 데드존 닥터 */}
      {activeMode === "scroll-eyepath" ? (
        <div
          data-testid="panel-scroll-eyepath"
          className="flex flex-col gap-1.5 rounded border border-line bg-raised p-2 text-xs"
        >
          <div className="flex flex-wrap items-center justify-between gap-1">
            <span className="inline-flex items-center gap-1 font-bold text-fg">
              <Eye size={12} className="text-accent" aria-hidden="true" />
              390×844 모바일 스크롤 가독성 점수: {currentScrollView.overallReadabilityScore}점
            </span>
            <span className="text-xs text-accent">
              {currentScrollView.cliffhangerScrollHookKo}
            </span>
          </div>
          <p className="text-fg-2">{currentScrollView.sCurveContinuitySummaryKo}</p>
          <ul className="grid grid-cols-1 gap-1 sm:grid-cols-2">
            {currentScrollView.cutDiagnostics.slice(0, 4).map((diag) => (
              <li
                key={diag.cutNumber}
                className="rounded border border-line bg-card px-2 py-1 text-xs"
              >
                <div className="flex items-center justify-between font-bold text-fg">
                  <span>
                    컷 #{diag.cutNumber} · {diag.eyePathPattern}
                  </span>
                  <span className="text-accent">여백 {diag.recommendedGutterAfterPx}px</span>
                </div>
                <div className="text-fg-3">{diag.bubbleRelocationHint}</div>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {/* 탭 2: 에피소드 컬러 스크립트 & 4레이어 조명 디렉터 */}
      {activeMode === "color-script" ? (
        <div
          data-testid="panel-color-script"
          className="flex flex-col gap-1.5 rounded border border-line bg-raised p-2 text-xs"
        >
          <div className="flex flex-wrap items-center justify-between gap-1">
            <span className="inline-flex items-center gap-1 font-bold text-fg">
              <Palette size={12} className="text-accent" aria-hidden="true" />
              에피소드 컬러 아크 (전환점: 컷 #{currentColorView.emotionalTurningPointCutNumber})
            </span>
          </div>
          <p className="text-fg-2">{currentColorView.episodeArcColorSummaryKo}</p>
          <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
            {currentColorView.cutDirectives.slice(0, 4).map((dir) => (
              <div
                key={dir.cutNumber}
                className="flex flex-col gap-1 rounded border border-line bg-card p-1.5 text-xs"
              >
                <div className="flex items-center justify-between font-bold text-fg">
                  <span>
                    컷 #{dir.cutNumber} ({dir.timeOfDay})
                  </span>
                  <span className="text-accent">
                    {dir.kelvinTemperature}K · Multiply {dir.l3CelMultiplyOpacityPct}%
                  </span>
                </div>
                <div className="flex items-center gap-1" aria-label={`컷 ${dir.cutNumber} 컬러 스와치`}>
                  {[
                    dir.bgSkyHex,
                    dir.bgGroundHex,
                    dir.keyLightHex,
                    dir.fillShadowHex,
                    dir.rimAccentHex,
                    dir.l4VectorInkColorHoldHex,
                  ].map((hex, i) => (
                    <span
                      key={`${dir.cutNumber}-${i}`}
                      title={hex}
                      style={{ backgroundColor: hex }}
                      className="h-3.5 w-6 rounded border border-line"
                    />
                  ))}
                </div>
                <span className="text-fg-3">{dir.moodTransitionNoteKo}</span>
              </div>
            ))}
          </div>
        </div>
      ) : null}

      {/* 탭 3: 설정 연속성 · 180도 카메라 축 · 복선 회수 감수기 */}
      {activeMode === "continuity-foreshadow" ? (
        <div
          data-testid="panel-continuity-foreshadow"
          className="flex flex-col gap-1.5 rounded border border-line bg-raised p-2 text-xs"
        >
          <div className="flex flex-wrap items-center justify-between gap-1">
            <span className="inline-flex items-center gap-1 font-bold text-fg">
              <GitCompare size={12} className="text-accent" aria-hidden="true" />
              {currentContinuityView.continuityHealthScore === null
                ? "설정 연속성 점검 목록 (기본 템플릿 · 점수 없음)"
                : `설정 연속성 건강도: ${currentContinuityView.continuityHealthScore}점`}
            </span>
          </div>
          <p className="text-fg-2">{currentContinuityView.executiveSummaryKo}</p>
          <ul className="flex flex-col gap-1">
            {currentContinuityView.conflicts.map((conf, idx) => (
              <li
                key={`${conf.cutNumber}-${idx}`}
                className="rounded border border-line bg-card px-2 py-1 text-xs"
              >
                <strong className="text-accent">
                  컷 #{conf.cutNumber} [{conf.category}]
                </strong>
                : {conf.conflictDescriptionKo} →{" "}
                <span className="font-semibold text-fg">{conf.concreteFixSuggestionKo}</span>
              </li>
            ))}
          </ul>
          {currentContinuityView.foreshadowPayoffs[0] ? (
            <div className="rounded border border-accent bg-accent-soft px-2 py-1 text-xs text-fg">
              <strong className="text-accent">
                복선 회수 제안 (컷 #{currentContinuityView.foreshadowPayoffs[0].recommendedCutNumber}):
              </strong>{" "}
              {currentContinuityView.foreshadowPayoffs[0].suggestedVisualDetailKo} ·{" "}
              {currentContinuityView.foreshadowPayoffs[0].suggestedSubtextLineKo}
            </div>
          ) : null}
        </div>
      ) : null}

      {/* 탭 4: 다각도 표정·포즈 매트릭스 & 효과음(SFX)·말풍선 오케스트레이터 */}
      {activeMode === "acting-sfx" ? (
        <div
          data-testid="panel-acting-sfx"
          className="flex flex-col gap-1.5 rounded border border-line bg-raised p-2 text-xs"
        >
          <div className="flex flex-wrap items-center justify-between gap-1">
            <span className="inline-flex items-center gap-1 font-bold text-fg">
              <Volume2 size={12} className="text-accent" aria-hidden="true" />
              다각도 캐릭터 시트 & SFX 오케스트레이션
            </span>
          </div>
          <p className="text-fg-2">{currentActingView.genvasConsistencySummaryKo}</p>
          <div className="grid grid-cols-1 gap-1 sm:grid-cols-2">
            {currentActingView.cutChoreographies.slice(0, 4).map((chor) => (
              <div
                key={chor.cutNumber}
                className="rounded border border-line bg-card px-2 py-1 text-xs"
              >
                <div className="flex items-center justify-between font-bold text-fg">
                  <span>
                    컷 #{chor.cutNumber} [{chor.characterName}] · {chor.expressionPresetId}
                  </span>
                  <span className="text-accent">
                    SFX: {chor.sfxTextKo} ({chor.sfxRomanized})
                  </span>
                </div>
                <div className="text-fg-2">{chor.microExpressionNoteKo}</div>
                <div className="text-fg-3">
                  말풍선({chor.bubbleFrameKind}) · 회전 {chor.sfxRotationDeg}° · 배율{" "}
                  {chor.sfxScaleMultiplier}x
                </div>
              </div>
            ))}
          </div>
        </div>
      ) : null}

      {/* 탭 5·6: 제복/문장 복식 규율·컷간 날씨/젖음/그림자 연속성 (기본 템플릿은 점수 없이 점검 목록, 별도 파일) */}
      {activeMode === "multi-character-wardrobe-lock" ? <ProductionAssistWardrobeTab view={currentWardrobeView} /> : null}
      {activeMode === "weather-time-progression-lock" ? <ProductionAssistWeatherTab view={currentWeatherView} /> : null}

      <div
        data-testid="wave15-17-consistency-quick-bar"
        className="flex flex-col gap-2 rounded-lg border border-accent/25 bg-raised/40 p-2.5 text-xs"
      >
        <div className="flex flex-wrap items-center justify-between gap-1.5">
          <span className="font-bold text-fg [word-break:keep-all]">
            6대 초정밀 작붕 방지 가드 (단추/칼라 · 성흔 UV · 소환수 비례 · 실내 평면도 · 무대사 호흡 · 역광 SSS)
          </span>
          <span className="rounded bg-accent/15 px-2 py-0.5 text-xs font-semibold text-accent">
            세부 작붕 점검
          </span>
        </div>
        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            data-testid="wave15-collar-tie-lock-btn"
            onClick={async () => {
              const env = await runAssistCollarTieLapelNecklineLockDirector(assistInput);
              const line = env.report.readyNecklineGuardLine || buildLocalCollarTieLapelNecklineLockReport(assistInput).readyNecklineGuardLine;
              onApplyScript(scriptInput.trim() ? `${scriptInput.trim()}\n${line}` : line);
            }}
            className={cn("inline-flex min-h-11 items-center rounded-lg border border-line bg-card px-3 py-2 text-xs font-semibold text-fg-2 hover:bg-raised [word-break:keep-all]", STUDIO_EASE, STUDIO_FOCUS_RING)}
          >
            칼라, 단추, 크라바트 잠금
          </button>
          <button
            type="button"
            data-testid="wave15-tattoo-stigma-uv-btn"
            onClick={async () => {
              const env = await runAssistTattooStigmaUvTopologyLockDirector(assistInput);
              const line = env.report.readyStigmaUvGuardLine || buildLocalTattooStigmaUvTopologyLockReport(assistInput).readyStigmaUvGuardLine;
              onApplyScript(scriptInput.trim() ? `${scriptInput.trim()}\n${line}` : line);
            }}
            className={cn("inline-flex min-h-11 items-center rounded-lg border border-line bg-card px-3 py-2 text-xs font-semibold text-fg-2 hover:bg-raised [word-break:keep-all]", STUDIO_EASE, STUDIO_FOCUS_RING)}
          >
            문신·성흔 UV 곡면 잠금
          </button>
          <button
            type="button"
            data-testid="wave15-companion-scale-btn"
            onClick={async () => {
              const env = await runAssistCompanionFamiliarScaleLockDirector(assistInput);
              const line = env.report.readyCompanionGuardLine || buildLocalCompanionFamiliarScaleLockReport(assistInput).readyCompanionGuardLine;
              onApplyScript(scriptInput.trim() ? `${scriptInput.trim()}\n${line}` : line);
            }}
            className={cn("inline-flex min-h-11 items-center rounded-lg border border-line bg-card px-3 py-2 text-xs font-semibold text-fg-2 hover:bg-raised [word-break:keep-all]", STUDIO_EASE, STUDIO_FOCUS_RING)}
          >
            소환수·신수 체구/뿔 잠금
          </button>
          <button
            type="button"
            data-testid="wave15-interior-geography-btn"
            onClick={async () => {
              const env = await runAssistInteriorRoomGeographyLockDirector(assistInput);
              const line = env.report.readyRoomGeographyGuardLine || buildLocalInteriorRoomGeographyLockReport(assistInput).readyRoomGeographyGuardLine;
              onApplyScript(scriptInput.trim() ? `${scriptInput.trim()}\n${line}` : line);
            }}
            className={cn("inline-flex min-h-11 items-center rounded-lg border border-line bg-card px-3 py-2 text-xs font-semibold text-fg-2 hover:bg-raised [word-break:keep-all]", STUDIO_EASE, STUDIO_FOCUS_RING)}
          >
            실내 평면도·문 경첩 잠금
          </button>
          <button
            type="button"
            data-testid="wave15-silent-beat-rhythm-btn"
            onClick={async () => {
              const env = await runAssistScrollPaceSilentBeatRhythmDirector(assistInput);
              const line = env.report.readySilentBeatGuardLine || buildLocalScrollPaceSilentBeatRhythmReport(assistInput).readySilentBeatGuardLine;
              onApplyScript(scriptInput.trim() ? `${scriptInput.trim()}\n${line}` : line);
            }}
            className={cn("inline-flex min-h-11 items-center rounded-lg border border-line bg-card px-3 py-2 text-xs font-semibold text-fg-2 hover:bg-raised [word-break:keep-all]", STUDIO_EASE, STUDIO_FOCUS_RING)}
          >
            무대사 여운 픽셀 호흡
          </button>
          <button
            type="button"
            data-testid="wave15-sss-tear-specular-btn"
            onClick={async () => {
              const env = await runAssistSubsurfaceScatteringTearSpecularLockDirector(assistInput);
              const line = env.report.readySssTearGuardLine || buildLocalSubsurfaceScatteringTearSpecularLockReport(assistInput).readySssTearGuardLine;
              onApplyScript(scriptInput.trim() ? `${scriptInput.trim()}\n${line}` : line);
            }}
            className={cn("inline-flex min-h-11 items-center rounded-lg border border-line bg-card px-3 py-2 text-xs font-semibold text-fg-2 hover:bg-raised [word-break:keep-all]", STUDIO_EASE, STUDIO_FOCUS_RING)}
          >
            역광 피하산란(SSS)·눈물 굴절
          </button>
        </div>
      </div>

      <StudioWebtoonEpisodicDoctorPanel
        assistInput={assistInput}
        onAppendDirectionLine={(line) => {
          const nextScript = scriptInput.trim() ? `${scriptInput.trim()}\n${line}` : line;
          onApplyScript(nextScript);
        }}
      />

      <StudioCompetitorFullSuitePanel
        assistInput={assistInput}
        onAppendDirectionLine={(line) => {
          const nextScript = scriptInput.trim() ? `${scriptInput.trim()}\n${line}` : line;
          onApplyScript(nextScript);
        }}
      />
    </div>
  );
}
