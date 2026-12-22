
// MediaPipe Pose worldLandmarks → VRM 휴머노이드 본 로컬 회전(Euler) 솔버.
//
// 기존 구현의 핵심 결함을 바로잡는다:
//  - (구) 하완/하퇴를 "월드 방향"으로 계산해 부모(상완/대퇴)의 회전을 무시한 채 로컬로 적용 →
//    계층 이중회전으로 팔꿈치/무릎이 부자연스럽게 꺾였다.
//  - (신) 자식 본은 부모의 월드 회전을 제거한 **부모상대(parent-relative)** 회전으로 계산한다:
//        qChildLocal = qParentWorld⁻¹ · qChildWorld
//    이렇게 하면 팔이 곧게 펴졌을 때 하완 로컬 회전이 0(굽힘 없음)이 되어 자연스럽다.
//  - 팔꿈치·무릎은 한 축으로만 접힌다. 접힌 쪽에 맞게 부모 본을 제 길이 축 둘레로 돌려, 관절 한계가 굽힘을 자르지 않게 한다.
//  - 단일 카메라의 깊이(z) 추정은 노이즈가 커 앞뒤로 출렁이므로 z 축을 감쇠한다.
//  - 가시성(visibility)이 낮은 관절은 해당 본을 생략해 호출부가 휴식 포즈로 페이드하게 한다.
//
// 순수 함수라 three 외 의존 없이 단위 테스트가 가능하다.

import * as THREE from "three";

import { STUDIO_VRM_MATH_SCRATCH_LANES } from "./studio-vrm-math-scratch-pool";

export interface PoseLandmark {
  x: number;
  y: number;
  z: number;
  visibility?: number;
}

export interface PoseSolveOptions {
  /** 좌우 미러(셀카 모드). 기본 true. */
  mirror?: boolean;
  /** 단일 카메라 깊이(z) 감쇠 계수(0~1). 작을수록 앞뒤 출렁임을 억제. 기본 0.85(충실도 우선). */
  zDamp?: number;
  /** 이 미만 가시성의 관절이 포함된 본은 생략. 기본 0.2(팔이 쉽게 제외되지 않게 낮춤). */
  minVisibility?: number;
  /**
   * 코·귀 랜드마크로 목·머리도 돌린다. 사진처럼 얼굴 추적이 따로 없는 경로에서 켠다. 웹캠은 FaceLandmarker 가
   * 목·머리를 맡으므로 기본은 끈다.
   */
  head?: boolean;
}

export type BoneEulerMap = Record<string, readonly [number, number, number]>;

/** MediaPipe Pose 랜드마크 인덱스(필요한 것만). */
export const POSE_LM = {
  nose: 0,
  leftEar: 7,
  rightEar: 8,
  leftShoulder: 11,
  rightShoulder: 12,
  leftElbow: 13,
  rightElbow: 14,
  leftWrist: 15,
  rightWrist: 16,
  leftPinky: 17,
  rightPinky: 18,
  leftIndex: 19,
  rightIndex: 20,
  leftHip: 23,
  rightHip: 24,
  leftKnee: 25,
  rightKnee: 26,
  leftAnkle: 27,
  rightAnkle: 28,
  leftHeel: 29,
  rightHeel: 30,
  leftFootIndex: 31,
  rightFootIndex: 32,
} as const;

// VRM T-포즈 기준 본 방향(정규화 본은 rest 가 항등이라 월드축과 정렬).
const REST_ARM_LEFT = new THREE.Vector3(1, 0, 0); // 좌완은 +X 바깥
const REST_ARM_RIGHT = new THREE.Vector3(-1, 0, 0);
const REST_LEG = new THREE.Vector3(0, -1, 0); // 다리는 아래(-Y)
const REST_FOOT = new THREE.Vector3(0, 0, 1); // 뒤꿈치 → 발끝은 앞(+Z)
const TORSO_UP = new THREE.Vector3(0, 1, 0); // 곧게 선 척추 방향(+Y)
// 토르소 기울임 감쇠(0~1) — 단일 카메라 노이즈/과장 억제.
const TORSO_LEAN = 0.55;
// 손목은 손등 쪽·손바닥 쪽으로 이 각도 넘게 꺾지 않는다(단일 카메라의 손바닥 방향 오차가 팔을 비틀지 않게).
const HAND_MAX_ANGLE = (80 * Math.PI) / 180;
// 손바닥을 뒤집는 비틀림(회내·회외)은 아래팔이 반을 맡는다. 손목 한 점에서 다 비틀면 손목이 꺾여 보인다.
const FOREARM_TWIST_SHARE = 0.5;
const FOREARM_TWIST_MAX = (60 * Math.PI) / 180;
const DEG = Math.PI / 180;
/**
 * T 포즈에서 팔꿈치는 앞으로, 무릎은 뒤로 접힌다(`fold`). 접힌 쪽이 여기서 `doubt` 넘게 벗어나면 깊이를 잘못 본 것일 수
 * 있어 덜 따르고, `ignore` 를 넘으면 따르지 않는다.
 */
