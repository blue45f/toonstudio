import * as THREE from "three";

import { normalizeDirection } from "../studio-vrm-limb-aim";
import { STUDIO_VRM_MATH_SCRATCH_LANES } from "../studio-vrm-math-scratch-pool";
import { studioVrmPoseControlOrder } from "../studio-vrm-pose-bake";
import { studioVrmThumbFromReference, studioVrmThumbToReference } from "../studio-vrm-thumb-rest";
import { vrmBonesFaceBack } from "../vrm-forward-axis-normalizer";

import type { Vec3 } from "../studio-vrm-pose-preset";
import type { VRM, VRMHumanBoneName } from "@pixiv/three-vrm";

// 손가락 본(오일러 회전 전용) — 모델에 해당 본이 없으면 그대로 건너뛴다.
export const FINGER_ROTATION_BONE_ORDER = [
  "leftThumbMetacarpal", "leftThumbProximal", "leftThumbDistal",
  "leftIndexProximal", "leftIndexIntermediate", "leftIndexDistal",
  "leftMiddleProximal", "leftMiddleIntermediate", "leftMiddleDistal",
  "leftRingProximal", "leftRingIntermediate", "leftRingDistal",
  "leftLittleProximal", "leftLittleIntermediate", "leftLittleDistal",
  "rightThumbMetacarpal", "rightThumbProximal", "rightThumbDistal",
  "rightIndexProximal", "rightIndexIntermediate", "rightIndexDistal",
  "rightMiddleProximal", "rightMiddleIntermediate", "rightMiddleDistal",
  "rightRingProximal", "rightRingIntermediate", "rightRingDistal",
  "rightLittleProximal", "rightLittleIntermediate", "rightLittleDistal",
] as const satisfies readonly VRMHumanBoneName[];
export const FINGER_ROTATION_BONE_SET = new Set<VRMHumanBoneName>(FINGER_ROTATION_BONE_ORDER);

const _poserScratch = STUDIO_VRM_MATH_SCRATCH_LANES.poserUtils;

export function applyEulerRotation(humanoid: NonNullable<VRM["humanoid"]>, boneName: VRMHumanBoneName, rotation: Vec3) {
  const bone = humanoid.getNormalizedBoneNode(boneName);
  if (!bone) return;
  bone.rotation.set(...rotation, studioVrmPoseControlOrder(boneName));
  bone.updateMatrixWorld(true);
}

/**
 * World-space palm normal (out of the palm face, not the dorsal/back).
 * VRM left/right finger axes are mirrored: left hands need along×across,
 * right hands need across×along to point palm-out.
 */
export function estimateVrmPalmNormal(vrm: VRM, side: "left" | "right"): THREE.Vector3 | null {
  const humanoid = vrm.humanoid;
  if (!humanoid) return null;
  const hand = humanoid.getNormalizedBoneNode(`${side}Hand`);
  const middle = humanoid.getNormalizedBoneNode(`${side}MiddleProximal`);
  const thumb = humanoid.getNormalizedBoneNode(`${side}ThumbProximal`)
    ?? humanoid.getNormalizedBoneNode(`${side}ThumbMetacarpal`);
  if (!hand || !middle) return null;
  return measurePalmNormalFromBones(hand, middle, thumb, side);
}

function palmNormalFromAlongAcross(
  along: THREE.Vector3,
  across: THREE.Vector3,
  side: "left" | "right",
  out = new THREE.Vector3(),
): THREE.Vector3 | null {
  const scratch = _poserScratch.vec3[0]!;
  if (side === "right") scratch.crossVectors(across, along);
  else scratch.crossVectors(along, across);
  return normalizeDirection(scratch) ? out.copy(scratch) : null;
}

/** 엄지를 펴 둔 자리. 지금 자리로 재면 엄지를 접을 때마다 손바닥 방향까지 달라진다. */
function thumbRestPoint(hand: THREE.Object3D, thumb: THREE.Object3D, out: THREE.Vector3): THREE.Vector3 {
  out.set(0, 0, 0);
  let node: THREE.Object3D | null = thumb;
  for (; node && node !== hand; node = node.parent) out.add(node.position);
  return node ? hand.localToWorld(out) : thumb.getWorldPosition(out);
}

