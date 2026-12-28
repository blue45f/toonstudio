import { VRMHumanoid, type VRM } from "@pixiv/three-vrm";
import * as THREE from "three";

import { STUDIO_HUMANOID_BONE_NAMES, type StudioHumanoidBoneName } from "./humanoid-bones";

import {
  resolveStudioVrmBodyShapeColliderFactor,
  resolveStudioVrmBodyShapeLayout,
  resolveStudioVrmBodyShapeRegionWeights,
  type StudioVrmBodyShape,
  type StudioVrmBodyShapeRegionWeights,
} from "./studio-vrm-body-shape-core";
import {
  createStudioVrmBodyShapeRuntime,
  createStudioVrmHumanoidRegionResolver,
} from "./studio-vrm-body-shape-runtime";
import {
  captureStudioVrmSkirtRootFollows,
  followStudioVrmSkirtRoots,
  type StudioVrmSkirtRootFollow,
} from "./studio-vrm-proportion-skirt-roots";
import type {
  StudioVrmProportionModelGeneration,
  StudioVrmProportionRigAdapter,
} from "./studio-vrm-proportion-rig-runtime";

export const STUDIO_VRM_PROPORTION_HEAD_MEASUREMENT_VERSION = 1 as const;

export type StudioVrmProportionHeadMeasurementSource =
  | "eye-landmarks"
  | "mesh-bounds-estimate"
  | "bone-bounds-estimate";

export type StudioVrmProportionHeadMeasurementReceipt = {
  readonly version: typeof STUDIO_VRM_PROPORTION_HEAD_MEASUREMENT_VERSION;
  /** Head joint to inferred crown distance, in model-root local units. */
  readonly value: number;
  readonly modelHeight: number;
  readonly source: StudioVrmProportionHeadMeasurementSource;
  /** True only when a plausible, symmetric pair of VRM eye landmarks was available. */
  readonly reliable: boolean;
};

export type StudioVrmProportionVrmAdapterInput = {
  readonly vrm: VRM;
  readonly getCurrentModelGeneration: () => StudioVrmProportionModelGeneration;
  /** Must restore pose/root translation, authored yaw and legacy scene scale. */
  readonly reapplyAuthoredPose: () => boolean | void;
};

function moveChildToIndex(parent: THREE.Object3D, child: THREE.Object3D, index: number) {
  const currentIndex = parent.children.indexOf(child);
  if (currentIndex < 0) return false;
  parent.children.splice(currentIndex, 1);
  parent.children.splice(Math.min(Math.max(0, index), parent.children.length), 0, child);
  return true;
}

/**
 * Rebuilds three-vrm's normalized humanoid and replaces the loader-attached normalized root.
 * `VRMHumanoid.copy()` creates a new root but does not attach it, so copying without this explicit
 * root swap leaves consumers pointing at a detached rig.
 */
export function rebuildStudioVrmNormalizedHumanoid(vrm: VRM): boolean {
  const humanoid = vrm.humanoid;
  const previousRoot = humanoid?.normalizedHumanBonesRoot ?? null;
  const parent = previousRoot?.parent ?? null;
  if (!humanoid || !previousRoot || !parent) return false;
  const previousIndex = parent.children.indexOf(previousRoot);
  if (previousIndex < 0) return false;

  try {
    const source = new VRMHumanoid(humanoid.rawHumanBones, {
      autoUpdateHumanBones: humanoid.autoUpdateHumanBones,
    });
    humanoid.copy(source);
    const replacementRoot = humanoid.normalizedHumanBonesRoot;
    if (replacementRoot === previousRoot) return false;

    parent.remove(previousRoot);
    parent.add(replacementRoot);
    if (!moveChildToIndex(parent, replacementRoot, previousIndex)) return false;
    replacementRoot.updateMatrixWorld(true);
    vrm.scene.updateMatrixWorld(true);
    return replacementRoot.parent === parent && previousRoot.parent === null;
  } catch {
    // If copy succeeded before a later attachment operation failed, keep the currently owned root
    // attached so the caller's transactional recovery can safely rebuild once more.
    try {
      const currentRoot = humanoid.normalizedHumanBonesRoot;
      if (currentRoot !== previousRoot && previousRoot.parent === parent) {
        parent.remove(previousRoot);
      }
      if (currentRoot.parent !== parent) parent.add(currentRoot);
      moveChildToIndex(parent, currentRoot, previousIndex);
      vrm.scene.updateMatrixWorld(true);
    } catch {
      // The runtime turns a false return into reload-required if its recovery also fails.
    }
    return false;
  }
}

const _propScratchMatrix = new THREE.Matrix4();
const _propScratchVec = new THREE.Vector3();

