import * as THREE from "three";

import { studioVrmSoleDrop } from "./studio-vrm-body-surface";
import { bakeStudioVrmRuntimePose } from "./studio-vrm-pose-bake";
import { STUDIO_VRM_MATH_SCRATCH_LANES } from "./studio-vrm-math-scratch-pool";
import {
  EMPTY_STUDIO_VRM_POSE_TRANSLATIONS,
  normalizeStudioVrmPoseTranslations,
  STUDIO_VRM_HIPS_TRANSLATION_LIMIT,
  STUDIO_VRM_ROOT_TRANSLATION_LIMIT,
  STUDIO_VRM_SPINE_TRANSLATION_LIMIT,
} from "./studio-vrm-pose-translations";
import {
  normalizeStudioVrmRigProfile,
  type StudioVrmRigProfileInput,
} from "./studio-vrm-rig-profile";
import {
  STUDIO_VRM_USER_IK_CHAINS,
  solveStudioVrmUserIk,
} from "./studio-vrm-user-ik";

import type { VRMHumanBoneName } from "@pixiv/three-vrm";
import type { StudioVrmBodySurfaceSource } from "./studio-vrm-body-surface";
import type { PoseBoneMap, Vec3 } from "./studio-vrm-poser-utils";
import type { StudioVrmPoseTranslations } from "./studio-vrm-scene-document";
import type {
  StudioVrmUserIkEffector,
  StudioVrmUserIkSource,
} from "./studio-vrm-user-ik";

const EFFECTOR_ORDER: readonly StudioVrmUserIkEffector[] = Object.freeze([
  "leftFoot",
  "rightFoot",
  "leftHand",
  "rightHand",
]);
const MIN_ITERATIONS = 2;
const DEFAULT_ITERATIONS = 8;
const _fullScratch = STUDIO_VRM_MATH_SCRATCH_LANES.fullBodyIk;
const MAX_ITERATIONS = 16;
/** 고정점에 닿았다고 보는 거리(m). */
export const STUDIO_VRM_FULL_BODY_IK_TOLERANCE = 0.002;
const MAX_TOLERANCE = 0.05;
/** 바닥에 붙인 발은 두 발의 밑창 높이가 조금 달라 다리가 모자라면 이만큼(m)은 떠도 붙은 것으로 본다. */
const FOOT_PLANT_TOLERANCE = 0.015;
const MAX_TARGET_COORDINATE = 10_000;
const MAX_ROOT_CORRECTION = 2;
const MAX_HIPS_CORRECTION = 1.25;
const MAX_SPINE_CORRECTION = 0.75;
const MAX_ITERATION_STEP = 0.25;
const LENGTH_EPSILON = 1e-8;

/** 발을 바닥에 붙이려면 관절뿐 아니라 밑창이 어디 있는지도 알아야 한다. */
export type StudioVrmFullBodyIkSource = StudioVrmUserIkSource & StudioVrmBodySurfaceSource;

export interface StudioVrmFullBodyIkPrimaryTarget {
  readonly effector: StudioVrmUserIkEffector;
  readonly targetWorld: THREE.Vector3;
  readonly poleWorld?: THREE.Vector3;
  /** 끌고 있는 손·발이면 켠다. 닿지 않는 곳으로 끌면 닿는 데까지만 가고, 고정한 손·발만 제자리를 지키면 된다. */
  readonly mayStopShort?: boolean;
}

export interface StudioVrmFullBodyIkFootPlant {
  readonly enabled: boolean;
  readonly floorHeight: number;
}

export interface StudioVrmFullBodyIkLockedTarget {
  readonly effector: StudioVrmUserIkEffector;
  readonly targetWorld: THREE.Vector3;
  readonly poleWorld?: THREE.Vector3;
}