const ELBOW = { fold: new THREE.Vector3(0, 0, 1), doubt: 130 * DEG, ignore: 170 * DEG };
const KNEE = { fold: new THREE.Vector3(0, 0, -1), doubt: 75 * DEG, ignore: 120 * DEG };
// 거의 곧은 팔다리는 접힌 쪽을 알 수 없다. 이 사이에서 접힌 쪽을 따르는 정도를 서서히 올린다.
const FOLD_FOLLOW_START = 15 * DEG;
const FOLD_FOLLOW_FULL = 45 * DEG;
// 발끝은 무릎이 보는 쪽에서 크게 벗어나지 못한다. 뒷모습에서는 검출기가 발끝과 뒤꿈치를 거꾸로 내곤 한다.
const TOES_TRUST = 60 * DEG;
const TOES_MAX = 90 * DEG;
// 정면을 보는 얼굴에서 귀 중심 → 코 방향. 코끝이 귀보다 조금 아래·앞에 있어, 이 방향을 머리 회전 0 으로 둔다.
const REST_NOSE_DIRECTION = new THREE.Vector3(0, -0.2, 1).normalize();
// 머리를 돌린 각도를 목·머리에 나눠 싣는 비율(목 4 : 머리 6)과 단일 카메라 감쇠.
const HEAD_FOLLOW = 0.85;

const EULER_ORDER = "XYZ" as const;

/**
 * MediaPipe(Y-down, Z-전방) → three/VRM(Y-up, Z-후방) 좌표 변환.
 * 미러 시 x 부호를 뒤집고, z(깊이)는 노이즈 억제를 위해 감쇠한다.
 */
const _solverScratch = STUDIO_VRM_MATH_SCRATCH_LANES.poseSolver;
const _frameA = _solverScratch.vec3[0]!;
const _frameB = _solverScratch.vec3[1]!;
const _frameZ = _solverScratch.vec3[2]!;
const _poseTmpVecA = _solverScratch.vec3[3]!;
const _poseTmpVecB = _solverScratch.vec3[4]!;
const _poseTmpVecC = _solverScratch.vec3[5]!;
const _frameBasisMat = _solverScratch.mat4[0]!;
const _scratchEuler = _solverScratch.euler[0]!;
const _poseQuat = _solverScratch.quat;
const _identQuat = new THREE.Quaternion();
const _twoBoneResult = {
  parent: new THREE.Quaternion(),
  child: new THREE.Quaternion(),
  childWorld: new THREE.Quaternion(),
};
const _foldTwist = new THREE.Quaternion();
const MAX_CACHED_POSE_LANDMARKS = 33;
const _lmCache: THREE.Vector3[] = Array.from({ length: MAX_CACHED_POSE_LANDMARKS }, () => new THREE.Vector3());
const _lmValid = new Uint8Array(MAX_CACHED_POSE_LANDMARKS);
const _vecArena: THREE.Vector3[] = [];
let _vecArenaCursor = 0;

function acquireArenaVec(): THREE.Vector3 {
  let slot = _vecArena[_vecArenaCursor];
  if (!slot) {
    slot = new THREE.Vector3();
    _vecArena[_vecArenaCursor] = slot;
  }
  _vecArenaCursor += 1;
  return slot;
}

function writeVrmVec(lm: PoseLandmark, mirrorSign: number, zDamp: number, target: THREE.Vector3): THREE.Vector3 {
  return target.set(lm.x * mirrorSign, -lm.y, -lm.z * zDamp);
}