function rootLocalBounds(root: THREE.Object3D): THREE.Box3 | null {
  root.updateMatrixWorld(true);
  const worldBounds = new THREE.Box3().setFromObject(root);
  if (worldBounds.isEmpty()) return null;
  const inverse = _propScratchMatrix.copy(root.matrixWorld).invert();
  const localBounds = new THREE.Box3();
  for (let ix = 0; ix < 2; ix += 1) {
    const x = ix === 0 ? worldBounds.min.x : worldBounds.max.x;
    for (let iy = 0; iy < 2; iy += 1) {
      const y = iy === 0 ? worldBounds.min.y : worldBounds.max.y;
      for (let iz = 0; iz < 2; iz += 1) {
        const z = iz === 0 ? worldBounds.min.z : worldBounds.max.z;
        localBounds.expandByPoint(_propScratchVec.set(x, y, z).applyMatrix4(inverse));
      }
    }
  }
  return localBounds.isEmpty() ? null : localBounds;
}

function rootLocalBonePoint(
  root: THREE.Object3D,
  bone: THREE.Object3D | null,
  target = new THREE.Vector3(),
) {
  if (!bone) return null;
  return root.worldToLocal(bone.getWorldPosition(target));
}

/**
 * Measures head-joint-to-crown length in model-root local units before authored pose/scale.
 *
 * VRM does not carry a canonical crown landmark, so the receipt preserves whether the value came
 * from a plausible eye pair or a coarser whole-model fallback. Consumers must not label fallback
 * values as exact model measurements.
 */
export function measureStudioVrmProportionHeadLength(
  vrm: VRM,
): StudioVrmProportionHeadMeasurementReceipt | null {
  const humanoid = vrm.humanoid;
  if (!humanoid) return null;
  const root = vrm.scene;
  root.updateMatrixWorld(true);
  const head = rootLocalBonePoint(root, humanoid.getRawBoneNode("head"));
  if (!head) return null;

  const leftEye = rootLocalBonePoint(root, humanoid.getRawBoneNode("leftEye"));
  const rightEye = rootLocalBonePoint(root, humanoid.getRawBoneNode("rightEye"));
  const eyeCenter = leftEye && rightEye
    ? leftEye.clone().add(rightEye).multiplyScalar(0.5)
    : leftEye ?? rightEye;

  const bounds = rootLocalBounds(root);
  let modelHeight = bounds?.getSize(_propScratchVec).y ?? 0;
  let fallbackSource: StudioVrmProportionHeadMeasurementSource = "mesh-bounds-estimate";
  if (!(modelHeight > 0) || !Number.isFinite(modelHeight)) {
    const boneBounds = new THREE.Box3();
    let boneCount = 0;
    for (const bone of Object.values(humanoid.rawHumanBones)) {
      const point = rootLocalBonePoint(root, bone?.node ?? null, _propScratchVec);
      if (point) {
        boneBounds.expandByPoint(point);
        boneCount += 1;
      }
    }
    if (boneCount > 1) {
      modelHeight = boneBounds.getSize(_propScratchVec).y;
      fallbackSource = "bone-bounds-estimate";
    }
  }
  if (!(modelHeight > 0) || !Number.isFinite(modelHeight)) return null;

  const eyeOffset = eyeCenter ? Math.abs(eyeCenter.y - head.y) : 0;
  const eyeEstimate = eyeOffset * 2.15;
  const fallback = modelHeight / 8;
  const hasPlausibleEyePair = Boolean(
    leftEye &&
      rightEye &&
      Math.abs(leftEye.y - rightEye.y) <= modelHeight / 40 &&
      leftEye.distanceTo(rightEye) >= modelHeight / 100 &&
      leftEye.distanceTo(rightEye) <= modelHeight / 3 &&
      eyeOffset > modelHeight / 20 &&
      eyeOffset < modelHeight / 3,
  );
  const estimated = hasPlausibleEyePair ? eyeEstimate : fallback;
  return Object.freeze({
    version: STUDIO_VRM_PROPORTION_HEAD_MEASUREMENT_VERSION,
    value: THREE.MathUtils.clamp(estimated, modelHeight / 14, modelHeight / 2.5),
    modelHeight,
    source: hasPlausibleEyePair ? "eye-landmarks" : fallbackSource,
    reliable: hasPlausibleEyePair,
  });
}

/** 자식 관절이 그 축을 아예 뻗지 않은 것으로 볼 허용 오차. 관절 간격은 cm 단위다. */
const CHILD_REACH_EPSILON = 1e-6;

/**
 * three 0.188.0부터 Object3D.updateWorldMatrix가 boolean을 반환하지만
 * @pixiv/three-vrm의 VRMSpringBoneCollider 선언은 void다. 호출부가 반환값을 쓰지 않으므로 둘 다 수용한다.
 */
type SpringBoneColliderNodeLike = Pick<THREE.Object3D, "parent" | "matrixWorld" | "localToWorld"> & {
  updateWorldMatrix(updateParents: boolean, updateChildren: boolean): void | boolean;
};

/**
 * A collider's authored geometry, captured once so every resize is absolute from rest. Rescaling
 * the live values in place would compound across slider moves.
 */
