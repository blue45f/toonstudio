/**
 * 개방형 워크플로우·출고·실리콘·인프라 허브 지연 로드 통합 패널 팩.
 * - 기본 탭(`StudioDynamicWorkflowPanel`)을 제외한 모든 서브 패널을 단일 지연 청크로 묶는다.
 */
import "../ai-latent-storyboard";
import "../assistant-handoff-qa-kit";
import "../auto-style-dna-pipeline";
import "../collab-km-delta-sync";
import "../creator-monetization-planner";
import "../episode-color-script-harmonizer";
import "../global-ip-pitch-studio";
import "../offline/crdt-resilience";
import "../drawing/digitizer-calibration";
import "../rights-settlement-watermark";
import "../spatial-wearable-studio";
import "../streaming-export-budgeter";
import "../style-shader-exchange";
import "../webcodecs-opfs-engine";

import { StudioAiLatentStoryboardPanel } from "../ai-latent-storyboard/StudioAiLatentStoryboardPanel";
import { StudioAssistantHandoffKitPanel } from "../assistant-handoff-qa-kit/StudioAssistantHandoffKitPanel";
import { StudioAutoStyleDnaPipelinePanel } from "../auto-style-dna-pipeline/StudioAutoStyleDnaPipelinePanel";
import { StudioCollabKmSafeZonePanel } from "../collab-km-delta-sync/StudioCollabKmSafeZonePanel";
import { StudioCreatorMonetizationPanel } from "../creator-monetization-planner/StudioCreatorMonetizationPanel";
import { StudioEpisodeColorScriptPanel } from "../episode-color-script-harmonizer/StudioEpisodeColorScriptPanel";
import { StudioGlobalIpPitchPanel } from "../global-ip-pitch-studio/StudioGlobalIpPitchPanel";
import { StudioGlobalReflowDnaPanel } from "../global-reflow-dna/StudioGlobalReflowDnaPanel";
import { StudioHeterogeneousSiliconPanel } from "../heterogeneous-npu-runtime";
import { StudioMulticoreVelloSchedulerPanel } from "../multicore-gpu-vello-scheduler";
import { StudioOfflineResiliencePanel } from "../offline/crdt-resilience/StudioOfflineResiliencePanel";
import { StudioOpenEcosystemPanel } from "../open-ecosystem-bridge/StudioOpenEcosystemPanel";
import { StudioOpenStandardsPublishPanel } from "../publishing/open-standards/StudioOpenStandardsPublishPanel";
import { StudioOrgWorldview3dPanel } from "../org-worldview-3d-ecosystem";
import { StudioProDigitizerCalibratorPanel } from "../drawing/digitizer-calibration/StudioProDigitizerCalibratorPanel";
import { StudioRightsWatermarkGatePanel } from "../rights-settlement-watermark/StudioRightsWatermarkGatePanel";
import { StudioRustExpansionArchitectPanel } from "../rust-full-expansion-planner";
import { StudioRustHotspotPorterPanel } from "../rust-hotspot-parity-porter";
import { StudioSpatialWearablePanel } from "../spatial-wearable-studio/StudioSpatialWearablePanel";
import { StudioStreamingExportBudgeterPanel } from "../streaming-export-budgeter/StudioStreamingExportBudgeterPanel";
import { StudioDagTimelineAndCutPatchPanel } from "../dag-timeline-cut-patch";
import { StudioDeploySecretMapBoard } from "../deploy-secret-board";
import { StudioFleetShieldPanel } from "../fleet-resilience/StudioFleetShieldPanel";
import { StudioIpDealroomStoryFandomPanel } from "../ip-dealroom-watermark";
import { StudioMasterAtlasAndP2pMeshPanel } from "../atlas-p2p-mesh";
import { StudioProductionSafetyAndMerchPanel } from "../asset-lock-rating-forensics";
import { StudioInfraArchitecturePage } from "../quota-budget-guard";
import { StudioStyleShaderPackExchangePanel } from "../style-shader-exchange/StudioStyleShaderPackExchangePanel";
import { StudioToonSiliconPanel } from "../toon-silicon-runtime";
import { StudioWebcodecsOpfsPanel } from "../webcodecs-opfs-engine/StudioWebcodecsOpfsPanel";
import { StudioWebNnNpuThermalPanel } from "../webnn-npu-thermal-compiler";

export const OPEN_ECOSYSTEM_PANELS = {
  StudioAiLatentStoryboardPanel,
  StudioAssistantHandoffKitPanel,
  StudioAutoStyleDnaPipelinePanel,
  StudioCollabKmSafeZonePanel,
  StudioCreatorMonetizationPanel,
  StudioEpisodeColorScriptPanel,
  StudioGlobalIpPitchPanel,
  StudioGlobalReflowDnaPanel,
  StudioHeterogeneousSiliconPanel,
  StudioMulticoreVelloSchedulerPanel,
  StudioOfflineResiliencePanel,
  StudioOpenEcosystemPanel,
  StudioOpenStandardsPublishPanel,
  StudioOrgWorldview3dPanel,
  StudioProDigitizerCalibratorPanel,
  StudioRightsWatermarkGatePanel,
  StudioRustExpansionArchitectPanel,
  StudioRustHotspotPorterPanel,
  StudioSpatialWearablePanel,
  StudioStreamingExportBudgeterPanel,
  StudioDagTimelineAndCutPatchPanel,
  StudioDeploySecretMapBoard,
  StudioFleetShieldPanel,
  StudioIpDealroomStoryFandomPanel,
  StudioMasterAtlasAndP2pMeshPanel,
  StudioProductionSafetyAndMerchPanel,
  StudioInfraArchitecturePage,
  StudioStyleShaderPackExchangePanel,
  StudioToonSiliconPanel,
  StudioWebcodecsOpfsPanel,
  StudioWebNnNpuThermalPanel,
} as const;

export {
  StudioAiLatentStoryboardPanel,
  StudioAssistantHandoffKitPanel,
  StudioAutoStyleDnaPipelinePanel,
  StudioCollabKmSafeZonePanel,
  StudioCreatorMonetizationPanel,
  StudioEpisodeColorScriptPanel,
  StudioGlobalIpPitchPanel,
  StudioGlobalReflowDnaPanel,
  StudioHeterogeneousSiliconPanel,
  StudioMulticoreVelloSchedulerPanel,
  StudioOfflineResiliencePanel,
  StudioOpenEcosystemPanel,
  StudioOpenStandardsPublishPanel,
  StudioOrgWorldview3dPanel,
  StudioProDigitizerCalibratorPanel,
  StudioRightsWatermarkGatePanel,
  StudioRustExpansionArchitectPanel,
  StudioRustHotspotPorterPanel,
  StudioSpatialWearablePanel,
  StudioStreamingExportBudgeterPanel,
  StudioDagTimelineAndCutPatchPanel,
  StudioDeploySecretMapBoard,
  StudioFleetShieldPanel,
  StudioIpDealroomStoryFandomPanel,
  StudioMasterAtlasAndP2pMeshPanel,
  StudioProductionSafetyAndMerchPanel,
  StudioInfraArchitecturePage,
  StudioStyleShaderPackExchangePanel,
  StudioToonSiliconPanel,
  StudioWebcodecsOpfsPanel,
  StudioWebNnNpuThermalPanel,
};
