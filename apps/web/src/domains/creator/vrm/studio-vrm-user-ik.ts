import * as THREE from "three";

import { solveStudioVrmFloorContact } from "./studio-vrm-contact-solver";
import {
  STUDIO_VRM_DEFAULT_SOFT_LIMIT_STRENGTH,
  dampStudioVrmJointFold,
  dampStudioVrmJointRotation,
} from "./studio-vrm-joint-limits";
import {
  aimStudioVrmLowerLimb,
  carryStudioVrmLimbBend,
  easeStudioVrmArmTwist,
  measureStudioVrmLimbFold,
  studioVrmLimbFoldForReach,
  studioVrmLimbReachForFold,
} from "./studio-vrm-limb-bend";
import {
  bakeStudioVrmRuntimePose,
  limitStudioVrmControlQuaternion,
} from "./studio-vrm-pose-bake";
import { STUDIO_VRM_MATH_SCRATCH_LANES } from "./studio-vrm-math-scratch-pool";
import { solveTwoBoneTarget } from "./studio-vrm-prop-ik";
import {
  STUDIO_VRM_RIG_PROFILES,
  dampStudioVrmJointRotationForProfile,
  normalizeStudioVrmRigProfile,
} from "./studio-vrm-rig-profile";
import { vrmBonesFaceBack } from "./vrm-forward-axis-normalizer";

import type { TwoBoneTargetSolution } from "../workspace/rig-two-bone-ik";
import type { StudioVrmFloorContactResult } from "./studio-vrm-contact-solver";
import type { StudioVrmJointLimitContext, StudioVrmJointRotation } from "./studio-vrm-joint-limits";
import type {
  StudioVrmBakedRuntimePose,
  StudioVrmRuntimePoseSource,
} from "./studio-vrm-pose-bake";
import type { PoseBoneMap, Vec3 } from "./studio-vrm-poser-utils";
import type {
  StudioVrmRigProfile,
  StudioVrmRigProfileInput,
} from "./studio-vrm-rig-profile";
import type { VRMHumanBoneName } from "@pixiv/three-vrm";

const VECTOR_EPSILON = 1e-12;
/** 가슴에서 볼 때 위팔이 수평에서 9° 아래보다 위로 들렸으면 든 팔로 본다. 얼굴에 댄 손을 머리 뒤로 끌 때는 비틀어도 낫지 않는다. */
const RAISED_ARM = -0.15;
const FOLD_EPSILON = 1e-9;
const MATRIX_DETERMINANT_EPSILON = 1e-12;
const MIN_FLOOR_HEIGHT = -10;
const MAX_FLOOR_HEIGHT = 10;
const _userScratch = STUDIO_VRM_MATH_SCRATCH_LANES.userIk;

/** Bounds ancestor walks performed synchronously during pointer-driven IK previews. */
export const STUDIO_VRM_IK_MAX_CHAIN_NODES = 128;

export type StudioVrmUserIkEffector =
  | "leftHand"
  | "rightHand"
  | "leftFoot"
  | "rightFoot";

export interface StudioVrmUserIkChain {
  readonly effector: StudioVrmUserIkEffector;
  readonly kind: "hand" | "foot";
  /** The shoulder is preserved in the baked arm pose, but the analytic solve starts at upper. */
  readonly proximal?: VRMHumanBoneName;
  readonly upper: VRMHumanBoneName;
  readonly lower: VRMHumanBoneName;
  readonly end: VRMHumanBoneName;
}

function armChain(side: "left" | "right"): StudioVrmUserIkChain {
  return Object.freeze({
    effector: `${side}Hand`,
    kind: "hand",
    proximal: `${side}Shoulder`,
    upper: `${side}UpperArm`,
    lower: `${side}LowerArm`,
    end: `${side}Hand`,
  } as const);
}

function legChain(side: "left" | "right"): StudioVrmUserIkChain {
  return Object.freeze({
    effector: `${side}Foot`,
    kind: "foot",
    proximal: undefined,
    upper: `${side}UpperLeg`,
    lower: `${side}LowerLeg`,
    end: `${side}Foot`,
  } as const);
}