type CapturedColliderShape = {
  readonly collider: SpringBoneColliderNodeLike;
  readonly shape: {
    offset?: THREE.Vector3;
    tail?: THREE.Vector3;
    radius?: number;
  };
  readonly offset: THREE.Vector3 | null;
  readonly tail: THREE.Vector3 | null;
  readonly radius: number | null;
  /** The collider node's scale relative to the VRM root at rest, so inherited scaling divides out. */
  readonly restRootScale: number;
  /**
   * The collider's frame and the humanoid bones parented directly to it, with their rest local
   * positions. The joints are the only thing that moves inside an unscaled frame, so a capsule's
   * ends are remapped through them (see `remapAlongJoints`).
   */
  readonly frame: THREE.Object3D | null;
  readonly childBones: readonly THREE.Object3D[];
  readonly restChildPositions: readonly THREE.Vector3[];
  /** Where the frame's parent joint sits in the frame at rest: the knot behind the frame origin. */
  readonly restParentOrigin: THREE.Vector3 | null;
  /** The girth regions around the collider at rest (studio-vrm-body-shape-core), for its radius factor. */
  readonly bodyShapeRegions: StudioVrmBodyShapeRegionWeights;
};

/**
 * A spring joint's authored hit radius, captured from rest for the same reason the collider shapes
 * are: `hitRadius` is compared against world distances, so it has to be re-derived, not compounded.
 */
type CapturedJointRadius = {
  readonly settings: { hitRadius: number };
  readonly bone: THREE.Object3D;
  readonly hitRadius: number;
  /** The joint bone's scale relative to the VRM root at rest. */
  readonly restRootScale: number;
  /** The joint itself, so its collider groups can be narrowed and restored. */
  readonly joint: SpringJointLike;
  readonly authoredGroups: readonly SpringColliderGroupLike[];
  /**
   * How far this joint's rest tail sat from each group's nearest collider surface when authored,
   * measured from the tail itself (no hit radius). Negative means it already sat inside.
   */
  readonly restClearance: ReadonlyMap<SpringColliderGroupLike, number>;
};

type SpringColliderLike = SpringBoneColliderNodeLike & {
  readonly colliderMatrix: THREE.Matrix4;
  readonly shape: {
    calculateCollision(
      colliderMatrix: THREE.Matrix4,
      objectPosition: THREE.Vector3,
      objectRadius: number,
      target: THREE.Vector3,
    ): number;
  };
};
type SpringColliderGroupLike = { readonly colliders: readonly SpringColliderLike[] };
type SpringJointLike = {
  readonly bone: THREE.Object3D;
  readonly initialLocalChildPosition: THREE.Vector3;
  colliderGroups: SpringColliderGroupLike[];
};

type CapturedSpringGeometry = {
  readonly colliders: readonly CapturedColliderShape[];
  readonly joints: readonly CapturedJointRadius[];
  /** Puts every joint back on its initial rotation so rest tails can be read; null without springs. */
  readonly resetJoints: (() => void) | null;
  /** Generated skirt chain roots on `hips`, each paired with the hip joint it follows. */
  readonly skirtRoots: readonly StudioVrmSkirtRootFollow[];
};

/**
 * A node's scale relative to `root`, never world.
 *
 * The lifecycle neutralizes the scene root before this runs and restores the authored TRS
 * afterwards, so a world-space reading would count the removal of an authored root scale as a
 * collider-local change -- a root scale of 2 would derive `inherited = 0.5` on a neutral apply,
 * double every local offset, and then double it again in world once the root came back.
 */
function rootRelativeScaleOf(
  root: THREE.Object3D,
  node: Pick<THREE.Object3D, "matrixWorld"> & {
    updateWorldMatrix(updateParents: boolean, updateChildren: boolean): void | boolean;
  },
): number {
  root.updateWorldMatrix(true, false);
  node.updateWorldMatrix(true, false);
  const relative = new THREE.Matrix4().copy(root.matrixWorld).invert().multiply(node.matrixWorld);
  const scale = new THREE.Vector3();
  relative.decompose(new THREE.Vector3(), new THREE.Quaternion(), scale);
  const average = (Math.abs(scale.x) + Math.abs(scale.y) + Math.abs(scale.z)) / 3;
  return Number.isFinite(average) && average > 0 ? average : 1;
}

/** Where `frame`'s parent joint sits in `frame`'s own space: the frame origin seen from below. */
function parentOriginIn(frame: THREE.Object3D): THREE.Vector3 {
  frame.updateMatrix();
  return new THREE.Vector3().applyMatrix4(new THREE.Matrix4().copy(frame.matrix).invert());
}

type JointKnot = { readonly rest: number; readonly now: number };

