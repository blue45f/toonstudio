import { useMemo, useState } from "react";
import {
  ArrowLeftRight, Gem, Lock, ShieldCheck, SlidersHorizontal, Swords, Timer, Unlock,
} from "lucide-react";

import {
  BRUSH_LAB_MEASUREMENT_PENDING_TAG,
  CHARACTER_LAB_MEASUREMENT_PENDING_TAG,
  useCrossLabsMeasuredTelemetry,
} from "../character-platform/sculpt-workspace/character-lab-cross-labs-telemetry";
import { buildCrossLabsEnvelopeFromBg3dInputs } from "../editorial-remix/pacing/cross-labs-telemetry-adapter";
import type { FreshIdeasThreeCutStoryboardPacket } from "../editorial-remix/storyboard/cut-seed-packet";
import { buildBg3dEpisodeTelemetrySource } from "../editorial-remix/pacing/host-episode-telemetry";
import { StudioFreshIdeasV2WorkbenchCard } from "../editorial-remix/EditorialRemixWorkbenchCard";
import { publishStoryboardPacketForPoser } from "../scene-3d/studio-poser-5lens-staging-bridge";
import { StudioBg3dCrossLabsDraftsDisclosure } from "./StudioBg3dCrossLabsDraftsDisclosure";
import { StudioBg3dDirectorLiveApplyBar } from "./StudioBg3dDirectorLiveApplyBar";
import { StudioBg3dSharedDatumProofingCard } from "./StudioBg3dSharedDatumProofingCard";
import { StudioBg3dStoryboardArchetypeBridgeBar } from "./StudioBg3dStoryboardArchetypeBridgeBar";
import { StudioBg3dVerifyAiPreflightCards } from "./StudioBg3dVerifyAiPreflightCards";
import type { BlenderSceneVerifyAiReport, FreshIdeaLensId, FreshIdeaLensRemix } from "./studio-bg3d-five-lens-verify-ai";
import type { MultiPassToonPsdExportPlan, RightsBomCommercialAuditResult, ToonRenderQualityTier, VerifyAiAutoRemediationPlan } from "./studio-bg3d-multipass-rights-remediation";
import type { StudioBg3dProSuiteRuntimeValue } from "./studio-bg3d-suite-runtime-context";
import type { StudioBg3dCameraSettings } from "./studio-bg3d-scene-document-types";
import type { BlenderLiveSceneSyncBridge, BlenderSceneIsolationGuardReport, VerticalScrollCutPacingPlan } from "./studio-bg3d-scroll-pacing-live-sync";
import type { CrossGenreDatumGenreId, DarkroomProofingState, GenreCutDensityRejectionRoiResult } from "./studio-bg3d-shared-datum-proofing";
import type { GenreLockGuardrailEvaluation, GenreLockModeId, VerifyAiPreflightGateReport, WebtoonCutArchetypeId } from "./studio-bg3d-shot-continuity-linked-ink";
import { evaluateCrossLabsUnifiedProductionBridge } from "./studio-cross-labs-production-bridge";

export type BlenderGenrePlaybookBundleId = "rofan-salon" | "action-fantasy";

const MOTION_PRESS =
  "transition-[background-color,border-color,color,opacity,transform] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none";

const GENRE_LOCK_OPTIONS: readonly {
  readonly id: GenreLockModeId;
  readonly labelKo: string;
}[] = Object.freeze([
  { id: "unlocked", labelKo: "락인 해제" },
  { id: "rofan-salon-lock", labelKo: "로판 1.35px 락인" },
  { id: "action-impact-lock", labelKo: "액션 2.8px 락인" },
]);

export interface StudioBg3dCrossLabsLiveTelemetry {
  readonly lightingContrastRatio: number;
  readonly freestyleAverageThicknessPx: number;
  readonly characterOverallScore100?: number;
  readonly characterTurnaroundScore100?: number;
  readonly characterFaceSdfScore100?: number;
  readonly characterOutlineWidthMm?: number;
  readonly brushOverallScore100?: number;
  readonly brushTaperSharpness100?: number;
  readonly brushAverageStrokePx?: number;
  readonly brushPresetNameKo?: string;
}

