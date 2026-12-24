import * as THREE from "three";

import {
  getStudioHumanoidBoneDescriptor,
  studioHumanoidBonesForScope,
  type StudioHumanoidBoneName,
  type StudioPoseScope,
} from "./humanoid-bones";
import {
  createStudioPoseMaterialMergePlan,
  parseStudioPoseMaterial,
  STUDIO_POSE_MATERIAL_KIND,
  STUDIO_POSE_MATERIAL_PORTABLE_VERSION,
  STUDIO_POSE_PORTABLE_ROTATION_CONVENTION,
  type StudioPoseMaterial,
} from "../character-platform/pose-material";
import { blendStudioPoseMaterialMergePlan } from "../character-platform/pose-material-blend";

import { bakeStudioVrmRuntimeBoneRotation, restoreStudioVrmBakedPose } from "./studio-vrm-pose-bake";
import { studioVrmThumbFromReference, studioVrmThumbToReference } from "./studio-vrm-thumb-rest";
import { vrmBonesFaceBack, type VrmForwardAxisSourceLike } from "./vrm-forward-axis-normalizer";

import type { FingerRotationMap, PoseBoneMap } from "./studio-vrm-poser-utils";
import type { VRMHumanBoneName, VRMPose } from "@pixiv/three-vrm";

export interface StudioVrmPoseMaterialRuntime extends Omit<VrmForwardAxisSourceLike, "humanoid"> {
  readonly humanoid?: {
    getNormalizedPose(): VRMPose;
    setNormalizedPose(pose: VRMPose): void;
    getNormalizedBoneNode(name: VRMHumanBoneName): THREE.Object3D | null;
  } | null;
}

export interface StudioVrmPoseMaterialCaptureOptions {
  readonly id: string;
  readonly name: string;
  readonly scope: StudioPoseScope;
  readonly description?: string;
  readonly tags?: readonly string[];
}

export interface StudioVrmPoseMaterialApplyOptions {
  readonly scope?: StudioPoseScope;
  readonly lockedBones?: readonly StudioHumanoidBoneName[];
  /** Strength in `[0, 1]` blending material rotations toward rest identity. Default `1`. */
  readonly strength?: number;
  readonly bones: PoseBoneMap;
  readonly fingerEdits: FingerRotationMap;
  /** 모델에 입힌 손가락을 저작값으로 읽는다. 모델 축 각도를 그대로 저장하면 다시 적용할 때 엄지가 반대로 꺾인다. */
  readonly readAuthoredFingers?: () => FingerRotationMap;
}

export interface StudioVrmPoseMaterialApplyResult {
  readonly materialId: string;
  readonly requestedScope: StudioPoseScope;
  readonly bones: PoseBoneMap;
  readonly fingerEdits: FingerRotationMap;
  readonly appliedBones: readonly StudioHumanoidBoneName[];
  readonly skippedLocked: readonly StudioHumanoidBoneName[];
  readonly skippedOutsideScope: readonly StudioHumanoidBoneName[];
  readonly skippedMissing: readonly StudioHumanoidBoneName[];
}

type RuntimeOperation = Readonly<{
  bone: StudioHumanoidBoneName;
  node: THREE.Object3D;
  rotation: [number, number, number, number];
}>;

function readOwnDataValue(value: unknown, key: string): unknown {
  if (typeof value !== "object" || value === null) return undefined;
  try {
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    return descriptor && "value" in descriptor ? descriptor.value : undefined;
  } catch {
    return undefined;
  }
}

function copyFiniteTuple<const Length extends number>(
  raw: unknown,
  length: Length,
): number[] | null {
  if (!Array.isArray(raw) || raw.length !== length) return null;
  try {
    if (Object.getPrototypeOf(raw) !== Array.prototype) return null;
    const tuple: number[] = [];
    for (let index = 0; index < length; index += 1) {
      const descriptor = Object.getOwnPropertyDescriptor(raw, String(index));
      if (
        !descriptor ||
        !("value" in descriptor) ||
        descriptor.enumerable !== true ||
        typeof descriptor.value !== "number" ||
        !Number.isFinite(descriptor.value)
      ) {
        return null;
      }
      tuple.push(descriptor.value);
    }
    return tuple;
  } catch {
    return null;
  }
}

