/**
 * ToonOffice 2D 런타임: 입력 → 물리 → 배우·NPC·동료 → 엔진 이벤트(HUD 계약) → 카메라 → 렌더.
 */
import { StudioCameraPanRuntime } from "../studio-virtual-space-camera-pan";
import { studioUserZoomEase } from "../studio-virtual-space-user-zoom";
import type { StudioVirtualSpaceWalkResult } from "../studio-virtual-space-engine-bridge";
import { StudioStuckDetector, StudioZoneChangeTracker } from "../studio-virtual-space-engine-events";
import { STUDIO_INTERACT_KEY_CODES } from "../studio-virtual-space-interact-prompt";
import type { StudioVirtualSpacePoint } from "../studio-virtual-space-model";
import { studioNpcLabel } from "../studio-virtual-space-npc-director";
import { studioPoseSeatAnchors } from "../studio-virtual-space-pose-controller";
import type { StudioVirtualSpaceSnapshot } from "../studio-virtual-space-presence";
import { findStudioWorldPath } from "../studio-virtual-space-world-pathfinding";
import {
  studioWorldInteractions,
  studioWorldPortals,
  studioWorldRoomAt,
  studioWorldSpawn,
  type StudioWorldInteractionDefinition,
  type StudioWorldPortalDefinition,
} from "../studio-virtual-space-world-manifest";
import { studioVirtualWorldPresentation } from "../studio-virtual-space-world-presentation";
import { advanceOffice2dActor, createOffice2dActor, type Office2dActor } from "./office2d-actors";
import { office2dActorContainsPoint } from "./office2d-actor-geometry";
import { Office2dCamera, office2dBaseZoom } from "./office2d-camera";
import { Office2dCoworkerCrowd } from "./office2d-coworkers";
import { applyOffice2dActorEmote, office2dEmoteBurstLabel } from "./office2d-emote-motion";
import { computeOffice2dCornerSlideVelocity, Office2dFootstepFx, resolveOffice2dFootstepSurface } from "./office2d-footstep-fx";
import { createOffice2dNpc, stepOffice2dNpcCrowd, type Office2dNpcState } from "./office2d-npc";
import { resolveOffice2dDaylightForPreference } from "./office2d-lighting-and-portals";
import { Office2dParticles } from "./office2d-particles";
import { syncOffice2dRemotePeers } from "./office2d-peer-sync";
import { OFFICE2D_CATEGORY, Office2dPhysicsWorld } from "./office2d-physics";
import {
  buildOffice2dRuntimeMetrics,
  emitOffice2dDestinationTapParticles,
  findNearestKickableOffice2dPropId,
  isOffice2dDoubleTapSprint,
  resolveOffice2dLocomotionRates,
  resolveOffice2dRuntimeHoverTarget,
  resolveOffice2dSpatialMenuTargetAtWorld,
  stepOffice2dAmbientParticles,
} from "./office2d-pointer-interactions";
import type { Office2dCanvas2D } from "./office2d-procedural-art";
import { Office2dRenderer, type Office2dPropVisual } from "./office2d-renderer";
import type { Office2dRuntimeOptions } from "./office2d-runtime-contract";
import {
  createOffice2dWorkStatusCache,
  dispatchOffice2dSpatialMenuAction,
  emitOffice2dRuntimeSignals,
  type Office2dPendingAction,
  type Office2dSignalTrackerState,
} from "./office2d-runtime-signals";
import { office2dSceneFor, type Office2dScene, type Office2dSeatVisual } from "./office2d-scene";
import {
  assignRemotePeerSeat,
  resolveOffice2dTapTarget,
  type Office2dHoverKind,
  type Office2dHoverTarget,
} from "./office2d-seat-selection";
import { Office2dSelfPose } from "./office2d-self-pose";
import type {
  Office2dSpatialActionId,
  Office2dSpatialMenuSnapshot,
  Office2dSpatialMenuTarget,
} from "./office2d-spatial-context-menu-model";
import { studioUserStatusLabel } from "./office2d-status";
import { Office2dTeleportVeil } from "./office2d-teleport-veil";
import { office2dAccentFor, office2dCharacterForAvatar, office2dCharacterForNpc, office2dHashIndex, type Office2dCharacterKey } from "./office2d-sprite-catalog";
import { kickOffice2dNearbyProp, OFFICE2D_PROP_KICK_REACH_PX, office2dAtmospherePacing, office2dDaylight, office2dPathSpeedMultiplier, Office2dStageExtensions } from "./office2d-stage-extensions";

export type { Office2dRuntimeCallbacks, Office2dRuntimeOptions, Office2dStageProps } from "./office2d-runtime-contract";

const SELF_BODY = "actor:self";
const SELF_RADIUS = 12;
const METRICS_INTERVAL_MS = 1000;

function length(x: number, y: number): number {
  return Math.hypot(x, y);
}

type Office2dSpatialInspection = {
  readonly screenX: number;
  readonly screenY: number;
  readonly world: StudioVirtualSpacePoint;
  readonly target: Office2dSpatialMenuTarget;
  readonly canKickPropImmediately: boolean;
};

