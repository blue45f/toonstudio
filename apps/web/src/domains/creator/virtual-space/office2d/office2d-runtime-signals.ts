import type { StudioVirtualSpaceEngineBridge, StudioVirtualSpaceWalkResult } from "../studio-virtual-space-engine-bridge";
import {
  STUDIO_VIRTUAL_SPACE_NEARBY_NPC_LIMIT,
  STUDIO_VIRTUAL_SPACE_NEARBY_NPC_RADIUS,
  StudioStuckDetector,
  StudioZoneChangeTracker,
  studioNearbyNpcIdsKey,
  type StudioVirtualSpaceNearbyNpc,
} from "../studio-virtual-space-engine-events";
import type { StudioVirtualSpacePoint } from "../studio-virtual-space-model";
import { studioNpcActivityLabel, studioNpcInteraction, studioNpcLabel } from "../studio-virtual-space-npc-director";
import { nearestInteraction } from "../studio-virtual-space-phaser-canvas-model";
import {
  studioWorldRoomAt,
  type StudioVirtualSpaceWorldManifest,
  type StudioWorldInteractionDefinition,
  type StudioWorldPortalDefinition,
} from "../studio-virtual-space-world-manifest";
import {
  readStudioWebtoonWorkStatus,
  STUDIO_WEBTOON_WORK_STATUS_EVENT,
  STUDIO_WEBTOON_WORK_STATUS_STORAGE_KEY,
  type StudioWebtoonWorkStatusId,
} from "../studio-virtual-space-work-status";
import type { Office2dActor } from "./office2d-actors";
import type { Office2dFootstepFx } from "./office2d-footstep-fx";
import type { Office2dNpcState } from "./office2d-npc";
import type { Office2dParticles } from "./office2d-particles";
import { emitOffice2dDestinationTapParticles } from "./office2d-pointer-interactions";
import type { Office2dRuntimeCallbacks } from "./office2d-runtime-contract";
import type { Office2dScene } from "./office2d-scene";
import type {
  Office2dSpatialActionId,
  Office2dSpatialMenuSnapshot,
} from "./office2d-spatial-context-menu-model";
import type { Office2dStageExtensions } from "./office2d-stage-extensions";

const LOCAL_STATE_INTERVAL_MS = 80;
const PENDING_SEAT_REACH_PX = 22;
const PENDING_PROP_KICK_REACH_PX = 82;
const PENDING_NPC_REACH_PX = 70;
const PENDING_NPC_MAX_RETRIES = 1;

export type Office2dPendingAction = {
  readonly kind: "interaction" | "npc" | "prop-kick";
  readonly id: string;
  readonly retries?: number;
};

/** 60Hz 루프의 동기 localStorage 조회를 없애기 위해 커스텀 이벤트·storage 리스너로 업무 상태를 캐시한다. */
export function createOffice2dWorkStatusCache(): {
  readonly get: () => StudioWebtoonWorkStatusId | null;
  readonly dispose: () => void;
} {
  let current = readStudioWebtoonWorkStatus();
  if (typeof window === "undefined") {
    return { get: () => current, dispose: () => undefined };
  }
  const refresh = () => {
    current = readStudioWebtoonWorkStatus();
  };
  const onStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === STUDIO_WEBTOON_WORK_STATUS_STORAGE_KEY) refresh();
  };
  window.addEventListener(STUDIO_WEBTOON_WORK_STATUS_EVENT, refresh);
  window.addEventListener("storage", onStorage);
  return {
    get: () => current,
    dispose: () => {
      window.removeEventListener(STUDIO_WEBTOON_WORK_STATUS_EVENT, refresh);
      window.removeEventListener("storage", onStorage);
    },
  };
}

export interface Office2dSignalTrackerState {
  lastInteractionId: string | null | undefined;
  lastNpcKey: string | null;
  lastLocalStateAt: number;
  lastLocalKey: string;
}

