import { LifeBuoy } from "lucide-react";
import type { ReactNode, RefObject } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import { SpaceCalmDock } from "./hud/SpaceCalmDock";
import { SpaceChatInput } from "./hud/SpaceChatInput";
import { SpaceContextSuggestion } from "./hud/SpaceContextSuggestion";
import { SpaceDock, type SpaceDockSelf } from "./hud/SpaceDock";
import { SpaceFocusChip } from "./hud/SpaceFocusChip";
import { SpaceInteractPrompt, type SpaceInteractTarget } from "./hud/SpaceInteractPrompt";
import { SpaceMobileDock } from "./hud/SpaceMobileDock";
import { SpaceMovementStatus } from "./hud/SpaceMovementStatus";
import {
  emitSpaceStatusExtrasChange,
  writeSpaceStatusUrgency,
  type SpaceDockMenuItem,
  type SpaceStatusOption,
  type SpaceStatusUrgency,
} from "./hud/space-dock-model";
import { spaceHudChatHintBlocked } from "./hud/space-hud-priority";
import type { StudioVirtualStageKind } from "./office2d/studio-virtual-space-stage-mode";
import type { useVirtualSpaceOverlays } from "./state/use-virtual-space-overlays";
import type { useVirtualSpaceSocialAndMedia } from "./state/use-virtual-space-social-and-media";
import type { StudioVirtualArtStyleKey } from "./studio-virtual-space-art-style";
import type { StudioContextSuggestion } from "./studio-virtual-space-context-suggestions";
import type { StudioSpaceEmoteId } from "./studio-virtual-space-emote-catalog";
import type { StudioVirtualSpaceEngineBridge } from "./studio-virtual-space-engine-bridge";
import type { StudioFocusSession } from "./studio-virtual-space-focus-session";
import type { StudioFollowConfig } from "./studio-virtual-space-follow";
import { SIDE_PANEL_ID } from "./studio-virtual-space-page-helpers";

export interface VirtualSpaceBottomHudProps {
  readonly personal: boolean;
  readonly desktop: boolean;
  readonly touch: boolean;
  readonly toolsExpanded: boolean;
  readonly worldReady: boolean;
  readonly authoringMode: boolean;
  readonly stageKind: StudioVirtualStageKind;
  readonly artStyle: StudioVirtualArtStyleKey;
  readonly stuck: boolean;
  readonly ghostMode: boolean;
  readonly onDisableGhostMode: () => void;
  readonly followingName: string | null;
  readonly followConfig: StudioFollowConfig;
  readonly onUpdateFollowConfig: (patch: Partial<StudioFollowConfig>) => void;
  readonly statusUrgency: SpaceStatusUrgency;
  readonly focusSession: StudioFocusSession;
  readonly focusNow: number;
  readonly onPauseFocus: () => void;
  readonly onResumeFocus: () => void;
  readonly onStopFocus: () => void;
  readonly onCompleteFocusNow: () => void;
  readonly activeSuggestion: StudioContextSuggestion | null;
  readonly onAcceptSuggestion: () => void;
  readonly onDismissSuggestion: () => void;
  readonly interactTarget: SpaceInteractTarget | null;
  readonly onActivateInteract: () => void;
  readonly blockingOpen: boolean;
  readonly chatOpen: boolean;
  readonly onChatInputChange: (typing: boolean) => void;
  readonly onSendChatMessage: (text: string) => void;
  readonly onOpenTalk: () => void;
  readonly onOpenInvite: () => void;
  readonly overlays: ReturnType<typeof useVirtualSpaceOverlays>;
  readonly socialAndMedia: ReturnType<typeof useVirtualSpaceSocialAndMedia>;
  readonly engineBridge: StudioVirtualSpaceEngineBridge;
  readonly selfDock: SpaceDockSelf;
  readonly dockMedia: {
    readonly available: boolean;
    readonly onOpen: () => void;
    readonly micOn: boolean;
    readonly cameraOn: boolean;
    readonly screenOn: boolean;
    readonly onMic?: () => void;
    readonly onCamera?: () => void;
    readonly onScreen?: () => void;
  };
  readonly peopleBadge: { readonly nearby: number; readonly incoming: number };
  readonly moreItems: readonly SpaceDockMenuItem[];
  readonly calmMoreItems: readonly SpaceDockMenuItem[];
  readonly workLauncher: ReactNode;
  readonly desktopDockRef: RefObject<HTMLDivElement | null>;
  readonly mobileDockRef: RefObject<HTMLElement | null>;
  readonly onStatus: (option: SpaceStatusOption) => void;
  readonly onEmote: (id: StudioSpaceEmoteId) => void;
  readonly onCancelFollowing: () => void;
  readonly onExitSpace: () => void;
}

