/**
 * 절차형 헤어 가이드 스플라인·다이아몬드 리본 단면·두피 4구역 UV·Verlet 스프링 물리 모듈.
 *
 * 클린룸: 외부 상용 바이너리·역공학 원장은 보지 않고 Catmull-Rom + 3차 베지어 혼합 곡선,
 * 마름모 단면 평행 운송 프레임, 감쇠 Verlet 입자 적분 및 캡슐 부호 거리 함수만으로 작성했다.
 */
import type { CharacterGroomProfile } from "./character-groom-document";

export type Vec3Tuple = readonly [number, number, number];
export type HairScalpZoneIndex = 0 | 1 | 2 | 3;

export interface HairScalpZoneCalibration {
  readonly zoneIndex: HairScalpZoneIndex;
  readonly label: string;
  readonly uScale: number;
  readonly vScale: number;
  readonly uOffset: number;
  readonly vOffset: number;
}

export const HAIR_SCALP_ZONE_CALIBRATIONS: readonly HairScalpZoneCalibration[] = Object.freeze([
  { zoneIndex: 0, label: "앞머리 구역 (전두부)", uScale: 1.0, vScale: 1.0, uOffset: 0.0, vOffset: 0.0 },
  { zoneIndex: 1, label: "옆머리 구역 (측두부)", uScale: 1.0, vScale: 1.0, uOffset: 0.0, vOffset: 0.0 },
  { zoneIndex: 2, label: "정수리 구역 (두정부)", uScale: 0.96, vScale: 0.96, uOffset: 0.0, vOffset: 0.0 },
  { zoneIndex: 3, label: "뒷머리 구역 (후두부)", uScale: 1.0, vScale: 1.04, uOffset: 0.0, vOffset: -0.02 },
]);

/** 두피 4구역 인덱스에 맞춰 UV 좌표를 정규화 보정한다. */
export function calibrateHairScalpZoneUv(
  uv: readonly [number, number],
  zoneIndex: HairScalpZoneIndex,
): readonly [number, number] {
  const spec = HAIR_SCALP_ZONE_CALIBRATIONS[zoneIndex] ?? HAIR_SCALP_ZONE_CALIBRATIONS[0]!;
  const u = Math.min(1, Math.max(0, (uv[0] - 0.5) * spec.uScale + 0.5 + spec.uOffset));
  const v = Math.min(1, Math.max(0, (uv[1] - 0.5) * spec.vScale + 0.5 + spec.vOffset));
  return [Number(u.toFixed(6)), Number(v.toFixed(6))];
}

function lerp3(a: Vec3Tuple, b: Vec3Tuple, t: number): Vec3Tuple {
  return [
    a[0] + (b[0] - a[0]) * t,
    a[1] + (b[1] - a[1]) * t,
    a[2] + (b[2] - a[2]) * t,
  ];
}

function catmullRomPoint(p0: Vec3Tuple, p1: Vec3Tuple, p2: Vec3Tuple, p3: Vec3Tuple, t: number): Vec3Tuple {
  const t2 = t * t;
  const t3 = t2 * t;
  const calc = (i: 0 | 1 | 2) =>
    0.5 * (
      2 * p1[i]
      + (-p0[i] + p2[i]) * t
      + (2 * p0[i] - 5 * p1[i] + 4 * p2[i] - p3[i]) * t2
      + (-p0[i] + 3 * p1[i] - 3 * p2[i] + p3[i]) * t3
    );
  return [calc(0), calc(1), calc(2)];
}

function cubicBezierSegmentPoint(p0: Vec3Tuple, p1: Vec3Tuple, p2: Vec3Tuple, p3: Vec3Tuple, t: number): Vec3Tuple {
  const c1: Vec3Tuple = [
    p1[0] + (p2[0] - p0[0]) / 6,
    p1[1] + (p2[1] - p0[1]) / 6,
    p1[2] + (p2[2] - p0[2]) / 6,
  ];
  const c2: Vec3Tuple = [
    p2[0] - (p3[0] - p1[0]) / 6,
    p2[1] - (p3[1] - p1[1]) / 6,
    p2[2] - (p3[2] - p1[2]) / 6,
  ];
  const u = 1 - t;
  const b0 = u * u * u;
  const b1 = 3 * u * u * t;
  const b2 = 3 * u * t * t;
  const b3 = t * t * t;
  return [
    b0 * p1[0] + b1 * c1[0] + b2 * c2[0] + b3 * p2[0],
    b0 * p1[1] + b1 * c1[1] + b2 * c2[1] + b3 * p2[1],
    b0 * p1[2] + b1 * c1[2] + b2 * c2[2] + b3 * p2[2],
  ];
}

