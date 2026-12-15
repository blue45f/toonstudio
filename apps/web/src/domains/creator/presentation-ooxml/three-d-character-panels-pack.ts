/**
 * 프로 작화·3D 캐릭터·식자·조명 허브 지연 로드 통합 패널·진단 팩.
 * - 기본 탭(`PuppetWarpStudioPanel`)을 제외한 모든 서브 패널 및 스컬프트/변형 진단을 단일 지연 청크로 묶는다.
 */
import "../action-fx-procedural";
import "../camera-framing-continuity-coach";
import "../char-expression-pose-advisor";
import "../character-sheet-bible-studio";
import "../character-platform/live-drawing-link";
import "../editorial-moodboard-palette";
import "../hand-prop-autogrip-assistant";
import "../korean-lettering-sfx-engine";
import "../neural-upscale-textures";
import "../p3-color-dynamic-lighting";
import "../merch-macro-submission";
import "../scene-lighting-atmosphere-advisor";
import "../scene-3d/lighting-rig";

import { StudioActionFxLabPanel } from "../action-fx-procedural/StudioActionFxLabPanel";
import { lazyRetry } from "@/shared/lib/lazy-retry";
import { StudioAtelierCastPanel } from "../character-platform/cast-customizer";
import { StudioAtelierOpticalFilterPanel } from "../filter/optical-filters";
import { StudioAtelierSolidCadProPanel } from "../parametric-solid-cad";
import { StudioAtelierStyleOndevicePanel } from "../ai/ondevice-style-transfer";
import { StudioCameraFramingCoachPanel } from "../camera-framing-continuity-coach/StudioCameraFramingCoachPanel";
import { StudioCharExpressionPoseAdvisorPanel } from "../char-expression-pose-advisor/StudioCharExpressionPoseAdvisorPanel";
import { StudioCharacterSheetBiblePanel } from "../character-sheet-bible-studio/StudioCharacterSheetBiblePanel";
import { StudioCharlabCspSurpassPanel } from "../character-platform/live-drawing-link/StudioCharlabIllustrationPanel";
import { CspWatermarkVelocityPanel } from "../forensic-watermark-blur/IllustrationWatermarkVelocityPanel";
import { StudioDryMediaCrayonAudioPanel } from "../drymedia-crayon-audio-engine";
import { StudioEditorialMoodboardPanel } from "../editorial-moodboard-palette/StudioEditorialMoodboardPanel";
import { StudioHandPropAutoGripPanel } from "../hand-prop-autogrip-assistant/StudioHandPropAutoGripPanel";
import { StudioKoreanLetteringSfxPanel } from "../korean-lettering-sfx-engine/StudioKoreanLetteringSfxPanel";
import { Model3dHandCustomizerPanel } from "../model3d-hand-customizer/Model3dHandCustomizerPanel";
import { Model3dSurfacePaintPanel } from "../model3d-surface-paint/Model3dSurfacePaintPanel";
import { StudioNeuralUpscaleTexturesPanel } from "../neural-upscale-textures/StudioNeuralUpscaleTexturesPanel";
import { StudioP3ColorLightingPanel } from "../p3-color-dynamic-lighting/StudioP3ColorLightingPanel";
import { StudioPapercraftUnfoldPanel } from "../papercraft-3d-unfold-goods";
import { StudioProCommercialPanel } from "../merch-macro-submission/StudioProCommercialPanel";
import { StudioProceduralAssetSynthPanel } from "../procedural-asset-synthesizer";
import { StudioSceneLightingAdvisorPanel } from "../scene-lighting-atmosphere-advisor/StudioSceneLightingAdvisorPanel";
import { StudioShapr3dCadPanel } from "../parametric-cad-glb";
import { StudioSixPhysicsBrushLabPanel } from "../brush/multi-medium-physics";
import { Studio3dLightingRigPanel } from "../scene-3d/lighting-rig/Studio3dLightingRigPanel";
import * as sculptMod from "../studio-sculpt-stroke";
import { StudioSfxHarmonizerFlipbookPanel } from "../sfx-harmonizer-flipbook";
import * as deformMod from "../studio-weighted-deformation-worker-client";
import { StudioStyleSpectrumGuardianPanel } from "../style-spectrum-guardian";

