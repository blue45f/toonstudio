import type { ReactNode } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import { StudioVirtualSpaceMegaphoneBanner } from "./StudioVirtualSpaceMegaphoneBanner";
import { SpaceEventBanner } from "./hud/SpaceEventBanner";
import { SpaceProximityStrip, type SpaceNearbyNpcCard, type SpaceNearbyPerson } from "./hud/SpaceProximityStrip";
import { SpaceProximityVideo } from "./hud/SpaceProximityVideo";
import { SpaceRequestToast } from "./hud/SpaceRequestToast";
import { SpaceToasts } from "./hud/SpaceToasts";
import { SpaceTownBanner } from "./hud/SpaceTownBanner";
import { SpaceCelebrationRibbon } from "./hud/SpaceWorkStatusBar";
import { spaceHudShowsEventBanner } from "./hud/space-hud-priority";
import type { SpaceToast } from "./hud/use-space-toasts";
import type { SpaceUiBanner } from "./hud/use-space-ui-events";
import type { StudioVirtualStageKind } from "./office2d/studio-virtual-space-stage-mode";
import type { useVirtualSpaceSocialAndMedia } from "./state/use-virtual-space-social-and-media";
import type { StudioVirtualArtStyleKey } from "./studio-virtual-space-art-style";
import type { StudioVirtualSpaceNearbyNpc } from "./studio-virtual-space-engine-events";
import type { StudioEntryCodeRecord } from "./studio-virtual-space-entry-code";
import type { StudioVirtualSpacePoint } from "./studio-virtual-space-model";
import type { StudioVirtualWorkspacePanel } from "./studio-virtual-space-panel-scope";
import type { StudioCelebrationEvent } from "./studio-virtual-space-work-status";
import type { StudioWorldInteractionDefinition, StudioWorldNpcDefinition } from "./studio-virtual-space-world-manifest";
import type { StudioVirtualInviteIssuanceStatus } from "./use-studio-virtual-space-invite-code";

export interface VirtualSpaceTopCenterHudProps {
  readonly personal: boolean;
  readonly desktop: boolean;
  readonly worldReady: boolean;
  readonly tourOpen: boolean;
  readonly stageKind: StudioVirtualStageKind;
  readonly artStyle: StudioVirtualArtStyleKey;
  readonly localName: string;
  readonly selfPoint: StudioVirtualSpacePoint;
  readonly celebrationEvent: StudioCelebrationEvent | null;
  readonly onDismissCelebration: () => void;
  readonly worldRuleGateElement: ReactNode;
  readonly banner: SpaceUiBanner | null;
  readonly onDismissBanner: () => void;
  readonly socialAndMedia: ReturnType<typeof useVirtualSpaceSocialAndMedia>;
  readonly incomingRequests: ReturnType<typeof useVirtualSpaceSocialAndMedia>["socialSnapshot"]["requests"];
  readonly proximityWaitingReason: string | null;
  readonly nearbyPeopleCards: readonly SpaceNearbyPerson[];
  readonly nearbyNpcCards: readonly SpaceNearbyNpcCard[];
  readonly socialDisabledReason: string | null;
  readonly followingPeerId: string | null;
  readonly nearbyNpcs: readonly StudioVirtualSpaceNearbyNpc[];
  readonly inviteSurfaceOpen: boolean;
  readonly inviteHostedEligible: boolean;
  readonly inviteStatus: StudioVirtualInviteIssuanceStatus;
  readonly inviteRecord: StudioEntryCodeRecord;
  readonly onReissueInvite: (force: boolean) => void;
  readonly toasts: readonly SpaceToast[];
  readonly onDismissToast: (id: string) => void;
  readonly onOpenPanel: (panel: StudioVirtualWorkspacePanel) => void;
  readonly onOpenTheater: () => void;
  readonly onCowork: (peerId: string | null) => void;
  readonly onToggleFollow: (peerId: string) => void;
  readonly onNpcInteract: (
    interaction: StudioWorldInteractionDefinition,
    npc: StudioWorldNpcDefinition,
  ) => void;
}

/**
 * 가상 작업실 상단 중앙 HUD 알림·근접 스트립·초대 코드 상태 묶음.
 * StudioVirtualSpacePage의 800줄 상한을 안정적으로 지키기 위해 분리했다.
 */