export class Office2dRuntime {
  readonly scene: Office2dScene;
  readonly camera: Office2dCamera;
  readonly extensions = new Office2dStageExtensions();
  private readonly cameraPan: StudioCameraPanRuntime;
  private readonly physics: Office2dPhysicsWorld;
  readonly renderer: Office2dRenderer;
  private readonly particles = new Office2dParticles();
  private readonly footstepFx = new Office2dFootstepFx();
  private readonly interactions: readonly StudioWorldInteractionDefinition[];
  private readonly portals: readonly StudioWorldPortalDefinition[];
  private readonly zoneTracker: StudioZoneChangeTracker;
  private readonly stuck = new StudioStuckDetector();
  private readonly self: Office2dActor;
  private presentedSelf: StudioVirtualSpacePoint;
  private readonly selfPose = new Office2dSelfPose();
  private readonly peers = new Map<string, Office2dActor>();
  private readonly npcs: { readonly state: Office2dNpcState; readonly actor: Office2dActor }[] = [];
  private readonly coworkers: Office2dCoworkerCrowd;
  private readonly keys = new Set<string>();
  private readonly walkSpeed: number;
  private readonly sprintMultiplier: number;
  private path: StudioVirtualSpacePoint[] = [];
  private stopRevision: number;
  private get destination(): StudioVirtualSpacePoint | null { return this.path.at(-1) ?? null; }
  private pending: Office2dPendingAction | null = null;
  private readonly signalTracker: Office2dSignalTrackerState = {
    lastInteractionId: undefined,
    lastNpcKey: null,
    lastLocalStateAt: -Infinity,
    lastLocalKey: "",
  };
  private lastImpactAt = 0;
  private metricsFrames = 0;
  private metricsStartedAt = 0;
  private readonly armedPortals = new Map<string, boolean>();
  private readonly seenReactions = new Map<string, number>();
  private elapsed = 0;
  private snapCamera = true;
  private easedUserZoom: number;
  private readonly teleportVeil = new Office2dTeleportVeil();
  private ambientTimer = 0;
  private started = false;
  private hoveredTarget: Office2dHoverTarget | null = null;
  private lastTapAt = -Infinity;
  private lastTapWorld: StudioVirtualSpacePoint | null = null;
  private pathSprintActive = false;
  private lastWeather: string | undefined = undefined;
  private readonly workStatusCache = createOffice2dWorkStatusCache();

  constructor(private readonly options: Office2dRuntimeOptions) {
    const { manifest } = options;
    this.easedUserZoom = options.bridge.userZoom.get();
    this.stopRevision = options.bridge.getStopRevision();
    this.scene = office2dSceneFor(manifest);
    this.interactions = studioWorldInteractions(manifest);
    this.portals = studioWorldPortals(manifest);
    this.zoneTracker = new StudioZoneChangeTracker(manifest);
    const presentation = studioVirtualWorldPresentation(manifest);
    this.walkSpeed = presentation?.locomotion?.walkSpeed ?? 210;
    this.sprintMultiplier = presentation?.locomotion?.sprintMultiplier ?? 1.55;
    this.physics = new Office2dPhysicsWorld({ width: manifest.width, height: manifest.height });
    this.physics.setSurfaceRegions(this.scene.floors.map((f) => ({ x: f.x, y: f.y, width: f.width, height: f.height, material: f.floor })));
    this.scene.staticColliders.forEach((rect, index) => {
      if (rect.width <= 0 || rect.height <= 0) return;
      this.physics.addBody({ id: `static:${index}`, kind: "static", shape: { type: "box", halfWidth: rect.width / 2, halfHeight: rect.height / 2 }, x: rect.x + rect.width / 2, y: rect.y + rect.height / 2, category: OFFICE2D_CATEGORY.world, friction: 0.05 });
    });
    for (const prop of this.scene.physicsProps) {
      this.physics.addBody({ id: `prop:${prop.id}`, kind: "dynamic", shape: prop.shape, x: prop.x, y: prop.y, mass: prop.mass, restitution: prop.restitution, linearDamping: prop.damping, angularDamping: prop.rolls ? 2.4 : 4.6, friction: 0.32, fixedRotation: prop.rolls !== true, rolls: prop.rolls === true, category: OFFICE2D_CATEGORY.prop, returnHome: prop.returnHome, tag: prop.sprite, maxSpeed: 640 });
    }
    const snapshot = options.getSnapshot();
    const start = this.resolveStart(snapshot);
    this.presentedSelf = start;
    this.physics.addBody({ id: SELF_BODY, kind: "dynamic", shape: { type: "circle", radius: SELF_RADIUS }, x: start.x, y: start.y, mass: 60, linearDamping: 0, restitution: 0, friction: 0.1, category: OFFICE2D_CATEGORY.actor, maxSpeed: 600 });
    const now = this.now();
    this.self = createOffice2dActor({ id: options.selfIdentity, kind: "self", character: this.avatarCharacter(snapshot.self.avatarIndex, options.selfIdentity), accent: office2dAccentFor(options.selfIdentity), name: options.getSelfName(), x: start.x, y: start.y, facing: snapshot.self.facing, now });
    manifest.npcs.forEach((definition, index) => {
      const state = createOffice2dNpc(definition, office2dHashIndex(definition.id, 1_000_003) + index);
      const label = studioNpcLabel(definition);
      const actor = createOffice2dActor({ id: `npc:${definition.id}`, kind: "npc", character: office2dCharacterForNpc(definition.skinKey), accent: "#14b8a6", name: options.getLanguage() === "en" ? label.en : label.ko, x: definition.point.x, y: definition.point.y, facing: definition.facing, now });
      this.physics.addBody({ id: `npc:${definition.id}`, kind: "kinematic", shape: { type: "circle", radius: 11 }, x: definition.point.x, y: definition.point.y, category: OFFICE2D_CATEGORY.actor, mask: OFFICE2D_CATEGORY.world });
      this.npcs.push({ state, actor });
    });
    this.coworkers = new Office2dCoworkerCrowd(options.ambientCoworkers === false ? null : this.scene, now, {
      block: (id, point) => this.physics.addBody({ id, kind: "kinematic", shape: { type: "circle", radius: 11 }, x: point.x, y: point.y, category: OFFICE2D_CATEGORY.actor }),
      unblock: (id) => this.physics.removeBody(id),
    });
    this.camera = new Office2dCamera(manifest.width, manifest.height, start);
    this.cameraPan = new StudioCameraPanRuntime(options.bridge.cameraPan);
    this.renderer = new Office2dRenderer(this.scene, options.host);
    for (const portal of this.portals) this.armedPortals.set(portal.id, length(portal.point.x - start.x, portal.point.y - start.y) > portal.radius);
  }

