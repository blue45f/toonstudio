import type { StudioVirtualSpaceWalkResult } from "../studio-virtual-space-engine-bridge";
import type { StudioExtendedFootstepSurface, StudioFootstepSurface } from "../studio-virtual-space-footsteps";
import type { StudioVirtualSpacePoint } from "../studio-virtual-space-model";
import { studioNpcLabel } from "../studio-virtual-space-npc-director";
import type { StudioVirtualRuntimeMetrics } from "../studio-virtual-space-observability";
import type { StudioSpaceThemeKey } from "../studio-virtual-space-theme";
import { resolveStudioThemeSurfacePhysics } from "../studio-virtual-space-theme-physics";
import {
  studioWorldRoomAt,
  type StudioVirtualSpaceWorldManifest,
  type StudioWorldInteractionDefinition,
} from "../studio-virtual-space-world-manifest";
import type { StudioVirtualWeather } from "../studio-virtual-space-environment-preference";
import type { Office2dActor } from "./office2d-actors";
import { office2dActorContainsPoint } from "./office2d-actor-geometry";
import type { Office2dCamera } from "./office2d-camera";
import type { Office2dNpcState } from "./office2d-npc";
import type { Office2dParticles } from "./office2d-particles";
import type { Office2dPhysicsWorld } from "./office2d-physics";
import type { Office2dScene } from "./office2d-scene";
import {
  collectOccupiedOffice2dSeatIds,
  resolveOffice2dSceneHoverTarget,
  type Office2dHoverTarget,
} from "./office2d-seat-selection";
import type { Office2dSpatialMenuTarget } from "./office2d-spatial-context-menu-model";
import { OFFICE2D_PROP_KICK_REACH_PX } from "./office2d-stage-extensions";

const BASE_ACCELERATION = 1900;
const BASE_DECELERATION = 2600;

export function resolveOffice2dLocomotionRates(
  baseWalkSpeed: number,
  spaceTheme: StudioSpaceThemeKey | null | undefined,
  surface: StudioExtendedFootstepSurface,
): { readonly walkSpeed: number; readonly acceleration: number; readonly deceleration: number } {
  const baseSurface: StudioFootstepSurface =
    surface === "carpet" || surface === "wood" || surface === "tile" ? surface : "tile";
  const physics = resolveStudioThemeSurfacePhysics(spaceTheme, baseSurface);
  return {
    walkSpeed: Math.round(baseWalkSpeed * physics.maxSpeedScale),
    acceleration: Math.round(BASE_ACCELERATION * physics.accelerationScale),
    deceleration: Math.round(BASE_DECELERATION * physics.brakingScale),
  };
}

export function resolveOffice2dPhysicsPropLabel(
  sprite: string | null | undefined,
): { readonly labelKo: string; readonly labelEn: string } {
  if (sprite === "beanbag") return { labelKo: "라운지 빈백", labelEn: "Lounge beanbag" };
  if (sprite === "supply-cart") return { labelKo: "화구 이동 카트", labelEn: "Art supply cart" };
  return { labelKo: "스튜디오 소품", labelEn: "Studio prop" };
}

/**
 * 내 캐릭터가 지금 즉시 클릭·탭으로 바로 밀어낼 수 있는 가장 가까운 물리 소품 ID를 반환한다.
 */
export function findNearestKickableOffice2dPropId(
  self: StudioVirtualSpacePoint,
  physics: Office2dPhysicsWorld,
  scene: Office2dScene,
): string | null {
  let closestId: string | null = null;
  let closestDist = OFFICE2D_PROP_KICK_REACH_PX;
  for (const prop of scene.physicsProps) {
    const body = physics.getBody(`prop:${prop.id}`);
    if (!body) continue;
    const dist = Math.hypot(body.x - self.x, body.y - self.y);
    if (dist <= closestDist) {
      closestDist = dist;
      closestId = prop.id;
    }
  }
  return closestId;
}

/**
 * 월드 좌표에서 포인터 호버 상호작용 대상을 우선순위(동료 → NPC → 작업대/전등/좌석/포털 → 물리 소품)로 판정한다.
 */
