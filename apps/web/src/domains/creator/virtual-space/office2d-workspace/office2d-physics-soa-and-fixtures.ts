/**
 * WASM64 SoA Float32Array ABI 레이아웃·패킹/언패킹 및 2D 스튜디오 기본 물리 월드·소품 픽스처.
 *
 * pack/unpack과 stepOffice2dPhysicsWorld가 동일한 클램프 상수(OFFICE2D_PHYSICS_LIMITS)와
 * stride(11)·플래그 컬럼을 공유해 TypeScript 경로와 향후 Wave-3 Rust WASM64 커널의 동작 일치를 보장한다.
 */
import {
  findPrivateRoomForPoint,
  type Office2dPrivateRoomZone,
  type Office2dWallAabb,
} from "./office2d-spatial-audio-occlusion";

export const OFFICE2D_WASM64_BODY_STRIDE = 11 as const;
export const OFFICE2D_WASM64_WALL_STRIDE = 5 as const;

export const OFFICE2D_PHYSICS_LIMITS = Object.freeze({
  minWorldWidth: 64,
  minWorldHeight: 64,
  defaultWorldWidth: 720,
  defaultWorldHeight: 360,
  minRadius: 6,
  minMass: 0.2,
  minLinearDamping: 0.2,
  minAvatarMaxSpeed: 40,
  defaultAvatarMaxSpeed: 210,
} as const);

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
  dampingOrMaxSpeed: 10,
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
    width: OFFICE2D_PHYSICS_LIMITS.defaultWorldWidth,
    height: OFFICE2D_PHYSICS_LIMITS.defaultWorldHeight,
    avatar: {
      id: "self",
      x: 184,
      y: 196,
      vx: 0,
      vy: 0,
      radius: 15,
      maxSpeed: OFFICE2D_PHYSICS_LIMITS.defaultAvatarMaxSpeed,
      privateRoomId: null,
    },
    props: createDefaultOffice2dPushableProps(),
    walls,
    privateRooms,
  };
}

/** WASM64 커널 전달용 SoA Float32Array 패킹 (index 0 = avatar, 1..N = props, step과 동일 클램프 적용). */
export function packOffice2dBodiesToSoa(
  avatar: Office2dAvatarBody,
  props: readonly Office2dPushableProp[],
): Float32Array {
  const buf = new Float32Array((1 + props.length) * OFFICE2D_WASM64_BODY_STRIDE);
  buf[0] = safeFinite(avatar.x, 120);
  buf[1] = safeFinite(avatar.y, 120);
  buf[2] = safeFinite(avatar.vx, 0);
  buf[3] = safeFinite(avatar.vy, 0);
  buf[4] = Math.max(OFFICE2D_PHYSICS_LIMITS.minRadius, safeFinite(avatar.radius, 15));
  buf[5] = 2.0;
  buf[6] = 0.0;
  buf[7] = 0.15;
  buf[8] = 0.5;
  buf[9] = OFFICE2D_SOA_FLAG_AVATAR;
  buf[10] = Math.max(
    OFFICE2D_PHYSICS_LIMITS.minAvatarMaxSpeed,
    safeFinite(avatar.maxSpeed, OFFICE2D_PHYSICS_LIMITS.defaultAvatarMaxSpeed),
  );

  for (let i = 0; i < props.length; i += 1) {
    const p = props[i];
    if (!p) continue;
    const base = (i + 1) * OFFICE2D_WASM64_BODY_STRIDE;
    const mass = Math.max(OFFICE2D_PHYSICS_LIMITS.minMass, safeFinite(p.mass, 1));
    buf[base + 0] = safeFinite(p.x, safeFinite(p.homeX, 0));
    buf[base + 1] = safeFinite(p.y, safeFinite(p.homeY, 0));
    buf[base + 2] = safeFinite(p.vx, 0);
    buf[base + 3] = safeFinite(p.vy, 0);
    buf[base + 4] = Math.max(OFFICE2D_PHYSICS_LIMITS.minRadius, safeFinite(p.radius, 12));
    buf[base + 5] = mass;
    buf[base + 6] = clamp(safeFinite(p.restitution, 0.4), 0, 1);
    buf[base + 7] = clamp(safeFinite(p.friction, 0.3), 0, 1);
    buf[base + 8] = 1 / mass;
    buf[base + 9] = OFFICE2D_SOA_FLAG_PROP;
    buf[base + 10] = Math.max(OFFICE2D_PHYSICS_LIMITS.minLinearDamping, safeFinite(p.linearDamping, 2.5));
  }
  return buf;
}

/**
 * WASM64 SoA Float32Array 버퍼에서 불변 아바타·소품 상태 복원.
 * 버퍼 길이·바디 수·플래그 컬럼이 일치하지 않으면 fail-closed로 기존 템플릿을 그대로 반환한다.
 */
export function unpackOffice2dBodiesFromSoa(
  buffer: Float32Array,
  avatarTemplate: Office2dAvatarBody,
  propsTemplate: readonly Office2dPushableProp[],
  privateRooms: readonly Office2dPrivateRoomZone[],
): { readonly avatar: Office2dAvatarBody; readonly props: readonly Office2dPushableProp[] } {
  const expectedLength = (1 + propsTemplate.length) * OFFICE2D_WASM64_BODY_STRIDE;
  if (
    buffer.length !== expectedLength
    || buffer.length % OFFICE2D_WASM64_BODY_STRIDE !== 0
    || buffer[OFFICE2D_SOA_OFFSET.flags] !== OFFICE2D_SOA_FLAG_AVATAR
  ) {
    return { avatar: avatarTemplate, props: propsTemplate };
  }
  for (let i = 0; i < propsTemplate.length; i += 1) {
    const base = (i + 1) * OFFICE2D_WASM64_BODY_STRIDE;
    if (buffer[base + OFFICE2D_SOA_OFFSET.flags] !== OFFICE2D_SOA_FLAG_PROP) {
      return { avatar: avatarTemplate, props: propsTemplate };
    }
  }

  const ax = safeFinite(buffer[0] ?? avatarTemplate.x, avatarTemplate.x);
  const ay = safeFinite(buffer[1] ?? avatarTemplate.y, avatarTemplate.y);
  const room = findPrivateRoomForPoint(ax, ay, privateRooms);
  const avatar: Office2dAvatarBody = {
    ...avatarTemplate,
    x: ax,
    y: ay,
    vx: safeFinite(buffer[2] ?? 0, 0),
    vy: safeFinite(buffer[3] ?? 0, 0),
    maxSpeed: Math.max(
      OFFICE2D_PHYSICS_LIMITS.minAvatarMaxSpeed,
      safeFinite(buffer[10] ?? avatarTemplate.maxSpeed, avatarTemplate.maxSpeed),
    ),
    privateRoomId: room?.id ?? null,
  };
  const props = propsTemplate.map((template, idx) => {
    const base = (idx + 1) * OFFICE2D_WASM64_BODY_STRIDE;
    return {
      ...template,
      x: safeFinite(buffer[base + 0] ?? template.x, safeFinite(template.homeX, 0)),
      y: safeFinite(buffer[base + 1] ?? template.y, safeFinite(template.homeY, 0)),
      vx: safeFinite(buffer[base + 2] ?? 0, 0),
      vy: safeFinite(buffer[base + 3] ?? 0, 0),
      linearDamping: Math.max(
        OFFICE2D_PHYSICS_LIMITS.minLinearDamping,
        safeFinite(buffer[base + 10] ?? template.linearDamping, template.linearDamping),
      ),
    };
  });
  return { avatar, props };
}