export interface StudioVrmFullBodyIkRequest {
  readonly primary: StudioVrmFullBodyIkPrimaryTarget;
  readonly baseTranslations?: StudioVrmPoseTranslations;
  readonly jointProfile?: StudioVrmRigProfileInput;
  /** Enables bounded root/hips/spine translation allocation before the chain passes. */
  readonly fullBodyIk: boolean;
  /** When enabled, both feet become simultaneous constraints; the dragged foot keeps its X/Z. */
  readonly footPlant?: StudioVrmFullBodyIkFootPlant;
  /** Other enabled locked pins solved from the same immutable baseline as the primary drag. */
  readonly lockedTargets?: readonly StudioVrmFullBodyIkLockedTarget[];
  /** 지금 자세가 손·발을 끌기 시작한 자세인지. 함께 푸는 고정한 손·발에도 같이 쓴다. */
  readonly dragging?: boolean;
  readonly iterations?: number;
  readonly tolerance?: number;
}

export interface StudioVrmFullBodyIkConstraintResult {
  readonly effector: StudioVrmUserIkEffector;
  readonly targetWorld: Vec3;
  readonly effectiveTargetWorld: Vec3;
  /** Residual from the post-damping, post-hard-limit end-effector position. */
  readonly residual: number;
  readonly locked: boolean;
  readonly reachable: boolean;
  readonly clamped: boolean;
  readonly limited: boolean;
}

export interface StudioVrmFullBodyIkResult {
  readonly effector: StudioVrmUserIkEffector;
  readonly bones: PoseBoneMap;
  readonly yOffset: number;
  readonly translations: StudioVrmPoseTranslations;
  readonly requestedTargetWorld: Vec3;
  readonly effectiveTargetWorld: Vec3;
  /** 끌고 있는 손·발의 고정점에 함께 저장할 점. 몸이 따라 움직인 만큼을 더한 자리다. */
  readonly poleWorld: Vec3;
  readonly constraints: readonly StudioVrmFullBodyIkConstraintResult[];
  /** Includes the final simultaneous analytic chain pass, so a valid result is always at least 1. */
  readonly iterations: number;
  /**
   * Every post-limit residual is within the requested tolerance, except a primary that may stop short and
   * feet planted on the floor, which may hover by `FOOT_PLANT_TOLERANCE`.
   */
  readonly converged: boolean;
  /** Largest post-damping, post-hard-limit end-effector residual. */
  readonly maxResidual: number;
  readonly clamped: boolean;
  readonly limited: boolean;
  readonly translationLimited: boolean;
}

export interface StudioVrmFullBodyIkDependencies {
  readonly solveChain: typeof solveStudioVrmUserIk;
}

const DEFAULT_DEPENDENCIES: StudioVrmFullBodyIkDependencies = Object.freeze({
  solveChain: solveStudioVrmUserIk,
});

interface Constraint {
  readonly effector: StudioVrmUserIkEffector;
  readonly target: THREE.Vector3;
  readonly pole?: THREE.Vector3;
  readonly locked: boolean;
  /** 「양발 바닥 고정」이 붙인 발. 다리가 굽어도 바닥을 딛은 각도를 지킨다. */
  readonly planted: boolean;
  readonly start: THREE.Vector3;
  readonly end: THREE.Vector3;
  readonly maximumReach: number;
  readonly minimumReach: number;
}

function isFiniteVector(value: THREE.Vector3 | null | undefined): value is THREE.Vector3 {
  return Boolean(value)
    && Number.isFinite(value!.x)
    && Number.isFinite(value!.y)
    && Number.isFinite(value!.z)
    && Math.abs(value!.x) <= MAX_TARGET_COORDINATE
    && Math.abs(value!.y) <= MAX_TARGET_COORDINATE
    && Math.abs(value!.z) <= MAX_TARGET_COORDINATE;
}

function tuple(value: THREE.Vector3): Vec3 {
  return Object.freeze([
    Object.is(value.x, -0) ? 0 : value.x,
    Object.is(value.y, -0) ? 0 : value.y,
    Object.is(value.z, -0) ? 0 : value.z,
  ]) as Vec3;
}