const StudioVisualAi4SuitesPanel = lazyRetry(() => import("../ai-creative-suites/StudioVisualAi4SuitesPanel").then(module => ({ default: module.StudioVisualAi4SuitesPanel })), "StudioVisualAi4SuitesPanel");

export const THREE_D_CHARACTER_PANELS = {
  StudioActionFxLabPanel,
  StudioVisualAi4SuitesPanel,
  StudioAtelierCastPanel,
  StudioAtelierOpticalFilterPanel,
  StudioAtelierSolidCadProPanel,
  StudioAtelierStyleOndevicePanel,
  StudioCameraFramingCoachPanel,
  StudioCharExpressionPoseAdvisorPanel,
  StudioCharacterSheetBiblePanel,
  StudioCharlabCspSurpassPanel,
  CspWatermarkVelocityPanel,
  StudioDryMediaCrayonAudioPanel,
  StudioEditorialMoodboardPanel,
  StudioHandPropAutoGripPanel,
  StudioKoreanLetteringSfxPanel,
  Model3dHandCustomizerPanel,
  Model3dSurfacePaintPanel,
  StudioNeuralUpscaleTexturesPanel,
  StudioP3ColorLightingPanel,
  StudioPapercraftUnfoldPanel,
  StudioProCommercialPanel,
  StudioProceduralAssetSynthPanel,
  StudioSceneLightingAdvisorPanel,
  StudioShapr3dCadPanel,
  StudioSixPhysicsBrushLabPanel,
  Studio3dLightingRigPanel,
  StudioSfxHarmonizerFlipbookPanel,
  StudioStyleSpectrumGuardianPanel,
} as const;

export {
  StudioActionFxLabPanel,
  StudioVisualAi4SuitesPanel,
  StudioAtelierCastPanel,
  StudioAtelierOpticalFilterPanel,
  StudioAtelierSolidCadProPanel,
  StudioAtelierStyleOndevicePanel,
  StudioCameraFramingCoachPanel,
  StudioCharExpressionPoseAdvisorPanel,
  StudioCharacterSheetBiblePanel,
  StudioCharlabCspSurpassPanel,
  CspWatermarkVelocityPanel,
  StudioDryMediaCrayonAudioPanel,
  StudioEditorialMoodboardPanel,
  StudioHandPropAutoGripPanel,
  StudioKoreanLetteringSfxPanel,
  Model3dHandCustomizerPanel,
  Model3dSurfacePaintPanel,
  StudioNeuralUpscaleTexturesPanel,
  StudioP3ColorLightingPanel,
  StudioPapercraftUnfoldPanel,
  StudioProCommercialPanel,
  StudioProceduralAssetSynthPanel,
  StudioSceneLightingAdvisorPanel,
  StudioShapr3dCadPanel,
  StudioSixPhysicsBrushLabPanel,
  Studio3dLightingRigPanel,
  StudioSfxHarmonizerFlipbookPanel,
  StudioStyleSpectrumGuardianPanel,
};

export function runSculptDeformDiagnosticsSummary(): string {
  const dabs = sculptMod.resampleSculptStroke(
    [
      { x: 0, y: 0, z: 0, pressure: 0.4 },
      { x: 0.12, y: 0.05, z: 0.02, pressure: 0.9 },
      { x: 0.25, y: 0.08, z: 0.0, pressure: 0.5 },
    ],
    0.04 * sculptMod.SCULPT_DEFAULT_SPACING_RATIO,
  );
  return `3D 스컬프트 리샘플 ${dabs.length}댑(상한 ${sculptMod.SCULPT_MAX_DABS}) · 가중치 변형 워커(${deformMod.StudioWeightedDeformationWorkerClient.name}, 기동 ${deformMod.STUDIO_WEIGHTED_DEFORMATION_WORKER_STARTUP_TIMEOUT_MS}ms)`;
}
