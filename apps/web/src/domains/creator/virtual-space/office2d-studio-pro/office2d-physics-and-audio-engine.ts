/**
 * WASM64 SoA Float32Array ABI 호환 2D 강체·밀기 물리 엔진.
 *
 * Wave-3 Rust WASM64 커널 연동 전까지 동일한 SoA Float32Array 메모리 레이아웃을
 * 순수 TypeScript로 결정론적 실행한다. NaN/Infinity 및 음수 dt에 fail-closed 방어한다.
 */
import {
  findPrivateRoomForPoint,
  normalizeWallAabb,
  type Office2dPrivateRoomZone,
  type Office2dWallAabb,
} from "./office2d-spatial-audio-occlusion";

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

export const OFFICE2D_WASM64_BODY_STRIDE = 10 as const;
export const OFFICE2D_WASM64_WALL_STRIDE = 5 as const;

export const OFFICE2D_SOA_OFFSET = Object.freeze({
  x: 0,
  y: 1,
  vx: 2,
  vy: 3,
  radius: 4,
  mass: 5,
  restitution: 6,
  friction: 7,
  invMass: 8,
  flags: 9,
} as const);

export const OFFICE2D_SOA_FLAG_AVATAR = 1 as const;
export const OFFICE2D_SOA_FLAG_PROP = 2 as const;

export type Office2dPushablePropKind =
  | "swivel-chair"
  | "mobile-whiteboard"
  | "deadline-trophy"
  | "lounge-cushion";

export interface Office2dAvatarBody {
  readonly id: string;
  readonly x: number;
  readonly y: number;
  readonly vx: number;
  readonly vy: number;
  readonly radius: number;
  readonly maxSpeed: number;
  readonly privateRoomId: string | null;
}

export interface Office2dPushableProp {
  readonly id: string;
  readonly kind: Office2dPushablePropKind;
  readonly labelKo: string;
  readonly x: number;
  readonly y: number;
  readonly vx: number;
  readonly vy: number;
  readonly radius: number;
  readonly mass: number;
  readonly restitution: number;
  readonly friction: number;
  readonly linearDamping: number;
  readonly homeX: number;
  readonly homeY: number;
}

export interface Office2dPhysicsWorldState {
  readonly width: number;
  readonly height: number;
  readonly avatar: Office2dAvatarBody;
  readonly props: readonly Office2dPushableProp[];
  readonly walls: readonly Office2dWallAabb[];
  readonly privateRooms: readonly Office2dPrivateRoomZone[];
}

export interface Office2dMoveInput {
  readonly inputX: number;
  readonly inputY: number;
  readonly sprint?: boolean;
  readonly dtSec: number;
}

export interface Office2dPhysicsStepResult {
  readonly state: Office2dPhysicsWorldState;
  readonly avatarMovedDistancePx: number;
  readonly collidedWallIds: readonly string[];
  readonly pushedPropIds: readonly string[];
  readonly activePrivateRoomId: string | null;
  readonly soaBuffer: Float32Array;
}

const MAX_SUBSTEP_DT = 1 / 60;
const MAX_STEP_DT = 0.05;
const STOP_SPEED_EPS = 0.75;

function safeFinite(value: number, fallback = 0): number {
  return Number.isFinite(value) ? value : fallback;
}

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return value < min ? min : value > max ? max : value;
}

export function createDefaultOffice2dPushableProps(): readonly Office2dPushableProp[] {
  return Object.freeze([
    {
      id: "prop-swivel-chair",
      kind: "swivel-chair",
      labelKo: "회전의자",
      x: 248,
      y: 168,
      vx: 0,
      vy: 0,
      radius: 14,
      mass: 1.2,
      restitution: 0.62,
      friction: 0.18,
      linearDamping: 2.2,
      homeX: 248,
      homeY: 168,
    },
    {
      id: "prop-mobile-whiteboard",
      kind: "mobile-whiteboard",
      labelKo: "이동식 화이트보드",
      x: 364,
      y: 152,
      vx: 0,
      vy: 0,
      radius: 18,
      mass: 3.4,
      restitution: 0.35,
      friction: 0.38,
      linearDamping: 3.6,
      homeX: 364,
      homeY: 152,
    },
    {
      id: "prop-deadline-trophy",
      kind: "deadline-trophy",
      labelKo: "마감 트로피",
      x: 472,
      y: 236,
      vx: 0,
      vy: 0,
      radius: 11,
      mass: 0.9,
      restitution: 0.78,
      friction: 0.14,
      linearDamping: 1.8,
      homeX: 472,
      homeY: 236,
    },
    {
      id: "prop-lounge-cushion",
      kind: "lounge-cushion",
      labelKo: "휴게실 쿠션",
      x: 562,
      y: 288,
      vx: 0,
      vy: 0,
      radius: 15,
      mass: 0.7,
      restitution: 0.24,
      friction: 0.56,
      linearDamping: 4.8,
      homeX: 562,
      homeY: 288,
    },
  ]);
}

