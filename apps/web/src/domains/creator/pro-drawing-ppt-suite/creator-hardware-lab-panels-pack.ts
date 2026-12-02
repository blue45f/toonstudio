/**
 * 크리에이터 하드웨어·입력·UX 허브 지연 로드 통합 패널 팩.
 * - 기본 탭(`StudioCreatorCalibratorPanel`)을 제외한 모든 서브 패널을 단일 지연 청크로 묶는다.
 */
import "../atelier-craft-launcher";
import "../atelier-foley-mixer";
import "../camera-lens-blocking-director";
import "../canvas-orbital-ux";
import "../cut-rhythm-promo-director";
import "../ergonomics-shortcut-master";
import "../handcrafted-atelier-feel";
import "../local-creator-copilot";
import "../onboarding-diorama-craft";
import "../sketch-to-3d-stage";
import "../studio-feature-atlas";
import "../studio-perf-doctor";
import "../toonmesh-p2p-compute-and-collab";
import "../virtual-space-spatial";
import "../voice-to-balloon-layout";
import "../vrm-natural-rig";
import "../webtoon-continuity-guard";

import { StudioAdaptiveCalmGuardPanel } from "../adaptive-calm-stack-guard";
import { StudioAppleGalaxyHardwarePanel } from "../apple-galaxy-hardware/StudioAppleGalaxyHardwarePanel";
import { StudioAtelierBrandRegistryPanel } from "../atelier-brand-registry";
import { StudioAtelierCraftLauncherPanel } from "../atelier-craft-launcher/StudioAtelierCraftLauncherPanel";
import { StudioAtelierFoleyMixerPanel } from "../atelier-foley-mixer/StudioAtelierFoleyMixerPanel";
import { StudioAtelierManualOsPanel } from "../atelier-interactive-manual";
import { StudioAtelierNavFlowPanel } from "../atelier-navigation-flow-craft";
import { StudioAtelierStageLivingPanel } from "../atelier-stage-living-ux";
import { StudioImmersiveFeedbackHudPanel } from "../atelier-tactile-feedback";
import { StudioAtelierVibrantUiPanel } from "../atelier-vibrant-motion-ui";
import { StudioAtelierVisualSignaturePanel } from "../atelier-visual-signature";
import { StudioCalmIntentUxPanel } from "../calm-intent-ux-orchestrator";
import { StudioCameraLensBlockingPanel } from "../camera-lens-blocking-director/StudioCameraLensBlockingPanel";
import { StudioCanvasOrbitalUxPanel } from "../canvas-orbital-ux/StudioCanvasOrbitalUxPanel";
import { StudioCutRhythmPromoDirectorPanel } from "../cut-rhythm-promo-director/StudioCutRhythmPromoDirectorPanel";
import { StudioErgonomicsMasterPanel } from "../ergonomics-shortcut-master/StudioErgonomicsMasterPanel";
import { StudioFocusPanHapticPanel } from "../focus-pan-haptic-studio";
import { StudioHandcraftedAtelierPanel } from "../handcrafted-atelier-feel/StudioHandcraftedAtelierPanel";
import { StudioLocalCreatorCopilotPanel } from "../local-creator-copilot/StudioLocalCreatorCopilotPanel";
import { StudioMobileThumbzonePanel } from "../mobile-thumbzone-studio-ux";
import { StudioOnboardingDioramaPanel } from "../onboarding-diorama-craft/StudioOnboardingDioramaPanel";
import { StudioOneshotCutDirectorPanel } from "../oneshot-cut-director";
import { StudioSketchTo3dStagePanel } from "../sketch-to-3d-stage/StudioSketchTo3dStagePanel";
import { StudioSpatialDeviceHubPanel } from "../spatial-device-hub/StudioSpatialDeviceHubPanel";
import { StudioEffortlessUxAndCrewPanel } from "../studio-effortless-ux-and-virtual-crew";
import { StudioFeatureAtlasPanel } from "../studio-feature-atlas/StudioFeatureAtlasPanel";
import { StudioAdaptiveMotionAndStylePanel } from "../studio-motion-design-and-style-steering";
import { StudioPerfDoctorPanel } from "../studio-perf-doctor/StudioPerfDoctorPanel";
import { StudioSemanticMentorTriagePanel } from "../studio-semantic-search-mentor-and-triage";
import { SubRouterArchitecturePanel } from "../studio-view-transitions-and-subrouter";
import { StudioStylusDigitizerPanel } from "../stylus-digitizer-pro/StudioStylusDigitizerPanel";
import { StudioStylusNeuralCompensationPanel } from "../stylus-neural-compensation";
import { StudioToonMeshAndCutLockPanel } from "../toonmesh-p2p-compute-and-collab/StudioToonMeshAndCutLockPanel";
import { StudioSpatialStagePanel } from "../virtual-space-spatial/StudioSpatialStagePanel";
import { StudioVoiceToBalloonPanel } from "../voice-to-balloon-layout/StudioVoiceToBalloonPanel";
import { StudioVrmNaturalRigPanel } from "../vrm-natural-rig/StudioVrmNaturalRigPanel";
import { StudioWebtoonContinuityGuardPanel } from "../webtoon-continuity-guard/StudioWebtoonContinuityGuardPanel";
import { StudioProductionGoodsPanel } from "../webtoon-production-goods/StudioProductionGoodsPanel";
import { StudioRetentionBgmAcademyPanel } from "../webtoon-retention-bgm/StudioRetentionBgmAcademyPanel";
import { StudioSignatureWebtoonLabPanel } from "../webtoon-signature-lab/StudioSignatureWebtoonLabPanel";