/** Normalized-humanoid chains supported by direct hand/foot target handles. */
export const STUDIO_VRM_USER_IK_CHAINS: Readonly<
  Record<StudioVrmUserIkEffector, StudioVrmUserIkChain>
> = Object.freeze({
  leftHand: armChain("left"),
  rightHand: armChain("right"),
  leftFoot: legChain("left"),
  rightFoot: legChain("right"),
});

/**
 * Deliberately structural rather than `VRM`: unit tests and alternate runtimes only need a
 * normalized humanoid lookup and a Three scene root.
 */
export interface StudioVrmUserIkSource extends StudioVrmRuntimePoseSource {
  humanoid: {
    getNormalizedBoneNode(name: VRMHumanBoneName): THREE.Object3D | null;
  };
  scene: THREE.Object3D;
}

export interface StudioVrmUserIkRequest {
  readonly effector: StudioVrmUserIkEffector;
  /** End-effector target in Three world coordinates. The vector is never mutated. */
  readonly targetWorld: THREE.Vector3;
  /** 팔꿈치·무릎이 바라볼 점. 없으면 시작 자세의 굽힌 방향을 팔다리에 붙여 함께 옮긴다. */
  readonly poleWorld?: THREE.Vector3;
  /** Progressive resistance outside the soft range; hard limits are always enforced. */
  readonly softLimitStrength?: number;
  /** Versioned, non-medical drawing profile. Cannot be combined with `softLimitStrength`. */
  readonly jointProfile?: StudioVrmRigProfileInput;
  /** Shares vertical foot correction with the authored character root when foot planting is on. */
  readonly fullBodyIk?: boolean;
  /** Projects a foot effector to the horizontal floor and invokes static contact correction. */
  readonly footPlant?: boolean;
  /** Horizontal contact plane in Three world coordinates. */
  readonly floorHeight?: number;
  /** Trusted drag-start bake reused across coalesced previews to avoid rebaking every VRM bone. */
  readonly bakedPose?: StudioVrmBakedRuntimePose;
  /** 지금 자세가 손·발을 끌기 시작한 자세인지. 이미 저항 구간에 들어가 있던 관절은 끝 한계까지 막힘없이 움직인다. */
  readonly dragging?: boolean;
}

export interface StudioVrmUserIkDependencies {
  readonly solveTarget: (
    start: THREE.Vector3,
    middle: THREE.Vector3,
    end: THREE.Vector3,
    target: THREE.Vector3,
    pole?: THREE.Vector3,
  ) => TwoBoneTargetSolution | null;
  readonly bakeRuntimePose: (
    source: StudioVrmRuntimePoseSource,
    bones?: readonly VRMHumanBoneName[],
  ) => StudioVrmBakedRuntimePose | null;
  readonly dampJointRotation: (
    boneName: unknown,
    rotation: unknown,
    strength?: unknown,
    context?: StudioVrmJointLimitContext,
  ) => StudioVrmJointRotation;
  readonly dampProfiledJointRotation?: (
    boneName: unknown,
    rotation: unknown,
    profile: StudioVrmRigProfileInput,
    context?: StudioVrmJointLimitContext,
  ) => StudioVrmJointRotation | null;
  readonly solveFloorContact?: typeof solveStudioVrmFloorContact;
}

const DEFAULT_DEPENDENCIES: StudioVrmUserIkDependencies = Object.freeze({
  solveTarget: solveTwoBoneTarget,
  bakeRuntimePose: bakeStudioVrmRuntimePose,
  dampJointRotation: dampStudioVrmJointRotation,
  dampProfiledJointRotation: dampStudioVrmJointRotationForProfile,
  solveFloorContact: solveStudioVrmFloorContact,
});

export interface StudioVrmUserIkFloorContact {
  readonly floorHeight: number;
  /** Persistable vertical root correction actually applied by this solve. */
  readonly hipsTranslation: Vec3;
  /** Remaining active-leg translation after the applied root correction. */
  readonly residualLegIkTranslation: Vec3;
  readonly contactClamped: boolean;
}

