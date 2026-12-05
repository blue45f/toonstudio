import { Flame, SlidersHorizontal } from "lucide-react";
import { useMemo, useState } from "react";

import {
  BLENDER_FANTASY_LIGHTING_RIG_PRESETS,
  evaluateBlenderFantasyLightingRig,
  kelvinToLinearRgb,
  rgbNormalizedToHex,
  type BlenderFantasyLightingRigPreset,
} from "../scene-3d/studio-3d-blender-eevee-lighting-rig";
import {
  BLENDER_FANTASY_CROWD_PRESETS,
  BLENDER_FANTASY_MONSTER_PRESETS,
  BLENDER_FANTASY_WEAPON_PRESETS,
  simulateBlenderGeometryNodesBoidCrowd,
  solveBlenderItascMultiLimbMonsterIk,
  solveBlenderWeaponConstraintRig,
  type BlenderFantasyCrowdPreset,
  type BlenderFantasyMonsterPreset,
  type BlenderFantasyWeaponPreset,
  type BlenderMonsterPoseMode,
  type BlenderWeaponSocketSlot,
} from "../scene-3d/studio-3d-blender-fantasy-weapon-monster-crowd";
import type { BgPrimitive } from "../studio-background-3d-metadata";
import {
  BLENDER_FREESTYLE_INK_PRESETS,
  BLENDER_NPR_SHADER_PRESETS,
  DEFAULT_FREESTYLE_SAMPLE_EDGES,
  evaluateBlenderNprShaderTree,
  evaluateFreestyleViewMapStrokes,
  type BlenderFreestyleInkPreset,
  type BlenderNprShaderPreset,
} from "../scene-3d/studio-3d-blender-npr-shader-freestyle";
import { StudioBg3dArticulatedIkBridgeCard } from "./StudioBg3dArticulatedIkBridgeCard";
import {
  evaluateArticulatedPropAndIkSocketBridge,
  type ArticulatedV20PropId,
} from "./studio-bg3d-articulated-ik-bridge";
import { buildBlenderPresetScenePrimitives } from "./studio-bg3d-blender-full-engine";
import { StudioBg3dBlenderFullSections } from "./StudioBg3dBlenderFullSections";
import { StudioBg3dFantasyRigsSection } from "./StudioBg3dFantasyRigsSection";
import {
  evaluateBlenderSceneWithVerifyAi,
  type FreshIdeaLensId,
} from "./studio-bg3d-fresh-ideas-verify-ai";
import { StudioBg3dFreshIdeasVerifyAiSection } from "./StudioBg3dFreshIdeasVerifyAiSection";
import {
  applyVerifyAiAutoRemediation,
  buildVerifyAiAutoRemediationPlan,
  evaluateMultiPassToonPsdExportPlan,
  evaluateRightsBomCommercialReadiness,
  type ToonRenderQualityTier,
} from "./studio-bg3d-multipass-rights-remediation";
import type { StudioBg3dProSuiteRuntimeValue } from "./studio-bg3d-pro-suite-runtime-context";
import type { StudioBg3dCameraSettings } from "./studio-bg3d-scene-document-types";
import {
  buildBlenderLiveSceneSyncBridge,
  evaluateBlenderSceneIsolationGuard,
  evaluateVerticalScrollCutPacing,
} from "./studio-bg3d-scroll-pacing-live-sync";
import {
  evaluateDarkroomProofingState,
  evaluateGenreCutDensityAndRejectionRoi,
  type CrossGenreDatumGenreId,
} from "./studio-bg3d-shared-datum-proofing";
import {
  evaluateGenreLockGuardrail,
  evaluateVerifyAiPreflightGates,
  recommendBlenderCutArchetypePreset,
  type GenreLockModeId,
  type WebtoonCutArchetypeId,
} from "./studio-bg3d-shot-continuity-linked-ink";
import { StudioBg3dSlitGodRaySequenceCard } from "./StudioBg3dSlitGodRaySequenceCard";
import { evaluateSlitGodRayAndShadowDrift } from "./studio-bg3d-slit-godray-sequence";

const MOTION_PRESS =
  "transition-[background-color,border-color,color,opacity,transform] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none";