  private now(): number { return this.options.clock ? this.options.clock() : Date.now(); }
  private avatarCharacter(avatarIndex: number, identity: string): Office2dCharacterKey {
    return this.options.getAvatarCharacter ? this.options.getAvatarCharacter(avatarIndex, identity) : office2dCharacterForAvatar(avatarIndex, identity);
  }

  private resolveStart(snapshot: StudioVirtualSpaceSnapshot): StudioVirtualSpacePoint {
    const { manifest } = this.options;
    const saved = snapshot.self;
    const inBounds = Number.isFinite(saved.x) && Number.isFinite(saved.y) && (saved.x > 0 || saved.y > 0) && saved.x >= 0 && saved.x <= manifest.width && saved.y >= 0 && saved.y <= manifest.height;
    const inRoom = inBounds && manifest.rooms.some((r) => saved.x >= r.x && saved.x <= r.x + r.width && saved.y >= r.y && saved.y <= r.y + r.height);
    const room = inBounds ? studioWorldRoomAt(manifest, saved) : undefined;
    const candidate = inBounds && (room === null || !inRoom || room === saved.zoneId) ? { x: saved.x, y: saved.y } : studioWorldSpawn(manifest).point;
    return this.physics.nearestFreePoint(candidate.x, candidate.y, SELF_RADIUS) ?? studioWorldSpawn(manifest).point;
  }

  start(): void {
    if (this.started) return;
    this.started = true;
    this.renderer.invalidateFloor();
    const zone = this.zoneTracker.next(this.self);
    if (zone) this.options.getCallbacks().onZoneChange?.(zone);
    this.metricsStartedAt = this.now();
  }

  dispose(): void {
    this.workStatusCache.dispose();
    this.renderer.dispose();
  }

  setViewport(width: number, height: number): void {
    this.camera.setViewport({ width, height });
  }

  private currentFootstepSurface() {
    return resolveOffice2dFootstepSurface(this.physics.surfaceMaterialAt(this.self.x, this.self.y), studioWorldRoomAt(this.options.manifest, this.self));
  }

  keyDown(code: string): void {
    this.syncMovementStop();
    this.keys.add(code);
    if (STUDIO_INTERACT_KEY_CODES.has(code)) this.options.bridge.requestInteract();
    if (code === "Space") {
      this.footstepFx.triggerJump(this.self, this.particles, this.currentFootstepSurface(), this.options.getReducedMotion(), this.options.getSoundMuted?.() === true);
    }
    if (code === "KeyG") {
      const enabled = this.options.bridge.toggleGhostMode();
      this.options.getCallbacks().onGhostModeChange?.(enabled);
    }
  }

  private kickNearbyProp(targetPropId?: string): boolean {
    return kickOffice2dNearbyProp(this.self, this.physics, this.scene, this.particles, this.options.getReducedMotion(), this.options.getSoundMuted?.() === true, targetPropId);
  }

  keyUp(code: string): void {
    this.keys.delete(code);
  }

  releaseKeys(): void {
    this.keys.clear();
  }

  hover(screenX: number, screenY: number): Office2dHoverKind | null {
    const world = this.camera.screenToWorld({ x: screenX, y: screenY });
    const next = resolveOffice2dRuntimeHoverTarget({
      world,
      peers: this.peers,
      npcs: this.npcs,
      scene: this.scene,
      interactions: this.interactions,
      physics: this.physics,
    });
    this.hoveredTarget = next;
    return next?.kind ?? null;
  }

  clearHover(): void {
    this.hoveredTarget = null;
  }

  inspectSpatialMenu(screenX: number, screenY: number): Office2dSpatialInspection {
    const world = this.camera.screenToWorld({ x: screenX, y: screenY });
    const resolved = resolveOffice2dSpatialMenuTargetAtWorld({
      world, selfPoint: this.self, manifest: this.options.manifest,
      peers: this.peers, npcs: this.npcs, scene: this.scene, interactions: this.interactions, physics: this.physics,
    });
    return { screenX, screenY, world, ...resolved };
  }

  inspectSpatialMenuAtFocus(): Office2dSpatialInspection {
    if (this.hoveredTarget) {
      const world = { x: this.hoveredTarget.x, y: this.hoveredTarget.y };
      const screen = this.camera.worldToScreen(world);
      const propCenter = this.hoveredTarget.kind === "prop" ? (this.physics.getBody(`prop:${this.hoveredTarget.id}`) ?? this.hoveredTarget) : null;
      return {
        screenX: screen.x, screenY: screen.y - 24, world, target: this.hoveredTarget,
        canKickPropImmediately: propCenter !== null && Math.hypot(propCenter.x - this.self.x, propCenter.y - this.self.y) <= OFFICE2D_PROP_KICK_REACH_PX,
      };
    }
    const world = { x: this.self.x, y: this.self.y };
    const screen = this.camera.worldToScreen({ x: this.self.x, y: this.self.y - 36 });
    const resolved = resolveOffice2dSpatialMenuTargetAtWorld({
      world, selfPoint: this.self, manifest: this.options.manifest,
      peers: this.peers, npcs: this.npcs, scene: this.scene, interactions: this.interactions, physics: this.physics,
    });
    return { screenX: screen.x, screenY: screen.y, world, ...resolved };
  }