export interface StudioBg3dFiveLensVerifyAiSectionProps {
  readonly disabled?: boolean;
  readonly verifyAiReport: BlenderSceneVerifyAiReport;
  readonly activeLensRemix: FreshIdeaLensRemix;
  readonly preflightReport: VerifyAiPreflightGateReport;
  readonly selectedArchetypeId: WebtoonCutArchetypeId;
  readonly artisticOverride: boolean;
  readonly renderQualityTier: ToonRenderQualityTier;
  readonly multiPassPlan: MultiPassToonPsdExportPlan;
  readonly rightsBomAudit: RightsBomCommercialAuditResult;
  readonly autoRemediationPlan: VerifyAiAutoRemediationPlan;
  readonly remediationAppliedCount: number;
  readonly scrollPacingPlan: VerticalScrollCutPacingPlan;
  readonly liveSyncBridge: BlenderLiveSceneSyncBridge;
  readonly genreLockReport: GenreLockGuardrailEvaluation;
  readonly sceneIsolationReport: BlenderSceneIsolationGuardReport;
  readonly crossLabsLiveTelemetry?: StudioBg3dCrossLabsLiveTelemetry;
  readonly proSuiteRuntime?: StudioBg3dProSuiteRuntimeValue | null;
  readonly bg3dAdoptionRatioPct: number;
  readonly avgRevisionsPerEpisode: number;
  readonly lookDevGateConfirmed: boolean;
  readonly selectedDatumGenreId: CrossGenreDatumGenreId;
  readonly rejectionRoiReport: GenreCutDensityRejectionRoiResult;
  readonly darkroomProofingState: DarkroomProofingState;
  readonly onSelectDatumGenreId: (genreId: CrossGenreDatumGenreId) => void;
  readonly onToggleDarkroomProofing: (enabled: boolean) => void;
  readonly onChangeGenreLockMode: (mode: GenreLockModeId) => void;
  readonly onChangeBg3dAdoptionRatioPct: (pct: number) => void;
  readonly onChangeAvgRevisionsPerEpisode: (count: number) => void;
  readonly onSelectLensId: (lensId: FreshIdeaLensId) => void;
  readonly onSelectArchetypeId: (archetypeId: WebtoonCutArchetypeId) => void;
  readonly onToggleArtisticOverride: (enabled: boolean) => void;
  readonly onSelectRenderQualityTier: (tier: ToonRenderQualityTier) => void;
  readonly onApplyAutoRemediation: () => void;
  readonly onApplyArchetypePreset?: (archetypeId: WebtoonCutArchetypeId) => void;
  readonly onRunGenrePlaybook?: (bundleId: BlenderGenrePlaybookBundleId) => void;
  readonly onSelectFreshIdeaLens?: (lensId: FreshIdeaLensId, pitchKo: string) => void;
  readonly onVerifyAiGate?: (overallScore: number, passed: boolean) => void;
  readonly onApplySceneCamera?: (camera: StudioBg3dCameraSettings, labelKo: string) => void;
  readonly onSyncSceneLineArt?: (enabled: boolean, summaryKo: string) => void;
  readonly onStatusChange?: (summaryKo: string) => void;
}