export interface StudioBg3dBlenderFantasyWebtoonPanelProps {
  readonly disabled?: boolean;
  readonly onApplyLightingRig?: (rig: BlenderFantasyLightingRigPreset, grade: string) => void;
  readonly onApplyNprShader?: (preset: BlenderNprShaderPreset, hex: string) => void;
  readonly onApplyFreestyleInk?: (preset: BlenderFreestyleInkPreset, strokeCount: number) => void;
  readonly onApplyWeaponRig?: (preset: BlenderFantasyWeaponPreset, bladeCount: number) => void;
  readonly onApplyMonsterIk?: (preset: BlenderFantasyMonsterPreset, poseMode: BlenderMonsterPoseMode) => void;
  readonly onSimulateCrowd?: (preset: BlenderFantasyCrowdPreset, totalAgents: number) => void;
  readonly onSelectFreshIdeaLens?: (lensId: FreshIdeaLensId, pitchKo: string) => void;
  readonly onVerifyAiGate?: (overallScore: number, passed: boolean) => void;
  readonly onStatusChange?: (summaryKo: string) => void;
  readonly onInsertScenePrimitives?: (primitives: readonly BgPrimitive[], labelKo: string) => void;
  readonly onApplySceneCamera?: (camera: StudioBg3dCameraSettings, labelKo: string) => void;
  readonly onSyncSceneLineArt?: (enabled: boolean, summaryKo: string) => void;
  readonly proSuiteRuntime?: StudioBg3dProSuiteRuntimeValue | null;
}