/**
 * Remaps one coordinate of a capsule end through the joints along that axis.
 *
 * The knots are the frame origin (fixed), every humanoid child joint and the parent joint, each
 * mapped from where it sat at rest to where it sits now. Between two knots the coordinate moves
 * linearly with them; past the outermost knot on its side it scales by that knot's ratio; on a side
 * no joint reaches it is left as authored -- girth does not change when joints move apart.
 *
 * A single ratio per axis could not do this once a frame holds joints at two heights. `spine` in
 * a generated rig carries both upper arms (the shoulder line) and `head`: a neck capsule from the
 * shoulder line to the head joint has to keep its base on the arms while its tip follows the neck
 * slider, and the torso capsule's lower end has to follow the hips rather than the shoulders.
 */
function remapAlongJoints(value: number, knots: readonly JointKnot[]): number {
  if (Math.abs(value) <= CHILD_REACH_EPSILON) return value;
  const side = Math.sign(value);
  // The origin first, then this side's knots outward. Joints sharing a rest coordinate (both upper
  // arms on the shoulder line) count once, at their average.
  const ordered = knots
    .filter((knot) => knot.rest * side > CHILD_REACH_EPSILON)
    .sort((left, right) => Math.abs(left.rest) - Math.abs(right.rest));
  const merged: JointKnot[] = [{ rest: 0, now: 0 }];
  let run: JointKnot[] = [];
  const flush = () => {
    if (run.length === 0) return;
    merged.push({
      rest: run.reduce((sum, knot) => sum + knot.rest, 0) / run.length,
      now: run.reduce((sum, knot) => sum + knot.now, 0) / run.length,
    });
    run = [];
  };
  for (const knot of ordered) {
    if (run.length > 0 && Math.abs(knot.rest - run[0]!.rest) > CHILD_REACH_EPSILON) flush();
    run.push(knot);
  }
  flush();
  if (merged.length === 1) return value;
  for (let index = 1; index < merged.length; index += 1) {
    const low = merged[index - 1]!;
    const high = merged[index]!;
    if (Math.abs(value) <= Math.abs(high.rest)) {
      return low.now + ((value - low.rest) / (high.rest - low.rest)) * (high.now - low.now);
    }
  }
  const outermost = merged[merged.length - 1]!;
  const ratio = outermost.now / outermost.rest;
  return Number.isFinite(ratio) ? value * ratio : value;
}

/**
 * How far `joint`'s rest tail sits from each group's nearest collider surface, measured from the
 * tail itself -- three-vrm subtracts the joint's hit radius from this same distance. Negative means
 * the tail is inside a collider.
 */
function restTailClearance(
  joint: SpringJointLike,
  groups: readonly SpringColliderGroupLike[],
): Map<SpringColliderGroupLike, number> {
  const tail = joint.bone.localToWorld(joint.initialLocalChildPosition.clone());
  const scratch = new THREE.Vector3();
  const clearance = new Map<SpringColliderGroupLike, number>();
  for (const group of groups) {
    let nearest = Number.POSITIVE_INFINITY;
    for (const collider of group.colliders) {
      // A shape that cannot answer (a hand-built stand-in) never counts as touching anything.
      if (typeof collider.shape?.calculateCollision !== "function") continue;
      collider.updateWorldMatrix(true, false);
      nearest = Math.min(
        nearest,
        collider.shape.calculateCollision(collider.colliderMatrix, tail, 0, scratch),
      );
    }
    clearance.set(group, nearest);
  }
  return clearance;
}

/** Whether `node` sits beneath one of `roots`. A root does not contain itself here -- no collider is a bone. */
function isInsideAny(node: Pick<THREE.Object3D, "parent">, roots: ReadonlySet<THREE.Object3D>): boolean {
  if (roots.size === 0) return false;
  for (let cursor = node.parent; cursor; cursor = cursor.parent) {
    if (roots.has(cursor)) return true;
  }
  return false;
}

/** VRM aim-constraint helpers (destination -> source), which stand in for the segment ending at their source. */
function vrmAimSources(vrm: VRM): Map<THREE.Object3D, THREE.Object3D> {
  const sources = new Map<THREE.Object3D, THREE.Object3D>();
  for (const constraint of vrm.nodeConstraintManager?.constraints ?? []) {
    if ("aimAxis" in constraint) sources.set(constraint.destination, constraint.source);
  }
  return sources;
}

/**
 * The girth regions a collider sits in, read at rest in root-local space: the body frame comes from the
 * raw humanoid joints and the collider's centre is weighed like a vertex skinned to its bone, so a capsule
 * on `spine` of a rig without `chest`/`neck` still reads as chest or neck by its height.
 */
