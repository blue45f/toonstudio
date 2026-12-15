/**
 * 크리에이터 하드웨어·입력·UX 허브 지연 로드 통합 패널 팩.
 * - 기본 탭(`StudioCreatorCalibratorPanel`)을 제외한 모든 서브 패널을 단일 지연 청크로 묶는다.
 */
import "../tool-preset-launcher";
import "../audio/foley-mixer";
import "../camera-lens-blocking-director";
import "../canvas-orbital-ux";
import "../cut-rhythm-promo-director";
import "../ergonomics-shortcut-master";
import "../ergonomic-motion-tuning";
import "../local-creator-copilot";
import "../onboarding-diorama-craft";
import "../sketch-to-3d-stage";
import "../feature-catalog";
import "../performance-diagnostics";
import "../p2p-cutlock-ledger";
import "../virtual-space-spatial";
import "../voice-to-balloon-layout";
import "../vrm-natural-rig";
import "../webtoon-continuity-guard";

import { StudioAdaptiveCalmGuardPanel } from "../runtime-stability-guard";
import { StudioAppleGalaxyHardwarePanel } from "../apple-galaxy-hardware/StudioAppleGalaxyHardwarePanel";
import { StudioAtelierBrandRegistryPanel } from "../brand-token-registry";
import { StudioAtelierCraftLauncherPanel } from "../tool-preset-launcher/StudioAtelierCraftLauncherPanel";
import { StudioAtelierFoleyMixerPanel } from "../audio/foley-mixer/StudioAtelierFoleyMixerPanel";
import { StudioAtelierManualOsPanel } from "../interactive-guide";
import { StudioAtelierNavFlowPanel } from "../navigation-flow";
import { StudioAtelierStageLivingPanel } from "../stage-ambient-ux";
import { StudioImmersiveFeedbackHudPanel } from "../tactile-feedback-hud";
import { StudioAtelierVibrantUiPanel } from "../motion-ui-presets";
import { StudioAtelierVisualSignaturePanel } from "../visual-signature-tokens";
import { StudioCalmIntentUxPanel } from "../intent-workspace-layout";
import { StudioCameraLensBlockingPanel } from "../camera-lens-blocking-director/StudioCameraLensBlockingPanel";
import { StudioCanvasOrbitalUxPanel } from "../canvas-orbital-ux/StudioCanvasOrbitalUxPanel";
import { StudioCutRhythmPromoDirectorPanel } from "../cut-rhythm-promo-director/StudioCutRhythmPromoDirectorPanel";
import { StudioErgonomicsMasterPanel } from "../ergonomics-shortcut-master/StudioErgonomicsMasterPanel";
import { StudioFocusPanHapticPanel } from "../focus-pan-haptic-studio";
import { StudioHandcraftedAtelierPanel } from "../ergonomic-motion-tuning/StudioHandcraftedAtelierPanel";
import { StudioLocalCreatorCopilotPanel } from "../local-creator-copilot/StudioLocalCreatorCopilotPanel";
import { StudioMobileThumbzonePanel } from "../mobile-thumbzone-studio-ux";
import { StudioOnboardingDioramaPanel } from "../onboarding-diorama-craft/StudioOnboardingDioramaPanel";
import { StudioOneshotCutDirectorPanel } from "../oneshot-cut-director";
import { StudioSketchTo3dStagePanel } from "../sketch-to-3d-stage/StudioSketchTo3dStagePanel";
import { StudioSpatialDeviceHubPanel } from "../spatial-device-routing/StudioSpatialDeviceHubPanel";
import { StudioEffortlessUxAndCrewPanel } from "../radial-hud-crew-assist";
import { StudioFeatureAtlasPanel } from "../feature-catalog/StudioFeatureAtlasPanel";
import { StudioAdaptiveMotionAndStylePanel } from "../adaptive-chrome-steering";
import { StudioPerfDoctorPanel } from "../performance-diagnostics/StudioPerfDoctorPanel";
import { StudioSemanticMentorTriagePanel } from "../semantic-triage-ergonomics";
import { SubRouterArchitecturePanel } from "../subrouter-scroll-transitions";
import { StudioStylusDigitizerPanel } from "../drawing/stylus-hardware-check/StudioStylusDigitizerPanel";
import { StudioStylusNeuralCompensationPanel } from "../stylus-neural-compensation";
import { StudioToonMeshAndCutLockPanel } from "../p2p-cutlock-ledger/StudioToonMeshAndCutLockPanel";
import { StudioSpatialStagePanel } from "../virtual-space-spatial/StudioSpatialStagePanel";
import { StudioVoiceToBalloonPanel } from "../voice-to-balloon-layout/StudioVoiceToBalloonPanel";
import { StudioVrmNaturalRigPanel } from "../vrm-natural-rig/StudioVrmNaturalRigPanel";
import { StudioWebtoonContinuityGuardPanel } from "../webtoon-continuity-guard/StudioWebtoonContinuityGuardPanel";
import { StudioProductionGoodsPanel } from "../webtoon-production-goods/StudioProductionGoodsPanel";
import { StudioRetentionBgmAcademyPanel } from "../webtoon-retention-bgm/StudioRetentionBgmAcademyPanel";
import { StudioSignatureWebtoonLabPanel } from "../webtoon-signature-styles/StudioSignatureWebtoonLabPanel";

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