  runSpatialMenuAction(actionId: Office2dSpatialActionId, snapshot: Office2dSpatialMenuSnapshot): void {
    this.syncMovementStop();
    dispatchOffice2dSpatialMenuAction({
      actionId,
      snapshot,
      nowMs: this.now(),
      reducedMotion: this.options.getReducedMotion(),
      self: this.self,
      scene: this.scene,
      extensions: this.extensions,
      particles: this.particles,
      callbacks: this.options.getCallbacks(),
      getDestination: () => this.destination,
      approach: (pt, pending, sprint) => this.approach(pt, pending, sprint),
      kickNearbyProp: (targetPropId) => this.kickNearbyProp(targetPropId),
    });
  }

  tap(screenX: number, screenY: number): void {
    this.syncMovementStop();
    const nowMs = this.now();
    const world = this.camera.screenToWorld({ x: screenX, y: screenY });
    for (const [sessionId, actor] of this.peers) {
      if (actor.leavingAt === null && office2dActorContainsPoint(actor, world)) {
        this.options.getCallbacks().onPeerSelect(sessionId);
        return;
      }
    }
    for (const { state, actor } of this.npcs) {
      if (!office2dActorContainsPoint(actor, world)) continue;
      const isDoubleTap = isOffice2dDoubleTapSprint(nowMs, this.lastTapAt, world, this.lastTapWorld);
      this.lastTapAt = nowMs;
      this.lastTapWorld = world;
      const res = this.approach({ x: state.x, y: state.y + 30 }, { kind: "npc", id: state.definition.id }, isDoubleTap);
      emitOffice2dDestinationTapParticles({
        result: res, sprintDash: isDoubleTap, reducedMotion: this.options.getReducedMotion(),
        destination: this.destination, selfPoint: this.self, particles: this.particles,
      });
      return;
    }
    if (!this.self.seat) {
      const hover = resolveOffice2dRuntimeHoverTarget({
        world, peers: this.peers, npcs: this.npcs, scene: this.scene, interactions: this.interactions, physics: this.physics,
      });
      if (hover?.kind === "prop") {
        const propCenter = this.physics.getBody(`prop:${hover.id}`) ?? hover;
        if (length(propCenter.x - this.self.x, propCenter.y - this.self.y) <= OFFICE2D_PROP_KICK_REACH_PX && this.kickNearbyProp(hover.id)) {
          this.path = []; this.pending = null; this.pathSprintActive = false;
          return;
        }
      }
    }
    const outcome = resolveOffice2dTapTarget(this.scene, this.interactions, this.peers, world);
    if (outcome.kind === "toggle-object") {
      const obj = outcome.object;
      this.extensions.interactWithObject(obj.id, obj.sprite, obj.x, obj.y, nowMs, this.particles, this.options.getCallbacks().onObjectStateChange);
      return;
    }
    if (outcome.redirectedBanner) {
      const msg = this.options.getLanguage() === "en" ? outcome.redirectedBanner.en : outcome.redirectedBanner.ko;
      this.extensions.pushComicBurst(msg, "#0f766e", outcome.redirectedBanner.point.x, outcome.redirectedBanner.point.y - 44, nowMs);
    }
    const isDoubleTap = isOffice2dDoubleTapSprint(nowMs, this.lastTapAt, world, this.lastTapWorld);
    this.lastTapAt = nowMs;
    this.lastTapWorld = world;
    const res = this.approach(outcome.target, outcome.pending, isDoubleTap);
    emitOffice2dDestinationTapParticles({
      result: res, sprintDash: isDoubleTap, reducedMotion: this.options.getReducedMotion(),
      destination: this.destination, selfPoint: this.self, particles: this.particles,
    });
  }

  wheel(deltaY: number): void {
    if (!Number.isFinite(deltaY) || deltaY === 0) return;
    this.options.bridge.userZoom.apply(deltaY < 0 ? "in" : "out");
  }

  private approach(
    target: StudioVirtualSpacePoint,
    pending: Office2dPendingAction | null,
    sprintDash = false,
  ): StudioVirtualSpaceWalkResult {
    this.coworkers.vacateNear(target, this.now());
    const free = this.physics.nearestFreePoint(target.x, target.y, SELF_RADIUS, 160);
    if (!free) {
      this.pathSprintActive = false;
      return "unreachable";
    }
    if (this.options.bridge.getFollowingPeer()) this.options.getCallbacks().onCancelFollow();
    const start = this.physics.navigationStart(this.self, SELF_RADIUS);
    const route = start ? findStudioWorldPath(this.options.manifest, start, free, SELF_RADIUS) : [];
    this.path = route.filter((point) => length(point.x - this.self.x, point.y - this.self.y) > 6);
    this.pending = route.length ? pending : null;
    this.pathSprintActive = sprintDash && this.path.length > 0;
    if (!route.length) return "unreachable";
    return this.path.length ? "walking" : "already-there";
  }

  private inputVector(): { readonly x: number; readonly y: number } {
    if (this.options.bridge.cameraPan.isLooking()) return { x: 0, y: 0 };
    const joystick = this.options.bridge.getJoystick();
    let x = joystick.x;
    let y = joystick.y;
    if (this.keys.has("ArrowLeft") || this.keys.has("KeyA")) x -= 1;
    if (this.keys.has("ArrowRight") || this.keys.has("KeyD")) x += 1;
    if (this.keys.has("ArrowUp") || this.keys.has("KeyW")) y -= 1;
    if (this.keys.has("ArrowDown") || this.keys.has("KeyS")) y += 1;
    const magnitude = length(x, y);
    return magnitude > 1 ? { x: x / magnitude, y: y / magnitude } : { x, y };
  }

