/**
 * ToonOffice 2D NPC 일과: 순찰 지점 사이를 걷고, 도착하면 잠시 머물고, 가까이 온 사람을 돌아본다.
 * 순수 상태 기계라 시간과 위치만으로 결정적으로 움직인다.
 */
import type { StudioVirtualSpaceFacing, StudioVirtualSpacePoint } from "../studio-virtual-space-model";
import type { StudioVirtualSpaceWorldManifest, StudioWorldNpcDefinition } from "../studio-virtual-space-world-manifest";
import { findStudioWorldPath } from "../studio-virtual-space-world-pathfinding";
import { office2dFacingFromVector } from "./office2d-actors";
import { office2dRandom } from "./office2d-procedural-art";

export type Office2dNpcMood = "smile" | "wave" | "wink" | "focus" | "sparkle" | "coffee" | "sleepy";

export interface Office2dNpcState {
  readonly definition: StudioWorldNpcDefinition;
  x: number;
  y: number;
  vx: number;
  vy: number;
  facing: StudioVirtualSpaceFacing;
  facingCooldownUntilMs: number;
  moving: boolean;
  target: number;
  waypoints: readonly StudioVirtualSpacePoint[];
  waypointIndex: number;
  waypointTargetIndex: number;
  waitUntil: number;
  /** 길을 비켜 주는 중(플레이어가 바로 앞). */
  yielding: boolean;
  /** NPC 실시간 표정·기분 상태 (근접 인사·집중·반짝임·휴식 순환). */
  mood: Office2dNpcMood;
  moodUntilMs: number;
  greetCooldownUntilMs: number;
  readonly seed: number;
  readonly random: () => number;
}

const LOOK_DISTANCE = 120;
const YIELD_DISTANCE = 34;
const CLOSE_PLAYER_YIELD_DISTANCE = 26;
const NPC_RADIUS = 11;
const NPC_SEPARATION_DISTANCE = 28;
const FACING_TURN_COOLDOWN_MS = 180;
const AMBIENT_MOODS: readonly Office2dNpcMood[] = ["focus", "sparkle", "coffee", "sleepy", "smile"];

export interface Office2dNpcBlockingProp {
  readonly x: number;
  readonly y: number;
  readonly halfWidth: number;
  readonly halfHeight: number;
}

export interface Office2dNpcStepOptions {
  readonly canOccupy?: (x: number, y: number, radius: number) => boolean;
  readonly otherNpcs?: readonly Pick<Office2dNpcState, "x" | "y" | "definition">[];
  readonly blockingProps?: readonly Office2dNpcBlockingProp[];
}

export function createOffice2dNpc(definition: StudioWorldNpcDefinition, seed: number): Office2dNpcState {
  return {
    definition,
    x: definition.point.x,
    y: definition.point.y,
    vx: 0,
    vy: 0,
    facing: definition.facing ?? "down",
    facingCooldownUntilMs: 0,
    moving: false,
    target: 0,
    waypoints: [],
    waypointIndex: 0,
    waypointTargetIndex: -1,
    waitUntil: 0,
    yielding: false,
    mood: "smile",
    moodUntilMs: 0,
    greetCooldownUntilMs: 0,
    seed,
    random: office2dRandom(seed),
  };
}

function updateNpcFacingSmooth(npc: Office2dNpcState, dx: number, dy: number, nowMs: number, immediate: boolean): void {
  const nextFacing = office2dFacingFromVector(dx, dy, npc.facing);
  if (nextFacing === npc.facing) return;
  if (!immediate && nowMs < npc.facingCooldownUntilMs) return;
  npc.facing = nextFacing;
  npc.facingCooldownUntilMs = nowMs + FACING_TURN_COOLDOWN_MS;
}

