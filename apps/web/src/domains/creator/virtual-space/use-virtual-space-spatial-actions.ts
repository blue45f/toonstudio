import { useCallback, useReducer, useState } from "react";

import type { StudioPendingRouteNavigation } from "./hud/studio-route-destination-copy";
import type { StudioVirtualSpaceEngineBridge } from "./studio-virtual-space-engine-bridge";
import { orchestrateStudioSpatialInteraction } from "./studio-virtual-space-interaction-orchestrator";
import {
  EMPTY_STUDIO_SPATIAL_INTERACTION_STATE,
  reduceStudioSpatialInteraction,
} from "./studio-virtual-space-interaction-state";
import type { StudioVirtualSpacePoint, StudioVirtualSpaceZoneId } from "./studio-virtual-space-model";
import type { StudioVirtualWorkspacePanel } from "./studio-virtual-space-panel-scope";
import {
  studioSpatialActions,
  studioTappedInteractionDefaultAction,
  type StudioSpatialActionId,
} from "./studio-virtual-space-spatial-actions";
import type {
  StudioWorldInteractionDefinition,
  StudioWorldNpcDefinition,
  StudioWorldRoomDefinition,
} from "./studio-virtual-space-world-manifest";

export interface UseVirtualSpaceSpatialActionsOptions {
  readonly projectId: string;
  readonly productionProjectId: string | null;
  readonly roomById: ReadonlyMap<string, StudioWorldRoomDefinition>;
  readonly currentRoom: StudioWorldRoomDefinition | null;
  readonly selfPoint: StudioVirtualSpacePoint;
  readonly spatialContext: { readonly personal: boolean; readonly nearbyPeerCount: number };
  readonly engineBridge: StudioVirtualSpaceEngineBridge;
  readonly moveToRoomOrPlace: (roomId: StudioVirtualSpaceZoneId) => void;
  readonly setPanel: (panel: StudioVirtualWorkspacePanel | null) => void;
  readonly markCoach: (key: "moved" | "interacted" | "emoted") => void;
  readonly requestWorldRule: (interaction: StudioWorldInteractionDefinition) => void;
  readonly requestRoute: (next: StudioPendingRouteNavigation) => void;
  readonly notify: (msg: string, tone?: "info" | "success" | "warn" | "error") => void;
  readonly bt: (ko: string, en: string) => string;
}

/**
 * 가상 작업실 근접 상호작용 · 탭 기본 동작 · NPC 대화 상태 전이 훅.
 * StudioVirtualSpacePage의 응집도를 높이고 800줄 상한을 지키기 위해 분리했다.
 */