function dir(from: THREE.Vector3, to: THREE.Vector3): THREE.Vector3 | null {
  const d = acquireArenaVec().copy(to).sub(from);
  const lenSq = d.lengthSq();
  if (!Number.isFinite(lenSq) || lenSq < 1e-8) return null;
  return d.multiplyScalar(1 / Math.sqrt(lenSq));
}

/**
 * 주축 하나와 보조 방향으로 만든 직교 프레임의 회전. `primary` 가 그대로 기준 축이 되고 `hint` 는 그에 수직인
 * 성분만 쓴다. 휴식 프레임(+X, +Y, +Z)과 같은 축이면 항등이다. 두 방향이 평행하면 null.
 */
function frameFromAxes(
  primary: THREE.Vector3,
  primaryAxis: "x" | "y",
  hint: THREE.Vector3,
  out: THREE.Quaternion,
): THREE.Quaternion | null {
  const aLenSq = _frameA.copy(primary).lengthSq();
  if (!Number.isFinite(aLenSq) || aLenSq < 1e-8) return null;
  _frameA.multiplyScalar(1 / Math.sqrt(aLenSq));
  _frameB.copy(hint).addScaledVector(_frameA, -hint.dot(_frameA));
  const bLenSq = _frameB.lengthSq();
  if (!Number.isFinite(bLenSq) || bLenSq < 1e-8) return null;
  _frameB.multiplyScalar(1 / Math.sqrt(bLenSq));
  // primaryAxis "x": a = X, b = Y → Z = X × Y.  "y": a = Y, b = X → Z = X × Y.
  const x = primaryAxis === "x" ? _frameA : _frameB;
  const y = primaryAxis === "x" ? _frameB : _frameA;
  _frameZ.crossVectors(x, y);
  return out.setFromRotationMatrix(_frameBasisMat.makeBasis(x, y, _frameZ));
}

/** `q` 에서 `axis` 둘레의 비틀림 성분(swing-twist 분해의 twist). 반 바퀴 swing 처럼 정의되지 않으면 항등. */
function twistAbout(q: THREE.Quaternion, axis: THREE.Vector3, out: THREE.Quaternion): THREE.Quaternion {
  const dotVal = q.x * axis.x + q.y * axis.y + q.z * axis.z;
  out.set(axis.x * dotVal, axis.y * dotVal, axis.z * dotVal, q.w);
  if (!Number.isFinite(out.lengthSq()) || out.lengthSq() < 1e-12) return out.identity();
  return out.normalize();
}

/** 각도가 `max` 를 넘으면 같은 축으로 `max` 까지만 돌린다. */
function clampAngle(q: THREE.Quaternion, max: number, out: THREE.Quaternion): THREE.Quaternion {
  const sinHalf = Math.hypot(q.x, q.y, q.z);
  const cosHalf = Math.abs(q.w);
  if (!Number.isFinite(sinHalf) || !Number.isFinite(cosHalf) || !Number.isFinite(max) || max <= 0) {
    return out.identity();
  }
  const angle = 2 * Math.atan2(sinHalf, cosHalf);
  if (angle <= max) return out.copy(q);
  return out.identity().slerp(q, max / angle);
}

function quatToEuler(q: THREE.Quaternion): readonly [number, number, number] {
  _scratchEuler.setFromQuaternion(q, EULER_ORDER, false);
  return [_scratchEuler.x, _scratchEuler.y, _scratchEuler.z] as const;
}

/**
 * 2-본 체인(상완→하완, 대퇴→하퇴)을 풀어 부모/자식 로컬 회전을 만든다.
 *  - 부모(상완): 부모프레임(parentWorld, 기본 항등=토르소)에서의 로컬 회전.
 *    토르소를 추적해 척추/가슴을 기울이면 팔도 그 프레임 상대로 계산해야 이중회전이 안 생긴다.
 *  - 자식(하완)은 부모상대: qParentWorld⁻¹ · qChildWorld → 팔꿈치 굽힘만 남는다.
 */
