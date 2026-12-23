import type { ReactNode } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import { StudioVirtualSpaceMiniTour } from "./StudioVirtualSpaceGuide";
import { StudioVirtualSpaceSilentZoneBadge } from "./StudioVirtualSpaceSilentZoneBadge";
import { VirtualSpaceAmbientLoungeStrip } from "./VirtualSpaceAmbientLoungeStrip";
import type { SpaceAtmosphere } from "./hud/SpaceAtmosphereSettings";
import { SpaceDeadlineCountdownWidget } from "./hud/SpaceDeadlineCountdownWidget";
import { SpaceLocationChip } from "./hud/SpaceLocationChip";
import { SpaceTapHint } from "./hud/SpaceTapHint";
import { SpaceTopLeftWorkDrawer } from "./hud/SpaceTopLeftWorkDrawer";
import type { SoloBoardTab } from "./hud/VirtualSpaceStagePopovers";
import type { SpaceZoneWorkItem, SpaceZoneWorkKind, ZeroWalkShortcutItem } from "./hud/space-zone-workflow";
import type { useSpaceConnectionStatus } from "./hud/use-space-connection-status";
import type { useVirtualSpaceOverlays } from "./state/use-virtual-space-overlays";
import type { useVirtualSpaceSocialAndMedia } from "./state/use-virtual-space-social-and-media";
import type { StudioAtelierPulseSnapshot } from "./studio-virtual-space-atelier-pulse";
import type { StudioVirtualWorkspacePanel } from "./studio-virtual-space-panel-scope";
import type { StudioWebtoonWorkStatusId } from "./studio-virtual-space-work-status";
import type { useVirtualSpaceYjsDoc } from "./crdt/studio-virtual-space-yjs-doc";

export interface VirtualSpaceTopLeftHudProps {
  readonly toolsExpanded: boolean;
  readonly touch: boolean;
  readonly personal: boolean;
  readonly worldReady: boolean;
  readonly authoringMode: boolean;
  readonly spaceName: string;
  readonly locationZone: {
    readonly roomId: string | null;
    readonly labelKo: string;
    readonly labelEn: string;
    readonly privateZone: boolean;
  };
  readonly connection: ReturnType<typeof useSpaceConnectionStatus>;
  readonly atelierPulse: StudioAtelierPulseSnapshot;
  readonly profilePopover: ReactNode;
  readonly deadlines: ReturnType<typeof useVirtualSpaceYjsDoc>["state"]["deadlines"];
  readonly atmosphere: SpaceAtmosphere;
  readonly onChangeAtmosphere: (next: SpaceAtmosphere) => void;
  readonly soloBoardOpen: SoloBoardTab | null;
  readonly onToggleSoloBoard: (tab: SoloBoardTab) => void;
  readonly workStatusId: StudioWebtoonWorkStatusId | null;
  readonly onSelectWorkStatus: (next: StudioWebtoonWorkStatusId) => void;
  readonly focusActive: boolean;
  readonly onStartFocusSprint: () => void;
  readonly onCompleteCheckpoint: () => void;
  readonly zoneWorkKind: SpaceZoneWorkKind | null;
  readonly zoneWorkItems: readonly SpaceZoneWorkItem[];
  readonly zeroWalkShortcuts: readonly ZeroWalkShortcutItem[];
  readonly homeHeader?: ReactNode;
  readonly startGuideOpen: boolean;
  readonly officeStartNode: ReactNode;
  readonly overlays: ReturnType<typeof useVirtualSpaceOverlays>;
  readonly silentZone: ReturnType<typeof useVirtualSpaceSocialAndMedia>["silentZone"];
  readonly onExitSpace: () => void;
  readonly onPulseAction: () => void;
  readonly onShareScreen: () => void;
  readonly onZeroWalkShortcut: (shortcut: ZeroWalkShortcutItem) => void;
  readonly onOpenPanel: (panel: StudioVirtualWorkspacePanel) => void;
}

/**
 * 가상 작업실 좌상단 위치 칩 · 작업 도구 서랍(접이식 공간 음향 라운지 포함) · 정숙 구역 배지.
 * 100dvh 2D/3D 스테이지 시야를 유지하면서 StudioVirtualSpacePage 크기를 줄이기 위해 분리했다.
 */