export function StudioBg3dBlenderFantasyWebtoonPanel({
  disabled = false,
  onApplyLightingRig,
  onApplyNprShader,
  onApplyFreestyleInk,
  onApplyWeaponRig,
  onApplyMonsterIk,
  onSimulateCrowd,
  onSelectFreshIdeaLens,
  onVerifyAiGate,
  onStatusChange,
  onInsertScenePrimitives,
  onApplySceneCamera,
  onSyncSceneLineArt,
  proSuiteRuntime,
}: StudioBg3dBlenderFantasyWebtoonPanelProps) {
  const [selectedLensId, setSelectedLensId] = useState<FreshIdeaLensId>("contrarian-take");
  const [selectedArchetypeId, setSelectedArchetypeId] = useState<WebtoonCutArchetypeId>("action-impact");
  const [artisticOverride, setArtisticOverride] = useState<boolean>(false);
  const [renderQualityTier, setRenderQualityTier] = useState<ToonRenderQualityTier>("final");
  const [remediationAppliedCount, setRemediationAppliedCount] = useState<number>(0);
  const [genreLockMode, setGenreLockMode] = useState<GenreLockModeId>("unlocked");
  const [bg3dAdoptionRatioPct, setBg3dAdoptionRatioPct] = useState<number>(45);
  const [avgRevisionsPerEpisode, setAvgRevisionsPerEpisode] = useState<number>(6);
  const [lookDevGateConfirmed, setLookDevGateConfirmed] = useState<boolean>(false);
  const [selectedDatumGenreId, setSelectedDatumGenreId] = useState<CrossGenreDatumGenreId>("murim");
  const [darkroomProofingEnabled, setDarkroomProofingEnabled] = useState<boolean>(false);
  const [v20PropId, setV20PropId] = useState<ArticulatedV20PropId>("murim-lattice-moongate");
  const [v20OpenRatioPct, setV20OpenRatioPct] = useState<number>(65);
  const [v20IkSnapEnabled, setV20IkSnapEnabled] = useState<boolean>(true);
  const [v20Follow3dSpeedlinesEnabled, setV20Follow3dSpeedlinesEnabled] = useState<boolean>(true);
  const [interactionCutRatioPct, setInteractionCutRatioPct] = useState<number>(35);
  const [selectedLightingId, setSelectedLightingId] = useState<string>(BLENDER_FANTASY_LIGHTING_RIG_PRESETS[0]!.id);
  const [customKelvin, setCustomKelvin] = useState<number>(5600);
  const [selectedShaderId, setSelectedShaderId] = useState<string>(BLENDER_NPR_SHADER_PRESETS[0]!.id);
  const [selectedFreestyleId, setSelectedFreestyleId] = useState<string>(BLENDER_FREESTYLE_INK_PRESETS[0]!.id);
  const [selectedWeaponId, setSelectedWeaponId] = useState<string>(BLENDER_FANTASY_WEAPON_PRESETS[1]!.id);
  const [weaponSocket, setWeaponSocket] = useState<BlenderWeaponSocketSlot>("floating-halo-orbit");
  const [weaponAwakening, setWeaponAwakening] = useState<number>(0.85);
  const [selectedMonsterId, setSelectedMonsterId] = useState<string>(BLENDER_FANTASY_MONSTER_PRESETS[0]!.id);
  const [monsterPose, setMonsterPose] = useState<BlenderMonsterPoseMode>("roar-intimidation");
  const [selectedCrowdId, setSelectedCrowdId] = useState<string>(BLENDER_FANTASY_CROWD_PRESETS[2]!.id);
  const [crowdAgentCount, setCrowdAgentCount] = useState<number>(180);

  const activeLightingRig = useMemo(
    () => BLENDER_FANTASY_LIGHTING_RIG_PRESETS.find((r) => r.id === selectedLightingId) ?? BLENDER_FANTASY_LIGHTING_RIG_PRESETS[0]!,
    [selectedLightingId],
  );
  const lightingEvaluation = useMemo(() => evaluateBlenderFantasyLightingRig(activeLightingRig), [activeLightingRig]);
  const kelvinPreviewHex = useMemo(() => rgbNormalizedToHex(kelvinToLinearRgb(customKelvin, 0)), [customKelvin]);
  const activeShaderPreset = useMemo(
    () => BLENDER_NPR_SHADER_PRESETS.find((s) => s.id === selectedShaderId) ?? BLENDER_NPR_SHADER_PRESETS[0]!,
    [selectedShaderId],
  );
  const shaderEvaluation = useMemo(
    () =>
      evaluateBlenderNprShaderTree(activeShaderPreset, {
        normal: [0.65, 0.35, 0.67],
        lightDir: [0.3, 0.6, 0.74],
        viewDir: [0, 0.1, 0.99],
        edgeCurvature: 0.75,
        cavityOcclusion: 0.2,
      }),
    [activeShaderPreset],
  );
  const activeFreestylePreset = useMemo(
    () => BLENDER_FREESTYLE_INK_PRESETS.find((f) => f.id === selectedFreestyleId) ?? BLENDER_FREESTYLE_INK_PRESETS[0]!,
    [selectedFreestyleId],
  );
  const freestyleEvaluation = useMemo(
    () => evaluateFreestyleViewMapStrokes(activeFreestylePreset, DEFAULT_FREESTYLE_SAMPLE_EDGES),
    [activeFreestylePreset],
  );
  const activeWeaponPreset = useMemo(
    () => BLENDER_FANTASY_WEAPON_PRESETS.find((w) => w.id === selectedWeaponId) ?? BLENDER_FANTASY_WEAPON_PRESETS[0]!,
    [selectedWeaponId],
  );
  const weaponSolveResult = useMemo(
    () =>
      solveBlenderWeaponConstraintRig({
        preset: activeWeaponPreset,
        socketSlot: weaponSocket,
        childOfInfluence: weaponSocket === "floating-halo-orbit" ? 0.25 : 0.95,
        awakeningFactor: weaponAwakening,
        orbitPhase: 0.15,
      }),
    [activeWeaponPreset, weaponSocket, weaponAwakening],
  );
  const activeMonsterPreset = useMemo(
    () => BLENDER_FANTASY_MONSTER_PRESETS.find((m) => m.id === selectedMonsterId) ?? BLENDER_FANTASY_MONSTER_PRESETS[0]!,
    [selectedMonsterId],
  );
  const monsterSolveResult = useMemo(
    () => solveBlenderItascMultiLimbMonsterIk(activeMonsterPreset, monsterPose, 0),
    [activeMonsterPreset, monsterPose],
  );
  const activeCrowdPreset = useMemo(
    () => BLENDER_FANTASY_CROWD_PRESETS.find((c) => c.id === selectedCrowdId) ?? BLENDER_FANTASY_CROWD_PRESETS[0]!,
    [selectedCrowdId],
  );
  const crowdResult = useMemo(
    () => simulateBlenderGeometryNodesBoidCrowd(activeCrowdPreset, crowdAgentCount, 1.0),
    [activeCrowdPreset, crowdAgentCount],
  );

  const preflightBaseOptions = useMemo(
    () => ({
      archetypeId: selectedArchetypeId,
      artisticOverride,
      contrastRatio: lightingEvaluation.contrastRatio,
    }),
    [selectedArchetypeId, artisticOverride, lightingEvaluation.contrastRatio],
  );
  const preflightReport = useMemo(
    () =>
      remediationAppliedCount > 0
        ? applyVerifyAiAutoRemediation(preflightBaseOptions, customKelvin).preflightAfter
        : evaluateVerifyAiPreflightGates(preflightBaseOptions),
    [preflightBaseOptions, remediationAppliedCount, customKelvin],
  );
  const genreLockReport = useMemo(
    () =>
      evaluateGenreLockGuardrail({
        lockMode: genreLockMode,
        activeLineThicknessPx: activeFreestylePreset.baseThicknessPx,
        activeKelvin: customKelvin,
        activeDispersion: shaderEvaluation.dispersionRgbShift[2],
      }),
    [genreLockMode, activeFreestylePreset.baseThicknessPx, customKelvin, shaderEvaluation.dispersionRgbShift],
  );
  const sceneIsolationReport = useMemo(() => evaluateBlenderSceneIsolationGuard(), []);
  const multiPassPlan = useMemo(
    () => evaluateMultiPassToonPsdExportPlan({ qualityTier: renderQualityTier, webgpuComputeAvailable: true }),
    [renderQualityTier],
  );
  const rightsBomAudit = useMemo(() => evaluateRightsBomCommercialReadiness(), []);
  const scrollPacingPlan = useMemo(
    () =>
      evaluateVerticalScrollCutPacing({
        archetypeId: selectedArchetypeId,
        lensId: selectedLensId,
        cameraTiltDeg: selectedArchetypeId === "action-impact" ? 18 : 10,
        silhouetteSeparationRatio: Math.min(1, lightingEvaluation.contrastRatio / 2.8),
        activeWeaponCount: weaponSolveResult.blades.length,
        weaponPositions3d: weaponSolveResult.blades.map((b) => b.position),
        avoidSafeZoneOrbit: true,
      }),
    [selectedArchetypeId, selectedLensId, lightingEvaluation.contrastRatio, weaponSolveResult.blades],
  );
  const verifyAiReport = useMemo(
    () =>
      evaluateBlenderSceneWithVerifyAi({
        lightingPreset: activeLightingRig,
        lightingEval: lightingEvaluation,
        shaderPreset: activeShaderPreset,
        shaderEval: shaderEvaluation,
        freestylePreset: activeFreestylePreset,
        freestyleEval: freestyleEvaluation,
        weaponPreset: activeWeaponPreset,
        weaponEval: weaponSolveResult,
        monsterPreset: activeMonsterPreset,
        monsterEval: monsterSolveResult,
        crowdPreset: activeCrowdPreset,
        crowdEval: crowdResult,
        weeklyRoiInput: {
          weeklyTotalCuts: 70,
          bg3dAdoptionRatioPct,
          avgStoryboardRevisionsPerEpisode: avgRevisionsPerEpisode,
        },
        preflightReport,
        multiPassPlan,
        rightsBomAudit,
        scrollPacingPlan,
        sceneIsolationReport,
        genreLockReport,
      }),
    [
      activeLightingRig,
      lightingEvaluation,
      activeShaderPreset,
      shaderEvaluation,
      activeFreestylePreset,
      freestyleEvaluation,
      activeWeaponPreset,
      weaponSolveResult,
      activeMonsterPreset,
      monsterSolveResult,
      activeCrowdPreset,
      crowdResult,
      bg3dAdoptionRatioPct,
      avgRevisionsPerEpisode,
      preflightReport,
      multiPassPlan,
      rightsBomAudit,
      scrollPacingPlan,
      sceneIsolationReport,
      genreLockReport,
    ],
  );
  const rejectionRoiReport = useMemo(
    () =>
      evaluateGenreCutDensityAndRejectionRoi({
        genreId: selectedDatumGenreId,
        bg3dAdoptionRatioPct,
      }),
    [selectedDatumGenreId, bg3dAdoptionRatioPct],
  );
  const darkroomProofingState = useMemo(
    () => evaluateDarkroomProofingState(darkroomProofingEnabled, customKelvin, lightingEvaluation.contrastRatio),
    [darkroomProofingEnabled, customKelvin, lightingEvaluation.contrastRatio],
  );
  const articulatedIkEval = useMemo(
    () =>
      evaluateArticulatedPropAndIkSocketBridge({
        propId: v20PropId,
        openRatioPct: v20OpenRatioPct,
        ikSnapEnabled: v20IkSnapEnabled,
        follow3dSpeedlinesEnabled: v20Follow3dSpeedlinesEnabled,
      }),
    [v20PropId, v20OpenRatioPct, v20IkSnapEnabled, v20Follow3dSpeedlinesEnabled],
  );
  const slitGodRayEval = useMemo(
    () =>
      evaluateSlitGodRayAndShadowDrift({
        openRatioPct: v20OpenRatioPct,
        weeklyTotalCuts: 70,
        baseWeeklyHoursSaved: verifyAiReport.weeklyEpisodeRoi.totalWeeklyHoursSaved,
        interactionCutRatioPct,
      }),
    [v20OpenRatioPct, verifyAiReport.weeklyEpisodeRoi.totalWeeklyHoursSaved, interactionCutRatioPct],
  );

  const autoRemediationPlan = useMemo(
    () => buildVerifyAiAutoRemediationPlan(preflightReport, customKelvin),
    [preflightReport, customKelvin],
  );
  const liveSyncBridge = useMemo(
    () =>
      buildBlenderLiveSceneSyncBridge({
        lightingPresetId: activeLightingRig.id,
        shaderPresetId: activeShaderPreset.id,
        inkPresetId: activeFreestylePreset.id,
        weaponPresetId: activeWeaponPreset.id,
        monsterPresetId: activeMonsterPreset.id,
        focalLengthMm: preflightReport.archetypeRecommendation.recommendedFocalLengthMm,
        cameraTiltDeg: selectedArchetypeId === "action-impact" ? 18 : 10,
      }),
    [activeLightingRig.id, activeShaderPreset.id, activeFreestylePreset.id, activeWeaponPreset.id, activeMonsterPreset.id, preflightReport.archetypeRecommendation.recommendedFocalLengthMm, selectedArchetypeId],
  );
  const activeLensRemix = useMemo(
    () => verifyAiReport.remixes.find((r) => r.id === selectedLensId) ?? verifyAiReport.remixes[0]!,
    [verifyAiReport.remixes, selectedLensId],
  );

  return (
    <div
      data-testid="bg3d-blender-fantasy-webtoon-panel"
      data-darkroom-proofing={darkroomProofingEnabled ? "true" : "false"}
      className={`flex flex-col gap-3 p-3 text-xs text-fg ${darkroomProofingEnabled ? "rounded-2xl bg-[#141415] text-[#f2f2f3]" : ""}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-panel px-3 py-2.5">
        <div className="inline-flex items-center gap-2 text-sm font-semibold text-fg">
          <SlidersHorizontal size={16} strokeWidth={1.5} className="shrink-0 text-fg-2" aria-hidden />
          <span>ToonStudio 3D 장면, 선화, 룩데브 작업대</span>
        </div>
        <span data-testid="bg3d-blender-summary-badge" className="rounded-md border border-line bg-raised px-2.5 py-1 font-mono text-xs font-medium tabular-nums text-fg-2">
          웹툰 조명 시인성 {lightingEvaluation.webtoonReadabilityGrade} · 어검 {weaponSolveResult.blades.length}자루 · 몬스터 체인 {monsterSolveResult.solvedLimbs.length}개 · 군단 {crowdResult.totalAgents}기 (VRAM -{crowdResult.vramReductionPercent}%)
        </span>
      </div>

      <section data-testid="bg3d-blender-eevee-lighting-section" className="flex flex-col gap-2 rounded-2xl border border-line bg-panel p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="inline-flex items-center gap-2 text-xs font-semibold text-fg">
            <Flame size={16} strokeWidth={1.5} className="shrink-0 text-fg-2" aria-hidden />
            1. 장면 조명, 배광, 색온도, 볼륨 설정
          </span>
          <span data-testid="bg3d-blender-lighting-readout" className="font-mono text-xs tabular-nums text-fg-2">
            합성 조도 {lightingEvaluation.combinedDiffuseHex} · 림 {lightingEvaluation.combinedRimIntensity} · 볼륨 {lightingEvaluation.combinedVolumetricGlow} · 대비율 {lightingEvaluation.contrastRatio}:1 ({lightingEvaluation.webtoonReadabilityGrade}등급)
          </span>
        </div>

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
          {BLENDER_FANTASY_LIGHTING_RIG_PRESETS.map((rig) => {
            const active = rig.id === activeLightingRig.id;
            return (
              <button
                key={rig.id}
                type="button"
                disabled={disabled}
                data-testid={`bg3d-blender-light-rig-${rig.id}`}
                onClick={() => {
                  setSelectedLightingId(rig.id);
                  const evalNext = evaluateBlenderFantasyLightingRig(rig);
                  onApplyLightingRig?.(rig, evalNext.webtoonReadabilityGrade);
                }}
                className={`flex min-h-11 flex-col items-start justify-center rounded-lg border px-3 py-2 text-left ${active ? "border-accent bg-raised font-medium text-fg" : "border-line bg-card text-fg-2 hover:bg-raised"} ${MOTION_PRESS}`}
              >
                <span className="text-xs text-fg-3">{rig.categoryKo}</span>
                <span className="text-xs font-medium text-fg">{rig.nameKo}</span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-card px-3 py-2 text-xs">
          <span className="tabular-nums">
            흑체 색온도(Kelvin): <span className="font-medium text-fg">{customKelvin}K</span> ({kelvinPreviewHex})
          </span>
          <input
            type="range"
            min={1500}
            max={10000}
            step={100}
            disabled={disabled}
            aria-label="흑체 복사 색온도 Kelvin"
            data-testid="bg3d-blender-kelvin-slider"
            value={customKelvin}
            onChange={(e) => setCustomKelvin(Number(e.target.value))}
            className="w-40 accent-accent"
          />
          <span className="font-mono tabular-nums text-fg-3">
            프로브 서펠 {lightingEvaluation.probeSample.totalSurfelCountEstimate}개 · FastGI ×{lightingEvaluation.probeSample.fastGiBounceFactor}
          </span>
        </div>
      </section>

      <section data-testid="bg3d-blender-npr-freestyle-section" className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="flex flex-col gap-2 rounded-2xl border border-line bg-panel p-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-fg">2A. 툰 채색·프리즘 분산 설정</span>
            <span data-testid="bg3d-blender-shader-readout" className="font-mono text-xs tabular-nums text-fg-2">
              표면 {shaderEvaluation.finalSurfaceHex} · Bevel {shaderEvaluation.bevelHighlight} · Disp +{shaderEvaluation.dispersionRgbShift[2]}
            </span>
          </div>
          <div className="flex flex-col gap-1.5">
            {BLENDER_NPR_SHADER_PRESETS.map((preset) => {
              const active = preset.id === activeShaderPreset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  disabled={disabled}
                  data-testid={`bg3d-blender-npr-shader-${preset.id}`}
                  onClick={() => {
                    setSelectedShaderId(preset.id);
                    const nextEval = evaluateBlenderNprShaderTree(preset, {
                      normal: [0.65, 0.35, 0.67],
                      lightDir: [0.3, 0.6, 0.74],
                      viewDir: [0, 0.1, 0.99],
                      edgeCurvature: 0.75,
                      cavityOcclusion: 0.2,
                    });
                    onApplyNprShader?.(preset, nextEval.finalSurfaceHex);
                  }}
                  className={`flex min-h-10 items-center justify-between gap-2 rounded-lg border px-3 py-1.5 text-left ${active ? "border-accent bg-raised font-medium text-fg" : "border-line bg-card text-fg-2 hover:bg-raised"} ${MOTION_PRESS}`}
                >
                  <span className="text-xs">{preset.nameKo}</span>
                  <span className="font-mono text-xs tabular-nums text-fg-3">
                    {preset.toonComponent} · {preset.rampInterpolation} ({preset.colorRampStops.length}단)
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex flex-col gap-2 rounded-2xl border border-line bg-panel p-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-fg">2B. 외곽선·선화 스트로크 설정</span>
            <span data-testid="bg3d-blender-freestyle-readout" className="font-mono text-xs tabular-nums text-fg-2">
              추출 {freestyleEvaluation.selectedStrokeCount}선분 · 평균 {freestyleEvaluation.averageThicknessPx}px
            </span>
          </div>
          <div className="flex flex-col gap-1.5">
            {BLENDER_FREESTYLE_INK_PRESETS.map((preset) => {
              const active = preset.id === activeFreestylePreset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  disabled={disabled}
                  data-testid={`bg3d-blender-freestyle-${preset.id}`}
                  onClick={() => {
                    setSelectedFreestyleId(preset.id);
                    const evalNext = evaluateFreestyleViewMapStrokes(preset, DEFAULT_FREESTYLE_SAMPLE_EDGES);
                    onApplyFreestyleInk?.(preset, evalNext.selectedStrokeCount);
                  }}
                  className={`flex min-h-10 items-center justify-between gap-2 rounded-lg border px-3 py-1.5 text-left ${active ? "border-accent bg-raised font-medium text-fg" : "border-line bg-card text-fg-2 hover:bg-raised"} ${MOTION_PRESS}`}
                >
                  <span className="text-xs">{preset.nameKo}</span>
                  <span className="font-mono text-xs tabular-nums text-fg-3">
                    {preset.baseThicknessPx}px · Crease {preset.creaseAngleDeg}° · Occl {preset.lineArtMaxOcclusion}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </section>

      <StudioBg3dFantasyRigsSection
        disabled={disabled}
        activeWeaponPreset={activeWeaponPreset}
        weaponSocket={weaponSocket}
        weaponAwakening={weaponAwakening}
        weaponSolveResult={weaponSolveResult}
        activeMonsterPreset={activeMonsterPreset}
        monsterPose={monsterPose}
        monsterSolveResult={monsterSolveResult}
        activeCrowdPreset={activeCrowdPreset}
        crowdAgentCount={crowdAgentCount}
        crowdResult={crowdResult}
        onSelectWeapon={(weapon) => {
          setSelectedWeaponId(weapon.id);
          setWeaponSocket(weapon.defaultSocket);
          onApplyWeaponRig?.(weapon, weapon.bladeCount);
        }}
        onSelectWeaponSocket={setWeaponSocket}
        onChangeWeaponAwakening={setWeaponAwakening}
        onSelectMonster={(monster) => {
          setSelectedMonsterId(monster.id);
          onApplyMonsterIk?.(monster, monsterPose);
        }}
        onSelectMonsterPose={(pose) => {
          setMonsterPose(pose);
          onApplyMonsterIk?.(activeMonsterPreset, pose);
        }}
        onSelectCrowd={(crowd) => {
          setSelectedCrowdId(crowd.id);
          setCrowdAgentCount(crowd.defaultAgentCount);
          onSimulateCrowd?.(crowd, crowd.defaultAgentCount);
        }}
        onChangeCrowdAgentCount={(nextCount) => {
          setCrowdAgentCount(nextCount);
          onSimulateCrowd?.(activeCrowdPreset, nextCount);
        }}
      />

      <StudioBg3dFreshIdeasVerifyAiSection
        disabled={disabled}
        verifyAiReport={verifyAiReport}
        activeLensRemix={activeLensRemix}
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
        genreLockReport={genreLockReport}
        sceneIsolationReport={sceneIsolationReport}
        crossLabsLiveTelemetry={{
          lightingContrastRatio: lightingEvaluation.contrastRatio,
          freestyleAverageThicknessPx: freestyleEvaluation.averageThicknessPx,
        }}
        proSuiteRuntime={proSuiteRuntime}
        bg3dAdoptionRatioPct={bg3dAdoptionRatioPct}
        avgRevisionsPerEpisode={avgRevisionsPerEpisode}
        lookDevGateConfirmed={lookDevGateConfirmed}
        selectedDatumGenreId={selectedDatumGenreId}
        rejectionRoiReport={rejectionRoiReport}
        darkroomProofingState={darkroomProofingState}
        onSelectDatumGenreId={(genreId) => {
          setSelectedDatumGenreId(genreId);
          onStatusChange?.(`공통 건축 기준선 전환: ${genreId}`);
        }}
        onToggleDarkroomProofing={(enabled) => {
          setDarkroomProofingEnabled(enabled);
          onStatusChange?.(enabled ? "무채색 암실 검수 모드 활성화 (ΔE 0.0)" : "표준 작업대 화면 복귀");
        }}
        onChangeGenreLockMode={setGenreLockMode}
        onChangeBg3dAdoptionRatioPct={setBg3dAdoptionRatioPct}
        onChangeAvgRevisionsPerEpisode={setAvgRevisionsPerEpisode}
        onSelectLensId={setSelectedLensId}
        onSelectArchetypeId={setSelectedArchetypeId}
        onToggleArtisticOverride={setArtisticOverride}
        onSelectRenderQualityTier={setRenderQualityTier}
        onApplyAutoRemediation={() => setRemediationAppliedCount((prev) => prev + 1)}
        onApplyArchetypePreset={(archetypeId) => {
          const rec = recommendBlenderCutArchetypePreset(archetypeId, lightingEvaluation.contrastRatio);
          setSelectedLightingId(rec.recommendedLightingRigId);
          setSelectedShaderId(rec.recommendedNprShaderId);
          setSelectedFreestyleId(rec.recommendedFreestyleInkId);
          onStatusChange?.(rec.rationaleKo);
        }}
        onRunGenrePlaybook={(bundleId) => {
          if (bundleId === "rofan-salon") {
            setGenreLockMode("rofan-salon-lock");
            setSelectedArchetypeId("rofan-salon-closeup");
            setSelectedLightingId("lumiere-salon-chandelier-prism");
            setCustomKelvin(3200);
            setSelectedShaderId("lumiere-rofan-velvet-brocade");
            setSelectedFreestyleId("rofan-delicate-dip-pen-lace");
            const salonScene = buildBlenderPresetScenePrimitives("lumiere-rofan-salon");
            const msg = "로판 살롱 4단계 플레이북 및 1.35px 장르 락인 적용 완료";
            onInsertScenePrimitives?.(salonScene.primitives, msg);
            onStatusChange?.(msg);
          } else {
            setGenreLockMode("action-impact-lock");
            setSelectedArchetypeId("action-impact");
            setSelectedLightingId("dungeon-boss-abyss-backlight");
            setCustomKelvin(8500);
            setSelectedShaderId("paladin-gilded-plate-toon");
            setSelectedFreestyleId("fantasy-action-gpen-calligraphic");
            onStatusChange?.("액션 판타지 전투 세트 및 2.8px G펜 장르 락인 적용 완료");
          }
        }}
        onSelectFreshIdeaLens={onSelectFreshIdeaLens}
        onVerifyAiGate={(score, passed) => {
          setLookDevGateConfirmed(passed);
          onVerifyAiGate?.(score, passed);
        }}
        onApplySceneCamera={onApplySceneCamera}
        onSyncSceneLineArt={onSyncSceneLineArt}
        onStatusChange={onStatusChange}
      />

      <StudioBg3dArticulatedIkBridgeCard
        disabled={disabled}
        evaluation={articulatedIkEval}
        onSelectPropId={(propId) => {
          setV20PropId(propId);
          onStatusChange?.(`V20 가동 파츠 전환: ${propId}`);
        }}
        onChangeOpenRatioPct={setV20OpenRatioPct}
        onToggleIkSnap={setV20IkSnapEnabled}
        onToggleFollow3dSpeedlines={setV20Follow3dSpeedlinesEnabled}
      />

      <StudioBg3dSlitGodRaySequenceCard
        disabled={disabled}
        evaluation={slitGodRayEval}
        onApplySequenceBeat={(beat) => {
          setV20OpenRatioPct(beat.openRatioPct);
          setCustomKelvin(beat.recommendedKelvin);
          setV20IkSnapEnabled(true);
          setV20Follow3dSpeedlinesEnabled(true);
          onStatusChange?.(`${beat.labelKo} 적용 (${beat.recommendedKelvin}K · 개폐 ${beat.openRatioPct}%)`);
        }}
        onChangeInteractionCutRatioPct={setInteractionCutRatioPct}
      />

      <StudioBg3dBlenderFullSections
        disabled={disabled}
        onStatusChange={onStatusChange}
        onInsertScenePrimitives={onInsertScenePrimitives}
        onApplySceneCamera={onApplySceneCamera}
        onSyncSceneLineArt={onSyncSceneLineArt}
      />
    </div>
  );
}

export default StudioBg3dBlenderFantasyWebtoonPanel;