function updateNpcMood(npc: Office2dNpcState, playerDistance: number, nowMs: number): void {
  if (playerDistance < LOOK_DISTANCE && nowMs >= npc.greetCooldownUntilMs) {
    npc.mood = npc.seed % 2 === 0 ? "wave" : "wink";
    npc.moodUntilMs = nowMs + 2200;
    npc.greetCooldownUntilMs = nowMs + 7500;
    return;
  }
  if (nowMs < npc.moodUntilMs) return;
  const bucket = Math.floor((nowMs + npc.seed * 911) / 5200);
  npc.mood = AMBIENT_MOODS[((bucket % AMBIENT_MOODS.length) + AMBIENT_MOODS.length) % AMBIENT_MOODS.length] ?? "smile";
}

function computeNpcSeparation(
  npc: Office2dNpcState,
  otherNpcs: readonly Pick<Office2dNpcState, "x" | "y" | "definition">[] | undefined,
  maxSpeed: number,
): { readonly vx: number; readonly vy: number } {
  if (!otherNpcs || otherNpcs.length <= 1) return { vx: 0, vy: 0 };
  let sx = 0;
  let sy = 0;
  for (const other of otherNpcs) {
    if (other === npc || other.definition.id === npc.definition.id) continue;
    const ox = npc.x - other.x;
    const oy = npc.y - other.y;
    const d = Math.hypot(ox, oy);
    if (d >= NPC_SEPARATION_DISTANCE) continue;
    const nx = d > 1e-3 ? ox / d : Math.cos(npc.seed);
    const ny = d > 1e-3 ? oy / d : Math.sin(npc.seed);
    const strength = (NPC_SEPARATION_DISTANCE - d) * 1.8;
    sx += nx * strength;
    sy += ny * strength;
  }
  const mag = Math.hypot(sx, sy);
  const cap = maxSpeed * 0.65;
  return mag > cap ? { vx: (sx / mag) * cap, vy: (sy / mag) * cap } : { vx: sx, vy: sy };
}

function isBlockedByPropAhead(
  npc: Office2dNpcState,
  dirX: number,
  dirY: number,
  blockingProps: readonly Office2dNpcBlockingProp[] | undefined,
): boolean {
  if (!blockingProps || blockingProps.length === 0) return false;
  const probeX = npc.x + dirX * 14;
  const probeY = npc.y + dirY * 14;
  for (const prop of blockingProps) {
    if (
      Math.abs(probeX - prop.x) < prop.halfWidth + NPC_RADIUS + 2 &&
      Math.abs(probeY - prop.y) < prop.halfHeight + NPC_RADIUS + 2
    ) {
      return true;
    }
  }
  return false;
}

