import type { VRMHumanBoneName } from "@pixiv/three-vrm";

const FULL_TURN_RADIANS = Math.PI * 2;
const SOFT_LIMIT_CURVE = 3;

export const STUDIO_VRM_DEFAULT_SOFT_LIMIT_STRENGTH = 0.6;

export type StudioVrmJointRotation = readonly [x: number, y: number, z: number];
export type StudioVrmJointAxis = "x" | "y" | "z";

/** All values are normalized-bone local Euler angles in radians. */
export interface StudioVrmJointAxisLimit {
  readonly hardMin: number;
  readonly softMin: number;
  readonly softMax: number;
  readonly hardMax: number;
}

export interface StudioVrmJointLimit {
  readonly x: StudioVrmJointAxisLimit;
  readonly y: StudioVrmJointAxisLimit;
  readonly z: StudioVrmJointAxisLimit;
}

export interface StudioVrmJointFacing {
  /** 관절이 -Z를 앞으로 보는 캐릭터(VRM 0.x)인지. 같은 동작이라도 X·Z 회전의 부호가 반대다. */
  readonly modelFacesBack?: boolean;
}

/** 관절 한계를 어떤 캐릭터의 어떤 편집에 거는지 알려 준다. */
export interface StudioVrmJointLimitContext extends StudioVrmJointFacing {
  /** 고치기 전 회전. 이미 이 각도에 서 있던 관절은 한계 밖이라도 여기까지는 되돌려 당기지 않는다. */
  readonly from?: StudioVrmJointRotation;
  /**
   * `from`이 손·발을 끌기 시작한 자세인지. 깊이 앉은 자세처럼 이미 저항 구간에 들어가 있던 쪽은 끝 한계까지 막힘없이
   * 움직인다. 고정점처럼 같은 목표를 되풀이해 푸는 곳에서는 켜지 않는다. 풀 때마다 그 자리에서 다시 시작해 조금씩 밀린다.
   */
  readonly dragging?: boolean;
}

type JointLimitTable = Readonly<Partial<Record<VRMHumanBoneName, StudioVrmJointLimit>>>;

function radians(degrees: number): number {
  return degrees * Math.PI / 180;
}

function axis(
  hardMinDegrees: number,
  softMinDegrees: number,
  softMaxDegrees: number,
  hardMaxDegrees: number,
): StudioVrmJointAxisLimit {
  return Object.freeze({
    hardMin: radians(hardMinDegrees),
    softMin: radians(softMinDegrees),
    softMax: radians(softMaxDegrees),
    hardMax: radians(hardMaxDegrees),
  });
}

function joint(
  x: StudioVrmJointAxisLimit,
  y: StudioVrmJointAxisLimit,
  z: StudioVrmJointAxisLimit,
): StudioVrmJointLimit {
  return Object.freeze({ x, y, z });
}

function negateAxis(limit: StudioVrmJointAxisLimit): StudioVrmJointAxisLimit {
  return Object.freeze({
    hardMin: -limit.hardMax,
    softMin: -limit.softMax,
    softMax: -limit.softMin,
    hardMax: -limit.hardMin,
  });
}

/**
 * Mirrors a normalized-bone Euler limit across the character's YZ plane.
 * ToonStudio's pose mirror contract keeps X and negates Y/Z.
 */
export function mirrorStudioVrmJointLimit(limit: StudioVrmJointLimit): StudioVrmJointLimit {
  return joint(limit.x, negateAxis(limit.y), negateAxis(limit.z));
}

/**
 * Conservative fallback for extensions or future VRM bones unknown to this client.
 * It prevents unbounded rotations without assuming a joint-specific anatomy.
 */
export const STUDIO_VRM_FALLBACK_JOINT_LIMIT = joint(
  axis(-180, -135, 135, 180),
  axis(-180, -135, 135, 180),
  axis(-180, -135, 135, 180),
);

const FULL_TURN = axis(-180, -180, 180, 180);