  private syncMovementStop(): void {
    const revision = this.options.bridge.getStopRevision();
    if (revision === this.stopRevision) return;
    this.stopRevision = revision;
    this.path = [];
    this.pending = null;
    this.pathSprintActive = false;
    this.keys.clear();
    this.physics.setVelocity(SELF_BODY, 0, 0);
  }

  private consumeBridge(nowMs: number): void {
    this.syncMovementStop();
    const { bridge, manifest } = this.options;
    const teleport = bridge.consumeTeleport();
    if (teleport) this.teleport(teleport);
    const move = bridge.consumeMoveRequest();
    if (move) {
      const { point, report } = move;
      const distance = length(point.x - this.self.x, point.y - this.self.y);
      const crossRoom = studioWorldRoomAt(manifest, point) !== studioWorldRoomAt(manifest, this.self);
      if (distance > 900 && crossRoom) {
        const arrived = this.teleport(point, !report);
        report?.(arrived ? "arrived" : "unreachable");
      } else {
        const result = this.approach(point, null);
        report?.(result);
      }
    }
    if (bridge.consumeUnstuck()) this.teleport(studioWorldSpawn(manifest).point);
    const emote = bridge.consumeEmote();
    if (emote) {
      this.showEmote(this.self, emote, nowMs);
      const burst = office2dEmoteBurstLabel(emote, this.options.getLanguage());
      if (burst) this.extensions.pushComicBurst(burst, this.self.accent, this.self.x, this.self.y - 48, nowMs);
    }
    const effect = bridge.consumeEnvironmentEffect();
    if (effect && !this.options.getReducedMotion()) this.particles.emit("confetti", effect.point.x, effect.point.y - 30, 24, 1.2);
  }

  private teleport(point: StudioVirtualSpacePoint, allowSpawnFallback = true): boolean {
    this.coworkers.vacateNear(point, this.now());
    const nearest = this.physics.nearestFreePoint(point.x, point.y, SELF_RADIUS);
    if (!nearest && !allowSpawnFallback) return false;
    const free = nearest ?? studioWorldSpawn(this.options.manifest).point;
    this.physics.teleport(SELF_BODY, free.x, free.y);
    this.presentedSelf = free;
    this.self.x = free.x;
    this.self.y = free.y;
    this.selfPose.reset();
    this.options.bridge.updatePoseState({ position: free, moving: true, seatAnchors: [], openArea: true, now: this.now() });
    this.path = [];
    this.pending = null;
    this.pathSprintActive = false;
    this.snapCamera = true;
    this.teleportVeil.trigger(this.now());
    this.particles.emit("ring", free.x, free.y, 1, 2);
    if (this.stuck.reset()) this.options.getCallbacks().onStuckChange?.(false);
    return true;
  }

  private showEmote(actor: Office2dActor, kind: string, nowMs: number): void {
    if (!applyOffice2dActorEmote(actor, kind, nowMs)) return;
    if (!this.options.getReducedMotion()) this.particles.emitComboBurst("emote", actor.x, actor.y, 0.85);
    if (actor.id === this.self.id) this.footstepFx.onEmote(kind, this.options.getSoundMuted?.() === true);
  }