export function createDefaultOffice2dPhysicsWorld(): Office2dPhysicsWorldState {
  const privateRooms: readonly Office2dPrivateRoomZone[] = Object.freeze([
    {
      id: "room-private-review",
      labelKo: "방음 리뷰 회의실",
      minX: 468,
      minY: 24,
      maxX: 696,
      maxY: 176,
      soundproof: true,
    },
  ]);
  const walls: readonly Office2dWallAabb[] = Object.freeze([
    {
      id: "wall-review-divider-top",
      labelKo: "리뷰실 방음 칸막이 상단",
      minX: 462,
      minY: 24,
      maxX: 472,
      maxY: 96,
      blocksMovement: true,
      acousticAttenuationDb: 14,
    },
    {
      id: "wall-review-divider-bottom",
      labelKo: "리뷰실 방음 칸막이 하단",
      minX: 462,
      minY: 132,
      maxX: 472,
      maxY: 180,
      blocksMovement: true,
      acousticAttenuationDb: 14,
    },
    {
      id: "wall-atelier-desk-island",
      labelKo: "메인 작화 책상 아일랜드",
      minX: 140,
      minY: 92,
      maxX: 224,
      maxY: 126,
      blocksMovement: true,
      acousticAttenuationDb: 7,
    },
    {
      id: "wall-color-partition",
      labelKo: "채색 부스 파티션",
      minX: 300,
      minY: 42,
      maxX: 312,
      maxY: 128,
      blocksMovement: true,
      acousticAttenuationDb: 10,
    },
  ]);
  return {
    width: 720,
    height: 360,
    avatar: {
      id: "self",
      x: 184,
      y: 196,
      vx: 0,
      vy: 0,
      radius: 15,
      maxSpeed: 210,
      privateRoomId: null,
    },
    props: createDefaultOffice2dPushableProps(),
    walls,
    privateRooms,
  };
}

/** WASM64 커널 전달용 SoA Float32Array 패킹 (index 0 = avatar, 1..N = props). */
export function packOffice2dBodiesToSoa(
  avatar: Office2dAvatarBody,
  props: readonly Office2dPushableProp[],
): Float32Array {
  const buf = new Float32Array((1 + props.length) * OFFICE2D_WASM64_BODY_STRIDE);
  buf[0] = safeFinite(avatar.x);
  buf[1] = safeFinite(avatar.y);
  buf[2] = safeFinite(avatar.vx);
  buf[3] = safeFinite(avatar.vy);
  buf[4] = Math.max(4, safeFinite(avatar.radius, 15));
  buf[5] = 2.0;
  buf[6] = 0.0;
  buf[7] = 0.15;
  buf[8] = 0.5;
  buf[9] = OFFICE2D_SOA_FLAG_AVATAR;

  for (let i = 0; i < props.length; i += 1) {
    const p = props[i];
    if (!p) continue;
    const base = (i + 1) * OFFICE2D_WASM64_BODY_STRIDE;
    const mass = Math.max(0.1, safeFinite(p.mass, 1));
    buf[base + 0] = safeFinite(p.x);
    buf[base + 1] = safeFinite(p.y);
    buf[base + 2] = safeFinite(p.vx);
    buf[base + 3] = safeFinite(p.vy);
    buf[base + 4] = Math.max(4, safeFinite(p.radius, 12));
    buf[base + 5] = mass;
    buf[base + 6] = clamp(safeFinite(p.restitution, 0.4), 0, 1);
    buf[base + 7] = clamp(safeFinite(p.friction, 0.3), 0, 1);
    buf[base + 8] = 1 / mass;
    buf[base + 9] = OFFICE2D_SOA_FLAG_PROP;
  }
  return buf;
}