export interface StudioVrmUserIkResult {
  readonly effector: StudioVrmUserIkEffector;
  readonly chain: StudioVrmUserIkChain;
  /** Full rotation-only runtime bake with the two IK joint rotations overlaid. */
  readonly bones: PoseBoneMap;
  readonly yOffset: number;
  readonly requestedTargetWorld: Vec3;
  readonly effectiveTargetWorld: Vec3;
  readonly solvedMiddleWorld: Vec3;
  readonly poleDirectionWorld: Vec3;
  /** 고정점에 함께 저장할 점. 이 점을 `poleWorld`로 주고 다시 풀면 같은 자세가 나온다. */
  readonly poleWorld: Vec3;
  readonly reachable: boolean;
  readonly clamped: boolean;
  /** True when soft damping or a hard joint boundary changed either analytic rotation. */
  readonly limited: boolean;
  /** Present only for a foot solve with floor planting enabled. */
  readonly floorContact?: StudioVrmUserIkFloorContact;
}

interface ResolvedChain {
  readonly proximal?: THREE.Object3D;
  readonly upper: THREE.Object3D;
  readonly lower: THREE.Object3D;
  readonly end: THREE.Object3D;
}

function isFiniteVector(value: THREE.Vector3 | null | undefined): value is THREE.Vector3 {
  return Boolean(value)
    && Number.isFinite(value!.x)
    && Number.isFinite(value!.y)
    && Number.isFinite(value!.z);
}

function isFiniteQuaternion(
  value: THREE.Quaternion | null | undefined,
): value is THREE.Quaternion {
  return Boolean(value)
    && Number.isFinite(value!.x)
    && Number.isFinite(value!.y)
    && Number.isFinite(value!.z)
    && Number.isFinite(value!.w)
    && value!.lengthSq() > VECTOR_EPSILON;
}

function normalizedDirection(
  from: THREE.Vector3,
  to: THREE.Vector3,
  out: THREE.Vector3 = _userScratch.vec3[3]!,
): THREE.Vector3 | null {
  out.copy(to).sub(from);
  if (!isFiniteVector(out) || out.lengthSq() <= VECTOR_EPSILON) return null;
  out.normalize();
  return isFiniteVector(out) ? out : null;
}

function readWorldPosition(
  node: THREE.Object3D,
  out: THREE.Vector3 = _userScratch.vec3[3]!,
): THREE.Vector3 | null {
  const value = node.getWorldPosition(out);
  return isFiniteVector(value) ? value : null;
}

function isDescendantOf(node: THREE.Object3D, ancestor: THREE.Object3D): boolean {
  let cursor: THREE.Object3D | null = node.parent;
  let visited = 0;
  while (cursor && visited < STUDIO_VRM_IK_MAX_CHAIN_NODES) {
    if (cursor === ancestor) return true;
    cursor = cursor.parent;
    visited += 1;
  }
  return false;
}

/** Rejects detached or pathologically deep imported hierarchies before Three walks their parents. */
export function isStudioVrmIkNodeWithinScene(
  scene: THREE.Object3D,
  node: THREE.Object3D | null,
): node is THREE.Object3D {
  return Boolean(node) && node !== scene && isDescendantOf(node!, scene);
}

function isFiniteMatrix(value: THREE.Matrix4): boolean {
  return value.elements.every(Number.isFinite);
}

function invertMatrix(
  value: THREE.Matrix4,
  out: THREE.Matrix4 = _userScratch.mat4[0]!,
): THREE.Matrix4 | null {
  const determinant = value.determinant();
  if (!Number.isFinite(determinant) || Math.abs(determinant) <= MATRIX_DETERMINANT_EPSILON) {
    return null;
  }
  out.copy(value).invert();
  return isFiniteMatrix(out) ? out : null;
}

function transformPoint(
  matrix: THREE.Matrix4,
  value: THREE.Vector3,
  out: THREE.Vector3 = _userScratch.vec3[3]!,
): THREE.Vector3 | null {
  out.copy(value).applyMatrix4(matrix);
  return isFiniteVector(out) ? out : null;
}

function transformDirection(
  matrix: THREE.Matrix4,
  value: THREE.Vector3,
): THREE.Vector3 | null {
  const origin = _userScratch.vec3[0]!.set(0, 0, 0).applyMatrix4(matrix);
  const endpoint = _userScratch.vec3[1]!.copy(value).applyMatrix4(matrix);
  return normalizedDirection(origin, endpoint, _userScratch.vec3[2]!);
}

