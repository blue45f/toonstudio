/**
 * 「피사체 크기 유지」 렌즈 전환(돌리 줌) 계획.
 *
 * 핀홀 카메라에서 깊이 d에 있는 높이 H의 물체는 화면 높이의 H / (2·d·tan(fov/2))만큼을 차지한다.
 * 화각을 old → new로 바꿀 때 기준 평면(피사체 평면)까지의 거리를
 *
 *   d' = d · tan(old/2) / tan(new/2)
 *
 * 로 옮기면 그 평면의 화면 높이가 그대로다. 기준 평면은 구도 중심(궤도 회전 중심)이다. 다만 회전 중심이
 * 캐릭터 경계 상자 밖에 있으면(배경 맞춤 등으로 카메라만 옮긴 경우) 경계 상자 중심의 깊이를 쓴다.
 * 카메라는 시선 축을 따라서만 움직이므로 방향·롤·회전 중심은 바뀌지 않는다. 앞뒤로 두께가 있는 부분은
 * 원근 때문에 조금 커지거나 작아지는데, 이것이 광각 과장·망원 압축 효과다.
 *
 * 경계 상자를 알면 카메라가 상자 앞면을 넘어 캐릭터 안으로 들어가지 않게 멈추고(이때는 피사체가 조금
 * 작아진다), 새 위치에 맞춰 near/far 클립 거리를 넓힌다. near는 줄이고 far는 늘리기만 한다.
 */
import type { StudioVrmCameraSettings, StudioVrmVec3 } from "../../vrm/studio-vrm-scene-document";

export interface CharacterLensSubjectBounds {
  readonly min: StudioVrmVec3;
  readonly max: StudioVrmVec3;
}

/**
 * - `fov-only`: 화각만 바꿨다(유지를 끄거나 카메라가 회전 중심 위에 있다).
 * - `subject`: 경계 상자로 확인한 피사체 평면을 기준으로 크기를 유지했다.
 * - `target`: 경계 상자를 몰라 궤도 회전 중심을 기준으로 크기를 유지했다.
 * - `clamped`: 캐릭터 안으로 들어가지 않도록 상자 앞에서 멈췄다.
 */
export type CharacterLensDollyOutcome = "fov-only" | "subject" | "target" | "clamped";

export interface CharacterLensDollyPlan {
  readonly camera: StudioVrmCameraSettings;
  readonly outcome: CharacterLensDollyOutcome;
  /** 기준 평면까지 거리가 바뀐 비율(새 거리 / 이전 거리). 화각만 바꿨으면 1이다. */
  readonly distanceScale: number;
}

export interface CharacterLensDollyInput {
  readonly camera: StudioVrmCameraSettings;
  readonly nextFovDeg: number;
  readonly keepSubjectSize: boolean;
  readonly bounds: CharacterLensSubjectBounds | null;
}

type Vec3 = readonly [number, number, number];

const MIN_DEPTH = 1e-6;
/** 경계 상자 앞면과 카메라 사이에 남기는 최소 거리(m). */
const MIN_CLEARANCE_M = 0.02;
const CLEARANCE_OF_DIAGONAL = 0.01;
/** 회전 중심이 경계 상자 「안」이라고 볼 여유(상자 크기 대비). */
const TARGET_INSIDE_MARGIN = 0.1;

const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const scale = (a: Vec3, s: number): Vec3 => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const length = (a: Vec3): number => Math.hypot(a[0], a[1], a[2]);
const finiteVec = (a: Vec3): boolean => a.every(Number.isFinite);

const validFov = (fov: number): boolean => Number.isFinite(fov) && fov > 0 && fov < 180;

/** tan(old/2) / tan(new/2): 같은 화면 크기를 지키려면 기준 평면까지의 거리에 곱할 값. */
export function characterLensDollyScale(oldFovDeg: number, newFovDeg: number): number {
  if (!validFov(oldFovDeg) || !validFov(newFovDeg)) throw new RangeError("세로 화각은 0°보다 크고 180°보다 작아야 해요.");
  return Math.tan((oldFovDeg * Math.PI) / 360) / Math.tan((newFovDeg * Math.PI) / 360);
}

function corners(bounds: CharacterLensSubjectBounds): Vec3[] {
  const result: Vec3[] = [];
  for (const x of [bounds.min[0], bounds.max[0]]) {
    for (const y of [bounds.min[1], bounds.max[1]]) {
      for (const z of [bounds.min[2], bounds.max[2]]) result.push([x, y, z]);
    }
  }
  return result;
}