const CENTER_JOINT_LIMITS = {
  // 골반은 관절이 아니라 몸이 향하는 방향이다. 눕거나 뒤로 돌아선 자세까지 그대로 둔다.
  hips: joint(FULL_TURN, FULL_TURN, FULL_TURN),
  spine: joint(axis(-35, -25, 30, 42), axis(-45, -32, 32, 45), axis(-30, -22, 22, 30)),
  chest: joint(axis(-40, -28, 35, 48), axis(-55, -38, 38, 55), axis(-38, -26, 26, 38)),
  upperChest: joint(axis(-38, -27, 32, 45), axis(-50, -36, 36, 50), axis(-35, -25, 25, 35)),
  neck: joint(axis(-50, -35, 40, 55), axis(-75, -55, 55, 75), axis(-45, -32, 32, 45)),
  head: joint(axis(-45, -32, 38, 55), axis(-70, -50, 50, 70), axis(-40, -28, 28, 40)),
  jaw: joint(axis(-8, -3, 25, 40), axis(-8, -4, 4, 8), axis(-8, -4, 4, 8)),
} as const satisfies JointLimitTable;

// Left-side limits are the single source of truth. Right-side limits are mirrored below so
// elbow, wrist, ankle, finger, and shoulder asymmetry cannot silently drift between sides.
const LEFT_JOINT_LIMITS = {
  leftEye: joint(axis(-35, -25, 25, 35), axis(-35, -25, 25, 35), axis(-8, -3, 3, 8)),
  leftShoulder: joint(axis(-45, -30, 30, 45), axis(-50, -35, 35, 50), axis(-55, -38, 25, 38)),
  // 팔짱을 끼거나 손을 모으면 위팔이 가슴 앞을 지나 안쪽(-Y)으로 126°까지 돈다.
  leftUpperArm: joint(axis(-135, -105, 105, 135), axis(-140, -120, 85, 110), axis(-175, -145, 80, 110)),
  // 팔꿈치가 접히는 축은 위팔이 비틀린 만큼 Y와 Z 사이에서 돈다. 뒤로 꺾이는 +Y만 좁게 두고 나머지는 접는 각도까지 연다.
  leftLowerArm: joint(axis(-105, -80, 80, 105), axis(-150, -130, 45, 60), axis(-155, -135, 135, 155)),
  leftHand: joint(axis(-90, -65, 65, 90), axis(-55, -40, 40, 55), axis(-85, -65, 55, 75)),
  leftUpperLeg: joint(axis(-140, -110, 65, 85), axis(-70, -50, 50, 70), axis(-65, -45, 38, 55)),
  leftLowerLeg: joint(axis(-10, -3, 130, 155), axis(-25, -15, 15, 25), axis(-20, -12, 12, 20)),
  leftFoot: joint(axis(-55, -38, 50, 70), axis(-40, -28, 28, 40), axis(-35, -25, 20, 30)),
  leftToes: joint(axis(-45, -30, 45, 60), axis(-18, -10, 10, 18), axis(-15, -8, 8, 15)),

  leftThumbMetacarpal: joint(axis(-30, -20, 20, 30), axis(-60, -45, 20, 30), axis(-55, -42, 20, 30)),
  leftThumbProximal: joint(axis(-25, -15, 15, 25), axis(-55, -42, 15, 25), axis(-75, -58, 10, 18)),
  leftThumbDistal: joint(axis(-18, -10, 10, 18), axis(-30, -22, 10, 18), axis(-85, -68, 5, 12)),

  leftIndexProximal: joint(axis(-15, -8, 8, 15), axis(-18, -10, 10, 18), axis(-110, -90, 10, 18)),
  leftIndexIntermediate: joint(axis(-8, -4, 4, 8), axis(-8, -4, 4, 8), axis(-120, -100, 3, 8)),
  leftIndexDistal: joint(axis(-8, -4, 4, 8), axis(-8, -4, 4, 8), axis(-95, -78, 3, 8)),
  leftMiddleProximal: joint(axis(-15, -8, 8, 15), axis(-15, -8, 8, 15), axis(-115, -95, 8, 15)),
  leftMiddleIntermediate: joint(axis(-8, -4, 4, 8), axis(-8, -4, 4, 8), axis(-125, -105, 3, 8)),
  leftMiddleDistal: joint(axis(-8, -4, 4, 8), axis(-8, -4, 4, 8), axis(-100, -82, 3, 8)),
  leftRingProximal: joint(axis(-15, -8, 8, 15), axis(-18, -10, 10, 18), axis(-120, -100, 8, 15)),
  leftRingIntermediate: joint(axis(-8, -4, 4, 8), axis(-8, -4, 4, 8), axis(-130, -110, 3, 8)),
  leftRingDistal: joint(axis(-8, -4, 4, 8), axis(-8, -4, 4, 8), axis(-105, -86, 3, 8)),
  leftLittleProximal: joint(axis(-18, -10, 10, 18), axis(-25, -15, 15, 25), axis(-125, -105, 8, 15)),
  leftLittleIntermediate: joint(axis(-10, -5, 5, 10), axis(-10, -5, 5, 10), axis(-135, -115, 3, 8)),
  leftLittleDistal: joint(axis(-10, -5, 5, 10), axis(-10, -5, 5, 10), axis(-110, -90, 3, 8)),
} as const satisfies JointLimitTable;