function worldPosition(
  node: THREE.Object3D | null,
  out: THREE.Vector3 = _fullScratch.vec3[3]!,
): THREE.Vector3 | null {
  if (!node) return null;
  const value = node.getWorldPosition(out);
  return isFiniteVector(value) ? value : null;
}

function clampVectorLength(value: THREE.Vector3, maximum: number): boolean {
  const length = value.length();
  if (!Number.isFinite(length)) return true;
  if (length <= maximum) return false;
  value.multiplyScalar(maximum / length);
  return true;
}

function clampIterationStep(value: THREE.Vector3): THREE.Vector3 {
  clampVectorLength(value, MAX_ITERATION_STEP);
  return value;
}

function clampVectorComponents(value: THREE.Vector3, maximum: number): boolean {
  const x = THREE.MathUtils.clamp(value.x, -maximum, maximum);
  const y = THREE.MathUtils.clamp(value.y, -maximum, maximum);
  const z = THREE.MathUtils.clamp(value.z, -maximum, maximum);
  const changed = x !== value.x || y !== value.y || z !== value.z;
  value.set(x, y, z);
  return changed;
}

function outsideReachResidual(
  constraint: Constraint,
  influence: THREE.Vector3,
  out: THREE.Vector3 = _fullScratch.vec3[4]!,
): THREE.Vector3 {
  out.copy(constraint.target).sub(constraint.start).sub(influence);
  const distance = out.length();
  if (!Number.isFinite(distance) || distance <= LENGTH_EPSILON) return out.set(0, 0, 0);
  if (distance > constraint.maximumReach) {
    return out.multiplyScalar((distance - constraint.maximumReach) / distance);
  }
  if (distance < constraint.minimumReach) {
    return out.multiplyScalar((distance - constraint.minimumReach) / distance);
  }
  return out.set(0, 0, 0);
}

function createConstraint(
  source: StudioVrmUserIkSource,
  effector: StudioVrmUserIkEffector,
  target: THREE.Vector3,
  pole: THREE.Vector3 | undefined,
  locked: boolean,
  planted: boolean,
): Constraint | null {
  const chain = STUDIO_VRM_USER_IK_CHAINS[effector];
  const upper = source.humanoid.getNormalizedBoneNode(chain.upper);
  const lower = source.humanoid.getNormalizedBoneNode(chain.lower);
  const end = source.humanoid.getNormalizedBoneNode(chain.end);
  const startWorld = worldPosition(upper, _fullScratch.vec3[0]!);
  const middleWorld = worldPosition(lower, _fullScratch.vec3[1]!);
  const endWorld = worldPosition(end, _fullScratch.vec3[2]!);
  if (!startWorld || !middleWorld || !endWorld) return null;
  const upperLength = startWorld.distanceTo(middleWorld);
  const lowerLength = middleWorld.distanceTo(endWorld);
  if (
    !Number.isFinite(upperLength)
    || !Number.isFinite(lowerLength)
    || upperLength <= LENGTH_EPSILON
    || lowerLength <= LENGTH_EPSILON
  ) return null;
  return {
    effector,
    target: target.clone(),
    pole: pole?.clone(),
    locked,
    planted,
    start: startWorld.clone(),
    end: endWorld.clone(),
    maximumReach: Math.max(LENGTH_EPSILON, upperLength + lowerLength - 1e-7),
    minimumReach: Math.max(0, Math.abs(upperLength - lowerLength) + 1e-7),
  };
}

