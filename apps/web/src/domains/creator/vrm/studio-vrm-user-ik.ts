import * as THREE from "three";

import { solveStudioVrmFloorContact } from "./studio-vrm-contact-solver";
import {
  STUDIO_VRM_DEFAULT_SOFT_LIMIT_STRENGTH,
  dampStudioVrmJointRotation,
} from "./studio-vrm-joint-limits";
import { bakeStudioVrmRuntimePose } from "./studio-vrm-pose-bake";
import { STUDIO_VRM_MATH_SCRATCH_LANES } from "./studio-vrm-math-scratch-pool";
import { solveTwoBoneTarget } from "./studio-vrm-prop-ik";
import {
  STUDIO_VRM_RIG_PROFILES,
  dampStudioVrmJointRotationForProfile,
  normalizeStudioVrmRigProfile,
} from "./studio-vrm-rig-profile";

import type { TwoBoneTargetSolution } from "../workspace/rig-two-bone-ik";
import type { StudioVrmFloorContactResult } from "./studio-vrm-contact-solver";
import type { StudioVrmJointRotation } from "./studio-vrm-joint-limits";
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
const ROTATION_EPSILON = 1e-9;
const MATRIX_DETERMINANT_EPSILON = 1e-12;
const MIN_FLOOR_HEIGHT = -10;
const MAX_FLOOR_HEIGHT = 10;
const _userScratch = STUDIO_VRM_MATH_SCRATCH_LANES.userIk;
const _userPoleScratch = new THREE.Vector3();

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
  /** Optional bend-plane point in the same world coordinate system. */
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
  ) => StudioVrmJointRotation;
  readonly dampProfiledJointRotation?: (
    boneName: unknown,
    rotation: unknown,
    profile: StudioVrmRigProfileInput,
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

function desiredLocalRotation(
  desiredSpace: THREE.Quaternion,
  desiredParentSpace: THREE.Quaternion,
  out: THREE.Quaternion = _userScratch.quat[0]!,
): THREE.Quaternion | null {
  if (!isFiniteQuaternion(desiredSpace) || !isFiniteQuaternion(desiredParentSpace)) return null;
  out.copy(desiredParentSpace).invert().multiply(desiredSpace).normalize();
  return isFiniteQuaternion(out) ? out : null;
}

function rotationFromQuaternion(value: THREE.Quaternion): StudioVrmJointRotation | null {
  if (!isFiniteQuaternion(value)) return null;
  const euler = _userScratch.euler[0]!.setFromQuaternion(value, "XYZ");
  const rotation: StudioVrmJointRotation = [euler.x, euler.y, euler.z];
  return rotation.every(Number.isFinite) ? rotation : null;
}

function finiteRotation(value: StudioVrmJointRotation): boolean {
  return value.length === 3 && value.every(Number.isFinite);
}

function rotationsDiffer(
  left: StudioVrmJointRotation,
  right: StudioVrmJointRotation,
): boolean {
  return left.some((value, index) => Math.abs(value - right[index]) > ROTATION_EPSILON);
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
    const target = transformPoint(sceneWorldInverse, preparedTargetWorld, _userScratch.vec3[2]!);
    const end = transformPoint(sceneWorldInverse, endWorld, _userScratch.vec3[3]!);
    const startWorld = readWorldPosition(resolved.upper, _userScratch.vec3[0]!);
    const start = startWorld ? transformPoint(sceneWorldInverse, startWorld, _userScratch.vec3[0]!) : null;
    const middleWorld = readWorldPosition(resolved.lower, _userScratch.vec3[1]!);
    const middle = middleWorld ? transformPoint(sceneWorldInverse, middleWorld, _userScratch.vec3[1]!) : null;
    const pole = request.poleWorld
      ? transformPoint(sceneWorldInverse, request.poleWorld, _userPoleScratch)
      : undefined;
    if (!start || !middle || !end || !target || (request.poleWorld && !pole)) return null;
    const solution = dependencies.solveTarget(start, middle, end, target, pole ?? undefined);
    if (!solution) return null;

    const currentUpperDirection = normalizedDirection(start, middle, _userScratch.vec3[2]!);
    const desiredUpperDirection = normalizedDirection(start, solution.elbow, _userPoleScratch);
    if (!currentUpperDirection || !desiredUpperDirection) return null;
    const upperSpaceDelta = _userScratch.quat[2]!.setFromUnitVectors(
      currentUpperDirection,
      desiredUpperDirection,
    );
    if (!isFiniteQuaternion(upperSpaceDelta)) return null;

    // Rotating the upper joint rigidly moves the lower segment before its own solve.
    const movedEnd = _userScratch.vec3[2]!.copy(end).sub(middle)
      .applyQuaternion(upperSpaceDelta)
      .add(solution.elbow);
    const desiredLowerDirection = normalizedDirection(
      solution.elbow,
      solution.end,
      _userScratch.vec3[0]!,
    );
    const movedLowerDirection = normalizedDirection(
      solution.elbow,
      movedEnd,
      _userPoleScratch,
    );
    if (!movedLowerDirection || !desiredLowerDirection) return null;
    // Save rotated lower direction components temporarily without colliding with quat[3] before upper solve.
    const movedLx = movedLowerDirection.x;
    const movedLy = movedLowerDirection.y;
    const movedLz = movedLowerDirection.z;
    const desLx = desiredLowerDirection.x;
    const desLy = desiredLowerDirection.y;
    const desLz = desiredLowerDirection.z;

    const currentUpperSpace = readSceneSpaceQuaternion(
      source.scene,
      sceneWorldInverse,
      resolved.upper,
      _userScratch.quat[0]!,
    );
    const currentUpperParentSpace = readSceneSpaceQuaternion(
      source.scene,
      sceneWorldInverse,
      resolved.upper.parent,
      _userScratch.quat[1]!,
    );
    if (!currentUpperSpace || !currentUpperParentSpace) return null;
    const desiredUpperSpace = _userScratch.quat[3]!
      .copy(currentUpperSpace)
      .premultiply(upperSpaceDelta)
      .normalize();
    const desiredUpperLocal = desiredLocalRotation(
      desiredUpperSpace,
      currentUpperParentSpace,
      _userScratch.quat[0]!,
    );
    if (!desiredUpperLocal) return null;
    const rawUpper = rotationFromQuaternion(desiredUpperLocal);

    const lowerSpaceDelta = _userScratch.quat[3]!.setFromUnitVectors(
      _userPoleScratch.set(movedLx, movedLy, movedLz),
      _userScratch.vec3[0]!.set(desLx, desLy, desLz),
    );
    if (!isFiniteQuaternion(lowerSpaceDelta)) return null;

    const currentLowerSpace = readSceneSpaceQuaternion(
      source.scene,
      sceneWorldInverse,
      resolved.lower,
      _userScratch.quat[0]!,
    );
    const currentLowerParentSpace = readSceneSpaceQuaternion(
      source.scene,
      sceneWorldInverse,
      resolved.lower.parent,
      _userScratch.quat[1]!,
    );
    if (!currentLowerSpace || !currentLowerParentSpace) return null;
    const desiredLowerSpace = _userScratch.quat[0]!
      .premultiply(upperSpaceDelta)
      .normalize()
      .premultiply(lowerSpaceDelta)
      .normalize();
    const desiredLowerParentSpace = _userScratch.quat[1]!
      .premultiply(upperSpaceDelta)
      .normalize();
    const desiredLowerLocal = desiredLocalRotation(
      desiredLowerSpace,
      desiredLowerParentSpace,
      _userScratch.quat[2]!,
    );
    if (!desiredLowerLocal) return null;

    const rawLower = rotationFromQuaternion(desiredLowerLocal);
    if (!rawUpper || !rawLower) return null;
    const dampRotation = (
      boneName: VRMHumanBoneName,
      rotation: StudioVrmJointRotation,
    ): StudioVrmJointRotation | null => profile
      ? (dependencies.dampProfiledJointRotation?.(boneName, rotation, profile)
        ?? dampStudioVrmJointRotationForProfile(boneName, rotation, profile))
      : dependencies.dampJointRotation(boneName, rotation, strength);
    const upperRotation = dampRotation(chain.upper, rawUpper);
    const lowerRotation = dampRotation(chain.lower, rawLower);
    if (!upperRotation || !lowerRotation) return null;
    if (!finiteRotation(upperRotation) || !finiteRotation(lowerRotation)) return null;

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
    const poleDirectionWorld = transformDirection(
      source.scene.matrixWorld,
      solution.poleDirection,
    );
    if (!poleDirectionWorld) return null;
    const baseResult = {
      effector: request.effector,
      chain,
      bones,
      yOffset: resultYOffset,
      requestedTargetWorld: tuple(request.targetWorld),
      effectiveTargetWorld: effectiveTargetWorldTuple,
      solvedMiddleWorld: solvedMiddleWorldTuple,
      poleDirectionWorld: tuple(poleDirectionWorld),
      reachable: solution.reachable,
      clamped: solution.clamped || floorContact?.contactClamped === true,
      limited: rotationsDiffer(rawUpper, upperRotation) || rotationsDiffer(rawLower, lowerRotation),
    } satisfies Omit<StudioVrmUserIkResult, "floorContact">;
    return Object.freeze(floorContact ? { ...baseResult, floorContact } : baseResult);
  } catch {
    return null;
  }
}