/**
 * 제어점 열을 Catmull-Rom 곡선과 3차 베지어 곡선의 50:50 평균으로 샘플링해
 * 오버슈트가 억제된 매끄러운 헤어 가이드 중심선을 반환한다.
 */
export function evaluateHybridHairGuideSpline(
  controlPoints: readonly Vec3Tuple[],
  subdivisionsPerSegment = 4,
): readonly Vec3Tuple[] {
  if (controlPoints.length === 0) return [];
  if (controlPoints.length === 1) return [controlPoints[0]!];
  const steps = Math.max(1, Math.floor(subdivisionsPerSegment));
  const samples: Vec3Tuple[] = [];
  const segCount = controlPoints.length - 1;

  for (let s = 0; s < segCount; s += 1) {
    const p0 = controlPoints[Math.max(0, s - 1)]!;
    const p1 = controlPoints[s]!;
    const p2 = controlPoints[s + 1]!;
    const p3 = controlPoints[Math.min(controlPoints.length - 1, s + 2)]!;
    const limit = s === segCount - 1 ? steps : steps - 1;
    for (let i = 0; i <= limit; i += 1) {
      const t = i / steps;
      if (t === 0) {
        samples.push(p1);
      } else if (t === 1) {
        samples.push(p2);
      } else {
        const cr = catmullRomPoint(p0, p1, p2, p3, t);
        const bz = cubicBezierSegmentPoint(p0, p1, p2, p3, t);
        samples.push(lerp3(cr, bz, 0.5));
      }
    }
  }
  return samples;
}

export interface DiamondHairRing {
  readonly ringIndex: number;
  readonly u01: number;
  readonly sinTaper: number;
  readonly vertexSharpness: readonly [number, number, number, number];
  readonly vertices: readonly [Vec3Tuple, Vec3Tuple, Vec3Tuple, Vec3Tuple];
}

export interface DiamondHairRibbonMesh {
  readonly rings: readonly DiamondHairRing[];
  readonly positions: Float32Array;
  readonly indices: Uint16Array;
}

function normalize3(v: Vec3Tuple): Vec3Tuple {
  const len = Math.hypot(v[0], v[1], v[2]);
  if (len <= 1e-8) return [0, -1, 0];
  return [v[0] / len, v[1] / len, v[2] / len];
}

function cross3(a: Vec3Tuple, b: Vec3Tuple): Vec3Tuple {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}

/**
 * 중심선 샘플을 따라 4정점 마름모(다이아몬드) 단면 리본 메시를 생성한다.
 * 뿌리·끝 정점은 날카롭게 모이고 중간 구간은 중앙 능선(0.8) 음영 각을 유지한다.
 */