function buildConstraints(
  source: StudioVrmFullBodyIkSource,
  request: StudioVrmFullBodyIkRequest,
): Constraint[] | null {
  const requested = new Map<StudioVrmUserIkEffector, {
    target: THREE.Vector3;
    pole?: THREE.Vector3;
    locked: boolean;
    planted?: boolean;
  }>();
  for (const lockedTarget of request.lockedTargets ?? []) {
    if (requested.has(lockedTarget.effector)) return null;
    requested.set(lockedTarget.effector, {
      target: lockedTarget.targetWorld.clone(),
      pole: lockedTarget.poleWorld?.clone(),
      locked: true,
    });
  }
  const plant = request.footPlant;
  if (plant?.enabled) {
    if (!Number.isFinite(plant.floorHeight) || plant.floorHeight < -10 || plant.floorHeight > 10) {
      return null;
    }
    for (const effector of ["leftFoot", "rightFoot"] as const) {
      const node = source.humanoid.getNormalizedBoneNode(effector);
      const position = worldPosition(node);
      if (!position) return null;
      if (!requested.has(effector)) requested.set(effector, {
        target: new THREE.Vector3(position.x, plant.floorHeight + studioVrmSoleDrop(source, effector, position.y), position.z),
        locked: true,
        planted: true,
      });
    }
  }
  const primaryTarget = request.primary.targetWorld.clone();
  // 끌고 있는 발도 위에서 바닥 높이를 받아 두었다. 끈 만큼 옆으로만 옮긴다.
  const plantedPrimary = requested.get(request.primary.effector);
  if (plantedPrimary?.planted) primaryTarget.y = plantedPrimary.target.y;
  requested.set(request.primary.effector, {
    target: primaryTarget,
    pole: request.primary.poleWorld?.clone(),
    locked: false,
    planted: plantedPrimary?.planted,
  });

  const constraints: Constraint[] = [];
  for (const effector of EFFECTOR_ORDER) {
    const entry = requested.get(effector);
    if (!entry) continue;
    const constraint = createConstraint(
      source,
      effector,
      entry.target,
      entry.pole,
      entry.locked,
      entry.planted === true,
    );
    if (!constraint) return null;
    constraints.push(constraint);
  }
  return constraints;
}

/** 팔다리가 `before`에서 `after`로 움직인 뒤에도 손바닥 · 발바닥이 향한 쪽을 지키는 손목 · 발목 회전. 모두 XYZ다. */
export function keepStudioVrmLimbEndFacing(before: PoseBoneMap, after: PoseBoneMap, effector: StudioVrmUserIkEffector): Vec3 {
  const chain = STUDIO_VRM_USER_IK_CHAINS[effector];
  const turnOf = (bones: PoseBoneMap, bone: VRMHumanBoneName) => {
    const [x, y, z] = bones[bone]?.rotation ?? [0, 0, 0];
    return new THREE.Quaternion().setFromEuler(new THREE.Euler(x, y, z, "XYZ"));
  };
  const facing = turnOf(before, chain.upper).multiply(turnOf(before, chain.lower)).multiply(turnOf(before, chain.end));
  const lower = turnOf(after, chain.upper).multiply(turnOf(after, chain.lower));
  const { x, y, z } = new THREE.Euler().setFromQuaternion(lower.invert().multiply(facing), "XYZ");
  return [x, y, z];
}

function localVectorToWorld(
  root: THREE.Object3D,
  value: THREE.Vector3,
  out: THREE.Vector3 = _fullScratch.vec3[2]!,
): THREE.Vector3 | null {
  const origin = _fullScratch.vec3[0]!.set(0, 0, 0).applyMatrix4(root.matrixWorld);
  out.copy(value).applyMatrix4(root.matrixWorld).sub(origin);
  return isFiniteVector(out) ? out : null;
}

function worldVectorToLocal(
  root: THREE.Object3D,
  value: THREE.Vector3,
  out: THREE.Vector3 = _fullScratch.vec3[2]!,
): THREE.Vector3 | null {
  const inverse = _fullScratch.mat4[0]!.copy(root.matrixWorld).invert();
  const origin = _fullScratch.vec3[0]!.set(0, 0, 0).applyMatrix4(inverse);
  out.copy(value).applyMatrix4(inverse).sub(origin);
  return isFiniteVector(out) ? out : null;
}