function solveTwoBone(
  root: THREE.Vector3,
  mid: THREE.Vector3,
  tip: THREE.Vector3,
  rest: THREE.Vector3,
  parentWorld?: THREE.Quaternion
): { parent: THREE.Quaternion; child: THREE.Quaternion; childWorld: THREE.Quaternion } | null {
  const upperDir = dir(root, mid);
  const lowerDir = dir(mid, tip);
  if (!upperDir || !lowerDir) return null;
  const frame = parentWorld ?? _poseQuat[2]!.identity();
  const invFrame = _poseQuat[3]!.copy(frame).invert();
  const localUpper = _poseTmpVecA.copy(upperDir).applyQuaternion(invFrame);
  _twoBoneResult.parent.setFromUnitVectors(rest, localUpper);
  const qParentWorld = _poseQuat[3]!.copy(frame).multiply(_twoBoneResult.parent);
  const invParentWorld = _poseQuat[2]!.copy(qParentWorld).invert();
  const localLower = _poseTmpVecB.copy(lowerDir).applyQuaternion(invParentWorld);
  _twoBoneResult.child.setFromUnitVectors(rest, localLower);
  _twoBoneResult.childWorld.copy(qParentWorld).multiply(_twoBoneResult.child);
  return _twoBoneResult;
}

/** 월드 방향을 `frame` 에서 본 방향으로 옮긴다. */
function inFrame(direction: THREE.Vector3, frame: THREE.Quaternion): THREE.Vector3 {
  return _poseTmpVecB.copy(direction).applyQuaternion(_poseQuat[2]!.copy(frame).invert());
}

/** `axis` 둘레로 `from` 을 `to` 쪽까지 돌리는 각도. 축에 수직인 성분끼리 재고, 어느 하나가 축과 나란하면 0. */
function angleAbout(axis: THREE.Vector3, from: THREE.Vector3, to: THREE.Vector3): number {
  _frameA.copy(from).addScaledVector(axis, -from.dot(axis));
  _frameB.copy(to).addScaledVector(axis, -to.dot(axis));
  return Math.atan2(axis.dot(_frameZ.crossVectors(_frameA, _frameB)), _frameA.dot(_frameB));
}

/**
 * 접힌 쪽이 팔꿈치·무릎의 축에 맞도록 부모 본(위팔·허벅지)을 제 길이 축 둘레로 돌린다. 두 본이 가리키는 방향은
 * 그대로다. 거의 곧은 팔다리는 접힌 쪽 대신 `straightTwist` 만큼 돌린다.
 */
function alignFold(limb: typeof _twoBoneResult, rest: THREE.Vector3, hinge: typeof ELBOW, straightTwist: number): void {
  const lower = _poseTmpVecA.copy(rest).applyQuaternion(limb.child);
  const bend = Math.acos(THREE.MathUtils.clamp(lower.dot(rest), -1, 1));
  const folded = angleAbout(rest, hinge.fold, lower);
  const follow = THREE.MathUtils.smoothstep(bend, FOLD_FOLLOW_START, FOLD_FOLLOW_FULL)
    * (1 - THREE.MathUtils.smoothstep(Math.abs(folded), hinge.doubt, hinge.ignore));
  const remaining = folded - straightTwist;
  const twist = straightTwist + follow * Math.atan2(Math.sin(remaining), Math.cos(remaining));
  _foldTwist.setFromAxisAngle(rest, twist);
  limb.parent.multiply(_foldTwist);
  limb.childWorld.multiply(_foldTwist);
  limb.child.multiply(_foldTwist).premultiply(_foldTwist.invert());
}

/**
 * worldLandmarks → VRM 본 로컬 Euler 맵.
 * 가시성이 충분한 체인만 채운다(미검출 본은 키 자체가 없음 → 호출부가 휴식 포즈 유지/페이드).
 */