function colliderBodyShapeRegions(vrm: VRM): (collider: Pick<THREE.Object3D, "parent" | "localToWorld">, shape: CapturedColliderShape["shape"]) => StudioVrmBodyShapeRegionWeights {
  const lookup = (name: StudioHumanoidBoneName) => vrm.humanoid?.getRawBoneNode(name) ?? null;
  const regionOf = createStudioVrmHumanoidRegionResolver(lookup, vrmAimSources(vrm));
  const joints: Partial<Record<StudioHumanoidBoneName, readonly [number, number, number]>> = {};
  for (const name of STUDIO_HUMANOID_BONE_NAMES) {
    const node = lookup(name);
    if (node) joints[name] = rootLocalBonePoint(vrm.scene, node, _propScratchVec)!.toArray();
  }
  const layout = resolveStudioVrmBodyShapeLayout(joints);
  return (collider, shape) => {
    if (!layout) return [];
    const center = shape.offset?.clone() ?? new THREE.Vector3();
    if (shape.tail) center.add(shape.tail).multiplyScalar(0.5);
    const point = vrm.scene.worldToLocal(collider.localToWorld(center)).toArray();
    return resolveStudioVrmBodyShapeRegionWeights(layout, regionOf(collider.parent), point);
  };
}

/**
 * Captures every spring-bone collider shape and every spring joint's hit radius at rest.
 *
 * `VRMSpringBoneManager.colliders` is a derived getter over the joints' collider groups, so the
 * set is read here and the individual shapes are held by reference.
 */
function captureSpringBoneGeometry(vrm: VRM): CapturedSpringGeometry {
  const manager = vrm.springBoneManager;
  const colliders = manager?.colliders ?? [];
  const springJoints = [...(manager?.joints ?? [])];
  if (colliders.length > 0 || springJoints.length > 0) vrm.scene.updateMatrixWorld(true);
  const humanoid = vrm.humanoid;
  const boneNodes = new Set<THREE.Object3D>();
  if (humanoid) {
    for (const bone of humanoid.humanBones ? Object.keys(humanoid.humanBones) : []) {
      const node = humanoid.getRawBoneNode(bone as Parameters<typeof humanoid.getRawBoneNode>[0]);
      if (node) boneNodes.add(node);
    }
  }
  const captured: CapturedColliderShape[] = [];
  const regionsOf = colliders.length > 0 ? colliderBodyShapeRegions(vrm) : null;
  for (const collider of colliders) {
    const shape = (collider as unknown as { shape?: CapturedColliderShape["shape"] }).shape;
    if (!shape) continue;
    // three-vrm parents each collider to its bone node with an identity transform, so the shape's
    // local frame is that bone's frame and the bone's own children are expressed in it directly.
    const frame = collider.parent ?? null;
    const childBones = (frame?.children ?? []).filter((child) => boneNodes.has(child));
    captured.push({
      collider,
      shape,
      offset: shape.offset ? shape.offset.clone() : null,
      tail: shape.tail ? shape.tail.clone() : null,
      radius: typeof shape.radius === "number" ? shape.radius : null,
      restRootScale: rootRelativeScaleOf(vrm.scene, collider),
      frame,
      childBones,
      restChildPositions: childBones.map((bone) => bone.position.clone()),
      restParentOrigin:
        frame?.parent && boneNodes.has(frame.parent) ? parentOriginIn(frame) : null,
      bodyShapeRegions: regionsOf?.(collider, shape) ?? [],
    });
  }
  const resetJoints = manager && springJoints.length > 0 ? () => manager.reset() : null;
  const restClearance = readRestClearance(vrm.scene, springJoints, resetJoints);
  const joints: CapturedJointRadius[] = [];
  springJoints.forEach((joint, index) => {
    joints.push({
      settings: joint.settings,
      bone: joint.bone,
      hitRadius: joint.settings.hitRadius,
      restRootScale: rootRelativeScaleOf(vrm.scene, joint.bone),
      joint,
      authoredGroups: [...joint.colliderGroups],
      restClearance: restClearance[index] ?? new Map(),
    });
  });
  const skirtRoots = captureStudioVrmSkirtRootFollows(humanoid?.getRawBoneNode("hips"), [
    humanoid?.getRawBoneNode("leftUpperLeg"),
    humanoid?.getRawBoneNode("rightUpperLeg"),
  ]);
  return { colliders: captured, joints, resetJoints, skirtRoots };
}

/**
 * Each joint's authored rest clearance to its groups. Read with the scene root neutral, the way
 * every later sync sees the body (the lifecycle neutralizes the root before resizing), so a root
 * scale does not make the authored and resized readings disagree. The joints are put back on their
 * initial rotation to read the rest, then reset again under the restored root so their cached
 * tails match the scene that is actually shown.
 */
function readRestClearance(
  root: THREE.Object3D,
  joints: readonly SpringJointLike[],
  resetJoints: (() => void) | null,
): readonly Map<SpringColliderGroupLike, number>[] {
  if (!resetJoints) return [];
  const position = root.position.clone();
  const quaternion = root.quaternion.clone();
  const scale = root.scale.clone();
  root.position.set(0, 0, 0);
  root.quaternion.identity();
  root.scale.set(1, 1, 1);
  root.updateMatrixWorld(true);
  resetJoints();
  const clearance = joints.map((joint) => restTailClearance(joint, joint.colliderGroups));
  root.position.copy(position);
  root.quaternion.copy(quaternion);
  root.scale.copy(scale);
  root.updateMatrixWorld(true);
  resetJoints();
  return clearance;
}