export function dispatchOffice2dSpatialMenuAction(params: {
  readonly actionId: Office2dSpatialActionId;
  readonly snapshot: Office2dSpatialMenuSnapshot;
  readonly nowMs: number;
  readonly reducedMotion: boolean;
  readonly self: Office2dActor;
  readonly scene: Office2dScene;
  readonly extensions: Office2dStageExtensions;
  readonly particles: Office2dParticles;
  readonly callbacks: Office2dRuntimeCallbacks;
  readonly getDestination: () => StudioVirtualSpacePoint | null;
  readonly approach: (
    target: StudioVirtualSpacePoint,
    pending: Office2dPendingAction | null,
    sprintDash: boolean,
  ) => StudioVirtualSpaceWalkResult;
  readonly kickNearbyProp: (targetPropId?: string) => boolean;
}): void {
  const {
    actionId,
    snapshot,
    nowMs,
    reducedMotion,
    self,
    scene,
    extensions,
    particles,
    callbacks,
    getDestination,
    approach,
    kickNearbyProp,
  } = params;

  const walkAndEmit = (
    pt: StudioVirtualSpacePoint,
    pending: Office2dPendingAction | null,
    sprintDash: boolean,
  ) => {
    const res = approach(pt, pending, sprintDash);
    emitOffice2dDestinationTapParticles({
      result: res,
      sprintDash,
      reducedMotion,
      destination: getDestination(),
      selfPoint: self,
      particles,
    });
  };

  switch (actionId) {
    case "floor-walk":
      walkAndEmit(snapshot.world, null, false);
      break;
    case "floor-sprint":
      walkAndEmit(
        snapshot.target.kind === "prop" ? { x: snapshot.target.x, y: snapshot.target.y } : snapshot.world,
        null,
        true,
      );
      break;
    case "seat-sit":
      walkAndEmit({ x: snapshot.target.x, y: snapshot.target.y }, null, false);
      break;
    case "peer-approach":
      walkAndEmit({ x: snapshot.target.x, y: snapshot.target.y + 34 }, null, false);
      break;
    case "interaction-approach":
    case "interaction-sprint":
      walkAndEmit(
        { x: snapshot.target.x, y: snapshot.target.y },
        { kind: "interaction", id: snapshot.target.id },
        actionId === "interaction-sprint",
      );
      break;
    case "npc-talk":
    case "npc-sprint-talk":
      walkAndEmit(
        { x: snapshot.target.x, y: snapshot.target.y + 30 },
        { kind: "npc", id: snapshot.target.id },
        actionId === "npc-sprint-talk",
      );
      break;
    case "toggle-activate": {
      const obj = scene.objects.find((item) => item.id === snapshot.target.id);
      if (obj) {
        extensions.interactWithObject(
          obj.id,
          obj.sprite,
          obj.x,
          obj.y,
          nowMs,
          particles,
          callbacks.onObjectStateChange,
        );
      }
      break;
    }
    case "prop-kick": {
      const targetPropId = snapshot.target.kind === "prop" ? snapshot.target.id : undefined;
      if (!kickNearbyProp(targetPropId)) {
        walkAndEmit(
          { x: snapshot.target.x, y: snapshot.target.y },
          targetPropId ? { kind: "prop-kick", id: targetPropId } : null,
          false,
        );
      }
      break;
    }
    default:
      break;
  }
}