function buildJointLimitTable(): JointLimitTable {
  const result: Partial<Record<VRMHumanBoneName, StudioVrmJointLimit>> = {
    ...CENTER_JOINT_LIMITS,
  };
  for (const [leftBoneName, limit] of Object.entries(LEFT_JOINT_LIMITS)) {
    const typedLeftBoneName = leftBoneName as VRMHumanBoneName;
    result[typedLeftBoneName] = limit;
    if (!leftBoneName.startsWith("left")) continue;
    const rightBoneName = `right${leftBoneName.slice("left".length)}` as VRMHumanBoneName;
    result[rightBoneName] = mirrorStudioVrmJointLimit(limit);
  }
  return Object.freeze(result);
}

/** Joint-specific limits keyed by the normalized VRM humanoid bone name. */
export const STUDIO_VRM_JOINT_LIMITS = buildJointLimitTable();

/** 손가락은 모델마다 굽는 방향을 재서 값을 맞추므로 표를 돌리지 않는다. */
const FINGER_BONE = /Thumb|Index|Middle|Ring|Little/u;

const JOINT_LIMITS_FACING_BACK: JointLimitTable = Object.freeze(Object.fromEntries(
  Object.entries(STUDIO_VRM_JOINT_LIMITS).map(([boneName, limit]) => [
    boneName,
    FINGER_BONE.test(boneName) ? limit : joint(negateAxis(limit.x), limit.y, negateAxis(limit.z)),
  ]),
));

export function getStudioVrmJointLimit(
  boneName: unknown,
  { modelFacesBack = false }: StudioVrmJointFacing = {},
): StudioVrmJointLimit {
  const table = modelFacesBack ? JOINT_LIMITS_FACING_BACK : STUDIO_VRM_JOINT_LIMITS;
  if (typeof boneName !== "string" || !Object.hasOwn(table, boneName)) return STUDIO_VRM_FALLBACK_JOINT_LIMIT;
  return table[boneName as VRMHumanBoneName] ?? STUDIO_VRM_FALLBACK_JOINT_LIMIT;
}

export function canonicalizeStudioVrmJointAngle(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return 0;
  if (value >= -Math.PI && value < Math.PI) return Object.is(value, -0) ? 0 : value;
  const canonical = ((value + Math.PI) % FULL_TURN_RADIANS + FULL_TURN_RADIANS)
    % FULL_TURN_RADIANS - Math.PI;
  return Object.is(canonical, -0) ? 0 : canonical;
}

export function canonicalizeStudioVrmJointRotation(value: unknown): StudioVrmJointRotation {
  if (!Array.isArray(value)) return [0, 0, 0];
  return [
    canonicalizeStudioVrmJointAngle(value[0]),
    canonicalizeStudioVrmJointAngle(value[1]),
    canonicalizeStudioVrmJointAngle(value[2]),
  ];
}

function clampAxis(value: number, limit: StudioVrmJointAxisLimit): number {
  return Math.min(limit.hardMax, Math.max(limit.hardMin, value));
}