/**
 * Resizes spring geometry for a body whose joint spacing changed by `uniformScale`.
 *
 * `uniformScale` is the runtime's headline body factor. It gates the call -- a non-finite or
 * non-positive value means the caller has nothing coherent to sync against -- but it is no longer
 * the magnitude anything is multiplied by: the two cases below read the scene graph and the joints
 * themselves, which is the only way per-axis girth invariance survives.
 *
 * three-vrm splits a capsule into two halves that scale by different rules, and the split is not
 * the one the shape's own fields suggest. `VRMSpringBoneColliderShapeCapsule.calculateCollision`
 * takes the capsule origin from `colliderMatrix` (which is `matrixWorld` with `offset` applied
 * through its linear part) and the axis from `(tail - offset)` through that same linear part -- so
 * **the scene graph already scales both**. But `this.radius` and the joint's `settings.hitRadius`
 * enter the distance test as **raw scalars**, never touched by any matrix. A collider under a node
 * the runtime scaled therefore grows its envelope in length only, and stays as thin as it was
 * authored while the mesh around it thickens.
 *
 * So there are two cases, split by **which subtree the collider hangs in** -- `scaledSubtreeRoots`
 * names the bones the runtime gives a uniform scale to, and membership is asked of the scene graph.
 *
 * **A collider inside a scaled subtree** -- the generated skull capsules sit under `HairRoot` below
 * `head`, and `head` absorbs `headBodyRatio` as well as `overallHeight`. Its geometry is already
 * carried whole by the scene graph, so the local `offset`/`tail` must be left alone (multiplying
 * them too made the skull 2.56x at `overallHeight` 1.6 while the hair around it grew 1.6x). Its
 * radius, being raw, is the one thing the graph does not carry, so it is re-derived as
 * `rest x inherited`. Both halves then agree.
 *
 * **A collider outside every scaled subtree** -- the torso capsule on `spine` -- is the opposite.
 * The graph carried nothing, so its geometry has to pick up the joint spacing itself. Its radius
 * must *not* move: the proportion model moves joints apart, it does not make the body thicker.
 * Torso vertices weighted to `hips`/`spine` keep their exact cross-section at every height, so
 * scaling the radius would have made the capsule 60% wider than the torso it rides on.
 *
 * Girth invariance binds the geometry too, and only a **capsule** has geometry to move here. Its
 * `offset` and `tail` are the two ends of a span, so they have to track the joints the span reaches
 * across. A sphere or a plane carries no span at all -- its `offset` is a position on the surface,
 * fixed in the bone's frame the way the skin around it is -- so it is left exactly as authored.
 * That split is the only one the file actually states; whether a *coordinate* is a span or a
 * position is authoring intent that VRM has no place for (see the `torsoLength` thread).
 *
 * For a capsule the span is resolved per axis, from the joints around the bone's frame -- inside
 * an unscaled frame they are the only thing that moves. Each end coordinate is carried along by the
 * joints on its side of the frame origin: between two joints it moves linearly with them, past the
 * outermost it scales by that joint's ratio, and on a side no joint reaches it does not move at
 * all. A single scalar cannot express that: multiplying the whole vector by `overallHeight` dragged
 * geometry off the surface it was authored against (`z = 0.10` slid to 0.16 at height 1.6, though
 * torso depth never changed), because no joint under `spine` has a `z` component to justify it. One
 * ratio per axis is not enough either once a frame holds joints at two heights: `spine` carries the
 * shoulder line and the head, so a neck capsule's base has to stay on the arms while its tip follows
 * the neck slider, and the torso capsule's lower end has to follow the hips below the frame.
 *
 * The generated torso capsule comes out the same as a plain ratio when every joint moves together:
 * at `overallHeight` 1.6 all of `spine`'s knots move 1.6x and so do both ends. Reading the joints
 * rather than the scalar is also what keeps `headBodyRatio` alone from moving it: that slider
 * resizes `head` without moving it.
 *
 * Membership, not magnitude, is what separates them. Reading the inherited factor and calling 1
 * "unscaled" gets the skull wrong whenever two edits cancel: `overallHeight` 1.25 with
 * `headBodyRatio` 0.8 leaves `head` at exactly 1, and the capsule would then be stretched 25%
 * around a head that never grew (local offset 0.0691 -> 0.0864, span x1.25), with an abrupt jump
 * on either side of the coincidence.
 *
 * Joint hit radii follow the same reasoning as collider radii: raw scalars compared against world
 * distances, so each one is re-derived from its own bone's inherited scale. Hair bones under a
 * scaled `head` get thicker along with the strands they model; every other joint reads 1 and is
 * left untouched.
 *
 * A generated skirt's chain roots hang on `hips` rather than the thighs, so the hip span that
 * `overallHeight` widens would leave them behind the legs. Each one is moved with the hip joint on
 * its side (studio-vrm-proportion-skirt-roots) before the resting strands are read, which is also
 * why this runs ahead of `setInitState()`: three-vrm remembers a joint's rest local matrix there.
 *
 * Every write is absolute from rest, so dragging a slider out and back lands on the authored
 * values again. That is why the radius is re-derived on both branches: `inherited` is 1 on the
 * unscaled branch, which restores the authored radius rather than leaving a stale one behind.
 *
 * Girth is the one thing that does make the body thicker, and it never moves a joint. A collider in a
 * girth region therefore keeps its geometry and multiplies its radius by that region's factor
 * (limbs and neck `1 + gain x value`; torso the mean of its width and depth factors, a one-sided
 * depth never below 1). The strands are settled against the resized colliders afterwards as usual.
 */