function readSceneSpaceQuaternion(
  scene: THREE.Object3D,
  sceneWorldInverse: THREE.Matrix4,
  node: THREE.Object3D | null,
  out: THREE.Quaternion,
): THREE.Quaternion | null {
  if (!node || node === scene) return out.identity();
  if (!isDescendantOf(node, scene)) return null;
  const relative = _userScratch.mat4[1]!.copy(sceneWorldInverse).multiply(node.matrixWorld);
  if (!isFiniteMatrix(relative)) return null;
  const position = _userScratch.vec3[0]!;
  const scale = _userScratch.vec3[1]!;
  relative.decompose(position, out, scale);
  return isFiniteVector(position) && isFiniteVector(scale) && isFiniteQuaternion(out)
    ? out.normalize()
    : null;
}

function composeLocalMatrix(
  node: THREE.Object3D,
  rotation?: StudioVrmJointRotation,
): THREE.Matrix4 | null {
  if (
    !isFiniteVector(node.position)
    || !isFiniteVector(node.scale)
    || !isFiniteQuaternion(node.quaternion)
  ) return null;
  const quat = rotation
    ? _userScratch.quat[0]!.setFromEuler(_userScratch.euler[0]!.set(rotation[0], rotation[1], rotation[2], "XYZ"))
    : _userScratch.quat[0]!.copy(node.quaternion);
  if (!isFiniteQuaternion(quat)) return null;
  const matrix = _userScratch.mat4[2]!.compose(node.position, quat.normalize(), node.scale);
  return isFiniteMatrix(matrix) ? matrix : null;
}

function composeSceneWorldMatrix(scene: THREE.Object3D, yOffset: number): THREE.Matrix4 | null {
  if (
    !Number.isFinite(yOffset)
    || !isFiniteVector(scene.position)
    || !isFiniteVector(scene.scale)
    || !isFiniteQuaternion(scene.quaternion)
  ) return null;
  const position = _userScratch.vec3[0]!.copy(scene.position);
  position.y = yOffset;
  const local = _userScratch.mat4[1]!.compose(position, scene.quaternion, scene.scale);
  if (scene.parent) local.premultiply(scene.parent.matrixWorld);
  return isFiniteMatrix(local) ? local : null;
}

function virtualNodeWorldPosition(
  scene: THREE.Object3D,
  node: THREE.Object3D,
  rotations: ReadonlyMap<THREE.Object3D, StudioVrmJointRotation>,
  yOffset: number,
  out: THREE.Vector3 = _userScratch.vec3[2]!,
): THREE.Vector3 | null {
  const path: THREE.Object3D[] = [];
  let cursor: THREE.Object3D | null = node;
  while (cursor && cursor !== scene) {
    path.push(cursor);
    cursor = cursor.parent;
  }
  if (cursor !== scene) return null;
  const world = composeSceneWorldMatrix(scene, yOffset);
  if (!world) return null;
  for (let index = path.length - 1; index >= 0; index -= 1) {
    const entry = path[index];
    if (!entry) return null;
    const local = composeLocalMatrix(entry, rotations.get(entry));
    if (!local) return null;
    world.multiply(local);
  }
  const position = out.setFromMatrixPosition(world);
  return isFiniteVector(position) ? position : null;
}

function resolveChain(
  source: StudioVrmUserIkSource,
  chain: StudioVrmUserIkChain,
): ResolvedChain | null {
  const lookup = source.humanoid.getNormalizedBoneNode.bind(source.humanoid);
  const proximal = chain.proximal ? lookup(chain.proximal) ?? undefined : undefined;
  const upper = lookup(chain.upper);
  const lower = lookup(chain.lower);
  const end = lookup(chain.end);
  if (!upper || !lower || !end || (chain.proximal && !proximal)) return null;
  if (!isStudioVrmIkNodeWithinScene(source.scene, end)) return null;
  if (proximal && !isStudioVrmIkNodeWithinScene(source.scene, proximal)) return null;
  if (!isDescendantOf(lower, upper) || !isDescendantOf(end, lower)) return null;
  if (proximal && !isDescendantOf(upper, proximal)) return null;
  return { proximal, upper, lower, end };
}