/** 한 프레임 진행. 가감속 보간·장애물 우회 경로·방향 전환 히스테리시스로 자연스러운 NPC 보행을 만든다. */
export function stepOffice2dNpc(
  npc: Office2dNpcState,
  player: StudioVirtualSpacePoint,
  deltaSeconds: number,
  nowMs: number,
  manifest?: StudioVirtualSpaceWorldManifest,
  options?: Office2dNpcStepOptions,
): void {
  const dt = Math.min(0.05, Math.max(0, Number.isFinite(deltaSeconds) ? deltaSeconds : 0));
  const patrol = npc.definition.patrol ?? [];
  const playerDistance = Math.hypot(player.x - npc.x, player.y - npc.y);
  const speed = npc.definition.speed ?? 52;
  const canOccupy = options?.canOccupy;
  npc.moving = false;
  npc.yielding = false;
  updateNpcMood(npc, playerDistance, nowMs);

  const tryStep = (nextX: number, nextY: number): boolean => {
    if (!canOccupy) {
      npc.x = nextX;
      npc.y = nextY;
      return true;
    }
    if (canOccupy(nextX, nextY, NPC_RADIUS)) {
      npc.x = nextX;
      npc.y = nextY;
      return true;
    }
    if (Math.abs(nextX - npc.x) > 1e-4 && canOccupy(nextX, npc.y, NPC_RADIUS)) {
      npc.x = nextX;
      npc.vy = 0;
      return true;
    }
    if (Math.abs(nextY - npc.y) > 1e-4 && canOccupy(npc.x, nextY, NPC_RADIUS)) {
      npc.y = nextY;
      npc.vx = 0;
      return true;
    }
    return false;
  };

  const settleVelocity = () => {
    const damp = dt > 0 ? Math.exp(-dt * 14) : 0;
    npc.vx *= damp;
    npc.vy *= damp;
    if (Math.hypot(npc.vx, npc.vy) < 2) {
      npc.vx = 0;
      npc.vy = 0;
    } else if (dt > 0) {
      if (tryStep(npc.x + npc.vx * dt, npc.y + npc.vy * dt)) {
        npc.moving = Math.hypot(npc.vx, npc.vy) > 8;
      } else {
        npc.vx = 0;
        npc.vy = 0;
      }
    }
  };

  const skipPatrolStop = (pauseBaseMs: number) => {
    npc.vx = 0;
    npc.vy = 0;
    npc.waypoints = [];
    npc.waypointIndex = 0;
    npc.waypointTargetIndex = -1;
    if (patrol.length > 0) npc.target = (npc.target + 1) % patrol.length;
    npc.waitUntil = nowMs + pauseBaseMs + npc.random() * 1400;
  };

  if (patrol.length === 0 || npc.definition.behavior !== "patrol") {
    npc.vx = 0;
    npc.vy = 0;
    if (playerDistance < LOOK_DISTANCE) {
      updateNpcFacingSmooth(npc, player.x - npc.x, player.y - npc.y, nowMs, false);
    } else if (npc.definition.facing) {
      npc.facing = npc.definition.facing;
    }
    return;
  }
  if (nowMs < npc.waitUntil) {
    settleVelocity();
    const sep = computeNpcSeparation(npc, options?.otherNpcs, speed);
    if (dt > 0 && Math.hypot(sep.vx, sep.vy) > 2) tryStep(npc.x + sep.vx * dt, npc.y + sep.vy * dt);
    if (playerDistance < LOOK_DISTANCE) {
      updateNpcFacingSmooth(npc, player.x - npc.x, player.y - npc.y, nowMs, false);
    }
    return;
  }
  const targetIdx = npc.target % patrol.length;
  const finalGoal = patrol[targetIdx] ?? npc.definition.point;
  if (manifest && (npc.waypointTargetIndex !== targetIdx || npc.waypointIndex >= npc.waypoints.length)) {
    const path = findStudioWorldPath(manifest, { x: npc.x, y: npc.y }, finalGoal, 12);
    if (path.length === 0) {
      skipPatrolStop(900);
      return;
    }
    npc.waypoints = path;
    npc.waypointIndex = 0;
    npc.waypointTargetIndex = targetIdx;
  }
  while (npc.waypointIndex < npc.waypoints.length - 1 && Math.hypot(npc.waypoints[npc.waypointIndex]!.x - npc.x, npc.waypoints[npc.waypointIndex]!.y - npc.y) <= 10) {
    npc.waypointIndex += 1;
  }
  const steerGoal = manifest && npc.waypointIndex < npc.waypoints.length ? npc.waypoints[npc.waypointIndex]! : finalGoal;
  const dx = steerGoal.x - npc.x;
  const dy = steerGoal.y - npc.y;
  const distance = Math.hypot(dx, dy);
  const safeDist = Math.max(1e-4, distance);
  const dirX = dx / safeDist;
  const dirY = dy / safeDist;
  // 플레이어나 화구 카트·빈백 등 동적 소품이 바로 앞을 막고 있으면 멈춰서 길을 비켜 준다.
  const playerBlocking =
    playerDistance < CLOSE_PLAYER_YIELD_DISTANCE ||
    (distance > 0 && playerDistance < YIELD_DISTANCE && (player.x - npc.x) * dx + (player.y - npc.y) * dy > 0);
  const propBlocking = distance > 0 && isBlockedByPropAhead(npc, dirX, dirY, options?.blockingProps);
  npc.yielding = playerBlocking || propBlocking;
  if (npc.yielding) {
    settleVelocity();
    if (playerBlocking) updateNpcFacingSmooth(npc, player.x - npc.x, player.y - npc.y, nowMs, false);
    return;
  }
  const finalDist = Math.hypot(finalGoal.x - npc.x, finalGoal.y - npc.y);
  if (finalDist <= Math.max(2.5, speed * dt)) {
    if (!canOccupy || canOccupy(finalGoal.x, finalGoal.y, NPC_RADIUS)) {
      npc.x = finalGoal.x;
      npc.y = finalGoal.y;
    }
    npc.vx = 0;
    npc.vy = 0;
    npc.waypoints = [];
    npc.waypointIndex = 0;
    npc.waypointTargetIndex = -1;
    npc.target = (npc.target + 1) % patrol.length;
    npc.waitUntil = nowMs + 1500 + npc.random() * 3500;
    return;
  }
  if (distance <= Math.max(2.5, speed * dt) && npc.waypointIndex < npc.waypoints.length - 1) {
    npc.waypointIndex += 1;
  }
  // 순찰 지점 도착 직전(22px)부터 부드럽게 감속하고 출발 시 가속 램프를 적용한다.
  const arriveScale = finalDist < 22 ? Math.max(0.32, finalDist / 22) : 1;
  const sep = computeNpcSeparation(npc, options?.otherNpcs, speed);
  const desiredVx = dirX * speed * arriveScale + sep.vx;
  const desiredVy = dirY * speed * arriveScale + sep.vy;
  const ramp = dt > 0 ? 1 - Math.exp(-dt * 10) : 1;
  npc.vx += (desiredVx - npc.vx) * ramp;
  npc.vy += (desiredVy - npc.vy) * ramp;
  if (!tryStep(npc.x + npc.vx * dt, npc.y + npc.vy * dt)) {
    skipPatrolStop(900);
    return;
  }
  updateNpcFacingSmooth(npc, dx, dy, nowMs, true);
  npc.moving = Math.hypot(npc.vx, npc.vy) > 6;
}