function resizeSpringBoneGeometry(
  root: THREE.Object3D,
  captured: CapturedSpringGeometry,
  uniformScale: number,
  scaledSubtreeRoots: ReadonlySet<THREE.Object3D>,
  bodyShape?: StudioVrmBodyShape,
): boolean {
  if (!Number.isFinite(uniformScale) || uniformScale <= 0) return false;
  for (const entry of captured.colliders) {
    const inherited = rootRelativeScaleOf(root, entry.collider) / entry.restRootScale;
    if (!Number.isFinite(inherited) || inherited <= 0) return false;

    // Unconditional, and from rest -- not inside the branch below. A slider dragged out and back
    // has to land on the authored radius again, and `inherited` is exactly 1 when it does. Writing
    // this only on the scaled branch left a skull that had once been at `headBodyRatio` 2.5 stuck
    // at 2.5x radius after the slider returned to neutral.
    if (entry.radius !== null) {
      entry.shape.radius = entry.radius * inherited
        * resolveStudioVrmBodyShapeColliderFactor(bodyShape, entry.bodyShapeRegions);
    }

    if (isInsideAny(entry.collider, scaledSubtreeRoots)) continue;

    // A shape with no `tail` is a sphere or a plane: an authored position, not a span. Nothing
    // here can tell whether its offset was meant to reach across the joints that moved, so it is
    // left alone -- moving it would only detach it from the surface it was placed on.
    if (!entry.tail) continue;

    const parentNow = entry.restParentOrigin && entry.frame ? parentOriginIn(entry.frame) : null;
    const knotsOn = (axis: "x" | "y" | "z"): JointKnot[] => {
      const knots = entry.childBones.map((bone, index) => ({
        rest: entry.restChildPositions[index]?.[axis] ?? 0,
        now: bone.position[axis],
      }));
      if (entry.restParentOrigin && parentNow) {
        knots.push({ rest: entry.restParentOrigin[axis], now: parentNow[axis] });
      }
      return knots;
    };
    const knotsX = knotsOn("x");
    const knotsY = knotsOn("y");
    const knotsZ = knotsOn("z");
    const remap = (authored: THREE.Vector3, live: THREE.Vector3 | undefined) =>
      live?.set(
        remapAlongJoints(authored.x, knotsX),
        remapAlongJoints(authored.y, knotsY),
        remapAlongJoints(authored.z, knotsZ),
      );
    if (entry.offset) remap(entry.offset, entry.shape.offset);
    remap(entry.tail, entry.shape.tail);
  }
  for (const entry of captured.joints) {
    const inherited = rootRelativeScaleOf(root, entry.bone) / entry.restRootScale;
    if (!Number.isFinite(inherited) || inherited <= 0) return false;
    entry.settings.hitRadius = entry.hitRadius * inherited;
  }
  // Before the resting strands are read: a skirt chain that followed its hip joint keeps the
  // clearance to the thigh capsule it was authored with, so no leg group comes off it.
  if (!followStudioVrmSkirtRoots(captured.skirtRoots)) return false;
  if (captured.skirtRoots.length > 0) root.updateMatrixWorld(true);
  settleRestingStrands(root, captured);
  return true;
}

/**
 * Keeps a resized body from throwing its resting strands off on the first frame.
 *
 * Collider radii follow girth, which the proportion model keeps, while hair under `head` grows
 * with it -- position and hit radius both. A larger head therefore lays strands that cleared an arm
 * or neck capsule as authored into it, and three-vrm pushes them out at once however still the body
 * is (a side lock went 18cm at twice the head size). Per joint, against each authored group:
 *
 * - if the rest tail itself now sits inside the group but did not as authored, the group comes
 *   off that joint for as long as the body stays like this;
 * - if only the strand's hit radius now reaches into a group it cleared as authored, the group
 *   stays and the joint's hit radius is held to the clearance it actually has, so the strand rests
 *   on the surface instead of being shoved off it.
 *
 * An overlap that was already there as authored is left alone -- it was the author's, and nothing
 * here should change a file nobody resized. Every sync starts again from the authored groups and
 * the rescaled hit radius, so returning the sliders restores the file exactly.
 */