export function measurePalmNormalFromBones(
  hand: THREE.Object3D,
  middle: THREE.Object3D,
  thumb: THREE.Object3D | null,
  side: "left" | "right",
  out = new THREE.Vector3(),
): THREE.Vector3 | null {
  const handPos = _poserScratch.vec3[0]!;
  const along = _poserScratch.vec3[1]!;
  hand.getWorldPosition(handPos);
  middle.getWorldPosition(along);
  along.sub(handPos);
  if (!normalizeDirection(along)) return null;
  if (thumb) {
    thumbRestPoint(hand, thumb, out);
  } else {
    // Degenerate fallback: slight side offset so a normal still exists.
    out.set(handPos.x + (side === "left" ? -0.02 : 0.02), handPos.y, handPos.z);
  }
  out.sub(handPos);
  if (!normalizeDirection(out)) return null;
  return palmNormalFromAlongAcross(along, out, side, out);
}

export type FingerRotationMap = Partial<Record<VRMHumanBoneName, Vec3>>;

function middleTipPalmDot(vrm: VRM, side: "left" | "right"): number | null {
  const humanoid = vrm.humanoid;
  if (!humanoid) return null;
  const hand = humanoid.getNormalizedBoneNode(`${side}Hand`);
  const tip = humanoid.getNormalizedBoneNode(`${side}MiddleDistal`)
    ?? humanoid.getNormalizedBoneNode(`${side}MiddleProximal`);
  if (!hand || !tip) return null;
  const palm = estimateVrmPalmNormal(vrm, side);
  if (!palm) return null;
  const tipDir = tip.getWorldPosition(_poserScratch.vec3[0]!)
    .sub(hand.getWorldPosition(_poserScratch.vec3[1]!));
  if (!normalizeDirection(tipDir)) return null;
  return tipDir.dot(palm);
}

function zeroFingerSide(humanoid: NonNullable<VRM["humanoid"]>, side: "left" | "right"): void {
  for (const boneName of FINGER_ROTATION_BONE_ORDER) {
    if (!String(boneName).startsWith(side)) continue;
    const node = humanoid.getNormalizedBoneNode(boneName);
    if (node) node.rotation.set(0, 0, 0);
  }
}

function applyFingerSide(
  humanoid: NonNullable<VRM["humanoid"]>,
  fingers: FingerRotationMap,
  side: "left" | "right",
  axes: FingerAxes,
): void {
  for (const boneName of FINGER_ROTATION_BONE_ORDER) {
    if (!String(boneName).startsWith(side)) continue;
    const rot = fingers[boneName];
    if (rot) applyEulerRotation(humanoid, boneName, axes.toModel(boneName, rot));
  }
}

export interface FingerAxes {
  /** 저작한 손가락 각도 → 이 모델의 각도. */
  readonly toModel: (boneName: string, rotation: Vec3) => Vec3;
  /** 모델에서 읽은 각도 → 저작한 각도. */
  readonly toAuthored: (boneName: string, rotation: Vec3) => Vec3;
}