export function StudioBg3dFiveLensVerifyAiSection({
  disabled = false,
  verifyAiReport,
  activeLensRemix,
  preflightReport,
  selectedArchetypeId,
  artisticOverride,
  renderQualityTier,
  multiPassPlan,
  rightsBomAudit,
  autoRemediationPlan,
  remediationAppliedCount,
  scrollPacingPlan,
  liveSyncBridge,
  genreLockReport,
  sceneIsolationReport,
  crossLabsLiveTelemetry,
  proSuiteRuntime,
  bg3dAdoptionRatioPct,
  avgRevisionsPerEpisode,
  lookDevGateConfirmed,
  selectedDatumGenreId,
  rejectionRoiReport,
  darkroomProofingState,
  onSelectDatumGenreId,
  onToggleDarkroomProofing,
  onChangeGenreLockMode,
  onChangeBg3dAdoptionRatioPct,
  onChangeAvgRevisionsPerEpisode,
  onSelectLensId,
  onSelectArchetypeId,
  onToggleArtisticOverride,
  onSelectRenderQualityTier,
  onApplyAutoRemediation,
  onApplyArchetypePreset,
  onRunGenrePlaybook,
  onSelectFreshIdeaLens,
  onVerifyAiGate,
  onApplySceneCamera,
  onSyncSceneLineArt,
  onStatusChange,
}: StudioBg3dFiveLensVerifyAiSectionProps) {
  const [latestStoryboardPacket, setLatestStoryboardPacket] =
    useState<FreshIdeasThreeCutStoryboardPacket | null>(null);
  const measuredTelemetry = useCrossLabsMeasuredTelemetry();

  const resolvedCharacterMetrics = useMemo(() => {
    const overall =
      crossLabsLiveTelemetry?.characterOverallScore100 ??
      measuredTelemetry.characterLab?.overallScore100 ??
      null;
    const turnaround =
      crossLabsLiveTelemetry?.characterTurnaroundScore100 ??
      measuredTelemetry.characterLab?.turnaroundScore100 ??
      null;
    const faceSdf =
      crossLabsLiveTelemetry?.characterFaceSdfScore100 ??
      measuredTelemetry.characterLab?.faceSdfScore100 ??
      null;
    const outlineWidthMm =
      crossLabsLiveTelemetry?.characterOutlineWidthMm ??
      measuredTelemetry.characterLab?.outlineWidthMm ??
      null;
    if (
      overall === null ||
      turnaround === null ||
      faceSdf === null ||
      outlineWidthMm === null
    ) {
      return null;
    }
    return Object.freeze({
      overallScore100: overall,
      turnaroundScore100: turnaround,
      faceSdfScore100: faceSdf,
      outlineWidthMm,
      shaderMode: measuredTelemetry.characterLab?.shaderMode ?? "toon",
    });
  }, [crossLabsLiveTelemetry, measuredTelemetry.characterLab]);

  const resolvedBrushMetrics = useMemo(() => {
    const overall =
      crossLabsLiveTelemetry?.brushOverallScore100 ??
      measuredTelemetry.brushLab?.overallScore100 ??
      null;
    const taper =
      crossLabsLiveTelemetry?.brushTaperSharpness100 ??
      measuredTelemetry.brushLab?.taperSharpness100 ??
      null;
    const averageStrokePx =
      crossLabsLiveTelemetry?.brushAverageStrokePx ??
      measuredTelemetry.brushLab?.averageStrokePx ??
      null;
    const linkedInkStability100 =
      measuredTelemetry.brushLab?.linkedInkStability100 ??
      preflightReport.linkedInkBridge.bridgeReliabilityIndex;
    const presetNameKo =
      crossLabsLiveTelemetry?.brushPresetNameKo ??
      measuredTelemetry.brushLab?.presetNameKo ??
      (genreLockReport.lockMode === "action-impact-lock"
        ? "2.8px G펜 락인"
        : "1.35px 세공 펜");

    if (overall === null || taper === null || averageStrokePx === null) {
      return null;
    }
    return Object.freeze({
      overallScore100: overall,
      taperSharpness100: taper,
      averageStrokePx,
      linkedInkStability100,
      presetNameKo,
    });
  }, [
    crossLabsLiveTelemetry,
    measuredTelemetry.brushLab,
    preflightReport.linkedInkBridge.bridgeReliabilityIndex,
    genreLockReport.lockMode,
  ]);

  const episodeTitleKo =
    verifyAiReport.remixHeaderKo.replace(/^[^:]+:\s*/, "").split(" · ")[0] ??
    "웹툰 3D 연출";

  const crossLabsReport = useMemo(() => {
    if (!resolvedCharacterMetrics || !resolvedBrushMetrics) return null;
    if (!crossLabsLiveTelemetry) return null;
    return evaluateCrossLabsUnifiedProductionBridge({
      bg3dOverallScore100: verifyAiReport.evaluation.overallScore,
      bg3dPreflightScore100: preflightReport.totalGateScore,
      bg3dContrastRatio: crossLabsLiveTelemetry.lightingContrastRatio,
      bg3dSafeZoneScore100: scrollPacingPlan.speechBubbleSafeZoneScore,
      characterOverallScore100: resolvedCharacterMetrics.overallScore100,
      characterTurnaroundScore100: resolvedCharacterMetrics.turnaroundScore100,
      characterFaceSdfScore100: resolvedCharacterMetrics.faceSdfScore100,
      characterOutlineWidthMm: resolvedCharacterMetrics.outlineWidthMm,
      brushOverallScore100: resolvedBrushMetrics.overallScore100,
      brushTaperSharpness100: resolvedBrushMetrics.taperSharpness100,
      brushLinkedInkStability100: resolvedBrushMetrics.linkedInkStability100,
      brushAverageStrokePx: resolvedBrushMetrics.averageStrokePx,
      rightsBomScore100: rightsBomAudit.commercialPublishAllowed ? 100 : 0,
      autoCalibrateStrokeRatio: true,
    });
  }, [
    resolvedCharacterMetrics,
    resolvedBrushMetrics,
    crossLabsLiveTelemetry,
    verifyAiReport.evaluation.overallScore,
    preflightReport.totalGateScore,
    scrollPacingPlan.speechBubbleSafeZoneScore,
    rightsBomAudit.commercialPublishAllowed,
  ]);

  const crossLabsEnvelope = useMemo(() => {
    if (!resolvedCharacterMetrics || !resolvedBrushMetrics || !crossLabsLiveTelemetry) {
      return undefined;
    }
    return buildCrossLabsEnvelopeFromBg3dInputs({
      episodeTitleKo,
      bg3dOverallScore100: verifyAiReport.evaluation.overallScore,
      weeklyHoursSaved: verifyAiReport.weeklyEpisodeRoi.totalWeeklyHoursSaved,
      contrastRatio: crossLabsLiveTelemetry.lightingContrastRatio,
      lineThicknessPx: crossLabsLiveTelemetry.freestyleAverageThicknessPx,
      brushOverallScore100: resolvedBrushMetrics.overallScore100,
      taperSharpness100: resolvedBrushMetrics.taperSharpness100,
      averageStrokePx: resolvedBrushMetrics.averageStrokePx,
      presetNameKo: resolvedBrushMetrics.presetNameKo,
      characterOverallScore100: resolvedCharacterMetrics.overallScore100,
      turnaroundScore100: resolvedCharacterMetrics.turnaroundScore100,
      faceSdfScore100: resolvedCharacterMetrics.faceSdfScore100,
      outlineWidthMm: resolvedCharacterMetrics.outlineWidthMm,
    });
  }, [
    resolvedCharacterMetrics,
    resolvedBrushMetrics,
    crossLabsLiveTelemetry,
    episodeTitleKo,
    verifyAiReport.evaluation.overallScore,
    verifyAiReport.weeklyEpisodeRoi.totalWeeklyHoursSaved,
  ]);

  const characterStatusSummaryKo = resolvedCharacterMetrics
    ? `캐릭터 작업실 실측(${resolvedCharacterMetrics.shaderMode} · ${resolvedCharacterMetrics.outlineWidthMm}mm · ${resolvedCharacterMetrics.overallScore100}점)`
    : measuredTelemetry.characterLab
      ? `캐릭터 작업실 부분 연결(${measuredTelemetry.characterLab.shaderMode} · ${measuredTelemetry.characterLab.outlineWidthMm}mm) · ${CHARACTER_LAB_MEASUREMENT_PENDING_TAG}`
      : CHARACTER_LAB_MEASUREMENT_PENDING_TAG;
  const brushStatusSummaryKo = resolvedBrushMetrics
    ? `브러시 랩 실측(${resolvedBrushMetrics.presetNameKo} · ${resolvedBrushMetrics.averageStrokePx}px · ${resolvedBrushMetrics.overallScore100}점)`
    : BRUSH_LAB_MEASUREMENT_PENDING_TAG;

  const lookDevSteps: readonly {
    readonly id: string;
    readonly stepLabelKo: string;
    readonly detailKo: string;
    readonly ready: boolean;
  }[] = [
    {
      id: "step-genre-lock",
      stepLabelKo: "1. 장르 베이스 선언",
      detailKo: genreLockReport.lockMode === "unlocked" ? "자유 모드" : "장르 락인 활성",
      ready: genreLockReport.isCompliant,
    },
    {
      id: "step-cc0-kit",
      stepLabelKo: "2. CC0 기준선 키트(V16~V19)",
      detailKo: "2.4m·1.1m·0.74m 동기화",
      ready: rightsBomAudit.commercialPublishAllowed,
    },
    {
      id: "step-weekly-roi",
      stepLabelKo: "3. 주간 70컷 ROI·안전영역",
      detailKo: `-${verifyAiReport.weeklyEpisodeRoi.totalWeeklyHoursSaved}h · B_SZ ${scrollPacingPlan.speechBubbleSafeZoneScore}`,
      ready: scrollPacingPlan.speechBubbleSafeZoneScore >= 85,
    },
    {
      id: "step-hard-gate",
      stepLabelKo: "4. Verify AI 하드 게이트",
      detailKo: lookDevGateConfirmed ? "확정 완료" : "검증 대기",
      ready: preflightReport.hardGatePassed && verifyAiReport.evaluation.passed,
    },
  ];

  const handleStoryboardPacketCreated = (packet: FreshIdeasThreeCutStoryboardPacket) => {
    setLatestStoryboardPacket(packet);
    publishStoryboardPacketForPoser(packet);
  };

  return (
    <section
      data-testid="bg3d-blender-fresh-ideas-verify-ai-section"
      className="flex flex-col gap-3 rounded-2xl border border-line bg-panel p-3 text-xs text-fg [word-break:keep-all]"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="inline-flex items-center gap-2 text-sm font-semibold text-fg">
          <ShieldCheck size={16} strokeWidth={1.5} className="shrink-0 text-fg-2" aria-hidden />
          <span>5B. 연출 아이디어 리믹스 · 주간 팀 ROI · Verify AI 품질 게이트</span>
        </span>
        <span
          data-testid="bg3d-blender-verify-ai-badge"
          className="inline-flex items-center gap-1.5 rounded-md border border-line bg-raised px-2.5 py-1 font-mono text-xs font-medium tabular-nums text-fg"
        >
          <span className="size-2 rounded-full bg-good" aria-hidden />
          {verifyAiReport.summaryBadgeKo}
        </span>
      </div>

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <div className="rounded-xl border border-line bg-card p-3">
          <span className="block text-xs text-fg-3">Verify AI 종합 점수</span>
          <span className="mt-1 block font-mono text-xl font-medium leading-none tabular-nums text-fg">
            {verifyAiReport.evaluation.overallScore}
          </span>
          <span className="mt-1 block font-mono text-xs tabular-nums text-fg-3">
            기준 82.0점 이상 · {verifyAiReport.evaluation.passed ? "통과" : "점검"}
          </span>
        </div>

        <div className="rounded-xl border border-line bg-card p-3">
          <span className="block text-xs text-fg-3">주간 70컷 절약 시간</span>
          <span className="mt-1 block font-mono text-xl font-medium leading-none tabular-nums text-fg">
            {verifyAiReport.weeklyEpisodeRoi.totalWeeklyHoursSaved}h
          </span>
          <span className="mt-1 block font-mono text-xs tabular-nums text-fg-3">
            주당 {verifyAiReport.weeklyEpisodeRoi.equivalentWorkdaysSaved}인일 확보
          </span>
        </div>

        <div className="rounded-xl border border-line bg-card p-3">
          <span className="block text-xs text-fg-3">Linked Ink 정합도 (BRI)</span>
          <span className="mt-1 block font-mono text-xl font-medium leading-none tabular-nums text-fg">
            {preflightReport.linkedInkBridge.bridgeReliabilityIndex}
          </span>
          <span className="mt-1 block font-mono text-xs tabular-nums text-fg-3">
            follow-3d 가필 보존
          </span>
        </div>

        <div className="rounded-xl border border-line bg-card p-3">
          <span className="block text-xs text-fg-3">라이브 블렌더 씬 격리</span>
          <span className="mt-1 inline-flex items-center gap-1.5 font-mono text-xl font-medium leading-none tabular-nums text-fg">
            <span className="size-2 rounded-full bg-good" aria-hidden />
            SHA-256
          </span>
          <span
            data-testid="bg3d-blender-scene-isolation-badge"
            className="mt-1 block truncate font-mono text-xs tabular-nums text-fg-3"
            title={sceneIsolationReport.summaryKo}
          >
            {sceneIsolationReport.summaryKo}
          </span>
        </div>
      </div>

      <div
        data-testid="bg3d-blender-genre-playbook-bar"
        className="grid grid-cols-1 gap-3 rounded-xl border border-line bg-card p-3 lg:grid-cols-12"
      >
        <div className="flex items-center gap-2 lg:col-span-5">
          <img
            src="/studio-assets/blender-episode-handoff-v18/thumbnails/webtoon-raid-return-relic-portal-gate-v18.png"
            alt="던전 귀환 아치 게이트 V18"
            loading="lazy"
            width={56}
            height={56}
            className="size-14 shrink-0 rounded-lg bg-panel object-cover"
          />
          <ArrowLeftRight size={16} strokeWidth={1.5} className="shrink-0 text-fg-3" aria-hidden />
          <img
            src="/studio-assets/blender-episode-handoff-v18/thumbnails/webtoon-imperial-banquet-alcove-arch-v18.png"
            alt="황궁 연회장 테라스 알코브 아치 V18"
            loading="lazy"
            width={56}
            height={56}
            className="size-14 shrink-0 rounded-lg bg-panel object-cover"
          />
          <div className="min-w-0 flex-1">
            <span className="block truncate text-xs font-medium text-fg">
              회차 내 듀얼 장르 전환 브리지 (2.4m 개구부 일치)
            </span>
            <span
              data-testid="bg3d-blender-cycle-time-benchmark"
              className="mt-0.5 block font-mono text-xs tabular-nums text-fg-3"
            >
              {verifyAiReport.cycleTimeBenchmark.summaryKo}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2 lg:col-span-7">
          <button
            type="button"
            disabled={disabled}
            data-testid="bg3d-blender-playbook-rofan-salon-btn"
            onClick={() => onRunGenrePlaybook?.("rofan-salon")}
            className={`inline-flex min-h-11 items-center gap-2 rounded-lg border border-accent bg-raised px-3 py-1.5 text-xs font-medium text-fg hover:bg-panel ${MOTION_PRESS}`}
          >
            <Gem size={16} strokeWidth={1.5} className="shrink-0 text-fg-2" aria-hidden />
            <span>로판 살롱 4단계 원클릭 (3200K, 프리즘, 1.35px)</span>
          </button>
          <button
            type="button"
            disabled={disabled}
            data-testid="bg3d-blender-playbook-action-gpen-btn"
            onClick={() => onRunGenrePlaybook?.("action-fantasy")}
            className={`inline-flex min-h-11 items-center gap-2 rounded-lg border border-line bg-panel px-3 py-1.5 text-xs font-medium text-fg-2 hover:bg-raised ${MOTION_PRESS}`}
          >
            <Swords size={16} strokeWidth={1.5} className="shrink-0 text-fg-3" aria-hidden />
            <span>액션 전투 세트 (심연 역광, 판금, 2.8px G펜)</span>
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-2 lg:grid-cols-2">
        <div
          data-testid="bg3d-blender-genre-lock-bar"
          className="flex flex-col justify-between gap-2 rounded-xl border border-line bg-card p-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-2 text-xs font-medium text-fg">
              {genreLockReport.lockMode === "unlocked" ? (
                <Unlock size={16} strokeWidth={1.5} className="shrink-0 text-fg-3" aria-hidden />
              ) : (
                <Lock size={16} strokeWidth={1.5} className="shrink-0 text-fg-2" aria-hidden />
              )}
              <span>장르 락인 가드레일 (선굵기·색온도 이탈 방지)</span>
            </span>
            <div className="flex flex-wrap gap-1">
              {GENRE_LOCK_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  disabled={disabled}
                  data-testid={`bg3d-blender-genre-lock-${opt.id}`}
                  onClick={() => onChangeGenreLockMode(opt.id)}
                  className={`min-h-11 rounded-lg border px-2.5 py-1 text-xs font-medium ${
                    genreLockReport.lockMode === opt.id
                      ? "border-accent bg-raised text-fg"
                      : "border-line bg-panel text-fg-3 hover:bg-raised"
                  } ${MOTION_PRESS}`}
                >
                  {opt.labelKo}
                </button>
              ))}
            </div>
          </div>
          <p
            data-testid="bg3d-blender-genre-lock-status"
            className="inline-flex items-center gap-2 font-mono text-xs tabular-nums text-fg-2"
          >
            <span
              className={`size-2 shrink-0 rounded-full ${
                genreLockReport.isCompliant ? "bg-good" : "bg-bad"
              }`}
              aria-hidden
            />
            <span>{genreLockReport.summaryKo}</span>
          </p>
        </div>

        <div
          data-testid="bg3d-blender-weekly-roi-panel"
          className="flex flex-col justify-between gap-2 rounded-xl border border-line bg-card p-3"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-2 text-xs font-medium text-fg">
              <Timer size={16} strokeWidth={1.5} className="shrink-0 text-fg-2" aria-hidden />
              <span>주간 70컷 연재 팀 ROI 시뮬레이터</span>
            </span>
            <span
              data-testid="bg3d-blender-weekly-roi-readout"
              className="font-mono text-xs tabular-nums text-fg-2"
            >
              {verifyAiReport.weeklyEpisodeRoi.summaryKo}
            </span>
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <label className="flex min-h-11 items-center justify-between gap-2 rounded-lg border border-line bg-panel px-2.5 py-1.5 text-xs">
              <span className="tabular-nums text-fg-2">3D 활용 비중: {bg3dAdoptionRatioPct}%</span>
              <input
                type="range"
                min={15}
                max={90}
                step={5}
                disabled={disabled}
                aria-label="주간 70컷 중 3D 활용 비중 퍼센트"
                data-testid="bg3d-blender-roi-adoption-slider"
                value={bg3dAdoptionRatioPct}
                onChange={(e) => onChangeBg3dAdoptionRatioPct(Number(e.target.value))}
                className="w-24 accent-accent"
              />
            </label>
            <label className="flex min-h-11 items-center justify-between gap-2 rounded-lg border border-line bg-panel px-2.5 py-1.5 text-xs">
              <span className="tabular-nums text-fg-2">회차당 수정: {avgRevisionsPerEpisode}회</span>
              <input
                type="range"
                min={1}
                max={15}
                step={1}
                disabled={disabled}
                aria-label="회차당 평균 콘티 수정 횟수"
                data-testid="bg3d-blender-roi-revisions-slider"
                value={avgRevisionsPerEpisode}
                onChange={(e) => onChangeAvgRevisionsPerEpisode(Number(e.target.value))}
                className="w-24 accent-accent"
              />
            </label>
          </div>
        </div>
      </div>

      <div
        data-testid="bg3d-blender-lookdev-checklist"
        className="grid grid-cols-2 gap-2 sm:grid-cols-4"
      >
        {lookDevSteps.map((step) => (
          <div
            key={step.id}
            className="flex items-center justify-between gap-2 rounded-lg border border-line bg-card px-3 py-2"
          >
            <div className="min-w-0">
              <span className="block truncate text-xs font-medium text-fg">{step.stepLabelKo}</span>
              <span className="block truncate font-mono text-xs tabular-nums text-fg-3">
                {step.detailKo}
              </span>
            </div>
            <span
              className={`size-2 shrink-0 rounded-full ${step.ready ? "bg-good" : "bg-bad"}`}
              aria-hidden
            />
          </div>
        ))}
      </div>

      <StudioBg3dSharedDatumProofingCard
        disabled={disabled}
        selectedDatumGenreId={selectedDatumGenreId}
        rejectionRoiReport={rejectionRoiReport}
        darkroomProofingState={darkroomProofingState}
        onSelectDatumGenreId={onSelectDatumGenreId}
        onToggleDarkroomProofing={onToggleDarkroomProofing}
      />

      <StudioFreshIdeasV2WorkbenchCard
        sourceTitle={episodeTitleKo}
        sourceSummaryKo={activeLensRemix.angleKo}
        sourceMetricsSummaryKo={`${verifyAiReport.cycleTimeBenchmark.summaryKo} · ${verifyAiReport.weeklyEpisodeRoi.summaryKo}`}
        episodeTelemetrySource={buildBg3dEpisodeTelemetrySource({
          episodeTitleKo,
          activeRemixAngleKo: activeLensRemix.angleKo,
          actionableStepsKo: activeLensRemix.actionableStepsKo,
          bg3dAdoptionRatioPct,
          safeZoneScore100: scrollPacingPlan.speechBubbleSafeZoneScore,
        })}
        crossLabsEnvelope={crossLabsEnvelope}
        disabled={disabled}
        onCreateStoryboardSeedPacket={handleStoryboardPacketCreated}
        onStatusChange={onStatusChange}
      />

      <StudioBg3dStoryboardArchetypeBridgeBar
        disabled={disabled}
        packet={latestStoryboardPacket}
        lockMode={genreLockReport.lockMode}
        proSuiteRuntime={proSuiteRuntime}
        onSelectArchetypeId={onSelectArchetypeId}
        onApplyArchetypePreset={onApplyArchetypePreset}
        onStatusChange={onStatusChange}
      />

      <StudioBg3dDirectorLiveApplyBar
        disabled={disabled}
        lensId={activeLensRemix.id}
        archetypeId={selectedArchetypeId}
        cameraShotCode={latestStoryboardPacket?.cuts[0]?.cameraShotCode ?? null}
        proSuiteRuntime={proSuiteRuntime}
        onApplySceneCamera={onApplySceneCamera}
        onSyncSceneLineArt={onSyncSceneLineArt}
        onStatusChange={onStatusChange}
      />

      <StudioBg3dCrossLabsDraftsDisclosure
        disabled={disabled}
        verifyAiReport={verifyAiReport}
        activeLensRemix={activeLensRemix}
        crossLabsReport={crossLabsReport}
        characterLabMeasured={Boolean(resolvedCharacterMetrics)}
        brushLabMeasured={Boolean(resolvedBrushMetrics)}
        onSelectLensId={onSelectLensId}
        onSelectFreshIdeaLens={onSelectFreshIdeaLens}
        onStatusChange={onStatusChange}
      />

      <StudioBg3dVerifyAiPreflightCards
        disabled={disabled}
        preflightReport={preflightReport}
        selectedArchetypeId={selectedArchetypeId}
        artisticOverride={artisticOverride}
        renderQualityTier={renderQualityTier}
        multiPassPlan={multiPassPlan}
        rightsBomAudit={rightsBomAudit}
        autoRemediationPlan={autoRemediationPlan}
        remediationAppliedCount={remediationAppliedCount}
        scrollPacingPlan={scrollPacingPlan}
        liveSyncBridge={liveSyncBridge}
        crossLabsReport={crossLabsReport}
        characterStatusSummaryKo={characterStatusSummaryKo}
        brushStatusSummaryKo={brushStatusSummaryKo}
        onSelectArchetypeId={onSelectArchetypeId}
        onToggleArtisticOverride={onToggleArtisticOverride}
        onSelectRenderQualityTier={onSelectRenderQualityTier}
        onApplyAutoRemediation={onApplyAutoRemediation}
        onApplyArchetypePreset={onApplyArchetypePreset}
        onStatusChange={onStatusChange}
      />

      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-card px-3 py-2 text-xs">
        <span
          data-testid="bg3d-blender-verify-ai-dimensions"
          className="font-mono tabular-nums text-fg-2"
        >
          캐릭터 정합성 {verifyAiReport.evaluation.dimensionScores.characterIdentity} · 스타일 일관성{" "}
          {verifyAiReport.evaluation.dimensionScores.styleConsistency} · 가독성{" "}
          {verifyAiReport.evaluation.dimensionScores.compositionReadability} · 편집성{" "}
          {verifyAiReport.evaluation.dimensionScores.editability} · 저작권·출처{" "}
          {verifyAiReport.evaluation.dimensionScores.rightsAndProvenance}
        </span>
        <button
          type="button"
          disabled={disabled}
          data-testid="bg3d-blender-verify-ai-run-btn"
          onClick={() => {
            const crossLabsGateOk = crossLabsReport
              ? crossLabsReport.coherence.releaseGatePassed
              : true;
            onVerifyAiGate?.(
              verifyAiReport.evaluation.overallScore,
              verifyAiReport.evaluation.passed &&
                preflightReport.hardGatePassed &&
                rightsBomAudit.commercialPublishAllowed &&
                crossLabsGateOk,
            );
            onStatusChange?.(
              crossLabsReport
                ? `${verifyAiReport.summaryBadgeKo} · ${crossLabsReport.summaryBadgeKo}`
                : `${verifyAiReport.summaryBadgeKo} · Cross-Labs 실측 대기`,
            );
          }}
          className={`inline-flex min-h-11 items-center gap-2 rounded-lg bg-fg px-3.5 py-1.5 text-xs font-medium text-canvas hover:opacity-90 ${MOTION_PRESS}`}
        >
          <SlidersHorizontal size={16} strokeWidth={1.5} className="shrink-0" aria-hidden />
          <span>Verify AI 품질 게이트 검증 확정</span>
        </button>
      </div>
    </section>
  );
}