/**
 * 가상 작업실 하단 상태 프롬프트 및 Calm/Desktop/Mobile 도크 영역.
 * StudioVirtualSpacePage에서 분리해 100dvh 스테이지 무결성과 파일 크기 상한을 지킨다.
 */
export function VirtualSpaceBottomHud({
  personal,
  desktop,
  touch,
  toolsExpanded,
  worldReady,
  authoringMode,
  stageKind,
  artStyle,
  stuck,
  ghostMode,
  onDisableGhostMode,
  followingName,
  followConfig,
  onUpdateFollowConfig,
  statusUrgency,
  focusSession,
  focusNow,
  onPauseFocus,
  onResumeFocus,
  onStopFocus,
  onCompleteFocusNow,
  activeSuggestion,
  onAcceptSuggestion,
  onDismissSuggestion,
  interactTarget,
  onActivateInteract,
  blockingOpen,
  chatOpen,
  onChatInputChange,
  onSendChatMessage,
  onOpenTalk,
  onOpenInvite,
  overlays,
  socialAndMedia,
  engineBridge,
  selfDock,
  dockMedia,
  peopleBadge,
  moreItems,
  calmMoreItems,
  workLauncher,
  desktopDockRef,
  mobileDockRef,
  onStatus,
  onEmote,
  onCancelFollowing,
  onExitSpace,
}: VirtualSpaceBottomHudProps) {
  const bt = useBilingual("StudioVirtualSpaceExperience");

  return (
    <>
      <div className="space-hud__prompts">
        <SpaceMovementStatus
          followingName={followingName}
          sharedActivity={socialAndMedia.sharedActivity}
          socialRequests={socialAndMedia.socialSnapshot.requests}
          config={followConfig}
          cameraPan={engineBridge.cameraPan}
          whisperPeerName={socialAndMedia.proximityScope.whisperPeerName}
          proximityRange={personal ? "standard" : socialAndMedia.proximityScope.proximityRange}
          statusUrgency={statusUrgency}
          onResetStatusUrgency={() => {
            writeSpaceStatusUrgency("normal");
            emitSpaceStatusExtrasChange();
          }}
          onStopFollowing={onCancelFollowing}
          onStopLeading={socialAndMedia.finishSharedActivity}
          onStopWhisper={() => socialAndMedia.proximityScope.setWhisperPeerId(null)}
          onResetProximityRange={() => socialAndMedia.proximityScope.setProximityRange("standard")}
          onConfig={onUpdateFollowConfig}
          onRecentered={() => engineBridge.focusWorld()}
        />
        {stuck ? (
          <button
            type="button"
            className="space-status-chip space-status-chip--warn"
            data-space-interactive="true"
            onClick={() => engineBridge.requestUnstuck()}
          >
            <LifeBuoy size={16} aria-hidden />
            {bt("끼었나요? 제자리로 이동", "Stuck? Move to safe spot")}
          </button>
        ) : null}
        {ghostMode ? (
          <div className="space-status-chip" data-space-interactive="true">
            <p role="status">{bt("고스트 모드 · 벽과 사람을 통과해요 (G)", "Ghost mode (G)")}</p>
            <button
              type="button"
              data-testid="space-ghost-mode-off-btn"
              className="space-pill-button"
              onClick={onDisableGhostMode}
            >
              {bt("끄기", "Off")}
            </button>
          </div>
        ) : null}
        {worldReady && !authoringMode ? (
          <SpaceFocusChip
            session={focusSession}
            now={focusNow}
            onPause={onPauseFocus}
            onResume={onResumeFocus}
            onStop={onStopFocus}
            onCompleteNow={onCompleteFocusNow}
            onEmote={onEmote}
          />
        ) : null}
        {worldReady && !authoringMode && activeSuggestion ? (
          <SpaceContextSuggestion
            suggestion={activeSuggestion}
            onAccept={onAcceptSuggestion}
            onDismiss={onDismissSuggestion}
          />
        ) : null}
        {worldReady ? (
          <SpaceInteractPrompt target={interactTarget} touch={touch} onActivate={onActivateInteract} />
        ) : null}
        {toolsExpanded && worldReady && !desktop ? (
          <SpaceChatInput
            blocked={spaceHudChatHintBlocked({
              surfaceOpen:
                blockingOpen ||
                overlays.panel !== null ||
                overlays.dockPopover !== null ||
                overlays.mapOpen ||
                overlays.helpOpen,
              chatPanelOpen: chatOpen,
              touch,
            })}
            touch={touch}
            onTypingChange={onChatInputChange}
            onSend={onSendChatMessage}
            onClosed={() => engineBridge.focusWorld()}
          />
        ) : null}
      </div>
      {!toolsExpanded ? (
        <SpaceCalmDock
          popover={overlays.dockPopover}
          moreItems={calmMoreItems}
          dockRef={mobileDockRef}
          characterOpen={overlays.panel === "build"}
          themeOpen={overlays.panel === "settings"}
          mapOpen={overlays.mapOpen}
          onPopover={overlays.setDockPopover}
          onEmote={onEmote}
          onTalk={onOpenTalk}
          onCharacter={() => {
            overlays.setDockPopover(null);
            overlays.setPanel(overlays.panel === "build" ? null : "build");
          }}
          onTheme={() => {
            overlays.setDockPopover(null);
            overlays.setPanel(overlays.panel === "settings" ? null : "settings");
          }}
          onMap={() => {
            overlays.setDockPopover(null);
            overlays.toggleMap();
          }}
          onInvite={onOpenInvite}
        />
      ) : desktop ? (
        <SpaceDock
          personal={personal}
          stageKind={stageKind}
          artStyle={artStyle}
          self={selfDock}
          media={dockMedia}
          panel={overlays.panel}
          mapOpen={overlays.mapOpen}
          peopleBadge={peopleBadge}
          popover={overlays.dockPopover}
          moreItems={moreItems}
          workLauncher={workLauncher}
          panelId={SIDE_PANEL_ID}
          dockRef={desktopDockRef}
          proximityRange={personal ? undefined : socialAndMedia.proximityScope.proximityRange}
          onProximityRange={personal ? undefined : socialAndMedia.proximityScope.setProximityRange}
          statusExpiryMinutes={socialAndMedia.proximityScope.statusExpiryMinutes}
          onStatusExpiry={socialAndMedia.proximityScope.setStatusExpiryMinutes}
          onPopover={overlays.setDockPopover}
          onStatus={onStatus}
          onEditCharacter={() => overlays.setPanel("build")}
          onEmote={onEmote}
          onTogglePanel={overlays.togglePanel}
          onToggleMap={overlays.toggleMap}
          onExit={onExitSpace}
        />
      ) : (
        <SpaceMobileDock
          popover={overlays.dockPopover}
          peopleBadge={peopleBadge}
          peopleOpen={overlays.panel === "people"}
          mapOpen={overlays.mapOpen}
          moreItems={moreItems}
          workLauncher={workLauncher}
          dockRef={mobileDockRef}
          onPopover={overlays.setDockPopover}
          onEmote={onEmote}
          onTogglePeople={() => overlays.togglePanel("people")}
          onToggleMap={overlays.toggleMap}
        />
      )}
    </>
  );
}