/** `space`의 회전을 `parentSpace`에 매달린 뼈의 회전으로 바꾼다. */
function localRotation(parentSpace: THREE.Quaternion, space: THREE.Quaternion): THREE.Quaternion {
  return parentSpace.clone().invert().multiply(space).normalize();
}

function rotationFromQuaternion(value: THREE.Quaternion): StudioVrmJointRotation | null {
  if (!isFiniteQuaternion(value)) return null;
  const euler = _userScratch.euler[0]!.setFromQuaternion(value, "XYZ");
  const rotation: StudioVrmJointRotation = [euler.x, euler.y, euler.z];
  return rotation.every(Number.isFinite) ? rotation : null;
}

function tuple(value: THREE.Vector3): Vec3 {
  return Object.freeze([value.x, value.y, value.z]) as Vec3;
}

function canonicalSoftLimitStrength(value: number | undefined): number | null {
  if (value === undefined) return STUDIO_VRM_DEFAULT_SOFT_LIMIT_STRENGTH;
  if (!Number.isFinite(value)) return null;
  return THREE.MathUtils.clamp(value, 0, 1);
}

interface PreparedFloorContact {
  readonly target: THREE.Vector3;
  readonly yOffset: number;
  readonly result: StudioVrmUserIkFloorContact;
}

function prepareFloorContact(
  source: StudioVrmUserIkSource,
  request: StudioVrmUserIkRequest,
  endWorld: THREE.Vector3,
  bakedYOffset: number,
  profile: StudioVrmRigProfile | null,
  solveFloorContact: typeof solveStudioVrmFloorContact,
  outTarget: THREE.Vector3 = _userScratch.vec3[2]!,
): PreparedFloorContact | null {
  const floorHeight = request.floorHeight ?? 0;
  if (
    !Number.isFinite(floorHeight)
    || floorHeight < MIN_FLOOR_HEIGHT
    || floorHeight > MAX_FLOOR_HEIGHT
  ) return null;
  const hips = source.humanoid.getNormalizedBoneNode("hips");
  const leftFoot = source.humanoid.getNormalizedBoneNode("leftFoot");
  const rightFoot = source.humanoid.getNormalizedBoneNode("rightFoot");
  if (!hips || !leftFoot || !rightFoot) return null;
  const hipsWorld = readWorldPosition(hips, _userScratch.vec3[0]!);
  const leftFootWorld = readWorldPosition(leftFoot, _userScratch.vec3[1]!);
  const rightFootWorld = readWorldPosition(rightFoot, _userScratch.vec3[2]!);
  if (!hipsWorld || !leftFootWorld || !rightFootWorld) return null;

  const contact: StudioVrmFloorContactResult | null = solveFloorContact({
    floorHeight,
    hipsWorld: tuple(hipsWorld),
    leftFoot: { positionWorld: tuple(leftFootWorld), planted: true },
    rightFoot: { positionWorld: tuple(rightFootWorld), planted: true },
  });
  if (!contact) return null;
  const activeFoot = request.effector === "leftFoot" ? contact.leftFoot : contact.rightFoot;
  const hipsWeight = profile?.hipsWeight ?? STUDIO_VRM_RIG_PROFILES.neutral.hipsWeight;
  const appliedHipsY = request.fullBodyIk === true
    ? contact.hipsTranslation[1] * hipsWeight
    : 0;
  if (!Number.isFinite(appliedHipsY)) return null;

  // Recompose the floor target from the contact solver's residual, then subtract the persistable
  // root translation so the existing rotation-only two-bone solve lands there after yOffset moves.
  const contactTargetY = activeFoot.movedWithHipsWorld[1]
    + activeFoot.residualIkTranslation[1];
  const target = outTarget.set(
    request.targetWorld.x,
    contactTargetY - appliedHipsY,
    request.targetWorld.z,
  );
  const residualLegIkTranslation = Object.freeze([
    request.targetWorld.x - endWorld.x,
    contactTargetY - (endWorld.y + appliedHipsY),
    request.targetWorld.z - endWorld.z,
  ]) as Vec3;
  return {
    target,
    yOffset: bakedYOffset + appliedHipsY,
    result: Object.freeze({
      floorHeight,
      hipsTranslation: Object.freeze([0, appliedHipsY, 0]) as Vec3,
      residualLegIkTranslation,
      contactClamped: contact.clamped,
    }),
  };
}