/** 저작한 손가락 각도와 이 모델의 각도를 잇는다. 모델마다 축의 방향과 엄지가 쉬는 자리가 다르다. */
export function resolveFingerAxes(vrm: VRM, fingers: FingerRotationMap, side: "left" | "right"): FingerAxes {
  const held = FINGER_ROTATION_BONE_ORDER.flatMap((boneName) => {
    const node = boneName.startsWith(side) ? vrm.humanoid.getNormalizedBoneNode(boneName) : null;
    return node ? [{ node, rotation: node.quaternion.clone() }] : [];
  });
  const curl = resolveFingerCurlPolarity(vrm, fingers, side);
  const adduct = resolveFingerAdductPolarity(vrm, fingers, side);
  // 방향을 처음 재는 동안에는 손가락이 움직인다.
  for (const { node, rotation } of held) node.quaternion.copy(rotation);
  vrm.humanoid.update();
  // 저작값의 +X는 엄지를 손바닥 쪽으로 눕힌다. VRM 0.x는 본이 뒤를 앞으로 여겨 X의 방향이 반대다.
  const lean = vrmBonesFaceBack(vrm) ? -1 : 1;
  // VRM 정규화 엄지 본의 로컬 Y 대립(손바닥 안쪽 모음) 방향은 4지 내전과 부호가 반대다
  // (오른손 -Y / 왼손 +Y 가 검지 쪽 내전). 손 포즈·자동그립·아이들 프리셋은 모두 오른손 +Y /
  // 왼손 -Y 를 대립(opposition)으로 저작하므로 엄지만 Y 극성을 반전해 히치하이커 외전을 막는다.
  const signed = (boneName: string, [x, y, z]: Vec3): Vec3 =>
    [lean * x, (boneName.includes("Thumb") ? -adduct : adduct) * y, curl * z];
  return {
    toModel: (boneName, rotation) => studioVrmThumbFromReference(vrm.humanoid, boneName, signed(boneName, rotation)),
    toAuthored: (boneName, rotation) => signed(boneName, studioVrmThumbToReference(vrm.humanoid, boneName, rotation)),
  };
}

/** 판별 신호가 뚜렷한 축만 휴머노이드별로 기록한다. 측정하지 않은 축을 기본값으로 채우면 다음 보정을 건너뛴다. */
type FingerAxisPolarityEntry = Partial<
  Record<"curlPos" | "curlNeg" | "adductPos" | "adductNeg", 1 | -1>
>;

const fingerAxisPolarityCache = new WeakMap<
  NonNullable<VRM["humanoid"]>,
  Partial<Record<"left" | "right", FingerAxisPolarityEntry>>
>();

/** 이 값보다 작은 판별 신호는 모호한 것으로 보고 캐시하지 않는다. */
export const STUDIO_VRM_FINGER_CURL_POLARITY_MARGIN = 0.04;
/** 내전(Y) 판별에 쓰는 최소 손끝 간격 변화(m). 그 아래는 축 판별이 모호하다. */
export const STUDIO_VRM_FINGER_ADDUCT_POLARITY_MARGIN = 0.0015;

function cachedFingerAxisPolarity(
  humanoid: NonNullable<VRM["humanoid"]>,
  side: "left" | "right",
): FingerAxisPolarityEntry | undefined {
  return fingerAxisPolarityCache.get(humanoid)?.[side];
}

function storeFingerAxisPolarity(
  humanoid: NonNullable<VRM["humanoid"]>,
  side: "left" | "right",
  patch: FingerAxisPolarityEntry,
): void {
  let cache = fingerAxisPolarityCache.get(humanoid);
  if (!cache) {
    cache = {};
    fingerAxisPolarityCache.set(humanoid, cache);
  }
  cache[side] = { ...cache[side], ...patch };
}

/** proportion 리그 재구축 등 모델 축 가정이 깨졌을 때 명시적으로 캐시를 버린다. */
export function invalidateVrmFingerCurlPolarityCache(vrm: VRM): void {
  const humanoid = vrm.humanoid;
  if (humanoid) fingerAxisPolarityCache.delete(humanoid);
}