function parentLocalVectorToWorld(
  root: THREE.Object3D,
  value: THREE.Vector3,
  out: THREE.Vector3 = _fullScratch.vec3[2]!,
): THREE.Vector3 | null {
  const parent = root.parent;
  if (!parent) return isFiniteVector(value) ? out.copy(value) : null;
  return localVectorToWorld(parent, value, out);
}

function worldVectorToParentLocal(
  root: THREE.Object3D,
  value: THREE.Vector3,
  out: THREE.Vector3 = _fullScratch.vec3[2]!,
): THREE.Vector3 | null {
  const parent = root.parent;
  if (!parent) return isFiniteVector(value) ? out.copy(value) : null;
  return worldVectorToLocal(parent, value, out);
}

function influenceFor(
  constraint: Constraint,
  root: THREE.Vector3,
  hips: THREE.Vector3,
  spine: THREE.Vector3,
  out: THREE.Vector3 = _fullScratch.vec3[3]!,
): THREE.Vector3 {
  out.copy(root).add(hips);
  if (STUDIO_VRM_USER_IK_CHAINS[constraint.effector].kind === "hand") out.add(spine);
  return out;
}

function maxConstraintResidual(
  constraints: readonly Constraint[],
  root: THREE.Vector3,
  hips: THREE.Vector3,
  spine: THREE.Vector3,
): number {
  let maximum = 0;
  for (const constraint of constraints) {
    const influence = influenceFor(constraint, root, hips, spine, _fullScratch.vec3[3]!);
    maximum = Math.max(
      maximum,
      outsideReachResidual(constraint, influence, _fullScratch.vec3[4]!).length(),
    );
  }
  return maximum;
}

/**
 * Deterministic bounded multi-chain solve for one active hand/foot plus both planted feet.
 *
 * Each fixed iteration distributes common reach error into root and hips, then distributes the
 * remaining upper-body error into spine. The final pass analytically solves every distinct
 * two-bone chain from the same immutable baseline and merges only its owned upper/lower rotations.
 * No Three object is mutated; callers may preview the returned pose and commit it once on release.
 */