function readNormalizedRotation(
  pose: unknown,
  bone: StudioHumanoidBoneName,
): [number, number, number, number] | null {
  const transform = readOwnDataValue(pose, bone);
  const tuple = copyFiniteTuple(readOwnDataValue(transform, "rotation"), 4);
  return tuple ? [tuple[0]!, tuple[1]!, tuple[2]!, tuple[3]!] : null;
}

type RotationTuple = [number, number, number, number];
type NormalizedHumanoid = NonNullable<StudioVrmPoseMaterialRuntime["humanoid"]>;

/** 앞을 +Z로 본 회전과 -Z로 본 회전을 서로 바꾼다. */
function turnAround([x, y, z, w]: RotationTuple): RotationTuple {
  return [0 - x, y, 0 - z, w];
}

/** 엄지가 쉬는 자리는 모델마다 다르다. 그 차이를 덜거나 얹는다. 다른 관절은 그대로다. */
function moveThumb(
  humanoid: NormalizedHumanoid,
  bone: StudioHumanoidBoneName,
  rotation: RotationTuple,
  move: typeof studioVrmThumbToReference,
): RotationTuple {
  if (!bone.includes("Thumb")) return rotation;
  const { x, y, z } = new THREE.Euler().setFromQuaternion(new THREE.Quaternion(...rotation), "XYZ");
  return new THREE.Quaternion().setFromEuler(new THREE.Euler(...move(humanoid, bone, [x, y, z]), "XYZ")).toArray();
}

function findNormalizedBoneNode(
  runtime: StudioVrmPoseMaterialRuntime,
  bone: StudioHumanoidBoneName,
): THREE.Object3D | null {
  try {
    return runtime.humanoid?.getNormalizedBoneNode(bone) ?? null;
  } catch {
    return null;
  }
}

/**
 * Captures only portable, rest-relative normalized rotations; position and model paths are ignored.
 * 회전은 앞이 +Z이고 엄지가 기준 자리에서 쉬는 캐릭터의 값으로 적는다.
 */
export function captureStudioVrmPoseMaterial(
  runtime: StudioVrmPoseMaterialRuntime,
  options: StudioVrmPoseMaterialCaptureOptions,
): StudioPoseMaterial | null {
  const humanoid = runtime.humanoid;
  if (!humanoid) return null;

  let normalizedPose: VRMPose;
  try {
    normalizedPose = humanoid.getNormalizedPose();
  } catch {
    return null;
  }

  const facesBack = vrmBonesFaceBack(runtime);
  const bones = studioHumanoidBonesForScope(options.scope).flatMap((bone) => {
    if (!findNormalizedBoneNode(runtime, bone)) return [];
    const shown = readNormalizedRotation(normalizedPose, bone);
    if (!shown) return [];
    const rotation = moveThumb(humanoid, bone, shown, studioVrmThumbToReference);
    return [{ bone, rotation: facesBack ? turnAround(rotation) : rotation }];
  });
  if (bones.length === 0) return null;

  return parseStudioPoseMaterial({
    kind: STUDIO_POSE_MATERIAL_KIND,
    version: STUDIO_POSE_MATERIAL_PORTABLE_VERSION,
    rotationConvention: STUDIO_POSE_PORTABLE_ROTATION_CONVENTION,
    id: options.id,
    name: options.name,
    scope: options.scope,
    bones,
    metadata: {
      description: options.description ?? "",
      tags: Array.isArray(options.tags) ? options.tags.slice() : [],
    },
  });
}

function restoreNormalizedPose(
  humanoid: NonNullable<StudioVrmPoseMaterialRuntime["humanoid"]>,
  pose: VRMPose,
): void {
  try {
    humanoid.setNormalizedPose(pose);
  } catch {
    // The caller already treats the whole operation as failed. A second exception must not mask it.
  }
}

/**
 * Applies a strict merge plan to three-vrm, projects the visible normalized nodes back into the
 * existing Euler authoring state, and rolls the runtime back if any projection step fails.
 */