export const CREATOR_HARDWARE_LAB_PANELS = {
  StudioAdaptiveCalmGuardPanel,
  StudioAppleGalaxyHardwarePanel,
  StudioAtelierBrandRegistryPanel,
  StudioAtelierCraftLauncherPanel,
  StudioAtelierFoleyMixerPanel,
  StudioAtelierManualOsPanel,
  StudioAtelierNavFlowPanel,
  StudioAtelierStageLivingPanel,
  StudioImmersiveFeedbackHudPanel,
  StudioAtelierVibrantUiPanel,
  StudioAtelierVisualSignaturePanel,
  StudioCalmIntentUxPanel,
  StudioCameraLensBlockingPanel,
  StudioCanvasOrbitalUxPanel,
  StudioCutRhythmPromoDirectorPanel,
  StudioErgonomicsMasterPanel,
  StudioFocusPanHapticPanel,
  StudioHandcraftedAtelierPanel,
  StudioLocalCreatorCopilotPanel,
  StudioMobileThumbzonePanel,
  StudioOnboardingDioramaPanel,
  StudioOneshotCutDirectorPanel,
  StudioSketchTo3dStagePanel,
  StudioSpatialDeviceHubPanel,
  StudioEffortlessUxAndCrewPanel,
  StudioFeatureAtlasPanel,
  StudioAdaptiveMotionAndStylePanel,
  StudioPerfDoctorPanel,
  StudioSemanticMentorTriagePanel,
  SubRouterArchitecturePanel,
  StudioStylusDigitizerPanel,
  StudioStylusNeuralCompensationPanel,
  StudioToonMeshAndCutLockPanel,
  StudioSpatialStagePanel,
  StudioVoiceToBalloonPanel,
  StudioVrmNaturalRigPanel,
  StudioWebtoonContinuityGuardPanel,
  StudioProductionGoodsPanel,
  StudioRetentionBgmAcademyPanel,
  StudioSignatureWebtoonLabPanel,
} as const;

export {
  StudioAdaptiveCalmGuardPanel,
  StudioAppleGalaxyHardwarePanel,
  StudioAtelierBrandRegistryPanel,
  StudioAtelierCraftLauncherPanel,
  StudioAtelierFoleyMixerPanel,
  StudioAtelierManualOsPanel,
  StudioAtelierNavFlowPanel,
  StudioAtelierStageLivingPanel,
  StudioImmersiveFeedbackHudPanel,
  StudioAtelierVibrantUiPanel,
  StudioAtelierVisualSignaturePanel,
  StudioCalmIntentUxPanel,
  StudioCameraLensBlockingPanel,
  StudioCanvasOrbitalUxPanel,
  StudioCutRhythmPromoDirectorPanel,
  StudioErgonomicsMasterPanel,
  StudioFocusPanHapticPanel,
  StudioHandcraftedAtelierPanel,
  StudioLocalCreatorCopilotPanel,
  StudioMobileThumbzonePanel,
  StudioOnboardingDioramaPanel,
  StudioOneshotCutDirectorPanel,
  StudioSketchTo3dStagePanel,
  StudioSpatialDeviceHubPanel,
  StudioEffortlessUxAndCrewPanel,
  StudioFeatureAtlasPanel,
  StudioAdaptiveMotionAndStylePanel,
  StudioPerfDoctorPanel,
  StudioSemanticMentorTriagePanel,
  SubRouterArchitecturePanel,
  StudioStylusDigitizerPanel,
  StudioStylusNeuralCompensationPanel,
  StudioToonMeshAndCutLockPanel,
  StudioSpatialStagePanel,
  StudioVoiceToBalloonPanel,
  StudioVrmNaturalRigPanel,
  StudioWebtoonContinuityGuardPanel,
  StudioProductionGoodsPanel,
  StudioRetentionBgmAcademyPanel,
  StudioSignatureWebtoonLabPanel,
};