/**
 * Solves one normalized VRM hand/foot target without writing to the scene graph.
 *
 * The authored result starts from a complete rotation-only bake of the currently rendered pose,
 * then replaces the upper/lower joint rotations. This keeps direction-authored presets visually
 * stable on their first IK edit. Missing/degenerate chains and non-finite inputs return `null`.
 */
export function solveStudioVrmUserIk(
  source: StudioVrmUserIkSource,
  request: StudioVrmUserIkRequest,
  dependencies: StudioVrmUserIkDependencies = DEFAULT_DEPENDENCIES,
): StudioVrmUserIkResult | null {
  const chain = Object.hasOwn(STUDIO_VRM_USER_IK_CHAINS, request.effector)
    ? STUDIO_VRM_USER_IK_CHAINS[request.effector]
    : null;
  const profile = request.jointProfile === undefined
    ? null
    : normalizeStudioVrmRigProfile(request.jointProfile);
  const strength = profile
    ? profile.damping
    : canonicalSoftLimitStrength(request.softLimitStrength);
  if (
    !chain
    || !isFiniteVector(request.targetWorld)
    || (request.poleWorld !== undefined && !isFiniteVector(request.poleWorld))
    || (request.jointProfile !== undefined && !profile)
    || (request.jointProfile !== undefined && request.softLimitStrength !== undefined)
    || (request.fullBodyIk !== undefined && typeof request.fullBodyIk !== "boolean")
    || (request.footPlant !== undefined && typeof request.footPlant !== "boolean")
    || strength === null
  ) return null;

  try {
    // Solve before the avatar root's non-uniform body scale. A world-space quaternion solve is not
    // equivalent to rotating a local bone and then applying anisotropic (width/height) scale.
    const resolved = resolveChain(source, chain);
    if (!resolved) return null;
    // Updating the end node with parents refreshes exactly this bounded semantic chain instead of
    // recursively visiting meshes, accessories, and every unrelated avatar descendant.
    resolved.end.updateWorldMatrix(true, false);
    const sceneWorldInverse = invertMatrix(source.scene.matrixWorld);
    if (!sceneWorldInverse) return null;

    const baked = request.bakedPose === undefined
      ? dependencies.bakeRuntimePose(source)
      : request.bakedPose;
    if (
      !baked
      || !Number.isFinite(baked.yOffset)
      || !baked.bones
      || typeof baked.bones !== "object"
      || Array.isArray(baked.bones)
    ) return null;

    const endWorld = readWorldPosition(resolved.end, _userScratch.vec3[3]!);
    if (!endWorld) return null;
    let preparedTargetWorld = _userScratch.vec3[2]!.copy(request.targetWorld);
    let resultYOffset = baked.yOffset;
    let floorContact: StudioVrmUserIkFloorContact | undefined;
    if (chain.kind === "foot" && request.footPlant === true) {
      const prepared = prepareFloorContact(
        source,
        request,
        endWorld,
        baked.yOffset,
        profile,
        dependencies.solveFloorContact ?? solveStudioVrmFloorContact,
        _userScratch.vec3[2]!,
      );
      if (!prepared) return null;
      preparedTargetWorld = prepared.target;
      resultYOffset = prepared.yOffset;
      floorContact = prepared.result;
    }
    const toScene = (point: THREE.Vector3 | null) => (
      point && transformPoint(sceneWorldInverse, point, new THREE.Vector3())
    );
    const target = toScene(preparedTargetWorld);
    const end = toScene(endWorld);
    const start = toScene(readWorldPosition(resolved.upper));
    const middle = toScene(readWorldPosition(resolved.lower));
    const pole = request.poleWorld && toScene(request.poleWorld);
    const spaceOf = (node: THREE.Object3D | null) => readSceneSpaceQuaternion(
      source.scene,
      sceneWorldInverse,
      node,
      new THREE.Quaternion(),
    );
    const upperSpace = spaceOf(resolved.upper);
    const upperParentSpace = spaceOf(resolved.upper.parent);
    const lowerSpace = spaceOf(resolved.lower);
    const lowerParentSpace = spaceOf(resolved.lower.parent);
    if (!start || !middle || !end || !target || pole === null) return null;
    if (!upperSpace || !upperParentSpace || !lowerSpace || !lowerParentSpace) return null;
    const upperBefore = normalizedDirection(start, middle, new THREE.Vector3());
    const lowerBefore = normalizedDirection(middle, end, new THREE.Vector3());
    if (!upperBefore || !lowerBefore) return null;

    // 접는 각도가 한계를 넘으면 넘는 만큼 손·발을 목표에서 바깥으로 물린다.
    const upperLength = start.distanceTo(middle);
    const lowerLength = middle.distanceTo(end);
    const reach = start.distanceTo(target);
    const foldBefore = measureStudioVrmLimbFold(start, middle, end);
    const limitFold = (fold: number) => dampStudioVrmJointFold(
      chain.kind,
      fold,
      foldBefore,
      strength,
      profile?.softRangeScale,
      request.dragging,
    );
    const foldWanted = studioVrmLimbFoldForReach(upperLength, lowerLength, reach);
    const foldAfter = limitFold(foldWanted);
    const foldLimited = foldWanted - foldAfter > FOLD_EPSILON;
    if (foldLimited) {
      const outward = normalizedDirection(start, target, new THREE.Vector3())
        ?? normalizedDirection(start, end, new THREE.Vector3());
      if (!outward) return null;
      target.copy(start).addScaledVector(
        outward,
        studioVrmLimbReachForFold(upperLength, lowerLength, foldAfter),
      );
    }

    const modelFacesBack = vrmBonesFaceBack(source);
    const bend = carryStudioVrmLimbBend({
      kind: chain.kind,
      start,
      middle,
      end,
      target,
      foldAfter,
      upperRotation: upperSpace,
      parentRotation: upperParentSpace,
      modelFacesBack,
      pole,
    });
    if (!bend) return null;
    const solution = dependencies.solveTarget(
      start,
      middle,
      end,
      target,
      pole ?? start.clone().add(bend.direction),
    );
    if (!solution) return null;

    // 팔다리를 통째로 돌린 뒤 남은 만큼만 뼈마다 돌린다. 이미 접혀 있던 팔꿈치·무릎은 접히는 축이 그대로 남는다.
    const aim = (turn: THREE.Quaternion, before: THREE.Vector3, after: THREE.Vector3) => (
      new THREE.Quaternion().setFromUnitVectors(before.clone().applyQuaternion(turn), after).multiply(turn)
    );
    const upperAfter = normalizedDirection(start, solution.elbow, new THREE.Vector3());
    const lowerWanted = normalizedDirection(solution.elbow, solution.end, new THREE.Vector3());
    if (!upperAfter || !lowerWanted) return null;
    /** 위 뼈를 `turn`만큼 돌린다. 관절 한계에 걸리면 덜 돌고, 아래 뼈가 거기서 다시 목표를 향한다. `miss`는 그래도 남는 거리(m)다. */
    const turnUpper = (turn: THREE.Quaternion) => {
      const limit = limitStudioVrmControlQuaternion(
        chain.upper,
        localRotation(upperParentSpace, turn.clone().multiply(upperSpace)),
        localRotation(upperParentSpace, upperSpace),
        (rotation, from) => {
          const context = { modelFacesBack, from, dragging: request.dragging };
          return profile
            ? (dependencies.dampProfiledJointRotation?.(chain.upper, rotation, profile, context)
              ?? dampStudioVrmJointRotationForProfile(chain.upper, rotation, profile, context))
            : dependencies.dampJointRotation(chain.upper, rotation, strength, context);
        },
      );
      if (!limit || !isFiniteQuaternion(limit.quaternion)) return null;
      if (limit.cutTo === null) return { turn, local: limit.quaternion, lower: lowerWanted, isLimited: false, miss: 0 };
      const cut = upperParentSpace.clone().multiply(limit.quaternion).multiply(upperSpace.clone().invert());
      const upper = upperBefore.clone().applyQuaternion(cut);
      const joint = start.clone().addScaledVector(upper, upperLength);
      const lower = aimStudioVrmLowerLimb(upper, target.clone().sub(joint), limitFold);
      return { turn: cut, local: limit.quaternion, lower, isLimited: true, miss: joint.addScaledVector(lower, lowerLength).distanceTo(target) };
    };
    const upperWanted = aim(bend.turn, upperBefore, upperAfter);
    let held = turnUpper(upperWanted);
    if (held?.isLimited && chain.kind === "hand") {
      const isRaised = upperAfter.clone().applyQuaternion(upperParentSpace.clone().invert()).y > RAISED_ARM;
      if (isRaised) held = easeStudioVrmArmTwist(held, upperWanted, upperAfter, request.effector, turnUpper);
    }
    if (!held) return null;
    const { turn: upperTurn, local: upperLocal, lower: lowerAfter, isLimited: upperLimited } = held;
    const lowerTurn = aim(upperTurn, lowerBefore, lowerAfter);
    const upperRotation = rotationFromQuaternion(upperLocal);
    const lowerRotation = rotationFromQuaternion(localRotation(
      upperTurn.clone().multiply(lowerParentSpace),
      lowerTurn.multiply(lowerSpace),
    ));
    if (!upperRotation || !lowerRotation) return null;

    const bones: PoseBoneMap = {
      ...baked.bones,
      [chain.upper]: { rotation: [...upperRotation] as Vec3 },
      [chain.lower]: { rotation: [...lowerRotation] as Vec3 },
    };
    // Damping and hard limits alter the analytic rotations. Report the positions produced by the
    // exact persisted Euler rotations instead of the pre-limit analytic target/elbow.
    const virtualRotations = new Map<THREE.Object3D, StudioVrmJointRotation>([
      [resolved.upper, upperRotation],
      [resolved.lower, lowerRotation],
    ]);
    const effectiveTargetWorld = virtualNodeWorldPosition(
      source.scene,
      resolved.end,
      virtualRotations,
      resultYOffset,
    );
    if (!effectiveTargetWorld) return null;
    const effectiveTargetWorldTuple = tuple(effectiveTargetWorld);
    const solvedMiddleWorld = virtualNodeWorldPosition(
      source.scene,
      resolved.lower,
      virtualRotations,
      resultYOffset,
    );
    if (!solvedMiddleWorld) return null;
    const solvedMiddleWorldTuple = tuple(solvedMiddleWorld);
    const resultSceneWorld = composeSceneWorldMatrix(source.scene, resultYOffset);
    const poleWorld = resultSceneWorld && transformPoint(
      resultSceneWorld,
      solution.elbow.clone().addScaledVector(solution.poleDirection, Math.max(1, upperLength, lowerLength)),
      new THREE.Vector3(),
    );
    const poleDirectionWorld = transformDirection(
      source.scene.matrixWorld,
      solution.poleDirection,
    );
    if (!poleDirectionWorld || !poleWorld) return null;
    // 접는 한계로 물린 목표는 언제나 닿으므로, 너무 가까운지는 처음 목표로 따로 본다.
    const tooClose = foldLimited && reach < Math.abs(upperLength - lowerLength);
    const baseResult = {
      effector: request.effector,
      chain,
      bones,
      yOffset: resultYOffset,
      requestedTargetWorld: tuple(request.targetWorld),
      effectiveTargetWorld: effectiveTargetWorldTuple,
      solvedMiddleWorld: solvedMiddleWorldTuple,
      poleDirectionWorld: tuple(poleDirectionWorld),
      poleWorld: tuple(poleWorld),
      reachable: solution.reachable && !tooClose,
      clamped: solution.clamped || tooClose || floorContact?.contactClamped === true,
      limited: foldLimited || upperLimited,
    } satisfies Omit<StudioVrmUserIkResult, "floorContact">;
    return Object.freeze(floorContact ? { ...baseResult, floorContact } : baseResult);
  } catch {
    return null;
  }
}