export function solvePoseToVrmBones(
  worldLandmarks: readonly PoseLandmark[] | undefined,
  options: PoseSolveOptions = {}
): BoneEulerMap {
  const out: Record<string, readonly [number, number, number]> = {};
  if (!worldLandmarks || worldLandmarks.length < 33) return out;

  const { mirror = true, zDamp = 0.85, minVisibility = 0.2 } = options;
  // 항상 비미러(해부학적) 프레임으로 계산한다. 미러는 마지막에 "회전 거울 반사"로 적용한다 —
  // 입력 위치 x 를 뒤집어 재계산하면 회전의 손잡이성이 깨져 상하(y)가 뒤집히는 버그가 생긴다.
  const sideName = (side: "left" | "right") => side;
  const arenaMark = _vecArenaCursor;
  try {
    _lmValid.fill(0);
    for (let i = 0; i < MAX_CACHED_POSE_LANDMARKS; i += 1) {
      const lm = worldLandmarks[i];
      if (lm && Number.isFinite(lm.x) && Number.isFinite(lm.y) && Number.isFinite(lm.z)) {
        writeVrmVec(lm, 1, zDamp, _lmCache[i]!);
        _lmValid[i] = 1;
      } else {
        _lmCache[i]!.set(0, 0, 0);
      }
    }

    const vec = (i: number) => acquireArenaVec().copy(_lmCache[i]!);
    const visOk = (...idx: number[]) => {
      for (let k = 0; k < idx.length; k += 1) {
        const i = idx[k]!;
        if (_lmValid[i] !== 1 || (worldLandmarks[i]?.visibility ?? 1) < minVisibility) return false;
      }
      return true;
    };
    // 손가락 뿌리가 손목과 겹치면(검출 실패로 원점에 몰린 값 등) 손바닥 방향을 정할 수 없다.
    const visibleBeyond = (from: number, ...to: number[]) => {
      if (_lmValid[from] !== 1) return false;
      const origin = _lmCache[from]!;
      for (let k = 0; k < to.length; k += 1) {
        const i = to[k]!;
        if (_lmValid[i] !== 1 || _lmCache[i]!.distanceToSquared(origin) <= 1e-6) return false;
      }
      return true;
    };

  // ── 골반(hips) ───────────────────────────────────────────────
  // 좌우 골반을 잇는 선이 골반의 좌우 축이다. 몸을 돌리면(yaw) 그 선이 돌고, 한쪽 골반이 올라가면(roll) 기운다.
  // 앞뒤 기울기는 랜드마크로 따로 보이지 않으므로 상체에 맡긴다. 다리와 상체는 이 골반 프레임 상대로 푼다.
  let hipsWorld = _poseQuat[0]!.identity();
  if (visOk(POSE_LM.leftHip, POSE_LM.rightHip)) {
    const hipAxis = dir(vec(POSE_LM.rightHip), vec(POSE_LM.leftHip));
    const hips = hipAxis ? frameFromAxes(hipAxis, "x", TORSO_UP, _poseQuat[0]!) : null;
    if (hipAxis && hips) {
      hipsWorld = hips;
      // 앞뒤로 기울지 않은 골반은 yaw 와 roll 만으로 적힌다. 회전에서 되읽으면 뒤로 돌아선 골반이 (-180°, 4°, -180°)처럼
      // 세 축에 흩어져 슬라이더로 고치기 어렵다.
      out.hips = [0, Math.atan2(-hipAxis.z, hipAxis.x), Math.asin(THREE.MathUtils.clamp(hipAxis.y, -1, 1))];
    }
  }

  // ── 토르소(척추/가슴) 기울임·비틀림 ─────────────────────────────
  // 골반중심 → 어깨중심이 상체의 위 방향이고, 어깨선은 그 축 둘레의 비틀림만 정한다. 골반 상대 회전을 감쇠해
  // 척추 6 : 가슴 4 로 나눈다(같은 축이라 둘을 합치면 정확히 감쇠한 회전이다). 팔은 이 가슴 프레임 상대로 푼다. 그 사이의
  // 윗가슴과 어깨는 쉬는 자세로 되돌린다 — 앞 포즈에서 들어 올린 어깨가 남으면 팔이 그만큼 틀어진다.
  let torsoWorld: THREE.Quaternion | undefined;
  if (visOk(POSE_LM.leftShoulder, POSE_LM.rightShoulder, POSE_LM.leftHip, POSE_LM.rightHip)) {
    const shoulderC = vec(POSE_LM.leftShoulder).add(vec(POSE_LM.rightShoulder)).multiplyScalar(0.5);
    const hipC = vec(POSE_LM.leftHip).add(vec(POSE_LM.rightHip)).multiplyScalar(0.5);
    const spineDir = dir(hipC, shoulderC);
    if (spineDir) {
      const shoulderAxis = dir(vec(POSE_LM.rightShoulder), vec(POSE_LM.leftShoulder));
      const chestFull = (shoulderAxis ? frameFromAxes(spineDir, "y", shoulderAxis, _poseQuat[1]!) : null)
        ?? _poseQuat[1]!.setFromUnitVectors(TORSO_UP, spineDir);
      const relative = _poseQuat[2]!.copy(hipsWorld).invert().multiply(chestFull);
      const damped = _poseQuat[3]!.copy(_identQuat).slerp(relative, TORSO_LEAN);
      torsoWorld = _poseQuat[1]!.copy(hipsWorld).multiply(damped);
      out.spine = quatToEuler(_poseQuat[2]!.copy(_identQuat).slerp(damped, 0.6));
      out.chest = quatToEuler(_poseQuat[2]!.copy(_identQuat).slerp(damped, 0.4));
      out.upperChest = [0, 0, 0];
    }
  }
  const upperBodyWorld = torsoWorld ?? hipsWorld;

  // ── 목·머리(선택) ─────────────────────────────────────────────
  // 좌우 귀를 잇는 선이 머리의 좌우 축이고, 귀 중심 → 코가 앞 방향이다. 가슴 상대 회전을 목 4 : 머리 6 으로 나눈다.
  if (options.head && visOk(POSE_LM.nose, POSE_LM.leftEar, POSE_LM.rightEar)) {
    const earAxis = dir(vec(POSE_LM.rightEar), vec(POSE_LM.leftEar));
    const earMid = vec(POSE_LM.leftEar).add(vec(POSE_LM.rightEar)).multiplyScalar(0.5);
    const facing = dir(earMid, vec(POSE_LM.nose));
    const observed = earAxis && facing
      ? frameFromAxes(earAxis, "x", _poseTmpVecA.crossVectors(facing, earAxis), _poseQuat[2]!)
      : null;
    const rest = frameFromAxes(
      _poseTmpVecA.set(1, 0, 0),
      "x",
      _poseTmpVecB.crossVectors(REST_NOSE_DIRECTION, _poseTmpVecA),
      _poseQuat[3]!,
    );
    if (observed && rest) {
      const headWorld = observed.multiply(rest.invert());
      const relative = _poseQuat[3]!.copy(upperBodyWorld).invert().multiply(headWorld);
      const damped = _poseQuat[2]!.copy(_identQuat).slerp(relative, HEAD_FOLLOW);
      out.neck = quatToEuler(_poseQuat[3]!.copy(_identQuat).slerp(damped, 0.4));
      out.head = quatToEuler(_poseQuat[3]!.copy(_identQuat).slerp(damped, 0.6));
    }
  }

  // ── 팔(상완/하완) — 가슴 프레임 상대, 손목 ─────────────────────
  // 손목은 손목 → (검지·새끼 뿌리 중점)이 손가락 방향, 새끼 → 검지가 손바닥 폭 방향이다. 휴식(T 포즈)에서는
  // 손가락이 팔 방향(±X), 검지가 앞(+Z)이다. 하완 상대 회전을 가동 범위로 묶는다.
  const arm = (
    side: "left" | "right",
    sIdx: number,
    eIdx: number,
    wIdx: number,
    pinkyIdx: number,
    indexIdx: number,
    rest: THREE.Vector3
  ) => {
    if (!visOk(sIdx, eIdx, wIdx)) return;
    const r = solveTwoBone(vec(sIdx), vec(eIdx), vec(wIdx), rest, upperBodyWorld);
    if (!r) return;
    alignFold(r, rest, ELBOW, 0);
    out[`${sideName(side)}Shoulder`] = [0, 0, 0];
    out[`${sideName(side)}UpperArm`] = quatToEuler(r.parent);
    out[`${sideName(side)}LowerArm`] = quatToEuler(r.child);
    if (!visOk(pinkyIdx, indexIdx) || !visibleBeyond(wIdx, pinkyIdx, indexIdx)) return;
    const knuckles = vec(pinkyIdx).add(vec(indexIdx)).multiplyScalar(0.5);
    const fingers = dir(vec(wIdx), knuckles);
    const across = dir(vec(pinkyIdx), vec(indexIdx));
    const observed = fingers && across
      ? frameFromAxes(fingers, "x", _poseTmpVecA.crossVectors(across, fingers), _poseQuat[2]!)
      : null;
    const restFrame = frameFromAxes(
      rest,
      "x",
      _poseTmpVecB.crossVectors(_poseTmpVecC.set(0, 0, 1), rest),
      _poseQuat[3]!,
    );
    if (!observed || !restFrame) return;
    const handWorld = observed.multiply(restFrame.invert());
    const handFull = _poseQuat[3]!.copy(r.childWorld).invert().multiply(handWorld);
    const twisted = twistAbout(handFull, rest, _twoBoneResult.parent);
    const sharedTwist = _poseQuat[2]!.copy(_identQuat).slerp(twisted, FOREARM_TWIST_SHARE);
    // Keep clamped forearm twist in _twoBoneResult.parent (no longer used for this arm), freeing _poseQuat[2].
    const forearmTwist = clampAngle(sharedTwist, FOREARM_TWIST_MAX, _twoBoneResult.parent);
    out[`${sideName(side)}LowerArm`] = quatToEuler(_poseQuat[2]!.copy(r.child).multiply(forearmTwist));
    const clampedHand = clampAngle(
      _poseQuat[2]!.copy(forearmTwist).invert().multiply(handFull),
      HAND_MAX_ANGLE,
      _poseQuat[3]!,
    );
    out[`${sideName(side)}Hand`] = quatToEuler(clampedHand);
  };
  arm("left", POSE_LM.leftShoulder, POSE_LM.leftElbow, POSE_LM.leftWrist, POSE_LM.leftPinky, POSE_LM.leftIndex, REST_ARM_LEFT);
  arm("right", POSE_LM.rightShoulder, POSE_LM.rightElbow, POSE_LM.rightWrist, POSE_LM.rightPinky, POSE_LM.rightIndex, REST_ARM_RIGHT);

  // ── 다리(대퇴/하퇴/발) ────────────────────────────────────────
  // 발은 뒤꿈치 → 발끝이 앞 방향이다. 발목에서 재면 뒤꿈치가 바로 아래라 발끝이 바닥을 찌른다. 곧은 다리는 무릎이
  // 어디를 보는지 알 수 없어, 발끝이 벌어진 만큼 허벅지를 돌린다.
  const leg = (
    side: "left" | "right",
    hIdx: number,
    kIdx: number,
    aIdx: number,
    heelIdx: number,
    toeIdx: number
  ) => {
    if (!visOk(hIdx, kIdx, aIdx)) return;
    const r = solveTwoBone(vec(hIdx), vec(kIdx), vec(aIdx), REST_LEG, hipsWorld);
    if (!r) return;
    const toes = visOk(heelIdx, toeIdx) ? dir(vec(heelIdx), vec(toeIdx)) : null;
    const toesOut = toes ? angleAbout(REST_LEG, REST_FOOT, inFrame(toes, r.childWorld)) : 0;
    alignFold(r, REST_LEG, KNEE, toesOut * (1 - THREE.MathUtils.smoothstep(Math.abs(toesOut), TOES_TRUST, TOES_MAX)));
    out[`${sideName(side)}UpperLeg`] = quatToEuler(r.parent);
    out[`${sideName(side)}LowerLeg`] = quatToEuler(r.child);
    if (!toes) return;
    const forward = inFrame(toes, r.childWorld);
    if (Math.abs(angleAbout(REST_LEG, REST_FOOT, forward)) > TOES_MAX) return;
    out[`${sideName(side)}Foot`] = quatToEuler(_poseQuat[2]!.setFromUnitVectors(REST_FOOT, forward));
  };
  leg("left", POSE_LM.leftHip, POSE_LM.leftKnee, POSE_LM.leftAnkle, POSE_LM.leftHeel, POSE_LM.leftFootIndex);
  leg("right", POSE_LM.rightHip, POSE_LM.rightKnee, POSE_LM.rightAnkle, POSE_LM.rightHeel, POSE_LM.rightFootIndex);

  if (!mirror) return out;
  // 거울 모드: 회전(Euler) 본을 YZ평면으로 반사 = 좌우 본 스왑 + y·z 부호 반전.
  // (수동 포즈 "반전"의 mirrorBone 과 동일한 규약 — 위치 x 반전과 달리 손잡이성을 보존.)
  const mirrored: Record<string, readonly [number, number, number]> = {};
  for (const [name, e] of Object.entries(out)) {
    const swapped = name.startsWith("left")
      ? `right${name.slice(4)}`
      : name.startsWith("right")
        ? `left${name.slice(5)}`
        : name;
    mirrored[swapped] = [e[0], -e[1], -e[2]];
  }
  return mirrored;
  } finally {
    _vecArenaCursor = arenaMark;
  }
}
