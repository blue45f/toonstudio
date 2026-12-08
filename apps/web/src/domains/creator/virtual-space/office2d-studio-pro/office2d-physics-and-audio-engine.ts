/**
 * WASM64 SoA Float32Array ABI 호환 2D 강체·밀기 물리 솔버.
 *
 * - 질량 제곱(1/m²) 증폭 없는 안정적 임펄스 + 소품 속도 상한(|v|*subDt <= radius*0.5)으로 벽 관통 방지
 * - 이전 위치(prevX, prevY) 기준 중심 내부 탈출 방향 판정
 * - 중첩 NaN 및 비유한 월드 경계 fail-closed 방어
 */
import {
  OFFICE2D_PHYSICS_LIMITS,
  packOffice2dBodiesToSoa,
  unpackOffice2dBodiesFromSoa,
  type Office2dAvatarBody,
  type Office2dMoveInput,
  type Office2dPhysicsStepResult,
  type Office2dPhysicsWorldState,
  type Office2dPushableProp,
} from "./office2d-physics-soa-and-fixtures";
import {
  findPrivateRoomForPoint,
  normalizeWallAabb,
  setSpatialAudioWasm64Runtime,
  type Office2dWallAabb,
} from "./office2d-spatial-audio-occlusion";
import type { StudioWasm64ExtendedSuiteRuntime } from "../../wasm64-runtime-bridge/wasm64-extended-suite-types";

export {
  createDefaultOffice2dPhysicsWorld,
  createDefaultOffice2dPushableProps,
  OFFICE2D_PHYSICS_LIMITS,
  OFFICE2D_SOA_FLAG_AVATAR,
  OFFICE2D_SOA_FLAG_PROP,
  OFFICE2D_SOA_OFFSET,
  OFFICE2D_WASM64_BODY_STRIDE,
  OFFICE2D_WASM64_WALL_STRIDE,
  packOffice2dBodiesToSoa,
  unpackOffice2dBodiesFromSoa,
  type Office2dAvatarBody,
  type Office2dMoveInput,
  type Office2dPhysicsStepResult,
  type Office2dPhysicsWorldState,
  type Office2dPushableProp,
  type Office2dPushablePropKind,
} from "./office2d-physics-soa-and-fixtures";

export {
  computeSpatialAudioAndProximity,
  findPrivateRoomForPoint,
  Office2dSpatialHashGrid,
  raycastWallOcclusions,
  type Office2dPrivateRoomZone,
  type Office2dSpatialAudioSnapshot,
  type Office2dSpatialPeerAudio,
  type Office2dSpatialPeerPoint,
  type Office2dWallAabb,
} from "./office2d-spatial-audio-occlusion";

const MAX_SUBSTEP_DT = 1 / 60;
const MAX_STEP_DT = 0.05;
const STOP_SPEED_EPS = 0.75;

let activeOffice2dWasmRuntime: StudioWasm64ExtendedSuiteRuntime | null = null;
let sharedOffice2dWarmUpPromise: Promise<boolean> | null = null;

/** Office2D 물리·음향 엔진이 사용할 Rust WASM64 런타임을 주입(또는 해제)한다. */
export function setOffice2dPhysicsWasm64Runtime(
  runtime: StudioWasm64ExtendedSuiteRuntime | null,
): void {
  activeOffice2dWasmRuntime = runtime;
  setSpatialAudioWasm64Runtime(runtime);
}

/** 현재 등록된 Office2D WASM64 런타임 여부를 반환한다. */
export function getOffice2dPhysicsWasm64Runtime(): StudioWasm64ExtendedSuiteRuntime | null {
  return activeOffice2dWasmRuntime;
}

/** 동적 import로 WASM64 확장 스위트를 예열한다(실패 시 순수 TS 폴백 유지). */
export function warmUpOffice2dPhysicsWasm64(): Promise<boolean> {
  if (activeOffice2dWasmRuntime?.virtualSpaceSim) return Promise.resolve(true);
  if (typeof fetch !== "function") return Promise.resolve(false);
  if (!sharedOffice2dWarmUpPromise) {
    sharedOffice2dWarmUpPromise = import("../../wasm64-runtime-bridge/wasm64-extended-suite-loader")
      .then((mod) => mod.loadStudioWasm64ExtendedSuiteRuntime())
      .then((runtime) => {
        if (!runtime?.virtualSpaceSim) return false;
        setOffice2dPhysicsWasm64Runtime(runtime);
        return true;
      })
      .catch(() => false);
  }
  return sharedOffice2dWarmUpPromise;
}