function resolveFingerCurlPolarity(vrm: VRM, fingers: FingerRotationMap, side: "left" | "right"): 1 | -1 {
  const humanoid = vrm.humanoid;
  if (!humanoid) return 1;
  // 일부 마디가 없는 모델에서 남아 있는 휴식값이 실제 검지의 굽힘 방향을 뒤집지 않게 한다.
  let zSum = 0, measured = false;
  for (const boneName of FINGER_ROTATION_BONE_ORDER) {
    const rotation = fingers[boneName];
    if (!rotation || !boneName.startsWith(side) || !humanoid.getNormalizedBoneNode(boneName)) continue;
    zSum += rotation[2];
    measured = true;
  }
  if (!measured) return 1;
  // 엄지나 중지가 없는 부분 뼈대는 손바닥의 앞면을 실측할 수 없다. 화면 방향에 기대면 팔을 돌릴 때 굽힘마저 뒤집힌다.
  const bendsNegative = (side === "left") !== vrmBonesFaceBack(vrm);
  // 기준 자세도 없으면 지정한 관절의 부호를 그대로 쓴다.
  const fallback = !humanoid.normalizedRestPose || (zSum < 0) === bendsNegative ? 1 : -1;
  if (!humanoid.getNormalizedBoneNode(`${side}MiddleDistal`)
    || !(humanoid.getNormalizedBoneNode(`${side}ThumbProximal`) ?? humanoid.getNormalizedBoneNode(`${side}ThumbMetacarpal`))) return fallback;
  const curlKey = zSum < 0 ? "curlNeg" : "curlPos";
  const cached = cachedFingerAxisPolarity(humanoid, side)?.[curlKey];
  if (cached !== undefined) return cached;

  zeroFingerSide(humanoid, side);
  humanoid.update();
  vrm.scene.updateMatrixWorld(true);
  const baseline = middleTipPalmDot(vrm, side);
  if (baseline === null) return fallback;

  applyEulerRotation(humanoid, `${side}MiddleProximal`, [0, 0, zSum < 0 ? -0.35 : 0.35]); // 단독 손가락·큰 굽힘에도 동일한 중지 축 프로브를 쓴다.
  humanoid.update();
  vrm.scene.updateMatrixWorld(true);
  const positive = middleTipPalmDot(vrm, side);
  if (positive === null) return fallback;

  // estimateVrmPalmNormal points out of the palm (+palmNormal). Curling fingers into the
  // palm moves fingertips toward +palmNormal (increasing tip·palm), avoiding hyperextension.
  const delta = positive - baseline;
  const polarity: 1 | -1 = delta < 0 ? -1 : 1;
  if (Math.abs(delta) > STUDIO_VRM_FINGER_CURL_POLARITY_MARGIN) {
    storeFingerAxisPolarity(humanoid, side, { [curlKey]: polarity });
  }
  return polarity;
}

/**
 * 손가락 로컬 Y(내전/모음) 축도 모델마다 방향이 다르다. 루미(sample.vrm)는 Z만 반전되어
 * 컬 극성(-1)을 Y에도 곱하면 오히려 검지·새끼가 부채처럼 벌어졌다. 검지↔새끼 손끝 거리가
 * 줄어드는 부호를 실측해 독립적으로 고른다. 팁 간 거리는 강체 변환에 불변이므로 어떤
 * 포즈에서 측정해도 같은 부호가 나온다.
 */