/** 170°에서 더 돌린 190°는 -170°로도 읽힌다. 한계 밖의 각도를 어느 쪽 한계에서 자를지는 읽는 방법이 정한다. */
type StudioVrmJointAxisReading = (value: number, limit: StudioVrmJointAxisLimit, from: number) => number;

/** 관절을 직접 돌릴 때는 고치기 전 각도에서 이어진 값으로 읽는다. */
const readContinuedAxis: StudioVrmJointAxisReading = (value, _limit, from) => (
  from + canonicalizeStudioVrmJointAngle(value - from)
);

/** 손·발 목표를 따라 푼 각도는 지나온 길이 없어 덜 잘리는 쪽으로 읽는다. 발을 높이 차올려도 다리가 뒤로 뒤집히지 않는다. */
export const readNearestStudioVrmJointAxis: StudioVrmJointAxisReading = (value, limit, from) => {
  const cut = (angle: number) => Math.max(
    Math.min(limit.hardMin, from) - angle,
    angle - Math.max(limit.hardMax, from),
  );
  const other = value > 0 ? value - Math.PI * 2 : value + Math.PI * 2;
  return cut(other) < cut(value) ? other : value;
};

/**
 * 한계가 덜어 낸 만큼을 고치기 전 각도까지는 돌려준다. 이미 한계를 넘어 있던 자세를 편집이 끌어당기거나,
 * 같은 목표를 다시 풀 때마다 관절이 조금씩 밀리는 일을 막는다.
 */
export function keepReachedStudioVrmJointAngle(limited: number, requested: number, from: number | undefined): number {
  if (from === undefined) return limited;
  return requested > limited
    ? Math.max(limited, Math.min(requested, from))
    : Math.min(limited, Math.max(requested, from));
}

/** 이미 저항 구간에 들어가 있던 쪽의 저항을 없앤다. 끝 한계는 그대로다. */
function withoutReachedResistance(limit: StudioVrmJointAxisLimit, from: number): StudioVrmJointAxisLimit {
  return {
    ...limit,
    softMin: from < limit.softMin ? limit.hardMin : limit.softMin,
    softMax: from > limit.softMax ? limit.hardMax : limit.softMax,
  };
}

/** 축마다 한계를 거는 방법(`limitAxis`)만 다른 회전 제한들이 함께 쓴다. */
export function limitStudioVrmJointRotation(
  rotation: unknown,
  limit: StudioVrmJointLimit,
  { from, dragging }: Pick<StudioVrmJointLimitContext, "from" | "dragging">,
  limitAxis: (value: number, limit: StudioVrmJointAxisLimit) => number,
  readAxis: StudioVrmJointAxisReading = readContinuedAxis,
): StudioVrmJointRotation {
  const values = canonicalizeStudioVrmJointRotation(rotation);
  const start = from && canonicalizeStudioVrmJointRotation(from);
  const limited = (axis: StudioVrmJointAxis, index: 0 | 1 | 2) => {
    const value = values[index];
    const outside = value < limit[axis].hardMin || value > limit[axis].hardMax;
    const requested = start && outside ? readAxis(value, limit[axis], start[index]) : value;
    const resisting = start && dragging ? withoutReachedResistance(limit[axis], start[index]) : limit[axis];
    return keepReachedStudioVrmJointAngle(limitAxis(requested, resisting), requested, start?.[index]);
  };
  return [limited("x", 0), limited("y", 1), limited("z", 2)];
}

/** Hard safety boundary for slider, gizmo, and IK outputs. Never mutates the supplied rotation. */
export function clampStudioVrmJointRotation(
  boneName: unknown,
  rotation: unknown,
  { from, ...facing }: StudioVrmJointLimitContext = {},
): StudioVrmJointRotation {
  return limitStudioVrmJointRotation(rotation, getStudioVrmJointLimit(boneName, facing), { from }, clampAxis);
}

function canonicalizeStrength(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return STUDIO_VRM_DEFAULT_SOFT_LIMIT_STRENGTH;
  }
  return Math.min(1, Math.max(0, value));
}