/** 런타임 내 모든 NPC를 정적 충돌·상호 회피·소품 양보를 반영해 일괄 진행하고 키네마틱 목표를 동기화한다. */
export function stepOffice2dNpcCrowd(params: {
  readonly npcs: readonly { readonly state: Office2dNpcState }[];
  readonly player: StudioVirtualSpacePoint;
  readonly npcDt: number;
  readonly nowMs: number;
  readonly manifest: StudioVirtualSpaceWorldManifest;
  readonly physicsProps: readonly { readonly id: string; readonly x: number; readonly y: number; readonly shape: { readonly type: "circle"; readonly radius: number } | { readonly type: "box"; readonly halfWidth: number; readonly halfHeight: number } }[];
  readonly getPropBody: (id: string) => { readonly x: number; readonly y: number } | undefined;
  readonly canOccupy: (x: number, y: number, radius: number) => boolean;
  readonly setKinematicTarget: (id: string, x: number, y: number) => void;
}): void {
  const { npcs, player, npcDt, nowMs, manifest, physicsProps, getPropBody, canOccupy, setKinematicTarget } = params;
  const steps = npcDt > 0.05 ? 2 : 1;
  const stepOptions: Office2dNpcStepOptions = {
    canOccupy,
    otherNpcs: npcs.map((entry) => entry.state),
    blockingProps: physicsProps.map((prop) => {
      const pb = getPropBody(`prop:${prop.id}`);
      const halfWidth = prop.shape.type === "circle" ? prop.shape.radius : prop.shape.halfWidth;
      const halfHeight = prop.shape.type === "circle" ? prop.shape.radius : prop.shape.halfHeight;
      return { x: pb?.x ?? prop.x, y: pb?.y ?? prop.y, halfWidth, halfHeight };
    }),
  };
  for (const { state } of npcs) {
    for (let step = 0; step < steps; step += 1) stepOffice2dNpc(state, player, npcDt / steps, nowMs, manifest, stepOptions);
    setKinematicTarget(`npc:${state.definition.id}`, state.x, state.y);
  }
}