function resolveFingerAdductPolarity(vrm: VRM, fingers: FingerRotationMap, side: "left" | "right"): 1 | -1 {
  const humanoid = vrm.humanoid;
  if (!humanoid || !FINGER_ROTATION_BONE_ORDER.some((boneName) => String(boneName).startsWith(side) && fingers[boneName])) return 1;
  const adductKey = (fingers[`${side}IndexProximal` as VRMHumanBoneName]?.[1] ?? 0) < 0 ? "adductNeg" : "adductPos";
  const cached = cachedFingerAxisPolarity(humanoid, side)?.[adductKey];
  if (cached !== undefined) return cached;

  const spanOf = (): number | null => {
    humanoid.update();
    vrm.scene.updateMatrixWorld(true);
    const hand = humanoid.getNormalizedBoneNode(`${side}Hand`);
    const index = humanoid.getNormalizedBoneNode(`${side}IndexDistal`) ?? humanoid.getNormalizedBoneNode(`${side}IndexIntermediate`) ?? humanoid.getNormalizedBoneNode(`${side}IndexProximal`);
    const little = humanoid.getNormalizedBoneNode(`${side}LittleDistal`) ?? humanoid.getNormalizedBoneNode(`${side}LittleIntermediate`) ?? humanoid.getNormalizedBoneNode(`${side}LittleProximal`);
    if (!hand || !index || !little) return null;
    const span = index.getWorldPosition(_poserScratch.vec3[0]!)
      .distanceTo(little.getWorldPosition(_poserScratch.vec3[1]!));
    // three MathUtils에는 EPSILON이 없다 — 비영속 길이 가드는 표준 Number.EPSILON으로.
    return Number.isFinite(span) && span > Number.EPSILON ? span : null;
  };

  // Y-only 트라이: 입력 제스처가 외전(브이·쫙 펴기)이어도 부호가 뒤집히지 않도록
  // 정규화 본의 표준 내전 프로브(오른손 검지 -Y·새끼 +Y / 왼손 반전)로 모델 Y축 극성만 실측한다.
  const sideSign = side === "left" ? -1 : 1;
  const applyYOnly = (polarity: 1 | -1) => {
    const indexNode = humanoid.getNormalizedBoneNode(`${side}IndexProximal` as VRMHumanBoneName);
    const littleNode = humanoid.getNormalizedBoneNode(`${side}LittleProximal` as VRMHumanBoneName);
    if (indexNode) indexNode.rotation.set(0, polarity * sideSign * -0.08, 0, "YXZ");
    if (littleNode) littleNode.rotation.set(0, polarity * sideSign * 0.07, 0, "YXZ");
  };

  zeroFingerSide(humanoid, side);
  const baseline = spanOf();
  if (baseline === null) return 1;
  applyYOnly(1);
  const positiveSpan = spanOf();
  zeroFingerSide(humanoid, side);
  applyYOnly(-1);
  const negativeSpan = spanOf();
  zeroFingerSide(humanoid, side);
  if (positiveSpan === null || negativeSpan === null) return 1;

  const positiveDelta = positiveSpan - baseline;
  const negativeDelta = negativeSpan - baseline;
  // 어느 쪽도 유의미하게 모으지 못하면(내전 값이 없거나 축이 직교) 부호를 바꾸지 않는다.
  const polarity: 1 | -1 = negativeDelta < positiveDelta ? -1 : 1;
  if (Math.min(positiveDelta, negativeDelta) < -STUDIO_VRM_FINGER_ADDUCT_POLARITY_MARGIN) {
    storeFingerAxisPolarity(humanoid, side, { [adductKey]: polarity });
  }
  return polarity;
}

function fingerMapSides(fingers: FingerRotationMap): Array<"left" | "right"> {
  const sides: Array<"left" | "right"> = [];
  for (const side of ["left", "right"] as const) {
    if (FINGER_ROTATION_BONE_ORDER.some((boneName) => String(boneName).startsWith(side) && fingers[boneName])) {
      sides.push(side);
    }
  }
  return sides;
}

export function applyFingerRotations(vrm: VRM, fingers: FingerRotationMap) {
  const humanoid = vrm.humanoid;
  if (!humanoid) return;
  // 맵에 없는 반대손은 건드리지 않는다. 한 손만 오버라이드할 때(자동그립·게임 제스처)
  // 다른 손의 이미 적용된 손가락 포즈가 0으로 초기화되어 펴지는 버그의 원인이었다.
  const sides = fingerMapSides(fingers);
  if (sides.length === 0) return;

  // Body/palm pose must already be on the skeleton (applyPoseToVrm first).
  vrm.scene.updateMatrixWorld(true);
  const axes = sides.map((side) => resolveFingerAxes(vrm, fingers, side));

  // resolve* leaves each probed side at its trial pose; re-apply with chosen polarities.
  for (const side of sides) zeroFingerSide(humanoid, side);
  sides.forEach((side, index) => {
    applyFingerSide(humanoid, fingers, side, axes[index]);
  });
  humanoid.update();
  vrm.scene.updateMatrixWorld(true);
}