  frame(deltaSeconds: number): void {
    const dt = Math.min(0.05, Math.max(0, Number.isFinite(deltaSeconds) ? deltaSeconds : 0));
    const nowMs = this.now();
    this.elapsed += dt;
    const callbacks = this.options.getCallbacks();
    const { bridge } = this.options;
    this.consumeBridge(nowMs);

    const input = this.inputVector();
    const directional = length(input.x, input.y) > 0.05;
    if (directional && (this.path.length || this.pending || this.pathSprintActive)) {
      this.path = [];
      this.pending = null;
      this.pathSprintActive = false;
    }
    if (this.path.length === 0 && this.pathSprintActive) this.pathSprintActive = false;
    if (directional && bridge.getFollowingPeer()) callbacks.onCancelFollow();
    const surface = this.currentFootstepSurface();
    const stageProps = this.options.getStageProps?.();
    const loco = resolveOffice2dLocomotionRates(this.walkSpeed, stageProps?.spaceTheme, surface);
    const sprint = this.keys.has("ShiftLeft") || this.keys.has("ShiftRight") || (!directional && this.pathSprintActive);
    const speed = loco.walkSpeed * (sprint ? this.sprintMultiplier : 1);
    let desiredX = 0;
    let desiredY = 0;
    if (directional) {
      desiredX = input.x * speed;
      desiredY = input.y * speed;
    } else {
      const following = bridge.getFollowingPeer();
      const leader = following ? this.peers.get(following) : undefined;
      if (leader && length(leader.x - this.self.x, leader.y - this.self.y) > 70 && this.path.length === 0) this.approach({ x: leader.x, y: leader.y + 36 }, null);
      const next = this.path[0];
      if (next) {
        const dx = next.x - this.self.x;
        const dy = next.y - this.self.y;
        const distance = length(dx, dy);
        if (distance < 9) {
          this.path.shift();
        } else {
          const arrive = this.path.length === 1 ? Math.min(1, distance / 40) : 1;
          const remaining = this.destination ? length(this.destination.x - this.self.x, this.destination.y - this.self.y) : distance;
          const pathSpeed = speed * office2dPathSpeedMultiplier(remaining, sprint);
          desiredX = (dx / distance) * pathSpeed * arrive;
          desiredY = (dy / distance) * pathSpeed * arrive;
        }
      }
    }
    const body = this.physics.getBody(SELF_BODY);
    if (body) {
      const slid = Math.hypot(desiredX, desiredY) > 40 && !bridge.isGhostMode()
        ? computeOffice2dCornerSlideVelocity(this.physics, body.x, body.y, SELF_RADIUS, desiredX, desiredY)
        : { vx: desiredX, vy: desiredY };
      const dvx = slid.vx - body.vx, dvy = slid.vy - body.vy;
      const change = length(dvx, dvy);
      const rate = (length(slid.vx, slid.vy) > 1 ? loco.acceleration : loco.deceleration) * dt;
      const scale = change > rate ? rate / change : 1;
      this.physics.setVelocity(SELF_BODY, body.vx + dvx * scale, body.vy + dvy * scale);
      this.physics.setCollisionMask(SELF_BODY, bridge.isGhostMode() ? OFFICE2D_CATEGORY.world : OFFICE2D_CATEGORY.world | OFFICE2D_CATEGORY.prop | OFFICE2D_CATEGORY.actor);
    }

    const npcDt = dt * office2dAtmospherePacing(stageProps?.atmosphere);
    stepOffice2dNpcCrowd({
      npcs: this.npcs, player: this.self, npcDt, nowMs, manifest: this.options.manifest,
      physicsProps: this.scene.physicsProps,
      getPropBody: (id) => this.physics.getBody(id),
      canOccupy: (x, y, r) => this.physics.canOccupyCircle(x, y, r),
      setKinematicTarget: (id, x, y) => this.physics.setKinematicTarget(id, x, y),
    });
    this.syncPeers(dt, nowMs);

    const report = this.physics.step(dt);
    for (const impact of report.impacts) {
      const involvesSelf = impact.a === SELF_BODY || impact.b === SELF_BODY;
      const other = this.physics.getBody(impact.a === SELF_BODY ? impact.b : impact.a);
      const point = other ?? this.physics.getBody(impact.a);
      if (point && impact.impactSpeed > 75) {
        const isPropImpact = other?.category === OFFICE2D_CATEGORY.prop;
        this.particles.emit(!isPropImpact && impact.impactSpeed > 230 ? "spark" : "dust", impact.contactX ?? point.x, impact.contactY ?? point.y,
          Math.min(10, impact.impactSpeed / 36), Math.min(2, impact.impactSpeed / 190));
      }
      if (involvesSelf && other?.kind === "dynamic" && body) {
        if (nowMs - this.lastImpactAt > 300) {
          this.lastImpactAt = nowMs;
          callbacks.onSelfImpact?.(body.vx, body.vy);
        }
      }
    }
    if (body) {
      const shown = this.physics.presentationPoint(body);
      advanceOffice2dActor(this.self, body.x, body.y, dt, { x: shown.x - this.presentedSelf.x, y: shown.y - this.presentedSelf.y });
      this.presentedSelf = shown;
    }
    const muted = this.options.getSoundMuted?.() === true;
    const reduced = this.options.getReducedMotion();
    this.footstepFx.stepJump(this.self, dt, this.particles, surface, reduced, muted);
    this.footstepFx.onMovementStep(this.self, this.particles, surface, sprint, reduced, muted);
    for (const { state, actor } of this.npcs) {
      const npcBody = this.physics.getBody(`npc:${state.definition.id}`);
      advanceOffice2dActor(actor, npcBody?.x ?? state.x, npcBody?.y ?? state.y, npcDt);
      if (!actor.moving) actor.facing = state.facing;
      actor.mood = state.mood;
    }

    this.updateSeats(nowMs);
    this.updateCoworkers(npcDt, nowMs);
    this.self.name = this.options.getSelfName() || (this.options.getLanguage() === "en" ? "Me" : "나");
    const snapshot = this.options.getSnapshot();
    this.self.character = this.avatarCharacter(snapshot.self.avatarIndex, this.options.selfIdentity);
    this.self.bubble = snapshot.selfChatBubble && snapshot.selfChatBubble.expiresAt > nowMs ? snapshot.selfChatBubble.text : snapshot.self.bubble ?? null;
    this.self.typing = snapshot.self.typing === true;
    const workStatus = this.workStatusCache.get();
    this.self.mood = workStatus === "short-break" ? "coffee" : workStatus === "inking" || workStatus === "coloring-bg" ? "focus" : "smile";
    this.self.status = studioUserStatusLabel(snapshot.self.userStatus, snapshot.self.activity, this.options.getLanguage(), workStatus);

    this.extensions.syncWaveActors(stageProps?.waveActorIds, this.self, this.peers, nowMs, (actor, kind, at) => this.showEmote(actor, kind, at));
    this.extensions.stepGuideTour(this.self, this.options.manifest, stageProps?.guideTourRequest, callbacks.onGuideTourChange, directional, nowMs, (pt) => this.approach(pt, null));
    this.extensions.stepTileEffects(this.self, stageProps?.tileEffects, this.particles, callbacks.onTileEffectTrigger);
    this.extensions.stepFloorInteractiveProps(this.self, this.scene.objects, this.particles, nowMs, (kind) => this.showEmote(this.self, kind, nowMs));
    emitOffice2dRuntimeSignals({
      directional,
      nowMs,
      started: this.started,
      language: this.options.getLanguage(),
      soundMuted: muted,
      manifest: this.options.manifest,
      bridge,
      callbacks,
      self: this.self,
      peers: this.peers,
      npcs: this.npcs,
      interactions: this.interactions,
      portals: this.portals,
      armedPortals: this.armedPortals,
      scene: this.scene,
      zoneTracker: this.zoneTracker,
      stuck: this.stuck,
      extensions: this.extensions,
      particles: this.particles,
      footstepFx: this.footstepFx,
      tracker: this.signalTracker,
      pending: this.pending,
      pathLength: this.path.length,
      destination: this.destination,
      clearPendingAndPath: () => { this.pending = null; this.path = []; },
      repathToNpc: (pt, nextPending) => this.approach(pt, nextPending, false),
      showEmote: (actor, kind, at) => this.showEmote(actor, kind, at),
      getPropPosition: (propId) => { const b = this.physics.getBody(propId.startsWith("prop:") ? propId : `prop:${propId}`); return b ? { x: b.x, y: b.y } : null; },
      kickNearbyProp: (targetPropId) => this.kickNearbyProp(targetPropId),
    });

    const conversation = bridge.getConversationFocus();
    const focus = conversation ? { x: (conversation.x + this.presentedSelf.x) / 2, y: (conversation.y + this.presentedSelf.y) / 2 } : this.presentedSelf;
    const viewport = this.camera.getViewport();
    const targetZoom = bridge.userZoom.get();
    this.easedUserZoom = this.snapCamera || reduced ? targetZoom : studioUserZoomEase(this.easedUserZoom, targetZoom, dt);
    const zoom = office2dBaseZoom(viewport) * this.easedUserZoom * (conversation ? 1.15 : 1);
    const pan = this.cameraPan.sample({
      deltaSeconds: dt, available: true, directed: Boolean(conversation), snap: this.snapCamera,
      reducedMotion: reduced, moving: this.self.moving, cssToWorld: 1 / Math.max(0.2, zoom),
      base: focus, center: { x: this.camera.x, y: this.camera.y },
      view: { width: viewport.width / zoom, height: viewport.height / zoom }, world: { width: this.scene.width, height: this.scene.height },
    });
    const lead = body && !conversation && !pan.direct ? { x: body.vx * 0.12, y: body.vy * 0.1 } : { x: 0, y: 0 };
    this.camera.follow({ x: focus.x + pan.x, y: focus.y + pan.y }, dt, { zoom, leadX: lead.x, leadY: lead.y, snapPosition: this.snapCamera || pan.direct, snapZoom: this.snapCamera });
    this.snapCamera = false;
    const weather = stageProps?.environmentPreference?.weather;
    if (weather !== this.lastWeather) {
      this.particles.clearWeather();
      this.lastWeather = weather;
      if (weather && weather !== "clear") this.ambientTimer = 0.22;
    }
    if (!reduced) {
      this.ambientTimer += dt;
      if (this.ambientTimer >= 0.22) {
        this.ambientTimer = 0;
        stepOffice2dAmbientParticles({ scene: this.scene, camera: this.camera, particles: this.particles, self: this.self, daylight: this.daylight(), weather });
      }
    }
    this.particles.update(dt);
    this.metricsFrames += 1;
    if (nowMs - this.metricsStartedAt >= METRICS_INTERVAL_MS) {
      callbacks.onRuntimeMetrics?.(buildOffice2dRuntimeMetrics({
        nowMs, metricsStartedAt: this.metricsStartedAt, metricsFrames: this.metricsFrames,
        camera: this.camera, peers: this.peers, npcs: this.npcs, routeWaypoints: this.path.length,
      }));
      this.metricsFrames = 0;
      this.metricsStartedAt = nowMs;
    }
  }