export function solveStudioVrmFullBodyIk(
  source: StudioVrmFullBodyIkSource,
  request: StudioVrmFullBodyIkRequest,
  dependencies: StudioVrmFullBodyIkDependencies = DEFAULT_DEPENDENCIES,
): StudioVrmFullBodyIkResult | null {
  const profile = request.jointProfile === undefined
    ? normalizeStudioVrmRigProfile("neutral")
    : normalizeStudioVrmRigProfile(request.jointProfile);
  const baseTranslations = normalizeStudioVrmPoseTranslations(
    request.baseTranslations ?? EMPTY_STUDIO_VRM_POSE_TRANSLATIONS,
  );
  const iterations = request.iterations ?? DEFAULT_ITERATIONS;
  const tolerance = request.tolerance ?? STUDIO_VRM_FULL_BODY_IK_TOLERANCE;
  if (
    !profile
    || !baseTranslations
    || !isFiniteVector(request.primary.targetWorld)
    || (request.primary.poleWorld !== undefined && !isFiniteVector(request.primary.poleWorld))
    || typeof request.fullBodyIk !== "boolean"
    || !Number.isInteger(iterations)
    || iterations < MIN_ITERATIONS
    || iterations > MAX_ITERATIONS
    || !Number.isFinite(tolerance)
    || tolerance <= 0
    || tolerance > MAX_TOLERANCE
  ) return null;
  const lockedTargets = request.lockedTargets ?? [];
  if (
    lockedTargets.length > EFFECTOR_ORDER.length - 1
    || new Set(lockedTargets.map((constraint) => constraint.effector)).size !== lockedTargets.length
    || lockedTargets.some((constraint) => (
      constraint.effector === request.primary.effector
      || !EFFECTOR_ORDER.includes(constraint.effector)
      || !isFiniteVector(constraint.targetWorld)
      || (constraint.poleWorld !== undefined && !isFiniteVector(constraint.poleWorld))
    ))
  ) return null;

  try {
    source.scene.updateMatrixWorld(true);
    const baked = bakeStudioVrmRuntimePose(source);
    if (!baked || !Number.isFinite(baked.yOffset)) return null;
    const constraints = buildConstraints(source, request);
    if (!constraints || constraints.length === 0 || constraints.length > EFFECTOR_ORDER.length) {
      return null;
    }

    const rootWorld = new THREE.Vector3();
    const hipsWorld = new THREE.Vector3();
    const spineWorld = new THREE.Vector3();
    let translationLimited = false;
    let iterationsUsed = 1;

    if (request.fullBodyIk) {
      for (let iteration = 0; iteration < iterations; iteration += 1) {
        iterationsUsed = iteration + 1;
        const common = _fullScratch.vec3[0]!.set(0, 0, 0);
        for (const constraint of constraints) {
          const influence = influenceFor(
            constraint,
            rootWorld,
            hipsWorld,
            spineWorld,
            _fullScratch.vec3[3]!,
          );
          const outside = outsideReachResidual(constraint, influence, _fullScratch.vec3[4]!);
          common.add(outside);
          if (constraint.locked) {
            // A small contact term shares floor/lock correction with the torso even while a leg can
            // still reach. This converges smoothly without making the root chase either foot alone.
            common.x += (constraint.target.x - constraint.end.x - influence.x) * 0.12;
            common.y += (constraint.target.y - constraint.end.y - influence.y) * 0.12;
            common.z += (constraint.target.z - constraint.end.z - influence.z) * 0.12;
          }
        }
        common.divideScalar(constraints.length);
        // The mean is only the shared root/hips step direction. Opposing foot-contact and hand
        // errors can cancel to zero even though an individual hand still needs a spine pass.
        if (common.length() > tolerance) {
          const step = _fullScratch.vec3[2]!;
          rootWorld.add(clampIterationStep(step.copy(common).multiplyScalar(0.2)));
          hipsWorld.add(clampIterationStep(
            step.copy(common).multiplyScalar(0.55 * profile.hipsWeight),
          ));
          translationLimited = clampVectorLength(rootWorld, MAX_ROOT_CORRECTION)
            || translationLimited;
          translationLimited = clampVectorLength(hipsWorld, MAX_HIPS_CORRECTION)
            || translationLimited;
        }

        const handError = _fullScratch.vec3[1]!.set(0, 0, 0);
        let handCount = 0;
        for (const constraint of constraints) {
          if (STUDIO_VRM_USER_IK_CHAINS[constraint.effector].kind !== "hand") continue;
          const influence = influenceFor(
            constraint,
            rootWorld,
            hipsWorld,
            spineWorld,
            _fullScratch.vec3[3]!,
          );
          handError.add(outsideReachResidual(constraint, influence, _fullScratch.vec3[4]!));
          handCount += 1;
        }
        if (handCount > 0) {
          handError.divideScalar(handCount);
          if (handError.length() > tolerance) {
            const spineStep = clampIterationStep(
              _fullScratch.vec3[2]!.copy(handError).multiplyScalar(0.85 * profile.spineWeight),
            );
            spineWorld.add(spineStep);
            translationLimited = clampVectorLength(spineWorld, MAX_SPINE_CORRECTION)
              || translationLimited;
          }
        }
        // Only individual residuals decide convergence; averaged step vectors are never a
        // termination criterion because they can cancel geometrically.
        if (maxConstraintResidual(constraints, rootWorld, hipsWorld, spineWorld) <= tolerance) {
          break;
        }
      }
    }

    const rootLocalDelta = worldVectorToParentLocal(
      source.scene,
      rootWorld,
      _fullScratch.vec3[1]!,
    );
    if (!rootLocalDelta) return null;
    const rootDeltaY = rootLocalDelta.y;
    const nextRoot = _fullScratch.vec3[2]!.set(
      baseTranslations.root[0] + rootLocalDelta.x,
      0,
      baseTranslations.root[2] + rootLocalDelta.z,
    );
    const unclampedRootX = nextRoot.x;
    const unclampedRootZ = nextRoot.z;
    nextRoot.x = THREE.MathUtils.clamp(
      nextRoot.x,
      -STUDIO_VRM_ROOT_TRANSLATION_LIMIT,
      STUDIO_VRM_ROOT_TRANSLATION_LIMIT,
    );
    nextRoot.z = THREE.MathUtils.clamp(
      nextRoot.z,
      -STUDIO_VRM_ROOT_TRANSLATION_LIMIT,
      STUDIO_VRM_ROOT_TRANSLATION_LIMIT,
    );
    if (
      Math.abs(nextRoot.x - unclampedRootX) > LENGTH_EPSILON
      || Math.abs(nextRoot.z - unclampedRootZ) > LENGTH_EPSILON
    ) {
      translationLimited = true;
    }
    const yOffset = THREE.MathUtils.clamp(
      baked.yOffset + rootDeltaY,
      -STUDIO_VRM_ROOT_TRANSLATION_LIMIT,
      STUDIO_VRM_ROOT_TRANSLATION_LIMIT,
    );
    if (Math.abs(yOffset - (baked.yOffset + rootDeltaY)) > LENGTH_EPSILON) {
      translationLimited = true;
    }
    const rootTuple = tuple(nextRoot);
    const actualRootLocal = _fullScratch.vec3[1]!.set(
      nextRoot.x - baseTranslations.root[0],
      yOffset - baked.yOffset,
      nextRoot.z - baseTranslations.root[2],
    );
    const actualRootWorldRef = parentLocalVectorToWorld(
      source.scene,
      actualRootLocal,
      _fullScratch.vec3[2]!,
    );
    if (!actualRootWorldRef) return null;
    const actualRootWorld = rootWorld.copy(actualRootWorldRef);

    const hipsLocalDelta = worldVectorToLocal(source.scene, hipsWorld, _fullScratch.vec3[1]!);
    if (!hipsLocalDelta) return null;
    const nextHips = _fullScratch.vec3[2]!.set(
      baseTranslations.hips[0] + hipsLocalDelta.x,
      baseTranslations.hips[1] + hipsLocalDelta.y,
      baseTranslations.hips[2] + hipsLocalDelta.z,
    );
    translationLimited = clampVectorComponents(
      nextHips,
      STUDIO_VRM_HIPS_TRANSLATION_LIMIT,
    ) || translationLimited;
    const hipsTuple = tuple(nextHips);
    const actualHipsLocal = _fullScratch.vec3[1]!.set(
      nextHips.x - baseTranslations.hips[0],
      nextHips.y - baseTranslations.hips[1],
      nextHips.z - baseTranslations.hips[2],
    );
    const actualHipsWorldRef = localVectorToWorld(
      source.scene,
      actualHipsLocal,
      _fullScratch.vec3[2]!,
    );
    if (!actualHipsWorldRef) return null;
    const actualHipsWorld = hipsWorld.copy(actualHipsWorldRef);

    const spineLocalDelta = worldVectorToLocal(source.scene, spineWorld, _fullScratch.vec3[1]!);
    if (!spineLocalDelta) return null;
    const nextSpine = _fullScratch.vec3[2]!.set(
      baseTranslations.spine[0] + spineLocalDelta.x,
      baseTranslations.spine[1] + spineLocalDelta.y,
      baseTranslations.spine[2] + spineLocalDelta.z,
    );
    translationLimited = clampVectorComponents(
      nextSpine,
      STUDIO_VRM_SPINE_TRANSLATION_LIMIT,
    ) || translationLimited;
    const spineTuple = tuple(nextSpine);
    const actualSpineLocal = _fullScratch.vec3[1]!.set(
      nextSpine.x - baseTranslations.spine[0],
      nextSpine.y - baseTranslations.spine[1],
      nextSpine.z - baseTranslations.spine[2],
    );
    const actualSpineWorldRef = localVectorToWorld(
      source.scene,
      actualSpineLocal,
      _fullScratch.vec3[2]!,
    );
    if (!actualSpineWorldRef) return null;
    const actualSpineWorld = spineWorld.copy(actualSpineWorldRef);

    const translations: StudioVrmPoseTranslations = Object.freeze({
      version: 1,
      root: rootTuple,
      hips: hipsTuple,
      spine: spineTuple,
    });
    let bones: PoseBoneMap = { ...baked.bones };
    const constraintResults: StudioVrmFullBodyIkConstraintResult[] = [];
    let primaryPole: Vec3 | null = null;
    for (const constraint of constraints) {
      const influence = influenceFor(
        constraint,
        actualRootWorld,
        actualHipsWorld,
        actualSpineWorld,
        _fullScratch.vec3[3]!,
      );
      const adjustedTarget = _fullScratch.vec3[0]!.copy(constraint.target).sub(influence);
      const adjustedPole = constraint.pole
        ? _fullScratch.vec3[1]!.copy(constraint.pole).sub(influence)
        : undefined;
      const solved = dependencies.solveChain(source, {
        effector: constraint.effector,
        targetWorld: adjustedTarget,
        // Target and pole share the same world-coordinate contract. The chain is solved against the
        // untranslated baseline graph, so both points must remove the allocated body influence.
        poleWorld: adjustedPole,
        jointProfile: profile,
        fullBodyIk: false,
        footPlant: false,
        dragging: request.dragging,
      });
      if (!solved) return null;
      const chain = STUDIO_VRM_USER_IK_CHAINS[constraint.effector];
      bones = {
        ...bones,
        [chain.upper]: solved.bones[chain.upper],
        [chain.lower]: solved.bones[chain.lower],
      };
      if (constraint.planted) bones[chain.end] = { rotation: keepStudioVrmLimbEndFacing(baked.bones, bones, constraint.effector) };
      const effectiveTarget = _fullScratch.vec3[2]!.set(...solved.effectiveTargetWorld).add(influence);
      const residual = effectiveTarget.distanceTo(constraint.target);
      if (!Number.isFinite(residual)) return null;
      constraintResults.push(Object.freeze({
        effector: constraint.effector,
        targetWorld: tuple(constraint.target),
        effectiveTargetWorld: tuple(effectiveTarget),
        residual,
        locked: constraint.locked,
        reachable: solved.reachable,
        clamped: solved.clamped,
        limited: solved.limited,
      }));
      if (constraint.effector === request.primary.effector) {
        primaryPole = tuple(new THREE.Vector3(...solved.poleWorld).add(influence));
      }
    }
    if (!primaryPole) return null;
    const primaryConstraint = constraintResults.find(
      (constraint) => constraint.effector === request.primary.effector,
    );
    if (!primaryConstraint) return null;
    const maxResidual = constraintResults.reduce(
      (maximum, constraint) => Math.max(maximum, constraint.residual),
      0,
    );
    return Object.freeze({
      effector: request.primary.effector,
      bones,
      yOffset,
      translations,
      requestedTargetWorld: primaryConstraint.targetWorld,
      effectiveTargetWorld: primaryConstraint.effectiveTargetWorld,
      poleWorld: primaryPole,
      constraints: Object.freeze(constraintResults),
      iterations: iterationsUsed,
      converged: constraintResults.every((constraint, index) => (
        constraint.residual <= (constraints[index]!.planted ? FOOT_PLANT_TOLERANCE : tolerance)
        || (request.primary.mayStopShort === true && constraint === primaryConstraint)
      )),
      maxResidual,
      clamped: translationLimited || constraintResults.some((constraint) => constraint.clamped),
      limited: translationLimited || constraintResults.some((constraint) => constraint.limited),
      translationLimited,
    });
  } catch {
    return null;
  }
}