export function useVirtualSpaceSpatialActions({
  projectId,
  productionProjectId,
  roomById,
  currentRoom,
  selfPoint,
  spatialContext,
  engineBridge,
  moveToRoomOrPlace,
  setPanel,
  markCoach,
  requestWorldRule,
  requestRoute,
  notify,
  bt,
}: UseVirtualSpaceSpatialActionsOptions) {
  const [currentInteraction, setCurrentInteraction] = useState<StudioWorldInteractionDefinition | null>(null);
  const [pendingInteraction, setPendingInteraction] = useState<StudioWorldInteractionDefinition | null>(null);
  const [interactionState, dispatchInteraction] = useReducer(
    reduceStudioSpatialInteraction,
    EMPTY_STUDIO_SPATIAL_INTERACTION_STATE,
  );
  const [dialogueNpc, setDialogueNpc] = useState<StudioWorldNpcDefinition | null>(null);

  const closeDialogue = useCallback(() => {
    setDialogueNpc(null);
    engineBridge.focusWorld();
  }, [engineBridge]);

  const closePendingInteraction = useCallback(() => {
    setPendingInteraction(null);
    dispatchInteraction({ type: "close" });
    engineBridge.focusWorld();
  }, [engineBridge]);

  const requestInteraction = useCallback(
    (interaction: StudioWorldInteractionDefinition) => {
      engineBridge.clearMovement();
      setDialogueNpc(null);
      setPendingInteraction(interaction);
      markCoach("interacted");
      dispatchInteraction({ type: "choose", interactionId: interaction.id });
    },
    [engineBridge, markCoach],
  );

  const handleEngineNpcInteract = useCallback(
    (interaction: StudioWorldInteractionDefinition, npc: StudioWorldNpcDefinition) => {
      engineBridge.clearMovement();
      setPendingInteraction(null);
      dispatchInteraction({ type: "close" });
      setDialogueNpc(npc);
      setCurrentInteraction(interaction);
      markCoach("interacted");
    },
    [engineBridge, markCoach],
  );

  const applySpatialInteractionDecision = useCallback(
    (id: StudioSpatialActionId, interaction: StudioWorldInteractionDefinition) => {
      const decision = orchestrateStudioSpatialInteraction(id, {
        interaction,
        projectId,
        productionProjectId,
      });
      if (decision.kind === "world-rule") requestWorldRule(decision.interaction);
      else if (decision.kind === "panel") setPanel(decision.panel);
      else if (decision.kind === "effect") {
        engineBridge.requestEnvironmentEffect(decision.effect, interaction.point);
        notify(bt("상호작용 이펙트를 실행했어요.", "Interaction effect activated."), "success");
      } else {
        requestRoute({
          href: decision.href,
          label: bt(interaction.labelKo, interaction.labelEn),
          source: "spatial-action",
        });
      }
    },
    [bt, engineBridge, notify, productionProjectId, projectId, requestRoute, requestWorldRule, setPanel],
  );

  const executeSpatialAction = useCallback(
    (id: StudioSpatialActionId) => {
      if (!pendingInteraction) return;
      dispatchInteraction({ type: "run" });
      setPendingInteraction(null);
      try {
        applySpatialInteractionDecision(id, pendingInteraction);
        dispatchInteraction({ type: "complete" });
      } catch (error) {
        dispatchInteraction({
          type: "fail",
          error: error instanceof Error ? error.message : "interaction-failed",
        });
      }
    },
    [applySpatialInteractionDecision, pendingInteraction],
  );

  const handleSpatialAction = useCallback(
    (id: StudioSpatialActionId) => {
      if (!pendingInteraction) return;
      const selected = studioSpatialActions(
        pendingInteraction,
        roomById.get(pendingInteraction.zoneId),
        spatialContext,
      ).find((item) => item.id === id);
      if (!selected) return;
      const guarded = selected.risk === "authority" || selected.risk === "collaborative";
      dispatchInteraction({ type: "select-action", actionId: id, authority: guarded });
      if (guarded) dispatchInteraction({ type: "confirm" });
      else executeSpatialAction(id);
    },
    [executeSpatialAction, pendingInteraction, roomById, spatialContext],
  );

  const openTappedInteractionDefault = useCallback(
    (interaction: StudioWorldInteractionDefinition) => {
      const fallback = studioTappedInteractionDefaultAction(
        interaction,
        roomById.get(interaction.zoneId),
        spatialContext,
      );
      if (!fallback) {
        requestInteraction(interaction);
        return;
      }
      engineBridge.clearMovement();
      setDialogueNpc(null);
      markCoach("interacted");
      moveToRoomOrPlace(interaction.zoneId);
      try {
        applySpatialInteractionDecision(fallback.id, interaction);
      } catch {
        notify(
          bt(
            "기본 동작을 열지 못했어요. 동작 목록에서 다시 선택해 주세요.",
            "Could not open the default tool. Please choose from the action list.",
          ),
          "warn",
        );
        requestInteraction(interaction);
      }
    },
    [
      applySpatialInteractionDecision,
      bt,
      engineBridge,
      markCoach,
      moveToRoomOrPlace,
      notify,
      requestInteraction,
      roomById,
      spatialContext,
    ],
  );

  const handleEngineInteract = useCallback(
    (interaction: StudioWorldInteractionDefinition | null) => {
      if (interaction) {
        openTappedInteractionDefault(interaction);
        return;
      }
      if (currentInteraction) {
        requestInteraction(currentInteraction);
        return;
      }
      if (currentRoom?.action) {
        requestInteraction({
          id: `room-${currentRoom.id}`,
          zoneId: currentRoom.id,
          point: { x: selfPoint.x, y: selfPoint.y },
          radius: 48,
          labelKo: currentRoom.labelKo,
          labelEn: currentRoom.labelEn,
          action: currentRoom.action,
        });
      }
    },
    [currentInteraction, currentRoom, openTappedInteractionDefault, requestInteraction, selfPoint.x, selfPoint.y],
  );

  const onNearbyInteractionChange = useCallback((interaction: StudioWorldInteractionDefinition | null) => {
    setCurrentInteraction(interaction);
    dispatchInteraction(interaction ? { type: "nearby", interactionId: interaction.id } : { type: "leave" });
  }, []);

  const clearModals = useCallback(() => {
    setDialogueNpc(null);
    setPendingInteraction(null);
  }, []);

  return {
    currentInteraction,
    pendingInteraction,
    interactionState,
    dialogueNpc,
    setDialogueNpc,
    closeDialogue,
    closePendingInteraction,
    requestInteraction,
    handleEngineNpcInteract,
    handleSpatialAction,
    executeSpatialAction,
    handleEngineInteract,
    onNearbyInteractionChange,
    clearModals,
  };
}