/** WASM64 SoA Float32Array 버퍼에서 불변 아바타·소품 상태 복원. */
export function unpackOffice2dBodiesFromSoa(
  buffer: Float32Array,
  avatarTemplate: Office2dAvatarBody,
  propsTemplate: readonly Office2dPushableProp[],
  privateRooms: readonly Office2dPrivateRoomZone[],
): { readonly avatar: Office2dAvatarBody; readonly props: readonly Office2dPushableProp[] } {
  const ax = safeFinite(buffer[0] ?? avatarTemplate.x, avatarTemplate.x);
  const ay = safeFinite(buffer[1] ?? avatarTemplate.y, avatarTemplate.y);
  const room = findPrivateRoomForPoint(ax, ay, privateRooms);
  const avatar: Office2dAvatarBody = {
    ...avatarTemplate,
    x: ax,
    y: ay,
    vx: safeFinite(buffer[2] ?? 0, 0),
    vy: safeFinite(buffer[3] ?? 0, 0),
    privateRoomId: room?.id ?? null,
  };
  const props = propsTemplate.map((template, idx) => {
    const base = (idx + 1) * OFFICE2D_WASM64_BODY_STRIDE;
    if (base + 3 >= buffer.length) return template;
    return {
      ...template,
      x: safeFinite(buffer[base + 0] ?? template.x, template.x),
      y: safeFinite(buffer[base + 1] ?? template.y, template.y),
      vx: safeFinite(buffer[base + 2] ?? 0, 0),
      vy: safeFinite(buffer[base + 3] ?? 0, 0),
    };
  });
  return { avatar, props };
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
      // 모서리 걸림 방지: 벽 법선 속도만 상쇄하고 접선 속도는 유지해 부드럽게 미끄러진다.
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
  const rawDt = input.dtSec;
  if (!Number.isFinite(rawDt) || rawDt <= 0) {
    return {
      state: world,
      avatarMovedDistancePx: 0,
      collidedWallIds: [],
      pushedPropIds: [],
      activePrivateRoomId: findPrivateRoomForPoint(world.avatar.x, world.avatar.y, world.privateRooms)?.id ?? null,
      soaBuffer: packOffice2dBodiesToSoa(world.avatar, world.props),
    };
  }

  const clampedDt = Math.min(rawDt, MAX_STEP_DT);
  const substeps = Math.max(1, Math.ceil(clampedDt / MAX_SUBSTEP_DT));
  const subDt = clampedDt / substeps;

  const rawInX = safeFinite(input.inputX, 0);
  const rawInY = safeFinite(input.inputY, 0);
  const inMag = Math.hypot(rawInX, rawInY);
  const dirX = inMag > 1e-6 ? rawInX / Math.max(1, inMag) : 0;
  const dirY = inMag > 1e-6 ? rawInY / Math.max(1, inMag) : 0;
  const targetSpeed = Math.max(40, safeFinite(world.avatar.maxSpeed, 210)) * (input.sprint ? 1.45 : 1.0);

  const avatar: MutableCircle = {
    x: safeFinite(world.avatar.x, 120),
    y: safeFinite(world.avatar.y, 120),
    vx: safeFinite(world.avatar.vx, 0),
    vy: safeFinite(world.avatar.vy, 0),
    radius: Math.max(6, safeFinite(world.avatar.radius, 15)),
    mass: 2.0,
    restitution: 0,
    friction: 0.15,
  };

  const props = world.props.map((p) => ({
    template: p,
    body: {
      x: safeFinite(p.x, p.homeX),
      y: safeFinite(p.y, p.homeY),
      vx: safeFinite(p.vx, 0),
      vy: safeFinite(p.vy, 0),
      radius: Math.max(6, safeFinite(p.radius, 12)),
      mass: Math.max(0.2, safeFinite(p.mass, 1)),
      restitution: clamp(safeFinite(p.restitution, 0.4), 0, 1),
      friction: clamp(safeFinite(p.friction, 0.3), 0, 1),
    } satisfies MutableCircle,
    linearDamping: Math.max(0.2, safeFinite(p.linearDamping, 2.5)),
  }));

  const startX = avatar.x;
  const startY = avatar.y;
  const collidedWalls = new Set<string>();
  const pushedProps = new Set<string>();

  for (let step = 0; step < substeps; step += 1) {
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
      if (resolveCircleVsWallAabb(avatar, wall, true)) collidedWalls.add(wall.id);
    }
    clampToWorldBounds(avatar, world.width, world.height, false);

    // 아바타 vs 밀기 소품 충격량 전달
    for (const entry of props) {
      const prop = entry.body;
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

        const relVn = (prop.vx - avatar.vx) * nx + (prop.vy - avatar.vy) * ny;
        if (relVn < 0) {
          const j = (-(1 + prop.restitution) * relVn) / (1 / avatar.mass + 1 / prop.mass);
          const impulse = Math.max(j, 35 * (avatar.mass / prop.mass));
          prop.vx += (impulse / prop.mass) * nx;
          prop.vy += (impulse / prop.mass) * ny;
          pushedProps.add(entry.template.id);
        } else if (Math.hypot(avatar.vx, avatar.vy) > 5) {
          prop.vx += nx * 42 * (avatar.mass / prop.mass);
          prop.vy += ny * 42 * (avatar.mass / prop.mass);
          pushedProps.add(entry.template.id);
        }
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
          }
        }
      }
    }

    // 소품 속도 감쇠 + 벽 바운스
    for (const entry of props) {
      const prop = entry.body;
      const damp = Math.exp(-entry.linearDamping * subDt);
      prop.vx *= damp;
      prop.vy *= damp;
      if (Math.hypot(prop.vx, prop.vy) < STOP_SPEED_EPS) {
        prop.vx = 0;
        prop.vy = 0;
      }
      prop.x += prop.vx * subDt;
      prop.y += prop.vy * subDt;
      for (const wall of world.walls) resolveCircleVsWallAabb(prop, wall, false);
      clampToWorldBounds(prop, world.width, world.height, true);
    }

    for (const wall of world.walls) {
      if (resolveCircleVsWallAabb(avatar, wall, true)) collidedWalls.add(wall.id);
    }
    clampToWorldBounds(avatar, world.width, world.height, false);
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
    state: { ...world, avatar: nextAvatar, props: nextProps },
    avatarMovedDistancePx: Math.hypot(nextAvatar.x - startX, nextAvatar.y - startY),
    collidedWallIds: [...collidedWalls],
    pushedPropIds: [...pushedProps],
    activePrivateRoomId: activeRoom?.id ?? null,
    soaBuffer: packOffice2dBodiesToSoa(nextAvatar, nextProps),
  };
}