export function VirtualSpaceTopCenterHud({
  personal,
  desktop,
  worldReady,
  tourOpen,
  stageKind,
  artStyle,
  localName,
  selfPoint,
  celebrationEvent,
  onDismissCelebration,
  worldRuleGateElement,
  banner,
  onDismissBanner,
  socialAndMedia,
  incomingRequests,
  proximityWaitingReason,
  nearbyPeopleCards,
  nearbyNpcCards,
  socialDisabledReason,
  followingPeerId,
  nearbyNpcs,
  inviteSurfaceOpen,
  inviteHostedEligible,
  inviteStatus,
  inviteRecord,
  onReissueInvite,
  toasts,
  onDismissToast,
  onOpenPanel,
  onOpenTheater,
  onCowork,
  onToggleFollow,
  onNpcInteract,
}: VirtualSpaceTopCenterHudProps) {
  const bt = useBilingual("StudioVirtualSpaceExperience");

  return (
    <>
      <SpaceCelebrationRibbon event={celebrationEvent} onDismiss={onDismissCelebration} />
      {worldRuleGateElement}
      <SpaceTownBanner
        personal={personal}
        spotlightActive={Boolean(socialAndMedia.spotlightEventId)}
        onStopSpotlight={socialAndMedia.stopSpotlight}
        onViewTown={() => onOpenPanel("town")}
      />
      {spaceHudShowsEventBanner({ desktop, coachOpen: worldReady && tourOpen }) ? (
        <SpaceEventBanner banner={banner} onDismiss={onDismissBanner} />
      ) : null}
      {!personal ? (
        <SpaceRequestToast
          requests={incomingRequests}
          greetings={socialAndMedia.socialSnapshot.greetings}
          acceptDisabledReason={
            socialAndMedia.socialFocused
              ? bt("집중·자리 비움 중에는 수락할 수 없어요", "Cannot accept while focusing")
              : null
          }
          onRespond={socialAndMedia.respondToRequest}
          onOpenPeople={() => onOpenPanel("people")}
          onWaveBack={socialAndMedia.waveTo}
          onApproach={socialAndMedia.approachOfficePeer}
        />
      ) : null}
      <SpaceProximityVideo
        phase={socialAndMedia.proximity.phase}
        snapshot={socialAndMedia.proximity.snapshot}
        busy={socialAndMedia.proximity.busy}
        scopeNames={socialAndMedia.proximityScope.scopeNames}
        selfName={localName}
        waitingReason={proximityWaitingReason}
        listenerPose={{ point: selfPoint, cameraYawRadians: 0 }}
        peerPointsById={socialAndMedia.peerPointsById}
        onToggleCamera={socialAndMedia.proximity.toggleCamera}
        onToggleMic={socialAndMedia.toggleMicByUser}
        onToggleScreen={socialAndMedia.proximity.toggleScreen}
        onStop={socialAndMedia.proximity.stop}
        onOpenTheater={onOpenTheater}
      />
      {worldReady ? (
        <SpaceProximityStrip
          stageKind={stageKind}
          people={nearbyPeopleCards}
          npcs={nearbyNpcCards}
          artStyle={artStyle}
          socialDisabled={socialDisabledReason}
          followingPeerId={followingPeerId}
          whisperPeerId={socialAndMedia.proximityScope.whisperPeerId}
          onCowork={onCowork}
          onWhisper={socialAndMedia.proximityScope.toggleWhisper}
          onWave={socialAndMedia.waveTo}
          onTalk={(id) => socialAndMedia.requestActivity(id, "talk")}
          onFollow={onToggleFollow}
          onNpcTalk={(id) => {
            const matched = nearbyNpcs.find((item) => item.id === id);
            if (matched?.interaction) onNpcInteract(matched.interaction, matched.npc);
          }}
        />
      ) : null}
      {socialAndMedia.megaphone.snapshot.status === "broadcasting" &&
      !socialAndMedia.megaphoneBannerDismissed ? (
        <StudioVirtualSpaceMegaphoneBanner
          snapshot={socialAndMedia.megaphone.snapshot}
          scope={socialAndMedia.megaphone.snapshot.scope}
          onDismiss={() => socialAndMedia.setMegaphoneBannerDismissed(true)}
        />
      ) : null}
      {inviteSurfaceOpen && inviteHostedEligible ? (
        <div
          className={
            inviteStatus === "local-fallback"
              ? "space-status-chip space-status-chip--warn"
              : "space-status-chip"
          }
          data-space-interactive="true"
          data-testid="vspace-invite-status-badge"
          data-invite-status={inviteStatus}
        >
          <p role="status">
            {inviteStatus === "server-live"
              ? bt(
                  `서버 입장코드 인증 활성 (${inviteRecord.code})`,
                  `Server entry code verified (${inviteRecord.code})`,
                )
              : inviteStatus === "issuing"
                ? bt("서버 입장코드 발급 중…", "Issuing server entry code…")
                : bt(
                    "로컬 임시 코드 · 오프라인/비연결 상태에서는 게스트 입장이 제한돼요",
                    "Local fallback code · Guest verification unavailable offline",
                  )}
          </p>
          {inviteStatus === "local-fallback" || inviteStatus === "server-live" ? (
            <button
              type="button"
              data-testid="vspace-invite-reissue-btn"
              className="space-pill-button"
              onClick={() => onReissueInvite(true)}
            >
              {inviteStatus === "local-fallback" ? bt("다시 발급", "Retry") : bt("새 코드", "New code")}
            </button>
          ) : null}
        </div>
      ) : null}
      <SpaceToasts toasts={toasts} onDismiss={onDismissToast} />
    </>
  );
}
