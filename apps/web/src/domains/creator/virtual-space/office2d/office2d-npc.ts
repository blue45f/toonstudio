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
const FACING_TURN_COOLDOWN_MS = 180;
const AMBIENT_MOODS: readonly Office2dNpcMood[] = ["focus", "sparkle", "coffee", "sleepy", "smile"];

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

/** 한 프레임 진행. 가감속 보간·장애물 우회 경로·방향 전환 히스테리시스로 자연스러운 NPC 보행을 만든다. */
export function stepOffice2dNpc(
  npc: Office2dNpcState,
  player: StudioVirtualSpacePoint,
  deltaSeconds: number,
  nowMs: number,
  manifest?: StudioVirtualSpaceWorldManifest,
): void {
  const dt = Math.min(0.05, Math.max(0, Number.isFinite(deltaSeconds) ? deltaSeconds : 0));
  const patrol = npc.definition.patrol ?? [];
  const playerDistance = Math.hypot(player.x - npc.x, player.y - npc.y);
  npc.moving = false;
  updateNpcMood(npc, playerDistance, nowMs);

  const settleVelocity = () => {
    const damp = dt > 0 ? Math.exp(-dt * 14) : 0;
    npc.vx *= damp;
    npc.vy *= damp;
    if (Math.hypot(npc.vx, npc.vy) < 2) {
      npc.vx = 0;
      npc.vy = 0;
    } else if (dt > 0) {
      npc.x += npc.vx * dt;
      npc.y += npc.vy * dt;
      npc.moving = Math.hypot(npc.vx, npc.vy) > 8;
    }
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
    if (playerDistance < LOOK_DISTANCE) {
      updateNpcFacingSmooth(npc, player.x - npc.x, player.y - npc.y, nowMs, false);
    }
    return;
  }
  const targetIdx = npc.target % patrol.length;
  const finalGoal = patrol[targetIdx] ?? npc.definition.point;
  if (manifest && (npc.waypointTargetIndex !== targetIdx || npc.waypointIndex >= npc.waypoints.length)) {
    const path = findStudioWorldPath(manifest, { x: npc.x, y: npc.y }, finalGoal, 12);
    npc.waypoints = path.length > 0 ? path : [finalGoal];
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
  const speed = npc.definition.speed ?? 52;
  // 플레이어가 진행 방향 바로 앞에 있으면 멈춰서 길을 비켜 준다.
  const ahead = distance > 0 && playerDistance < YIELD_DISTANCE && ((player.x - npc.x) * dx + (player.y - npc.y) * dy) > 0;
  npc.yielding = ahead;
  if (ahead) {
    settleVelocity();
    updateNpcFacingSmooth(npc, player.x - npc.x, player.y - npc.y, nowMs, false);
    return;
  }
  const finalDist = Math.hypot(finalGoal.x - npc.x, finalGoal.y - npc.y);
  if (finalDist <= Math.max(2.5, speed * dt)) {
    npc.x = finalGoal.x;
    npc.y = finalGoal.y;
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
  const safeDist = Math.max(1e-4, distance);
  const desiredVx = (dx / safeDist) * speed * arriveScale;
  const desiredVy = (dy / safeDist) * speed * arriveScale;
  const ramp = dt > 0 ? 1 - Math.exp(-dt * 10) : 1;
  npc.vx += (desiredVx - npc.vx) * ramp;
  npc.vy += (desiredVy - npc.vy) * ramp;
  npc.x += npc.vx * dt;
  npc.y += npc.vy * dt;
  updateNpcFacingSmooth(npc, dx, dy, nowMs, true);
  npc.moving = Math.hypot(npc.vx, npc.vy) > 6;
}