  private syncPeers(dt: number, nowMs: number): void {
    syncOffice2dRemotePeers({
      dt,
      nowMs,
      snapshot: this.options.getSnapshot(),
      language: this.options.getLanguage(),
      self: this.self,
      peers: this.peers,
      seenReactions: this.seenReactions,
      physics: this.physics,
      avatarCharacter: (avatarIndex, identity) => this.avatarCharacter(avatarIndex, identity),
      showEmote: (actor, kind, at) => this.showEmote(actor, kind, at),
    });
  }

  private seatFor(point: StudioVirtualSpacePoint, maxDistance = 10): Office2dSeatVisual | null {
    let best: Office2dSeatVisual | null = null;
    let bestDistance = maxDistance;
    for (const seat of this.scene.seats) {
      const distance = Math.min(length(seat.attach.x - point.x, seat.attach.y - point.y), length(seat.anchor.x - point.x, seat.anchor.y - point.y));
      if (distance < bestDistance) {
        best = seat;
        bestDistance = distance;
      }
    }
    return best;
  }

  private updateSeats(nowMs: number): void {
    const seated = this.options.getSeatedActors();
    const request = this.options.bridge.getPendingPoseRequest();
    const pose = this.options.bridge.updatePoseState({
      position: this.self,
      moving: this.self.moving,
      seatAnchors: studioPoseSeatAnchors({ seatedActors: seated, interactionSlots: this.options.manifest.interactionSlots }),
      openArea: !this.self.seat && this.physics.canOccupyCircle(this.self.x, this.self.y, 18),
      now: nowMs,
    });
    const peerSeatIds = new Set<string>();
    for (const [sessionId, actor] of this.peers) {
      const entry = seated.find((item) => item.id === sessionId);
      const leasedSeat = entry && !actor.moving ? this.seatFor(entry.anchorPoint) : null;
      assignRemotePeerSeat(actor, leasedSeat, peerSeatIds, (point, dist) => this.seatFor(point, dist));
    }
    const leased = seated.find((actor) => actor.id === this.options.selfIdentity);
    const selfSeat = this.selfPose.resolveSeat({ request, pose, moving: this.self.moving, hasPath: this.path.length > 0,
      point: this.self, leasedPoint: leased?.anchorPoint, occupiedSeatIds: peerSeatIds,
      findSeat: (point, distance) => this.seatFor(point, distance) });
    const prevSeatId = this.self.seat?.id ?? null;
    this.self.seat = selfSeat;
    this.self.pose = selfSeat ? "sit" : pose.pose;
    if (selfSeat) this.self.facing = selfSeat.facing;
    if (prevSeatId !== (selfSeat?.id ?? null)) {
      this.self.previousSeated = selfSeat !== null;
      this.self.poseTransition = 1;
      const muted = this.options.getSoundMuted?.() === true;
      if (selfSeat) {
        if (!this.options.getReducedMotion()) this.particles.emitComboBurst("seat", selfSeat.anchor.x, selfSeat.anchor.y, 0.7);
        this.footstepFx.onSeatSettle(muted);
      } else this.footstepFx.onSeatStand(muted);
    }
  }