export function createDiamondHairRibbonMesh(input: {
  readonly centerline: readonly Vec3Tuple[];
  readonly baseWidth: number;
  readonly thicknessRatio?: number;
}): DiamondHairRibbonMesh {
  const { centerline } = input;
  const halfWidthBase = Math.max(0.0005, input.baseWidth * 0.5);
  const thicknessRatio = Math.min(1.5, Math.max(0.1, input.thicknessRatio ?? 0.5));
  const count = centerline.length;
  if (count === 0) {
    return { rings: [], positions: new Float32Array(0), indices: new Uint16Array(0) };
  }

  const rings: DiamondHairRing[] = [];
  const positions = new Float32Array(count * 4 * 3);

  for (let i = 0; i < count; i += 1) {
    const curr = centerline[i]!;
    const prev = centerline[Math.max(0, i - 1)]!;
    const next = centerline[Math.min(count - 1, i + 1)]!;
    const tangent = normalize3([next[0] - prev[0], next[1] - prev[1], next[2] - prev[2]]);
    const refUp: Vec3Tuple = Math.abs(tangent[2]) < 0.92 ? [0, 0, 1] : [1, 0, 0];
    const side = normalize3(cross3(tangent, refUp));
    const ridge = normalize3(cross3(side, tangent));

    const u01 = count > 1 ? i / (count - 1) : 0;
    const sinTaper = Number(Math.max(0.08, Math.sin(Math.PI * Math.min(0.96, Math.max(0.04, u01 * 0.88 + 0.06)))).toFixed(6));
    const hw = halfWidthBase * sinTaper;
    const hd = hw * thicknessRatio;

    const left: Vec3Tuple = [curr[0] - side[0] * hw, curr[1] - side[1] * hw, curr[2] - side[2] * hw];
    const frontRidge: Vec3Tuple = [curr[0] + ridge[0] * hd, curr[1] + ridge[1] * hd, curr[2] + ridge[2] * hd];
    const right: Vec3Tuple = [curr[0] + side[0] * hw, curr[1] + side[1] * hw, curr[2] + side[2] * hw];
    const backRidge: Vec3Tuple = [curr[0] - ridge[0] * hd, curr[1] - ridge[1] * hd, curr[2] - ridge[2] * hd];

    const isCap = i === 0 || i === count - 1;
    const vertexSharpness: readonly [number, number, number, number] = isCap
      ? [1, 1, 1, 1]
      : [0, 0.8, 0, 0.8];

    const verts: readonly [Vec3Tuple, Vec3Tuple, Vec3Tuple, Vec3Tuple] = [left, frontRidge, right, backRidge];
    for (let k = 0; k < 4; k += 1) {
      const baseOffset = (i * 4 + k) * 3;
      positions[baseOffset] = verts[k]![0];
      positions[baseOffset + 1] = verts[k]![1];
      positions[baseOffset + 2] = verts[k]![2];
    }
    rings.push(Object.freeze({ ringIndex: i, u01, sinTaper, vertexSharpness, vertices: verts }));
  }

  const segs = Math.max(0, count - 1);
  const indices = new Uint16Array(segs * 4 * 6);
  let ptr = 0;
  for (let i = 0; i < segs; i += 1) {
    const r0 = i * 4;
    const r1 = (i + 1) * 4;
    for (let k = 0; k < 4; k += 1) {
      const kNext = (k + 1) % 4;
      indices[ptr++] = r0 + k;
      indices[ptr++] = r1 + k;
      indices[ptr++] = r1 + kNext;
      indices[ptr++] = r0 + k;
      indices[ptr++] = r1 + kNext;
      indices[ptr++] = r0 + kNext;
    }
  }

  return Object.freeze({ rings, positions, indices });
}

export interface HairVerletParticleInput {
  readonly position: Vec3Tuple;
  readonly prevPosition: Vec3Tuple;
  readonly restPosition: Vec3Tuple;
  readonly parentPosition?: Vec3Tuple;
  readonly segmentLength: number;
  readonly damping: number;
  readonly elasticity: number;
  readonly stiffness: number;
  readonly inert: number;
}

export interface HairVerletParticleStepResult {
  readonly position: Vec3Tuple;
  readonly velocityMagnitude: number;
}

/** 감쇠 Verlet 적분과 길이·복원력 제약으로 헤어 스프링 입자 1스텝을 전진시킨다. */
export function stepHairVerletSpringParticle(input: HairVerletParticleInput): HairVerletParticleStepResult {
  const damp = 1 - Math.min(0.98, Math.max(0, input.damping));
  const vx = (input.position[0] - input.prevPosition[0]) * damp;
  const vy = (input.position[1] - input.prevPosition[1]) * damp;
  const vz = (input.position[2] - input.prevPosition[2]) * damp;

  const elast = Math.min(1, Math.max(0, input.elasticity));
  let nx = input.position[0] + vx + (input.restPosition[0] - input.position[0]) * elast;
  let ny = input.position[1] + vy + (input.restPosition[1] - input.position[1]) * elast;
  let nz = input.position[2] + vz + (input.restPosition[2] - input.position[2]) * elast;

  const anchor = input.parentPosition ?? [0, 0, 0];
  const dx = nx - anchor[0];
  const dy = ny - anchor[1];
  const dz = nz - anchor[2];
  const dist = Math.hypot(dx, dy, dz);
  const segLen = Math.max(1e-4, input.segmentLength);
  if (dist > 1e-8) {
    const scale = segLen / dist;
    nx = anchor[0] + dx * scale;
    ny = anchor[1] + dy * scale;
    nz = anchor[2] + dz * scale;
  }
  const inert = Math.min(1, Math.max(0, input.inert));
  nx = nx * (1 - inert) + input.position[0] * inert;
  ny = ny * (1 - inert) + input.position[1] * inert;
  nz = nz * (1 - inert) + input.position[2] * inert;

  const speed = Math.hypot(vx, vy, vz);
  return Object.freeze({
    position: [nx, ny, nz] as const,
    velocityMagnitude: Number(speed.toFixed(6)),
  });
}