function validBounds(bounds: CharacterLensSubjectBounds | null): bounds is CharacterLensSubjectBounds {
  if (!bounds || !finiteVec(bounds.min) || !finiteVec(bounds.max)) return false;
  return bounds.max.every((value, axis) => value >= bounds.min[axis]);
}

function containsWithMargin(bounds: CharacterLensSubjectBounds, point: Vec3): boolean {
  return point.every((value, axis) => {
    const margin = (bounds.max[axis] - bounds.min[axis]) * TARGET_INSIDE_MARGIN;
    return value >= bounds.min[axis] - margin && value <= bounds.max[axis] + margin;
  });
}

/**
 * 렌즈(세로 화각)를 바꾼 다음 카메라 설정을 만든다. 입력 설정은 바꾸지 않는다. 새 화각이 범위 밖이면
 * RangeError를 던지고, 지금 카메라 화각을 읽을 수 없으면 화각만 바꾼다.
 */
export function planCharacterLensChange(input: CharacterLensDollyInput): CharacterLensDollyPlan {
  const { camera, nextFovDeg, keepSubjectSize } = input;
  if (!validFov(nextFovDeg)) throw new RangeError("세로 화각은 0°보다 크고 180°보다 작아야 해요.");
  const fovOnly: CharacterLensDollyPlan = { camera: { ...camera, fovDegrees: nextFovDeg }, outcome: "fov-only", distanceScale: 1 };
  const position = camera.position;
  const target = camera.target;
  const toTarget = sub(target, position);
  const targetDistance = length(toTarget);
  if (!keepSubjectSize || !validFov(camera.fovDegrees) || !finiteVec(position) || !finiteVec(target) || !(targetDistance > MIN_DEPTH)) {
    return fovOnly;
  }

  const forward = scale(toTarget, 1 / targetDistance);
  const k = characterLensDollyScale(camera.fovDegrees, nextFovDeg);
  const bounds = validBounds(input.bounds) ? input.bounds : null;

  // 기준 평면 깊이: 회전 중심, 회전 중심이 피사체 밖이면 경계 상자 중심.
  let pivotDepth = targetDistance;
  let outcome: CharacterLensDollyOutcome = bounds ? "subject" : "target";
  if (bounds && !containsWithMargin(bounds, target)) {
    const center: Vec3 = [
      (bounds.min[0] + bounds.max[0]) / 2, (bounds.min[1] + bounds.max[1]) / 2, (bounds.min[2] + bounds.max[2]) / 2,
    ];
    const centerDepth = dot(sub(center, position), forward);
    if (centerDepth > MIN_DEPTH) pivotDepth = centerDepth;
    else outcome = "target";
  }

  // 앞으로 움직일 거리(음수면 뒤로 물러난다).
  let advance = pivotDepth * (1 - k);
  let nearDepth: number | null = null;
  let farDepth: number | null = null;
  if (bounds) {
    const depths = corners(bounds).map((corner) => dot(sub(corner, position), forward));
    const diagonal = length(sub(bounds.max, bounds.min));
    const clearance = Math.max(MIN_CLEARANCE_M, diagonal * CLEARANCE_OF_DIAGONAL);
    const nearest = Math.min(...depths);
    const maxAdvance = nearest - clearance;
    if (advance > 0 && advance > maxAdvance) {
      advance = Math.max(0, maxAdvance);
      outcome = "clamped";
    }
    nearDepth = nearest - advance;
    farDepth = Math.max(...depths) - advance;
  }

  const nextPosition = add(position, scale(forward, advance));
  const remainingTargetDepth = targetDistance - advance;
  // 카메라가 회전 중심을 지나치면 회전 중심을 기준 평면으로 옮겨 계속 앞을 보게 한다.
  const nextTarget = remainingTargetDepth > MIN_DEPTH
    ? target
    : add(nextPosition, scale(forward, Math.max(pivotDepth - advance, MIN_CLEARANCE_M)));
  const subjectDepth = Math.max(pivotDepth - advance, MIN_DEPTH);
  const near = nearDepth !== null && nearDepth > 0
    ? Math.min(camera.near, Math.max(0.001, nearDepth * 0.5))
    : Math.min(camera.near, Math.max(0.001, subjectDepth * 0.25));
  const far = Math.max(camera.far, (farDepth ?? subjectDepth * 3) * 1.5);
  return {
    camera: {
      ...camera,
      position: nextPosition,
      target: [nextTarget[0], nextTarget[1], nextTarget[2]],
      fovDegrees: nextFovDeg,
      near,
      far,
    },
    outcome,
    distanceScale: subjectDepth / pivotDepth,
  };
}