export function VirtualSpaceTopLeftHud({
  toolsExpanded,
  touch,
  personal,
  worldReady,
  authoringMode,
  spaceName,
  locationZone,
  connection,
  atelierPulse,
  profilePopover,
  deadlines,
  atmosphere,
  onChangeAtmosphere,
  soloBoardOpen,
  onToggleSoloBoard,
  workStatusId,
  onSelectWorkStatus,
  focusActive,
  onStartFocusSprint,
  onCompleteCheckpoint,
  zoneWorkKind,
  zoneWorkItems,
  zeroWalkShortcuts,
  homeHeader,
  startGuideOpen,
  officeStartNode,
  overlays,
  silentZone,
  onExitSpace,
  onPulseAction,
  onShareScreen,
  onZeroWalkShortcut,
  onOpenPanel,
}: VirtualSpaceTopLeftHudProps) {
  const bt = useBilingual("StudioVirtualSpaceExperience");

  return (
    <>
      {toolsExpanded ? (
        <>
          <SpaceLocationChip
            spaceName={spaceName}
            zone={locationZone}
            compact={touch}
            connection={personal ? null : connection}
            onExit={touch ? onExitSpace : undefined}
            pulse={worldReady && !authoringMode ? atelierPulse : null}
            onQuickAction={touch ? onPulseAction : undefined}
            onOpenSearch={
              touch
                ? () => {
                    overlays.setDockPopover(null);
                    overlays.setSearchOpen(true);
                  }
                : undefined
            }
          />
          <SpaceTopLeftWorkDrawer
            leadingTools={touch ? profilePopover : null}
            drawerTools={
              <div className="flex w-full flex-col gap-2">
                {!touch ? (
                  <div className="flex flex-wrap items-center gap-1.5">
                    {profilePopover}
                    <SpaceDeadlineCountdownWidget deadlines={deadlines} compact />
                  </div>
                ) : null}
                <details
                  data-testid="space-drawer-lounge-disclosure"
                  className="rounded-xl border border-line bg-card px-2.5 py-2"
                >
                  <summary className="cursor-pointer select-none text-xs font-semibold text-fg">
                    {bt("공간 음향 · 집중 라디오 미리보기", "Spatial ambience & focus radio")}
                  </summary>
                  <div className="mt-2">
                    <VirtualSpaceAmbientLoungeStrip
                      compact
                      atmosphere={atmosphere}
                      onChangeAtmosphere={onChangeAtmosphere}
                      onOpenAudioSettings={() => onOpenPanel("settings")}
                    />
                  </div>
                </details>
              </div>
            }
            personal={personal}
            worldReady={worldReady}
            authoringMode={authoringMode}
            soloBoardOpen={soloBoardOpen}
            onToggleSoloBoard={onToggleSoloBoard}
            teamBoardOpen={overlays.panel === "board"}
            onToggleTeamBoard={() => overlays.togglePanel("board")}
            teamAnnotationOpen={overlays.panel === "annotation"}
            onToggleTeamAnnotation={() => overlays.togglePanel("annotation")}
            workStatusId={workStatusId}
            onSelectWorkStatus={onSelectWorkStatus}
            focusActive={focusActive}
            onStartFocusSprint={onStartFocusSprint}
            onCompleteCheckpoint={onCompleteCheckpoint}
            zoneWorkKind={zoneWorkKind}
            zoneWorkItems={zoneWorkItems}
            pulse={worldReady && !authoringMode ? atelierPulse : null}
            zeroWalkShortcuts={zeroWalkShortcuts}
            onPanel={onOpenPanel}
            onCowork={() => overlays.openCowork(null)}
            onShare={onShareScreen}
            onPulseAction={onPulseAction}
            onZeroWalkShortcut={onZeroWalkShortcut}
          />
          {homeHeader}
          {worldReady && startGuideOpen ? officeStartNode : null}
          {worldReady && overlays.tourOpen ? (
            <StudioVirtualSpaceMiniTour
              progress={overlays.tourProgress}
              touch={touch}
              onDone={overlays.finishMiniTour}
            />
          ) : null}
        </>
      ) : worldReady ? (
        <>
          <SpaceLocationChip
            spaceName={spaceName}
            zone={locationZone}
            compact={touch}
            connection={personal ? null : connection}
            onExit={touch ? onExitSpace : undefined}
            pulse={null}
            onOpenSearch={
              touch
                ? () => {
                    overlays.setDockPopover(null);
                    overlays.setSearchOpen(true);
                  }
                : undefined
            }
          />
          {overlays.tourOpen ? (
            <SpaceTapHint
              moved={overlays.tourProgress.moved}
              onDone={() => overlays.finishMiniTour(true)}
            />
          ) : null}
        </>
      ) : null}
      <StudioVirtualSpaceSilentZoneBadge
        zone={silentZone.zone}
        mutedByZone={silentZone.mutedByZone}
      />
    </>
  );
}
