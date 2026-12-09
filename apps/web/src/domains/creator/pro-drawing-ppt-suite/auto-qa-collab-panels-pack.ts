/**
 * 자동 QA·결재·협업·연출 허브 지연 로드 통합 패널 팩.
 * - 기본 탭(`AutoQaPixelScannerPanel`)을 제외한 모든 서브 패널을 단일 지연 청크로 묶는다.
 */
import "../balloon-sfx-placement-proposer";
import "../color-script-accessibility-lab";
import "../crosscut-modelsheet-drift-coach";
import "../distributed-render-semantic-vcs";
import "../episode-pacing-thumbnail-lab";
import "../mobile-reader-preview-sim";
import "../movingtoon-reels-studio";
import "../story-simulpub-provenance";
import "../virtual-space-living";
import "../visual-pin-review-studio";
import "../webtoon-audio-cue-director";
import "../webtoon-cinematography-director";
import "../webtoon-panel-rhythm-studio";

import { lazyRetry } from "@/shared/lib/lazy-retry";
import { AutoQaContinuityPanel } from "../auto-qa-continuity/AutoQaContinuityPanel";
import { AutoQaLayoutSpecPanel } from "../auto-qa-layout-spec/AutoQaLayoutSpecPanel";
import { StudioBalloonSfxProposerPanel } from "../balloon-sfx-placement-proposer/StudioBalloonSfxProposerPanel";
import { CollabSignoffHubPanel } from "../collab-signoff-hub/CollabSignoffHubPanel";
import { StudioColorScriptLabPanel } from "../color-script-accessibility-lab/StudioColorScriptLabPanel";
import { StudioModelSheetDriftCoachPanel } from "../crosscut-modelsheet-drift-coach/StudioModelSheetDriftCoachPanel";
import { StudioDistributedCrdtSyncPanel } from "../distributed-crdt-tile-sync";
import { StudioRenderFarmVcsPanel } from "../distributed-render-semantic-vcs/StudioRenderFarmVcsPanel";
import { StudioEpisodePacingThumbnailPanel } from "../episode-pacing-thumbnail-lab/StudioEpisodePacingThumbnailPanel";
import { StudioHumanInkLedgerPanel } from "../human-ink-provenance-ledger";
import { StudioLiveLayerSeatDivisionBench } from "../live/StudioLiveLayerSeatDivisionBench";
import { StudioLoomOfflineCollabPanel } from "../loom-offline-realtime-collab";
import { StudioMobileReaderPreviewPanel } from "../mobile-reader-preview-sim/StudioMobileReaderPreviewPanel";
import { StudioMovingtoonReelsPanel } from "../movingtoon-reels-studio/StudioMovingtoonReelsPanel";
import { StudioOneLineOrchestratorPanel } from "../oneline-multi-advisor-chain";
import { StudioScrollPacingComposerPanel } from "../scroll-pacing-tension-composer";
import { StudioShaderPrewarmWebCodecsPanel } from "../shader-prewarm-webcodecs";
import { StudioStorySimulpubPanel } from "../story-simulpub-provenance/StudioStorySimulpubPanel";
import { StudioVirtualSpaceLivingPanel } from "../virtual-space-living/StudioVirtualSpaceLivingPanel";
import { StudioVisualPinReviewPanel } from "../visual-pin-review-studio/StudioVisualPinReviewPanel";
import { StudioWebRtcMirrorAndVoicePanel } from "../webrtc-live-mirror-and-voice-director";
import { StudioWebtoonAudioCuePanel } from "../webtoon-audio-cue-director/StudioWebtoonAudioCuePanel";
import { StudioCinematographyDirectorPanel } from "../webtoon-cinematography-director/StudioCinematographyDirectorPanel";
import { StudioWebtoonPanelRhythmPanel } from "../webtoon-panel-rhythm-studio/StudioWebtoonPanelRhythmPanel";

const StudioAiQaCompliancePanel = lazyRetry(() => import("../ai-qa-compliance/StudioAiQaCompliancePanel").then(module => ({ default: module.StudioAiQaCompliancePanel })), "StudioAiQaCompliancePanel");

export const AUTO_QA_COLLAB_PANELS = {
  StudioAiQaCompliancePanel,
  AutoQaContinuityPanel,
  AutoQaLayoutSpecPanel,
  StudioBalloonSfxProposerPanel,
  CollabSignoffHubPanel,
  StudioColorScriptLabPanel,
  StudioModelSheetDriftCoachPanel,
  StudioDistributedCrdtSyncPanel,
  StudioRenderFarmVcsPanel,
  StudioEpisodePacingThumbnailPanel,
  StudioHumanInkLedgerPanel,
  StudioLiveLayerSeatDivisionBench,
  StudioLoomOfflineCollabPanel,
  StudioMobileReaderPreviewPanel,
  StudioMovingtoonReelsPanel,
  StudioOneLineOrchestratorPanel,
  StudioScrollPacingComposerPanel,
  StudioShaderPrewarmWebCodecsPanel,
  StudioStorySimulpubPanel,
  StudioVirtualSpaceLivingPanel,
  StudioVisualPinReviewPanel,
  StudioWebRtcMirrorAndVoicePanel,
  StudioWebtoonAudioCuePanel,
  StudioCinematographyDirectorPanel,
  StudioWebtoonPanelRhythmPanel,
} as const;

export {
  StudioAiQaCompliancePanel,
  AutoQaContinuityPanel,
  AutoQaLayoutSpecPanel,
  StudioBalloonSfxProposerPanel,
  CollabSignoffHubPanel,
  StudioColorScriptLabPanel,
  StudioModelSheetDriftCoachPanel,
  StudioDistributedCrdtSyncPanel,
  StudioRenderFarmVcsPanel,
  StudioEpisodePacingThumbnailPanel,
  StudioHumanInkLedgerPanel,
  StudioLiveLayerSeatDivisionBench,
  StudioLoomOfflineCollabPanel,
  StudioMobileReaderPreviewPanel,
  StudioMovingtoonReelsPanel,
  StudioOneLineOrchestratorPanel,
  StudioScrollPacingComposerPanel,
  StudioShaderPrewarmWebCodecsPanel,
  StudioStorySimulpubPanel,
  StudioVirtualSpaceLivingPanel,
  StudioVisualPinReviewPanel,
  StudioWebRtcMirrorAndVoicePanel,
  StudioWebtoonAudioCuePanel,
  StudioCinematographyDirectorPanel,
  StudioWebtoonPanelRhythmPanel,
};