export interface HairCapsuleCollider {
  readonly colliderId: string;
  readonly center: Vec3Tuple;
  readonly radius: number;
  readonly height: number;
  readonly direction: "X" | "Y" | "Z";
  readonly bound: "outside" | "inside";
}

/** 헤어 입자와 캡슐 콜라이더(목·어깨·머리) 간 충돌을 판정하고 표면 밖으로 밀어낸다. */
export function resolveHairCapsuleCollision(
  particlePos: Vec3Tuple,
  particleRadius: number,
  collider: HairCapsuleCollider,
): { readonly collided: boolean; readonly position: Vec3Tuple } {
  const axisIdx = collider.direction === "X" ? 0 : collider.direction === "Z" ? 2 : 1;
  const halfSegment = Math.max(0, collider.height * 0.5 - collider.radius);
  const closest: [number, number, number] = [collider.center[0], collider.center[1], collider.center[2]];
  const deltaOnAxis = particlePos[axisIdx]! - collider.center[axisIdx]!;
  closest[axisIdx] = collider.center[axisIdx]! + Math.min(halfSegment, Math.max(-halfSegment, deltaOnAxis));

  const dx = particlePos[0] - closest[0];
  const dy = particlePos[1] - closest[1];
  const dz = particlePos[2] - closest[2];
  const dist = Math.hypot(dx, dy, dz);
  const minDist = Math.max(0, collider.radius + particleRadius);

  if (collider.bound === "outside" && dist < minDist) {
    const inv = dist > 1e-8 ? 1 / dist : 0;
    const nx = dist > 1e-8 ? dx * inv : 1;
    const ny = dist > 1e-8 ? dy * inv : 0;
    const nz = dist > 1e-8 ? dz * inv : 0;
    return Object.freeze({
      collided: true,
      position: [closest[0] + nx * minDist, closest[1] + ny * minDist, closest[2] + nz * minDist] as const,
    });
  }
  return Object.freeze({ collided: false, position: particlePos });
}

export type HairWheelShortcutKind =
  | "shift-scroll-up"
  | "shift-scroll-down"
  | "alt-scroll-up"
  | "alt-scroll-down"
  | "width-inc"
  | "width-dec";

/** 휠 단축 조작으로 헤어 그룹 프로파일의 길이·컬·기본 폭을 단계별로 증감한다. */
export function applyHairWheelProfileStep(
  profile: CharacterGroomProfile,
  shortcut: HairWheelShortcutKind,
): CharacterGroomProfile {
  if (shortcut === "shift-scroll-up") {
    return { ...profile, lengthScale: Number(Math.max(profile.lengthScale, Math.min(4, profile.lengthScale + 0.2)).toFixed(3)) };
  }
  if (shortcut === "shift-scroll-down") {
    return { ...profile, lengthScale: Number(Math.min(profile.lengthScale, Math.max(0.1, profile.lengthScale - 0.2)).toFixed(3)) };
  }
  if (shortcut === "alt-scroll-up") {
    return { ...profile, curl: Number(Math.min(1, profile.curl + 0.05).toFixed(3)) };
  }
  if (shortcut === "alt-scroll-down") {
    return { ...profile, curl: Number(Math.max(0, profile.curl - 0.05).toFixed(3)) };
  }
  if (shortcut === "width-inc") {
    return { ...profile, baseWidth: Number(Math.max(profile.baseWidth, Math.min(0.25, profile.baseWidth + 0.01)).toFixed(4)) };
  }
  return { ...profile, baseWidth: Number(Math.min(profile.baseWidth, Math.max(0.005, profile.baseWidth - 0.01)).toFixed(4)) };
}