/** 접점 정련 대상 그립 하나. socketWorldPoint는 실측 palm socket의 world 좌표다. */
export interface VrmGripContactTarget {
  side: "left" | "right";
  /** 소품 anchor가 도달하는 접점(= palm socket world). */
  socketWorldPoint: THREE.Vector3;
  /** 그립 반경(m). 손끝이 이 배수 안으로 닿도록 컬을 증폭한다. */
  gripRadius: number;
  /** 그립 종류별 목표 보정(m). cylinder/handle은 0, flat/support는 양수. */
  goalBias?: number;
}

const GRIP_WRAP_FINGERS = ["Index", "Middle", "Ring"] as const;

/** 세 손가락 중 가장 멀리 있는 관절 원점 거리 — 전지가 접점에 닿아야 목표를 통과한다. */
function gripWrapDistance(vrm: VRM, side: "left" | "right", target: THREE.Vector3): number | null {
  const humanoid = vrm.humanoid;
  if (!humanoid) return null;
  let farthest: number | null = null;
  for (const fingerName of GRIP_WRAP_FINGERS) {
    const node = humanoid.getNormalizedBoneNode(`${side}${fingerName}Distal` as never)
      ?? humanoid.getNormalizedBoneNode(`${side}${fingerName}Intermediate` as never);
    if (!node) continue;
    const distance = node.getWorldPosition(_poserScratch.vec3[0]!).distanceTo(target);
    farthest = farthest === null ? distance : Math.max(farthest, distance);
  }
  return farthest;
}

/**
 * 자동그립 컬이 모델 손 크기에 비해 얕으면 손끝이 소품에 닿지 않는다(실측: 44° 컬로
 * 손끝-접점 6.2cm). 적용된 손가락 Z컬을 접점까지 실제로 감싸도 증폭한다 — 부호 규약과
 * 무관하게 "현재 적용값"을 키우므로 모델별 축 반전에도 안전하다. 상태 변경 시 1회 호출.
 */
export function refineVrmGripFingerWrap(
  vrm: VRM,
  targets: readonly VrmGripContactTarget[],
  options: { readonly maxPasses?: number } = {},
): void {
  const humanoid = vrm.humanoid;
  if (!humanoid || targets.length === 0) return;

  const maxPasses = Math.max(1, Math.min(6, options.maxPasses ?? 4));
  for (const target of targets) {
    const { side, socketWorldPoint, gripRadius } = target;
    if (!Number.isFinite(gripRadius) || gripRadius <= 0) continue;
    // 측정점은 distal 관절 원점이다 — 완전히 감아도 손바닥 중심에서 ~3.8cm 떨어진다.
    // (미감지 상태 ~6.2cm와 구분되는 지점에서 멈춰 과감아·관절 포화를 방지한다.)
    const reachGoal = gripRadius * 2.2 + 0.030 + Math.max(0, target.goalBias ?? 0);

    for (let pass = 0; pass < maxPasses; pass += 1) {
      vrm.scene.updateMatrixWorld(true);
      const distance = gripWrapDistance(vrm, side, socketWorldPoint);
      if (distance === null || distance <= reachGoal) break;

      // 접점에 가까워지는 동안에만 증폭한다. 개선이 멈추면(관절 한계 도달) 중단.
      const before = distance;
      let touched = false;
      for (const fingerName of GRIP_WRAP_FINGERS) {
        for (const segment of ["Proximal", "Intermediate", "Distal"] as const) {
          const node = humanoid.getNormalizedBoneNode(`${side}${fingerName}${segment}` as never);
          if (!node) continue;
          const z = node.rotation.z;
          if (!Number.isFinite(z) || Math.abs(z) < 1e-4) continue;
          node.rotation.z = THREE.MathUtils.clamp(z * 1.42, -Math.PI / 2 + 0.02, Math.PI / 2 - 0.02);
          touched = true;
        }
      }
      if (!touched) break;
      humanoid.update();
      vrm.scene.updateMatrixWorld(true);
      const after = gripWrapDistance(vrm, side, socketWorldPoint);
      if (after === null || after > before - 0.0006) break;
    }
  }
}