export function applyStudioVrmPoseMaterial(
  runtime: StudioVrmPoseMaterialRuntime,
  material: StudioPoseMaterial,
  options: StudioVrmPoseMaterialApplyOptions,
): StudioVrmPoseMaterialApplyResult | null {
  const humanoid = runtime.humanoid;
  if (!humanoid) return null;
  const basePlan = createStudioPoseMaterialMergePlan(material, {
    scope: options.scope ?? material.scope,
    lockedBones: options.lockedBones ?? [],
  });
  if (!basePlan) return null;
  const plan =
    options.strength === undefined
      ? basePlan
      : blendStudioPoseMaterialMergePlan(basePlan, options.strength);

  let currentPose: VRMPose;
  try {
    currentPose = humanoid.getNormalizedPose();
  } catch {
    return null;
  }

  const facesBack = vrmBonesFaceBack(runtime);
  const runtimeOperations: RuntimeOperation[] = [];
  const skippedMissing: StudioHumanoidBoneName[] = [];
  const rollbackPose: VRMPose = {};
  for (const operation of plan.operations) {
    const node = findNormalizedBoneNode(runtime, operation.bone);
    if (!node) {
      skippedMissing.push(operation.bone);
      continue;
    }
    const previousRotation = readNormalizedRotation(currentPose, operation.bone);
    if (!previousRotation) return null;
    rollbackPose[operation.bone] = { rotation: previousRotation };
    const rotation: RotationTuple = [...operation.rotation];
    runtimeOperations.push({
      bone: operation.bone,
      node,
      rotation: material.version === STUDIO_POSE_MATERIAL_PORTABLE_VERSION
        ? moveThumb(humanoid, operation.bone, facesBack ? turnAround(rotation) : rotation, studioVrmThumbFromReference)
        : rotation,
    });
  }

  const nextBones: PoseBoneMap = { ...options.bones };
  const nextFingerEdits: FingerRotationMap = { ...options.fingerEdits };
  if (runtimeOperations.length === 0) {
    return Object.freeze({
      materialId: plan.materialId,
      requestedScope: plan.requestedScope,
      bones: nextBones,
      fingerEdits: nextFingerEdits,
      appliedBones: Object.freeze([]),
      skippedLocked: plan.skippedLocked,
      skippedOutsideScope: plan.skippedOutsideScope,
      skippedMissing: Object.freeze(skippedMissing),
    });
  }

  const applyPose: VRMPose = {};
  for (const operation of runtimeOperations) {
    // three-vrm mutates tuple-backed transforms in some versions; never pass frozen wire data.
    applyPose[operation.bone] = { rotation: [...operation.rotation] };
  }

  try {
    humanoid.setNormalizedPose(applyPose);
  } catch {
    restoreNormalizedPose(humanoid, rollbackPose);
    return null;
  }

  const projected: PoseBoneMap = {};
  for (const operation of runtimeOperations) {
    const rotation = bakeStudioVrmRuntimeBoneRotation(operation.node);
    if (!rotation) {
      restoreNormalizedPose(humanoid, rollbackPose);
      return null;
    }
    projected[operation.bone] = { rotation };
  }
  const controls = restoreStudioVrmBakedPose(projected, options.bones);
  const authoredFingers = options.readAuthoredFingers?.();

  const appliedBones: StudioHumanoidBoneName[] = [];
  for (const operation of runtimeOperations) {
    if (getStudioHumanoidBoneDescriptor(operation.bone).region === "finger") {
      const rotation = authoredFingers?.[operation.bone] ?? projected[operation.bone]?.rotation;
      if (!rotation) continue;
      delete nextBones[operation.bone];
      nextFingerEdits[operation.bone] = rotation;
    } else {
      const control = controls[operation.bone];
      if (!control) continue;
      nextBones[operation.bone] = control;
    }
    appliedBones.push(operation.bone);
  }

  return Object.freeze({
    materialId: plan.materialId,
    requestedScope: plan.requestedScope,
    bones: nextBones,
    fingerEdits: nextFingerEdits,
    appliedBones: Object.freeze(appliedBones),
    skippedLocked: plan.skippedLocked,
    skippedOutsideScope: plan.skippedOutsideScope,
    skippedMissing: Object.freeze(skippedMissing),
  });
}