function safeFinite(value: number, fallback = 0): number {
  return Number.isFinite(value) ? value : fallback;
}

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return value < min ? min : value > max ? max : value;
}

function clampSpeed(circle: { vx: number; vy: number }, maxSpeed: number): void {
  const speed = Math.hypot(circle.vx, circle.vy);
  if (speed > maxSpeed && speed > 1e-8) {
    const scale = maxSpeed / speed;
    circle.vx *= scale;
    circle.vy *= scale;
  }
}

interface MutableCircle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  mass: number;
  restitution: number;
  friction: number;
}

function resolveCircleVsWallAabb(
  circle: MutableCircle,
  wall: Office2dWallAabb,
  slideOnly: boolean,
  prevX: number,
  prevY: number,
): boolean {
  if (!wall.blocksMovement) return false;
  const box = normalizeWallAabb(wall);
  const closestX = clamp(circle.x, box.minX, box.maxX);
  const closestY = clamp(circle.y, box.minY, box.maxY);
  const dx = circle.x - closestX;
  const dy = circle.y - closestY;
  const distSq = dx * dx + dy * dy;
  if (distSq >= circle.radius * circle.radius) return false;

  let nx = 0;
  let ny = 0;
  let penetration: number;
  if (distSq > 1e-8) {
    const dist = Math.sqrt(distSq);
    nx = dx / dist;
    ny = dy / dist;
    penetration = circle.radius - dist;
  } else if (prevX <= box.minX) {
    nx = -1;
    penetration = circle.x - box.minX + circle.radius;
  } else if (prevX >= box.maxX) {
    nx = 1;
    penetration = box.maxX - circle.x + circle.radius;
  } else if (prevY <= box.minY) {
    ny = -1;
    penetration = circle.y - box.minY + circle.radius;
  } else if (prevY >= box.maxY) {
    ny = 1;
    penetration = box.maxY - circle.y + circle.radius;
  } else {
    const leftPen = circle.x - box.minX;
    const rightPen = box.maxX - circle.x;
    const topPen = circle.y - box.minY;
    const bottomPen = box.maxY - circle.y;
    const minPen = Math.min(leftPen, rightPen, topPen, bottomPen);
    if (minPen === leftPen) {
      nx = -1;
      penetration = leftPen + circle.radius;
    } else if (minPen === rightPen) {
      nx = 1;
      penetration = rightPen + circle.radius;
    } else if (minPen === topPen) {
      ny = -1;
      penetration = topPen + circle.radius;
    } else {
      ny = 1;
      penetration = bottomPen + circle.radius;
    }
  }

  circle.x += nx * penetration;
  circle.y += ny * penetration;

  const vn = circle.vx * nx + circle.vy * ny;
  if (vn < 0) {
    if (slideOnly) {
      circle.vx -= vn * nx;
      circle.vy -= vn * ny;
    } else {
      const restitution = clamp(circle.restitution, 0, 1);
      const tx = -ny;
      const ty = nx;
      const vt = circle.vx * tx + circle.vy * ty;
      const dampedVt = vt * Math.max(0, 1 - clamp(circle.friction, 0, 1) * 0.45);
      const bouncedVn = -vn * restitution;
      circle.vx = nx * bouncedVn + tx * dampedVt;
      circle.vy = ny * bouncedVn + ty * dampedVt;
    }
  }
  return true;
}

function clampToWorldBounds(
  circle: MutableCircle,
  width: number,
  height: number,
  bounce: boolean,
): void {
  const minX = circle.radius;
  const maxX = Math.max(circle.radius, width - circle.radius);
  const minY = circle.radius;
  const maxY = Math.max(circle.radius, height - circle.radius);
  const e = bounce ? clamp(circle.restitution, 0, 1) : 0;

  if (circle.x < minX) {
    circle.x = minX;
    if (circle.vx < 0) circle.vx = bounce ? -circle.vx * e : 0;
  } else if (circle.x > maxX) {
    circle.x = maxX;
    if (circle.vx > 0) circle.vx = bounce ? -circle.vx * e : 0;
  }
  if (circle.y < minY) {
    circle.y = minY;
    if (circle.vy < 0) circle.vy = bounce ? -circle.vy * e : 0;
  } else if (circle.y > maxY) {
    circle.y = maxY;
    if (circle.vy > 0) circle.vy = bounce ? -circle.vy * e : 0;
  }
}

/**
 * 결정론적 2D 강체·슬라이딩 충돌 + 밀기 소품 물리 1스텝.
 * 비유한(NaN/Infinity) 또는 dt <= 0 입력 시 상태를 변질시키지 않고 fail-closed로 반환한다.
 */