function softLimitProgress(value: number, limit: StudioVrmJointAxisLimit): number {
  if (value < limit.softMin) {
    return Math.min(1, (limit.softMin - value) / (limit.softMin - limit.hardMin));
  }
  if (value > limit.softMax) {
    return Math.min(1, (value - limit.softMax) / (limit.hardMax - limit.softMax));
  }
  return 0;
}

function softLimitFactor(value: number, limit: StudioVrmJointAxisLimit, strength: unknown): number {
  const curveStrength = canonicalizeStrength(strength) * SOFT_LIMIT_CURVE;
  const progress = softLimitProgress(value, limit);
  if (progress === 0 || curveStrength === 0) return 1;
  const denominator = curveStrength * progress;
  return -Math.expm1(-denominator) / denominator;
}

/**
 * Returns per-axis multipliers in [0, 1]. A multiplier is 1 inside the soft range and decreases
 * continuously as the hard boundary approaches. IK can apply these factors directly to deltas.
 */
export function getStudioVrmJointSoftLimitDamping(
  boneName: unknown,
  rotation: unknown,
  strength: unknown = STUDIO_VRM_DEFAULT_SOFT_LIMIT_STRENGTH,
): StudioVrmJointRotation {
  const hardClamped = clampStudioVrmJointRotation(boneName, rotation);
  const limit = getStudioVrmJointLimit(boneName);
  return [
    softLimitFactor(hardClamped[0], limit.x, strength),
    softLimitFactor(hardClamped[1], limit.y, strength),
    softLimitFactor(hardClamped[2], limit.z, strength),
  ];
}

function dampAxis(
  value: number,
  limit: StudioVrmJointAxisLimit,
  strength: unknown,
): number {
  const clamped = clampAxis(value, limit);
  const damping = softLimitFactor(clamped, limit, strength);
  if (clamped < limit.softMin) return limit.softMin + (clamped - limit.softMin) * damping;
  if (clamped > limit.softMax) return limit.softMax + (clamped - limit.softMax) * damping;
  return clamped;
}

/**
 * Applies the progressive soft-limit curve after the hard safety clamp. `strength = 0` performs
 * only the hard clamp; `strength = 1` supplies the strongest resistance. The result stays finite.
 */
export function dampStudioVrmJointRotation(
  boneName: unknown,
  rotation: unknown,
  strength: unknown = STUDIO_VRM_DEFAULT_SOFT_LIMIT_STRENGTH,
  { from, dragging, ...facing }: StudioVrmJointLimitContext = {},
): StudioVrmJointRotation {
  return limitStudioVrmJointRotation(
    rotation,
    getStudioVrmJointLimit(boneName, facing),
    { from, dragging },
    (value, limit) => dampAxis(value, limit, strength),
    readNearestStudioVrmJointAxis,
  );
}

/** 팔꿈치·무릎을 편 상태(0)에서 얼마나 접을 수 있는지. 축별 한계의 끝값과 같다. */
const FOLD_LIMITS = Object.freeze({
  hand: Object.freeze({ soft: radians(135), hard: radians(155) }),
  foot: Object.freeze({ soft: radians(130), hard: radians(155) }),
});

/**
 * 손·발을 끌 때 팔꿈치·무릎을 접는 각도에 한계를 건다. 접히는 축은 위팔·허벅지가 비틀린 만큼 돌기 때문에
 * 축별 한계로 자르면 손·발이 목표에서 벗어난다. `from`은 끌기 전에 접혀 있던 각도이고, `dragging`은
 * {@link StudioVrmJointLimitContext}와 같다.
 */
export function dampStudioVrmJointFold(
  kind: keyof typeof FOLD_LIMITS,
  fold: number,
  from: number,
  strength: unknown = STUDIO_VRM_DEFAULT_SOFT_LIMIT_STRENGTH,
  softRangeScale = 1,
  dragging = false,
): number {
  const { soft, hard } = FOLD_LIMITS[kind];
  const limit = { hardMin: 0, softMin: 0, softMax: soft * softRangeScale, hardMax: hard };
  const resisting = dragging ? withoutReachedResistance(limit, from) : limit;
  return keepReachedStudioVrmJointAngle(dampAxis(fold, resisting, strength), fold, from);
}