function settleRestingStrands(root: THREE.Object3D, captured: CapturedSpringGeometry): void {
  if (!captured.resetJoints || captured.joints.length === 0) return;
  root.updateMatrixWorld(true);
  captured.resetJoints();
  for (const entry of captured.joints) {
    const now = restTailClearance(entry.joint, entry.authoredGroups);
    const hitRadius = entry.settings.hitRadius;
    let held = hitRadius;
    const kept = entry.authoredGroups.filter((group) => {
      const before = entry.restClearance.get(group) ?? Number.POSITIVE_INFINITY;
      const after = now.get(group) ?? Number.POSITIVE_INFINITY;
      if (after < 0 && before >= 0) return false;
      if (after - hitRadius < 0 && before - entry.hitRadius >= 0) held = Math.min(held, Math.max(0, after));
      return true;
    });
    entry.joint.colliderGroups = kept;
    entry.settings.hitRadius = held;
  }
}

/**
 * Authored rotation of every node a VRM constraint drives: the roll and aim helpers beside the humanoid bones.
 * `setInitState()` takes a helper's current rotation as its new rest, so one still turned by the authored pose
 * would add that turn again on every apply.
 */
function captureConstrainedNodeRest(vrm: VRM): ReadonlyMap<THREE.Object3D, THREE.Quaternion> {
  const rest = new Map<THREE.Object3D, THREE.Quaternion>();
  for (const { destination } of vrm.nodeConstraintManager?.constraints ?? []) {
    rest.set(destination, destination.quaternion.clone());
  }
  return rest;
}

/** Creates the concrete three-vrm lifecycle adapter used by Poser and shared BG3D. */
export function createStudioVrmProportionVrmAdapter(
  input: StudioVrmProportionVrmAdapterInput,
): StudioVrmProportionRigAdapter {
  const { vrm } = input;
  const nodeConstraintManager = vrm.nodeConstraintManager;
  const springBoneManager = vrm.springBoneManager;
  const capturedSpringGeometry = captureSpringBoneGeometry(vrm);
  const constrainedNodeRest = captureConstrainedNodeRest(vrm);
  // The model's own skinned meshes, captured now: wardrobe and props attach later and refit from metrics.
  const bodyShapeRuntime = createStudioVrmBodyShapeRuntime(
    vrm.scene,
    (name) => vrm.humanoid?.getRawBoneNode(name) ?? null,
    vrmAimSources(vrm),
  );
  const resetNormalizedPoseAndSyncRawRest = () => {
    const humanoid = vrm.humanoid;
    if (!humanoid) return false;
    // three-vrm derives normalized offsets from raw world positions. Authored root translation,
    // rotation and legacy non-uniform scene scale must not be baked into the rebuilt rest rig.
    vrm.scene.position.set(0, 0, 0);
    vrm.scene.quaternion.identity();
    vrm.scene.scale.set(1, 1, 1);
    vrm.scene.updateMatrixWorld(true);
    // `VRMHumanoid.update()` intentionally does nothing when autoUpdateHumanBones is false. Reset
    // raw explicitly so a directly-authored raw pose can never be frozen into the rebuilt rest rig.
    humanoid.resetRawPose();
    humanoid.resetNormalizedPose();
    humanoid.update();
    for (const [node, rotation] of constrainedNodeRest) node.quaternion.copy(rotation);
    vrm.scene.updateMatrixWorld(true);
    return true;
  };

  return {
    root: vrm.scene,
    getModelGeneration: input.getCurrentModelGeneration,
    getRawBoneNode: (name: StudioHumanoidBoneName) =>
      vrm.humanoid?.getRawBoneNode(name) ?? null,
    resetNormalizedPoseAndSyncRawRest,
    rebuildNormalizedRig: () => rebuildStudioVrmNormalizedHumanoid(vrm),
    ...(nodeConstraintManager
      ? { setNodeConstraintInitState: () => {
          nodeConstraintManager.setInitState();
          return true;
        } }
      : {}),
    ...(springBoneManager
      ? {
          setSpringBoneInitState: () => {
            springBoneManager.setInitState();
            return true;
          },
          syncSpringBoneColliderShapes: (
            uniformScale: number,
            scaledSubtreeRoots: ReadonlySet<THREE.Object3D>,
            bodyShape?: StudioVrmBodyShape,
          ) =>
            resizeSpringBoneGeometry(
              vrm.scene,
              capturedSpringGeometry,
              uniformScale,
              scaledSubtreeRoots,
              bodyShape,
            ),
        }
      : {}),
    // Without a skinned body there is nothing to reshape; the runtime reports the stage as unavailable.
    ...(bodyShapeRuntime.meshCount > 0 ? { applyBodyShape: bodyShapeRuntime.apply } : {}),
    reapplyAuthoredPose: input.reapplyAuthoredPose,
  };
}