export function stepOffice2dPhysicsWorld(
  world: Office2dPhysicsWorldState,
  input: Office2dMoveInput,
): Office2dPhysicsStepResult {
  const worldWidth = Math.max(
    OFFICE2D_PHYSICS_LIMITS.minWorldWidth,
    safeFinite(world.width, OFFICE2D_PHYSICS_LIMITS.defaultWorldWidth),
  );
  const worldHeight = Math.max(
    OFFICE2D_PHYSICS_LIMITS.minWorldHeight,
    safeFinite(world.height, OFFICE2D_PHYSICS_LIMITS.defaultWorldHeight),
  );
  const rawDt = input.dtSec;
  if (!Number.isFinite(rawDt) || rawDt <= 0) {
    return {
      state: { ...world, width: worldWidth, height: worldHeight },
      avatarMovedDistancePx: 0,
      collidedWallIds: [],
      pushedPropIds: [],
      activePrivateRoomId: findPrivateRoomForPoint(world.avatar.x, world.avatar.y, world.privateRooms)?.id ?? null,
      soaBuffer: packOffice2dBodiesToSoa(world.avatar, world.props),
    };
  }

  if (activeOffice2dWasmRuntime?.virtualSpaceSim) {
    try {
      const bodiesSoa = packOffice2dBodiesToSoa(world.avatar, world.props);
      const wallsSoa = new Float32Array(world.walls.length * 5);
      for (let w = 0; w < world.walls.length; w += 1) {
        const wall = world.walls[w];
        if (!wall) continue;
        const box = normalizeWallAabb(wall);
        const base = w * 5;
        wallsSoa[base] = box.minX;
        wallsSoa[base + 1] = box.minY;
        wallsSoa[base + 2] = box.maxX;
        wallsSoa[base + 3] = box.maxY;
        wallsSoa[base + 4] = wall.blocksMovement ? 1 : 0;
      }
      const wasmRes = activeOffice2dWasmRuntime.virtualSpaceSim.stepOffice2dPhysicsSoa({
        bodiesSoa,
        bodyCount: 1 + world.props.length,
        wallsSoa,
        wallCount: world.walls.length,
        worldWidth,
        worldHeight,
        dtSec: rawDt,
        moveX: safeFinite(input.inputX, 0),
        moveY: safeFinite(input.inputY, 0),
        sprint: Boolean(input.sprint),
      });
      const unpacked = unpackOffice2dBodiesFromSoa(
        wasmRes.bodiesSoa,
        world.avatar,
        world.props,
        world.privateRooms,
      );
      const collidedWallIds: string[] = [];
      for (let w = 0; w < world.walls.length; w += 1) {
        if ((wasmRes.collidedWallFlags[w] ?? 0) !== 0 && world.walls[w]) {
          collidedWallIds.push(world.walls[w]!.id);
        }
      }
      const pushedPropIds: string[] = [];
      for (let p = 0; p < world.props.length; p += 1) {
        if ((wasmRes.pushedPropFlags[p] ?? 0) !== 0 && world.props[p]) {
          pushedPropIds.push(world.props[p]!.id);
        }
      }
      return {
        state: {
          ...world,
          width: worldWidth,
          height: worldHeight,
          avatar: unpacked.avatar,
          props: unpacked.props,
        },
        avatarMovedDistancePx: wasmRes.avatarMovedDistancePx,
        collidedWallIds,
        pushedPropIds,
        activePrivateRoomId: unpacked.avatar.privateRoomId,
        soaBuffer: wasmRes.bodiesSoa,
      };
    } catch {
      // 런타임이 해제되었거나 예외가 발생하면 투명하게 순수 TypeScript 솔버로 폴백한다.
    }
  }

  const clampedDt = Math.min(rawDt, MAX_STEP_DT);
  const substeps = Math.max(1, Math.ceil(clampedDt / MAX_SUBSTEP_DT));
  const subDt = clampedDt / substeps;

  const rawInX = safeFinite(input.inputX, 0);
  const rawInY = safeFinite(input.inputY, 0);
  const inMag = Math.hypot(rawInX, rawInY);
  const dirX = inMag > 1e-6 ? rawInX / Math.max(1, inMag) : 0;
  const dirY = inMag > 1e-6 ? rawInY / Math.max(1, inMag) : 0;
  const targetSpeed =
    Math.max(
      OFFICE2D_PHYSICS_LIMITS.minAvatarMaxSpeed,
      safeFinite(world.avatar.maxSpeed, OFFICE2D_PHYSICS_LIMITS.defaultAvatarMaxSpeed),
    ) * (input.sprint ? 1.45 : 1.0);

  const avatar: MutableCircle = {
    x: safeFinite(world.avatar.x, worldWidth * 0.5),
    y: safeFinite(world.avatar.y, worldHeight * 0.5),
    vx: safeFinite(world.avatar.vx, 0),
    vy: safeFinite(world.avatar.vy, 0),
    radius: Math.max(OFFICE2D_PHYSICS_LIMITS.minRadius, safeFinite(world.avatar.radius, 15)),
    mass: 2.0,
    restitution: 0,
    friction: 0.15,
  };
  clampToWorldBounds(avatar, worldWidth, worldHeight, false);

  const props = world.props.map((p) => {
    const safeHomeX = safeFinite(p.homeX, worldWidth * 0.5);
    const safeHomeY = safeFinite(p.homeY, worldHeight * 0.5);
    const body: MutableCircle = {
      x: safeFinite(p.x, safeHomeX),
      y: safeFinite(p.y, safeHomeY),
      vx: safeFinite(p.vx, 0),
      vy: safeFinite(p.vy, 0),
      radius: Math.max(OFFICE2D_PHYSICS_LIMITS.minRadius, safeFinite(p.radius, 12)),
      mass: Math.max(OFFICE2D_PHYSICS_LIMITS.minMass, safeFinite(p.mass, 1)),
      restitution: clamp(safeFinite(p.restitution, 0.4), 0, 1),
      friction: clamp(safeFinite(p.friction, 0.3), 0, 1),
    };
    clampToWorldBounds(body, worldWidth, worldHeight, false);
    return {
      template: p,
      body,
      linearDamping: Math.max(OFFICE2D_PHYSICS_LIMITS.minLinearDamping, safeFinite(p.linearDamping, 2.5)),
    };
  });

  const startX = avatar.x;
  const startY = avatar.y;
  const collidedWalls = new Set<string>();
  const pushedProps = new Set<string>();

  for (let step = 0; step < substeps; step += 1) {
    const prevAvatarX = avatar.x;
    const prevAvatarY = avatar.y;
    const blend = 1 - Math.exp(-18 * subDt);
    avatar.vx += (dirX * targetSpeed - avatar.vx) * blend;
    avatar.vy += (dirY * targetSpeed - avatar.vy) * blend;
    if (inMag <= 1e-6 && Math.hypot(avatar.vx, avatar.vy) < STOP_SPEED_EPS) {
      avatar.vx = 0;
      avatar.vy = 0;
    }

    avatar.x += avatar.vx * subDt;
    avatar.y += avatar.vy * subDt;

    for (const wall of world.walls) {
      if (resolveCircleVsWallAabb(avatar, wall, true, prevAvatarX, prevAvatarY)) collidedWalls.add(wall.id);
    }
    clampToWorldBounds(avatar, worldWidth, worldHeight, false);

    // 아바타 vs 밀기 소품 (질량 제곱 증폭 없는 속도 변화량 하한 + 분리 중 재밀기 차단 + 벽 관통 방지 상한)
    for (const entry of props) {
      const prop = entry.body;
      const prevPropX = prop.x;
      const prevPropY = prop.y;
      const dx = prop.x - avatar.x;
      const dy = prop.y - avatar.y;
      const minDist = avatar.radius + prop.radius;
      const distSq = dx * dx + dy * dy;
      if (distSq < minDist * minDist) {
        const dist = distSq > 1e-8 ? Math.sqrt(distSq) : 1;
        const nx = distSq > 1e-8 ? dx / dist : 1;
        const ny = distSq > 1e-8 ? dy / dist : 0;
        const overlap = minDist - dist;
        const totalMass = avatar.mass + prop.mass;

        avatar.x -= nx * overlap * (prop.mass / totalMass) * 0.35;
        avatar.y -= ny * overlap * (prop.mass / totalMass) * 0.35;
        prop.x += nx * overlap * (avatar.mass / totalMass) * 0.85;
        prop.y += ny * overlap * (avatar.mass / totalMass) * 0.85;

        const avatarVn = avatar.vx * nx + avatar.vy * ny;
        const propVn = prop.vx * nx + prop.vy * ny;
        const relVn = propVn - avatarVn;
        if (relVn < 0) {
          const j = (-(1 + prop.restitution) * relVn) / (1 / avatar.mass + 1 / prop.mass);
          const dv = Math.max(j / prop.mass, 35);
          prop.vx += dv * nx;
          prop.vy += dv * ny;
          pushedProps.add(entry.template.id);
        } else if (avatarVn > propVn + 1) {
          const dv = Math.min(42, avatarVn - propVn);
          prop.vx += dv * nx;
          prop.vy += dv * ny;
          pushedProps.add(entry.template.id);
        }
        clampSpeed(prop, (prop.radius * 0.5) / subDt);
        for (const wall of world.walls) resolveCircleVsWallAabb(prop, wall, false, prevPropX, prevPropY);
        clampToWorldBounds(prop, worldWidth, worldHeight, true);
      }
    }

    // 소품 간 탄성 충돌
    for (let i = 0; i < props.length; i += 1) {
      const a = props[i];
      if (!a) continue;
      for (let j = i + 1; j < props.length; j += 1) {
        const b = props[j];
        if (!b) continue;
        const dx = b.body.x - a.body.x;
        const dy = b.body.y - a.body.y;
        const minDist = a.body.radius + b.body.radius;
        const distSq = dx * dx + dy * dy;
        if (distSq < minDist * minDist) {
          const dist = distSq > 1e-8 ? Math.sqrt(distSq) : 1;
          const nx = distSq > 1e-8 ? dx / dist : 1;
          const ny = distSq > 1e-8 ? dy / dist : 0;
          const overlap = minDist - dist;
          const invA = 1 / a.body.mass;
          const invB = 1 / b.body.mass;
          const invSum = invA + invB;

          a.body.x -= nx * overlap * (invA / invSum);
          a.body.y -= ny * overlap * (invA / invSum);
          b.body.x += nx * overlap * (invB / invSum);
          b.body.y += ny * overlap * (invB / invSum);

          const relVn = (b.body.vx - a.body.vx) * nx + (b.body.vy - a.body.vy) * ny;
          if (relVn < 0) {
            const e = Math.max(a.body.restitution, b.body.restitution);
            const imp = (-(1 + e) * relVn) / invSum;
            a.body.vx -= imp * invA * nx;
            a.body.vy -= imp * invA * ny;
            b.body.vx += imp * invB * nx;
            b.body.vy += imp * invB * ny;
            clampSpeed(a.body, (a.body.radius * 0.5) / subDt);
            clampSpeed(b.body, (b.body.radius * 0.5) / subDt);
          }
        }
      }
    }

    // 소품 속도 상한 + 감쇠 + 이전 좌표 기준 벽 바운스
    for (const entry of props) {
      const prop = entry.body;
      const prevPropX = prop.x;
      const prevPropY = prop.y;
      clampSpeed(prop, (prop.radius * 0.5) / subDt);
      const damp = Math.exp(-entry.linearDamping * subDt);
      prop.vx *= damp;
      prop.vy *= damp;
      if (Math.hypot(prop.vx, prop.vy) < STOP_SPEED_EPS) {
        prop.vx = 0;
        prop.vy = 0;
      }
      prop.x += prop.vx * subDt;
      prop.y += prop.vy * subDt;
      for (const wall of world.walls) resolveCircleVsWallAabb(prop, wall, false, prevPropX, prevPropY);
      clampToWorldBounds(prop, worldWidth, worldHeight, true);
    }

    for (const wall of world.walls) {
      if (resolveCircleVsWallAabb(avatar, wall, true, prevAvatarX, prevAvatarY)) collidedWalls.add(wall.id);
    }
    clampToWorldBounds(avatar, worldWidth, worldHeight, false);
  }

  const activeRoom = findPrivateRoomForPoint(avatar.x, avatar.y, world.privateRooms);
  const nextAvatar: Office2dAvatarBody = {
    ...world.avatar,
    x: avatar.x,
    y: avatar.y,
    vx: avatar.vx,
    vy: avatar.vy,
    privateRoomId: activeRoom?.id ?? null,
  };
  const nextProps: readonly Office2dPushableProp[] = props.map((entry) => ({
    ...entry.template,
    x: entry.body.x,
    y: entry.body.y,
    vx: entry.body.vx,
    vy: entry.body.vy,
  }));

  return {
    state: { ...world, width: worldWidth, height: worldHeight, avatar: nextAvatar, props: nextProps },
    avatarMovedDistancePx: Math.hypot(nextAvatar.x - startX, nextAvatar.y - startY),
    collidedWallIds: [...collidedWalls],
    pushedPropIds: [...pushedProps],
    activePrivateRoomId: activeRoom?.id ?? null,
    soaBuffer: packOffice2dBodiesToSoa(nextAvatar, nextProps),
  };
}