  private updateCoworkers(dt: number, nowMs: number): void {
    const people = [this.self, ...this.peers.values()];
    this.coworkers.update(dt, nowMs, {
      peerCount: this.peers.size,
      language: this.options.getLanguage(),
      occupants: [...people.map((actor) => ({ x: actor.x, y: actor.y })), ...(this.destination ? [this.destination] : [])],
      takenSeatIds: new Set(people.flatMap((actor) => (actor.seat ? [actor.seat.id] : []))),
      seatedAnchors: this.options.getSeatedActors().map((entry) => entry.anchorPoint),
    });
  }

  daylight(): number {
    const dayPhase = this.options.getStageProps?.()?.environmentPreference?.dayPhase;
    return resolveOffice2dDaylightForPreference(dayPhase, office2dDaylight(this.options.bridge.getDayNightCycle(), this.now()));
  }

  draw(ctx: Office2dCanvas2D, pixelRatio: number): void {
    const props: Office2dPropVisual[] = this.scene.physicsProps.map((prop) => {
      const body = this.physics.getBody(`prop:${prop.id}`);
      const transform = body ? this.physics.presentationProp(body) : { x: prop.x, y: prop.y, angle: 0, spin: 0 };
      const radius = prop.shape.type === "circle" ? prop.shape.radius : prop.shape.halfHeight;
      return {
        id: prop.id, sprite: prop.sprite, ...transform, width: prop.width, radius,
        rolls: prop.rolls === true, angularVelocity: body?.angularVelocity ?? 0,
        impactSquash: body?.impactSquash ?? 0, vx: body?.vx ?? 0, vy: body?.vy ?? 0,
      };
    });
    const stageProps = this.options.getStageProps?.();
    this.renderer.render(ctx, {
      camera: this.camera, pixelRatio, time: this.elapsed, now: this.now(),
      actors: [{ ...this.self, ...this.presentedSelf }, ...this.npcs.map(({ actor }) => actor), ...this.peers.values(), ...this.coworkers.visibleActors()],
      selfId: this.self.id, props, nearbyInteractionId: this.signalTracker.lastInteractionId ?? null, destination: this.destination, waypoints: this.path,
      locateTarget: this.locateTarget(), daylight: this.daylight(), reducedMotion: this.options.getReducedMotion(),
      language: this.options.getLanguage(), particles: this.particles, ghost: this.options.bridge.isGhostMode(),
      atmosphere: stageProps?.atmosphere, spaceTheme: stageProps?.spaceTheme, dayPhase: stageProps?.environmentPreference?.dayPhase, weather: stageProps?.environmentPreference?.weather, tileEffects: stageProps?.tileEffects,
      placedFixtures: stageProps?.placedFixtures, decorations: stageProps?.decorations,
      activeObjectStates: this.extensions.activeObjectStates, extensions: this.extensions,
      hoveredTarget: this.hoveredTarget,
      pathSprintActive: this.pathSprintActive,
      nearbyPropId: findNearestKickableOffice2dPropId(this.self, this.physics, this.scene),
      viewVeil: this.teleportVeil.opacity(this.now(), this.options.getReducedMotion()),
    });
  }

  private locateTarget(): StudioVirtualSpacePoint | null {
    const target = this.options.bridge.getLocateTarget();
    const peer = target ? this.peers.get(target) : undefined;
    if (peer) return peer;
    return this.options.bridge.getLocatePoint();
  }

  debugState(): {
    readonly self: StudioVirtualSpacePoint; readonly facing: string; readonly moving: boolean; readonly seated: boolean; readonly seatId: string | null; readonly jumpHeight: number;
    readonly peers: number; readonly props: readonly StudioVirtualSpacePoint[]; readonly coworkers: readonly { readonly id: string; readonly alpha: number }[]; readonly gesture: string | null;
    readonly hoveredKind: Office2dHoverKind | null; readonly pathSprintActive: boolean;
    readonly screenToWorld: (screenX: number, screenY: number) => StudioVirtualSpacePoint;
  } {
    return {
      self: { x: this.self.x, y: this.self.y }, facing: this.self.facing, moving: this.self.moving, seated: this.self.seat !== null,
      seatId: this.self.seat?.id ?? null, jumpHeight: this.self.jumpHeight, peers: this.peers.size,
      coworkers: this.coworkers.visibleActors().map((actor) => ({ id: actor.id, alpha: actor.alpha })),
      gesture: this.self.gesture?.kind ?? null,
      hoveredKind: this.hoveredTarget?.kind ?? null,
      pathSprintActive: this.pathSprintActive,
      screenToWorld: (screenX: number, screenY: number) => this.camera.screenToWorld({ x: screenX, y: screenY }),
      props: this.scene.physicsProps.map((prop) => { const body = this.physics.getBody(`prop:${prop.id}`); return { x: body?.x ?? prop.x, y: body?.y ?? prop.y }; }),
    };
  }
}
