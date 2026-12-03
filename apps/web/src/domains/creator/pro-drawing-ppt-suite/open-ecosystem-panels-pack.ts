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
import "../offline-crdt-resilience";
import "../pro-digitizer-hid-engine";
import "../rights-settlement-watermark";
import "../spatial-wearable-studio";
import "../streaming-export-budgeter";
import "../style-shader-pack-exchange";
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
import { StudioOfflineResiliencePanel } from "../offline-crdt-resilience/StudioOfflineResiliencePanel";
import { StudioOpenEcosystemPanel } from "../open-ecosystem-bridge/StudioOpenEcosystemPanel";
import { StudioOpenStandardsPublishPanel } from "../open-standards-publish/StudioOpenStandardsPublishPanel";
import { StudioOrgWorldview3dPanel } from "../org-worldview-3d-ecosystem";
import { StudioProDigitizerCalibratorPanel } from "../pro-digitizer-hid-engine/StudioProDigitizerCalibratorPanel";
import { StudioRightsWatermarkGatePanel } from "../rights-settlement-watermark/StudioRightsWatermarkGatePanel";
import { StudioRustExpansionArchitectPanel } from "../rust-full-expansion-planner";
import { StudioRustHotspotPorterPanel } from "../rust-hotspot-parity-porter";
import { StudioSpatialWearablePanel } from "../spatial-wearable-studio/StudioSpatialWearablePanel";
import { StudioStreamingExportBudgeterPanel } from "../streaming-export-budgeter/StudioStreamingExportBudgeterPanel";
import { StudioDagTimelineAndCutPatchPanel } from "../studio-dag-timeline-and-cut-patch";
import { StudioDeploySecretMapBoard } from "../studio-deploy-secret-map-board";
import { StudioFleetShieldPanel } from "../studio-fleet-shield/StudioFleetShieldPanel";
import { StudioIpDealroomStoryFandomPanel } from "../studio-ip-dealroom-story-and-fandom";
import { StudioMasterAtlasAndP2pMeshPanel } from "../studio-master-atlas-and-p2p-mesh";
import { StudioProductionSafetyAndMerchPanel } from "../studio-production-safety-and-merch-pipeline";
import { StudioInfraArchitecturePage } from "../studio-zero-overage-infra";
import { StudioStyleShaderPackExchangePanel } from "../style-shader-pack-exchange/StudioStyleShaderPackExchangePanel";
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