export function resolveOffice2dRuntimeHoverTarget(params: {
  readonly world: StudioVirtualSpacePoint;
  readonly peers: ReadonlyMap<string, Office2dActor>;
  readonly npcs: readonly { readonly state: Office2dNpcState; readonly actor: Office2dActor }[];
  readonly scene: Office2dScene;
  readonly interactions: readonly StudioWorldInteractionDefinition[];
  readonly physics: Office2dPhysicsWorld;
}): Office2dHoverTarget | null {
  const { world, peers, npcs, scene, interactions, physics } = params;
  for (const [sessionId, actor] of peers) {
    if (actor.leavingAt === null && office2dActorContainsPoint(actor, world)) {
      return {
        kind: "peer",
        id: sessionId,
        x: actor.x,
        y: actor.y + 1,
        radiusX: 20,
        radiusY: 8,
        liftY: 64,
        labelKo: actor.name,
        labelEn: actor.name,
        actionKo: "프로필 보기",
        actionEn: "View profile",
      };
    }
  }
  for (const { state, actor } of npcs) {
    if (!office2dActorContainsPoint(actor, world)) continue;
    const label = studioNpcLabel(state.definition);
    return {
      kind: "npc",
      id: state.definition.id,
      x: actor.x,
      y: actor.y + 1,
      radiusX: 20,
      radiusY: 8,
      liftY: 64,
      labelKo: label.ko,
      labelEn: label.en,
      actionKo: "대화하러 가기",
      actionEn: "Walk & talk",
    };
  }
  const occupied = collectOccupiedOffice2dSeatIds(peers);
  const sceneHover = resolveOffice2dSceneHoverTarget(scene, interactions, occupied, world);
  if (sceneHover) return sceneHover;

  for (const prop of scene.physicsProps) {
    const body = physics.getBody(`prop:${prop.id}`);
    const px = body?.x ?? prop.x;
    const py = body?.y ?? prop.y;
    const radius = prop.shape.type === "circle" ? prop.shape.radius : Math.max(prop.shape.halfWidth, prop.shape.halfHeight);
    if (Math.hypot(world.x - px, world.y - py) <= radius + 10) {
      const propLabel = resolveOffice2dPhysicsPropLabel(prop.sprite);
      return {
        kind: "prop",
        id: prop.id,
        x: px,
        y: py + radius * 0.4,
        radiusX: radius + 7,
        radiusY: Math.max(6, radius * 0.48),
        liftY: radius + 24,
        labelKo: propLabel.labelKo,
        labelEn: propLabel.labelEn,
        actionKo: "클릭해 밀기 · 스치면 비켜요",
        actionEn: "Click to nudge · glides aside",
      };
    }
  }
  return null;
}

/**
 * 우클릭·Q 컨텍스트 메뉴를 위한 월드 좌표 대상 판별 (호버 대상이 없으면 현재 방 이름이 붙은 바닥 대상을 반환).
 */
export function resolveOffice2dSpatialMenuTargetAtWorld(params: {
  readonly world: StudioVirtualSpacePoint;
  readonly selfPoint: StudioVirtualSpacePoint;
  readonly manifest: StudioVirtualSpaceWorldManifest;
  readonly peers: ReadonlyMap<string, Office2dActor>;
  readonly npcs: readonly { readonly state: Office2dNpcState; readonly actor: Office2dActor }[];
  readonly scene: Office2dScene;
  readonly interactions: readonly StudioWorldInteractionDefinition[];
  readonly physics: Office2dPhysicsWorld;
}): {
  readonly target: Office2dSpatialMenuTarget;
  readonly canKickPropImmediately: boolean;
} {
  const hit = resolveOffice2dRuntimeHoverTarget(params);
  if (hit) {
    const propCenter = hit.kind === "prop" ? (params.physics.getBody(`prop:${hit.id}`) ?? hit) : null;
    const canKick =
      propCenter !== null &&
      Math.hypot(propCenter.x - params.selfPoint.x, propCenter.y - params.selfPoint.y) <= OFFICE2D_PROP_KICK_REACH_PX;
    return { target: hit, canKickPropImmediately: canKick };
  }
  const roomId = studioWorldRoomAt(params.manifest, params.world);
  const room = roomId ? params.manifest.rooms.find((item) => item.id === roomId) : null;
  return {
    target: {
      kind: "floor",
      id: "floor",
      x: Math.round(params.world.x),
      y: Math.round(params.world.y),
      labelKo: room ? `${room.labelKo} 바닥` : "스튜디오 복도",
      labelEn: room ? `${room.labelEn} Floor` : "Studio Corridor",
    },
    canKickPropImmediately: false,
  };
}