export function emitOffice2dRuntimeSignals(params: {
  readonly directional: boolean;
  readonly nowMs: number;
  readonly started: boolean;
  readonly language: "ko" | "en";
  readonly soundMuted: boolean;
  readonly manifest: StudioVirtualSpaceWorldManifest;
  readonly bridge: StudioVirtualSpaceEngineBridge;
  readonly callbacks: Office2dRuntimeCallbacks;
  readonly self: Office2dActor;
  readonly peers: ReadonlyMap<string, Office2dActor>;
  readonly npcs: readonly { readonly state: Office2dNpcState; readonly actor: Office2dActor }[];
  readonly interactions: readonly StudioWorldInteractionDefinition[];
  readonly portals: readonly StudioWorldPortalDefinition[];
  readonly armedPortals: Map<string, boolean>;
  readonly scene: Office2dScene;
  readonly zoneTracker: StudioZoneChangeTracker;
  readonly stuck: StudioStuckDetector;
  readonly extensions: Office2dStageExtensions;
  readonly particles: Office2dParticles;
  readonly footstepFx: Office2dFootstepFx;
  readonly tracker: Office2dSignalTrackerState;
  readonly pending: Office2dPendingAction | null;
  readonly pathLength: number;
  readonly destination: StudioVirtualSpacePoint | null;
  readonly clearPendingAndPath: () => void;
  readonly repathToNpc?: (
    target: StudioVirtualSpacePoint,
    pending: Office2dPendingAction,
  ) => StudioVirtualSpaceWalkResult;
  readonly showEmote: (actor: Office2dActor, kind: string, nowMs: number) => void;
  readonly getPropPosition?: (propId: string) => StudioVirtualSpacePoint | null;
  readonly kickNearbyProp?: (targetPropId?: string) => boolean;
}): void {
  const {
    directional,
    nowMs,
    started,
    language,
    soundMuted,
    manifest,
    bridge,
    callbacks,
    self,
    peers,
    npcs,
    interactions,
    portals,
    armedPortals,
    scene,
    zoneTracker,
    stuck,
    extensions,
    particles,
    footstepFx,
    tracker,
    pending,
    pathLength,
    destination,
    clearPendingAndPath,
    repathToNpc,
    showEmote,
    getPropPosition,
    kickNearbyProp,
  } = params;

  const zone = zoneTracker.next(self);
  if (zone && started) callbacks.onZoneChange?.(zone);

  const nearbyNpcs: StudioVirtualSpaceNearbyNpc[] = [];
  for (const { state, actor } of npcs) {
    const distance = Math.hypot(state.x - self.x, state.y - self.y);
    actor.highlighted = distance <= STUDIO_VIRTUAL_SPACE_NEARBY_NPC_RADIUS * 0.5;
    if (distance > STUDIO_VIRTUAL_SPACE_NEARBY_NPC_RADIUS) continue;
    const label = studioNpcLabel(state.definition);
    const activity = studioNpcActivityLabel(state.definition, state.moving ? "walk" : state.yielding ? "yield" : "work");
    nearbyNpcs.push({
      id: state.definition.id,
      npc: state.definition,
      labelKo: label.ko,
      labelEn: label.en,
      activityKo: activity.ko,
      activityEn: activity.en,
      skinKey: state.definition.skinKey,
      distance,
      interaction: studioNpcInteraction(manifest, state.definition),
    });
    actor.name = language === "en" ? label.en : label.ko;
  }
  nearbyNpcs.sort((left, right) => left.distance - right.distance);
  const limited = nearbyNpcs.slice(0, STUDIO_VIRTUAL_SPACE_NEARBY_NPC_LIMIT);
  const npcKey = studioNearbyNpcIdsKey(limited);
  if (npcKey !== tracker.lastNpcKey) {
    tracker.lastNpcKey = npcKey;
    callbacks.onNearbyNpcsChange?.(limited);
  }

  const closest = nearestInteraction(interactions, self);
  if ((closest?.id ?? null) !== tracker.lastInteractionId) {
    tracker.lastInteractionId = closest?.id ?? null;
    callbacks.onNearbyInteractionChange?.(closest);
  }

  const triggerStationEffects = (station: StudioWorldInteractionDefinition) => {
    const sceneObj = scene.objects.find((item) => item.interactionId === station.id);
    extensions.interactWithObject(
      station.id,
      sceneObj?.sprite ?? null,
      station.point.x,
      station.point.y,
      nowMs,
      particles,
      callbacks.onObjectStateChange,
      {
        triggerEmote: (kind) => showEmote(self, kind, nowMs),
        syncGroupDance: () => {
          for (const peerActor of peers.values()) {
            if (Math.hypot(peerActor.x - station.point.x, peerActor.y - station.point.y) <= 240) {
              showEmote(peerActor, "dance-groove", nowMs);
            }
          }
        },
      },
    );
  };

  if (pending) {
    if (pending.kind === "interaction") {
      const target = interactions.find((item) => item.id === pending.id);
      const seat = target ? scene.seats.find((candidate) => candidate.id === `${target.id}-seat`) : undefined;
      const reached = target
        ? seat
          ? Math.hypot(seat.anchor.x - self.x, seat.anchor.y - self.y) <= PENDING_SEAT_REACH_PX
          : Math.hypot(target.point.x - self.x, target.point.y - self.y) <= target.radius + 12
        : false;
      if (target && reached) {
        clearPendingAndPath();
        triggerStationEffects(target);
        callbacks.onInteract(target);
      } else if (!target || pathLength === 0) {
        clearPendingAndPath();
      }
    } else if (pending.kind === "prop-kick") {
      const propPoint = getPropPosition?.(pending.id) ?? null;
      const dist = propPoint ? Math.hypot(propPoint.x - self.x, propPoint.y - self.y) : Number.POSITIVE_INFINITY;
      if (dist <= PENDING_PROP_KICK_REACH_PX) {
        clearPendingAndPath();
        kickNearbyProp?.(pending.id);
      } else if (pathLength === 0) {
        clearPendingAndPath();
      }
    } else {
      const npcEntry = npcs.find(({ state }) => state.definition.id === pending.id);
      if (!npcEntry) {
        clearPendingAndPath();
      } else {
        const dist = Math.hypot(npcEntry.state.x - self.x, npcEntry.state.y - self.y);
        const interaction = studioNpcInteraction(manifest, npcEntry.state.definition);
        if (interaction && dist <= PENDING_NPC_REACH_PX) {
          clearPendingAndPath();
          callbacks.onNpcInteract?.(interaction, npcEntry.state.definition);
        } else if (pathLength === 0) {
          const retries = pending.retries ?? 0;
          if (interaction && retries < PENDING_NPC_MAX_RETRIES && repathToNpc) {
            const res = repathToNpc(
              { x: npcEntry.state.x, y: npcEntry.state.y + 30 },
              { kind: "npc", id: pending.id, retries: retries + 1 },
            );
            if (res !== "walking") clearPendingAndPath();
          } else {
            clearPendingAndPath();
          }
        }
      }
    }
  }

  if (bridge.consumeInteract()) {
    const npc = limited[0];
    if (npc?.interaction && npc.distance <= 90) callbacks.onNpcInteract?.(npc.interaction, npc.npc);
    else if (closest) {
      triggerStationEffects(closest);
      (callbacks.onInteractSheet ?? callbacks.onInteract)(closest);
    } else {
      const portal = portals.find((candidate) => Math.hypot(candidate.point.x - self.x, candidate.point.y - self.y) <= candidate.radius + 16);
      if (portal) callbacks.onPortal?.(portal);
    }
  }

  for (const portal of portals) {
    const inside = Math.hypot(portal.point.x - self.x, portal.point.y - self.y) <= portal.radius;
    if (!inside) armedPortals.set(portal.id, true);
    else if (armedPortals.get(portal.id) && self.moving) {
      armedPortals.set(portal.id, false);
      footstepFx.onPortal(soundMuted);
      callbacks.onPortal?.(portal);
    }
  }

  if (stuck.sample({ time: nowMs, directional, point: self })) callbacks.onStuckChange?.(stuck.value);

  const point = { x: Math.round(self.x), y: Math.round(self.y) };
  const pose = self.pose;
  const key = `${point.x}:${point.y}:${self.facing}:${self.moving}:${pose}:${destination?.x ?? ""}:${destination?.y ?? ""}`;
  if (key !== tracker.lastLocalKey && nowMs - tracker.lastLocalStateAt >= LOCAL_STATE_INTERVAL_MS) {
    tracker.lastLocalKey = key;
    tracker.lastLocalStateAt = nowMs;
    callbacks.onLocalState({ point, destination, facing: self.facing, moving: self.moving, zoneId: studioWorldRoomAt(manifest, point), pose });
  }
}
