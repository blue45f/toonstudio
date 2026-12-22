/**
 * 자동 QA·결재·협업·연출 허브 지연 로드 통합 패널 팩.
 * - 기본 탭(`AutoQaPixelScannerPanel`)과 자기 청크를 따로 두는 `StudioAiQaCompliancePanel`을 제외한
 *   모든 서브 패널을 단일 지연 청크로 묶는다.
 * - 허브가 여기 있는 패널을 `lazy`로 감싸므로 이 파일은 `lazy` 컴포넌트를 내보내지 않는다.
 *   두 번 감싸면 React가 그리지 못해 작업실 화면 전체가 오류 화면으로 바뀐다.
 */
import "../balloon-sfx-placement-proposer";
import "../color-script-accessibility";
import "../crosscut-modelsheet-drift-coach";
import "../distributed-render-semantic-vcs";
import "../episode-pacing-thumbnail";
import "../mobile-reader-preview-sim";
import "../movingtoon-reels-studio";
import "../story-simulpub-provenance";
import "../virtual-space/ambient-avatar-room";
import "../review/visual-pin-board";
import "../webtoon-audio-cue-director";
import "../webtoon-cinematography-director";
import "../webtoon-panel-rhythm-studio";

import { AutoQaContinuityPanel } from "../auto-qa-continuity/AutoQaContinuityPanel";
import { AutoQaLayoutSpecPanel } from "../auto-qa-layout-spec/AutoQaLayoutSpecPanel";
import { StudioBalloonSfxProposerPanel } from "../balloon-sfx-placement-proposer/StudioBalloonSfxProposerPanel";
import { CollabSignoffHubPanel } from "../collab-signoff/CollabSignoffHubPanel";
import { StudioColorScriptLabPanel } from "../color-script-accessibility/StudioColorScriptLabPanel";
import { StudioModelSheetDriftCoachPanel } from "../crosscut-modelsheet-drift-coach/StudioModelSheetDriftCoachPanel";
import { StudioDistributedCrdtSyncPanel } from "../offline/distributed-tile-sync";
import { StudioRenderFarmVcsPanel } from "../distributed-render-semantic-vcs/StudioRenderFarmVcsPanel";
import { StudioEpisodePacingThumbnailPanel } from "../episode-pacing-thumbnail/StudioEpisodePacingThumbnailPanel";
import { StudioHumanInkLedgerPanel } from "../human-ink-provenance-ledger";
import { StudioLiveLayerSeatDivisionBench } from "../live/StudioLiveLayerSeatDivisionBench";
import { StudioLoomOfflineCollabPanel } from "../offline/realtime-collab";
import { StudioMobileReaderPreviewPanel } from "../mobile-reader-preview-sim/StudioMobileReaderPreviewPanel";
import { StudioMovingtoonReelsPanel } from "../movingtoon-reels-studio/StudioMovingtoonReelsPanel";
import { StudioOneLineOrchestratorPanel } from "../oneline-multi-advisor-chain";
import { StudioScrollPacingComposerPanel } from "../scroll-pacing-tension-composer";
import { StudioShaderPrewarmWebCodecsPanel } from "../shader-prewarm-webcodecs";
import { StudioStorySimulpubPanel } from "../story-simulpub-provenance/StudioStorySimulpubPanel";
import { StudioVirtualSpaceLivingPanel } from "../virtual-space/ambient-avatar-room/StudioVirtualSpaceLivingPanel";
import { StudioVisualPinReviewPanel } from "../review/visual-pin-board/StudioVisualPinReviewPanel";
import { StudioWebRtcMirrorAndVoicePanel } from "../live/webrtc-mirror-voice";
import { StudioWebtoonAudioCuePanel } from "../webtoon-audio-cue-director/StudioWebtoonAudioCuePanel";
import { StudioCinematographyDirectorPanel } from "../webtoon-cinematography-director/StudioCinematographyDirectorPanel";
import { StudioWebtoonPanelRhythmPanel } from "../webtoon-panel-rhythm-studio/StudioWebtoonPanelRhythmPanel";

export const AUTO_QA_COLLAB_PANELS = {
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
