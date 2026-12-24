/**
 * 손·발을 끌 때 팔꿈치와 무릎이 어느 쪽으로 나오고, 팔다리가 제 축 둘레로 얼마나 도는지 정한다.
 *
 * 굽힌 방향의 기준점을 한 곳에 못 박으면 팔다리가 그 반대쪽을 지날 때 팔꿈치·무릎이 뒤집힌다. 그래서 시작 자세의
 * 굽힌 방향을 팔다리에 붙여 함께 옮긴다. 옮기는 회전은 시작 자세와 지금 목표만으로 정해지므로, 어떤 길로 끌어도
 * 같은 목표에서는 같은 자세가 된다.
 */
import * as THREE from "three";

const MIN_DIRECTION_LENGTH = 1e-6;
/** 이보다 덜 접힌 팔다리는 곧게 편 것으로 본다. 선 자세의 다리는 1~5° 접힌 채 무릎이 아무 쪽이나 향한다. */
const STRAIGHT_FOLD = THREE.MathUtils.degToRad(4);
/** 이만큼 접혀 있으면 굽힌 방향이 자세의 일부다. */
const BENT_FOLD = THREE.MathUtils.degToRad(12);
/** 무릎이 허벅지 앞면에서 이보다 더 돌아가 있으면 뒤로 꺾인 것이다. */
const BACKWARD_KNEE = THREE.MathUtils.degToRad(115);

/** 손·발이 닿을 수 있는 범위의 한가운데와, 거기서 팔꿈치가 향하는 쪽. 왼팔이 +X, 앞이 +Z인 기준이다. */
const ARM_REACH_CENTER = [0.4, -0.3, 0.87] as const;
const ARM_ELBOW = [0.48, -0.744, -0.48] as const;
const LEG_REACH_CENTER = [0, -0.87, 0.5] as const;

export interface StudioVrmLimbBendInput {
  readonly kind: "hand" | "foot";
  /** 끌기 전의 어깨·고관절, 팔꿈치·무릎, 손목·발목 위치. */
  readonly start: THREE.Vector3;
  readonly middle: THREE.Vector3;
  readonly end: THREE.Vector3;
  readonly target: THREE.Vector3;
  /** 목표에 닿으려면 접어야 하는 각도. */
  readonly foldAfter: number;
  /** 끌기 전 위팔·허벅지의 회전과, 그 뼈가 달린 어깨·골반의 회전. */
  readonly upperRotation: THREE.Quaternion;
  readonly parentRotation: THREE.Quaternion;
  /** 관절이 -Z를 앞으로 보는 캐릭터(VRM 0.x)인지. */
  readonly modelFacesBack: boolean;
  /** 팔꿈치·무릎이 바라볼 점. 있으면 굽힌 방향을 정확히 이쪽으로 맞춘다. */
  readonly pole?: THREE.Vector3;
}

export interface StudioVrmLimbBend {
  /** 새 축에 수직이고 팔꿈치·무릎 쪽을 향하는 단위 벡터. */
  readonly direction: THREE.Vector3;
  /** 팔다리를 통째로 새 축과 새 굽힌 방향으로 옮기는 회전. */
  readonly turn: THREE.Quaternion;
}

function unit(vector: THREE.Vector3): THREE.Vector3 | null {
  const length = vector.length();
  return length > MIN_DIRECTION_LENGTH && Number.isFinite(length) ? vector.divideScalar(length) : null;
}

function across(vector: THREE.Vector3, axis: THREE.Vector3): THREE.Vector3 | null {
  return unit(vector.clone().addScaledVector(axis, -vector.dot(axis)));
}

/** 팔꿈치·무릎이 접힌 각도. 곧게 펴면 0이다. */
export function measureStudioVrmLimbFold(
  start: THREE.Vector3,
  middle: THREE.Vector3,
  end: THREE.Vector3,
): number {
  return middle.clone().sub(start).angleTo(end.clone().sub(middle));
}

/** 두 뼈 길이와 양 끝 사이 거리로 접는 각도를 구한다. 닿지 않는 거리는 다 펴거나 다 접은 것으로 본다. */
export function studioVrmLimbFoldForReach(upper: number, lower: number, reach: number): number {
  const cosine = (reach * reach - upper * upper - lower * lower) / (2 * upper * lower);
  return Math.acos(THREE.MathUtils.clamp(cosine, -1, 1));
}

export function studioVrmLimbReachForFold(upper: number, lower: number, fold: number): number {
  return Math.sqrt(Math.max(0, upper * upper + lower * lower + 2 * upper * lower * Math.cos(fold)));
}

/** 위팔을 비틀어 보는 간격과 끝(라디안). */
const TWIST_STEP = THREE.MathUtils.degToRad(5);
const TWIST_END = THREE.MathUtils.degToRad(90);
const TWIST_FINEST = THREE.MathUtils.degToRad(0.005);
/** 위팔이 1라디안 더 돈 것을 손이 목표에서 이만큼(m) 벗어난 것과 같게 본다. */
const TWIST_COST = 0.02;

interface HeldUpperArm {
  readonly turn: THREE.Quaternion;
  readonly miss: number;
}

/**
 * 손을 옆에서 머리 위로 올리면 어깨 한계에 걸린 위팔이 다른 쪽으로 꺾여 팔꿈치가 튄다. 위팔을 제 축으로 비틀면 팔꿈치와 손은
 * 제자리에 있으므로, 비틀어서 손을 목표에 가장 가까이 두면서 `wanted`에서 가장 덜 도는 자세를 고른다. 위팔이 향한 쪽(`axis`)을 축으로
 * 왼팔은 +, 오른팔은 -로만 비튼다. 반대로는 비틀수록 한계에서 멀어진다.
 */