export function isOffice2dDoubleTapSprint(
  nowMs: number,
  lastTapAt: number,
  world: StudioVirtualSpacePoint,
  lastTapWorld: StudioVirtualSpacePoint | null,
): boolean {
  return (
    nowMs - lastTapAt <= 320 &&
    lastTapWorld !== null &&
    Math.hypot(world.x - lastTapWorld.x, world.y - lastTapWorld.y) <= 72
  );
}

export function emitOffice2dDestinationTapParticles(params: {
  readonly result: StudioVirtualSpaceWalkResult;
  readonly sprintDash: boolean;
  readonly reducedMotion: boolean;
  readonly destination: StudioVirtualSpacePoint | null;
  readonly selfPoint: StudioVirtualSpacePoint;
  readonly particles: Office2dParticles;
}): void {
  const { result, sprintDash, reducedMotion, destination, selfPoint, particles } = params;
  if (result !== "walking" || reducedMotion || !destination) return;
  if (sprintDash) {
    particles.emit("shockwave", destination.x, destination.y, 1, 1.1);
    particles.emit("speedline", selfPoint.x, selfPoint.y - 16, 3, 0.85);
  } else {
    particles.emit("ring", destination.x, destination.y, 1, 1.15);
  }
}

export function stepOffice2dAmbientParticles(params: {
  readonly scene: Office2dScene;
  readonly camera: Office2dCamera;
  readonly particles: Office2dParticles;
  readonly self: Office2dActor;
  readonly daylight: number;
  readonly weather?: StudioVirtualWeather | undefined;
}): void {
  const { scene, camera, particles, self, daylight, weather } = params;
  const visible = camera.visibleRect();
  if (weather && weather !== "clear" && particles.count < 210) {
    particles.emitWeather(weather, visible);
  }
  for (const object of scene.objects) {
    if (
      object.sprite !== "coffee-machine" ||
      object.x < visible.minX ||
      object.x > visible.maxX ||
      object.y < visible.minY ||
      object.y > visible.maxY + 80
    ) {
      continue;
    }
    particles.emit("steam", object.x - 22, object.y - 70, 1, 1);
  }
  if (self.seat && particles.count < 180) {
    particles.emitTypingRipple(self.seat.anchor.x, self.seat.anchor.y);
  }
  if (daylight > 0.5) {
    for (const light of scene.lights) {
      if (
        light.kind !== "window" ||
        light.x < visible.minX ||
        light.x > visible.maxX ||
        light.y < visible.minY ||
        light.y > visible.maxY
      ) {
        continue;
      }
      if (particles.count < 200) particles.emit("mote", light.x + 20, light.y + 40, 1, 1);
    }
  }
}

export function buildOffice2dRuntimeMetrics(params: {
  readonly nowMs: number;
  readonly metricsStartedAt: number;
  readonly metricsFrames: number;
  readonly camera: Office2dCamera;
  readonly peers: ReadonlyMap<string, Office2dActor>;
  readonly npcs: readonly { readonly actor: Office2dActor }[];
  readonly routeWaypoints: number;
}): StudioVirtualRuntimeMetrics {
  const { nowMs, metricsStartedAt, metricsFrames, camera, peers, npcs, routeWaypoints } = params;
  const seconds = Math.max(0.001, (nowMs - metricsStartedAt) / 1000);
  const fps = Math.round(metricsFrames / seconds);
  const visible = camera.visibleRect(40);
  const isVisible = (actor: Office2dActor) =>
    actor.x >= visible.minX && actor.x <= visible.maxX && actor.y >= visible.minY && actor.y <= visible.maxY;
  return {
    fps,
    frameTimeMs: fps > 0 ? Math.round(1000 / fps) : 0,
    qualityTier: fps >= 50 ? "high" : fps >= 30 ? "balanced" : "battery",
    peerCount: peers.size,
    visiblePeerCount: [...peers.values()].filter(isVisible).length,
    npcCount: npcs.length,
    visibleNpcCount: npcs.filter(({ actor }) => isVisible(actor)).length,
    routeWaypoints,
    failedTextures: 0,
    updatedAt: nowMs,
  };
}