export function easeStudioVrmArmTwist<Held extends HeldUpperArm>(
  held: Held,
  wanted: THREE.Quaternion,
  axis: THREE.Vector3,
  hand: string,
  turnUpper: (turn: THREE.Quaternion) => Held | null,
): Held {
  const side = hand.startsWith("left") ? 1 : -1;
  const costOf = ({ miss, turn }: Held) => miss + TWIST_COST * turn.angleTo(wanted);
  let best = { twist: 0, held, cost: costOf(held) };
  const attempt = (twist: number) => {
    if (twist <= 0) return;
    const next = turnUpper(new THREE.Quaternion().setFromAxisAngle(axis, twist * side).multiply(wanted));
    const cost = next && costOf(next);
    if (next && cost !== null && cost < best.cost - 1e-7) best = { twist, held: next, cost };
  };
  for (let twist = TWIST_STEP; twist <= TWIST_END; twist += TWIST_STEP) attempt(twist);
  for (let step = TWIST_STEP / 2; step > TWIST_FINEST; step /= 2) {
    const { twist } = best;
    attempt(twist - step);
    attempt(twist + step);
  }
  return best.held;
}

/** 위 뼈는 그대로 두고 아래 뼈만 `toward` 쪽으로 향한다. 접는 각도는 `limitFold`가 허락하는 만큼만 쓴다. */
export function aimStudioVrmLowerLimb(
  upperDirection: THREE.Vector3,
  toward: THREE.Vector3,
  limitFold: (fold: number) => number,
): THREE.Vector3 {
  const direction = unit(toward.clone()) ?? upperDirection.clone();
  const hinge = unit(upperDirection.clone().cross(direction));
  return hinge
    ? upperDirection.clone().applyAxisAngle(hinge, limitFold(upperDirection.angleTo(direction)))
    : direction;
}

/**
 * 손·발이 닿는 범위의 한가운데에서 `direction`까지 팔다리를 곧장 돌리는 회전. 두 방향의 회전을 이으면 어느 길로 끌어도 같은
 * 자리에서 같은 자세가 된다. 왼쪽 팔다리는 `outward`가 1, 관절이 -Z를 앞으로 보면 `front`가 -1이다.
 */
export function swingStudioLimbFromReachCenter(
  kind: StudioVrmLimbBendInput["kind"],
  outward: 1 | -1,
  front: 1 | -1,
  direction: THREE.Vector3,
): THREE.Quaternion {
  const [x, y, z] = kind === "hand" ? ARM_REACH_CENTER : LEG_REACH_CENTER;
  return new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(x * outward, y, z * front).normalize(), direction);
}

export function carryStudioVrmLimbBend(input: StudioVrmLimbBendInput): StudioVrmLimbBend | null {
  const { start, middle, end, target, upperRotation, parentRotation } = input;
  const upper = middle.clone().sub(start);
  const axis = unit(end.clone().sub(start)) ?? unit(upper.clone());
  if (!axis) return null;
  const nextAxis = unit(target.clone().sub(start)) ?? axis.clone();

  const front = input.modelFacesBack ? -1 : 1;
  const outward = upper.clone().applyQuaternion(upperRotation.clone().invert()).x < 0 ? -1 : 1;
  const inParent = ([x, y, z]: readonly [number, number, number]) => new THREE.Vector3(x * outward, y, z * front);
  const swing = (direction: THREE.Vector3) => {
    const local = direction.clone().applyQuaternion(parentRotation.clone().invert());
    return parentRotation.clone().multiply(swingStudioLimbFromReachCenter(input.kind, outward, front, local));
  };
  const swingBefore = swing(axis);
  const carry = swing(nextAxis).multiply(swingBefore.clone().invert());

  // 무릎은 허벅지 앞면 쪽으로 접힌다. 위팔은 비틀린 각도를 알 수 없어 팔이 뻗은 방향으로 팔꿈치 쪽을 정한다.
  const elbow = inParent(ARM_ELBOW);
  const natural = (input.kind === "foot"
    ? across(new THREE.Vector3(0, 0, front).applyQuaternion(upperRotation), axis)
    : null) ?? across(elbow.applyQuaternion(swingBefore), axis);
  if (!natural) return null;

  const fold = measureStudioVrmLimbFold(start, middle, end);
  const current = across(upper, axis);
  const poleDirection = input.pole ? across(input.pole.clone().sub(start), nextAxis) : null;
  const bend = natural.clone();
  if (current) {
    const backwardKnee = input.kind === "foot" && current.angleTo(natural) > BACKWARD_KNEE;
    const intended = backwardKnee ? 0 : THREE.MathUtils.smoothstep(fold, STRAIGHT_FOLD, BENT_FOLD);
    // 뜻 없는 방향은 더 접거나 방향을 돌리는 만큼 버린다. 목표가 그대로면 자세도 그대로 남는다.
    const poleTurn = poleDirection ? poleDirection.angleTo(current.clone().applyQuaternion(carry)) : 0;
    const change = THREE.MathUtils.clamp(
      Math.max((input.foldAfter - fold) / STRAIGHT_FOLD, poleTurn / (Math.PI / 2)),
      0,
      1,
    );
    bend.lerp(current, 1 - (1 - intended) * change);
  }
  const carried = (across(bend, axis) ?? natural).applyQuaternion(carry);
  if (!poleDirection) return { direction: carried, turn: carry };
  const swivel = Math.atan2(
    carried.clone().cross(poleDirection).dot(nextAxis),
    carried.dot(poleDirection),
  );
  return {
    direction: poleDirection,
    turn: new THREE.Quaternion().setFromAxisAngle(nextAxis, swivel).multiply(carry),
  };
}
